/**
 * lib/archive-admin.js —— M3-UI1 host 侧档案管理能力
 *
 * 面向即将实现的设置页客户端提供稳定接口：
 *  - 列表/详情：listArchives() / getArchive(id)（不含人设正文、草稿、密钥等敏感信息）；
 *  - 六步建档封装：profile / render / renderConfirm / archive / compile / confirm；
 *    confirm 走 OnboardingProvisioner.confirmAndProvision 自动建 workspace + 首个会话 + 绑定，
 *    返回导航（sessionId / workspaceId）与可重试错误；所有操作幂等、失败可见；
 *  - 编辑档案（M3-UI1b）：从已封存档案进入独立编辑草稿（beginEdit → stepEdit? → commitEdit / cancelEdit），
 *    提交时原子替换档案产物（dead-archive/draft/identity/persona-blocks/archive-draft/init-state/manifest/index），
 *    bump manifest/index revision，保留 workspaceId/primarySessionId/session-binding/snapshot/memory/turns/chat-log/
 *    状态情绪等运行数据；不建新 workspace/会话、不改绑定；失败回滚、幂等重试、陈旧草稿冲突拒绝；
 *    getEditable(id) 只读回填当前内容与草稿摘要；applyEdit(id, patch) 为一步式便捷入口（等价 begin+patch+commit）。
 *    支持/不支持字段见 lib/archive-edit.js（world/profile/初始记忆等明确拒绝）；
 *  - 安全删除 deleteArchive(id, options)：必须显式 { confirm: true }（可选 confirmName 校验）；
 *    先登记回收站台账 → 把档案目录移入 archivesRoot/.trash/<archiveId>（保留数据，不永久删）→
 *    经注入的宿主依赖归档绑定会话、注销 workspace → 从产品索引移除条目。宿主清理失败会回滚目录搬移，
 *    返回可重试错误；重试幂等，不会静默丢数据。
 *
 * 宿主删除依赖（默认按任务口径尝试 workspaceRegistry.archiveSession(sessionId) /
 * workspaceRegistry.delete(workspaceId)，但**尚未在真实 DSH 宿主验证**，可显式注入
 * archiveSession / deleteWorkspace 覆盖；单元测试使用 fake）。
 *
 * 不写全局设置、不写档案目录与 archivesRoot/.trash 之外的任何文件、不调用 process.chdir。
 */

import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { xinyunPaths, DEFAULT_PRESET_ID, hashCanonical, validateManifest } from './archive-store.js';
import { InitMachine, normalizeStepName, newInitState, ARCHIVE_DRAFT_SCHEMA } from './init-machine.js';
import { createOnboardingProvisioner } from './onboarding.js';
import { SessionTitleSync } from './session-title.js';
import { buildHumanArchiveInputs } from './human-init.js';
import { readBinding } from './session-binding.js';
import { recordWorldSleep, recordWorldWake } from './sleep-wake.js';
import { readService } from './host-service.js';
import { createWorkspaceSettingsManager } from './workspace-settings.js';
import {
  applyEditPatch,
  buildEditableSnapshot,
  editDraftSummary,
  errorMessage as editErrorText,
  makeEditDraft,
  makeEditReceipt,
  validateEditDraft,
  SUPPORTED_EDIT_FIELDS,
  UNSUPPORTED_EDIT_FIELDS,
} from './archive-edit.js';
import {
  buildArchiveView,
  deriveArchiveCognitions,
  legacyDerivedIdsOf,
  syncArchiveCognition,
} from './archive-view.js';
import { buildArchiveStateView } from './archive-state-view.js';
import { applyIdleConsentDecision, applyIdleOutboxAck, buildIdleAdminStatus, buildIdleGlobalView } from './idle-admin.js';
import { ensureCompiledDataPaths, DEFAULT_DATA_DIR } from './compiled-data-paths.js';
import { loadSync } from './lazy-load.js';
import {
  readMigrationProfile,
  writeMigrationProfile,
  mergeMigrationProfile,
  migrationStatusOf,
  humanInputOfProfile,
  migrationProfilePathOf,
} from './migration-profile.js';
import { writeMigrationExtras } from './migration-write.js';
import { buildMigrationGuide, MIGRATION_ACTION_TEXT } from './migration-guide.js';

export const ARCHIVE_TRASH_SCHEMA = 'xinyun-archive-trash/v1';
/** 旧产品回收站台账 schema（items=[{id,name,deletedAtEpochSeconds}]）；读取兼容，写回升级为新 schema。 */
export const ARCHIVE_TRASH_LEGACY_SCHEMA = 'archive-trash/v1';
export const ARCHIVE_TRASH_DIRNAME = '.trash';
export const ARCHIVE_TRASH_INDEX_FILE = 'index.json';
export const ARCHIVE_EDIT_UNSUPPORTED = 'ARCHIVE_EDIT_UNSUPPORTED';
export const ARCHIVE_EDIT_STALE_CONFLICT = 'EDIT_STALE_CONFLICT';
export const ARCHIVE_EDIT_FIELD_UNSUPPORTED = 'EDIT_FIELD_UNSUPPORTED';
export const ARCHIVE_EDIT_DRAFT_MISSING = 'EDIT_DRAFT_MISSING';
export const ARCHIVE_EDIT_WRITE_FAILED = 'EDIT_WRITE_FAILED';
const EDIT_HIDDEN_KEYS = new Set(['editId', 'draftRevision', 'expectedDraftRevision']);
export const ARCHIVE_DELETE_HOST_API_NOTE =
  'workspaceRegistry.archiveSession(sessionId) / workspaceRegistry.delete(workspaceId) 为待真实 DSH 宿主验证的调用形状；'
  + '如宿主签名不同，请通过 createArchiveAdmin({ archiveSession, deleteWorkspace }) 注入适配器。';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));

function toErrorJson(error, fallbackCode, extra = {}) {
  if (error instanceof XinyunError) return error.toJSON();
  if (isRecord(error) && typeof error.code === 'string' && typeof error.message === 'string') {
    return {
      code: error.code,
      stage: error.stage ?? 'archive-admin',
      archiveId: error.archiveId ?? extra.archiveId ?? null,
      sessionId: error.sessionId ?? null,
      message: error.message,
      retryable: error.retryable === true,
      ...(error.detail === undefined ? {} : { detail: error.detail }),
      ...(error.fix === undefined ? {} : { fix: error.fix }),
    };
  }
  return {
    code: fallbackCode,
    stage: extra.stage ?? 'archive-admin',
    archiveId: extra.archiveId ?? null,
    sessionId: null,
    message: errorMessage(error),
    retryable: error?.retryable === true,
    ...(extra.detail === undefined ? {} : { detail: extra.detail }),
  };
}

function normalizeErrorCursor(raw) {
  if (!isRecord(raw) || typeof raw.code !== 'string') return null;
  return {
    code: raw.code,
    message: typeof raw.message === 'string' ? raw.message : '',
    retryable: raw.retryable === true,
    ...(raw.detail === undefined ? {} : { detail: raw.detail }),
    ...(raw.fix === undefined ? {} : { fix: raw.fix }),
  };
}

