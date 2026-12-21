/**
 * lib/self-edit-store.js —— 角色自改权限层的档案存储适配（薄壳，不含权限判断）
 *
 * 把 `lib/self-edit.js:applySelfEdit` 挂到真实档案目录：
 *  - 读 `<runtime>/cognition.json` 与 `<runtime>/cognition-side.json`（缺文件 ⇒ null，不造文件）；
 *  - 持档案锁执行权限层；只有 changed 对应文件才原子写；
 *  - `changed.diary` ⇒ 调 `lib/diary-store.js:writeDiaryEntry` 追加写 `<runtime>/diary/<YYYY-MM-DD>.md`
 *    （复用 compiled `diary-port`，只追加；失败如实返回，不造第二份存储）；
 *  - 不触碰 dead-archive / draft / identity / persona-blocks / init-state / manifest / memory /
 *    snapshot / turns / chat-log / binding（权限封存：角色只改自己的可写面）。
 *
 * 注意：本件仍不注册 DSH 工具；DSH `edit_cognition` 工具定义与 agent 作用域注册在
 * `lib/role-tools.js` + `lib/loop-bridge.js`（本件只是落盘适配）。
 */

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { xinyunPaths } from './archive-store.js';
import { applySelfEdit, SELF_EDIT_TOOL } from './self-edit.js';
import { writeDiaryEntry } from './diary-store.js';
import { recordActionMemory } from './memory-store.js';
import { resolveEffectiveRoleName } from './archive-view.js';
import { SessionTitleSync } from './session-title.js';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function readQuietJson(file, io) {
  try { return readJsonFile(file, io); } catch { return null; }
}

function readOptionalJson(file, io, label, archiveId, stage) {
  try {
    return readJsonFile(file, io);
  } catch (error) {
    throw new XinyunError('FILE_CORRUPT', `${label}损坏（${file}）：${error instanceof Error ? error.message : String(error)}`, {
      stage, archiveId, retryable: false, detail: { path: file }, cause: error,
    });
  }
}

function clockSecondsOf(store, options) {
  if (typeof options.at === 'number' && Number.isFinite(options.at)) return options.at;
  if (typeof options.clock === 'function') {
    const value = options.clock();
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (isRecord(value) && typeof value.epochSeconds === 'number' && Number.isFinite(value.epochSeconds)) {
      return value.epochSeconds;
    }
  }
  if (typeof store.clock === 'function') {
    const value = store.clock();
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (isRecord(value) && typeof value.epochSeconds === 'number' && Number.isFinite(value.epochSeconds)) {
      return value.epochSeconds;
    }
  }
  return Math.floor(Date.now() / 1000);
}

/**
 * 对真实档案执行一次角色自改（edit_cognition 调用形状）。
 * @param {import('./archive-store.js').ArchiveStore} store
 * @param {string} archiveId
 * @param {{ tool?: string, args: Record<string, unknown> }} call
 * @param {{ at?: number, clock?: () => number | { epochSeconds: number }, io?: typeof NODE_IO }} [options]
 */
