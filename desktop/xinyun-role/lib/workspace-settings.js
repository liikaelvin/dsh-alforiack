/**
 * lib/workspace-settings.js —— 共享工作区设置（插件自己的持久化文件 + 运行时切换/迁移安全）
 *
 * 唯一持久化位置（插件自己的设置文件，不写 DSH 全局配置/凭据）：
 *   ~/.dsh/xinyun-role/settings.json（homedir 可注入，测试用临时目录）
 * 形状：{ schema: 'xinyun-workspace-settings/v1', workspaceRoot: '<绝对路径>', workspaceTitle: '方寸心云角色', updatedAt? }
 *
 * 规则：
 *  - 设置文件存在时优先于 profile 配置（cordis.patch.yml）里的 workspaceRoot / workspaceTitle；
 *  - 不存在时回落 profile 配置；文件损坏（坏 JSON / 形状不对 / 非绝对路径）抛 WORKSPACE_SETTINGS_CORRUPT
 *    fail-visible，绝不静默重置或覆盖；
 *  - 原子写（writeJsonAtomic：tmp → rename → 回读校验）；
 *  - 更换路径：仅当档案索引为空且当前共享 workspace 没有 sessionIds 时允许；
 *    否则抛 WORKSPACE_MIGRATION_UNSUPPORTED——DSH 不支持已有会话目录直接迁移
 *    （SessionHeader.cwd 不可变 / WorkspaceEntity 无 setPath / 会话日志按 cwd 编码 / 无 import API），
 *    绝不移动/删除任何档案或会话数据，当前设置与运行时状态不变；
 *  - 安全切换成功后，若旧共享 workspace 无 sessionIds 且标题是本插件共享工作区标题，
 *    调用 workspaceRegistry.delete(id) 仅注销旧工作区注册（DSH 保留目录与全部会话日志）；
 *    删除失败不影响已完成的切换，返回 oldWorkspaceKept:true + oldWorkspaceDeleteError/warnings；
 *    有会话或档案非空仍按现有规则拒绝，不注销任何 workspace；不删除新 workspace、不误删其它工作区；
 *  - 相同路径保存幂等；
 *  - 出错回滚：创建新 workspace 后写设置文件失败时清理新建 workspace（若宿主提供删除能力），
 *    运行时 store / onboarding 只在设置文件写成功后更新。
 */
import { homedir as osHomedir } from 'node:os';
import { mkdirSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';

export const WORKSPACE_SETTINGS_SCHEMA = 'xinyun-workspace-settings/v1';
export const DEFAULT_SHARED_WORKSPACE_TITLE = '方寸心云角色';
export const WORKSPACE_SETTINGS_RELATIVE = join('.dsh', 'xinyun-role', 'settings.json');

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));

