/**
 * lib/onboarding.js —— M3-A 建档确认后的自动 provisioning
 *
 * 产品决策（最新）：
 *  - 一个档案 = 一个专属 DSH workspace = 唯一绑定会话；
 *  - 确认封存后自动完成：workspace → 首个会话 → 绑定 → 可供 UI 跳转；
 *    用户不需要手动开启第一次会话；任一步失败可见、可幂等重试；
 *  - 已有绑定后禁止改绑/新建会话；缺失绑定会话 ⇒ 档案冻结，不自动新建；
 *  - 多档案各自独立，不设全局 current 档案；
 *  - 没有“重置对话”：想重新开始只能新建档案（reset 路径显式拒绝）。
 *
 * 幂等键与崩溃窗口：
 *  - workspaceId 持久化到 manifest.workspace + index.list[]；
 *  - pendingSessionId 在调用 sessionController.create 之前写入 manifest/index，
 *    sessionId 由 archiveId 确定性生成；重试时若会话已存在则认领复用，不产生第二个会话；
 *  - 绑定写入 session-binding.json（bindSession 幂等），随后把 pending 升级为 primary 并清空 pending；
 *  - 绑定文件已存在但 manifest 尚未补齐时，下次调用按绑定文件恢复，不新建。
 *
 * 所有依赖（store / workspaceRegistry / sessionController 等）显式注入；不写全局配置、
 * 不调用 process.chdir；持久化只落在档案目录内（app/runtime/xinyun/*）。
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { xinyunPaths, sha256Hex, DEFAULT_PRESET_ID } from './archive-store.js';
import { readBinding, bindSession } from './session-binding.js';
import { isXinyunRolePreset, XINYUN_ROLE_PRESET_ID } from './preset.js';
import { readService } from './host-service.js';
import { SessionTitleSync } from './session-title.js';
import { OPENING_PROMPT_TEXT } from './opening-placeholder.js';

export const ONBOARDING_STATE_SCHEMA = 'xinyun-onboarding/v1';
export const DEFAULT_SHARED_WORKSPACE_TITLE = '方寸心云角色';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));

function normalizePath(value) {
  const resolved = resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function extractWorkspaceId(value) {
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (!isRecord(value)) return null;
  for (const candidate of [value.id, value.workspaceId, value.workspace?.id]) {
    if (isNonEmptyText(candidate)) return candidate.trim();
  }
  return null;
}

function extractSessionId(value) {
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (!isRecord(value)) return null;
  for (const candidate of [value.sessionId, value.id]) {
    if (isNonEmptyText(candidate)) return candidate.trim();
  }
  return null;
}

function cloneError(error) {
  if (error instanceof XinyunError) return error.toJSON();
  if (isRecord(error) && typeof error.code === 'string') return { ...error };
  return { code: 'ONBOARDING_FAILED', message: errorMessage(error), retryable: false };
}

function defaultDiag(archiveId) {
  return {
    schema: ONBOARDING_STATE_SCHEMA,
    archiveId,
    status: 'idle',
    phase: null,
    attempts: 0,
    lastError: null,
    updatedAt: null,
  };
}

export class OnboardingProvisioner {
  /**
   * @param {{
   *   store: import('./archive-store.js').ArchiveStore,
   *   machine?: import('./init-machine.js').InitMachine,
   *   ctx?: unknown,
   *   workspaceRegistry?: object,
   *   sessionController?: object,
   *   io?: typeof NODE_IO,
   *   clock?: () => number,
   *   nowIso?: () => string,
   *   preset?: string,
   *   sessionExists?: (sessionId: string) => boolean | Promise<boolean>,
   *   workspaceExists?: (workspaceId: string) => boolean | Promise<boolean>,
   *   workspaceFindByPath?: (path: string) => object | null | Promise<object | null>,
   *   sessionFindById?: (sessionId: string) => object | null | Promise<object | null>,
   * }} options
   */
  constructor(options = {}) {
    if (!options.store || typeof options.store.get !== 'function' || typeof options.store.runtimeDirOf !== 'function') {
      throw new XinyunError('INVALID_INPUT', 'OnboardingProvisioner 需要注入 ArchiveStore', { stage: 'onboarding', retryable: false });
    }
    const ctx = options.ctx ?? null;
    const deps = isRecord(options.deps) ? options.deps : {};
    this.store = options.store;
    this.machine = options.machine ?? null;
    this.ctx = ctx;
    // 宿主可选服务：显式注入优先；未显式注入时调用时经 ctx.get 实时读取（apply 期服务未就绪/晚到/热替换均可）。
    this._workspaceRegistryOverride = options.workspaceRegistry ?? deps.workspaceRegistry ?? null;
    this._sessionControllerOverride = options.sessionController ?? deps.sessionController ?? null;
    this.io = options.io ?? options.store.io ?? NODE_IO;
    this.clock = options.clock ?? (() => Math.floor(Date.now() / 1000));
    this.nowIso = options.nowIso ?? (() => new Date().toISOString());
    this.preset = isNonEmptyText(options.preset) ? options.preset.trim() : DEFAULT_PRESET_ID;
    this.sessionExistsOverride = typeof options.sessionExists === 'function'
      ? options.sessionExists
      : (typeof deps.sessionExists === 'function' ? deps.sessionExists : null);
    this.workspaceExistsOverride = typeof options.workspaceExists === 'function'
      ? options.workspaceExists
      : (typeof deps.workspaceExists === 'function' ? deps.workspaceExists : null);
    this.workspaceFindByPathOverride = typeof options.workspaceFindByPath === 'function'
      ? options.workspaceFindByPath
      : (typeof deps.workspaceFindByPath === 'function' ? deps.workspaceFindByPath : null);
    this.sessionFindByIdOverride = typeof options.sessionFindById === 'function'
      ? options.sessionFindById
      : (typeof deps.sessionFindById === 'function' ? deps.sessionFindById : null);
    this._knownSessions = new Set();
    this._diagnostics = new Map();
    this._disposed = false;
    // 全局统一工作区（产品决策 2026-12-17 二改）：DSH 工作区列表里只有一个「方寸心云角色」，
    // 所有档案的数据目录都由软件建在 <workspaceRoot>/<archiveId> 下；不再逐档案新建 workspace。
    this.sharedWorkspaceRoot = isNonEmptyText(options.workspaceRoot)
      ? resolve(options.workspaceRoot.trim())
      : (this.store.workspaceRoot ?? null);
    this.sharedWorkspaceTitle = isNonEmptyText(options.workspaceTitle) ? options.workspaceTitle.trim() : DEFAULT_SHARED_WORKSPACE_TITLE;
    this._sharedWorkspaceInflight = null;
    // M3-TITLE：绑定会话标题跟随角色当前有效名（可选宿主服务，缺席只记 gap 不抛）。
    this.titleSync = new SessionTitleSync({ ctx, store: this.store, io: this.io, nowIso: this.nowIso });
  }

  get workspaceRegistry() {
    const override = this._workspaceRegistryOverride;
    return override !== null && override !== undefined ? override : readService(this.ctx, 'workspaceRegistry');
  }

  set workspaceRegistry(value) {
    this._workspaceRegistryOverride = value ?? null;
  }

  get sessionController() {
    const override = this._sessionControllerOverride;
    return override !== null && override !== undefined ? override : readService(this.ctx, 'sessionController');
  }

  set sessionController(value) {
    this._sessionControllerOverride = value ?? null;
  }

  /** 运行时切换共享工作区（设置页保存成功后调用；null 表示回退旧逐档案行为）。 */
  setSharedWorkspace(workspaceRoot, workspaceTitle = undefined) {
    this.sharedWorkspaceRoot = isNonEmptyText(workspaceRoot) ? resolve(workspaceRoot.trim()) : null;
    if (isNonEmptyText(workspaceTitle)) this.sharedWorkspaceTitle = workspaceTitle.trim();
    return { workspaceRoot: this.sharedWorkspaceRoot, workspaceTitle: this.sharedWorkspaceTitle };
  }

  /**
   * 确保绑定会话真的挂在这个档案所属的共享工作区会话列表里。
   * DSH 的 workspace.sessionIds 是显示分组的唯一账本；会话物理目录/header 正确并不等于已挂账。
   * 幂等：已挂账直接返回；缺挂账时调 Workspace.attachSession；失败把原始错误交给调用方/后台诊断，不伪造成功。
   */
  async ensureWorkspaceMembership(archiveId) {
    const id = isNonEmptyText(archiveId) ? archiveId.trim() : '';
    if (id === '') return { ok: false, skipped: true, reason: '缺 archiveId' };
    let archive;
    try {
      archive = this.store.get(id);
    } catch (error) {
      return { ok: false, skipped: false, error: errorMessage(error) };
    }
    const ids = this._provisionIds(id);
    let binding = null;
    try {
      binding = readBinding(this.store, id, this.io);
    } catch (error) {
      return { ok: false, skipped: false, error: errorMessage(error) };
    }
    const sessionId = isNonEmptyText(ids.primarySessionId)
      ? ids.primarySessionId
      : (isNonEmptyText(ids.pendingSessionId) ? ids.pendingSessionId : this._boundSessionId(ids, binding));
    const workspaceId = isNonEmptyText(ids.workspaceId) ? ids.workspaceId : null;
    if (workspaceId === null || sessionId === null) {
      return { ok: false, skipped: true, reason: '档案尚无 workspaceId/会话，无需挂账' };
    }
    const reg = this.workspaceRegistry;
    if (!reg) {
      return { ok: false, skipped: true, reason: '宿主 workspaceRegistry 不可用' };
    }
    // 宿主服务对象可能只暴露 get/ getWorkspace/ list 中的部分口；统一走既有查找链拿到带 attachSession 的实体。
    const workspace = await this._getWorkspaceById(workspaceId);
    if (workspace === undefined || workspace === null) {
      return { ok: false, skipped: false, workspaceId, sessionId, error: `workspace ${workspaceId} 不存在` };
    }
    if (Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId)) {
      return { ok: true, already: true, attached: false, workspaceId, sessionId };
    }
    if (typeof workspace.attachSession !== 'function') {
      return { ok: false, skipped: true, workspaceId, sessionId, reason: 'Workspace.attachSession 不可用' };
    }
    try {
      await workspace.attachSession(sessionId);
    } catch (error) {
      return {
        ok: false, attached: false, workspaceId, sessionId,
        error: `workspace.attachSession 失败：${errorMessage(error)}`,
      };
    }
    const nowIncluded = Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(sessionId);
    return {
      ok: nowIncluded, attached: true, already: false, workspaceId, sessionId,
      ...(nowIncluded ? {} : { error: 'attachSession 返回后 workspace.sessionIds 仍不含该会话（可能 cwd/header 校验未通过）' }),
    };
  }

  /** 把档案绑定会话标题同步为当前有效名（永不抛；服务缺席/失败只记诊断）。 */
  async syncSessionTitle(archiveId, sessionId, reason = 'onboarding') {
    try {
      return await this.titleSync.syncArchiveTitle(archiveId, { sessionId, reason });
    } catch (error) {
      const gap = {
        code: 'TITLE_SYNC_FAILED',
        message: error instanceof Error ? error.message : String(error),
        archiveId: archiveId ?? null,
        sessionId: sessionId ?? null,
        at: this.nowIso(),
      };
      this.titleSync.gaps.push(gap);
      if (this.titleSync.gaps.length > 50) this.titleSync.gaps.splice(0, this.titleSync.gaps.length - 50);
      return {
        archiveId: archiveId ?? null, reason: 'sync-failed', gap, synced: false, renamed: false, skipped: false, failed: true,
        title: null, sessionId: sessionId ?? null,
      };
    }
  }

  /** 生命周期清理：清空诊断/已知会话缓存（卸载/HMR 时不保留档案内存态）。 */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._diagnostics.clear();
    this._knownSessions.clear();
  }

  // ── 路径 / 持久化辅助 ──────────────────────────────────────────────────────

  _runtimeDir(archiveId) {
    return this.store.runtimeDirOf(archiveId);
  }

  _provisionIds(archiveId) {
    const archive = this.store.get(archiveId);
    const ws = isRecord(archive.manifest.workspace) ? archive.manifest.workspace : {};
    const entry = isRecord(archive.entry) ? archive.entry : {};
    const pick = (key) => {
      if (Object.prototype.hasOwnProperty.call(ws, key) && ws[key] !== undefined) return ws[key];
      if (Object.prototype.hasOwnProperty.call(entry, key) && entry[key] !== undefined) return entry[key];
      return null;
    };
    return {
      workspaceId: pick('workspaceId'),
      primarySessionId: pick('primarySessionId'),
      pendingSessionId: pick('pendingSessionId'),
    };
  }

  async _persistIds(archiveId, patch) {
    try {
      return this.store.updateProvisionIds(archiveId, patch, {
        owner: { ownerSessionId: `onboarding:${archiveId}` },
      });
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('ONBOARDING_PERSIST_FAILED', `持久化 provisioning 标识失败：${errorMessage(error)}`, {
        stage: 'onboarding', archiveId, retryable: true, cause: error,
      });
    }
  }

  _readDiagFile(archiveId) {
    const paths = xinyunPaths(this._runtimeDir(archiveId));
    let raw;
    try {
      raw = readJsonFile(paths.onboardingStatePath, this.io);
    } catch (error) {
      throw new XinyunError('FILE_CORRUPT', `onboarding-state.json 损坏（${paths.onboardingStatePath}）：${errorMessage(error)}`, {
        stage: 'onboarding', archiveId, detail: { path: paths.onboardingStatePath }, cause: error,
      });
    }
    if (raw === null) return null;
    if (!isRecord(raw) || typeof raw.schema !== 'string') {
      throw new XinyunError('FILE_CORRUPT', `onboarding-state.json 形状不对（${paths.onboardingStatePath}）`, {
        stage: 'onboarding', archiveId, detail: { path: paths.onboardingStatePath },
      });
    }
    if (raw.schema !== ONBOARDING_STATE_SCHEMA) {
      throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `不支持的 onboarding-state schema：${raw.schema}（期望 ${ONBOARDING_STATE_SCHEMA}）`, {
        stage: 'onboarding', archiveId, detail: { path: paths.onboardingStatePath, schema: raw.schema },
      });
    }
    if (raw.archiveId !== archiveId) {
      throw new XinyunError('FILE_CORRUPT', `onboarding-state.archiveId=${String(raw.archiveId)} ≠ 档案 ${archiveId}`, {
        stage: 'onboarding', archiveId, detail: { path: paths.onboardingStatePath },
      });
    }
    return {
      ...defaultDiag(archiveId),
      ...raw,
      attempts: Number.isInteger(raw.attempts) && raw.attempts >= 0 ? raw.attempts : 0,
    };
  }

  _readDiag(archiveId) {
    if (this._diagnostics.has(archiveId)) return structuredClone(this._diagnostics.get(archiveId));
    const disk = this._readDiagFile(archiveId);
    return disk === null ? defaultDiag(archiveId) : structuredClone(disk);
  }

  _saveDiag(archiveId, patch) {
    if (!this._diagnostics.has(archiveId)) {
      let disk = null;
      try { disk = this._readDiagFile(archiveId); } catch { disk = null; }
      this._diagnostics.set(archiveId, disk === null ? defaultDiag(archiveId) : structuredClone(disk));
    }
    const current = this._diagnostics.get(archiveId);
    const next = {
      ...current,
      ...patch,
      schema: ONBOARDING_STATE_SCHEMA,
      archiveId,
      updatedAt: this.nowIso(),
    };
    this._diagnostics.set(archiveId, next);
    let diagWriteOk = true;
    try {
      const paths = xinyunPaths(this._runtimeDir(archiveId));
      writeJsonAtomic(paths.onboardingStatePath, next, this.io);
    } catch {
      // 读数落盘失败不掩盖主流程结果；内存读数仍可读，返回值标注 diagWriteOk:false（L-1）。
      diagWriteOk = false;
    }
    return { ...structuredClone(next), diagWriteOk };
  }

  // ── 依赖适配：workspaceRegistry ────────────────────────────────────────────

  _requireWorkspaceRegistry() {
    if (!this.workspaceRegistry || typeof this.workspaceRegistry.create !== 'function') {
      throw new XinyunError('ONBOARDING_DEPS_MISSING', 'provision 需要注入 workspaceRegistry.create(path,title)', {
        stage: 'onboarding', retryable: false,
        fix: '在创建 OnboardingProvisioner 时注入 ctx.workspaceRegistry 或 workspaceRegistry',
      });
    }
    return this.workspaceRegistry;
  }

  _workspaceLookupAvailable() {
    if (this.workspaceExistsOverride !== null || this.workspaceFindByPathOverride !== null) return true;
    const reg = this.workspaceRegistry;
    if (!reg) return false;
    return ['get', 'getWorkspace', 'findByPath', 'getByPath', 'list', 'listWorkspaces', 'getAll', 'getWorkspaces']
      .some((name) => typeof reg[name] === 'function')
      || Array.isArray(reg.workspaces)
      || reg.workspaces instanceof Map;
  }

  async _getWorkspaceById(workspaceId) {
    if (this.workspaceExistsOverride !== null) {
      const exists = await this.workspaceExistsOverride(workspaceId);
      return exists === false ? null : { id: workspaceId };
    }
    const reg = this.workspaceRegistry;
    if (!reg) return null;
    for (const name of ['get', 'getWorkspace', 'findById', 'byId']) {
      if (typeof reg[name] !== 'function') continue;
      try {
        const found = await reg[name](workspaceId);
        if (found) return found;
      } catch { /* 继续尝试下一个查询口 */ }
    }
    const listed = await this._listWorkspaces();
    return listed.find((item) => extractWorkspaceId(item) === workspaceId) ?? null;
  }

  async _listWorkspaces() {
    const reg = this.workspaceRegistry;
    if (!reg) return [];
    for (const name of ['list', 'listWorkspaces', 'getAll', 'getWorkspaces']) {
      if (typeof reg[name] !== 'function') continue;
      try {
        const value = await reg[name]();
        if (Array.isArray(value)) return value;
        if (Array.isArray(value?.workspaces)) return value.workspaces;
        if (Array.isArray(value?.items)) return value.items;
      } catch { /* 继续 */ }
    }
    if (Array.isArray(reg.workspaces)) return [...reg.workspaces];
    if (reg.workspaces instanceof Map) return [...reg.workspaces.values()];
    return [];
  }

  async _findWorkspaceByPath(workspacePath) {
    const target = normalizePath(workspacePath);
    if (this.workspaceFindByPathOverride !== null) {
      const found = await this.workspaceFindByPathOverride(workspacePath);
      if (found) return found;
      return null;
    }
    const reg = this.workspaceRegistry;
    if (!reg) return null;
    for (const name of ['findByPath', 'getByPath', 'findWorkspaceByPath']) {
      if (typeof reg[name] !== 'function') continue;
      try {
        const found = await reg[name](workspacePath);
        if (found) return found;
      } catch { /* 继续 */ }
    }
    const listed = await this._listWorkspaces();
    for (const item of listed) {
      if (!isRecord(item)) continue;
      const candidate = item.path ?? item.rootPath ?? item.workspacePath ?? item.cwd;
      if (isNonEmptyText(candidate) && normalizePath(candidate) === target) return item;
    }
    return null;
  }

  // ── 依赖适配：sessionController ────────────────────────────────────────────

  _sessionLookupAvailable() {
    if (this.sessionExistsOverride !== null || this.sessionFindByIdOverride !== null) return true;
    const sc = this.sessionController;
    if (!sc) return false;
    return ['exists', 'has', 'get', 'getSession', 'findById', 'list', 'listSessions', 'getAll']
      .some((name) => typeof sc[name] === 'function')
      || Array.isArray(sc.sessions)
      || sc.sessions instanceof Map;
  }

  async _sessionFindById(sessionId) {
    if (this.sessionFindByIdOverride !== null) {
      return await this.sessionFindByIdOverride(sessionId);
    }
    const sc = this.sessionController;
    if (!sc) return null;
    for (const name of ['get', 'getSession', 'findById']) {
      if (typeof sc[name] !== 'function') continue;
      try {
        const found = await sc[name](sessionId);
        if (found) return found;
      } catch { /* 继续 */ }
    }
    const list = await this._listSessions();
    return list.find((item) => extractSessionId(item) === sessionId) ?? null;
  }

  async _listSessions() {
    const sc = this.sessionController;
    if (!sc) return [];
    for (const name of ['list', 'listSessions', 'getAll']) {
      if (typeof sc[name] !== 'function') continue;
      try {
        const value = await sc[name]();
        if (Array.isArray(value)) return value;
        if (Array.isArray(value?.sessions)) return value.sessions;
        if (Array.isArray(value?.items)) return value.items;
      } catch { /* 继续 */ }
    }
    if (Array.isArray(sc.sessions)) return [...sc.sessions];
    if (sc.sessions instanceof Map) return [...sc.sessions.values()];
    return [];
  }

  async _sessionExists(sessionId) {
    if (!isNonEmptyText(sessionId)) return false;
    if (this.sessionExistsOverride !== null) {
      return (await this.sessionExistsOverride(sessionId)) === true;
    }
    const sc = this.sessionController;
    if (sc) {
      for (const name of ['exists', 'has']) {
        if (typeof sc[name] !== 'function') continue;
        try {
          const value = await sc[name](sessionId);
          if (value === true || value === false) return value;
        } catch { /* 继续 */ }
      }
    }
    if (this._sessionLookupAvailable()) {
      const found = await this._sessionFindById(sessionId);
      if (found !== null && found !== undefined && found !== false) return true;
      // 有查询口且明确查不到 ⇒ 不存在（不再回退内存缓存，避免掩盖被删会话）。
      return false;
    }
    return this._knownSessions.has(sessionId);
  }

  /** 会话是否仍是 blank（尚无任何 turn）。宿主 list 行带 blank 布尔值时才能判断；查不到一律 false（不误发）。 */
  async _sessionIsBlank(sessionId) {
    try {
      const list = await this._listSessions();
      for (const item of list) {
        if (!isRecord(item)) continue;
        if (extractSessionId(item) !== sessionId) continue;
        return item.blank === true;
      }
    } catch { /* 查询失败按非 blank 处理，不误发占位 */ }
    return false;
  }

  _frozenError(archiveId, sessionId, detail = {}) {
    return new XinyunError('ARCHIVE_FROZEN', `档案 ${archiveId} 的绑定会话 ${sessionId} 缺失，档案已冻结；不会自动新建会话`, {
      stage: 'onboarding', archiveId, sessionId, retryable: false,
      detail: { status: 'frozen', reason: 'BOUND_SESSION_MISSING', archiveId, sessionId, ...detail },
      fix: '恢复原绑定会话数据，或整体删除该档案后新建档案（没有“重置对话”）',
    });
  }

  _boundSessionId(ids, binding) {
    if (isNonEmptyText(ids.primarySessionId)) return ids.primarySessionId;
    if (binding !== null && Array.isArray(binding.boundSessionIds) && binding.boundSessionIds.length > 0) {
      return binding.boundSessionIds[0];
    }
    if (binding !== null && isNonEmptyText(binding.activeSessionId)) return binding.activeSessionId;
    return null;
  }

  /**
   * 会话实际 cwd：共享工作区模式下会话属于唯一共享 workspace（cwd = workspaceRoot）；
   * 未配置 workspaceRoot 时保持旧行为（一档案一 workspace，cwd = 档案数据目录）。
   * 档案数据目录（archive.workspacePath / manifest.workspace.path）始终是 <root>/<archiveId> 子目录。
   */
  _sessionCwdOf(archive) {
    return this.sharedWorkspaceRoot !== null ? this.sharedWorkspaceRoot : archive.workspacePath;
  }

  _resolveArchiveForSession(workspaceId, cwd, options = {}) {
    if (isNonEmptyText(options.archiveId)) {
      const archive = this.store.get(options.archiveId.trim());
      return archive;
    }
    const targetCwd = normalizePath(cwd);
    const matches = [];
    for (const item of this.store.list()) {
      let archive;
      try { archive = this.store.get(item.id); } catch { continue; }
      if (normalizePath(this._sessionCwdOf(archive)) !== targetCwd) continue;
      matches.push(archive);
    }
    if (matches.length === 0) {
      throw new XinyunError('ARCHIVE_NOT_FOUND', `cwd=${cwd} 未匹配任何档案 workspace`, {
        stage: 'onboarding', sessionId: null, retryable: false, detail: { cwd, workspaceId },
      });
    }
    if (matches.length > 1) {
      throw new XinyunError('ARCHIVE_CWD_AMBIGUOUS', `cwd=${cwd} 同时匹配多个档案`, {
        stage: 'onboarding', retryable: false, detail: { cwd, matches: matches.map((item) => item.archiveId) },
      });
    }
    return matches[0];
  }

  // ── 核心步骤 ───────────────────────────────────────────────────────────────

  async ensureWorkspace(archiveId, title) {
    const archive = this.store.get(archiveId);
    const label = isNonEmptyText(title) ? title.trim() : archive.name;
    if (this.sharedWorkspaceRoot !== null) {
      return this._ensureSharedWorkspace(archiveId, label);
    }
    const workspacePath = archive.workspacePath;
    const reg = this._requireWorkspaceRegistry();
    const ids = this._provisionIds(archiveId);

    if (isNonEmptyText(ids.workspaceId)) {
      if (this._workspaceLookupAvailable()) {
        const existing = await this._getWorkspaceById(ids.workspaceId);
        if (existing !== null) {
          if (archive.entry?.workspaceId !== ids.workspaceId) {
            await this._persistIds(archiveId, { workspaceId: ids.workspaceId });
          }
          return {
            ok: true,
            archiveId,
            workspaceId: ids.workspaceId,
            workspacePath,
            title: isNonEmptyText(existing?.title) ? existing.title : label,
            created: false,
            reused: true,
            claimed: false,
            reason: 'persisted-workspace-id',
          };
        }
      } else {
        // 宿主无查询口：信任已落盘的 workspaceId，避免重复建 workspace。
        return {
          ok: true,
          archiveId,
          workspaceId: ids.workspaceId,
          workspacePath,
          title: label,
          created: false,
          reused: true,
          claimed: false,
          reason: 'persisted-workspace-id-unverified',
        };
      }
    }

    // 崩溃窗口/旧档案：按 path 认领已存在的 workspace，绝不重复建。
    const byPath = await this._findWorkspaceByPath(workspacePath);
    const claimedId = extractWorkspaceId(byPath);
    if (claimedId !== null) {
      await this._persistIds(archiveId, { workspaceId: claimedId });
      return {
        ok: true,
        archiveId,
        workspaceId: claimedId,
        workspacePath,
        title: isNonEmptyText(byPath?.title) ? byPath.title : label,
        created: false,
        reused: true,
        claimed: true,
        reason: 'claimed-by-path',
      };
    }

    let created;
    try {
      created = await reg.create(workspacePath, label);
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('WORKSPACE_CREATE_FAILED', `创建 DSH workspace 失败（path=${workspacePath}）：${errorMessage(error)}`, {
        stage: 'onboarding', archiveId, retryable: true, detail: { phase: 'workspace', workspacePath }, cause: error,
      });
    }
    const workspaceId = extractWorkspaceId(created);
    if (workspaceId === null) {
      throw new XinyunError('WORKSPACE_CREATE_FAILED', `workspaceRegistry.create 未返回有效 workspace id（path=${workspacePath}）`, {
        stage: 'onboarding', archiveId, retryable: true, detail: { phase: 'workspace', workspacePath, created },
      });
    }
    await this._persistIds(archiveId, { workspaceId });
    return {
      ok: true,
      archiveId,
      workspaceId,
      workspacePath,
      title: isNonEmptyText(isRecord(created) ? created.title : null) ? created.title : label,
      created: true,
      reused: false,
      claimed: false,
      reason: 'created',
    };
  }

  /**
   * 共享工作区模式：确保 DSH 里只有一个「方寸心云角色」工作区（path = workspaceRoot），
   * 返回它的 workspaceId；档案数据目录则是 <workspaceRoot>/<archiveId>（由 store 管理）。
   * 幂等：已有工作区（按已落盘 id 或按根路径查到）就复用，绝不重复建。
   */
  async _ensureSharedWorkspace(archiveId) {
    const rootPath = this.sharedWorkspaceRoot;
    const title = this.sharedWorkspaceTitle;
    const ids = this._provisionIds(archiveId);
    const archive = this.store.get(archiveId);

    const done = async (workspaceId, meta) => {
      if (ids.workspaceId !== workspaceId || archive.entry?.workspaceId !== workspaceId) {
        await this._persistIds(archiveId, { workspaceId });
      }
      return {
        ok: true,
        archiveId,
        workspaceId,
        workspacePath: rootPath,
        title: isNonEmptyText(meta?.existingTitle) ? meta.existingTitle : title,
        created: meta.created === true,
        reused: meta.created !== true,
        claimed: meta.claimed === true,
        reason: 'shared-workspace',
      };
    };

    // 1) 已落盘的 workspaceId 且宿主还认它（最快路径；所有档案共享同一个 id）。
    if (isNonEmptyText(ids.workspaceId) && this._workspaceLookupAvailable()) {
      const existing = await this._getWorkspaceById(ids.workspaceId);
      if (existing !== null) {
        return done(ids.workspaceId, { existingTitle: existing?.title });
      }
    }
    // 2) 按共享根路径认领（旧档案/换了 id 后仍能找回同一个工作区，不重复建）。
    const byPath = await this._findWorkspaceByPath(rootPath);
    const foundId = extractWorkspaceId(byPath);
    if (foundId !== null) {
      return done(foundId, { existingTitle: byPath?.title, claimed: true });
    }
    // 3) 尚未建过：串行化创建，避免并发的多个 provision 各建一个。
    if (this._sharedWorkspaceInflight === null) {
      const reg = this._requireWorkspaceRegistry();
      this._sharedWorkspaceInflight = (async () => {
        // 宿主 workspaceRegistry.create 要求目标路径是「已存在的目录」（realpath + stat 校验），先建根目录。
        try {
          mkdirSync(rootPath, { recursive: true });
        } catch { /* 目录已存在/权限问题由宿主 create 统一报错 */ }
        let created;
        try {
          created = await reg.create(rootPath, title);
        } catch (error) {
          if (error instanceof XinyunError) throw error;
          throw new XinyunError('WORKSPACE_CREATE_FAILED', `创建共享工作区失败（path=${rootPath}）：${errorMessage(error)}`, {
            stage: 'onboarding', archiveId, retryable: true, detail: { phase: 'workspace', workspacePath: rootPath }, cause: error,
          });
        }
        const workspaceId = extractWorkspaceId(created);
        if (workspaceId === null) {
          throw new XinyunError('WORKSPACE_CREATE_FAILED', `workspaceRegistry.create 未返回有效 workspace id（path=${rootPath}）`, {
            stage: 'onboarding', archiveId, retryable: true, detail: { phase: 'workspace', workspacePath: rootPath, created },
          });
        }
        return { workspaceId, existingTitle: isRecord(created) ? created.title : null };
      })().finally(() => { this._sharedWorkspaceInflight = null; });
    }
    const createdInfo = await this._sharedWorkspaceInflight;
    return done(createdInfo.workspaceId, { existingTitle: createdInfo.existingTitle, created: true });
  }

  async reservePendingSession(archiveId, sessionId) {
    if (!isNonEmptyText(archiveId) || !isNonEmptyText(sessionId)) {
      throw new XinyunError('INVALID_INPUT', 'reservePendingSession 需要 archiveId 与 sessionId', { stage: 'onboarding', retryable: false });
    }
    const archive = this.store.get(archiveId.trim());
    const requested = sessionId.trim();
    const ids = this._provisionIds(archive.archiveId);
    const binding = readBinding(this.store, archive.archiveId, this.io);
    const bound = this._boundSessionId(ids, binding);
    if (bound !== null && bound !== requested) {
      throw new XinyunError('SESSION_BINDING_CONFLICT', `档案 ${archive.archiveId} 已绑定会话 ${bound}，不能改绑/新建会话 ${requested}`, {
        stage: 'onboarding', archiveId: archive.archiveId, sessionId: requested, retryable: false,
        detail: { boundSessionId: bound, requestedSessionId: requested },
      });
    }
    if (isNonEmptyText(ids.pendingSessionId) && ids.pendingSessionId !== requested) {
      throw new XinyunError('SESSION_BINDING_CONFLICT', `档案 ${archive.archiveId} 已有待认领会话 ${ids.pendingSessionId}，不能另建会话 ${requested}`, {
        stage: 'onboarding', archiveId: archive.archiveId, sessionId: requested, retryable: false,
        detail: { pendingSessionId: ids.pendingSessionId, requestedSessionId: requested },
      });
    }
    if (ids.pendingSessionId !== requested) {
      await this._persistIds(archive.archiveId, {
        ...(ids.primarySessionId === null ? { primarySessionId: null } : {}),
        pendingSessionId: requested,
      });
    }
    return { archiveId: archive.archiveId, pendingSessionId: requested, reserved: true };
  }

  async ensureFirstSession(workspaceId, cwd, preset = this.preset, options = {}) {
    if (!isNonEmptyText(workspaceId)) {
      throw new XinyunError('INVALID_INPUT', 'ensureFirstSession 需要 workspaceId', { stage: 'onboarding', retryable: false });
    }
    if (!isNonEmptyText(cwd)) {
      throw new XinyunError('INVALID_INPUT', 'ensureFirstSession 需要 cwd', { stage: 'onboarding', retryable: false });
    }
    const resolvedPreset = isNonEmptyText(preset) ? preset.trim() : this.preset;
    if (!isXinyunRolePreset(resolvedPreset)) {
      throw new XinyunError('SESSION_PRESET_MISMATCH', `首个会话必须使用 ${XINYUN_ROLE_PRESET_ID} preset（实得 ${resolvedPreset}）`, {
        stage: 'onboarding', retryable: false, detail: { expected: XINYUN_ROLE_PRESET_ID, actual: resolvedPreset },
      });
    }
    const wsId = workspaceId.trim();
    const archive = this._resolveArchiveForSession(wsId, cwd, options);
    const archiveId = archive.archiveId;
    const sessionCwd = this._sessionCwdOf(archive);
    if (normalizePath(cwd) !== normalizePath(sessionCwd)) {
      throw new XinyunError('SESSION_CWD_MISMATCH', `cwd（${cwd}）不是档案 ${archiveId} 的会话 workspace（${sessionCwd}）`, {
        stage: 'onboarding', archiveId, retryable: false, detail: { cwd, expected: sessionCwd },
      });
    }
    const ids = this._provisionIds(archiveId);
    if (isNonEmptyText(ids.workspaceId) && ids.workspaceId !== wsId) {
      throw new XinyunError('ONBOARDING_WORKSPACE_MISMATCH', `档案 ${archiveId} 已绑定 workspace ${ids.workspaceId}，拒绝 workspace ${wsId}`, {
        stage: 'onboarding', archiveId, retryable: false, detail: { storedWorkspaceId: ids.workspaceId, requestedWorkspaceId: wsId },
      });
    }
    const binding = readBinding(this.store, archiveId, this.io);
    const boundSessionId = this._boundSessionId(ids, binding);
    if (boundSessionId !== null) {
      const requested = isNonEmptyText(options.sessionId) ? options.sessionId.trim() : null;
      if (requested !== null && requested !== boundSessionId) {
        throw new XinyunError('SESSION_BINDING_CONFLICT', `档案 ${archiveId} 已绑定唯一会话 ${boundSessionId}，拒绝改绑/新建会话 ${requested}`, {
          stage: 'onboarding', archiveId, sessionId: requested, retryable: false,
          detail: { boundSessionId, requestedSessionId: requested },
        });
      }
      const exists = await this._sessionExists(boundSessionId);
      if (!exists) {
        throw this._frozenError(archiveId, boundSessionId, { phase: 'session-verify', workspaceId: wsId });
      }
      this._knownSessions.add(boundSessionId);
      if (ids.primarySessionId !== boundSessionId || ids.pendingSessionId !== null) {
        await this._persistIds(archiveId, { primarySessionId: boundSessionId, pendingSessionId: null });
      }
      const titleSync = await this.syncSessionTitle(archiveId, boundSessionId, 'onboarding:ensureFirstSession');
      return {
        ok: true,
        archiveId,
        workspaceId: wsId,
        sessionId: boundSessionId,
        cwd: sessionCwd,
        preset: resolvedPreset,
        created: false,
        reused: true,
        existed: true,
        claimed: false,
        bound: true,
        titleSync,
      };
    }

    const sc = this.sessionController;
    if (!sc || typeof sc.create !== 'function') {
      throw new XinyunError('ONBOARDING_DEPS_MISSING', 'provision 需要注入 sessionController.create({workspaceId,sessionId,agentPreset})（workspaceId 与 cwd 不能同时传）', {
        stage: 'onboarding', archiveId, retryable: false,
      });
    }

    let pending = isNonEmptyText(ids.pendingSessionId) ? ids.pendingSessionId : null;
    if (pending === null) {
      const explicit = isNonEmptyText(options.sessionId) ? options.sessionId.trim() : null;
      pending = explicit ?? `session-xinyun-${sha256Hex(archiveId).slice(0, 24)}`;
    } else if (isNonEmptyText(options.sessionId) && options.sessionId.trim() !== pending) {
      throw new XinyunError('SESSION_BINDING_CONFLICT', `档案 ${archiveId} 已有待认领会话 ${pending}，拒绝另建会话 ${options.sessionId.trim()}`, {
        stage: 'onboarding', archiveId, sessionId: options.sessionId.trim(), retryable: false,
        detail: { pendingSessionId: pending, requestedSessionId: options.sessionId.trim() },
      });
    }
    await this.reservePendingSession(archiveId, pending);

    // 崩溃窗口：上次 create 已落盘但响应丢失/未写盘 ⇒ 直接认领复用。
    if (await this._sessionExists(pending)) {
      this._knownSessions.add(pending);
      const titleSync = await this.syncSessionTitle(archiveId, pending, 'onboarding:ensureFirstSession');
      return {
        ok: true,
        archiveId,
        workspaceId: wsId,
        sessionId: pending,
        cwd: sessionCwd,
        preset: resolvedPreset,
        created: false,
        reused: true,
        existed: true,
        claimed: true,
        bound: false,
        titleSync,
      };
    }

    let createdRaw;
    try {
      // 真实 DSH 的 session.create 只接受 workspaceId 或 cwd 二者之一：
      // 已有 workspaceId 时只传 workspaceId（+ sessionId + agentPreset），不得再传 cwd，否则直接拒绝。
      createdRaw = await sc.create({
        workspaceId: wsId,
        sessionId: pending,
        agentPreset: resolvedPreset,
      });
    } catch (error) {
      // create 与崩溃竞态：若会话其实已存在，则认领复用，不报重复创建。
      if (await this._sessionExists(pending)) {
        this._knownSessions.add(pending);
        const titleSync = await this.syncSessionTitle(archiveId, pending, 'onboarding:ensureFirstSession');
        return {
          ok: true,
          archiveId,
          workspaceId: wsId,
          sessionId: pending,
          cwd: sessionCwd,
          preset: resolvedPreset,
          created: false,
          reused: true,
          existed: true,
          claimed: true,
          bound: false,
          adoptedAfterError: true,
          titleSync,
        };
      }
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('SESSION_CREATE_FAILED', `创建首个会话失败（workspaceId=${wsId}）：${errorMessage(error)}`, {
        stage: 'onboarding', archiveId, sessionId: pending, retryable: true,
        detail: { phase: 'session', workspaceId: wsId, pendingSessionId: pending }, cause: error,
      });
    }
    if (isRecord(createdRaw) && createdRaw.agentPreset !== undefined && createdRaw.agentPreset !== null
      && !isXinyunRolePreset(createdRaw.agentPreset)) {
      throw new XinyunError('SESSION_PRESET_MISMATCH', `sessionController.create 返回的 agentPreset 不是 ${XINYUN_ROLE_PRESET_ID}`, {
        stage: 'onboarding', archiveId, retryable: false,
        detail: { expected: XINYUN_ROLE_PRESET_ID, actual: createdRaw.agentPreset },
      });
    }
    const sessionId = extractSessionId(createdRaw) ?? pending;
    this._knownSessions.add(sessionId);
    if (sessionId !== pending) {
      // 宿主忽略传入 sessionId 时，立刻把真实 id 落为待认领，避免下次再建一个。
      await this._persistIds(archiveId, { pendingSessionId: sessionId });
    }
    const titleSync = await this.syncSessionTitle(archiveId, sessionId, 'onboarding:ensureFirstSession');
    return {
      ok: true,
      archiveId,
      workspaceId: wsId,
      sessionId,
      cwd: sessionCwd,
      preset: resolvedPreset,
      created: true,
      reused: false,
      existed: false,
      claimed: false,
      bound: false,
      titleSync,
    };
  }

  /**
   * 开场占位轮：发一条占位 prompt，让 DSH 会话脱离 blank（turnBoundary.lastTurn ≥ 1）。
   * loop-bridge 认出占位轮后不提交档案状态、并用 surface replace 把这一轮遮成一条系统占位提示。
   * 失败不抛、不让 provisioning 失败：档案/会话/绑定已经就绪，结果记在返回值里可见。
   */
  async _seedOpeningTurn(sessionId) {
    const sc = this.sessionController;
    if (!sc || typeof sc.prompt !== 'function') {
      return { sent: false, skipped: true, reason: 'sessionController.prompt unavailable' };
    }
    try {
      const accepted = await sc.prompt({
        requestId: randomUUID(),
        sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: OPENING_PROMPT_TEXT }],
      }, new AbortController().signal);
      return { sent: true, accepted: isRecord(accepted) ? accepted.accepted === true : true };
    } catch (error) {
      return { sent: false, error: errorMessage(error) };
    }
  }

  async ensureBinding(archiveId, sessionId, options = {}) {
    if (!isNonEmptyText(archiveId) || !isNonEmptyText(sessionId)) {
      throw new XinyunError('INVALID_INPUT', 'ensureBinding 需要 archiveId / sessionId', { stage: 'onboarding', retryable: false });
    }
    const archive = this.store.get(archiveId.trim());
    const id = archive.archiveId;
    const target = sessionId.trim();
    const ids = this._provisionIds(id);

    if (isNonEmptyText(ids.primarySessionId) && ids.primarySessionId !== target) {
      throw new XinyunError('SESSION_BINDING_CONFLICT', `档案 ${id} 已绑定唯一会话 ${ids.primarySessionId}，拒绝改绑/新建 ${target}`, {
        stage: 'onboarding', archiveId: id, sessionId: target, retryable: false,
        detail: { primarySessionId: ids.primarySessionId, requestedSessionId: target },
      });
    }
    if (isNonEmptyText(ids.pendingSessionId) && ids.pendingSessionId !== target) {
      throw new XinyunError('SESSION_BINDING_CONFLICT', `档案 ${id} 的待认领会话是 ${ids.pendingSessionId}，拒绝绑定 ${target}`, {
        stage: 'onboarding', archiveId: id, sessionId: target, retryable: false,
        detail: { pendingSessionId: ids.pendingSessionId, requestedSessionId: target },
      });
    }

    const existing = readBinding(this.store, id, this.io);
    let bindingResult;
    if (existing !== null) {
      if (existing.boundSessionIds.length > 0 && !existing.boundSessionIds.includes(target)) {
        throw new XinyunError('SESSION_BINDING_CONFLICT', `档案 ${id} 已绑定唯一会话 ${existing.boundSessionIds[0]}，拒绝改绑/新建 ${target}`, {
          stage: 'onboarding', archiveId: id, sessionId: target, retryable: false,
          detail: { boundSessionIds: [...existing.boundSessionIds], requestedSessionId: target },
        });
      }
      if (existing.activeSessionId !== null && existing.activeSessionId !== target) {
        throw new XinyunError('SESSION_BINDING_CONFLICT', `档案 ${id} 活跃会话为 ${existing.activeSessionId}，拒绝 ${target}`, {
          stage: 'onboarding', archiveId: id, sessionId: target, retryable: false,
          detail: { activeSessionId: existing.activeSessionId, requestedSessionId: target },
        });
      }
      if (existing.boundSessionIds.includes(target)) {
        // 已有绑定（含 active=null 的释放态）：不重写绑定文件，保持幂等。
        bindingResult = {
          archiveId: id,
          sessionId: target,
          path: xinyunPaths(this._runtimeDir(id)).sessionBindingPath,
          binding: existing,
          created: false,
          idempotent: true,
          changed: false,
        };
      } else {
        // 罕见：绑定文件存在但 boundSessionIds 为空 ⇒ 通过 bindSession 补齐（仍受唯一会话约束）。
        bindingResult = this._writeBinding(id, target);
      }
    } else {
      bindingResult = this._writeBinding(id, target);
    }

    if (ids.primarySessionId !== target || ids.pendingSessionId !== null
      || archive.entry?.primarySessionId !== target || archive.entry?.pendingSessionId !== null) {
      await this._persistIds(id, { primarySessionId: target, pendingSessionId: null });
    }
    return {
      ok: true,
      archiveId: id,
      sessionId: target,
      binding: readBinding(this.store, id, this.io),
      created: bindingResult.created === true,
      idempotent: bindingResult.idempotent === true,
      changed: bindingResult.changed === true,
      primarySessionId: target,
    };
  }

  _writeBinding(archiveId, sessionId) {
    try {
      return bindSession({
        store: this.store,
        archiveId,
        sessionId,
        io: this.io,
        nowIso: this.nowIso,
        ownerSessionId: `onboarding:${archiveId}`,
      });
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('ONBOARDING_BINDING_FAILED', `写会话绑定失败：${errorMessage(error)}`, {
        stage: 'onboarding', archiveId, sessionId, retryable: true, cause: error,
      });
    }
  }

  // ── 一站式 provision / confirmAndProvision ────────────────────────────────

  _readyResult(archiveId, fields) {
    const diag = this._saveDiag(archiveId, {
      status: 'ready',
      phase: 'done',
      attempts: fields.attempts,
      lastError: null,
    });
    const archive = this.store.get(archiveId);
    const ids = this._provisionIds(archiveId);
    const sessionCwd = this._sessionCwdOf(archive);
    return {
      ok: true,
      ready: true,
      status: 'ready',
      frozen: false,
      archiveId,
      workspaceId: fields.workspaceId ?? ids.workspaceId ?? null,
      workspacePath: archive.workspacePath,
      sessionId: fields.sessionId,
      primarySessionId: fields.sessionId,
      pendingSessionId: null,
      cwd: sessionCwd,
      preset: fields.preset ?? archive.manifest.presetId ?? this.preset,
      navigation: {
        archiveId,
        workspaceId: fields.workspaceId ?? ids.workspaceId ?? null,
        workspacePath: archive.workspacePath,
        sessionId: fields.sessionId,
        cwd: sessionCwd,
        preset: fields.preset ?? archive.manifest.presetId ?? this.preset,
      },
      uiReady: true,
      workspaceCreated: fields.workspaceCreated === true,
      sessionCreated: fields.sessionCreated === true,
      workspaceClaimed: fields.workspaceClaimed === true,
      sessionClaimed: fields.sessionClaimed === true,
      bindingCreated: fields.bindingCreated === true,
      reusedExistingBinding: fields.reusedExistingBinding === true,
      diagWriteOk: diag.diagWriteOk !== false,
      attempts: diag.attempts,
      lastError: null,
      updatedAt: diag.updatedAt,
      ...(fields.titleSync === undefined ? {} : { titleSync: fields.titleSync }),
      ...(fields.openingTurn === undefined ? {} : { openingTurn: fields.openingTurn }),
      confirm: fields.confirm ?? undefined,
    };
  }

  _failedResult(archiveId, status, phase, attempts, error) {
    const err = error instanceof XinyunError
      ? error
      : new XinyunError('ONBOARDING_FAILED', errorMessage(error), { stage: 'onboarding', archiveId, retryable: true, cause: error });
    const lastError = err.toJSON();
    const diag = this._saveDiag(archiveId, {
      status,
      phase,
      attempts,
      lastError,
    });
    return {
      ok: false,
      ready: false,
      status,
      frozen: status === 'frozen',
      archiveId,
      code: err.code,
      message: err.message,
      retryable: status === 'frozen' ? false : err.retryable === true,
      phase: diag.phase,
      attempts: diag.attempts,
      lastError,
      diagWriteOk: diag.diagWriteOk !== false,
      ...(err.detail === undefined ? {} : { detail: err.detail }),
      ...(err.fix === undefined ? {} : { fix: err.fix }),
      navigation: null,
      updatedAt: diag.updatedAt,
    };
  }

  async provision(archiveId, options = {}) {
    if (!isNonEmptyText(archiveId)) {
      return this._failedResult(null, 'failed', 'check', 1, new XinyunError('INVALID_INPUT', 'provision 需要 archiveId', { stage: 'onboarding', retryable: false }));
    }
    const id = archiveId.trim();
    let attempts = 1;
    let phase = 'check';
    let previousDiag = defaultDiag(id);
    try {
      previousDiag = this._readDiag(id);
      attempts = (previousDiag.attempts ?? 0) + 1;
    } catch (error) {
      attempts = 1;
      phase = 'state';
      return this._failedResult(id, 'failed', phase, attempts, error);
    }
    try {
      const archive = this.store.get(id);
      const migrating = archive.manifest.state.migration?.active === true;
      if (archive.manifest.state.sealed !== true && !migrating) {
        throw new XinyunError('ARCHIVE_NOT_SEALED', `档案 ${id} 尚未确认封存，不能自动创建 workspace/会话/绑定`, {
          stage: 'onboarding', archiveId: id, retryable: false,
          fix: '先完成六步建档并 confirm；或调用 confirmAndProvision',
        });
      }

      const ids = this._provisionIds(id);
      const binding = readBinding(this.store, id, this.io);
      const boundSessionId = this._boundSessionId(ids, binding);
      const requestedSessionId = isNonEmptyText(options.sessionId) ? options.sessionId.trim() : null;

      if (boundSessionId !== null) {
        phase = 'session-verify';
        if (requestedSessionId !== null && requestedSessionId !== boundSessionId) {
          throw new XinyunError('SESSION_BINDING_CONFLICT', `档案 ${id} 已绑定唯一会话 ${boundSessionId}，拒绝改绑/新建 ${requestedSessionId}`, {
            stage: 'onboarding', archiveId: id, sessionId: requestedSessionId, retryable: false,
            detail: { phase: 'session-verify', boundSessionId, requestedSessionId },
          });
        }
        const exists = await this._sessionExists(boundSessionId);
        if (!exists) {
          phase = 'session-verify';
          throw this._frozenError(id, boundSessionId, { phase, workspaceId: ids.workspaceId, primarySessionId: ids.primarySessionId });
        }
        this._knownSessions.add(boundSessionId);
        // M-2：bound 快路径也统一核实/认领 workspace（宿主删掉 workspace 时不返回假 ready）。
        phase = 'workspace';
        const workspace = await this.ensureWorkspace(id, options.title);
        const workspaceId = workspace.workspaceId;
        const workspaceMembership = await this.ensureWorkspaceMembership(id);
        phase = 'binding';
        await this.ensureBinding(id, boundSessionId, options);
        const titleSync = await this.syncSessionTitle(id, boundSessionId, 'onboarding:provision');
        // 已有绑定但会话仍是 blank（旧档案 / 上次占位没发成）：补发一次占位 prompt。
        const openingTurn = (await this._sessionIsBlank(boundSessionId))
          ? await this._seedOpeningTurn(boundSessionId)
          : null;
        return this._readyResult(id, {
          attempts,
          workspaceId,
          sessionId: boundSessionId,
          preset: archive.manifest.presetId ?? this.preset,
          reusedExistingBinding: true,
          bindingCreated: false,
          workspaceCreated: workspace.created === true,
          workspaceClaimed: workspace.claimed === true,
          workspaceMembership,
          titleSync,
          ...(openingTurn === null ? {} : { openingTurn }),
          confirm: options.confirmResult,
        });
      }

      phase = 'workspace';
      const workspace = await this.ensureWorkspace(id, options.title);
      phase = 'session';
      const session = await this.ensureFirstSession(
        workspace.workspaceId,
        this._sessionCwdOf(archive),
        isNonEmptyText(options.preset) ? options.preset.trim() : (archive.manifest.presetId ?? this.preset),
        { archiveId: id, ...(requestedSessionId === null ? {} : { sessionId: requestedSessionId }) },
      );
      const workspaceMembership = await this.ensureWorkspaceMembership(id);
      phase = 'binding';
      const bound = await this.ensureBinding(id, session.sessionId, options);
      const titleSync = await this.syncSessionTitle(id, bound.sessionId, 'onboarding:provision');
      // 开场占位轮：新会话/绑定完成后只要会话仍是 blank 就发一次占位 prompt，让 DSH 会话脱离 blank。
      // 不依赖 session.created（真实 DSH 首次 POST 可能返回 created=false；收养/异常路径同样 created=false），
      // 非 blank 不重复发。
      const openingTurn = (await this._sessionIsBlank(bound.sessionId))
        ? await this._seedOpeningTurn(bound.sessionId)
        : null;
      return this._readyResult(id, {
        attempts,
        workspaceId: workspace.workspaceId,
        sessionId: bound.sessionId,
        preset: session.preset,
        workspaceCreated: workspace.created === true,
        sessionCreated: session.created === true,
        workspaceClaimed: workspace.claimed === true,
        sessionClaimed: session.claimed === true,
        bindingCreated: bound.created === true,
        workspaceMembership,
        titleSync,
        ...(openingTurn === null ? {} : { openingTurn }),
        confirm: options.confirmResult,
      });
    } catch (error) {
      const err = error instanceof XinyunError
        ? error
        : new XinyunError('ONBOARDING_FAILED', `provision 失败：${errorMessage(error)}`, {
          stage: 'onboarding', archiveId: id, retryable: true, detail: { phase }, cause: error,
        });
      const errorPhase = isRecord(err.detail) && isNonEmptyText(err.detail.phase) ? err.detail.phase : phase;
      const frozen = err.code === 'ARCHIVE_FROZEN' || (isRecord(err.detail) && err.detail.status === 'frozen');
      return this._failedResult(id, frozen ? 'frozen' : 'failed', errorPhase, attempts, err);
    }
  }

  async confirmAndProvision(archiveId, options = {}) {
    if (!isNonEmptyText(archiveId)) {
      return this._failedResult(null, 'failed', 'confirm', 1, new XinyunError('INVALID_INPUT', 'confirmAndProvision 需要 archiveId', { stage: 'onboarding', retryable: false }));
    }
    const id = archiveId.trim();
    let confirmResult = null;
    if (this.machine !== null && typeof this.machine.step === 'function' && options.skipConfirm !== true) {
      const confirmInput = isRecord(options.confirmInput) ? { ...options.confirmInput } : {};
      for (const key of ['atEpochSeconds', 'txid', 'deadArchive', 'sealHash']) {
        if (options[key] !== undefined) confirmInput[key] = options[key];
      }
      try {
        confirmResult = await this.machine.step(id, 'confirm', confirmInput);
      } catch (error) {
        let attempts = 1;
        try { attempts = (this._readDiag(id).attempts ?? 0) + 1; } catch { attempts = 1; }
        return this._failedResult(id, 'failed', 'confirm', attempts, error);
      }
    }
    return this.provision(id, { ...options, ...(confirmResult === null ? {} : { confirmResult }) });
  }

  // ── 恢复 / 只读读数 / 禁止 reset ──────────────────────────────────────────

  async recoverBinding(archiveId) {
    const archive = this.store.get(archiveId);
    const ids = this._provisionIds(archive.archiveId);
    const binding = readBinding(this.store, archive.archiveId, this.io);
    const boundSessionId = this._boundSessionId(ids, binding);
    if (boundSessionId === null) {
      return { ok: true, archiveId: archive.archiveId, recovered: false, bound: false, sessionId: null };
    }
    if (!(await this._sessionExists(boundSessionId))) {
      throw this._frozenError(archive.archiveId, boundSessionId, { phase: 'recover', workspaceId: ids.workspaceId });
    }
    await this.ensureBinding(archive.archiveId, boundSessionId);
    return { ok: true, archiveId: archive.archiveId, recovered: true, bound: true, sessionId: boundSessionId };
  }

  async inspect(archiveId) {
    const archive = this.store.get(archiveId);
    const id = archive.archiveId;
    const ids = this._provisionIds(id);
    const binding = readBinding(this.store, id, this.io);
    const boundSessionId = this._boundSessionId(ids, binding);
    let diag;
    try {
      diag = this._readDiag(id);
    } catch (error) {
      diag = defaultDiag(id);
      diag.lastError = cloneError(error);
    }
    const sealed = archive.manifest.state.sealed === true;
    let status;
    let sessionExists = null;
    let frozen = false;
    if (!sealed) {
      status = 'not_sealed';
    } else if (boundSessionId !== null) {
      sessionExists = await this._sessionExists(boundSessionId);
      frozen = !sessionExists;
      status = sessionExists ? 'ready' : 'frozen';
    } else if (diag.status === 'failed') {
      status = 'failed';
    } else if (isNonEmptyText(ids.pendingSessionId)) {
      status = 'pending_session';
    } else {
      status = 'pending';
    }
    const navigation = status === 'ready'
      ? {
        archiveId: id,
        workspaceId: ids.workspaceId,
        workspacePath: archive.workspacePath,
        sessionId: boundSessionId,
        cwd: this._sessionCwdOf(archive),
        preset: archive.manifest.presetId ?? this.preset,
      }
      : null;
    return {
      ok: status === 'ready',
      archiveId: id,
      sealed,
      status,
      frozen,
      ready: status === 'ready',
      workspaceId: ids.workspaceId,
      workspacePath: archive.workspacePath,
      primarySessionId: ids.primarySessionId ?? boundSessionId,
      pendingSessionId: ids.pendingSessionId,
      bindingSessionId: boundSessionId,
      bindingActiveSessionId: binding?.activeSessionId ?? null,
      boundSessionIds: binding === null ? [] : [...binding.boundSessionIds],
      sessionExists,
      navigation,
      attempts: diag.attempts ?? 0,
      phase: diag.phase ?? null,
      lastError: diag.lastError ?? null,
      retryable: status === 'ready' || status === 'not_sealed' || status === 'frozen' ? false : true,
      updatedAt: diag.updatedAt ?? null,
      titleSync: this.titleSync.inspect(),
    };
  }

  /** 没有“重置对话”：想重新开始只能新建档案。任何 reset 路径都必须显式失败且不改盘。 */
  async reset(archiveId = null) {
    throw new XinyunError('ARCHIVE_NO_RESET', '没有“重置对话”：档案/记忆/情绪/对话历史是一条连续的命，想重新开始只能新建档案', {
      stage: 'onboarding', archiveId, retryable: false,
      fix: '新建档案（新 workspace + 新会话 + 新记忆/状态）；旧档案保持原绑定',
    });
  }

  async resetConversation(archiveId = null) {
    return this.reset(archiveId);
  }

  async resetSession(archiveId = null) {
    return this.reset(archiveId);
  }
}

