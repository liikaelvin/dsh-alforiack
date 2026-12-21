/**
 * lib/session-title.js —— M3-TITLE：DSH 绑定会话标题跟随角色当前有效名
 *
 * 单一事实源：会话标题**不是**独立标题源，唯一派生源＝角色当前有效名
 * （`lib/archive-view.js:resolveEffectiveRoleName`，与查看页/提示词同口径：
 * `self` 槽 `name:<新名>` > 「我叫…」认知 > 档案初始名 > 「未命名」）。
 * DSH 的 `session/title`（sessionTitle 服务）只作宿主显示镜像；只有本插件同步写。
 *
 * 宿主 API（已核对签名，全部经 `ctx.get(...)` 可选/防御读取）：
 *  - `sessionTitle.get(session)` → `SessionTitleSnapshot | undefined`
 *  - `sessionTitle.rename(session, title)` → `SessionTitleSnapshot`（写 `session/title` 事件、
 *    `user` 来源、pin 标题并压制自动标题；session 非 live 会抛）
 *  - `sessions.get(sessionId)` → live session
 * 服务缺席/抛错一律不向外抛：只返回 `{ failed, gap }` 并在有界 `gaps` 里记诊断。
 */

import { readJsonFile, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { xinyunPaths } from './archive-store.js';
import { readService } from './host-service.js';
import { readBinding } from './session-binding.js';
import { resolveEffectiveRoleName } from './archive-view.js';

export const SESSION_TITLE_MAX_CHARS = 64;
export const EMPTY_ROLE_NAME = '未命名';
export const SESSION_TITLE_SYNC_SOURCE = 'xinyun-role';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');

/** 标题文本规范：与显示名一致（只 trim，不改写内容）；空 ⇒「未命名」；过长按码点截断。 */
export function normalizeSessionTitle(value) {
  const base = textOf(value) === '' ? EMPTY_ROLE_NAME : textOf(value);
  const chars = [...base];
  if (chars.length <= SESSION_TITLE_MAX_CHARS) return base;
  return chars.slice(0, SESSION_TITLE_MAX_CHARS).join('');
}

function extractSnapshotTitle(snapshot) {
  if (typeof snapshot === 'string') return snapshot;
  if (isRecord(snapshot)) {
    if (typeof snapshot.title === 'string') return snapshot.title;
    if (snapshot.title === null) return '';
  }
  return null;
}

export class SessionTitleSync {
  /**
   * @param {{
   *   ctx?: unknown,
   *   store: import('./archive-store.js').ArchiveStore,
   *   io?: typeof NODE_IO,
   *   nowIso?: () => string,
   *   sessionTitle?: unknown,
   *   sessions?: unknown,
   * }} options
   */
  constructor(options = {}) {
    if (!options.store || typeof options.store.runtimeDirOf !== 'function') {
      throw new Error('SessionTitleSync 需要注入带 runtimeDirOf 的 ArchiveStore');
    }
    this.ctx = options.ctx ?? null;
    this.store = options.store;
    this.io = options.io ?? options.store.io ?? NODE_IO;
    this.nowIso = typeof options.nowIso === 'function' ? options.nowIso : () => new Date().toISOString();
    this.sessionTitleOverride = Object.prototype.hasOwnProperty.call(options, 'sessionTitle') ? options.sessionTitle : undefined;
    this.sessionsOverride = Object.prototype.hasOwnProperty.call(options, 'sessions') ? options.sessions : undefined;
    this.gaps = [];
    this.stats = { syncs: 0, renames: 0, skips: 0, failures: 0 };
    this.lastSync = null;
  }

  _recordGap(archiveId, sessionId, code, message, detail = null) {
    const entry = {
      code,
      message: message instanceof Error ? message.message : String(message),
      archiveId: archiveId ?? null,
      sessionId: sessionId ?? null,
      at: this.nowIso(),
      ...(detail === null ? {} : { detail }),
    };
    this.gaps.push(entry);
    if (this.gaps.length > 50) this.gaps.splice(0, this.gaps.length - 50);
    return entry;
  }

  _service(name) {
    if (name === 'sessionTitle' && this.sessionTitleOverride !== undefined) return this.sessionTitleOverride;
    if (name === 'sessions' && this.sessionsOverride !== undefined) return this.sessionsOverride;
    return readService(this.ctx, name);
  }

  /** 解析档案当前有效名（只读 runtime 产物，不改盘；读取失败的文件按缺失处理）。 */
  effectiveNameOf(archiveId) {
    const runtimeDir = this.store.runtimeDirOf(archiveId);
    const paths = xinyunPaths(runtimeDir);
    const read = (file) => {
      try { return readJsonFile(file, this.io); } catch { return null; }
    };
    return resolveEffectiveRoleName({
      deadArchive: read(paths.deadArchivePath),
      draft: read(paths.draftPath),
      archiveDraft: read(paths.archiveDraftPath),
      cognition: read(paths.cognitionPath),
    });
  }

  /** 解析档案唯一绑定会话 id（绑定文件优先，其次 manifest/index 的 primarySessionId）。 */
  boundSessionIdOf(archiveId) {
    let binding = null;
    try { binding = readBinding(this.store, archiveId, this.io); } catch { binding = null; }
    if (binding !== null) {
      if (typeof binding.activeSessionId === 'string' && binding.activeSessionId.trim() !== '') return binding.activeSessionId.trim();
      if (Array.isArray(binding.boundSessionIds) && typeof binding.boundSessionIds[0] === 'string' && binding.boundSessionIds[0].trim() !== '') {
        return binding.boundSessionIds[0].trim();
      }
    }
    try {
      const archive = this.store.get(archiveId);
      const ws = isRecord(archive?.manifest?.workspace) ? archive.manifest.workspace : {};
      const entry = isRecord(archive?.entry) ? archive.entry : {};
      for (const candidate of [ws.primarySessionId, entry.primarySessionId]) {
        if (typeof candidate === 'string' && candidate.trim() !== '') return candidate.trim();
      }
    } catch { /* 档案不可读时无绑定会话 */ }
    return null;
  }

  /**
   * 把档案绑定会话标题同步为当前有效名。永不 reject（服务缺席/失败记诊断并返回 failed）。
   * @param {string} archiveId
   * @param {{ sessionId?: string, session?: object, reason?: string }} [options]
   */
  async syncArchiveTitle(archiveId, options = {}) {
    const id = typeof archiveId === 'string' ? archiveId.trim() : '';
    const reason = typeof options.reason === 'string' && options.reason !== '' ? options.reason : 'sync';
    this.stats.syncs += 1;
    const finish = (result) => {
      const value = { archiveId: id === '' ? null : id, reason, gap: null, ...result };
      this.lastSync = { ...value, at: this.nowIso() };
      return value;
    };
    if (id === '') {
      const gap = this._recordGap(null, options.sessionId ?? null, 'TITLE_ARCHIVE_INVALID', '同步会话标题需要 archiveId');
      this.stats.failures += 1;
      return finish({ synced: false, renamed: false, skipped: false, failed: true, reason: 'archive-invalid', title: null, sessionId: options.sessionId ?? null, gap });
    }

    try {
      const resolved = this.effectiveNameOf(id);
      const title = normalizeSessionTitle(resolved.effectiveName);
      let sessionId = typeof options.sessionId === 'string' && options.sessionId.trim() !== ''
        ? options.sessionId.trim()
        : this.boundSessionIdOf(id);
      if (sessionId === null) {
        this.stats.skips += 1;
        return finish({
          synced: false, renamed: false, skipped: true, failed: false,
          reason: 'no-bound-session', title, sessionId: null, effectiveName: resolved.effectiveName,
        });
      }

      const sessionsService = this._service('sessions');
      if (!isRecord(sessionsService) && typeof sessionsService !== 'function') {
        this.stats.failures += 1;
        const gap = this._recordGap(id, sessionId, 'TITLE_SESSIONS_SERVICE_MISSING', '宿主 ctx.get("sessions") 服务缺席，跳过会话标题同步');
        return finish({
          synced: false, renamed: false, skipped: true, failed: true,
          reason: 'sessions-service-missing', title, sessionId, effectiveName: resolved.effectiveName, gap,
        });
      }
      if (typeof sessionsService.get !== 'function') {
        this.stats.failures += 1;
        const gap = this._recordGap(id, sessionId, 'TITLE_SESSIONS_SERVICE_UNAVAILABLE', '宿主 sessions 服务未提供 get(sessionId)');
        return finish({
          synced: false, renamed: false, skipped: true, failed: true,
          reason: 'sessions-service-missing', title, sessionId, effectiveName: resolved.effectiveName, gap,
        });
      }

      let liveSession = null;
      try {
        liveSession = await sessionsService.get(sessionId);
      } catch (error) {
        this.stats.failures += 1;
        const gap = this._recordGap(id, sessionId, 'TITLE_SESSION_LOOKUP_FAILED', `读取 live session 失败：${error instanceof Error ? error.message : String(error)}`);
        return finish({
          synced: false, renamed: false, skipped: true, failed: true,
          reason: 'session-lookup-failed', title, sessionId, effectiveName: resolved.effectiveName, gap,
        });
      }
      if (liveSession === null || liveSession === undefined) {
        // 会话尚未 live（例如刚 create 但尚未加载）：不是故障，agent/created 时会补。
        this.stats.skips += 1;
        return finish({
          synced: false, renamed: false, skipped: true, failed: false,
          reason: 'session-not-live', title, sessionId, effectiveName: resolved.effectiveName,
        });
      }

      const titleService = this._service('sessionTitle');
      if (!isRecord(titleService) || typeof titleService.get !== 'function' || typeof titleService.rename !== 'function') {
        this.stats.failures += 1;
        const gap = this._recordGap(id, sessionId, 'TITLE_SERVICE_MISSING', '宿主 ctx.get("sessionTitle") 服务缺席或缺 get/rename，跳过会话标题同步');
        return finish({
          synced: false, renamed: false, skipped: true, failed: true,
          reason: 'title-service-missing', title, sessionId, effectiveName: resolved.effectiveName, gap,
        });
      }

      let currentTitle;
      try {
        currentTitle = extractSnapshotTitle(await titleService.get(liveSession));
      } catch (error) {
        this.stats.failures += 1;
        const gap = this._recordGap(id, sessionId, 'TITLE_GET_FAILED', `读取会话标题失败：${error instanceof Error ? error.message : String(error)}`);
        return finish({
          synced: false, renamed: false, skipped: false, failed: true,
          reason: 'get-failed', title, sessionId, effectiveName: resolved.effectiveName, gap,
        });
      }
      if (currentTitle === title) {
        // 防循环/幂等：当前标题已等于有效名（含自身 rename 触发的事件），不再写。
        this.stats.skips += 1;
        return finish({
          synced: false, renamed: false, skipped: true, failed: false,
          reason: 'already-matches', title, sessionId, effectiveName: resolved.effectiveName,
        });
      }

      try {
        const snapshot = await titleService.rename(liveSession, title);
        this.stats.renames += 1;
        return finish({
          synced: true, renamed: true, skipped: false, failed: false,
          reason: 'applied', title, sessionId, effectiveName: resolved.effectiveName,
          snapshotTitle: extractSnapshotTitle(snapshot),
        });
      } catch (error) {
        this.stats.failures += 1;
        const gap = this._recordGap(id, sessionId, 'TITLE_RENAME_FAILED', `host sessionTitle.rename 失败：${error instanceof Error ? error.message : String(error)}`);
        return finish({
          synced: false, renamed: false, skipped: false, failed: true,
          reason: 'rename-failed', title, sessionId, effectiveName: resolved.effectiveName, gap,
        });
      }
    } catch (error) {
      this.stats.failures += 1;
      const gap = this._recordGap(id, options.sessionId ?? null, 'TITLE_SYNC_FAILED', `会话标题同步失败：${error instanceof Error ? error.message : String(error)}`);
      return finish({
        synced: false, renamed: false, skipped: false, failed: true,
        reason: 'sync-failed', title: null, sessionId: options.sessionId ?? null, gap,
      });
    }
  }

  /** 只读诊断快照。 */
  inspect() {
    return {
      stats: { ...this.stats },
      gaps: this.gaps.map((gap) => ({ ...gap })),
      lastSync: this.lastSync === null ? null : structuredClone(this.lastSync),
    };
  }
}

export function createSessionTitleSync(options) {
  return new SessionTitleSync(options);
}

export default {
  SESSION_TITLE_MAX_CHARS,
  EMPTY_ROLE_NAME,
  SESSION_TITLE_SYNC_SOURCE,
  normalizeSessionTitle,
  SessionTitleSync,
  createSessionTitleSync,
};