function pathKey(value) {
  const resolved = resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** 设置文件绝对路径。显式 settingsFile 优先；否则 <homedir>/.dsh/xinyun-role/settings.json。 */
export function resolveWorkspaceSettingsPath(options = {}) {
  if (isNonEmptyText(options.settingsFile)) return resolve(options.settingsFile.trim());
  if (!isNonEmptyText(options.homedir)) {
    // DSH 的隔离 home：DSH_HOME 指向与 ~/.dsh 同级的根；此时设置文件在 <DSH_HOME>/xinyun-role/settings.json。
    // 未设置 DSH_HOME 时保持旧路径 ~/.dsh/xinyun-role/settings.json。
    const dshHome = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : '';
    if (dshHome !== '') return resolve(dshHome, 'xinyun-role', 'settings.json');
  }
  const home = isNonEmptyText(options.homedir) ? options.homedir.trim() : osHomedir();
  return resolve(home, WORKSPACE_SETTINGS_RELATIVE);
}

function validateStoredSettings(raw, path) {
  const fail = (message) => {
    throw new XinyunError('WORKSPACE_SETTINGS_CORRUPT', `共享工作区设置文件损坏（${path}）：${message}`, {
      stage: 'workspace-settings', retryable: false,
      detail: { path },
      fix: '请检查或从备份恢复该设置文件；插件不会静默重置它',
    });
  };
  if (!isRecord(raw)) fail('内容不是 JSON 对象');
  if (raw.schema !== WORKSPACE_SETTINGS_SCHEMA) {
    fail(`schema 不匹配（期望 ${WORKSPACE_SETTINGS_SCHEMA}，实得 ${String(raw.schema)}）`);
  }
  if (!isNonEmptyText(raw.workspaceRoot) || !isAbsolute(raw.workspaceRoot.trim())) {
    fail('workspaceRoot 必须是非空绝对路径');
  }
  if (raw.workspaceTitle !== undefined && raw.workspaceTitle !== null && !isNonEmptyText(raw.workspaceTitle)) {
    fail('workspaceTitle 必须是非空字符串');
  }
  for (const field of ['archivesRoot', 'rollbackRoot']) {
    if (raw[field] !== undefined && raw[field] !== null && (!isNonEmptyText(raw[field]) || !isAbsolute(raw[field].trim()))) {
      fail(`${field} 必须是非空绝对路径`);
    }
  }
  return {
    schema: WORKSPACE_SETTINGS_SCHEMA,
    workspaceRoot: resolve(raw.workspaceRoot.trim()),
    workspaceTitle: isNonEmptyText(raw.workspaceTitle) ? raw.workspaceTitle.trim() : DEFAULT_SHARED_WORKSPACE_TITLE,
    ...(isNonEmptyText(raw.archivesRoot) ? { archivesRoot: resolve(raw.archivesRoot.trim()) } : {}),
    ...(isNonEmptyText(raw.rollbackRoot) ? { rollbackRoot: resolve(raw.rollbackRoot.trim()) } : {}),
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

function isPermissionDenied(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  if (code === 'EACCES' || code === 'EPERM' || code === 'ERR_ACCESS_DENIED') return true;
  return /ERR_ACCESS_DENIED|Access to this API has been restricted|EACCES|EPERM/iu.test(errorMessage(error));
}

/**
 * 读取共享工作区设置。缺文件返回 { exists:false }；文件存在但损坏抛 WORKSPACE_SETTINGS_CORRUPT（不静默重置）。
 * 权限不足（例如受限子进程读不到 home）不是文件损坏：返回 exists:false + inaccessible:true，由调用方可见地记警告并回落 config。
 */
export function loadWorkspaceSettings(options = {}) {
  const io = options.io ?? NODE_IO;
  const path = resolveWorkspaceSettingsPath(options);
  let exists = false;
  try {
    exists = io.existsSync(path);
  } catch (error) {
    if (isPermissionDenied(error)) {
      return {
        path, exists: false, workspaceRoot: null, workspaceTitle: null, data: null,
        inaccessible: true, error: errorMessage(error),
      };
    }
    throw new XinyunError('WORKSPACE_SETTINGS_CORRUPT', `无法检查共享工作区设置文件（${path}）：${errorMessage(error)}`, {
      stage: 'workspace-settings', retryable: false, detail: { path }, cause: error,
    });
  }
  if (!exists) {
    return { path, exists: false, workspaceRoot: null, workspaceTitle: null, data: null };
  }
  let raw;
  try {
    raw = readJsonFile(path, io);
  } catch (error) {
    if (isPermissionDenied(error)) {
      return {
        path, exists: false, workspaceRoot: null, workspaceTitle: null, data: null,
        inaccessible: true, error: errorMessage(error),
      };
    }
    throw new XinyunError('WORKSPACE_SETTINGS_CORRUPT', `共享工作区设置文件损坏（${path}）：${errorMessage(error)}`, {
      stage: 'workspace-settings', retryable: false, detail: { path }, cause: error,
      fix: '请检查或从备份恢复该设置文件；插件不会静默重置它',
    });
  }
  if (raw === null) {
    throw new XinyunError('WORKSPACE_SETTINGS_CORRUPT', `共享工作区设置文件损坏（${path}）：文件为空`, {
      stage: 'workspace-settings', retryable: false, detail: { path },
      fix: '请检查或从备份恢复该设置文件；插件不会静默重置它',
    });
  }
  const data = validateStoredSettings(raw, path);
  return { path, exists: true, workspaceRoot: data.workspaceRoot, workspaceTitle: data.workspaceTitle, data };
}

/** 原子写入共享工作区设置文件。失败抛 WORKSPACE_SAVE_FAILED（不破坏旧文件）。 */
export function saveWorkspaceSettingsFile(input, options = {}) {
  const io = options.io ?? NODE_IO;
  const path = resolveWorkspaceSettingsPath(options);
  const workspaceRoot = typeof input?.workspaceRoot === 'string' ? input.workspaceRoot.trim() : '';
  if (workspaceRoot === '' || !isAbsolute(workspaceRoot)) {
    throw new XinyunError('WORKSPACE_PATH_INVALID', `共享工作区路径必须是完整绝对路径：${String(input?.workspaceRoot ?? '')}`, {
      stage: 'workspace-settings', retryable: false,
      fix: '填写完整绝对路径（例如 D:\\心云\\工作区），或点击「选择目录」',
    });
  }
  const workspaceTitle = isNonEmptyText(input?.workspaceTitle) ? input.workspaceTitle.trim() : DEFAULT_SHARED_WORKSPACE_TITLE;
  // profile 配置可能被外部（如 dsh-market 快照）重写掉；设置文件顺带记住 archivesRoot/rollbackRoot，
  // 更新工作区显示名时保留它们，作为插件配置缺失时的持久兜底（不是第二真相：只在 profile 未给时回落）。
  let prior = null;
  try { prior = loadWorkspaceSettings({ settingsFile: path, io }); } catch { prior = null; }
  const priorArchivesRoot = prior?.exists === true && isNonEmptyText(prior.data?.archivesRoot) && isAbsolute(prior.data.archivesRoot)
    ? resolve(prior.data.archivesRoot)
    : null;
  const priorRollbackRoot = prior?.exists === true && isNonEmptyText(prior.data?.rollbackRoot) && isAbsolute(prior.data.rollbackRoot)
    ? resolve(prior.data.rollbackRoot)
    : null;
  const nextArchivesRoot = isNonEmptyText(input?.archivesRoot) && isAbsolute(input.archivesRoot.trim())
    ? resolve(input.archivesRoot.trim())
    : priorArchivesRoot;
  const nextRollbackRoot = isNonEmptyText(input?.rollbackRoot) && isAbsolute(input.rollbackRoot.trim())
    ? resolve(input.rollbackRoot.trim())
    : priorRollbackRoot;
  const payload = {
    schema: WORKSPACE_SETTINGS_SCHEMA,
    workspaceRoot: resolve(workspaceRoot),
    workspaceTitle,
    ...(nextArchivesRoot === null ? {} : { archivesRoot: nextArchivesRoot }),
    ...(nextRollbackRoot === null ? {} : { rollbackRoot: nextRollbackRoot }),
    ...(typeof input?.updatedAt === 'string' && input.updatedAt !== '' ? { updatedAt: input.updatedAt } : {}),
  };
  try {
    writeJsonAtomic(path, payload, io);
  } catch (error) {
    throw new XinyunError('WORKSPACE_SAVE_FAILED', `保存共享工作区设置失败（${path}）：${errorMessage(error)}`, {
      stage: 'workspace-settings', retryable: true, detail: { path }, cause: error,
    });
  }
  return { path, data: payload };
}

function extractWorkspaceId(value) {
  if (isNonEmptyText(value)) return value.trim();
  if (!isRecord(value)) return null;
  for (const candidate of [value.id, value.workspaceId, value.workspace?.id]) {
    if (isNonEmptyText(candidate)) return candidate.trim();
  }
  return null;
}

function extractSessionIds(workspace) {
  if (!isRecord(workspace)) return [];
  if (Array.isArray(workspace.sessionIds)) {
    return workspace.sessionIds.map((item) => (isNonEmptyText(item) ? item.trim() : extractWorkspaceId(item))).filter((item) => item !== null);
  }
  if (Array.isArray(workspace.sessions)) {
    return workspace.sessions.map((item) => (isNonEmptyText(item) ? item.trim() : (isRecord(item) && isNonEmptyText(item.id) ? item.id.trim() : null))).filter((item) => item !== null);
  }
  return [];
}

export class WorkspaceSettingsManager {
  /**
   * @param {{
   *   store: import('./archive-store.js').ArchiveStore,
   *   onboarding?: import('./onboarding.js').OnboardingProvisioner,
   *   getWorkspaceRegistry?: () => object | null,
   *   deleteWorkspace?: (workspaceId: string, context?: object) => unknown | Promise<unknown>,
   *   settingsPath?: string,
   *   homedir?: string,
   *   io?: typeof NODE_IO,
   *   nowIso?: () => string,
   * }} options
   */
  constructor(options = {}) {
    if (!options.store || typeof options.store.list !== 'function') {
      throw new XinyunError('INVALID_INPUT', 'WorkspaceSettingsManager 需要注入 ArchiveStore', { stage: 'workspace-settings', retryable: false });
    }
    this.store = options.store;
    this.onboarding = options.onboarding ?? null;
    this.getWorkspaceRegistry = typeof options.getWorkspaceRegistry === 'function'
      ? options.getWorkspaceRegistry
      : () => (isRecord(options.workspaceRegistry) || typeof options.workspaceRegistry === 'object' ? options.workspaceRegistry : null);
    this.deleteWorkspace = typeof options.deleteWorkspace === 'function' ? options.deleteWorkspace : null;
    this.settingsPath = resolveWorkspaceSettingsPath(options);
    this.homedir = isNonEmptyText(options.homedir) ? options.homedir.trim() : undefined;
    this.io = options.io ?? NODE_IO;
    this.nowIso = options.nowIso ?? (() => new Date().toISOString());
  }

  _registry() {
    try {
      const value = this.getWorkspaceRegistry();
      return value !== null && value !== undefined && typeof value === 'object' ? value : null;
    } catch {
      return null;
    }
  }

  async _findByPath(registry, workspacePath) {
    if (!registry || !isNonEmptyText(workspacePath)) return null;
    const target = pathKey(workspacePath);
    for (const name of ['findByPath', 'getByPath', 'findWorkspaceByPath']) {
      if (typeof registry[name] !== 'function') continue;
      try {
        const found = await registry[name](workspacePath);
        if (found) return found;
      } catch { /* 继续尝试下一个查询口 */ }
    }
    for (const name of ['list', 'listWorkspaces', 'getAll', 'getWorkspaces']) {
      if (typeof registry[name] !== 'function') continue;
      try {
        const value = await registry[name]();
        const listed = Array.isArray(value)
          ? value
          : (Array.isArray(value?.workspaces) ? value.workspaces : (Array.isArray(value?.items) ? value.items : []));
        for (const item of listed) {
          if (!isRecord(item)) continue;
          const candidate = item.path ?? item.rootPath ?? item.workspacePath ?? item.cwd;
          if (isNonEmptyText(candidate) && pathKey(candidate) === target) return item;
        }
        return null;
      } catch { /* 继续 */ }
    }
    if (Array.isArray(registry.workspaces)) {
      for (const item of registry.workspaces) {
        if (!isRecord(item)) continue;
        const candidate = item.path ?? item.rootPath ?? item.workspacePath ?? item.cwd;
        if (isNonEmptyText(candidate) && pathKey(candidate) === target) return item;
      }
    }
    return null;
  }

  _validatePath(value) {
    if (!isNonEmptyText(value) || !isAbsolute(value.trim())) {
      throw new XinyunError('WORKSPACE_PATH_INVALID', `共享工作区路径必须是完整绝对路径：${String(value ?? '')}`, {
        stage: 'workspace-settings', retryable: false,
        detail: { path: value ?? null },
        fix: '填写完整绝对路径（例如 D:\\心云\\工作区），不要用相对路径；也可以点击「选择目录」',
      });
    }
    return resolve(value.trim());
  }

  _sourceOf(currentPath) {
    let fileExists = false;
    try { fileExists = this.io.existsSync(this.settingsPath); } catch { fileExists = false; }
    if (fileExists) return 'settings';
    return currentPath ? 'config' : 'none';
  }

  async _inspectState() {
    const archiveCount = this.store.list().length;
    const path = this.store.workspaceRoot ?? null;
    const title = isNonEmptyText(this.onboarding?.sharedWorkspaceTitle)
      ? this.onboarding.sharedWorkspaceTitle
      : DEFAULT_SHARED_WORKSPACE_TITLE;
    const registry = this._registry();
    let workspace = null;
    let lookupError = null;
    if (path !== null && registry !== null) {
      try {
        workspace = await this._findByPath(registry, path);
      } catch (error) {
        lookupError = errorMessage(error);
      }
    }
    const workspaceId = extractWorkspaceId(workspace);
    const sessionIds = extractSessionIds(workspace);
    const sessionCount = sessionIds.length;
    let canChange = true;
    let reason = '';
    if (archiveCount > 0) {
      canChange = false;
      reason = `当前还有 ${archiveCount} 个档案。DSH 不支持已有会话目录直接迁移，因此不能更换共享工作区；未移动任何文件，当前设置保持不变。`;
    } else if (sessionCount > 0) {
      canChange = false;
      reason = `当前共享工作区里还有 ${sessionCount} 个会话。DSH 不支持已有会话目录直接迁移，因此不能更换共享工作区；未移动任何文件，当前设置保持不变。`;
    } else if (path !== null && registry === null) {
      canChange = false;
      reason = 'DSH 工作区服务尚未就绪，暂时无法确认共享工作区是否已有会话；请稍后刷新再试。';
    } else if (lookupError !== null) {
      canChange = false;
      reason = `暂时无法读取 DSH 共享工作区状态（${lookupError}）；为避免误迁移，暂不允许更换路径。`;
    }
    return {
      ok: true,
      workspace: {
        path,
        title,
        workspaceId,
        canChange,
        reason,
        archiveCount,
        sessionCount,
        configured: path !== null,
        source: this._sourceOf(path),
        settingsPath: this.settingsPath,
      },
    };
  }

  /** GET /xinyun/admin/workspace 的数据。只读、不创建任何目录/工作区/设置文件。 */
  async inspect() {
    return this._inspectState();
  }

  _applyRuntime(path, title) {
    if (typeof this.store.setWorkspaceRoot === 'function') this.store.setWorkspaceRoot(path);
    else this.store.workspaceRoot = path === null ? null : resolve(path);
    if (this.onboarding !== null) {
      if (typeof this.onboarding.setSharedWorkspace === 'function') {
        this.onboarding.setSharedWorkspace(path, title);
      } else {
        this.onboarding.sharedWorkspaceRoot = path === null ? null : resolve(path);
        this.onboarding.sharedWorkspaceTitle = title;
      }
    }
  }

  async _updateWorkspaceTitle(registry, workspace, workspaceId, nextTitle) {
    if (!isNonEmptyText(nextTitle)) return;
    if (workspace && typeof workspace.setTitle === 'function') {
      await workspace.setTitle(nextTitle);
      return;
    }
    if (registry && typeof registry.setTitle === 'function' && isNonEmptyText(workspaceId)) {
      await registry.setTitle(workspaceId, nextTitle);
    }
  }

  async _cleanupCreatedWorkspace(registry, workspaceId) {
    if (!isNonEmptyText(workspaceId)) return { cleaned: false, reason: 'missing-workspace-id' };
    try {
      if (this.deleteWorkspace !== null) {
        await this.deleteWorkspace(workspaceId, { reason: 'workspace-settings-rollback' });
        return { cleaned: true };
      }
      if (registry && typeof registry.delete === 'function') {
        await registry.delete(workspaceId);
        return { cleaned: true };
      }
      return { cleaned: false, reason: 'delete-api-unavailable' };
    } catch (error) {
      return { cleaned: false, error: errorMessage(error) };
    }
  }

  /**
   * 安全切换后注销旧空共享 workspace 的注册（DSH workspaceRegistry.delete 只删注册，保留目录与全部会话日志）。
   * 删除失败不抛错：由调用方记录诊断并保留旧工作区。
   */
  async _deleteOldEmptySharedWorkspace(registry, workspaceId) {
    if (!isNonEmptyText(workspaceId)) return { deleted: false, error: 'missing-workspace-id' };
    try {
      if (this.deleteWorkspace !== null) {
        await this.deleteWorkspace(workspaceId, { reason: 'workspace-settings-switch' });
        return { deleted: true };
      }
      if (registry && typeof registry.delete === 'function') {
        await registry.delete(workspaceId);
        return { deleted: true };
      }
      return { deleted: false, error: 'delete-api-unavailable' };
    } catch (error) {
      return { deleted: false, error: errorMessage(error) };
    }
  }

  async _ensureWorkspaceAt(registry, targetPath, title) {
    const existing = await this._findByPath(registry, targetPath);
    if (existing !== null) {
      const id = extractWorkspaceId(existing);
      if (!isNonEmptyText(id)) {
        throw new XinyunError('WORKSPACE_CREATE_FAILED', `已有共享工作区缺少有效标识（path=${targetPath}）`, {
          stage: 'workspace-settings', retryable: false, detail: { path: targetPath },
        });
      }
      return { workspaceId: id, workspace: existing, created: false, title: isNonEmptyText(existing.title) ? existing.title : title };
    }
    if (typeof registry.create !== 'function') {
      throw new XinyunError('WORKSPACE_CREATE_FAILED', 'DSH 工作区服务不支持创建共享工作区（缺少 workspaceRegistry.create）', {
        stage: 'workspace-settings', retryable: false,
      });
    }
    try {
      mkdirSync(targetPath, { recursive: true });
    } catch (error) {
      throw new XinyunError('WORKSPACE_CREATE_FAILED', `创建共享工作区目录失败（${targetPath}）：${errorMessage(error)}`, {
        stage: 'workspace-settings', retryable: true, detail: { path: targetPath }, cause: error,
      });
    }
    let created;
    try {
      created = await registry.create(targetPath, title);
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('WORKSPACE_CREATE_FAILED', `创建共享工作区失败（path=${targetPath}）：${errorMessage(error)}`, {
        stage: 'workspace-settings', retryable: true, detail: { path: targetPath }, cause: error,
      });
    }
    const workspaceId = extractWorkspaceId(created);
    if (!isNonEmptyText(workspaceId)) {
      throw new XinyunError('WORKSPACE_CREATE_FAILED', `workspaceRegistry.create 未返回有效 workspace id（path=${targetPath}）`, {
        stage: 'workspace-settings', retryable: true, detail: { path: targetPath, created },
      });
    }
    return {
      workspaceId,
      workspace: created,
      created: true,
      title: isRecord(created) && isNonEmptyText(created.title) ? created.title : title,
    };
  }

  /**
   * POST /xinyun/admin/workspace { path, title? }
   * 保存/切换共享工作区；相同路径幂等；有档案或当前 workspace 有 sessionIds 时明确拒绝且不改任何状态。
   */
  async update(input = {}) {
    if (!isRecord(input)) {
      throw new XinyunError('INVALID_INPUT', '保存共享工作区需要 JSON 对象 { path, title? }', {
        stage: 'workspace-settings', retryable: false,
      });
    }
    const rawPath = input.path !== undefined ? input.path : input.workspaceRoot;
    const targetPath = this._validatePath(rawPath);
    const currentPath = this.store.workspaceRoot ? resolve(this.store.workspaceRoot) : null;
    const currentTitle = isNonEmptyText(this.onboarding?.sharedWorkspaceTitle)
      ? this.onboarding.sharedWorkspaceTitle.trim()
      : DEFAULT_SHARED_WORKSPACE_TITLE;
    if (input.title !== undefined && input.title !== null && typeof input.title !== 'string') {
      throw new XinyunError('INVALID_INPUT', '工作区显示名必须是字符串', { stage: 'workspace-settings', retryable: false });
    }
    const requestedTitle = isNonEmptyText(input.title) ? input.title.trim() : null;
    const desiredTitle = requestedTitle ?? currentTitle ?? DEFAULT_SHARED_WORKSPACE_TITLE;
    const samePath = currentPath !== null && pathKey(currentPath) === pathKey(targetPath);

    if (!samePath) {
      const archiveCount = this.store.list().length;
      if (archiveCount > 0) {
        throw new XinyunError(
          'WORKSPACE_MIGRATION_UNSUPPORTED',
          `不能更换共享工作区：当前还有 ${archiveCount} 个档案，DSH 不支持已有会话目录直接迁移（会话路径不可改、会话日志按原路径存放）。未移动任何文件，当前设置保持不变。`,
          {
            stage: 'workspace-settings', retryable: false,
            detail: { archiveCount, currentPath, targetPath },
            fix: '先删除全部档案（空档案删除不会删除共享工作区），再更换共享工作区路径；已有档案只能留在当前共享工作区下',
          },
        );
      }
      const registry = this._registry();
      if (registry === null) {
        throw new XinyunError('WORKSPACE_REGISTRY_MISSING', 'DSH 工作区服务尚未就绪，无法确认/创建共享工作区；当前设置未改变', {
          stage: 'workspace-settings', retryable: true,
        });
      }
      let currentWorkspace = null;
      if (currentPath !== null) {
        try {
          currentWorkspace = await this._findByPath(registry, currentPath);
        } catch (error) {
          throw new XinyunError('WORKSPACE_MIGRATION_UNSUPPORTED', `无法确认当前共享工作区是否有会话，拒绝更换路径：${errorMessage(error)}；未移动任何文件，当前设置不变`, {
            stage: 'workspace-settings', retryable: false,
            detail: { currentPath, targetPath }, cause: error,
          });
        }
      }
      const currentSessions = extractSessionIds(currentWorkspace);
      if (currentSessions.length > 0) {
        throw new XinyunError(
          'WORKSPACE_MIGRATION_UNSUPPORTED',
          `不能更换共享工作区：当前共享工作区里已有 ${currentSessions.length} 个会话，DSH 不支持已有会话目录直接迁移（会话路径不可改、会话日志按原路径存放）。未移动任何文件，当前设置保持不变。`,
          {
            stage: 'workspace-settings', retryable: false,
            detail: { sessionIds: currentSessions, currentPath, targetPath },
            fix: '共享工作区里已有会话时保持当前路径；会话历史无法直接迁移到新目录',
          },
        );
      }

      const ensured = await this._ensureWorkspaceAt(registry, targetPath, desiredTitle);
      const effectiveTitle = ensured.created === true ? ensured.title : (isNonEmptyText(ensured.title) ? ensured.title : desiredTitle);
      try {
        saveWorkspaceSettingsFile(
          { workspaceRoot: targetPath, workspaceTitle: effectiveTitle, updatedAt: this.nowIso() },
          { settingsFile: this.settingsPath, io: this.io },
        );
      } catch (error) {
        const cleanup = ensured.created ? await this._cleanupCreatedWorkspace(registry, ensured.workspaceId) : null;
        if (error instanceof XinyunError) {
          if (cleanup !== null) error.detail = { ...(isRecord(error.detail) ? error.detail : {}), rollback: cleanup };
          throw error;
        }
        throw new XinyunError('WORKSPACE_SAVE_FAILED', `保存共享工作区设置失败：${errorMessage(error)}`, {
          stage: 'workspace-settings', retryable: true, detail: { path: this.settingsPath, rollback: cleanup }, cause: error,
        });
      }
      this._applyRuntime(targetPath, effectiveTitle);

      // 安全切换成功：旧共享 workspace 为空且标题匹配本插件共享工作区时，仅注销旧注册（保留目录/日志）。
      const oldWorkspaceId = extractWorkspaceId(currentWorkspace);
      const oldWorkspaceTitle = isRecord(currentWorkspace) && isNonEmptyText(currentWorkspace.title)
        ? currentWorkspace.title.trim()
        : null;
      const looksLikeSharedWorkspace = oldWorkspaceTitle !== null
        && (oldWorkspaceTitle === currentTitle || oldWorkspaceTitle === DEFAULT_SHARED_WORKSPACE_TITLE);
      const isSameAsNewWorkspace = isNonEmptyText(oldWorkspaceId)
        && (oldWorkspaceId === ensured.workspaceId
          || (isNonEmptyText(currentPath) && pathKey(currentPath) === pathKey(targetPath)));
      let oldWorkspaceDeleted = false;
      let oldWorkspaceDeleteError = null;
      let oldWorkspaceKept = currentWorkspace !== null;
      if (currentWorkspace !== null && looksLikeSharedWorkspace && !isSameAsNewWorkspace) {
        const deletion = await this._deleteOldEmptySharedWorkspace(registry, oldWorkspaceId);
        if (deletion.deleted === true) {
          oldWorkspaceDeleted = true;
          oldWorkspaceKept = false;
        } else {
          oldWorkspaceDeleteError = deletion.error ?? 'unknown-error';
        }
      }
      const warnings = oldWorkspaceDeleteError !== null
        ? [{
            code: 'OLD_WORKSPACE_DELETE_FAILED',
            message: `旧共享工作区注册清理失败（${oldWorkspaceId ?? 'unknown'}）：${oldWorkspaceDeleteError}；设置已保存、新工作区可用，旧空工作区仍保留在 DSH 列表中`,
          }]
        : [];
      const state = await this._inspectState();
      return {
        ...state,
        changed: true,
        idempotent: false,
        previousPath: currentPath,
        createdWorkspace: ensured.created === true,
        oldWorkspaceId,
        oldWorkspaceKept,
        oldWorkspaceDeleted,
        ...(oldWorkspaceDeleteError !== null ? { oldWorkspaceDeleteError } : {}),
        ...(warnings.length > 0 ? { warnings } : {}),
      };
    }

    // 相同路径保存：幂等（不新建第二个 workspace、不重复写相同设置）。
    const registry = this._registry();
    let workspace = null;
    if (registry !== null) {
      workspace = await this._findByPath(registry, targetPath);
      if (workspace === null) {
        if (this.store.list().length > 0) {
          throw new XinyunError('WORKSPACE_MIGRATION_UNSUPPORTED', '当前档案已存在但找不到对应共享工作区，无法重新认领；未改动任何数据，当前设置不变', {
            stage: 'workspace-settings', retryable: false, detail: { currentPath, targetPath },
          });
        }
        const ensured = await this._ensureWorkspaceAt(registry, targetPath, desiredTitle);
        workspace = ensured.workspace;
      }
    }
    const workspaceId = extractWorkspaceId(workspace);
    const existingTitle = isRecord(workspace) && isNonEmptyText(workspace.title) ? workspace.title.trim() : null;
    const nextTitle = requestedTitle ?? existingTitle ?? currentTitle ?? DEFAULT_SHARED_WORKSPACE_TITLE;
    const titleNeedsUpdate = existingTitle !== null && existingTitle !== nextTitle;
    if (titleNeedsUpdate) {
      try {
        await this._updateWorkspaceTitle(registry, workspace, workspaceId, nextTitle);
      } catch (error) {
        throw new XinyunError('WORKSPACE_SAVE_FAILED', `更新共享工作区显示名失败：${errorMessage(error)}`, {
          stage: 'workspace-settings', retryable: true, cause: error,
        });
      }
    }
    let existingSettings = null;
    try {
      existingSettings = loadWorkspaceSettings({ settingsFile: this.settingsPath, io: this.io });
    } catch (error) {
      // 损坏的设置文件不能静默覆盖：向上抛 fail-visible。
      throw error;
    }
    const settingsMatch = existingSettings.exists === true
      && pathKey(existingSettings.workspaceRoot) === pathKey(targetPath)
      && existingSettings.workspaceTitle === nextTitle;
    const runtimeMatch = currentPath !== null && pathKey(currentPath) === pathKey(targetPath) && currentTitle === nextTitle;
    let settingsWritten = false;
    if (!settingsMatch || !runtimeMatch) {
      try {
        saveWorkspaceSettingsFile(
          { workspaceRoot: targetPath, workspaceTitle: nextTitle, updatedAt: this.nowIso() },
          { settingsFile: this.settingsPath, io: this.io },
        );
        settingsWritten = true;
      } catch (error) {
        if (titleNeedsUpdate && registry !== null) {
          try { await this._updateWorkspaceTitle(registry, workspace, workspaceId, existingTitle); } catch { /* 标题回滚尽力而为 */ }
        }
        throw error;
      }
    }
    this._applyRuntime(targetPath, nextTitle);
    const state = await this._inspectState();
    const changed = settingsWritten || titleNeedsUpdate;
    return {
      ...state,
      changed,
      idempotent: !changed,
      previousPath: currentPath,
      createdWorkspace: false,
      oldWorkspaceKept: workspace !== null,
    };
  }
}

export function createWorkspaceSettingsManager(options = {}) {
  return new WorkspaceSettingsManager(options);
}