export function createOnboardingProvisioner(options = {}) {
  return new OnboardingProvisioner(options);
}

export const createOnboarding = createOnboardingProvisioner;

function toProvisioner(value) {
  if (value instanceof OnboardingProvisioner) return value;
  if (isRecord(value) && typeof value.ensureWorkspace === 'function') return value;
  if (isRecord(value) && value.store) return new OnboardingProvisioner(value);
  throw new XinyunError('INVALID_INPUT', '需要 OnboardingProvisioner 或包含 store 的依赖对象', { stage: 'onboarding', retryable: false });
}

export async function ensureWorkspace(provisionerOrDeps, archiveId, title) {
  return toProvisioner(provisionerOrDeps).ensureWorkspace(archiveId, title);
}

export async function ensureFirstSession(provisionerOrDeps, workspaceId, cwd, preset, options) {
  return toProvisioner(provisionerOrDeps).ensureFirstSession(workspaceId, cwd, preset, options);
}

export async function provisionArchive(provisionerOrDeps, archiveId, options) {
  return toProvisioner(provisionerOrDeps).provision(archiveId, options);
}

export async function provision(provisionerOrDeps, archiveId, options) {
  return toProvisioner(provisionerOrDeps).provision(archiveId, options);
}

export async function ensureBinding(provisionerOrDeps, archiveId, sessionId, options) {
  return toProvisioner(provisionerOrDeps).ensureBinding(archiveId, sessionId, options);
}

export async function recoverBinding(provisionerOrDeps, archiveId) {
  return toProvisioner(provisionerOrDeps).recoverBinding(archiveId);
}

export async function confirmAndProvision(provisionerOrDeps, archiveId, options) {
  return toProvisioner(provisionerOrDeps).confirmAndProvision(archiveId, options);
}

export async function resetSession(archiveId = null) {
  throw new XinyunError('ARCHIVE_NO_RESET', '没有“重置对话”：档案/记忆/情绪/对话历史是一条连续的命，想重新开始只能新建档案', {
    stage: 'onboarding', archiveId, retryable: false,
    fix: '新建档案（新 workspace + 新会话 + 新记忆/状态）；旧档案保持原绑定',
  });
}