function normalizePathKey(value) {
  const resolved = resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export class ArchiveAdmin {
  /**
   * @param {{
   *   store: import('./archive-store.js').ArchiveStore,
   *   machine?: import('./init-machine.js').InitMachine,
   *   onboarding?: import('./onboarding.js').OnboardingProvisioner,
   *   workspaceRegistry?: object,
   *   sessionController?: object,
   *   archiveSession?: (sessionId: string, context: object) => unknown | Promise<unknown>,
   *   deleteWorkspace?: (workspaceId: string, context: object) => unknown | Promise<unknown>,
   *   archiveSessionFn?: (sessionId: string, context: object) => unknown | Promise<unknown>,
   *   deleteWorkspaceFn?: (workspaceId: string, context: object) => unknown | Promise<unknown>,
   *   io?: typeof NODE_IO,
   *   clock?: () => number,
   *   nowIso?: () => string,
   *   preset?: string,
   *   ctx?: unknown,
   * }} options
   */
  constructor(options = {}) {
    if (!options.store || typeof options.store.get !== 'function' || typeof options.store.list !== 'function') {
      throw new XinyunError('INVALID_INPUT', 'ArchiveAdmin 需要注入 ArchiveStore', { stage: 'archive-admin', retryable: false });
    }
    this.store = options.store;
    this.ctx = options.ctx ?? null;
    this.io = options.io ?? options.store.io ?? NODE_IO;
    this._migrationFinalizing = new Set();
    this.clock = options.clock ?? (typeof options.store.clock === 'function' ? options.store.clock : () => Math.floor(Date.now() / 1000));
    this.nowIso = options.nowIso ?? (typeof options.store.nowIso === 'function' ? options.store.nowIso : () => new Date().toISOString());
    this.preset = isNonEmptyText(options.preset) ? options.preset.trim() : (options.store.presetId ?? DEFAULT_PRESET_ID);
    this.dataDir = isNonEmptyText(options.dataDir) ? options.dataDir.trim() : null;
    // 现实同步（IP 定位+天气）注入面：测试传 fake fetchText/timeoutMs/endpoints，生产留空走 compiled 默认。
    this.weatherSyncOptions = isRecord(options.weatherSync) ? { ...options.weatherSync } : null;
    // 所有者最终口径：生产档案封存后不可编辑；插件装配显式传 false。旧草稿事务只留作历史/测试。
    // 默认封存不可改。编辑事务只保留为显式 opt-in 的历史测试/维护能力，
    // 生产路径（index.js）始终传 false，HTTP 层也一律以 ARCHIVE_SEALED_IMMUTABLE 拒绝。
    this.sealedEditEnabled = options.sealedEditEnabled === true;
    // 宿主可选服务：显式注入优先；未显式注入时调用时经 ctx.get 实时读取（apply 期服务未就绪/晚到/热替换均可）。
    const explicitWorkspaceRegistry = options.workspaceRegistry ?? null;
    const explicitSessionController = options.sessionController ?? null;
    this._workspaceRegistryOverride = explicitWorkspaceRegistry;
    this._sessionControllerOverride = explicitSessionController;
    this.machine = options.machine ?? new InitMachine({ store: options.store, engineVersion: options.store.engineVersion });
    this.onboarding = options.onboarding ?? createOnboardingProvisioner({
      store: options.store,
      machine: this.machine,
      ctx: options.ctx ?? null,
      ...(explicitWorkspaceRegistry === null ? {} : { workspaceRegistry: explicitWorkspaceRegistry }),
      ...(explicitSessionController === null ? {} : { sessionController: explicitSessionController }),
      io: this.io,
      clock: this.clock,
      nowIso: this.nowIso,
      preset: this.preset,
    });
    this.archiveSessionFn = options.archiveSession ?? options.archiveSessionFn ?? null;
    this.deleteWorkspaceFn = options.deleteWorkspace ?? options.deleteWorkspaceFn ?? null;
    // M3-TITLE：用户显式编辑档案改初始名后同步绑定会话标题（可选宿主服务，缺席只记 gap）。
    this.titleSync = new SessionTitleSync({
      ctx: this.ctx,
      store: this.store,
      io: this.io,
      nowIso: this.nowIso,
      ...(Object.prototype.hasOwnProperty.call(options, 'sessionTitle') ? { sessionTitle: options.sessionTitle } : {}),
      ...(Object.prototype.hasOwnProperty.call(options, 'sessions') ? { sessions: options.sessions } : {}),
    });
    this.archivesRoot = resolve(options.store.archivesRoot);
    this.trashDir = join(this.archivesRoot, ARCHIVE_TRASH_DIRNAME);
    this.trashIndexPath = join(this.trashDir, ARCHIVE_TRASH_INDEX_FILE);
    // 共享工作区设置（插件自己的 ~/.dsh/xinyun-role/settings.json；homedir / 路径可注入便于测试）。
    this.workspaceManager = options.workspaceManager ?? createWorkspaceSettingsManager({
      store: this.store,
      onboarding: this.onboarding,
      io: this.io,
      nowIso: this.nowIso,
      getWorkspaceRegistry: () => this.workspaceRegistry,
      ...(isNonEmptyText(options.workspaceSettingsPath) ? { settingsFile: options.workspaceSettingsPath.trim() } : {}),
      ...(isNonEmptyText(options.homedir) ? { homedir: options.homedir.trim() } : {}),
      ...(typeof this.deleteWorkspaceFn === 'function' ? { deleteWorkspace: this.deleteWorkspaceFn } : {}),
    });
  }

  /** 读取共享工作区当前状态（GET /xinyun/admin/workspace）。 */
  async getWorkspaceSettings() {
    return this.workspaceManager.inspect();
  }

  /** 保存/切换共享工作区（POST /xinyun/admin/workspace）；迁移安全限制见 lib/workspace-settings.js。 */
  async updateWorkspaceSettings(body = {}) {
    return this.workspaceManager.update(body);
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

  _nowSeconds() {
    const value = this.clock();
    const seconds = typeof value === 'number' ? value : value?.epochSeconds;
    if (!Number.isFinite(seconds)) throw new XinyunError('INVALID_INPUT', 'clock 必须返回 epoch 秒', { stage: 'archive-admin' });
    return Math.floor(seconds);
  }

  _requireId(archiveId, label = 'archiveId') {
    if (!isNonEmptyText(archiveId)) {
      throw new XinyunError('INVALID_INPUT', `${label} 必须是非空字符串`, { stage: 'archive-admin', retryable: false });
    }
    return archiveId.trim();
  }

  _idsOf(archive) {
    const ws = isRecord(archive.manifest?.workspace) ? archive.manifest.workspace : {};
    const entry = isRecord(archive.entry) ? archive.entry : {};
    const pick = (key) => {
      if (ws[key] !== undefined && ws[key] !== null) return ws[key];
      if (entry[key] !== undefined && entry[key] !== null) return entry[key];
      return null;
    };
    return {
      workspaceId: pick('workspaceId'),
      primarySessionId: pick('primarySessionId'),
      pendingSessionId: pick('pendingSessionId'),
    };
  }

  _readBindingSafe(archiveId) {
    try {
      const binding = readBinding(this.store, archiveId, this.io);
      return { binding, error: null };
    } catch (error) {
      return { binding: null, error: toErrorJson(error, 'FILE_CORRUPT', { stage: 'archive-admin', archiveId }) };
    }
  }

  _bindingView(binding) {
    if (binding === null) {
      return { exists: false, bound: false, activeSessionId: null, boundSessionIds: [], boundAt: null, updatedAt: null };
    }
    return {
      exists: true,
      bound: Array.isArray(binding.boundSessionIds) && binding.boundSessionIds.length > 0,
      activeSessionId: binding.activeSessionId ?? null,
      boundSessionIds: Array.isArray(binding.boundSessionIds) ? [...binding.boundSessionIds] : [],
      boundAt: binding.boundAt ?? null,
      updatedAt: binding.updatedAt ?? null,
    };
  }

  // ── 只读视图 ───────────────────────────────────────────────────────────────

  async _viewArchive(archiveId, detail = false) {
    const archive = this.store.get(archiveId);
    const id = archive.archiveId;
    const sealed = archive.manifest.state.sealed === true;
    const ids = this._idsOf(archive);

    let initView = null;
    let initError = null;
    try {
      initView = await this.machine.inspect(id);
    } catch (error) {
      initError = toErrorJson(error, 'FILE_CORRUPT', { stage: 'archive-admin', archiveId: id });
    }

    let onb = null;
    let onbError = null;
    try {
      onb = await this.onboarding.inspect(id);
    } catch (error) {
      onbError = toErrorJson(error, 'ONBOARDING_INSPECT_FAILED', { stage: 'archive-admin', archiveId: id });
    }

    const bindingRead = this._readBindingSafe(id);
    const binding = bindingRead.binding;
    const bindingView = this._bindingView(binding);

    const workspaceId = onb?.workspaceId ?? ids.workspaceId ?? null;
    const primarySessionId = onb?.primarySessionId ?? ids.primarySessionId ?? null;
    const pendingSessionId = onb?.pendingSessionId ?? ids.pendingSessionId ?? null;

    let status = 'not_sealed';
    let frozen = false;
    let retryable = false;
    let navigation = null;
    let error = null;
    if (initError !== null) {
      status = 'error';
      error = initError;
    } else if (onb !== null) {
      status = onb.status;
      frozen = onb.frozen === true;
      retryable = onb.retryable === true;
      navigation = onb.navigation ?? null;
      error = normalizeErrorCursor(onb.lastError);
      if (status === 'frozen' && error === null) {
        error = {
          code: 'ARCHIVE_FROZEN',
          message: `绑定会话 ${primarySessionId ?? '(未知)'} 缺失，档案已冻结`,
          retryable: false,
        };
      }
    } else {
      status = sealed ? 'pending' : 'not_sealed';
      if (sealed && onbError !== null) {
        status = 'error';
        error = onbError;
      }
    }
    if (onbError !== null && error === null) error = onbError;
    if (bindingRead.error !== null && error === null) error = bindingRead.error;

    const summary = {
      id,
      archiveId: id,
      name: archive.name,
      path: archive.workspacePath,
      workspacePath: archive.workspacePath,
      createdAt: archive.entry?.createdAt ?? null,
      lastUsedAt: archive.entry?.lastUsedAt ?? null,
      status,
      frozen,
      ready: status === 'ready',
      sealed,
      migration: {
        active: archive.manifest.state.migration?.active === true,
        source: archive.manifest.state.migration?.source ?? null,
        startedAtEpochSeconds: archive.manifest.state.migration?.startedAtEpochSeconds ?? null,
      },
      initState: initView?.state ?? null,
      init: {
        state: initView?.state ?? null,
        sealed,
        ready: initView?.ready === true,
        nextStep: initView?.nextStep ?? null,
        revision: initView?.revision ?? null,
        lastError: normalizeErrorCursor(initView?.lastError),
      },
      workspaceId,
      primarySessionId,
      pendingSessionId,
      binding: bindingView,
      sessionExists: onb?.sessionExists ?? null,
      navigation,
      error,
      retryable,
      phase: onb?.phase ?? null,
      attempts: onb?.attempts ?? 0,
      editable: {
        // 所有者最终口径：建档封存后不可编辑。她的连续性来自那一刻起积累的状态/认知/关系，
        // 直接改档案等于把没经历过的东西灌进她脑子；角色要变只能在自己的权限内自改。
        supported: false,
        editSupported: false,
        supportedFields: [],
        blocked: {
          code: 'ARCHIVE_SEALED_IMMUTABLE',
          retryable: false,
          reason: '档案从建立那一刻起封存，不可再编辑。她依靠状态连续性活着；想改变，请让她在对话里自己接受和成长，或另建一个新档案。',
        },
      },
    };

    if (!detail) return summary;

    return {
      ...summary,
      steps: initView?.steps === null || initView?.steps === undefined ? null : structuredClone(initView.steps),
      diagnostics: Array.isArray(initView?.diagnostics) ? structuredClone(initView.diagnostics) : [],
      onboarding: onb === null
        ? { status: null, error: onbError }
        : {
            status: onb.status,
            ready: onb.ready === true,
            frozen: onb.frozen === true,
            phase: onb.phase ?? null,
            attempts: onb.attempts ?? 0,
            lastError: normalizeErrorCursor(onb.lastError),
            bindingSessionId: onb.bindingSessionId ?? null,
            bindingActiveSessionId: onb.bindingActiveSessionId ?? null,
            boundSessionIds: Array.isArray(onb.boundSessionIds) ? [...onb.boundSessionIds] : [],
            sessionExists: onb.sessionExists ?? null,
            updatedAt: onb.updatedAt ?? null,
            retryable: onb.retryable === true,
          },
      bindingError: bindingRead.error,
      manifest: {
        schema: archive.manifest.schema,
        archiveId: archive.manifest.archiveId,
        presetId: archive.manifest.presetId,
        workspace: structuredClone(archive.manifest.workspace),
        state: structuredClone(archive.manifest.state),
      },
      edit: this._editBlock(id, ids, bindingView, sealed === true),
    };
  }

  /** 列出现存档案摘要（id/name/path/初始化状态/workspaceId/primarySessionId/绑定/冻结/错误）。 */
  async listArchives() {
    const result = [];
    for (const item of this.store.list()) {
      try {
        result.push(await this._viewArchive(item.id, false));
      } catch (error) {
        const lastError = toErrorJson(error, 'ARCHIVE_READ_FAILED', { stage: 'archive-admin', archiveId: item.id });
        result.push({
          id: item.id,
          archiveId: item.id,
          name: item.name ?? '',
          path: item.path ?? this.store.workspacePathOf(item.id),
          workspacePath: item.path ?? this.store.workspacePathOf(item.id),
          createdAt: item.createdAt ?? null,
          lastUsedAt: item.lastUsedAt ?? null,
          status: 'error',
          frozen: false,
          ready: false,
          sealed: false,
          initState: null,
          init: { state: null, sealed: false, ready: false, nextStep: null, revision: null, lastError: null },
          workspaceId: item.workspaceId ?? null,
          primarySessionId: item.primarySessionId ?? null,
          pendingSessionId: item.pendingSessionId ?? null,
          binding: { exists: false, bound: false, activeSessionId: null, boundSessionIds: [], boundAt: null, updatedAt: null },
          sessionExists: null,
          navigation: null,
          error: lastError,
          retryable: lastError.retryable === true,
          phase: null,
          attempts: 0,
          editable: {
            supported: false,
            editSupported: false,
            supportedFields: [],
            blocked: {
              code: 'ARCHIVE_SEALED_IMMUTABLE',
              retryable: false,
              reason: '档案从建立那一刻起封存，不可再编辑。她依靠状态连续性活着；想改变，请让她在对话里自己接受和成长，或另建一个新档案。',
            },
          },
        });
      }
    }
    return result;
  }

  /** 读取单个档案详情（不含人设正文等敏感内容）。档案不存在抛 ARCHIVE_NOT_FOUND。 */
  async getArchive(archiveId) {
    const id = this._requireId(archiveId);
    return this._viewArchive(id, true);
  }

  /**
   * 封存档案只读查看（M3-SOT）：返回人话字段与当前认知/状态摘要，不含内部 JSON/ID，不写盘。
   * 空名字统一显示「未命名」；不提供写入口。
   */
  async getArchiveView(archiveId) {
    const id = this._requireId(archiveId);
    const archive = this.store.get(id);
    const paths = xinyunPaths(archive.runtimeDir);
    const safeRead = (file) => {
      try {
        return readJsonFile(file, this.io);
      } catch {
        return null;
      }
    };
    const archiveDraft = safeRead(paths.archiveDraftPath);
    const identityFile = safeRead(paths.identityPath);
    const personaFile = safeRead(paths.personaBlocksPath);
    const view = buildArchiveView({
      archive,
      deadArchive: safeRead(paths.deadArchivePath),
      draft: safeRead(paths.draftPath),
      archiveDraft,
      identity: isRecord(archiveDraft) && archiveDraft.identity !== undefined ? archiveDraft.identity : identityFile,
      personaBlocks: isRecord(archiveDraft) && archiveDraft.personaBlocks !== undefined ? archiveDraft.personaBlocks : personaFile,
      renderDraft: safeRead(paths.renderDraftPath),
      initState: safeRead(paths.initStatePath),
      memory: safeRead(paths.memoryPath),
      cognition: safeRead(paths.cognitionPath),
      snapshot: safeRead(paths.snapshotPath),
    });
    // 只读心云状态投影（旧状态面板人话版）：不写盘；单块缺失/损坏不阻断查看。
    let stateView = null;
    try {
      stateView = this._buildStateViewOf(archive);
    } catch {
      stateView = null;
    }
    return { ...view, stateView };
  }

  _buildStateViewOf(archive) {
    const dataDir = this.dataDir ?? DEFAULT_DATA_DIR;
    ensureCompiledDataPaths(dataDir);
    return buildArchiveStateView({
      runtimeDir: archive.runtimeDir,
      dataDir,
      nowSeconds: this._nowSeconds(),
      io: this.io,
    });
  }

  /** 只读心云状态投影（身份称呼/情绪/静息/感情/派生/表达/评价/期待/缺席/期待台账/记忆-v2/日记/保险库/后台/记忆/轮档）。 */
  async getArchiveState(archiveId) {
    const id = this._requireId(archiveId);
    const archive = this.store.get(id);
    return this._buildStateViewOf(archive);
  }

  // ── 空闲唤醒消费端（只读状态 + 用户显式同意/拒绝 + outbox 已读确认） ─────────

  /** 只解决 runtimeDir；错误消息不含绝对路径/内部 id。 */
  /** 世界侧事件入口：world.sleep（只记账；重复幂等）。 */
  async recordWorldSleepEvent(archiveId, body = {}) {
    const runtimeDir = this._resolveIdleRuntimeDir(archiveId);
    const now = this._nowSeconds();
    const at = Number.isFinite(body?.at) ? Math.floor(body.at) : now;
    // 世界侧事件默认按自然入睡；显式 forced 仍可传入。这样 admin world-sleep 才与
    // P2k 的自然样本统计一致（默认缺来源会让真实事件永远进不了 C 学习）。
    const sleepOnset = body?.sleepOnset === undefined || body?.sleepOnset === null
      ? 'natural'
      : body.sleepOnset;
    return recordWorldSleep({ runtimeDir, at, now, sleepOnset });
  }

  /** 世界侧事件入口：world.wake（只记账；仅 sleeping 时 woke=true）。默认自然醒；显式 woken 可传入。 */
  async recordWorldWakeEvent(archiveId, body = {}) {
    const runtimeDir = this._resolveIdleRuntimeDir(archiveId);
    const now = this._nowSeconds();
    const at = Number.isFinite(body?.at) ? Math.floor(body.at) : now;
    const wakeKind = body?.wakeKind === undefined || body?.wakeKind === null
      ? 'natural'
      : body.wakeKind;
    return recordWorldWake({ runtimeDir, at, now, wakeKind });
  }

  _resolveIdleRuntimeDir(archiveId) {
    const id = this._requireId(archiveId);
    let archive;
    try {
      archive = this.store.get(id);
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : 'ARCHIVE_READ_FAILED';
      throw new XinyunError(code, `读取档案失败（${code}）`, {
        stage: 'archive-admin', retryable: error?.retryable === true,
      });
    }
    if (!isRecord(archive) || !isNonEmptyText(archive.runtimeDir)) {
      throw new XinyunError('ARCHIVE_PATH_INVALID', '档案缺少 runtimeDir', { stage: 'archive-admin' });
    }
    return archive.runtimeDir;
  }

  /** 只读：outbox + consent + idle 状态摘要（各块独立 missing/corrupt，脱敏、无内部 id/路径；不写盘）。 */
  async getIdleStatus(archiveId) {
    const runtimeDir = this._resolveIdleRuntimeDir(archiveId);
    return buildIdleAdminStatus({ runtimeDir, io: this.io, nowSeconds: this._nowSeconds() });
  }

  /** 用户显式同意/拒绝（route 只由用户按钮触发；固定 grantedBy:'user'；模型自授拒 CONSENT_DENIED）。 */
  async decideIdleConsent(archiveId, body = {}) {
    const runtimeDir = this._resolveIdleRuntimeDir(archiveId);
    const now = this._nowSeconds();
    const outcome = applyIdleConsentDecision({ runtimeDir, io: this.io, now, body });
    return {
      ...outcome,
      idle: buildIdleAdminStatus({ runtimeDir, io: this.io, nowSeconds: now }),
    };
  }

  /** 全局只读：跨所有档案聚合 idle outbox pending 与 consent pending（最多 20 条/类；坏块独立 corrupt）。 */
  async getIdleGlobalStatus() {
    const archives = [];
    const failures = [];
    let items = [];
    try {
      items = this.store.list();
    } catch (error) {
      throw new XinyunError(
        typeof error?.code === 'string' ? error.code : 'ARCHIVE_READ_FAILED',
        '读取档案列表失败（ARCHIVE_READ_FAILED）',
        { stage: 'archive-admin', retryable: error?.retryable === true },
      );
    }
    for (const item of items) {
      const id = isRecord(item) && typeof item.id === 'string' ? item.id : '';
      if (id === '') continue;
      const listName = isRecord(item) && typeof item.name === 'string' ? item.name : '';
      try {
        const archive = this.store.get(id);
        if (!isRecord(archive) || !isNonEmptyText(archive.runtimeDir)) {
          failures.push({ archiveId: id, archiveName: listName, error: { code: 'ARCHIVE_PATH_INVALID', message: '档案缺少 runtimeDir' } });
          continue;
        }
        archives.push({
          archiveId: id,
          archiveName: typeof archive.name === 'string' ? archive.name : listName,
          runtimeDir: archive.runtimeDir,
        });
      } catch (error) {
        failures.push({
          archiveId: id,
          archiveName: listName,
          error: { code: typeof error?.code === 'string' ? error.code : 'ARCHIVE_READ_FAILED', message: '读取档案失败' },
        });
      }
    }
    return buildIdleGlobalView({ archives, failures, io: this.io, nowSeconds: this._nowSeconds() });
  }

  /** 用户显式把 outbox pending 条目标 read（只改 status；不改消息内容/不写第二存储/坏文件不覆盖）。 */
  async ackIdleOutbox(archiveId, body = {}) {
    const runtimeDir = this._resolveIdleRuntimeDir(archiveId);
    const now = this._nowSeconds();
    const outcome = applyIdleOutboxAck({ runtimeDir, io: this.io, body });
    return {
      ...outcome,
      idle: buildIdleAdminStatus({ runtimeDir, io: this.io, nowSeconds: now }),
    };
  }

  /** 创建空档案记录（六步建档的起点）。 */
  async createArchive(input = {}) {
    const created = this.store.create(input);
    return {
      ok: true,
      step: 'create',
      archiveId: created.archiveId,
      id: created.archiveId,
      name: created.name,
      path: created.workspacePath,
      workspacePath: created.workspacePath,
      entry: structuredClone(created.entry),
    };
  }

  /** 白板迁移：跳过六步建档，先建未封存档案 + 绑定会话；角色写完后由 migrationFinalize 原地封存。 */
  async createMigrationArchive() {
    let created;
    try {
      created = await this.createArchive({ name: '未命名' });
      const now = this._nowSeconds();
      this.store.updateManifest(created.archiveId, (draft) => {
        draft.state.migration = {
          active: true,
          source: 'self-authored',
          startedAtEpochSeconds: now,
        };
        return draft;
      });
      if (this.onboarding === null || typeof this.onboarding.provision !== 'function') {
        throw new XinyunError('ONBOARDING_UNAVAILABLE', '迁移需要 OnboardingProvisioner 才能创建会话', { stage: 'archive-admin', retryable: false });
      }
      const provisioned = await this.onboarding.provision(created.archiveId, {});
      if (provisioned?.ok !== true) {
        return {
          ...provisioned,
          ok: false,
          step: 'migration',
          archiveId: created.archiveId,
          id: created.archiveId,
          name: created.name,
        };
      }
      return {
        ...provisioned,
        ok: true,
        step: 'migration',
        archiveId: created.archiveId,
        id: created.archiveId,
        name: created.name,
        path: created.workspacePath,
        workspacePath: created.workspacePath,
        migration: { active: true, startedAtEpochSeconds: now },
        guide: this.migrationGuide(),
      };
    } catch (error) {
      return this._failure('migration', error, { archiveId: created?.archiveId ?? null, code: 'MIGRATION_CREATE_FAILED' });
    }
  }

  migrationGuide() {
    return buildMigrationGuide(this.dataDir ?? DEFAULT_DATA_DIR);
  }

  /** 迁移期读取/写入草稿；封存后拒绝再写。 */
  migrationStatus(archiveId) {
    const id = isNonEmptyText(archiveId) ? archiveId.trim() : '';
    if (id === '') return { ok: false, reason: '缺少 archiveId' };
    try {
      const archive = this.store.get(id);
      if (archive.manifest.state.migration?.active !== true) {
        return { ok: false, reason: '迁移已经完成，白板不再可写', archiveId: id };
      }
      const runtimeDir = this.store.runtimeDirOf(id);
      const profile = readMigrationProfile(runtimeDir, this.io);
      const status = migrationStatusOf(profile, { nowSeconds: this._nowSeconds() });
      return {
        ok: true,
        archiveId: id,
        status,
        missing: status.missing,
        errors: status.errors,
        filled: {
          identity: isNonEmptyText(profile.name),
          user: isRecord(profile.user) && isNonEmptyText(profile.user.name),
          axes: Object.keys(isRecord(profile.axes) ? profile.axes : {}).length > 0,
          currentAxes: Object.keys(isRecord(profile.currentAxes) ? profile.currentAxes : {}).length > 0,
          beliefs: Array.isArray(profile.beliefs) ? profile.beliefs.length : 0,
          memoryChain: Array.isArray(profile.memoryChain) ? profile.memoryChain.length : 0,
          cognition: isRecord(profile.cognition) ? Object.keys(profile.cognition).length : 0,
          notes: Array.isArray(profile.notes) ? profile.notes.length : 0,
          lexicon: Array.isArray(profile.lexicon) ? profile.lexicon.length : 0,
          diary: Array.isArray(profile.diary) ? profile.diary.length : 0,
        },
        updatedAt: profile.updatedAt,
      };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error), archiveId: id };
    }
  }

  async migrationWrite(archiveId, patch) {
    const id = isNonEmptyText(archiveId) ? archiveId.trim() : '';
    if (id === '') return { ok: false, reason: '缺少 archiveId' };
    try {
      const archive = this.store.get(id);
      if (archive.manifest.state.migration?.active !== true) {
        return { ok: false, reason: '迁移已经完成，白板不再可写', archiveId: id };
      }
      if (this._migrationFinalizing.has(id)) {
        return { ok: false, reason: '迁移正在封存，先不要再写；等封存结果。', archiveId: id };
      }
      const runtimeDir = this.store.runtimeDirOf(id);
      const current = readMigrationProfile(runtimeDir, this.io);
      const next = mergeMigrationProfile(current, patch, () => this.nowIso());
      writeMigrationProfile(runtimeDir, next, this.io);
      const status = migrationStatusOf(next, { nowSeconds: this._nowSeconds() });
      return {
        ok: true,
        archiveId: id,
        status,
        missing: status.missing,
        errors: status.errors,
        updatedAt: next.updatedAt,
      };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error), archiveId: id };
    }
  }

  /**
   * 原地封存白板：用同一份自述跑现有六步（profile→compile→confirm），
   * 再写时间链/信念/认知/便签/说法/当前轴和唯一动作；失败回滚到备份。
   */
  async migrationFinalize(archiveId, options = {}) {
    const id = isNonEmptyText(archiveId) ? archiveId.trim() : '';
    if (id === '') return { ok: false, reason: '缺少 archiveId' };
    const throughTurn = isRecord(options) && Number.isInteger(options.throughTurn) ? options.throughTurn : null;
    if (this.dataDir === null) {
      return { ok: false, reason: '迁移需要 dataDir' };
    }
    if (this._migrationFinalizing.has(id)) {
      return { ok: false, reason: '迁移正在封存，先不要再写；等封存结果。', archiveId: id };
    }
    this._migrationFinalizing.add(id);
    try {
      const archive = this.store.get(id);
      if (archive.manifest.state.migration?.active !== true) {
        return { ok: false, reason: '迁移已经完成，白板不再可写', archiveId: id };
      }
      const runtimeDir = this.store.runtimeDirOf(id);
      const dataDir = this.dataDir ?? DEFAULT_DATA_DIR;
      const nowSeconds = this._nowSeconds();
      const profile = readMigrationProfile(runtimeDir, this.io);
      const status = migrationStatusOf(profile, { nowSeconds });
      if (status.ok !== true) {
        return {
          ok: false,
          reason: `还没有写完：${status.missing.length > 0 ? `缺 ${status.missing.join('、')}` : ''}${status.errors.length > 0 ? `${status.missing.length > 0 ? '；' : ''}${status.errors.join('；')}` : ''}`,
          missing: status.missing,
          errors: status.errors,
          archiveId: id,
        };
      }
      const backupRoot = mkdtempSync(join(tmpdir(), 'xinyun-migration-backup-'));
      const runtimeBackup = join(backupRoot, 'runtime');
      const indexPath = this.store.indexPath;
      const indexBackup = join(backupRoot, 'archive-index.json');
      let indexExisted = false;
      try {
        cpSync(runtimeDir, runtimeBackup, { recursive: true });
        if (isNonEmptyText(indexPath) && existsSync(indexPath)) {
          cpSync(indexPath, indexBackup);
          indexExisted = true;
        }
        let inputs;
        try {
          inputs = await buildHumanArchiveInputs(humanInputOfProfile(profile), {
            allowAnyName: true,
            nowIso: () => this.nowIso(),
            ...(this.dataDir === null ? {} : { dataDir: this.dataDir }),
          });
        } catch (error) {
          throw new XinyunError('MIGRATION_INPUT_INVALID', `迁移自述校验失败：${error instanceof Error ? error.message : String(error)}`, {
            stage: 'migration', retryable: false, cause: error,
          });
        }
        const steps = [
          ['profile', () => this.profile(id, inputs.profile)],
          ['render', () => this.render(id, inputs.render)],
          ['renderConfirm', () => this.renderConfirm(id, {})],
          ['archive', () => this.archive(id, inputs.archive)],
          ['compile', () => this.compile(id, {})],
        ];
        for (const [stepName, run] of steps) {
          const result = await run();
          if (result?.ok !== true) {
            throw new XinyunError('MIGRATION_STEP_FAILED', `迁移建档步骤 ${stepName} 失败：${result?.error?.message ?? result?.lastError?.message ?? '未知原因'}`, {
              stage: 'migration', retryable: false,
            });
          }
        }
        const confirmed = await this.confirm(id, {});
        if (confirmed?.ok !== true) {
          throw new XinyunError('MIGRATION_SEAL_FAILED', `迁移封存失败：${confirmed?.error?.message ?? '未知原因'}`, { stage: 'migration', retryable: false });
        }
        const extras = writeMigrationExtras({
          store: this.store,
          archiveId: id,
          profile,
          nowSeconds,
          dataDir,
          io: this.io,
        });
        const finalName = isNonEmptyText(profile.name) ? profile.name.trim() : '未命名';
        this.store.rename(id, finalName);
        this.store.updateManifest(id, (draft) => {
          delete draft.state.migration;
          if (throughTurn !== null) draft.state.migrationLogStartTurn = throughTurn + 1;
          return draft;
        });
        const sessionId = confirmed.sessionId ?? confirmed.navigation?.sessionId ?? null;
        let titleSync = null;
        if (sessionId !== null && this.onboarding && typeof this.onboarding.syncSessionTitle === 'function') {
          try {
            titleSync = await this.onboarding.syncSessionTitle(id, sessionId, 'migration:finalize');
          } catch (error) {
            titleSync = { ok: false, error: error instanceof Error ? error.message : String(error) };
          }
        }
        try { rmSync(dirname(migrationProfilePathOf(runtimeDir)), { recursive: true, force: true }); } catch { /* 清理草稿失败不影响档案 */ }
        return {
          ...confirmed,
          ok: true,
          step: 'migration',
          archiveId: id,
          name: finalName,
          actionText: MIGRATION_ACTION_TEXT,
          extras,
          titleSync,
          migration: { active: false, completedAtEpochSeconds: nowSeconds },
        };
      } catch (error) {
        try {
          rmSync(runtimeDir, { recursive: true, force: true });
          cpSync(runtimeBackup, runtimeDir, { recursive: true });
          if (indexExisted && existsSync(indexBackup)) cpSync(indexBackup, indexPath);
        } catch { /* 回滚失败不掩盖原始错误 */ }
        throw error;
      } finally {
        try { rmSync(backupRoot, { recursive: true, force: true }); } catch { /* 临时目录清理失败不影响结果 */ }
      }
    } finally {
      this._migrationFinalizing.delete(id);
    }
  }

  /**
   * 人类建档一站式入口：接收设置页人话字段，先全量校验并生成内部六步输入，再顺序执行
   * profile → render → renderConfirm → archive → compile → confirm（confirm 自动 provisioning）。
   * 校验失败不创建空档案；中途步骤失败返回可诊断失败（含 archiveId/failedStep），已写部分保留同原六步。
   */
  async createHumanArchive(input = {}) {
    let inputs;
    try {
      inputs = await buildHumanArchiveInputs(input, {
        ...(typeof this.nowIso === 'function' ? { nowIso: this.nowIso } : {}),
        ...(this.dataDir === null ? {} : { dataDir: this.dataDir }),
      });
    } catch (error) {
      return this._failure('human', error, { archiveId: null });
    }

    let created;
    try {
      created = await this.createArchive({
        name: inputs.name,
        ...(typeof inputs.workspacePath === 'string' && inputs.workspacePath !== '' ? { workspacePath: inputs.workspacePath } : {}),
      });
    } catch (error) {
      return this._failure('create', error, { archiveId: null });
    }
    const id = created.archiveId;
    const failStep = (stepName, result) => ({
      ...result,
      ok: false,
      step: stepName,
      failedStep: stepName,
      archiveId: id,
      createdArchiveId: id,
    });

    const profile = await this.profile(id, inputs.profile);
    if (profile.ok !== true) return failStep('profile', profile);
    const render = await this.render(id, inputs.render);
    if (render.ok !== true) return failStep('render', render);
    const renderConfirm = await this.renderConfirm(id, {});
    if (renderConfirm.ok !== true) return failStep('renderConfirm', renderConfirm);
    const archive = await this.archive(id, inputs.archive);
    if (archive.ok !== true) return failStep('archive', archive);
    const compile = await this.compile(id, {});
    if (compile.ok !== true) return failStep('compile', compile);
    const confirmed = await this.confirm(id, {});
    if (confirmed.ok !== true) return failStep('confirm', confirmed);

    return {
      ok: true,
      step: 'human',
      archiveId: id,
      id,
      name: inputs.name,
      path: created.workspacePath,
      workspacePath: created.workspacePath,
      workspacePathSource: inputs.workspacePath ? 'user' : 'default',
      profile,
      render,
      renderConfirm,
      archive,
      compile,
      confirm: confirmed,
      steps: { profile, render, renderConfirm, archive, compile, confirm: confirmed },
      ...(confirmed.weatherSync === undefined ? {} : { weatherSync: confirmed.weatherSync }),
      ...(confirmed.worldLine === undefined ? {} : { worldLine: confirmed.worldLine }),
      navigation: confirmed.navigation ?? null,
      status: confirmed.status ?? null,
      ready: confirmed.ready === true,
      frozen: confirmed.frozen === true,
      workspaceId: confirmed.workspaceId ?? null,
      sessionId: confirmed.sessionId ?? null,
      plan: inputs.plan,
    };
  }

  /**
   * 建档 confirm 成功且新档案 `world.sync===true` 后尝试一次现实同步（不阻断建档）：
   * 成功由 compiled store 写 `<runtimeDir>/cache/wx-reality.json`，随后刷新世界行使城市/天气可见；
   * 无论成败都返回结构化读数（失败 gap 可见），不抛。
   */
  async _tryWeatherSyncAfterConfirm(archiveId, nowSeconds, options = {}) {
    let runtimeDir;
    try {
      runtimeDir = this.store.runtimeDirOf(archiveId);
    } catch (error) {
      const gap = `现实同步跳过：取不到 runtimeDir（${errorMessage(error)}）`;
      return {
        weatherSync: {
          ok: false, attempted: false, refreshed: false, skipped: null, source: null,
          weather: null, temperatureC: null, city: null, regionName: null, timezone: null,
          observedAt: null, stale: false, reason: null, writeError: null,
          recordFile: 'cache/wx-reality.json', path: null, gap,
        },
        worldLine: null,
      };
    }
    const dataDir = this.dataDir ?? DEFAULT_DATA_DIR;
    const override = isRecord(options.weatherSync) ? options.weatherSync : null;
    let weatherSync;
    try {
      const { syncWeatherReality } = loadSync('./weather-sync.js');
      weatherSync = await syncWeatherReality({
        runtimeDir,
        dataDir,
        nowSeconds,
        ...(this.weatherSyncOptions ?? {}),
        ...(override ?? {}),
      });
    } catch (error) {
      weatherSync = {
        ok: false, attempted: false, refreshed: false, skipped: null, source: null,
        weather: null, temperatureC: null, city: null, regionName: null, timezone: null,
        observedAt: null, stale: false, reason: null, writeError: null,
        recordFile: 'cache/wx-reality.json', path: null,
        gap: `现实同步失败：${errorMessage(error)}`,
      };
    }
    let worldLine = null;
    try {
      worldLine = loadSync('./world-line.js').refreshWorldLine({
        runtimeDir,
        dataDir,
        nowSeconds,
        io: this.io,
      });
    } catch (error) {
      worldLine = {
        ok: false,
        line: null,
        section: null,
        reason: `世界行刷新失败：${errorMessage(error)}`,
        changed: false,
        written: false,
      };
    }
    return { weatherSync, worldLine };
  }

  // ── 六步建档封装 ───────────────────────────────────────────────────────────

  _failure(step, error, extra = {}) {
    const lastError = toErrorJson(error, extra.code ?? 'ARCHIVE_ADMIN_FAILED', {
      stage: 'archive-admin',
      archiveId: extra.archiveId ?? null,
      detail: extra.detail,
    });
    const editId = isNonEmptyText(extra.archiveId) ? extra.archiveId.trim() : (isNonEmptyText(lastError.archiveId) ? lastError.archiveId : null);
    let preserved = extra.preserved;
    if (preserved === undefined && ['beginEdit', 'stepEdit', 'commitEdit', 'cancelEdit', 'edit'].includes(step) && editId !== null) {
      try {
        const archive = this.store.get(editId);
        const ids = this._idsOf(archive);
        const bindingRead = this._readBindingSafe(editId);
        preserved = {
          workspaceId: ids.workspaceId,
          primarySessionId: ids.primarySessionId,
          pendingSessionId: ids.pendingSessionId,
          binding: bindingRead.error === null ? this._bindingView(bindingRead.binding) : null,
          snapshot: true,
          memory: true,
          turns: true,
          chatLog: true,
        };
      } catch { /* 档案不存在等场景不附加 preserved */ }
    }
    return {
      ok: false,
      step,
      archiveId: extra.archiveId ?? lastError.archiveId ?? null,
      code: lastError.code,
      message: lastError.message,
      retryable: lastError.retryable === true,
      lastError,
      ...(preserved === undefined ? {} : { preserved }),
      ...(lastError.detail === undefined ? {} : { detail: lastError.detail }),
      ...(lastError.fix === undefined ? {} : { fix: lastError.fix }),
      ...extra.fields,
    };
  }

  async _safeInitView(archiveId) {
    if (!isNonEmptyText(archiveId)) return null;
    try {
      const view = await this.machine.inspect(archiveId.trim());
      return {
        state: view.state,
        nextStep: view.nextStep ?? null,
        sealed: view.manifestSealed === true,
        ready: view.ready === true,
        lastError: normalizeErrorCursor(view.lastError),
      };
    } catch {
      return null;
    }
  }

  async _runStep(archiveId, stepName, input = {}) {
    const id = isNonEmptyText(archiveId) ? archiveId.trim() : null;
    try {
      if (id === null) {
        throw new XinyunError('INVALID_INPUT', `${stepName} 需要 archiveId`, { stage: 'archive-admin', retryable: false });
      }
      this.store.get(id);
      const result = await this.machine.step(id, stepName, isRecord(input) ? input : {});
      const init = await this._safeInitView(id);
      return {
        ...result,
        ok: true,
        step: stepName,
        archiveId: id,
        nextStep: init?.nextStep ?? null,
        initState: init?.state ?? result.state ?? null,
        sealed: init?.sealed === true,
        lastError: null,
      };
    } catch (error) {
      const failure = this._failure(stepName, error, { archiveId: id, code: 'INIT_FAILED' });
      const init = await this._safeInitView(failure.archiveId);
      return {
        ...failure,
        state: init?.state ?? null,
        init: init ?? null,
        lastError: init?.lastError ?? failure.lastError,
      };
    }
  }

  profile(archiveId, input = {}) {
    return this._runStep(archiveId, 'profile', input);
  }

  render(archiveId, input = {}) {
    return this._runStep(archiveId, 'render', input);
  }

  renderConfirm(archiveId, input = {}) {
    return this._runStep(archiveId, 'renderConfirm', input);
  }

  archive(archiveId, input = {}) {
    return this._runStep(archiveId, 'archive', input);
  }

  compile(archiveId, input = {}) {
    return this._runStep(archiveId, 'compile', input);
  }

  /**
   * 确认封存并自动 provisioning（workspace → 首个会话 → 唯一绑定 → 导航）。
   * 封装 OnboardingProvisioner.confirmAndProvision；返回 { ok, navigation{sessionId,workspaceId,...}, retryable, ... }。
   */
  async confirm(archiveId, options = {}) {
    const id = isNonEmptyText(archiveId) ? archiveId.trim() : null;
    if (id === null) {
      return this._failure('confirm', new XinyunError('INVALID_INPUT', 'confirm 需要 archiveId', { stage: 'archive-admin', retryable: false }), { archiveId: null });
    }
    try {
      const result = await this.onboarding.confirmAndProvision(id, isRecord(options) ? options : {});
      let confirmed = { ...result, step: 'confirm' };
      if (confirmed.ok === true) {
        let worldSync = null;
        try {
          worldSync = loadSync('./weather-sync.js').readSnapshotWorldSync(this.store.runtimeDirOf(id));
        } catch { worldSync = null; }
        if (worldSync === true) {
          const nowSeconds = this._nowSeconds();
          const outcome = await this._tryWeatherSyncAfterConfirm(id, nowSeconds, isRecord(options) ? options : {});
          confirmed = {
            ...confirmed,
            weatherSync: outcome.weatherSync,
            ...(outcome.worldLine === null ? {} : { worldLine: outcome.worldLine }),
          };
        }
      }
      return confirmed;
    } catch (error) {
      return this._failure('confirm', error, { archiveId: id, code: 'ONBOARDING_FAILED' });
    }
  }

  async step(archiveId, stepName, input = {}, options = {}) {
    const canonical = normalizeStepName(stepName);
    if (canonical === null) {
      return this._failure(String(stepName), new XinyunError('INVALID_INPUT', `未知步骤：${String(stepName)}`, {
        stage: 'archive-admin', archiveId: isNonEmptyText(archiveId) ? archiveId.trim() : null, retryable: false,
      }), { archiveId: isNonEmptyText(archiveId) ? archiveId.trim() : null });
    }
    if (canonical === 'confirm') {
      return this.confirm(archiveId, {
        ...(isRecord(input) ? input : {}),
        ...(isRecord(options) ? options : {}),
      });
    }
    return this._runStep(archiveId, canonical, input);
  }

  // ── 编辑档案（M3-UI1b：封存后草稿 → 重编译 → 原子提交；所有者最终口径：生产禁用） ──

  _sealedEditRefusal(step, id) {
    return this._failure(step, new XinyunError(
      'ARCHIVE_SEALED_IMMUTABLE',
      '档案从建立那一刻起封存，不可再编辑。她依靠状态连续性活着；想改变，请让她在对话里自己接受和成长，或另建一个新档案。',
      { stage: 'archive-admin', archiveId: id, retryable: false },
    ), { archiveId: id });
  }

  _editBlock(archiveId, ids, bindingView, sealed = true) {
    const preserved = {
      workspaceId: ids.workspaceId,
      primarySessionId: ids.primarySessionId,
      binding: bindingView,
    };
    return {
      archiveId,
      supported: false,
      editSupported: false,
      supportedFields: [],
      unsupportedFields: UNSUPPORTED_EDIT_FIELDS.map((item) => item.field),
      unsupported: structuredClone(UNSUPPORTED_EDIT_FIELDS),
      preserved,
      retryable: false,
      code: 'ARCHIVE_SEALED_IMMUTABLE',
      reason: '档案从建立那一刻起封存，不可再编辑。她依靠状态连续性活着；想改变，请让她在对话里自己接受和成长，或另建一个新档案。',
    };
  }

  _readEditDraft(id, paths) {
    let raw;
    try {
      raw = readJsonFile(paths.editDraftPath, this.io);
    } catch (error) {
      throw new XinyunError('FILE_CORRUPT', `edit-draft 损坏（${paths.editDraftPath}）：${errorMessage(error)}`, {
        stage: 'archive-admin', archiveId: id, retryable: false, detail: { path: paths.editDraftPath }, cause: error,
      });
    }
    if (raw === null) return null;
    return validateEditDraft(raw, id);
  }

  _readEditableFromDisk(archive, paths) {
    const read = (name, file) => {
      try {
        return readJsonFile(file, this.io);
      } catch (error) {
        throw new XinyunError('FILE_CORRUPT', `${name} 损坏（${file}）：${errorMessage(error)}`, {
          stage: 'archive-admin', archiveId: archive.archiveId, retryable: false, detail: { path: file }, cause: error,
        });
      }
    };
    const deadArchive = read('dead-archive.json', paths.deadArchivePath);
    const draft = read('draft.json', paths.draftPath);
    const archiveDraft = read('archive-draft.json', paths.archiveDraftPath);
    if (!isRecord(deadArchive) || !isRecord(draft) || !isRecord(archiveDraft)) {
      throw new XinyunError('EDIT_ARCHIVE_INCOMPLETE', '封存产物不完整（缺 dead-archive/draft/archive-draft），无法进入编辑', {
        stage: 'archive-admin', archiveId: archive.archiveId, retryable: false,
        detail: { hasDeadArchive: isRecord(deadArchive), hasDraft: isRecord(draft), hasArchiveDraft: isRecord(archiveDraft) },
      });
    }
    const identityFile = read('identity.json', paths.identityPath);
    const personaFile = read('persona-blocks.json', paths.personaBlocksPath);
    return buildEditableSnapshot({
      deadArchive,
      draft,
      archiveDraft,
      identity: archiveDraft.identity ?? identityFile,
      personaBlocks: archiveDraft.personaBlocks ?? personaFile,
    });
  }

  _editMetaFrom(input, options) {
    const entry = (obj, key) => (isRecord(obj) && obj[key] !== undefined ? obj[key] : undefined);
    return {
      editId: entry(input, 'editId') ?? entry(options, 'editId') ?? null,
      draftRevision: entry(input, 'draftRevision') ?? entry(input, 'expectedDraftRevision')
        ?? entry(options, 'draftRevision') ?? entry(options, 'expectedDraftRevision') ?? null,
    };
  }

  _editPatchFrom(input, options) {
    const take = (obj) => {
      if (!isRecord(obj)) return {};
      const out = {};
      for (const [key, value] of Object.entries(obj)) {
        if (EDIT_HIDDEN_KEYS.has(key)) continue;
        out[key] = value;
      }
      return out;
    };
    return { ...take(options), ...take(input) };
  }

  _editStaleFailure(step, id, draft, manifest, extra = {}) {
    const currentRevision = manifest.state.revision;
    return this._failure(step, new XinyunError(ARCHIVE_EDIT_STALE_CONFLICT,
      `编辑草稿基于旧 revision（草稿 base=${draft.baseRevision}，当前 archive revision=${currentRevision}），拒绝覆盖；请 cancelEdit 后重新 beginEdit`, {
        stage: 'archive-admin', archiveId: id, retryable: false,
        detail: {
          draftBaseRevision: draft.baseRevision,
          currentRevision,
          draftBaseSealHash: draft.baseSealHash ?? null,
          currentSealHash: manifest.state.sealHash ?? null,
          editId: draft.editId,
        },
        fix: 'cancelEdit(archiveId) 后重新 beginEdit 获取最新档案草稿',
      }), {
        archiveId: id,
        fields: {
          stale: true,
          draftBaseRevision: draft.baseRevision,
          currentRevision,
          revision: currentRevision,
          editId: draft.editId,
          ...extra,
        },
      });
  }

  _editIdempotentResult(id, draft) {
    const receipt = draft.receipt ?? {};
    const archive = this.store.get(id);
    const ids = this._idsOf(archive);
    const bindingRead = this._readBindingSafe(id);
    return {
      ok: true,
      step: 'commitEdit',
      archiveId: id,
      editId: draft.editId,
      idempotent: true,
      alreadyCommitted: true,
      committed: false,
      reusedReceipt: true,
      baseRevision: draft.baseRevision,
      revision: receipt.revision ?? archive.manifest.state.revision,
      manifestRevision: archive.manifest.state.revision,
      indexRevision: archive.manifest.state.revision,
      archiveHash: receipt.archiveHash ?? null,
      draftHash: receipt.draftHash ?? null,
      inputHash: receipt.inputHash ?? null,
      sealHash: receipt.sealHash ?? null,
      fingerprint: receipt.fingerprint ?? null,
      changedFiles: Array.isArray(receipt.changedFiles) ? [...receipt.changedFiles] : [],
      receipt: structuredClone(receipt),
      editDraft: editDraftSummary(draft),
      preserved: {
        workspaceId: ids.workspaceId,
        primarySessionId: ids.primarySessionId,
        pendingSessionId: ids.pendingSessionId,
        binding: bindingRead.error === null ? this._bindingView(bindingRead.binding) : null,
        snapshot: true,
        memory: true,
        turns: true,
        chatLog: true,
      },
    };
  }

  /**
   * 从已封存档案进入独立编辑草稿（写 xinyun/edit-draft.json，不触碰任何封存产物/会话/绑定）。
   * 同一 revision 下重复调用幂等返回既有 open 草稿；已有旧 revision 草稿返回 EDIT_STALE_CONFLICT。
   */
  async beginEdit(archiveId, options = {}) {
    const id = isNonEmptyText(archiveId) ? archiveId.trim() : null;
    if (id === null) {
      return this._failure('beginEdit', new XinyunError('INVALID_INPUT', 'beginEdit 需要 archiveId', { stage: 'archive-admin', retryable: false }), { archiveId: null });
    }
    if (this.sealedEditEnabled === false) return this._sealedEditRefusal('beginEdit', id);
    try {
      this.store.get(id);
      return await this.store.withArchiveLock(id, { ownerSessionId: `archive-admin:edit-begin:${id}` }, async () => {
        const archive = this.store.get(id);
        if (archive.manifest.state.sealed !== true) {
          return this._failure('beginEdit', new XinyunError('EDIT_REQUIRES_SEALED', '只有已封存档案可以 beginEdit（未封存档案请走六步建档）', {
            stage: 'archive-admin', archiveId: id, retryable: false, detail: { revision: archive.manifest.state.revision },
          }), { archiveId: id });
        }
        const paths = xinyunPaths(archive.runtimeDir);
        const existing = this._readEditDraft(id, paths);
        const manifest = archive.manifest;
        if (existing !== null && existing.status === 'open') {
          if (existing.baseRevision === manifest.state.revision && (existing.baseSealHash ?? null) === (manifest.state.sealHash ?? null)) {
            return {
              ok: true,
              step: 'beginEdit',
              archiveId: id,
              editId: existing.editId,
              baseRevision: existing.baseRevision,
              revision: manifest.state.revision,
              draftRevision: existing.draftRevision,
              idempotent: true,
              resumed: true,
              editIdResumed: true,
              editDraft: editDraftSummary(existing),
              editable: structuredClone(existing.editable),
              supportedFields: [...SUPPORTED_EDIT_FIELDS],
              unsupportedFields: UNSUPPORTED_EDIT_FIELDS.map((item) => item.field),
              unsupported: structuredClone(UNSUPPORTED_EDIT_FIELDS),
            };
          }
          return this._editStaleFailure('beginEdit', id, existing, manifest);
        }
        const editable = this._readEditableFromDisk(archive, paths);
        const nowSeconds = this._nowSeconds();
        const nowIso = this.nowIso();
        const editId = `edit-${manifest.state.revision}-${randomBytes(4).toString('hex')}`;
        const draft = makeEditDraft({
          archiveId: id, editId, baseRevision: manifest.state.revision, baseSealHash: manifest.state.sealHash,
          editable, nowSeconds, nowIso,
        });
        try {
          writeJsonAtomic(paths.editDraftPath, draft, this.io);
        } catch (error) {
          throw new XinyunError(ARCHIVE_EDIT_WRITE_FAILED, `写 edit-draft 失败：${errorMessage(error)}`, {
            stage: 'archive-admin', archiveId: id, retryable: true, detail: { path: paths.editDraftPath }, cause: error,
          });
        }
        return {
          ok: true,
          step: 'beginEdit',
          archiveId: id,
          editId,
          baseRevision: draft.baseRevision,
          revision: manifest.state.revision,
          draftRevision: draft.draftRevision,
          idempotent: false,
          resumed: false,
          editDraft: editDraftSummary(draft),
          editable: structuredClone(draft.editable),
          supportedFields: [...SUPPORTED_EDIT_FIELDS],
          unsupportedFields: UNSUPPORTED_EDIT_FIELDS.map((item) => item.field),
          unsupported: structuredClone(UNSUPPORTED_EDIT_FIELDS),
        };
      });
    } catch (error) {
      return this._failure('beginEdit', error, { archiveId: id, code: 'EDIT_BEGIN_FAILED' });
    }
  }

  /** 局部更新独立编辑草稿（不触碰封存产物）。不支持的字段显式 EDIT_FIELD_UNSUPPORTED。 */
  async stepEdit(archiveId, input = {}, options = {}) {
    const id = isNonEmptyText(archiveId) ? archiveId.trim() : null;
    if (id === null) {
      return this._failure('stepEdit', new XinyunError('INVALID_INPUT', 'stepEdit 需要 archiveId', { stage: 'archive-admin', retryable: false }), { archiveId: null });
    }
    if (this.sealedEditEnabled === false) return this._sealedEditRefusal('stepEdit', id);
    try {
      this.store.get(id);
      return await this.store.withArchiveLock(id, { ownerSessionId: `archive-admin:edit-step:${id}` }, async () => {
        const archive = this.store.get(id);
        if (archive.manifest.state.sealed !== true) {
          return this._failure('stepEdit', new XinyunError('EDIT_REQUIRES_SEALED', '只有已封存档案可以 stepEdit（未封存档案请走六步建档）', {
            stage: 'archive-admin', archiveId: id, retryable: false,
          }), { archiveId: id });
        }
        const paths = xinyunPaths(archive.runtimeDir);
        const draft = this._readEditDraft(id, paths);
        if (draft === null) {
          return this._failure('stepEdit', new XinyunError(ARCHIVE_EDIT_DRAFT_MISSING, '没有编辑草稿；请先 beginEdit(archiveId)', {
            stage: 'archive-admin', archiveId: id, retryable: false, fix: '先调用 beginEdit(archiveId) 创建编辑草稿',
          }), { archiveId: id, fields: { editId: null } });
        }
        if (draft.status === 'committed') {
          return this._failure('stepEdit', new XinyunError('EDIT_ALREADY_COMMITTED', '该编辑草稿已提交，不能继续修改；请重新 beginEdit', {
            stage: 'archive-admin', archiveId: id, retryable: false, detail: { editId: draft.editId, revision: draft.receipt?.revision ?? null },
          }), { archiveId: id, fields: { editId: draft.editId } });
        }
        if (draft.baseRevision !== archive.manifest.state.revision || (draft.baseSealHash ?? null) !== (archive.manifest.state.sealHash ?? null)) {
          return this._editStaleFailure('stepEdit', id, draft, archive.manifest);
        }
        const meta = this._editMetaFrom(input, options);
        if (meta.editId !== null && meta.editId !== draft.editId) {
          return this._failure('stepEdit', new XinyunError('EDIT_ID_MISMATCH', `editId 不匹配：草稿为 ${draft.editId}，收到 ${String(meta.editId)}`, {
            stage: 'archive-admin', archiveId: id, retryable: false, detail: { expected: draft.editId, actual: meta.editId },
          }), { archiveId: id, fields: { editId: draft.editId } });
        }
        if (meta.draftRevision !== null && meta.draftRevision !== draft.draftRevision) {
          return this._failure('stepEdit', new XinyunError('EDIT_CONFLICT', `编辑草稿版本不匹配：草稿为 ${draft.draftRevision}，收到 ${String(meta.draftRevision)}；请重新读取草稿`, {
            stage: 'archive-admin', archiveId: id, retryable: false, detail: { expected: draft.draftRevision, actual: meta.draftRevision },
          }), { archiveId: id, fields: { editId: draft.editId, draftRevision: draft.draftRevision } });
        }
        const patch = this._editPatchFrom(input, options);
        let applied;
        try {
          applied = applyEditPatch(draft.editable, patch, id);
        } catch (error) {
          return this._failure('stepEdit', error, { archiveId: id, fields: { editId: draft.editId, draftRevision: draft.draftRevision } });
        }
        const nextDraft = {
          ...draft,
          editable: applied.editable,
          draftRevision: draft.draftRevision + 1,
          updatedAt: this.nowIso(),
          updatedAtEpochSeconds: this._nowSeconds(),
        };
        try {
          writeJsonAtomic(paths.editDraftPath, nextDraft, this.io);
        } catch (error) {
          return this._failure('stepEdit', new XinyunError(ARCHIVE_EDIT_WRITE_FAILED, `写 edit-draft 失败：${errorMessage(error)}`, {
            stage: 'archive-admin', archiveId: id, retryable: true, detail: { path: paths.editDraftPath }, cause: error,
          }), { archiveId: id, fields: { editId: draft.editId, draftRevision: draft.draftRevision } });
        }
        return {
          ok: true,
          step: 'stepEdit',
          archiveId: id,
          editId: nextDraft.editId,
          baseRevision: nextDraft.baseRevision,
          revision: archive.manifest.state.revision,
          draftRevision: nextDraft.draftRevision,
          changed: applied.changed,
          appliedFields: applied.appliedFields,
          editable: structuredClone(nextDraft.editable),
          editDraft: editDraftSummary(nextDraft),
        };
      });
    } catch (error) {
      return this._failure('stepEdit', error, { archiveId: id, code: 'EDIT_STEP_FAILED' });
    }
  }

  /**
   * 提交编辑：重新归一化/编译 → 原子替换档案产物 → bump manifest/index/init-state revision。
   * 保留 workspaceId / primarySessionId / session-binding / snapshot / memory / turns / chat-log / 状态情绪；
   * 不建新 workspace/会话、不改绑定。陈旧草稿（archive revision 变了）拒绝；写失败回滚；重复提交幂等。
   */
  async commitEdit(archiveId, input = {}, options = {}) {
    const id = isNonEmptyText(archiveId) ? archiveId.trim() : null;
    if (id === null) {
      return this._failure('commitEdit', new XinyunError('INVALID_INPUT', 'commitEdit 需要 archiveId', { stage: 'archive-admin', retryable: false }), { archiveId: null });
    }
    if (this.sealedEditEnabled === false) return this._sealedEditRefusal('commitEdit', id);
    try {
      this.store.get(id);
      return await this.store.withArchiveLock(id, { ownerSessionId: `archive-admin:edit-commit:${id}` }, async () => {
        const archive = this.store.get(id);
        const manifest = archive.manifest;
        if (manifest.state.sealed !== true) {
          return this._failure('commitEdit', new XinyunError('EDIT_REQUIRES_SEALED', '只有已封存档案可以 commitEdit（未封存档案请走六步建档）', {
            stage: 'archive-admin', archiveId: id, retryable: false,
          }), { archiveId: id });
        }
        const paths = xinyunPaths(archive.runtimeDir);
        const meta = this._editMetaFrom(input, options);
        const patch = this._editPatchFrom(input, options);
        const hasPatch = Object.keys(patch).length > 0;
        const patchHash = hasPatch ? hashCanonical(patch) : null;
        let draft = this._readEditDraft(id, paths);
        let autoBegan = false;
        if (draft !== null && draft.status === 'committed') {
          if (meta.editId !== null && meta.editId !== draft.editId) {
            return this._failure('commitEdit', new XinyunError('EDIT_ID_MISMATCH', `editId 不匹配：已提交草稿为 ${draft.editId}，收到 ${String(meta.editId)}`, {
              stage: 'archive-admin', archiveId: id, retryable: false, detail: { expected: draft.editId, actual: meta.editId },
            }), { archiveId: id, fields: { editId: draft.editId } });
          }
          if (!hasPatch || patchHash === (draft.receipt?.patchHash ?? null)) return this._editIdempotentResult(id, draft);
          return this._failure('commitEdit', new XinyunError('EDIT_ALREADY_COMMITTED', '该编辑草稿已提交，不能再次提交不同内容；请重新 beginEdit', {
            stage: 'archive-admin', archiveId: id, retryable: false, detail: { editId: draft.editId, committedRevision: draft.receipt?.revision ?? null },
          }), { archiveId: id, fields: { editId: draft.editId } });
        }
        if (draft !== null) {
          if (meta.editId !== null && meta.editId !== draft.editId) {
            return this._failure('commitEdit', new XinyunError('EDIT_ID_MISMATCH', `editId 不匹配：草稿为 ${draft.editId}，收到 ${String(meta.editId)}`, {
              stage: 'archive-admin', archiveId: id, retryable: false, detail: { expected: draft.editId, actual: meta.editId },
            }), { archiveId: id, fields: { editId: draft.editId } });
          }
          if (meta.draftRevision !== null && meta.draftRevision !== draft.draftRevision) {
            return this._failure('commitEdit', new XinyunError('EDIT_CONFLICT', `编辑草稿版本不匹配：草稿为 ${draft.draftRevision}，收到 ${String(meta.draftRevision)}；请重新读取草稿`, {
              stage: 'archive-admin', archiveId: id, retryable: false, detail: { expected: draft.draftRevision, actual: meta.draftRevision },
            }), { archiveId: id, fields: { editId: draft.editId, draftRevision: draft.draftRevision } });
          }
          if (draft.baseRevision !== manifest.state.revision || (draft.baseSealHash ?? null) !== (manifest.state.sealHash ?? null)) {
            return this._editStaleFailure('commitEdit', id, draft, manifest);
          }
        } else {
          if (!hasPatch) {
            return this._failure('commitEdit', new XinyunError(ARCHIVE_EDIT_DRAFT_MISSING, '没有编辑草稿；请先 beginEdit(archiveId) 或携带要编辑的字段', {
              stage: 'archive-admin', archiveId: id, retryable: false, fix: '先调用 beginEdit(archiveId)，或调用 applyEdit(archiveId, patch)',
            }), { archiveId: id, fields: { editId: null } });
          }
          // 一步式：无草稿时从当前封存产物起一个临时草稿（失败不改盘，成功在事务内落 committed 草稿）。
          const editable = this._readEditableFromDisk(archive, paths);
          const nowSeconds = this._nowSeconds();
          const nowIso = this.nowIso();
          draft = makeEditDraft({
            archiveId: id,
            editId: `edit-${manifest.state.revision}-${randomBytes(4).toString('hex')}`,
            baseRevision: manifest.state.revision,
            baseSealHash: manifest.state.sealHash,
            editable, nowSeconds, nowIso,
          });
          autoBegan = true;
        }

        let editable = draft.editable;
        let appliedFields = [];
        if (hasPatch) {
          try {
            const applied = applyEditPatch(draft.editable, patch, id);
            editable = applied.editable;
            appliedFields = applied.appliedFields;
          } catch (error) {
            return this._failure('commitEdit', error, { archiveId: id, fields: { editId: draft.editId, draftRevision: draft.draftRevision } });
          }
        }

        // 归一化 + 重新编译（与 InitMachine archive/compile 语义一致；任何校验失败都在写盘之前返回）。
        let normalized;
        let compiled;
        const nowSeconds = this._nowSeconds();
        const nowIso = this.nowIso();
        const archiveDraftObj = {};
        let newSealHash;
        let nextStateRaw;
        try {
          normalized = this.machine._normalizeArchiveInput({
            archive: editable.archive,
            draft: editable.draft,
            deadArchive: editable.deadArchive,
            ...(editable.identity === null || editable.identity === undefined ? {} : { identity: editable.identity }),
            ...(editable.personaBlocks === null || editable.personaBlocks === undefined ? {} : { personaBlocks: editable.personaBlocks }),
            ...(editable.world === null || editable.world === undefined ? {} : { world: editable.world }),
          }, id);
          Object.assign(archiveDraftObj, {
            schema: ARCHIVE_DRAFT_SCHEMA,
            archiveId: id,
            archive: normalized.archive,
            draft: normalized.draft,
            deadArchive: normalized.deadArchive,
            identity: normalized.identity,
            personaBlocks: normalized.personaBlocks,
            world: normalized.world,
            archiveHash: normalized.archiveHash,
            draftHash: normalized.draftHash,
            inputHash: normalized.inputHash,
            atEpochSeconds: nowSeconds,
          });
          compiled = await this.machine._computeCompile(archiveDraftObj, id);
          newSealHash = hashCanonical(normalized.deadArchive);
          nextStateRaw = readJsonFile(paths.initStatePath, this.io);
        } catch (error) {
          return this._failure('commitEdit', error, { archiveId: id, code: 'EDIT_VALIDATE_FAILED', fields: { editId: draft.editId } });
        }

        // M3-SOT：编辑提交时重派生档案来源的认知条目（用户名字/种族外貌/你把她当成什么人）。
        // 幂等：无变化不写 cognition.json；只改档案来源 id，保留角色自写条目；不写回封存档案。
        let cognitionSync = { changed: false, doc: null, added: 0, updated: 0, removed: 0 };
        try {
          let cognitionRaw = null;
          try {
            cognitionRaw = readJsonFile(paths.cognitionPath, this.io);
          } catch (error) {
            throw new XinyunError('FILE_CORRUPT', `认知层文件损坏（${paths.cognitionPath}）：${errorMessage(error)}`, {
              stage: 'archive-admin', archiveId: id, retryable: false, detail: { path: paths.cognitionPath }, cause: error,
            });
          }
          let renderDraft = null;
          try { renderDraft = readJsonFile(paths.renderDraftPath, this.io); } catch { renderDraft = null; }
          const desired = deriveArchiveCognitions({
            deadArchive: normalized.deadArchive,
            draft: normalized.draft,
            identity: normalized.identity,
            archive: normalized.archive,
            initState: nextStateRaw,
            renderDraft,
          });
          const legacyIds = legacyDerivedIdsOf(renderDraft);
          cognitionSync = syncArchiveCognition(cognitionRaw, desired, legacyIds);
        } catch (error) {
          return this._failure('commitEdit', error, { archiveId: id, code: 'EDIT_VALIDATE_FAILED', fields: { editId: draft.editId } });
        }

        const nextRevision = manifest.state.revision + 1;
        const baseState = nextStateRaw === null || nextStateRaw === undefined ? newInitState(id, 0) : structuredClone(nextStateRaw);
        const defaults = newInitState(id, 0).steps;
        if (!isRecord(baseState.steps)) baseState.steps = {};
        for (const name of Object.keys(defaults)) {
          baseState.steps[name] = { ...defaults[name], ...(isRecord(baseState.steps[name]) ? baseState.steps[name] : {}) };
        }
        const stateRevision = Number.isInteger(baseState.revision) && baseState.revision >= 0 ? baseState.revision + 1 : 1;
        const confirmFiles = Array.isArray(baseState.steps.confirm.files) ? structuredClone(baseState.steps.confirm.files) : [];
        const deadFileEntry = { name: 'deadArchive', path: 'dead-archive.json', sha256: newSealHash };
        const deadIdx = confirmFiles.findIndex((entry) => isRecord(entry) && entry.name === 'deadArchive');
        if (deadIdx >= 0) confirmFiles[deadIdx] = deadFileEntry;
        else confirmFiles.push(deadFileEntry);
        const baseReceipt = isRecord(baseState.steps.confirm.receipt) ? structuredClone(baseState.steps.confirm.receipt) : {
          txid: baseState.steps.confirm.txid ?? null,
          confirmedAtEpochSeconds: baseState.steps.confirm.startedAtEpochSeconds ?? manifest.state.sealedAtEpochSeconds ?? null,
          snapshotTurn: manifest.state.snapshotTurn ?? 0,
          files: [],
        };
        baseReceipt.sealHash = newSealHash;
        baseReceipt.files = structuredClone(confirmFiles);
        const nextState = {
          ...baseState,
          archiveId: id,
          revision: stateRevision,
          state: 'SEALED',
          lastError: null,
          steps: {
            ...baseState.steps,
            archive: {
              ...baseState.steps.archive,
              status: 'done',
              inputHash: normalized.inputHash,
              archiveHash: normalized.archiveHash,
              draftHash: normalized.draftHash,
              atEpochSeconds: nowSeconds,
            },
            compile: {
              status: 'done',
              archiveHash: compiled.archiveHash,
              fingerprint: compiled.fingerprint,
              compileHash: compiled.compileHash,
              harnessVersion: compiled.harnessVersion,
              atEpochSeconds: nowSeconds,
              outputKeys: compiled.outputKeys,
              outputBytes: compiled.outputBytes,
            },
            confirm: {
              ...baseState.steps.confirm,
              status: 'done',
              phase: 'sealed',
              sealHash: newSealHash,
              deadArchiveWritten: true,
              files: confirmFiles,
              receipt: baseReceipt,
            },
          },
        };

        const nextManifest = structuredClone(manifest);
        nextManifest.state = {
          ...nextManifest.state,
          sealed: true,
          sealHash: newSealHash,
          revision: nextRevision,
        };
        try {
          validateManifest(nextManifest, { archiveId: id, path: paths.manifestPath, workspacePath: archive.workspacePath });
        } catch (error) {
          return this._failure('commitEdit', error, { archiveId: id, code: 'EDIT_VALIDATE_FAILED', fields: { editId: draft.editId } });
        }

        const changedFiles = [
          'dead-archive.json',
          'draft.json',
          ...(normalized.identity === null ? [] : ['identity.json']),
          ...(normalized.personaBlocks === null ? [] : ['persona-blocks.json']),
          'xinyun/archive-draft.json',
          ...(cognitionSync.changed && cognitionSync.doc !== null ? ['cognition.json'] : []),
          'xinyun/init-state.json',
          'xinyun/archive-manifest.json',
          'index.json',
          'xinyun/edit-draft.json',
        ];
        const receipt = makeEditReceipt({
          editId: draft.editId,
          baseRevision: draft.baseRevision,
          revision: nextRevision,
          archiveHash: normalized.archiveHash,
          draftHash: normalized.draftHash,
          inputHash: normalized.inputHash,
          sealHash: newSealHash,
          fingerprint: compiled.fingerprint,
          patchHash,
          committedAtEpochSeconds: nowSeconds,
          committedAt: nowIso,
          changedFiles,
        });
        const committedDraft = {
          ...draft,
          status: 'committed',
          editable: structuredClone(editable),
          draftRevision: draft.draftRevision + (hasPatch || autoBegan ? 1 : 0),
          updatedAt: nowIso,
          updatedAtEpochSeconds: nowSeconds,
          committedRevision: nextRevision,
          receipt,
        };

        const targets = [
          { path: paths.deadArchivePath, value: normalized.deadArchive, phase: 'deadArchive' },
          { path: paths.draftPath, value: normalized.draft, phase: 'draft' },
        ];
        if (normalized.identity !== null) targets.push({ path: paths.identityPath, value: normalized.identity, phase: 'identity' });
        if (normalized.personaBlocks !== null) targets.push({ path: paths.personaBlocksPath, value: normalized.personaBlocks, phase: 'personaBlocks' });
        if (cognitionSync.changed && cognitionSync.doc !== null) {
          targets.push({ path: paths.cognitionPath, value: cognitionSync.doc, phase: 'cognition' });
        }
        targets.push(
          { path: paths.archiveDraftPath, value: archiveDraftObj, phase: 'archiveDraft' },
          { path: paths.initStatePath, value: nextState, phase: 'initState' },
          { path: paths.manifestPath, value: nextManifest, phase: 'manifest' },
          { path: this.store.indexPath, value: null, phase: 'index', index: true },
          { path: paths.editDraftPath, value: committedDraft, phase: 'editDraft' },
        );
        const backupPaths = [...new Set([...targets.map((item) => item.path), this.store.indexPath, paths.editDraftPath])];
        const backups = [];
        const titleNameBefore = this.titleSync.effectiveNameOf(id).effectiveName;
        try {
          for (const file of backupPaths) {
            const existed = this.io.existsSync(file);
            backups.push({ path: file, existed, raw: existed ? this.io.readFileSync(file, 'utf8') : null });
          }
        } catch (error) {
          return this._failure('commitEdit', new XinyunError(ARCHIVE_EDIT_WRITE_FAILED, `备份原文件失败（未写盘）：${errorMessage(error)}`, {
            stage: 'archive-admin', archiveId: id, retryable: true, cause: error,
          }), { archiveId: id, fields: { editId: draft.editId, rolledBack: true, phase: 'backup' } });
        }

        let phase = 'prepare';
        let failure = null;
        try {
          for (const target of targets) {
            if (target.index === true) {
              phase = 'index';
              this.store.updateIndexEntryRevision(id, nextRevision);
            } else {
              phase = target.phase;
              writeJsonAtomic(target.path, target.value, this.io);
            }
          }
        } catch (error) {
          const wrapped = error instanceof XinyunError
            ? error
            : new XinyunError(ARCHIVE_EDIT_WRITE_FAILED, `提交编辑写盘失败（${phase}）：${errorMessage(error)}`, {
              stage: 'archive-admin', archiveId: id, retryable: true, detail: { phase }, cause: error,
            });
          const rollbackErrors = [];
          for (const backup of [...backups].reverse()) {
            try {
              if (backup.existed) this.io.writeFileSync(backup.path, backup.raw);
              else if (this.io.existsSync(backup.path)) this.io.rmSync(backup.path, { force: true });
            } catch (rollbackError) {
              rollbackErrors.push({ path: backup.path, message: editErrorText(rollbackError) });
            }
          }
          const rolledBack = rollbackErrors.length === 0;
          failure = this._failure('commitEdit', wrapped, {
            archiveId: id,
            code: ARCHIVE_EDIT_WRITE_FAILED,
            fields: {
              editId: draft.editId,
              baseRevision: draft.baseRevision,
              revision: manifest.state.revision,
              phase,
              rolledBack,
              ...(rolledBack ? {} : { rollbackErrors }),
            },
          });
        }
        if (failure !== null) return failure;

        // M3-TITLE：用户显式编辑改了初始名且无角色名字覆盖（当前有效名变化）⇒ 同步绑定会话标题。
        let titleSync;
        try {
          const titleNameAfter = this.titleSync.effectiveNameOf(id).effectiveName;
          if (titleNameAfter !== titleNameBefore) {
            titleSync = await this.titleSync.syncArchiveTitle(id, { reason: 'archive-edit' });
          }
        } catch (error) {
          titleSync = {
            archiveId: id, reason: 'sync-failed', synced: false, renamed: false, skipped: false, failed: true,
            title: null, sessionId: null,
            gap: { code: 'TITLE_SYNC_FAILED', message: error instanceof Error ? error.message : String(error) },
          };
        }

        const ids = this._idsOf(archive);
        const bindingRead = this._readBindingSafe(id);
        return {
          ok: true,
          step: 'commitEdit',
          archiveId: id,
          editId: draft.editId,
          idempotent: false,
          alreadyCommitted: false,
          committed: true,
          autoBegan,
          appliedFields,
          baseRevision: draft.baseRevision,
          revision: nextRevision,
          manifestRevision: nextRevision,
          indexRevision: nextRevision,
          initStateRevision: stateRevision,
          archiveHash: normalized.archiveHash,
          draftHash: normalized.draftHash,
          inputHash: normalized.inputHash,
          sealHash: newSealHash,
          fingerprint: compiled.fingerprint,
          compile: {
            fingerprint: compiled.fingerprint,
            compileHash: compiled.compileHash,
            archiveHash: compiled.archiveHash,
            harnessVersion: compiled.harnessVersion,
            outputKeys: compiled.outputKeys,
            outputBytes: compiled.outputBytes,
          },
          changedFiles,
          receipt,
          cognition: {
            changed: cognitionSync.changed,
            added: cognitionSync.added,
            updated: cognitionSync.updated,
            removed: cognitionSync.removed,
          },
          editDraft: editDraftSummary(committedDraft),
          preserved: {
            workspaceId: ids.workspaceId,
            primarySessionId: ids.primarySessionId,
            pendingSessionId: ids.pendingSessionId,
            binding: bindingRead.error === null ? this._bindingView(bindingRead.binding) : null,
            snapshot: true,
            memory: true,
            turns: true,
            chatLog: true,
          },
          ...(titleSync === undefined ? {} : { titleSync }),
        };
      });
    } catch (error) {
      return this._failure('commitEdit', error, { archiveId: id, code: 'EDIT_COMMIT_FAILED' });
    }
  }

  /** 丢弃未提交的编辑草稿（幂等；不触碰封存产物；已提交草稿保留回执不删除）。 */
  async cancelEdit(archiveId) {
    const id = isNonEmptyText(archiveId) ? archiveId.trim() : null;
    if (id === null) {
      return this._failure('cancelEdit', new XinyunError('INVALID_INPUT', 'cancelEdit 需要 archiveId', { stage: 'archive-admin', retryable: false }), { archiveId: null });
    }
    try {
      this.store.get(id);
      return await this.store.withArchiveLock(id, { ownerSessionId: `archive-admin:edit-cancel:${id}` }, async () => {
        const archive = this.store.get(id);
        const paths = xinyunPaths(archive.runtimeDir);
        const draft = this._readEditDraft(id, paths);
        if (draft === null) {
          return { ok: true, step: 'cancelEdit', archiveId: id, editId: null, cancelled: false, alreadyCancelled: true };
        }
        if (draft.status === 'committed') {
          return {
            ok: true, step: 'cancelEdit', archiveId: id, editId: draft.editId,
            cancelled: false, alreadyCommitted: true, receipt: draft.receipt ? structuredClone(draft.receipt) : null,
          };
        }
        try {
          this.io.rmSync(paths.editDraftPath, { force: true });
        } catch (error) {
          return this._failure('cancelEdit', new XinyunError(ARCHIVE_EDIT_WRITE_FAILED, `删除 edit-draft 失败：${errorMessage(error)}`, {
            stage: 'archive-admin', archiveId: id, retryable: true, detail: { path: paths.editDraftPath }, cause: error,
          }), { archiveId: id, fields: { editId: draft.editId } });
        }
        return { ok: true, step: 'cancelEdit', archiveId: id, editId: draft.editId, cancelled: true, alreadyCancelled: false };
      });
    } catch (error) {
      return this._failure('cancelEdit', error, { archiveId: id, code: 'EDIT_CANCEL_FAILED' });
    }
  }

  /**
   * 只读回填：返回封存时落盘的死档案字段/草稿/渲染条目、当前 revision 与独立编辑草稿摘要。
   * 不修改任何文件；已封存档案 editSupported:true（支持字段/不支持字段如实列出）。
   */
  async getEditable(archiveId) {
    const id = this._requireId(archiveId);
    const archive = this.store.get(id);
    const paths = xinyunPaths(archive.runtimeDir);
    const readErrors = {};
    const safeRead = (name, file) => {
      try {
        return readJsonFile(file, this.io);
      } catch (error) {
        readErrors[name] = errorMessage(error);
        return null;
      }
    };
    const deadArchive = safeRead('deadArchive', paths.deadArchivePath);
    const draft = safeRead('draft', paths.draftPath);
    const archiveDraft = safeRead('archiveDraft', paths.archiveDraftPath);
    const renderDraft = safeRead('renderDraft', paths.renderDraftPath);
    const identityFile = safeRead('identity', paths.identityPath);
    const personaFile = safeRead('personaBlocks', paths.personaBlocksPath);
    const editDraftRaw = safeRead('editDraft', paths.editDraftPath);
    let editDraft = null;
    if (isRecord(editDraftRaw)) {
      try {
        editDraft = validateEditDraft(editDraftRaw, id);
      } catch (error) {
        readErrors.editDraft = errorMessage(error);
      }
    }
    const sealed = archive.manifest.state.sealed === true;
    const ids = this._idsOf(archive);
    const bindingRead = this._readBindingSafe(id);
    const bindingView = this._bindingView(bindingRead.binding);
    return {
      ok: true,
      archiveId: id,
      sealed,
      editSupported: false,
      supported: false,
      editableViaSixStep: !sealed,
      revision: archive.manifest.state.revision,
      baseRevision: archive.manifest.state.revision,
      supportedFields: [],
      unsupportedFields: UNSUPPORTED_EDIT_FIELDS.map((item) => item.field),
      unsupported: structuredClone(UNSUPPORTED_EDIT_FIELDS),
      blocked: this._editBlock(id, ids, bindingView, false),
      editDraft: editDraftSummary(editDraft),
      draft: editDraft === null ? null : {
        ...editDraftSummary(editDraft),
        editable: structuredClone(editDraft.editable),
      },
      workspaceId: ids.workspaceId,
      primarySessionId: ids.primarySessionId,
      pendingSessionId: ids.pendingSessionId,
      binding: bindingView,
      current: {
        deadArchive: deadArchive === null ? null : structuredClone(deadArchive),
        draft: draft === null ? null : structuredClone(draft),
        archive: archiveDraft === null ? null : structuredClone(archiveDraft.archive ?? null),
        world: archiveDraft === null ? null : structuredClone(archiveDraft.world ?? null),
        identity: archiveDraft === null
          ? (identityFile === null ? null : structuredClone(identityFile))
          : structuredClone(archiveDraft.identity ?? identityFile ?? null),
        personaBlocks: archiveDraft === null
          ? (personaFile === null ? null : structuredClone(personaFile))
          : structuredClone(archiveDraft.personaBlocks ?? personaFile ?? null),
        renderItems: renderDraft === null || !Array.isArray(renderDraft.items) ? [] : structuredClone(renderDraft.items),
      },
      readErrors,
      ...(bindingRead.error === null ? {} : { bindingError: bindingRead.error }),
    };
  }

  /**
   * 一步式编辑入口（= 无草稿时自动 beginEdit + 应用 patch + commitEdit；已有 open 草稿则复用）。
   * 失败不改盘；陈旧草稿拒绝；幂等重试相同 patch 返回已提交回执。
   */
  async applyEdit(archiveId, input = {}, options = {}) {
    const result = await this.commitEdit(archiveId, input, options);
    return { ...result, step: 'edit' };
  }

  // ── 回收站台账 ─────────────────────────────────────────────────────────────

  _readTrashIndex() {
    let raw;
    try {
      raw = readJsonFile(this.trashIndexPath, this.io);
    } catch (error) {
      throw new XinyunError('FILE_CORRUPT', `.trash/index.json 损坏（${this.trashIndexPath}）：${errorMessage(error)}`, {
        stage: 'archive-admin', detail: { path: this.trashIndexPath }, cause: error,
      });
    }
    if (raw === null) return { schema: ARCHIVE_TRASH_SCHEMA, revision: 0, items: [] };
    const schemaSupported = isRecord(raw)
      && Array.isArray(raw.items)
      && (raw.schema === ARCHIVE_TRASH_SCHEMA || raw.schema === ARCHIVE_TRASH_LEGACY_SCHEMA);
    if (!schemaSupported) {
      throw new XinyunError('FILE_CORRUPT', `.trash/index.json 形状不对或不支持（${this.trashIndexPath}）`, {
        stage: 'archive-admin', detail: { path: this.trashIndexPath, schema: raw?.schema ?? null },
      });
    }
    const revision = Number.isInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0;
    if (raw.schema === ARCHIVE_TRASH_LEGACY_SCHEMA) {
      const items = raw.items.map((row) => this._normalizeLegacyTrashItem(row));
      return { schema: ARCHIVE_TRASH_SCHEMA, revision, items };
    }
    return {
      schema: ARCHIVE_TRASH_SCHEMA,
      revision,
      items: structuredClone(raw.items),
    };
  }

  /** 旧 archive-trash/v1 条目归一化：安全默认补齐、保留额外字段、有 .trash/<id> 则认领。 */
  _normalizeLegacyTrashItem(row) {
    if (!isRecord(row) || !isNonEmptyText(row.id)) {
      throw new XinyunError('FILE_CORRUPT', `.trash/index.json 旧格式条目损坏（${this.trashIndexPath}）`, {
        stage: 'archive-admin', detail: { path: this.trashIndexPath, schema: ARCHIVE_TRASH_LEGACY_SCHEMA },
      });
    }
    const id = row.id.trim();
    const item = structuredClone(row);
    item.id = id;
    if (typeof item.name !== 'string') item.name = '';
    if (!isNonEmptyText(item.trashPath)) {
      const candidate = join(this.trashDir, id);
      item.trashPath = existsSync(candidate) ? candidate : null;
    }
    if (!isNonEmptyText(item.trashName)) {
      item.trashName = isNonEmptyText(item.trashPath) ? basename(item.trashPath) : id;
    }
    if (!isNonEmptyText(item.originalPath)) item.originalPath = null;
    if (!isNonEmptyText(item.workspacePath)) item.workspacePath = item.originalPath;
    if (!isNonEmptyText(item.workspaceId)) item.workspaceId = null;
    if (!isNonEmptyText(item.primarySessionId)) item.primarySessionId = null;
    if (typeof item.deletedAtEpochSeconds !== 'number' || !Number.isFinite(item.deletedAtEpochSeconds)) {
      item.deletedAtEpochSeconds = null;
    }
    if (typeof item.deletedAt !== 'string' || item.deletedAt === '') item.deletedAt = null;
    if (typeof item.cleanupDone !== 'boolean') item.cleanupDone = false;
    if (typeof item.sessionArchived !== 'boolean') item.sessionArchived = false;
    if (typeof item.workspaceDeleted !== 'boolean') item.workspaceDeleted = false;
    return item;
  }

  _writeTrashIndex(index) {
    try {
      writeJsonAtomic(this.trashIndexPath, index, this.io);
    } catch (error) {
      throw new XinyunError('ARCHIVE_WRITE_FAILED', `写回收站台账失败（${this.trashIndexPath}）：${errorMessage(error)}`, {
        stage: 'archive-admin', retryable: true, detail: { path: this.trashIndexPath }, cause: error,
      });
    }
  }

  _upsertTrashItem(item) {
    const index = this._readTrashIndex();
    const items = index.items.filter((row) => row?.id !== item.id);
    items.push(item);
    const next = { schema: ARCHIVE_TRASH_SCHEMA, revision: index.revision + 1, items };
    this._writeTrashIndex(next);
    return next;
  }

  _removeTrashItem(archiveId, trashPath) {
    const index = this._readTrashIndex();
    const items = index.items.filter((row) => !(row?.id === archiveId && (trashPath === undefined || row?.trashPath === trashPath)));
    if (items.length === index.items.length) return;
    this._writeTrashIndex({ schema: ARCHIVE_TRASH_SCHEMA, revision: index.revision + 1, items });
  }

  _findTrashItem(archiveId) {
    try {
      const index = this._readTrashIndex();
      const matches = index.items.filter((row) => isRecord(row) && row.id === archiveId);
      return matches.length === 0 ? null : structuredClone(matches[matches.length - 1]);
    } catch {
      return null;
    }
  }

  /** 目录搬移：同盘 rename；跨盘（EXDEV）先复制到目标旁临时目录再 rename、最后删源，失败不丢数据。 */
  _moveDirectory(from, to) {
    try {
      this.io.renameSync(from, to);
      return 'rename';
    } catch (error) {
      if (error?.code !== 'EXDEV') throw error;
    }
    const parent = dirname(to);
    if (!this.io.existsSync(parent)) this.io.mkdirSync(parent, { recursive: true });
    const staging = `${to}.copying-${randomBytes(4).toString('hex')}`;
    try {
      cpSync(from, staging, { recursive: true, errorOnExist: true, force: false });
      this.io.renameSync(staging, to);
    } catch (copyError) {
      try { if (existsSync(staging)) rmSync(staging, { recursive: true, force: true }); } catch { /* 清理失败保留原始错误 */ }
      throw copyError;
    }
    try {
      rmSync(from, { recursive: true, force: true });
    } catch (removeError) {
      // 完整副本已落在回收站目标；源目录删不干净时保留目标数据并报错，绝不丢数据。
      throw new XinyunError('DELETE_TRASH_MOVE_FAILED', `跨盘搬移已完成复制但清理原目录失败（数据仍保留在 ${to}）：${errorMessage(removeError)}`, {
        stage: 'archive-admin', retryable: true, detail: { from, to }, cause: removeError,
      });
    }
    return 'copy';
  }

  _nextTrashLocation(archiveId) {
    const base = join(this.trashDir, archiveId);
    if (!existsSync(base)) return { trashName: archiveId, trashPath: base };
    const stamp = this._nowSeconds();
    let candidate = join(this.trashDir, `${archiveId}-${stamp}`);
    let suffix = 1;
    while (existsSync(candidate)) {
      suffix += 1;
      candidate = join(this.trashDir, `${archiveId}-${stamp}-${suffix}`);
    }
    return { trashName: basename(candidate), trashPath: candidate };
  }

  // ── 宿主删除依赖适配（API 形状待真实宿主验证，可注入覆盖） ─────────────────

  _resolveSessionArchiver() {
    if (typeof this.archiveSessionFn === 'function') {
      return (sessionId, context) => this.archiveSessionFn(sessionId, context);
    }
    const reg = this.workspaceRegistry;
    if (reg && typeof reg.archiveSession === 'function') {
      return (sessionId) => reg.archiveSession(sessionId);
    }
    const sc = this.sessionController;
    if (sc && typeof sc.archiveSession === 'function') {
      return (sessionId) => sc.archiveSession(sessionId);
    }
    return null;
  }

  _resolveWorkspaceDeleter() {
    if (typeof this.deleteWorkspaceFn === 'function') {
      return (workspaceId, context) => this.deleteWorkspaceFn(workspaceId, context);
    }
    const reg = this.workspaceRegistry;
    if (reg && typeof reg.delete === 'function') {
      return (workspaceId) => reg.delete(workspaceId);
    }
    return null;
  }

  /**
   * 是否全局共享工作区模式（RULECHANGE-2026-12-17）：store.workspaceRoot 非空时所有档案共享同一个 workspace，
   * 删除档案只搬档案子目录 + 归档绑定会话，绝不删除/注销共享 workspace。
   */
  _isSharedWorkspace() {
    const root = this.store?.workspaceRoot;
    if (root === null || root === undefined) return false;
    if (typeof root === 'string') return root.trim() !== '';
    return true;
  }

  _deleteDepsFor(sessionId, workspaceId, options = {}) {
    const sharedWorkspace = options.sharedWorkspace === true;
    const archiveSession = sessionId === null ? null : this._resolveSessionArchiver();
    // 共享工作区模式永不解析/调用 deleteWorkspace（避免 workspaceRegistry.delete 删除共享工作区）。
    const deleteWorkspace = (workspaceId === null || sharedWorkspace) ? null : this._resolveWorkspaceDeleter();
    const missing = [];
    if (!sharedWorkspace && sessionId !== null && archiveSession === null) missing.push('archiveSession(sessionId)');
    if (!sharedWorkspace && workspaceId !== null && deleteWorkspace === null) missing.push('deleteWorkspace(workspaceId)');
    if (missing.length > 0) return { ok: false, missing, archiveSession, deleteWorkspace };
    return { ok: true, missing: [], archiveSession, deleteWorkspace };
  }

  _deleteDepsFailure(archiveId, sessionId, workspaceId, missing) {
    const message = `删除档案需要宿主清理依赖但未注入：${missing.join(' / ')}`;
    const lastError = {
      code: 'DELETE_HOST_DEPS_MISSING',
      stage: 'archive-admin',
      archiveId,
      sessionId,
      message,
      retryable: false,
      detail: { missing, workspaceId, sessionId },
      fix: '注入 ctx.workspaceRegistry（archiveSession/delete）或 createArchiveAdmin({ archiveSession, deleteWorkspace })',
    };
    return {
      ok: false,
      step: 'delete',
      deleted: false,
      archiveId,
      code: 'DELETE_HOST_DEPS_MISSING',
      message,
      retryable: false,
      lastError,
      detail: lastError.detail,
      fix: lastError.fix,
      phase: missing.some((item) => item.startsWith('archiveSession')) ? 'session' : 'workspace',
      rolledBack: false,
    };
  }

  async _runHostCleanup(archiveSession, deleteWorkspace, sessionId, workspaceId, context, options = {}) {
    const sharedWorkspace = options.sharedWorkspace === true;
    let sessionArchived = false;
    let workspaceDeleted = false;
    if (sessionId !== null && archiveSession !== null) {
      try {
        await archiveSession(sessionId, { ...context, phase: 'session' });
      } catch (error) {
        if (isRecord(error) || error instanceof Error) error.__xinyunPhase = 'session';
        throw error;
      }
      sessionArchived = true;
    }
    // 共享工作区模式：跳过删除 workspace，标记为保留（workspaceRetained），不触发续跑重试。
    if (!sharedWorkspace && workspaceId !== null && deleteWorkspace !== null) {
      try {
        await deleteWorkspace(workspaceId, { ...context, phase: 'workspace' });
      } catch (error) {
        if (isRecord(error) || error instanceof Error) error.__xinyunPhase = 'workspace';
        throw error;
      }
      workspaceDeleted = true;
    }
    return { sessionArchived, workspaceDeleted, workspaceRetained: sharedWorkspace };
  }

  _deleteFailure(archiveId, error, extra = {}) {
    const lastError = toErrorJson(error, extra.code ?? 'DELETE_FAILED', {
      stage: 'archive-admin',
      archiveId,
      detail: extra.detail,
    });
    const code = extra.code ?? (error instanceof XinyunError ? error.code : lastError.code);
    const retryable = extra.retryable === true || lastError.retryable === true;
    return {
      ok: false,
      step: 'delete',
      deleted: false,
      archiveId,
      code,
      message: errorMessage(error),
      retryable,
      lastError: { ...lastError, code, retryable },
      ...(lastError.detail === undefined ? {} : { detail: lastError.detail }),
      ...(lastError.fix === undefined ? {} : { fix: lastError.fix }),
      ...extra.fields,
    };
  }

  _checkDeleteConfirmation(archiveId, name, options) {
    if (!isRecord(options) || options.confirm !== true) {
      return {
        ok: false,
        step: 'delete',
        deleted: false,
        archiveId,
        code: 'DELETE_CONFIRMATION_REQUIRED',
        message: '删除档案需要显式确认参数 { confirm: true }（删除=整条命）',
        retryable: false,
        lastError: {
          code: 'DELETE_CONFIRMATION_REQUIRED',
          stage: 'archive-admin',
          archiveId,
          sessionId: null,
          message: '删除档案需要显式确认参数 { confirm: true }',
          retryable: false,
          fix: '调用 deleteArchive(archiveId, { confirm: true, confirmName: archiveName })',
        },
        fix: '调用 deleteArchive(archiveId, { confirm: true, confirmName: archiveName })',
      };
    }
    if (name !== undefined && options.confirmName !== undefined && options.confirmName !== name) {
      return {
        ok: false,
        step: 'delete',
        deleted: false,
        archiveId,
        code: 'DELETE_CONFIRMATION_MISMATCH',
        message: `确认名字不匹配：期望「${name}」，收到「${String(options.confirmName)}」`,
        retryable: false,
        lastError: {
          code: 'DELETE_CONFIRMATION_MISMATCH',
          stage: 'archive-admin',
          archiveId,
          sessionId: null,
          message: `确认名字不匹配：期望「${name}」`,
          retryable: false,
        },
      };
    }
    return null;
  }

  _deleteOk(archiveId, item, extra = {}) {
    return {
      ok: true,
      step: 'delete',
      deleted: true,
      alreadyDeleted: false,
      resumed: false,
      archiveId,
      id: archiveId,
      name: item.name ?? '',
      path: item.workspacePath ?? item.originalPath ?? null,
      workspacePath: item.workspacePath ?? item.originalPath ?? null,
      trashPath: item.trashPath ?? null,
      trashDir: ARCHIVE_TRASH_DIRNAME,
      workspaceId: item.workspaceId ?? null,
      primarySessionId: item.primarySessionId ?? null,
      sessionArchived: item.sessionArchived === true,
      workspaceDeleted: item.workspaceDeleted === true,
      workspaceRetained: item.workspaceRetained === true,
      workspaceShared: item.workspaceShared === true,
      deletedAtEpochSeconds: item.deletedAtEpochSeconds ?? null,
      deletedAt: item.deletedAt ?? null,
      note: ARCHIVE_DELETE_HOST_API_NOTE,
      ...extra,
    };
  }

  async _resumeDelete(archiveId, trashEntry, options, indexEntry) {
    const name = trashEntry.name ?? indexEntry?.name ?? '';
    const confirmFailure = this._checkDeleteConfirmation(archiveId, name, options);
    if (confirmFailure !== null) return confirmFailure;

    const sessionId = isNonEmptyText(trashEntry.primarySessionId) ? trashEntry.primarySessionId : null;
    const workspaceId = isNonEmptyText(trashEntry.workspaceId) ? trashEntry.workspaceId : null;
    const sharedWorkspace = this._isSharedWorkspace();
    let updated = { ...trashEntry };
    // 共享模式（含旧 pending 条目）永不删 workspace：workspaceRetained/workspaceShared 视为已完成/不适用。
    const workspaceRetained = sharedWorkspace || updated.workspaceRetained === true || updated.workspaceShared === true;
    const sessionPending = sessionId !== null && updated.sessionArchived !== true
      && (!sharedWorkspace || this._resolveSessionArchiver() !== null);
    const workspacePending = workspaceId !== null && !workspaceRetained && updated.workspaceDeleted !== true;
    const needsSharedMarker = sharedWorkspace && (updated.workspaceRetained !== true || updated.workspaceShared !== true);
    if (updated.cleanupDone !== true || sessionPending || workspacePending || needsSharedMarker) {
      const deps = this._deleteDepsFor(
        sessionPending ? sessionId : null,
        workspacePending ? workspaceId : null,
        { sharedWorkspace },
      );
      if (!deps.ok) return this._deleteDepsFailure(archiveId, sessionId, workspaceId, deps.missing);
      try {
        const cleanup = await this._runHostCleanup(
          deps.archiveSession,
          deps.deleteWorkspace,
          sessionPending ? sessionId : null,
          workspacePending ? workspaceId : null,
          { archiveId, workspaceId, sessionId, workspacePath: trashEntry.originalPath ?? null, resumed: true },
          { sharedWorkspace },
        );
        updated = {
          ...updated,
          sessionArchived: updated.sessionArchived === true || cleanup.sessionArchived,
          workspaceDeleted: updated.workspaceDeleted === true || cleanup.workspaceDeleted,
          ...(sharedWorkspace || cleanup.workspaceRetained ? { workspaceRetained: true, workspaceShared: true } : {}),
          cleanupDone: true,
          cleanupAt: this.nowIso(),
        };
        this._upsertTrashItem(updated);
      } catch (error) {
        return this._deleteFailure(archiveId, error, {
          code: 'DELETE_HOST_CLEANUP_FAILED',
          retryable: true,
          fields: { phase: 'resume-cleanup', trashPath: updated.trashPath ?? null, rolledBack: false, resumed: true },
          detail: { phase: 'resume-cleanup', trashPath: updated.trashPath ?? null, archiveId },
        });
      }
    }
    try {
      this.store.removeIndexEntry(archiveId);
    } catch (error) {
      return this._deleteFailure(id, error, {
        code: 'DELETE_INDEX_UPDATE_FAILED',
        retryable: true,
        fields: { phase: 'index', trashPath: updated.trashPath ?? null, rolledBack: false, resumed: true },
        detail: { phase: 'index', trashPath: updated.trashPath ?? null, archiveId },
      });
    }
    return this._deleteOk(archiveId, { ...updated, workspacePath: updated.originalPath ?? null }, { resumed: true });
  }

  /**
   * 安全删除整个档案（删除=整条命，无重置）：
   *  - 必须显式 `{ confirm: true }`；可选 `confirmName` 必须等于档案名；
   *  - 目录移入 `archivesRoot/.trash/<archiveId>`（不永久删除数据）；
   *  - 绑定会话经 workspaceRegistry.archiveSession / 注入 archiveSession 归档；
   *  - workspace 经 workspaceRegistry.delete / 注入 deleteWorkspace 注销；
   *  - 任何宿主清理失败：把目录搬回原处并保留索引条目，返回可重试错误；
   *  - 重复调用幂等（已删除返回 alreadyDeleted:true，不再调用宿主）。
   */
  async deleteArchive(archiveId, options = {}) {
    const id = isNonEmptyText(archiveId) ? archiveId.trim() : null;
    if (id === null) {
      return this._failure('delete', new XinyunError('INVALID_INPUT', 'deleteArchive 需要 archiveId', { stage: 'archive-admin', retryable: false }), { archiveId: null });
    }
    // 1) 立即检查显式确认参数，未确认时不读取/改动任何东西。
    if (!isRecord(options) || options.confirm !== true) {
      return this._checkDeleteConfirmation(id, undefined, options);
    }

    let indexEntry;
    try {
      indexEntry = this.store.indexEntry ? this.store.indexEntry(id) : (this.store.list().find((item) => item.id === id) ?? null);
    } catch (error) {
      return this._deleteFailure(id, error, { code: 'DELETE_INDEX_READ_FAILED', fields: { phase: 'index' } });
    }

    if (indexEntry === null) {
      const trashed = this._findTrashItem(id);
      if (trashed !== null && trashed.cleanupDone === true && isNonEmptyText(trashed.trashPath) && existsSync(trashed.trashPath)) {
        const confirmFailure = this._checkDeleteConfirmation(id, trashed.name ?? '', options);
        if (confirmFailure !== null) return confirmFailure;
        return this._deleteOk(id, { ...trashed, workspacePath: trashed.originalPath ?? null }, { alreadyDeleted: true, deleted: false });
      }
      return this._deleteFailure(id, new XinyunError('ARCHIVE_NOT_FOUND', `档案不存在：${id}`, { stage: 'archive', archiveId: id, retryable: false }), { fields: { phase: 'lookup' } });
    }

    const originalPath = this.store.workspacePathOf(id);
    if (!existsSync(originalPath)) {
      // 上次删除在搬入回收站后中断：优先按回收站台账续跑（幂等完成索引移除/宿主清理）。
      let trashEntry = null;
      try {
        const index = this._readTrashIndex();
        trashEntry = index.items.find((row) => isRecord(row) && row.id === id && isNonEmptyText(row.trashPath) && normalizePathKey(row.trashPath) !== normalizePathKey(originalPath)) ?? null;
      } catch (error) {
        return this._deleteFailure(id, error, { fields: { phase: 'resume-lookup' } });
      }
      if (trashEntry !== null && existsSync(trashEntry.trashPath)) {
        return this._resumeDelete(id, trashEntry, options, indexEntry);
      }
      return this._deleteFailure(id, new XinyunError('DELETE_ARCHIVE_DIR_MISSING', `档案 ${id} 的目录不存在且回收站无记录：${originalPath}`, {
        stage: 'archive-admin', archiveId: id, retryable: false, detail: { archiveId: id, path: originalPath },
      }), { fields: { phase: 'lookup' } });
    }

    let archive;
    try {
      archive = this.store.get(id);
    } catch (error) {
      return this._deleteFailure(id, error, { fields: { phase: 'lookup' } });
    }
    const confirmFailure = this._checkDeleteConfirmation(id, archive.name, options);
    if (confirmFailure !== null) return confirmFailure;

    const ids = this._idsOf(archive);
    const bindingRead = this._readBindingSafe(id);
    const binding = bindingRead.binding;
    const boundSessionId = isNonEmptyText(ids.primarySessionId)
      ? ids.primarySessionId
      : (binding !== null && Array.isArray(binding.boundSessionIds) && binding.boundSessionIds.length > 0
        ? binding.boundSessionIds[0]
        : (binding?.activeSessionId ?? null));
    const workspaceId = isNonEmptyText(ids.workspaceId) ? ids.workspaceId : null;
    const sharedWorkspace = this._isSharedWorkspace();
    if (bindingRead.error !== null) {
      return this._deleteFailure(id, new XinyunError('FILE_CORRUPT', `session-binding 损坏，拒绝删除以免误判绑定：${bindingRead.error.message}`, {
        stage: 'archive-admin', archiveId: id, retryable: false, detail: { archiveId: id },
      }), { fields: { phase: 'binding' } });
    }

    const workspaceCleanupId = sharedWorkspace ? null : workspaceId;
    const deps = this._deleteDepsFor(boundSessionId, workspaceCleanupId, { sharedWorkspace });
    if (!deps.ok) return this._deleteDepsFailure(id, boundSessionId, workspaceId, deps.missing);

    const { trashName, trashPath } = this._nextTrashLocation(id);
    const deletedAtEpochSeconds = this._nowSeconds();
    const deletedAt = this.nowIso();
    const pendingItem = {
      id,
      archiveId: id,
      name: archive.name,
      workspaceId,
      primarySessionId: boundSessionId,
      workspacePath: originalPath,
      originalPath,
      trashPath,
      trashName,
      deletedAtEpochSeconds,
      deletedAt,
      cleanupDone: false,
      sessionArchived: false,
      workspaceDeleted: false,
      ...(sharedWorkspace ? { workspaceRetained: true, workspaceShared: true } : {}),
    };

    // 2) 先登记回收站台账（pending），台账写失败则完全不动目录/宿主。
    try {
      this._upsertTrashItem(pendingItem);
    } catch (error) {
      return this._deleteFailure(id, error, {
        code: 'DELETE_TRASH_INDEX_FAILED',
        fields: { phase: 'trash-index', rolledBack: false },
        detail: { phase: 'trash-index', trashPath, archiveId: id },
      });
    }

    // 3) 搬目录进 .trash（同根 rename，原子）。
    try {
      if (!this.io.existsSync(this.trashDir)) this.io.mkdirSync(this.trashDir, { recursive: true });
      this._moveDirectory(originalPath, trashPath);
    } catch (error) {
      try { this._removeTrashItem(id, trashPath); } catch { /* 清理 pending 台账失败不掩盖主错误 */ }
      return this._deleteFailure(id, error, {
        code: 'DELETE_TRASH_MOVE_FAILED',
        retryable: true,
        fields: { phase: 'move', trashPath, rolledBack: false },
        detail: { phase: 'move', trashPath, archiveId: id },
      });
    }

    // 4) 宿主清理：绑定会话归档 + workspace 注销；失败回滚目录搬移。
    let cleanup;
    try {
      cleanup = await this._runHostCleanup(deps.archiveSession, deps.deleteWorkspace, boundSessionId, workspaceCleanupId, {
        archiveId: id,
        workspaceId,
        sessionId: boundSessionId,
        workspacePath: originalPath,
        trashPath,
      }, { sharedWorkspace });
    } catch (error) {
      let rolledBack = false;
      try {
        if (existsSync(trashPath) && !existsSync(originalPath)) {
          this._moveDirectory(trashPath, originalPath);
          rolledBack = true;
        }
      } catch { rolledBack = false; }
      if (rolledBack) {
        try { this._removeTrashItem(id, trashPath); } catch { /* 台账清理失败保留可诊断 */ }
      }
      const phase = error?.__xinyunPhase ?? (error instanceof XinyunError && error.detail?.phase === 'workspace' ? 'workspace' : null);
      return this._deleteFailure(id, error, {
        code: 'DELETE_HOST_CLEANUP_FAILED',
        retryable: true,
        fields: {
          phase: phase ?? 'session',
          trashPath: rolledBack ? null : trashPath,
          rolledBack,
          sessionArchived: false,
          workspaceDeleted: false,
        },
        detail: { phase: phase ?? 'session', trashPath: rolledBack ? null : trashPath, archiveId: id, workspaceId, sessionId: boundSessionId },
      });
    }

    const doneItem = {
      ...pendingItem,
      sessionArchived: cleanup.sessionArchived === true,
      workspaceDeleted: cleanup.workspaceDeleted === true,
      ...(sharedWorkspace || cleanup.workspaceRetained === true ? { workspaceRetained: true, workspaceShared: true } : {}),
      cleanupDone: true,
      cleanupAt: this.nowIso(),
    };

    // 5) 更新回收站台账为完成态；失败则保留 pending 状态，重试会续跑。
    try {
      this._upsertTrashItem(doneItem);
    } catch (error) {
      return this._deleteFailure(id, error, {
        code: 'DELETE_TRASH_INDEX_FAILED',
        fields: { phase: 'trash-index', trashPath, rolledBack: false, sessionArchived: doneItem.sessionArchived, workspaceDeleted: doneItem.workspaceDeleted },
        detail: { phase: 'trash-index', trashPath, archiveId: id },
      });
    }

    // 6) 最后从产品索引摘掉条目。
    try {
      this.store.removeIndexEntry(id);
    } catch (error) {
      return this._deleteFailure(id, error, {
        code: 'DELETE_INDEX_UPDATE_FAILED',
        retryable: true,
        fields: { phase: 'index', trashPath, rolledBack: false, sessionArchived: doneItem.sessionArchived, workspaceDeleted: doneItem.workspaceDeleted },
        detail: { phase: 'index', trashPath, archiveId: id },
      });
    }

    return this._deleteOk(id, doneItem, { trashName });
  }

  /** 只读查看回收站台账（不含敏感内容）。 */
  async listTrash() {
    const index = this._readTrashIndex();
    return index.items
      .filter((item) => isRecord(item))
      .map((item) => ({
        id: item.id,
        name: item.name ?? '',
        trashPath: item.trashPath ?? null,
        originalPath: item.originalPath ?? null,
        workspaceId: item.workspaceId ?? null,
        primarySessionId: item.primarySessionId ?? null,
        deletedAtEpochSeconds: item.deletedAtEpochSeconds ?? null,
        deletedAt: item.deletedAt ?? null,
        cleanupDone: item.cleanupDone === true,
        sessionArchived: item.sessionArchived === true,
        workspaceDeleted: item.workspaceDeleted === true,
        workspaceRetained: item.workspaceRetained === true,
        workspaceShared: item.workspaceShared === true,
      }));
  }
}

export function createArchiveAdmin(options = {}) {
  return new ArchiveAdmin(options);
}

export const createArchiveManager = createArchiveAdmin;
