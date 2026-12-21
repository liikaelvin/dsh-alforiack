/**
 * lib/archive-store.js —— 档案存储（设计文档 §1.2 / §2.3）
 *
 * 职责：
 *  - 档案 = 一个 workspace 目录：<archivesRoot>/<archiveId>/，runtimeDir = <workspace>/app/runtime；
 *  - manifest schema：<runtimeDir>/xinyun/archive-manifest.json（xinyun-archive/v1）；
 *  - 产品级索引 archives/index.json：xinyun-archives/v1 → v2（带备份、原子替换）；
 *  - 单写者锁：<runtimeDir>/xinyun/locks/archive.lock（wx 独占创建，含 owner/pid/acquiredAt/txid/leaseUntil）；
 *  - 原子写：复用 ../../app/dist 的已编译 writeJsonAtomic/readJsonFile（.tmp → rename → 回读逐字校验）。
 *
 * 路径纪律：所有路径由构造参数 archivesRoot 显式注入并推导，读写函数显式接收 runtimeDir，不依赖 cwd。
 */

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, readdirSync, openSync, writeSync, closeSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

import { writeJsonAtomic, readJsonFile, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { canonicalize } from '../../../app/dist/core/shared/fingerprint.js';
import { XinyunError } from './errors.js';

export const ARCHIVE_INDEX_SCHEMA_V1 = 'xinyun-archives/v1';
export const ARCHIVE_INDEX_SCHEMA_V2 = 'xinyun-archives/v2';
export const ARCHIVE_MANIFEST_SCHEMA = 'xinyun-archive/v1';
export const ARCHIVE_MANIFEST_FILE = 'archive-manifest.json';
export const ARCHIVE_MANIFEST_RELATIVE = 'xinyun/archive-manifest.json';
export const DEFAULT_ENGINE_VERSION = 'xinyun-plugin/0.1.0';
export const DEFAULT_PRESET_ID = 'xinyun-role';
export const DEFAULT_LOCK_LEASE_SECONDS = 30;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function pathKey(value) {
  const resolved = resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** child 是否严格位于 parent 目录内（不含相等）。 */
function isStrictlyInside(parent, child) {
  const p = pathKey(parent);
  const c = pathKey(child);
  if (p === c) return false;
  const prefix = p.endsWith(sep) ? p : `${p}${sep}`;
  return c.startsWith(prefix);
}

/** 校验并规范化用户指定的工作区位置：必须是绝对路径（空/缺省由调用方处理）。 */
export function normalizeRequestedWorkspacePath(value, context = {}) {
  const { stage = 'archive', archiveId = null } = context;
  if (typeof value !== 'string' || value.trim() === '') {
    throw new XinyunError('ARCHIVE_PATH_INVALID', '工作区位置必须是非空绝对路径', {
      stage, archiveId, detail: { workspacePath: value ?? null },
      fix: '填写完整绝对路径（例如 D:\\心云\\小云），或使用「选择目录」',
    });
  }
  const raw = value.trim();
  if (!isAbsolute(raw)) {
    throw new XinyunError('ARCHIVE_PATH_INVALID', `工作区位置必须是绝对路径：${raw}`, {
      stage, archiveId, detail: { workspacePath: raw },
      fix: '填写完整绝对路径（例如 D:\\心云\\小云），不要用相对路径',
    });
  }
  return resolve(raw);
}

export function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** 规范化 JSON 的 sha256 哈希（带 `sha256:` 前缀；与键插入顺序无关）。 */
export function hashCanonical(value) {
  return `sha256:${sha256Hex(canonicalize(value))}`;
}

/** 档案某一 runtimeDir 下的全部显式路径（不读 cwd；runtimeDir 必须传入）。 */
export function xinyunPaths(runtimeDir) {
  if (typeof runtimeDir !== 'string' || runtimeDir.trim() === '') {
    throw new XinyunError('ARCHIVE_PATH_INVALID', 'runtimeDir 必须显式传入（不允许依赖 cwd）', { stage: 'archive' });
  }
  const root = runtimeDir;
  const metaDir = join(root, 'xinyun');
  return {
    runtimeDir: root,
    metaDir,
    manifestPath: join(metaDir, ARCHIVE_MANIFEST_FILE),
    initStatePath: join(metaDir, 'init-state.json'),
    renderDraftPath: join(metaDir, 'render-draft.json'),
    archiveDraftPath: join(metaDir, 'archive-draft.json'),
    locksDir: join(metaDir, 'locks'),
    archiveLockPath: join(metaDir, 'locks', 'archive.lock'),
    backupsDir: join(metaDir, 'backups'),
    snapshotPath: join(root, 'snapshot.json'),
    deadArchivePath: join(root, 'dead-archive.json'),
    draftPath: join(root, 'draft.json'),
    memoryPath: join(root, 'memory.json'),
    cognitionPath: join(root, 'cognition.json'),
    // 角色便签落点（cognition-side/v3；与原软件 app/runtime/cognition-side.json 同形状；只由权限层写）。
    cognitionSidePath: join(root, 'cognition-side.json'),
    // 日记落点（原软件 app/runtime/diary/<YYYY-MM-DD>.md；插件档案内 runtimeDir/diary）。
    diaryDir: join(root, 'diary'),
    identityPath: join(root, 'identity.json'),
    personaBlocksPath: join(root, 'persona-blocks.json'),
    turnsDir: join(root, 'turns'),
    birthTurnPath: join(root, 'turns', '0000.json'),
    // M1-B 首聊纵切：聊天记录 + 单写者提交账本（仍落在 xinyun 元数据目录，保持单一出口）。
    chatLogPath: join(root, 'chat-log.json'),
    turnCommitPath: join(metaDir, 'turn-commit.json'),
    // M2-A：会话 ↔ 档案 1:1 绑定（档案内 app/runtime/xinyun/session-binding.json，不写全局）。
    sessionBindingPath: join(metaDir, 'session-binding.json'),
    // M3-A：建档后自动 provisioning 的持久化状态/失败可重试读数（档案内，不写全局）。
    onboardingStatePath: join(metaDir, 'onboarding-state.json'),
    // M3-UI1b：已封存档案的独立编辑草稿（不改动封存产物，commit 成功后保留 committed 回执用于幂等重试）。
    editDraftPath: join(metaDir, 'edit-draft.json'),
    // 后台调度持久状态（fired/outbox/时间锚点；P0 后台跨时间闭环第一步）。
    schedulerStatePath: join(metaDir, 'scheduler-state.json'),
    // 空闲感受器运行态（仅指纹/采样/唤醒/结果/next reason；唯一活动源 pulse tick 写）。
    idleSensorStatePath: join(metaDir, 'idle-sensor-state.json'),
    // 空闲唤醒消息 outbox（DSH 会话无安全助手消息写入 API 时的显式待消费队列；不是第二记忆）。
    idleOutboxPath: join(metaDir, 'idle-outbox.json'),
    // 回合间隙「替身」生命周期运行态（armed/generation/时刻/原因；仅运行态，不是记忆，唯一脉冲据此门控）。
    idleUsherPath: join(metaDir, 'idle-usher.json'),
  };
}

function normalizeProvisionPatch(patch, archiveId = null) {
  if (!isRecord(patch)) {
    throw new XinyunError('INVALID_INPUT', 'provision 字段 patch 必须是对象', { stage: 'archive', archiveId });
  }
  const allowed = ['workspaceId', 'primarySessionId', 'pendingSessionId'];
  const normalized = {};
  for (const key of allowed) {
    if (patch[key] === undefined) continue;
    const value = patch[key];
    if (value === null) {
      normalized[key] = null;
      continue;
    }
    if (typeof value !== 'string' || value.trim() === '') {
      throw new XinyunError('INVALID_INPUT', `provision 字段 ${key} 必须是非空字符串或 null`, { stage: 'archive', archiveId });
    }
    normalized[key] = value.trim();
  }
  return normalized;
}

/** 轮档路径（<turn> 为 1 起的整数；0000 为出生基线）。 */
export function turnFilePath(runtimeDir, turn) {
  if (!Number.isInteger(turn) || turn < 1) {
    throw new XinyunError('INVALID_INPUT', `轮次必须是正整数：${String(turn)}`, { stage: 'commit' });
  }
  return join(xinyunPaths(runtimeDir).turnsDir, `${String(turn).padStart(4, '0')}.json`);
}

export function makeManifest(options = {}) {
  const archiveId = options.archiveId;
  const workspacePath = options.workspacePath;
  if (typeof archiveId !== 'string' || archiveId.trim() === '') {
    throw new XinyunError('INVALID_INPUT', 'makeManifest 需要 archiveId', { stage: 'archive' });
  }
  if (typeof workspacePath !== 'string' || workspacePath.trim() === '') {
    throw new XinyunError('ARCHIVE_PATH_INVALID', 'makeManifest 需要显式 workspacePath', { stage: 'archive', archiveId });
  }
  const manifest = {
    schema: ARCHIVE_MANIFEST_SCHEMA,
    archiveId,
    createdAt: options.createdAt ?? new Date().toISOString(),
    engineVersion: options.engineVersion ?? DEFAULT_ENGINE_VERSION,
    workspace: {
      path: workspacePath,
      ...(typeof options.workspaceId === 'string' && options.workspaceId !== '' ? { workspaceId: options.workspaceId } : {}),
    },
    presetId: options.presetId ?? DEFAULT_PRESET_ID,
    state: {
      sealed: false,
      sealedAtEpochSeconds: null,
      sealHash: null,
      snapshotTurn: null,
      revision: 0,
    },
    compat: {
      minReader: ARCHIVE_MANIFEST_SCHEMA,
      fileSchemas: {
        snapshot: 'snapshot/1',
        deadArchive: 'dead-archive/v1',
        memory: 'memory-library/v1',
      },
    },
  };
  return manifest;
}

/** 校验 manifest 形状；未知版本 fail-closed（UNSUPPORTED_SCHEMA_VERSION），坏形状 FILE_CORRUPT。 */
export function validateManifest(raw, context = {}) {
  const { archiveId = null, path = null, workspacePath = null } = context;
  const fail = (code, message, detail) => {
    throw new XinyunError(code, message, { stage: 'archive', archiveId, detail: detail ?? (path === null ? undefined : { path }) });
  };
  if (raw === null || raw === undefined) {
    fail('ARCHIVE_MANIFEST_MISSING', `档案 manifest 缺失${path === null ? '' : `（${path}）`}`);
  }
  if (!isRecord(raw)) fail('FILE_CORRUPT', `档案 manifest 不是 JSON 对象${path === null ? '' : `（${path}）`}`, path === null ? undefined : { path });
  if (typeof raw.schema !== 'string') fail('FILE_CORRUPT', `档案 manifest 缺 schema${path === null ? '' : `（${path}）`}`);
  if (raw.schema !== ARCHIVE_MANIFEST_SCHEMA) {
    fail('UNSUPPORTED_SCHEMA_VERSION', `不支持的 manifest schema：${raw.schema}（期望 ${ARCHIVE_MANIFEST_SCHEMA}）`, { path, schema: raw.schema });
  }
  if (typeof raw.archiveId !== 'string' || raw.archiveId.trim() === '') fail('FILE_CORRUPT', '档案 manifest 缺 archiveId');
  if (archiveId !== null && raw.archiveId !== archiveId) {
    fail('FILE_CORRUPT', `manifest.archiveId=${raw.archiveId} ≠ 请求档案 ${archiveId}`, { path, expected: archiveId, actual: raw.archiveId });
  }
  if (typeof raw.createdAt !== 'string' || raw.createdAt.trim() === '') fail('FILE_CORRUPT', 'manifest 缺 createdAt');
  if (typeof raw.engineVersion !== 'string' || raw.engineVersion.trim() === '') fail('FILE_CORRUPT', 'manifest 缺 engineVersion');
  if (!isRecord(raw.workspace) || typeof raw.workspace.path !== 'string' || raw.workspace.path.trim() === '') {
    fail('FILE_CORRUPT', 'manifest.workspace.path 缺失');
  }
  // M3-A：可选 provisioning 标识（旧 manifest 缺失仍合法；存在则严格校验）。
  if (raw.workspace.workspaceId !== undefined && (typeof raw.workspace.workspaceId !== 'string' || raw.workspace.workspaceId.trim() === '')) {
    fail('FILE_CORRUPT', 'manifest.workspace.workspaceId 必须是非空字符串');
  }
  for (const field of ['primarySessionId', 'pendingSessionId']) {
    if (raw.workspace[field] === undefined || raw.workspace[field] === null) continue;
    if (typeof raw.workspace[field] !== 'string' || raw.workspace[field].trim() === '') {
      fail('FILE_CORRUPT', `manifest.workspace.${field} 必须是非空字符串或 null`);
    }
  }
  if (workspacePath !== null && resolve(raw.workspace.path) !== resolve(workspacePath)) {
    fail('ARCHIVE_PATH_INVALID', `manifest.workspace.path=${raw.workspace.path} 与档案映射路径 ${workspacePath} 不一致`, { path, manifestPath: raw.workspace.path, expectedPath: workspacePath });
  }
  if (typeof raw.presetId !== 'string' || raw.presetId.trim() === '') fail('FILE_CORRUPT', 'manifest 缺 presetId');
  if (!isRecord(raw.state)) fail('FILE_CORRUPT', 'manifest 缺 state');
  if (typeof raw.state.sealed !== 'boolean') fail('FILE_CORRUPT', 'manifest.state.sealed 必须是布尔');
  if (!Number.isInteger(raw.state.revision) || raw.state.revision < 0) fail('FILE_CORRUPT', 'manifest.state.revision 必须是非负整数');
  if (!(raw.state.sealedAtEpochSeconds === null || Number.isFinite(raw.state.sealedAtEpochSeconds))) {
    fail('FILE_CORRUPT', 'manifest.state.sealedAtEpochSeconds 必须是数字或 null');
  }
  if (!(raw.state.sealHash === null || typeof raw.state.sealHash === 'string')) {
    fail('FILE_CORRUPT', 'manifest.state.sealHash 必须是字符串或 null');
  }
  if (!(raw.state.snapshotTurn === null || Number.isInteger(raw.state.snapshotTurn))) {
    fail('FILE_CORRUPT', 'manifest.state.snapshotTurn 必须是整数或 null');
  }
  if (!isRecord(raw.compat) || typeof raw.compat.minReader !== 'string' || !isRecord(raw.compat.fileSchemas)) {
    fail('FILE_CORRUPT', 'manifest.compat 形状不对');
  }
  return raw;
}

function assertArchiveId(archiveId) {
  if (typeof archiveId !== 'string' || archiveId.trim() === '') {
    throw new XinyunError('ARCHIVE_PATH_INVALID', 'archiveId 必须是非空字符串', { stage: 'archive' });
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(archiveId) || archiveId.includes('..')) {
    throw new XinyunError('ARCHIVE_PATH_INVALID', `非法 archiveId：${archiveId}`, { stage: 'archive', archiveId });
  }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== 'ESRCH';
  }
}

export class ArchiveStore {
  /**
   * @param {{
   *   archivesRoot: string,
   *   workspaceRoot?: string,
   *   engineVersion?: string,
   *   presetId?: string,
   *   io?: typeof NODE_IO,
   *   clock?: () => number,
   *   nowIso?: () => string,
   *   lockLeaseSeconds?: number,
   *   pid?: number,
   * }} options
   */
  constructor(options = {}) {
    if (typeof options.archivesRoot !== 'string' || options.archivesRoot.trim() === '') {
      throw new XinyunError('ARCHIVE_PATH_INVALID', 'ArchiveStore 需要显式注入 archivesRoot（拒绝依赖 cwd）', { stage: 'archive' });
    }
    this.archivesRoot = resolve(options.archivesRoot);
    // 全局统一工作区根（可选）。配置后：所有档案都由软件建在 <workspaceRoot>/<archiveId> 下，
    // 不再接受逐档案自定义位置（档案位置由软件统一管理）。
    this.workspaceRoot = typeof options.workspaceRoot === 'string' && options.workspaceRoot.trim() !== ''
      ? resolve(options.workspaceRoot)
      : null;
    this.engineVersion = options.engineVersion ?? DEFAULT_ENGINE_VERSION;
    this.presetId = options.presetId ?? DEFAULT_PRESET_ID;
    this.io = options.io ?? NODE_IO;
    this.clock = options.clock ?? (() => Math.floor(Date.now() / 1000));
    this.nowIso = options.nowIso ?? (() => new Date().toISOString());
    this.lockLeaseSeconds = Number.isFinite(options.lockLeaseSeconds) ? options.lockLeaseSeconds : DEFAULT_LOCK_LEASE_SECONDS;
    this.lockPid = Number.isInteger(options.pid) ? options.pid : process.pid;
    this.indexPath = join(this.archivesRoot, 'index.json');
    this.indexLockPath = join(this.archivesRoot, '.locks', 'archives-index.lock');
    this.indexBackupV1Path = join(this.archivesRoot, 'index.v1.bak.json');
  }

  /** 运行时切换全局统一工作区根（共享工作区设置保存成功后调用；null 表示未配置）。 */
  setWorkspaceRoot(value) {
    this.workspaceRoot = typeof value === 'string' && value.trim() !== ''
      ? resolve(value)
      : null;
    return this.workspaceRoot;
  }

  _nowSeconds() {
    const value = this.clock();
    const seconds = typeof value === 'number' ? value : value?.epochSeconds;
    if (!Number.isFinite(seconds)) throw new XinyunError('INVALID_INPUT', 'clock 必须返回 epoch 秒', { stage: 'archive' });
    return Math.floor(seconds);
  }

  /** 旧档案/未入索引档案的默认位置：<root>/<archiveId>（root 优先全局 workspaceRoot，缺省回退 archivesRoot）。 */
  defaultWorkspacePathOf(archiveId) {
    assertArchiveId(archiveId);
    const base = this.workspaceRoot ?? this.archivesRoot;
    const workspacePath = resolve(base, archiveId);
    if (workspacePath !== base && !workspacePath.startsWith(`${base}${sep}`)) {
      throw new XinyunError('ARCHIVE_PATH_INVALID', `档案路径越出工作区根：${workspacePath}`, { stage: 'archive', archiveId });
    }
    return workspacePath;
  }

  /**
   * 档案当前工作区目录：以索引条目的绝对 path 为准（用户建档时指定的位置）；
   * 未入索引的旧/迁移路径回退到 <archivesRoot>/<archiveId>。
   */
  workspacePathOf(archiveId) {
    assertArchiveId(archiveId);
    const index = this.readIndex();
    const entry = index.list.find((item) => item.id === archiveId);
    if (entry !== undefined) {
      if (typeof entry.path !== 'string' || entry.path === '' || !isAbsolute(entry.path)) {
        throw new XinyunError('ARCHIVE_PATH_INVALID', `索引中档案路径无效（必须是绝对路径）：${String(entry.path)}`, {
          stage: 'archive', archiveId, detail: { archiveId, entryPath: entry.path ?? null },
        });
      }
      return resolve(entry.path);
    }
    return this.defaultWorkspacePathOf(archiveId);
  }

  runtimeDirOf(archiveId) {
    return join(this.workspacePathOf(archiveId), 'app', 'runtime');
  }

  _readJson(file, options = {}) {
    const { stage = 'archive', archiveId = null } = options;
    try {
      return readJsonFile(file, this.io);
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('FILE_CORRUPT', `文件损坏或不是合法 JSON：${file}（${error instanceof Error ? error.message : String(error)}）`, {
        stage, archiveId, detail: { path: file }, cause: error,
      });
    }
  }

  _writeJson(file, value, options = {}) {
    const { stage = 'archive', archiveId = null } = options;
    try {
      return writeJsonAtomic(file, value, this.io);
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('ARCHIVE_WRITE_FAILED', `原子写失败：${file}（${error instanceof Error ? error.message : String(error)}）`, {
        stage, archiveId, retryable: true, detail: { path: file }, cause: error,
      });
    }
  }

  // ── 单写者锁 ────────────────────────────────────────────────────────────────

  _acquireLockAt(lockPath, owner = {}, meta = {}) {
    const parent = dirname(lockPath);
    if (!this.io.existsSync(parent)) this.io.mkdirSync(parent, { recursive: true });
    const now = this._nowSeconds();
    const txid = typeof owner.txid === 'string' && owner.txid !== '' ? owner.txid : randomBytes(8).toString('hex');
    const info = {
      ownerSessionId: owner.ownerSessionId ?? null,
      pid: this.lockPid,
      acquiredAt: now,
      txid,
      leaseUntil: now + (Number.isFinite(owner.leaseSeconds) ? owner.leaseSeconds : this.lockLeaseSeconds),
    };
    const tryCreate = () => {
      let fd = null;
      try {
        fd = openSync(lockPath, 'wx');
        writeSync(fd, `${JSON.stringify(info)}\n`, 'utf8');
        closeSync(fd);
        fd = null;
        return true;
      } catch (error) {
        if (fd !== null) {
          try { closeSync(fd); } catch { /* 已关闭/句柄失败 */ }
          // 写入中途失败会留下空锁文件：主动清理，避免锁残留。
          try { rmSync(lockPath, { force: true }); } catch { /* 清理失败由租约判定兜底 */ }
        }
        if (error?.code === 'EEXIST') return false;
        throw new XinyunError('ARCHIVE_WRITE_FAILED', `创建档案锁失败（${lockPath}）：${error instanceof Error ? error.message : String(error)}`, {
          stage: 'archive', archiveId: meta.archiveId ?? null, retryable: true, detail: { lockPath }, cause: error,
        });
      }
    };

    if (!tryCreate()) {
      let existing = null;
      try {
        existing = JSON.parse(this.io.readFileSync(lockPath, 'utf8'));
      } catch {
        existing = null;
      }
      const holderPid = existing?.pid;
      const expired = existing === null
        || !Number.isFinite(existing.leaseUntil)
        || now >= existing.leaseUntil
        || !pidAlive(holderPid);
      if (!expired) {
        throw new XinyunError('ARCHIVE_BUSY', `档案锁被占用（pid=${String(holderPid)}，owner=${String(existing.ownerSessionId ?? '')}，leaseUntil=${String(existing.leaseUntil)}）`, {
          stage: 'archive', archiveId: meta.archiveId ?? null, retryable: true,
          detail: { lockPath, holder: existing }, fix: '等待上一写者完成或租约过期后重试',
        });
      }
      try { this.io.rmSync(lockPath, { force: true }); } catch { /* 下一轮 wx 会再次判定 */ }
      if (!tryCreate()) {
        let holder = null;
        try { holder = JSON.parse(this.io.readFileSync(lockPath, 'utf8')); } catch { /* ignore */ }
        throw new XinyunError('ARCHIVE_BUSY', '档案锁竞争失败：另一写者刚刚取得锁', {
          stage: 'archive', archiveId: meta.archiveId ?? null, retryable: true, detail: { lockPath, holder },
        });
      }
    }

    return { lockPath, lockPathInfo: info, txid, released: () => false, release: () => {} , _state: { released: false } };
  }

  /**
   * 取得档案锁（单写者）。失败抛 ARCHIVE_BUSY（retryable=true）。
   * @returns {{lockPath: string, txid: string, info: object, release: () => void, released: () => boolean}}
   */
  acquireArchiveLock(archiveId, owner = {}) {
    const runtimeDir = this.runtimeDirOf(archiveId);
    const lockPath = xinyunPaths(runtimeDir).archiveLockPath;
    const acquired = this._acquireLockAt(lockPath, owner, { archiveId });
    const self = this;
    const handle = {
      lockPath,
      txid: acquired.txid,
      info: acquired.lockPathInfo,
      released: () => acquired._state.released,
      release: () => {
        if (acquired._state.released) return;
        acquired._state.released = true;
        let current = null;
        try { current = JSON.parse(self.io.readFileSync(lockPath, 'utf8')); } catch { current = null; }
        // 文件仍属本次持锁（txid 一致）或已损坏读不出时都清理；只有明确属于别的持锁者才保留。
        if (current === null || current.txid === acquired.txid) {
          try { self.io.rmSync(lockPath, { force: true }); } catch { /* 释放失败不掩盖调用方结果（租约过期兜底） */ }
        }
      },
    };
    return handle;
  }

  withArchiveLockSync(archiveId, owner, fn) {
    const handle = this.acquireArchiveLock(archiveId, owner);
    try {
      return fn();
    } finally {
      handle.release();
    }
  }

  async withArchiveLock(archiveId, owner, fn) {
    const handle = this.acquireArchiveLock(archiveId, owner);
    try {
      return await fn();
    } finally {
      handle.release();
    }
  }

  withLock(archiveId, owner, fn) {
    return this.withArchiveLock(archiveId, owner, fn);
  }

  _withIndexLockSync(owner, fn) {
    const acquired = this._acquireLockAt(this.indexLockPath, owner ?? { ownerSessionId: 'archive-store' }, {});
    const self = this;
    const handle = {
      release: () => {
        if (acquired._state.released) return;
        acquired._state.released = true;
        let current = null;
        try { current = JSON.parse(self.io.readFileSync(self.indexLockPath, 'utf8')); } catch { current = null; }
        if (current === null || current.txid === acquired.txid) {
          try { self.io.rmSync(self.indexLockPath, { force: true }); } catch { /* 释放失败保留给租约判定 */ }
        }
      },
    };
    try {
      return fn();
    } finally {
      handle.release();
    }
  }

  // ── 索引 index.json v1 ↔ v2 ────────────────────────────────────────────────

  _emptyIndex() {
    return { schema: ARCHIVE_INDEX_SCHEMA_V2, revision: 0, current: null, list: [] };
  }

  _validateIndexV2(raw, path = this.indexPath) {
    if (!isRecord(raw)) {
      throw new XinyunError('FILE_CORRUPT', `档案索引不是 JSON 对象（${path}）`, { stage: 'archive', detail: { path } });
    }
    if (typeof raw.schema !== 'string') {
      throw new XinyunError('FILE_CORRUPT', `档案索引缺 schema（${path}）`, { stage: 'archive', detail: { path } });
    }
    if (raw.schema !== ARCHIVE_INDEX_SCHEMA_V2) {
      throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `不支持的档案索引 schema：${raw.schema}（期望 ${ARCHIVE_INDEX_SCHEMA_V2}）`, {
        stage: 'archive', detail: { path, schema: raw.schema },
      });
    }
    if (!Number.isInteger(raw.revision) || raw.revision < 0) {
      throw new XinyunError('FILE_CORRUPT', `档案索引 revision 必须是非负整数（${path}）`, { stage: 'archive', detail: { path } });
    }
    if (!(raw.current === null || typeof raw.current === 'string')) {
      throw new XinyunError('FILE_CORRUPT', `档案索引 current 必须是字符串或 null（${path}）`, { stage: 'archive', detail: { path } });
    }
    if (!Array.isArray(raw.list)) {
      throw new XinyunError('FILE_CORRUPT', `档案索引 list 必须是数组（${path}）`, { stage: 'archive', detail: { path } });
    }
    for (const [index, item] of raw.list.entries()) {
      if (!isRecord(item) || typeof item.id !== 'string' || item.id === '' || typeof item.name !== 'string'
        || typeof item.path !== 'string' || item.path === '' || !Number.isInteger(item.revision) || item.revision < 0) {
        throw new XinyunError('FILE_CORRUPT', `档案索引 list[${index}] 形状不对（${path}）`, { stage: 'archive', detail: { path, index } });
      }
      if (!isAbsolute(item.path)) {
        throw new XinyunError('FILE_CORRUPT', `档案索引 list[${index}].path 必须是绝对路径（${path}）`, { stage: 'archive', detail: { path, index, entryPath: item.path } });
      }
      if (item.workspaceId !== undefined && item.workspaceId !== null
        && (typeof item.workspaceId !== 'string' || item.workspaceId.trim() === '')) {
        throw new XinyunError('FILE_CORRUPT', `档案索引 list[${index}].workspaceId 必须是非空字符串或 null（${path}）`, { stage: 'archive', detail: { path, index } });
      }
      for (const field of ['primarySessionId', 'pendingSessionId']) {
        if (item[field] === undefined || item[field] === null) continue;
        if (typeof item[field] !== 'string' || item[field].trim() === '') {
          throw new XinyunError('FILE_CORRUPT', `档案索引 list[${index}].${field} 必须是非空字符串或 null（${path}）`, { stage: 'archive', detail: { path, index } });
        }
      }
    }
    return raw;
  }

  _computeV2FromV1(v1) {
    if (!isRecord(v1) || !Array.isArray(v1.list)) {
      throw new XinyunError('FILE_CORRUPT', `v1 档案索引形状不对（${this.indexPath}）`, { stage: 'archive', detail: { path: this.indexPath } });
    }
    const list = v1.list.map((item, index) => {
      if (!isRecord(item) || typeof item.id !== 'string' || item.id === '' || typeof item.name !== 'string') {
        throw new XinyunError('FILE_CORRUPT', `v1 索引 list[${index}] 形状不对（${this.indexPath}）`, { stage: 'archive', detail: { path: this.indexPath, index } });
      }
      const path = this.defaultWorkspacePathOf(item.id);
      const runtimeDir = join(path, 'app', 'runtime');
      if (!existsSync(runtimeDir)) {
        throw new XinyunError('ARCHIVE_NOT_FOUND', `迁移 v1→v2 失败：档案 ${item.id} 的 app/runtime 不存在（${runtimeDir}）`, {
          stage: 'archive', archiveId: item.id, detail: { archiveId: item.id, path, runtimeDir },
        });
      }
      let revision = 0;
      try {
        const manifest = this.readManifest(item.id, runtimeDir, path);
        revision = manifest.state.revision;
      } catch (error) {
        if (!(error instanceof XinyunError) || error.code !== 'ARCHIVE_MANIFEST_MISSING') throw error;
      }
      return { ...item, path, revision };
    });
    return {
      schema: ARCHIVE_INDEX_SCHEMA_V2,
      revision: 1,
      // 最新决策：不再维护“全局当前档案”指针；迁移后 current 固定为 null（字段保留以兼容 v2 形状）。
      current: null,
      list,
    };
  }

  _readIndexRaw() {
    const raw = this._readJson(this.indexPath);
    if (raw === null) return null;
    return raw;
  }

  _loadIndexUnlocked() {
    const raw = this._readIndexRaw();
    if (raw === null) return this._emptyIndex();
    if (!isRecord(raw) || typeof raw.schema !== 'string') {
      throw new XinyunError('FILE_CORRUPT', `档案索引缺 schema（${this.indexPath}）`, { stage: 'archive', detail: { path: this.indexPath } });
    }
    if (raw.schema === ARCHIVE_INDEX_SCHEMA_V2) return this._validateIndexV2(raw);
    if (raw.schema !== ARCHIVE_INDEX_SCHEMA_V1) {
      throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `不支持的档案索引 schema：${raw.schema}`, {
        stage: 'archive', detail: { path: this.indexPath, schema: raw.schema },
      });
    }
    const migrated = this._computeV2FromV1(raw);
    if (!existsSync(this.indexBackupV1Path)) this._writeJson(this.indexBackupV1Path, raw, { stage: 'archive' });
    this._writeJson(this.indexPath, migrated, { stage: 'archive' });
    return migrated;
  }

  /** 读取产品级索引（v2）；若盘上是 v1 则在索引锁内迁移并返回 v2。 */
  readIndex() {
    const raw = this._readIndexRaw();
    if (raw === null) return this._emptyIndex();
    if (isRecord(raw) && raw.schema === ARCHIVE_INDEX_SCHEMA_V2) return this._validateIndexV2(raw);
    return this._withIndexLockSync({ ownerSessionId: 'archive-store:migrate-index' }, () => this._loadIndexUnlocked());
  }

  migrateIndexV1ToV2() {
    return this._withIndexLockSync({ ownerSessionId: 'archive-store:migrate-index' }, () => {
      const before = this._readIndexRaw();
      if (before === null) return { migrated: false, index: this._emptyIndex() };
      if (isRecord(before) && before.schema === ARCHIVE_INDEX_SCHEMA_V2) {
        return { migrated: false, index: this._validateIndexV2(before) };
      }
      if (!isRecord(before) || before.schema !== ARCHIVE_INDEX_SCHEMA_V1) {
        throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `不支持的档案索引 schema：${String(before?.schema)}`, {
          stage: 'archive', detail: { path: this.indexPath, schema: before?.schema },
        });
      }
      const index = this._loadIndexUnlocked();
      return { migrated: true, index };
    });
  }

  list() {
    return this.readIndex().list.map((item) => ({ ...item }));
  }

  get(archiveId) {
    assertArchiveId(archiveId);
    const index = this.readIndex();
    const entry = index.list.find((item) => item.id === archiveId);
    if (entry === undefined) {
      throw new XinyunError('ARCHIVE_NOT_FOUND', `档案不存在：${archiveId}`, { stage: 'archive', archiveId, detail: { archiveId } });
    }
    const workspacePath = this.workspacePathOf(archiveId);
    if (resolve(entry.path) !== workspacePath) {
      throw new XinyunError('ARCHIVE_PATH_INVALID', `索引中档案路径与映射不一致：${entry.path} ≠ ${workspacePath}`, {
        stage: 'archive', archiveId, detail: { archiveId, entryPath: entry.path, expectedPath: workspacePath },
      });
    }
    const runtimeDir = this.runtimeDirOf(archiveId);
    const manifest = this.readManifest(archiveId, runtimeDir);
    return {
      archiveId,
      name: entry.name,
      workspacePath,
      runtimeDir,
      entry: structuredClone(entry),
      manifest,
    };
  }

  create(input = {}) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (name === '') {
      throw new XinyunError('INVALID_INPUT', '创建档案需要非空 name', { stage: 'archive' });
    }
    const archiveId = typeof input.id === 'string' && input.id !== ''
      ? input.id
      : `a-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    assertArchiveId(archiveId);

    // 配置了全局 workspaceRoot 时，档案位置完全由软件管理：忽略调用方传的逐档案 workspacePath。
    const hasRequestedPath = this.workspaceRoot === null && input.workspacePath !== undefined && input.workspacePath !== null;
    let workspacePath;
    if (hasRequestedPath) {
      workspacePath = normalizeRequestedWorkspacePath(input.workspacePath, { stage: 'archive', archiveId });
      if (pathKey(workspacePath) === pathKey(this.archivesRoot)) {
        throw new XinyunError('ARCHIVE_PATH_INVALID', `工作区位置不能是档案库根目录：${workspacePath}`, {
          stage: 'archive', archiveId, detail: { workspacePath },
          fix: '请选择一个新的空目录或子目录作为该档案的专属工作区',
        });
      }
    } else {
      workspacePath = this.defaultWorkspacePathOf(archiveId);
    }
    const runtimeDir = join(workspacePath, 'app', 'runtime');

    return this._withIndexLockSync({ ownerSessionId: 'archive-store:create' }, () => {
      const index = this._loadIndexUnlocked();
      if (index.list.some((item) => item.id === archiveId)) {
        throw new XinyunError('ARCHIVE_EXISTS', `档案已存在：${archiveId}（${workspacePath}）`, {
          stage: 'archive', archiveId, detail: { archiveId, workspacePath },
        });
      }
      for (const item of index.list) {
        const otherPath = item.path;
        if (pathKey(otherPath) === pathKey(workspacePath)) {
          throw new XinyunError('ARCHIVE_EXISTS', `工作区位置已被现有档案 ${item.id} 使用：${workspacePath}`, {
            stage: 'archive', archiveId, detail: { archiveId, workspacePath, conflictArchiveId: item.id },
            fix: '换一个独立目录（每个档案必须有自己的工作区位置）',
          });
        }
        if (isStrictlyInside(otherPath, workspacePath)) {
          throw new XinyunError('ARCHIVE_PATH_INVALID', `工作区位置不能位于其它档案目录内（${item.id}）：${workspacePath}`, {
            stage: 'archive', archiveId, detail: { archiveId, workspacePath, conflictArchiveId: item.id },
            fix: '换一个独立目录（不要放在其它档案的工作区里）',
          });
        }
        if (isStrictlyInside(workspacePath, otherPath)) {
          throw new XinyunError('ARCHIVE_PATH_INVALID', `工作区位置不能包含其它档案目录（${item.id}）：${workspacePath}`, {
            stage: 'archive', archiveId, detail: { archiveId, workspacePath, conflictArchiveId: item.id },
            fix: '换一个独立目录（不要用包含已有档案的父目录）',
          });
        }
      }
      let existedBefore = false;
      if (existsSync(workspacePath)) {
        if (!hasRequestedPath) {
          throw new XinyunError('ARCHIVE_EXISTS', `档案已存在：${archiveId}（${workspacePath}）`, {
            stage: 'archive', archiveId, detail: { archiveId, workspacePath },
          });
        }
        let isDir = false;
        try { isDir = statSync(workspacePath).isDirectory(); } catch { isDir = false; }
        if (!isDir) {
          throw new XinyunError('ARCHIVE_EXISTS', `工作区位置已存在且不是目录：${workspacePath}`, {
            stage: 'archive', archiveId, detail: { archiveId, workspacePath },
            fix: '选择一个不存在的目录或空文件夹',
          });
        }
        const entries = readdirSync(workspacePath);
        if (entries.length > 0) {
          throw new XinyunError('ARCHIVE_EXISTS', `工作区目录已存在且非空：${workspacePath}`, {
            stage: 'archive', archiveId, detail: { archiveId, workspacePath, entryCount: entries.length },
            fix: '选择一个不存在的目录或空文件夹（不会覆盖已有内容）',
          });
        }
        existedBefore = true;
      }
      const createdAt = typeof input.createdAt === 'string' && input.createdAt !== '' ? input.createdAt : this.nowIso();
      const manifest = makeManifest({
        archiveId,
        workspacePath,
        createdAt,
        engineVersion: this.engineVersion,
        presetId: this.presetId,
        ...(typeof input.workspaceId === 'string' ? { workspaceId: input.workspaceId } : {}),
      });
      validateManifest(manifest, { archiveId, workspacePath, path: xinyunPaths(runtimeDir).manifestPath });

      const manifestPath = xinyunPaths(runtimeDir).manifestPath;
      const cleanupPartial = () => {
        try {
          if (!existedBefore) rmSync(workspacePath, { recursive: true, force: true });
          else {
            const appDir = join(workspacePath, 'app');
            if (existsSync(appDir)) rmSync(appDir, { recursive: true, force: true });
          }
        } catch { /* 回滚失败不掩盖原始错误 */ }
      };
      const entry = {
        id: archiveId,
        name,
        path: workspacePath,
        revision: manifest.state.revision,
        createdAt,
        lastUsedAt: createdAt,
        ...(typeof input.workspaceId === 'string' && input.workspaceId !== '' ? { workspaceId: input.workspaceId } : {}),
      };
      const nextIndex = {
        schema: ARCHIVE_INDEX_SCHEMA_V2,
        revision: (index.revision ?? 0) + 1,
        // 最新决策：多档案各自独立，无全局 current 档案；保留字段为 null 仅兼容 v2 schema。
        current: null,
        list: [...index.list, entry],
      };
      this._validateIndexV2(nextIndex);
      try {
        this._writeJson(manifestPath, manifest, { stage: 'archive', archiveId });
      } catch (error) {
        cleanupPartial();
        throw error;
      }
      try {
        this._writeJson(this.indexPath, nextIndex, { stage: 'archive', archiveId });
      } catch (error) {
        cleanupPartial();
        throw error;
      }
      return {
        archiveId,
        name,
        workspacePath,
        runtimeDir,
        manifest: structuredClone(manifest),
        entry: structuredClone(entry),
        index: structuredClone(nextIndex),
      };
    });
  }

  switchCurrent(archiveId) {
    assertArchiveId(archiveId);
    // 最新产品决策：不设“全局当前档案”指针；多档案各自独立，按 archiveId 直接进入。
    throw new XinyunError('ARCHIVE_CURRENT_REMOVED', `不再维护全局当前档案（archiveId=${archiveId}）；请直接按 archiveId 进入档案`, {
      stage: 'archive', archiveId, retryable: false,
      fix: 'UI 直接使用目标 archiveId 的 workspaceId / primarySessionId 跳转',
    });
  }

  rename(archiveId, name) {
    assertArchiveId(archiveId);
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (trimmed === '') throw new XinyunError('INVALID_INPUT', '档案新名字不能为空', { stage: 'archive', archiveId });
    return this._withIndexLockSync({ ownerSessionId: 'archive-store:rename' }, () => {
      const index = this._loadIndexUnlocked();
      if (!index.list.some((item) => item.id === archiveId)) {
        throw new XinyunError('ARCHIVE_NOT_FOUND', `档案不存在：${archiveId}`, { stage: 'archive', archiveId });
      }
      const nextIndex = {
        ...index,
        revision: index.revision + 1,
        list: index.list.map((item) => (item.id === archiveId ? { ...item, name: trimmed } : item)),
      };
      this._writeJson(this.indexPath, nextIndex, { stage: 'archive', archiveId });
      return { index: structuredClone(nextIndex) };
    });
  }

  /** 只读查找索引条目（不存在返回 null）；供删除/管理接口在目录已移入回收站时仍能读到元数据。 */
  indexEntry(archiveId) {
    assertArchiveId(archiveId);
    const entry = this.readIndex().list.find((item) => item.id === archiveId);
    return entry === undefined ? null : structuredClone(entry);
  }

  /**
   * 从产品索引移除一个档案条目（原子写、带索引锁）。
   * 仅删除索引记录，不触碰档案目录；目录搬移/回收站保留由 lib/archive-admin.js 负责。
   * @returns {{index: object, removed: boolean, entry: object|null}}
   */
  removeIndexEntry(archiveId) {
    assertArchiveId(archiveId);
    return this._withIndexLockSync({ ownerSessionId: 'archive-store:remove-index' }, () => {
      const index = this._loadIndexUnlocked();
      const position = index.list.findIndex((item) => item.id === archiveId);
      if (position < 0) return { index: structuredClone(index), removed: false, entry: null };
      const removedEntry = structuredClone(index.list[position]);
      const nextIndex = {
        ...index,
        revision: index.revision + 1,
        list: index.list.filter((item) => item.id !== archiveId),
      };
      this._validateIndexV2(nextIndex);
      this._writeJson(this.indexPath, nextIndex, { stage: 'archive', archiveId });
      return { index: structuredClone(nextIndex), removed: true, entry: removedEntry };
    });
  }

  updateIndexEntryRevision(archiveId, revision) {
    assertArchiveId(archiveId);
    if (!Number.isInteger(revision) || revision < 0) {
      throw new XinyunError('INVALID_INPUT', `revision 必须是非负整数：${String(revision)}`, { stage: 'archive', archiveId });
    }
    return this._withIndexLockSync({ ownerSessionId: 'archive-store:update-revision' }, () => {
      const index = this._loadIndexUnlocked();
      const position = index.list.findIndex((item) => item.id === archiveId);
      if (position < 0) {
        throw new XinyunError('ARCHIVE_NOT_FOUND', `档案不存在：${archiveId}`, { stage: 'archive', archiveId });
      }
      const currentEntry = index.list[position];
      if (currentEntry.revision === revision) return { index: structuredClone(index), changed: false };
      const nextEntry = { ...currentEntry, revision };
      const nextList = [...index.list];
      nextList[position] = nextEntry;
      const nextIndex = { ...index, revision: index.revision + 1, list: nextList };
      this._writeJson(this.indexPath, nextIndex, { stage: 'archive', archiveId });
      return { index: structuredClone(nextIndex), changed: true };
    });
  }

  /**
   * 更新索引条目上的 provisioning 字段（workspaceId / primarySessionId / pendingSessionId）。
   * 幂等：字段值未变化时不写盘、不加 revision。
   */
  updateIndexEntryFields(archiveId, patch = {}) {
    assertArchiveId(archiveId);
    const normalized = normalizeProvisionPatch(patch, archiveId);
    if (Object.keys(normalized).length === 0) {
      return { index: structuredClone(this.readIndex()), changed: false };
    }
    return this._withIndexLockSync({ ownerSessionId: 'archive-store:update-provision-ids' }, () => {
      const index = this._loadIndexUnlocked();
      const position = index.list.findIndex((item) => item.id === archiveId);
      if (position < 0) {
        throw new XinyunError('ARCHIVE_NOT_FOUND', `档案不存在：${archiveId}`, { stage: 'archive', archiveId });
      }
      const currentEntry = index.list[position];
      const nextEntry = { ...currentEntry };
      let changed = false;
      for (const [key, value] of Object.entries(normalized)) {
        const previous = currentEntry[key];
        if (value === null) {
          if (key === 'workspaceId') {
            if (previous !== undefined) { delete nextEntry[key]; changed = true; }
          } else if (previous !== null) {
            nextEntry[key] = null;
            changed = true;
          }
          continue;
        }
        if (previous !== value) {
          nextEntry[key] = value;
          changed = true;
        }
      }
      if (!changed) return { index: structuredClone(index), changed: false };
      const nextList = [...index.list];
      nextList[position] = nextEntry;
      const nextIndex = { ...index, revision: index.revision + 1, list: nextList };
      this._validateIndexV2(nextIndex);
      this._writeJson(this.indexPath, nextIndex, { stage: 'archive', archiveId });
      return { index: structuredClone(nextIndex), changed: true, entry: structuredClone(nextEntry) };
    });
  }

  /**
   * 持久化 provisioning 标识到档案 manifest（workspace.*）与产品索引（list[].*）。
   * 先写 manifest（档案事实），再同步 index；index 写失败时下次调用会按 manifest 幂等补齐。
   * @returns {{manifest: object, index: object, changed: boolean, entry: object}}
   */
  updateProvisionIds(archiveId, patch = {}, options = {}) {
    assertArchiveId(archiveId);
    const normalized = normalizeProvisionPatch(patch, archiveId);
    const currentEntryBefore = this.readIndex().list.find((item) => item.id === archiveId);
    const existingManifest = this.readManifest(archiveId);
    const existingWorkspace = isRecord(existingManifest.workspace) ? existingManifest.workspace : {};
    let manifestChanged = false;
    for (const [key, value] of Object.entries(normalized)) {
      if (value === null) {
        if (key === 'workspaceId') {
          if (existingWorkspace.workspaceId !== undefined) manifestChanged = true;
        } else if (existingWorkspace[key] !== null && existingWorkspace[key] !== undefined) {
          manifestChanged = true;
        }
      } else if (existingWorkspace[key] !== value) {
        manifestChanged = true;
      }
    }
    let manifest = existingManifest;
    if (manifestChanged) {
      manifest = this.updateManifest(archiveId, (draft) => {
        const nextWorkspace = { ...draft.workspace };
        for (const [key, value] of Object.entries(normalized)) {
          if (value === null) {
            if (key === 'workspaceId') delete nextWorkspace[key];
            else nextWorkspace[key] = null;
          } else {
            nextWorkspace[key] = value;
          }
        }
        draft.workspace = nextWorkspace;
        return draft;
      }, { owner: options.owner ?? { ownerSessionId: 'archive-store:provision-ids' } });
    }
    const indexResult = this.updateIndexEntryFields(archiveId, normalized);
    const entry = indexResult.entry
      ?? indexResult.index.list.find((item) => item.id === archiveId)
      ?? currentEntryBefore
      ?? null;
    return {
      manifest: structuredClone(manifest),
      index: structuredClone(indexResult.index),
      changed: manifestChanged || indexResult.changed,
      entry: entry === null ? null : structuredClone(entry),
    };
  }

  // ── manifest 读写 ──────────────────────────────────────────────────────────

  readManifest(archiveId, runtimeDir = this.runtimeDirOf(archiveId), workspacePathOverride = null) {
    assertArchiveId(archiveId);
    const paths = xinyunPaths(runtimeDir);
    const raw = this._readJson(paths.manifestPath, { stage: 'archive', archiveId });
    if (raw === null) {
      throw new XinyunError('ARCHIVE_MANIFEST_MISSING', `档案 manifest 缺失（${paths.manifestPath}）`, {
        stage: 'archive', archiveId, detail: { path: paths.manifestPath },
      });
    }
    return validateManifest(raw, {
      archiveId,
      path: paths.manifestPath,
      workspacePath: workspacePathOverride ?? this.workspacePathOf(archiveId),
    });
  }

  writeManifest(archiveId, manifest, options = {}) {
    assertArchiveId(archiveId);
    const runtimeDir = options.runtimeDir ?? this.runtimeDirOf(archiveId);
    const paths = xinyunPaths(runtimeDir);
    const write = () => {
      validateManifest(manifest, {
        archiveId,
        path: paths.manifestPath,
        workspacePath: this.workspacePathOf(archiveId),
      });
      return this._writeJson(paths.manifestPath, manifest, { stage: 'archive', archiveId });
    };
    if (options.lock === false) return write();
    return this.withArchiveLockSync(archiveId, options.owner ?? { ownerSessionId: 'archive-store:manifest' }, write);
  }

  updateManifest(archiveId, mutate, options = {}) {
    assertArchiveId(archiveId);
    const runtimeDir = options.runtimeDir ?? this.runtimeDirOf(archiveId);
    const update = () => {
      const current = this.readManifest(archiveId, runtimeDir);
      const draft = structuredClone(current);
      const result = mutate(draft);
      const next = result === undefined ? draft : result;
      return this.writeManifest(archiveId, next, { ...options, runtimeDir, lock: false });
    };
    if (options.lock === false) return update();
    return this.withArchiveLockSync(archiveId, options.owner ?? { ownerSessionId: 'archive-store:manifest' }, update);
  }
}

// 让外部测试/诊断能复用的底层 fs 形状（保持与 atomic.js 的 NODE_IO 同构）。
export const STORE_NODE_IO = {
  existsSync,
  mkdirSync,
  writeFileSync,
  renameSync,
  readFileSync,
  rmSync,
  readdirSync,
};
