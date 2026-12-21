/**
 * lib/preflight.js —— 开聊前同步预检（设计文档 §3.2 / F1–F8）
 *
 * 失败绝不进模型：返回 `{ok:false, errors:[...]}`，由 `assertPreflightOk` 抛出统一 XinyunError 信封。
 * 全部输入依赖注入（store / readJson / realpath / modelAvailable / lockProbe），不依赖 cwd、不猜档案。
 * 检查顺序固定：档案存在 → manifest/schema → 已封存 → snapshot 完整 → cwd 绑定 → preset → 锁 → 模型。
 */
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

import { readJsonFile, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { xinyunPaths } from './archive-store.js';
import { isXinyunRolePreset, XINYUN_ROLE_PRESET_ID } from './preset.js';
import { loadSync } from './lazy-load.js';

export const SNAPSHOT_SCHEMA = 'snapshot/1';
export const DEAD_ARCHIVE_SCHEMA = 'dead-archive/v1';
export const INIT_STATE_SCHEMA = 'xinyun-init-state/v1';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * @param {{archiveId?: string, sessionId?: string, cwd?: string, agentPreset?: unknown, model?: string}} input
 * @param {{
 *   store: import('./archive-store.js').ArchiveStore,
 *   readJson?: (file: string) => unknown,
 *   realpath?: (path: string) => string,
 *   modelAvailable?: (args: {model?: string, sessionId?: string}) => boolean | Promise<boolean>,
 *   lockProbe?: (archiveId: string) => boolean | Promise<boolean>,
 *   nowSeconds?: () => number,
 * }} deps
 */
export async function preflight(input = {}, deps = {}) {
  const errors = [];
  const warnings = [];
  const addError = (code, message, fix, detail) => {
    errors.push({ code, message, ...(fix === undefined ? {} : { fix }), ...(detail === undefined ? {} : { detail }) });
  };

  const store = deps.store;
  if (!store || typeof store.readManifest !== 'function' || typeof store.workspacePathOf !== 'function') {
    throw new XinyunError('PREFLIGHT_DEPS_MISSING', 'preflight 需要注入 ArchiveStore', { stage: 'preflight', retryable: false });
  }
  const readJson = deps.readJson ?? ((file) => readJsonFile(file, deps.io ?? NODE_IO));
  const realpath = deps.realpath ?? ((p) => realpathSync(p));
  const archiveId = typeof input.archiveId === 'string' ? input.archiveId.trim() : '';
  const sessionId = typeof input.sessionId === 'string' && input.sessionId !== '' ? input.sessionId : null;
  const base = { archiveId: archiveId === '' ? null : archiveId, sessionId };

  if (archiveId === '') {
    addError('ARCHIVE_NOT_FOUND', '开聊必须显式给出 archiveId', '先选择/创建档案再开聊');
    return { ok: false, ...base, errors, warnings };
  }

  // 1) 档案存在 + 路径映射合法（store.get 内含 ARCHIVE_NOT_FOUND / ARCHIVE_PATH_INVALID）。
  let archive;
  try {
    archive = store.get(archiveId);
  } catch (error) {
    if (error instanceof XinyunError) {
      addError(error.code, error.message, error.fix, error.detail);
    } else {
      addError('ARCHIVE_NOT_FOUND', `读取档案失败：${error instanceof Error ? error.message : String(error)}`);
    }
    return { ok: false, ...base, errors, warnings };
  }
  const runtimeDir = archive.runtimeDir;
  const workspacePath = archive.workspacePath;
  const paths = xinyunPaths(runtimeDir);

  // 2) manifest / schema（store.readManifest 已 fail-closed；这里只兜底）。
  let manifest;
  try {
    manifest = store.readManifest(archiveId, runtimeDir);
  } catch (error) {
    if (error instanceof XinyunError) addError(error.code, error.message, error.fix, error.detail);
    else addError('FILE_CORRUPT', `manifest 读取失败：${error instanceof Error ? error.message : String(error)}`);
    return { ok: false, ...base, runtimeDir, workspacePath, errors, warnings };
  }

  // 2b) init-state 若明确 NEEDS_REPAIR 则阻断（盘上不自洽）。
  try {
    const initState = readJson(paths.initStatePath);
    if (isRecord(initState) && initState.state === 'NEEDS_REPAIR') {
      addError('ARCHIVE_NEEDS_REPAIR', initState.lastError?.message ?? '档案盘上事实不自洽，需先修复', '运行建档修复后再开聊', { initState: paths.initStatePath, lastError: initState.lastError ?? null });
    }
  } catch (error) {
    addError('FILE_CORRUPT', `init-state 损坏（${paths.initStatePath}）：${error instanceof Error ? error.message : String(error)}`, '修复或重建 init-state');
  }

  // 3) 已封存：manifest.sealed + 死档案存在且 schema 正确（封存点是 dead-archive.json）。
  let dead;
  try {
    dead = readJson(paths.deadArchivePath);
  } catch (error) {
    addError('FILE_CORRUPT', `死档案损坏（${paths.deadArchivePath}）：${error instanceof Error ? error.message : String(error)}`);
    dead = undefined;
  }
  if (manifest.state.sealed !== true) {
    addError('ARCHIVE_NOT_SEALED', '档案尚未确认（manifest.sealed≠true）', '先完成六步建档并确认', { path: paths.manifestPath });
  }
  if (dead === null || dead === undefined) {
    addError('ARCHIVE_NOT_SEALED', '死档案不存在（dead-archive.json），档案未封存', '先完成六步建档并确认', { path: paths.deadArchivePath });
  } else if (isRecord(dead) && typeof dead.schema === 'string' && dead.schema !== DEAD_ARCHIVE_SCHEMA) {
    addError('UNSUPPORTED_SCHEMA_VERSION', `死档案 schema 不支持：${dead.schema}（期望 ${DEAD_ARCHIVE_SCHEMA}）`, '升级插件或迁移档案', { path: paths.deadArchivePath, schema: dead.schema });
  } else if (!isRecord(dead) || typeof dead.persona !== 'string' || !isRecord(dead.fields)) {
    addError('FILE_CORRUPT', '死档案形状不对（缺 persona/fields）', '修复死档案', { path: paths.deadArchivePath });
  }

  // 4) snapshot 存在、schema 正确、关键字段完整（不补默认数值）。
  let snapshot;
  let snapshotCompletion = null;
  try {
    snapshot = readJson(paths.snapshotPath);
  } catch (error) {
    addError('SNAPSHOT_BROKEN', `断面 JSON 损坏（${paths.snapshotPath}）：${error instanceof Error ? error.message : String(error)}`, '修复断面文件或重新建档', { path: paths.snapshotPath });
    snapshot = undefined;
  }
  // 4a) 已封存旧档案：锁内自动补齐缺失的输入/状态（幂等；失败只留诊断且不改 snapshot）。
  if (manifest.state.sealed === true && isRecord(dead) && isRecord(snapshot)
    && (typeof snapshot.schema !== 'string' || snapshot.schema === SNAPSHOT_SCHEMA)) {
    try {
      if (typeof store.withArchiveLock !== 'function') throw new Error('ArchiveStore 缺少 withArchiveLock，无法锁内回填');
      const { ensureSnapshotCompleteLocked } = loadSync('./init-snapshot.js');
      snapshotCompletion = await store.withArchiveLock(archiveId, { ownerSessionId: 'preflight:snapshot-backfill' }, () => ensureSnapshotCompleteLocked({
        runtimeDir,
        ...(typeof deps.dataDir === 'string' && deps.dataDir.trim() !== '' ? { dataDir: deps.dataDir.trim() } : {}),
        ...(typeof deps.nowSeconds === 'function' ? { nowSeconds: deps.nowSeconds() } : {}),
        io: deps.io ?? NODE_IO,
      }));
      if (snapshotCompletion?.ok === true && snapshotCompletion.changed === true) {
        snapshot = readJson(paths.snapshotPath);
      }
    } catch (error) {
      const info = error instanceof XinyunError
        ? error.toJSON()
        : { code: 'SNAPSHOT_BACKFILL_FAILED', message: error instanceof Error ? error.message : String(error) };
      snapshotCompletion = { ok: false, exists: true, changed: false, complete: false, error: info };
      addError(info.code ?? 'SNAPSHOT_BACKFILL_FAILED', `旧档案断面补全失败：${info.message ?? String(error)}`, '修复断面/数据件后重试', { path: paths.snapshotPath, cause: info });
    }
  }
  if (snapshot === null || snapshot === undefined) {
    addError('SNAPSHOT_INCOMPLETE', '断面不存在（snapshot.json）', '先完成建档确认', { path: paths.snapshotPath });
  } else if (!isRecord(snapshot)) {
    addError('SNAPSHOT_BROKEN', '断面不是 JSON 对象', '修复断面文件', { path: paths.snapshotPath });
  } else {
    if (typeof snapshot.schema === 'string' && snapshot.schema !== SNAPSHOT_SCHEMA) {
      addError('UNSUPPORTED_SCHEMA_VERSION', `断面 schema 不支持：${snapshot.schema}（期望 ${SNAPSHOT_SCHEMA}）`, '升级插件或迁移档案', { path: paths.snapshotPath, schema: snapshot.schema });
    } else if (typeof snapshot.schema !== 'string') {
      addError('SNAPSHOT_BROKEN', '断面缺 schema', '修复断面文件', { path: paths.snapshotPath });
    }
    const missing = [];
    if (typeof snapshot.classId !== 'string' || snapshot.classId.trim() === '') missing.push('classId');
    if (typeof snapshot.at !== 'number' || !Number.isFinite(snapshot.at)) missing.push('at');
    if (!isRecord(snapshot.world)) missing.push('world');
    if (!isRecord(snapshot.character)) missing.push('character');
    if (missing.length > 0) {
      addError('SNAPSHOT_INCOMPLETE', `断面缺关键字段：${missing.join('、')}（不补默认值）`, '修复断面或重新建档', { path: paths.snapshotPath, missing });
    }
  }

  // 5) session.cwd realpath == 档案 workspace path。
  const inputCwd = typeof input.cwd === 'string' && input.cwd.trim() !== '' ? input.cwd.trim() : '';
  if (inputCwd === '') {
    addError('SESSION_CWD_MISMATCH', '开聊必须显式给出 session.cwd（不允许依赖进程 cwd）', '用绑定该档案 workspace 的会话开聊');
  } else {
    let cwdReal;
    let wsReal;
    try { cwdReal = realpath(resolve(inputCwd)); } catch (error) { cwdReal = `<无法解析:${String(inputCwd)}>`; void error; }
    try { wsReal = realpath(resolve(workspacePath)); } catch (error) { wsReal = `<无法解析:${String(workspacePath)}>`; void error; }
    if (cwdReal !== wsReal) {
      addError('SESSION_CWD_MISMATCH', `会话 cwd（${cwdReal}）与档案 workspace（${wsReal}）不一致`, '新建并绑定该档案 workspace 的 xinyun-role 会话', { cwd: cwdReal, expected: wsReal });
    }
  }

  // 6) agentPreset 投影必须是 xinyun-role。
  if (!isXinyunRolePreset(input.agentPreset)) {
    addError('SESSION_PRESET_MISMATCH', `会话 agentPreset 不是 ${XINYUN_ROLE_PRESET_ID}（实得 ${JSON.stringify(input.agentPreset ?? null)}）`, '换用 xinyun-role preset 的会话', { expected: XINYUN_ROLE_PRESET_ID, actual: input.agentPreset ?? null });
  }

  // 7) 档案锁可获取（单写者；拿不到就失败不进模型）。
  let lockOk = true;
  try {
    if (typeof deps.lockProbe === 'function') {
      lockOk = await deps.lockProbe(archiveId) !== false;
    } else if (typeof store.acquireArchiveLock === 'function') {
      const handle = store.acquireArchiveLock(archiveId, { ownerSessionId: 'preflight:probe' });
      try { lockOk = handle !== null && typeof handle === 'object'; }
      finally { if (handle && typeof handle.release === 'function') handle.release(); }
    }
  } catch (error) {
    lockOk = false;
    if (!(error instanceof XinyunError) || error.code !== 'ARCHIVE_BUSY') {
      warnings.push({ code: 'LOCK_PROBE_ERROR', message: `锁探测异常：${error instanceof Error ? error.message : String(error)}` });
    }
  }
  if (!lockOk) {
    addError('ARCHIVE_BUSY', '档案锁被占用，上一轮尚未提交', '等待上一轮完成后重试', { archiveId });
  }

  // 8) 模型选择可用。
  const model = typeof input.model === 'string' && input.model.trim() !== '' ? input.model.trim() : '';
  if (model === '') {
    addError('MODEL_NOT_CONFIGURED', '未选定模型（model 为空）', '在 DSH 侧选择可用模型');
  } else if (typeof deps.modelAvailable === 'function') {
    let available;
    try { available = await deps.modelAvailable({ model, sessionId }); }
    catch (error) { available = false; warnings.push({ code: 'MODEL_PROBE_ERROR', message: error instanceof Error ? error.message : String(error) }); }
    if (available !== true) {
      addError('MODEL_NOT_CONFIGURED', `模型不可用或未配置：${model}`, '在 DSH 侧检查模型选择与凭据', { model });
    }
  } else {
    warnings.push({ code: 'MODEL_AVAILABILITY_UNPROBED', message: '未注入 modelAvailable，仅校验了 model 非空' });
  }

  return {
    ok: errors.length === 0,
    archiveId,
    sessionId,
    archiveIdResolved: archiveId,
    runtimeDir,
    workspacePath,
    manifest,
    snapshot: snapshot ?? null,
    snapshotCompletion,
    errors,
    warnings,
  };
}

/** 失败即抛统一错误信封（取第一个错误为主码，全部错误进 detail）；成功返回原 result。 */
export function assertPreflightOk(result) {
  if (result && result.ok === true) return result;
  const errors = Array.isArray(result?.errors) ? result.errors : [{ code: 'PREFLIGHT_FAILED', message: '预检失败' }];
  const first = errors[0] ?? { code: 'PREFLIGHT_FAILED', message: '预检失败' };
  throw new XinyunError(first.code, first.message, {
    stage: 'preflight',
    archiveId: result?.archiveId ?? null,
    sessionId: result?.sessionId ?? null,
    retryable: first.code === 'ARCHIVE_BUSY',
    detail: { errors, warnings: result?.warnings ?? [] },
    ...(first.fix === undefined ? {} : { fix: first.fix }),
  });
}

/** 便捷：preflight + assert，一次调用。 */
export async function preflightOrThrow(input, deps) {
  return assertPreflightOk(await preflight(input, deps));
}