export async function executeArchiveSelfEdit(store, archiveId, call, options = {}) {
  const id = typeof archiveId === 'string' ? archiveId.trim() : '';
  if (id === '') {
    throw new XinyunError('INVALID_INPUT', 'executeArchiveSelfEdit 需要 archiveId', { stage: 'self-edit', retryable: false });
  }
  const io = options.io ?? store.io ?? NODE_IO;
  const normalizedCall = {
    tool: typeof call?.tool === 'string' && call.tool !== '' ? call.tool : SELF_EDIT_TOOL,
    args: isRecord(call?.args) ? call.args : {},
  };
  return store.withArchiveLock(id, { ownerSessionId: `self-edit:${id}` }, async () => {
    store.get(id);
    const runtimeDir = store.runtimeDirOf(id);
    const paths = xinyunPaths(runtimeDir);
    const cognition = readOptionalJson(paths.cognitionPath, io, '认知层', id, 'self-edit');
    const side = readOptionalJson(paths.cognitionSidePath, io, '便签', id, 'self-edit');
    const titleParts = {
      deadArchive: readQuietJson(paths.deadArchivePath, io),
      draft: readQuietJson(paths.draftPath, io),
      archiveDraft: readQuietJson(paths.archiveDraftPath, io),
    };
    const nameBefore = resolveEffectiveRoleName({ ...titleParts, cognition }).effectiveName;
    const at = clockSecondsOf(store, options);
    const outcome = applySelfEdit(normalizedCall, { at, cognition, side });
    const changedFiles = [];
    let finalOutcome = outcome;
    if (outcome.ok === true) {
      if (outcome.changed.cognition === true) {
        writeJsonAtomic(paths.cognitionPath, outcome.cognition, io);
        changedFiles.push('cognition.json');
      }
      if (outcome.changed.side === true) {
        writeJsonAtomic(paths.cognitionSidePath, outcome.side, io);
        changedFiles.push('cognition-side.json');
      }
      if (outcome.changed.diary === true) {
        const diaryArgs = normalizedCall.args;
        const written = writeDiaryEntry({
          runtimeDir,
          text: typeof diaryArgs.text === 'string' ? diaryArgs.text : '',
          at,
        });
        if (written.ok !== true) {
          finalOutcome = {
            ...outcome,
            ok: false,
            reason: written.reason ?? '写日记失败',
            result: null,
            changed: { cognition: false, side: false, diary: false },
          };
        } else {
          finalOutcome = {
            ...outcome,
            result: {
              ...(isRecord(outcome.result) ? outcome.result : {}),
              ...(written.date === undefined ? {} : { date: written.date }),
            },
          };
          if (typeof written.relFile === 'string' && written.relFile !== '') changedFiles.push(written.relFile);
        }
      }
    }
    // 动作进入、内容不进：便签/认知的正文留在各自文件，memory 只留动作句。
    let actionTrace = null;
    let actionTraceGap = null;
    if (finalOutcome.ok === true) {
      const type = typeof normalizedCall.args.type === 'string' ? normalizedCall.args.type.trim() : '';
      const action = type === 'note' && finalOutcome.changed.side === true
        ? 'note'
        : (type !== 'note' && type !== 'diary' && finalOutcome.changed.cognition === true ? 'cognition' : null);
      if (action !== null) {
        try {
          actionTrace = recordActionMemory({ runtimeDir, archiveId: id, action, at });
        } catch (error) {
          actionTraceGap = `动作留痕失败（内容已写）：${error instanceof Error ? error.message : String(error)}`;
        }
      }
    }
    // M3-TITLE：角色改了自己当前有效名（name write/delete 或「我叫…」认知变化）后立即同步
    // 绑定 live 会话标题；服务缺席/失败只记诊断，不影响权限层写入结果。
    let titleSync = null;
    if (finalOutcome.ok === true && finalOutcome.changed.cognition === true) {
      const nameAfter = resolveEffectiveRoleName({ ...titleParts, cognition: finalOutcome.cognition }).effectiveName;
      if (nameAfter !== nameBefore) {
        try {
          const service = options.titleSync instanceof SessionTitleSync
            ? options.titleSync
            : new SessionTitleSync({
              ctx: options.ctx ?? null,
              store,
              io,
              ...(typeof options.nowIso === 'function' ? { nowIso: options.nowIso } : {}),
              ...(Object.prototype.hasOwnProperty.call(options, 'sessionTitle') ? { sessionTitle: options.sessionTitle } : {}),
              ...(Object.prototype.hasOwnProperty.call(options, 'sessions') ? { sessions: options.sessions } : {}),
            });
          titleSync = await service.syncArchiveTitle(id, {
            ...(typeof options.sessionId === 'string' && options.sessionId.trim() !== '' ? { sessionId: options.sessionId.trim() } : {}),
            reason: 'self-edit',
          });
        } catch (error) {
          titleSync = {
            archiveId: id, reason: 'sync-failed', synced: false, renamed: false, skipped: false, failed: true,
            title: null, sessionId: null,
            gap: { code: 'TITLE_SYNC_FAILED', message: error instanceof Error ? error.message : String(error) },
          };
        }
      }
    }
    const { cognition: _cognition, side: _side, ...rest } = finalOutcome;
    return {
      ...rest,
      archiveId: id,
      changedFiles,
      ...(actionTrace === null ? {} : { actionTrace }),
      ...(actionTraceGap === null ? {} : { actionTraceGap }),
      ...(titleSync === null ? {} : { titleSync }),
    };
  });
}

export default { executeArchiveSelfEdit };
