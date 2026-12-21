/**
 * index.js —— alforiack（方寸心云 / Alforiack）host bundle 入口（M1-A 骨架 + M2-A loop 桥）
 *
 * 最小可加载：不依赖未确认的宿主服务（不调用 ctx.workspaceRegistry / sessionController 等），
 * 只把显式配置注入 ArchiveStore 与 InitMachine 并返回句柄；archivesRoot 未配置时返回空句柄，
 * 不猜 cwd、不创建任何文件。
 *
 * M2-A：正式 speech 走 DSH agent loop（lib/loop-bridge.js）：
 *  - 有 ctx.on 时注册 agent/created / agent/disposed / session/event，按 session.cwd 做 1:1 绑定；
 *  - 在 agent 作用域注册 systemPrompt.section/context 与 agent/pre-step；
 *  - 台词由 DSH loop 产出，TurnCommitter 只做幂等提交；
 *  - M2-B1：每轮提交后幂等写档案长期记忆（app/runtime/memory.json），agent/pre-step 检索命中并注入
 *    source.kind='xinyun:memory' 的材料消息（不改写历史、不重复已出现文本）。
 *
 * ⚠ H-1：FirstTurnRunner 直连 speech 路径仅保留用于首轮验证（见 README.md）。
 */

import { ensureCompiledDataPaths } from './lib/compiled-data-paths.js';
import { fileURLToPath } from 'node:url';

import { ArchiveStore, DEFAULT_ENGINE_VERSION, DEFAULT_PRESET_ID } from './lib/archive-store.js';
import { InitMachine } from './lib/init-machine.js';
import { defineXinyunRolePreset, registerXinyunRolePreset, isXinyunRolePreset } from './lib/preset.js';
import { preflight, assertPreflightOk, preflightOrThrow } from './lib/preflight.js';
import { buildSpeechPrompt, assertNoChatLogInSystem, resetSpeechPromptCache } from './lib/speech-prompt.js';
import { FirstTurnRunner } from './lib/first-turn.js';
import { RollbackStore, defaultRollbackRoot } from './lib/rollback-store.js';
import { TurnCommitter } from './lib/turn-committer.js';
import { createDshLlmPort } from './lib/dsh-llm-port.js';
import { LoopBridge, createLoopBridge } from './lib/loop-bridge.js';
import { bindSession, releaseSession, readBinding, findArchiveByCwd } from './lib/session-binding.js';
import { readMemoryLibrary, readMemoryEntries, recordTurnMemory, turnMemoryIdOf, memoryPathOf, MEMORY_LIBRARY_SCHEMA, TURN_MEMORY_SOURCE } from './lib/memory-store.js';
import { recallMemories, memoryMaterialText, MEMORY_RECALL_SOURCE, clearRecallCache } from './lib/memory-recall.js';
import { STATE_ADVANCE_SCHEMA } from './lib/state-advance-schema.js';
import { loadSync } from './lib/lazy-load.js';
import {
  OnboardingProvisioner,
  createOnboardingProvisioner,
  createOnboarding,
  ONBOARDING_STATE_SCHEMA,
  provision as provisionArchive,
  confirmAndProvision as confirmAndProvisionArchive,
  ensureWorkspace,
  ensureFirstSession,
  ensureBinding,
  recoverBinding,
  resetSession,
} from './lib/onboarding.js';
import {
  ArchiveAdmin,
  createArchiveAdmin,
  ARCHIVE_EDIT_UNSUPPORTED,
  ARCHIVE_EDIT_STALE_CONFLICT,
  ARCHIVE_EDIT_FIELD_UNSUPPORTED,
  ARCHIVE_EDIT_DRAFT_MISSING,
  ARCHIVE_EDIT_WRITE_FAILED,
  ARCHIVE_DELETE_HOST_API_NOTE,
} from './lib/archive-admin.js';
import { SUPPORTED_EDIT_FIELDS, UNSUPPORTED_EDIT_FIELDS, EDIT_DRAFT_SCHEMA } from './lib/archive-edit.js';
import { createArchiveAdminRouteHandler, createArchiveAdminHttp, createArchiveAdminHandlers, dispatchArchiveAdminRequest, ARCHIVE_ADMIN_ROUTES, ARCHIVE_ADMIN_ROUTE_PREFIX } from './lib/archive-admin-http.js';
import { readService } from './lib/host-service.js';
import { createBackgroundService } from './lib/background-service.js';
import { createBackgroundJobRunner } from './lib/background-jobs.js';
import { createRestartController, createRestartToolDefinition } from './lib/restart-dsh.js';
import { createIdleWakeHandler } from './lib/idle-wake-wire.js';
import {
  loadWorkspaceSettings,
  resolveWorkspaceSettingsPath,
  createWorkspaceSettingsManager,
  WORKSPACE_SETTINGS_SCHEMA,
  DEFAULT_SHARED_WORKSPACE_TITLE,
} from './lib/workspace-settings.js';
import {
  createRoleToolDefinitions,
  ROLE_TOOL_NAMES,
  ROLE_TOOL_GAPS,
  ROLE_RECEIPT_BUDGET_CHARS,
} from './lib/role-tools.js';

export const name = 'alforiack';
/** 已编译核心数据件目录：按插件自身模块位置定位（非 cwd）；config.dataDir 显式配置优先。 */
const DEFAULT_DATA_DIR = fileURLToPath(new URL('../../app/data/', import.meta.url));

/**
 * 状态推进（同步 API 兼容）：首次真正调用时才加载 emotion 衰减链路，import/apply 期不加载。
 * @param {object} input
 */
export function advanceSnapshotState(input) {
  return loadSync('./state-advance.js').advanceSnapshotState(input);
}

/**
 * @param {unknown} ctx 宿主上下文（仅可选使用已核对的 ctx.agentPresets / ctx.llm / ctx.agentDefaultModel）
 * @param {{archivesRoot?: string, workspaceRoot?: string, workspaceTitle?: string, presetId?: string, engineVersion?: string, dataDir?: string,
 *          provider?: string, model?: string, timeoutMs?: number, maxReplyChars?: number, tier?: string,
 *          llm?: {provider?: string, model?: string, timeoutMs?: number}}} [config]
 */
export function apply(ctx, config = {}) {
  let archivesRoot = typeof config.archivesRoot === 'string' ? config.archivesRoot.trim() : '';
  const engineVersion = typeof config.engineVersion === 'string' && config.engineVersion.trim() !== ''
    ? config.engineVersion.trim()
    : DEFAULT_ENGINE_VERSION;
  const presetId = typeof config.presetId === 'string' && config.presetId.trim() !== ''
    ? config.presetId.trim()
    : DEFAULT_PRESET_ID;

  const configWorkspaceRoot = typeof config.workspaceRoot === 'string' ? config.workspaceRoot.trim() : '';
  const configWorkspaceTitle = typeof config.workspaceTitle === 'string' ? config.workspaceTitle.trim() : '';
  // 插件自己的设置文件优先于 profile config（~/.dsh/xinyun-role/settings.json；homedir 可注入便于测试）。
  // 文件损坏 fail-visible：loadWorkspaceSettings 抛 WORKSPACE_SETTINGS_CORRUPT，不静默重置/覆盖。
  const workspaceSettingsPath = resolveWorkspaceSettingsPath({
    ...(typeof config.workspaceSettingsPath === 'string' && config.workspaceSettingsPath.trim() !== ''
      ? { settingsFile: config.workspaceSettingsPath.trim() } : {}),
    ...(typeof config.homedir === 'string' && config.homedir.trim() !== '' ? { homedir: config.homedir.trim() } : {}),
  });
  const storedWorkspaceSettings = loadWorkspaceSettings({ settingsFile: workspaceSettingsPath });
  const workspaceRoot = storedWorkspaceSettings.exists
    ? storedWorkspaceSettings.workspaceRoot
    : configWorkspaceRoot;
  const workspaceTitle = storedWorkspaceSettings.exists
    ? storedWorkspaceSettings.workspaceTitle
    : configWorkspaceTitle;
  // profile 配置被市场快照重写掉时，用设置文件里持久记住的 archivesRoot 兜底（避免整插件落空句柄、路由 404）。
  // 注意：这段必须在空 archivesRoot 提前返回之前执行，否则设置文件永远读不到。
  if (archivesRoot === '' && storedWorkspaceSettings.exists === true
    && typeof storedWorkspaceSettings.data?.archivesRoot === 'string' && storedWorkspaceSettings.data.archivesRoot.trim() !== '') {
    archivesRoot = storedWorkspaceSettings.data.archivesRoot.trim();
  }
  const fallbackRollbackRoot = storedWorkspaceSettings.exists === true
    && typeof storedWorkspaceSettings.data?.rollbackRoot === 'string' && storedWorkspaceSettings.data.rollbackRoot.trim() !== ''
    ? storedWorkspaceSettings.data.rollbackRoot.trim()
    : '';

  if (archivesRoot === '') {
    const noopLifecycle = new AbortController();
    let noopLlmPort = null;
    let disposedNoop = false;
    // 未配置档案根时不构造档案服务；可选 llm 端口延迟到访问时再实时读取宿主服务（不在 apply 缓存 null）。
    const resolveNoopLlmPort = () => {
      if (disposedNoop) return noopLlmPort;
      const llmService = readService(ctx, 'llm');
      if (typeof llmService !== 'object' || llmService === null) return noopLlmPort;
      if (noopLlmPort === null) {
        noopLlmPort = createDshLlmPort(ctx, {
          ...(typeof config.llm === 'object' && config.llm !== null ? config.llm : {}),
          ...(typeof config.provider === 'string' && config.provider.trim() !== '' ? { provider: config.provider.trim() } : {}),
          ...(typeof config.model === 'string' && config.model.trim() !== '' ? { model: config.model.trim() } : {}),
          ...(Number.isFinite(config.timeoutMs) ? { timeoutMs: config.timeoutMs } : {}),
          signal: noopLifecycle.signal,
        });
      }
      return noopLlmPort;
    };
    const disposeNoop = () => {
      if (disposedNoop) return { alreadyDisposed: true, errors: [] };
      disposedNoop = true;
      try { noopLifecycle.abort(); } catch { /* 空句柄无在飞资源 */ }
      return { alreadyDisposed: false, errors: [] };
    };
    return {
      name,
      configured: false,
      config: { archivesRoot, presetId, engineVersion },
      store: null,
      machine: null,
      get llmPort() { return resolveNoopLlmPort(); },
      runner: null,
      loopBridge: null,
      onboarding: null,
      archiveAdmin: null,
      note: '未配置 archivesRoot（档案根必须显式注入，不从 cwd 猜）；插件已加载但不提供档案服务',
      dispose: disposeNoop,
      isDisposed: () => disposedNoop,
    };
  }

  // 插件级生命周期：AbortController 取消在飞模型调用/首轮运行，ctx.effect 随宿主卸载触发清理。
  const lifecycle = new AbortController();
  let disposed = false;
  const cleanupList = [];
  let effectDisposer = null;
  let handle = null;

  const normalizeDisposer = (value) => {
    if (typeof value === 'function') return value;
    if (value !== null && typeof value === 'object' && typeof value.dispose === 'function') {
      return () => value.dispose();
    }
    return null;
  };

  const cleanupCore = () => {
    if (disposed) return { alreadyDisposed: true, errors: [] };
    disposed = true;
    const errors = [];
    const record = (where, error) => {
      errors.push({ where, message: error instanceof Error ? error.message : String(error) });
    };
    try { lifecycle.abort(); } catch (error) { record('abort', error); }
    for (const item of cleanupList.splice(0).reverse()) {
      try { item.fn(); } catch (error) { record(item.label, error); }
    }
    if (handle !== null) handle.lastDisposeErrors = errors;
    return { alreadyDisposed: false, errors };
  };

  const dispose = () => {
    const result = cleanupCore();
    if (!result.alreadyDisposed && effectDisposer !== null) {
      const disposer = effectDisposer;
      effectDisposer = null;
      try { disposer(); } catch (error) {
        result.errors.push({ where: 'ctx.effect.dispose', message: error instanceof Error ? error.message : String(error) });
        if (handle !== null) handle.lastDisposeErrors = result.errors;
      }
    }
    return result;
  };

  const resolved = {
    archivesRoot, presetId, engineVersion,
    workspaceSettingsPath,
    workspaceSettingsSource: storedWorkspaceSettings.exists ? 'settings' : (workspaceRoot !== '' ? 'config' : 'none'),
    ...(storedWorkspaceSettings.inaccessible === true
      ? { workspaceSettingsInaccessible: true, workspaceSettingsWarning: storedWorkspaceSettings.error } : {}),
    ...(workspaceRoot !== '' ? { workspaceRoot, workspaceTitle: workspaceTitle || DEFAULT_SHARED_WORKSPACE_TITLE } : {}),
  };
  // dataDir 显式配置优先，否则用插件模块相对定位的已编译核心数据目录。
  const dataDir = typeof config.dataDir === 'string' && config.dataDir.trim() !== ''
    ? config.dataDir.trim()
    : DEFAULT_DATA_DIR;
  ensureCompiledDataPaths(dataDir);
  const store = new ArchiveStore({
    archivesRoot,
    ...(workspaceRoot !== '' ? { workspaceRoot } : {}),
    presetId,
    engineVersion,
  });
  const machine = new InitMachine({ store, engineVersion, dataDir });
  // M3-A：确认封存后自动建 workspace/首个会话/绑定；依赖经 ctx 在调用时实时读取（服务晚到也可用）。
  const onboarding = createOnboardingProvisioner({
    store,
    machine,
    ctx: ctx ?? null,
    preset: presetId,
    ...(workspaceRoot !== '' ? { workspaceRoot } : {}),
    ...(workspaceTitle !== '' ? { workspaceTitle } : {}),
    ...(typeof config.nowIso === 'function' ? { nowIso: config.nowIso } : {}),
  });
  // M3-UI1：设置页所需的档案管理能力（列表/详情/六步封装/安全删除/编辑阻塞）。
  const archiveAdmin = createArchiveAdmin({
    store,
    machine,
    onboarding,
    ctx: ctx ?? null,
    // 所有者最终口径：已封存档案不可由用户编辑（她的连续性来自状态积累，不是改档案）。
    sealedEditEnabled: false,
    preset: presetId,
    workspaceSettingsPath,
    ...(typeof config.dataDir === 'string' && config.dataDir.trim() !== '' ? { dataDir: config.dataDir.trim() } : { dataDir }),
    ...(typeof config.clock === 'function' ? { clock: config.clock } : {}),
    ...(typeof config.nowIso === 'function' ? { nowIso: config.nowIso } : {}),
    ...(config.weatherSync !== undefined ? { weatherSync: config.weatherSync } : {}),
  });
  // preset 正式路径：bundle 的 cordis.patch.yml 声明 `@deepseek-ai/dsh-agent-preset` 行（id: xinyun-role），
  // 由宿主 Loader 声明式注册/卸载；apply() 不再运行时调用 agentPresets.register（避免异步 disposer 丢失与 Duplicate）。
  const preset = {
    registered: false,
    mode: 'declarative',
    definition: defineXinyunRolePreset({
      ...(typeof config.presetName === 'string' ? { name: config.presetName } : {}),
    }),
    reason: 'preset 由 cordis.patch.yml 的 @deepseek-ai/dsh-agent-preset 行声明式注册；apply 不运行时注册',
    dispose: () => false,
  };

  // M2-A：正式 speech 走 DSH agent loop。宿主暴露 ctx.on 才注册；裸 ctx 保持可加载。
  // 先声明再装配 BackgroundService，空闲工具 provider 仅在脉冲调用时实时读取桥当前状态（不缓存旧列表）。
  let loopBridge = null;

  // P0 后台调度基础层：定时唤醒 + 启动补跑 + 持久 scheduler-state（不阻塞 apply）。
  // 真实 outbox handler：diary 复用 compiled writeDiary + DSH LLM 一次性调用（LLM 在作业执行时懒获取）；
  // compress/settle/beat 明确 blocked（不假 done）。drain 在 tick 之后异步执行，不在 apply 同步阻塞。
  const backgroundLlmConfig = {
    ...(typeof config.llm === 'object' && config.llm !== null ? { ...config.llm } : {}),
    ...(typeof config.provider === 'string' && config.provider.trim() !== '' ? { provider: config.provider.trim() } : {}),
    ...(typeof config.model === 'string' && config.model.trim() !== '' ? { model: config.model.trim() } : {}),
    ...(Number.isFinite(config.timeoutMs) ? { timeoutMs: config.timeoutMs } : {}),
  };
  const backgroundJobRunner = typeof config.backgroundJobRunner === 'function'
    ? config.backgroundJobRunner
    : createBackgroundJobRunner({
      ctx: ctx ?? null,
      dataDir,
      signal: lifecycle.signal,
      llmConfig: { ...backgroundLlmConfig },
    });
  // 唯一脉冲默认接空闲决策层（lib/idle-wake-wire.js）：只在真实 pulse 过门（已绑定 + 有变化 +
  // proactive-config.enabled===true + 有材料/候选）时执行；错误只回 gap 不抛断脉冲；
  // 真实 proactive-config.enabled=false 仍保持关闭（不调模型/不写 outbox/日记）。
  // 显式 config.onIdleWake 函数照旧优先；显式 null 可关闭默认接线。
  const configuredOnIdleWake = Object.prototype.hasOwnProperty.call(config, 'onIdleWake')
    ? config.onIdleWake
    : undefined;
  const idleWakeHandler = typeof configuredOnIdleWake === 'function'
    ? configuredOnIdleWake
    : (configuredOnIdleWake === null
      ? null
      : createIdleWakeHandler({
        ctx: ctx ?? null,
        dataDir,
        llmConfig: { ...backgroundLlmConfig },
        signal: lifecycle.signal,
        // 空闲主动消息默认优先走 DSH 对话交付（Agent.followup 注入 source.kind='xinyun-idle'）；
        // 无活跃会话/agent 正忙/失败时 handler 内部回落既有 outbox。显式 config.deliverMessage 仍覆盖。
        ...(typeof config.deliverMessage === 'function' ? { deliverMessage: config.deliverMessage } : {}),
        sayIdle: (archiveId, messages, sayOptions) => {
          if (loopBridge === null || typeof loopBridge.sayIdle !== 'function') {
            return { ok: false, gap: 'LoopBridge 未启用，无法对话交付' };
          }
          return loopBridge.sayIdle(archiveId, messages, sayOptions);
        },
        // 主路径：有 loopBridge 时工具权限归 DSH 原生权限管线；tool 动作经 sayIdleTool 注入上下文，
        // 不再走自建 idle-consent 硬门、不直接 tools.execute。显式 config.nativeToolAuth / executeTool 覆盖。
        // 自主行动能力授权由 idle-consent 主路径处理；nativeToolAuth 仅保留为显式兼容配置，不再默认启用。
        ...(typeof config.nativeToolAuth === 'boolean'
          ? { nativeToolAuth: config.nativeToolAuth }
          : {}),
        ...(typeof config.executeTool === 'function' ? { executeTool: config.executeTool } : {}),
        ...(typeof config.sayIdleTool === 'function' ? { sayIdleTool: config.sayIdleTool } : {}),
        loopBridge: () => loopBridge,
      }));
  const background = createBackgroundService({
    store,
    dataDir,
    // 〔creed.post〕后台信念链拍需要宿主 ctx 做一次性模型口（无 ctx 时该拍不调模型、记 gap）。
    ctx: ctx ?? null,
    llmConfig: { ...backgroundLlmConfig },
    // 共享工作区账本修复：会话已存在但未挂进 workspace.sessionIds（DSH 未分组）时后台幂等补挂。
    repairWorkspaceMembership: (archiveId) => onboarding.ensureWorkspaceMembership(archiveId),
    // 路由兜底：webServer 就绪时序错过 inject 回调时，后台 tick 里补注册（已注册为空转）。
    ensureArchiveRoute: () => {
      if (disposed || routeDisposer !== null || routeRegistered) return;
      try { attachRoute(ctx); } catch { /* 错误由 routeError 保留 */ }
    },
    ...(typeof config.clock === 'function' ? { clock: config.clock } : {}),
    ...(Number.isFinite(config.backgroundIntervalMs) ? { tickIntervalMs: config.backgroundIntervalMs } : {}),
    ...(Number.isFinite(config.backgroundMaxJobAttempts) ? { maxJobAttempts: config.backgroundMaxJobAttempts } : {}),
    jobRunner: backgroundJobRunner,
    ...(config.weatherSync !== undefined ? { weatherSync: config.weatherSync } : {}),
    ...(typeof config.heartbeatInput === 'function' ? { heartbeatInput: config.heartbeatInput } : {}),
    // 唯一脉冲默认接空闲决策层（onIdleWake 默认 = createIdleWakeHandler；显式 config.onIdleWake 可覆盖/关闭）；
    // 工具清单默认由 loop-bridge 按档案实时读取当前绑定会话的可见工具脱敏描述（显式 config 可覆盖）。
    ...(idleWakeHandler === null ? {} : { onIdleWake: idleWakeHandler }),
    ...(typeof config.idleEnabled === 'boolean' || typeof config.idleEnabled === 'function' ? { idleEnabled: config.idleEnabled } : {}),
    ...(typeof config.idleToolsProvider === 'function'
      ? { idleToolsProvider: config.idleToolsProvider }
      : (typeof config.idleTools === 'function' || Array.isArray(config.idleTools)
        ? { idleTools: config.idleTools }
        : {
            idleToolsProvider: (context) => {
              if (disposed || loopBridge === null || typeof loopBridge.idleToolSchemasOf !== 'function') return [];
              return loopBridge.idleToolSchemasOf(context?.archiveId);
            },
          })),
  });
  cleanupList.push({
    label: 'background-service',
    fn: () => {
      background.dispose();
    },
  });
  cleanupList.push({
    label: 'prompt-cache',
    fn: () => {
      resetSpeechPromptCache();
      clearRecallCache(dataDir);
    },
  });
  cleanupList.push({
    label: 'onboarding',
    fn: () => {
      if (typeof onboarding.dispose === 'function') onboarding.dispose();
    },
  });

  let llmPort = null;
  let runner = null;
  const llmMissingNote = '未提供 ctx.llm：speech 端口与 FirstTurnRunner 未接线（插件仍可加载）';
  let note = llmMissingNote;
  let llmScopeDisposer = null;
  let llmEffectDisposer = null;

  // M2-A：正式 speech 走 DSH agent loop。宿主暴露 ctx.on 才注册；裸 ctx 保持可加载。
  let loopRegistered = false;
  let loopNote;
  if (typeof ctx?.on !== 'function') {
    loopNote = '宿主 ctx 未提供 on：LoopBridge 未注册（插件仍可加载）';
  } else {
    const created = createLoopBridge({
      ctx,
      store,
      dataDir,
      migrationAdmin: archiveAdmin,
      ...(Number.isFinite(config.attachmentRetentionDays) ? { attachmentRetentionDays: config.attachmentRetentionDays } : {}),
      ...(typeof config.llm === 'object' && config.llm !== null ? { llm: config.llm } : {}),
      ...(typeof config.provider === 'string' && config.provider.trim() !== '' ? { provider: config.provider.trim() } : {}),
      ...(typeof config.model === 'string' && config.model.trim() !== '' ? { model: config.model.trim() } : {}),
      ...(Number.isFinite(config.appraisalTimeoutMs) ? { appraisalTimeoutMs: config.appraisalTimeoutMs } : {}),
      ...(Number.isFinite(config.maxReplyChars) ? { maxReplyChars: config.maxReplyChars } : {}),
      ...(typeof config.tier === 'string' ? { tier: config.tier } : {}),
      ...(typeof config.nowIso === 'function' ? { nowIso: config.nowIso } : {}),
      // 回滚点：显式配置 rollbackRoot 才启用（默认关闭，写盘不越出 archivesRoot）；profile 被重写时用设置文件兜底。
      ...(typeof config.rollbackRoot === 'string' && config.rollbackRoot.trim() !== ''
        ? { rollbackRoot: config.rollbackRoot.trim() }
        : (fallbackRollbackRoot !== '' ? { rollbackRoot: fallbackRollbackRoot } : {})),
    });
    loopBridge = created.bridge;
    loopRegistered = created.registered;
    if (loopBridge !== null) {
      cleanupList.push({ label: 'loop-bridge', fn: () => { if (typeof loopBridge.dispose === 'function') loopBridge.dispose(); } });
    }
  }

  // 插件重载后既有 live agent 不会重发 agent/created：经 Cordis inject(['agents']) 在服务就绪
  // （含晚到）时扫描 ctx.get('agents').list() 幂等接管；服务缺席不抛。register() 内也会立即扫描一次。
  let agentsScopeDisposer = null;
  if (loopBridge !== null) {
    const adoptLiveAgents = (targetCtx) => {
      if (disposed || typeof loopBridge?.adoptLiveAgents !== 'function') return;
      try {
        const pending = loopBridge.adoptLiveAgents(targetCtx ?? ctx, 'startup-scan');
        if (pending !== null && typeof pending?.catch === 'function') pending.catch(() => {});
      } catch { /* adoptLiveAgents 内部隔离并记录诊断，不阻断 apply */ }
    };
    if (typeof ctx?.inject === 'function') {
      try {
        const scope = ctx.inject(['agents'], (childCtx) => {
          if (disposed) return;
          adoptLiveAgents(childCtx ?? ctx);
        });
        const normalized = normalizeDisposer(scope);
        if (normalized !== null) agentsScopeDisposer = normalized;
      } catch { /* agents inject 失败不阻断加载：register() 的扫描与 session/event 补挂仍可用 */ }
    } else {
      adoptLiveAgents(ctx);
    }
    if (agentsScopeDisposer !== null) {
      cleanupList.push({
        label: 'loop-bridge-agents',
        fn: () => {
          const disposer = agentsScopeDisposer;
          agentsScopeDisposer = null;
          disposer();
        },
      });
    }
  }

  // 通用重启 API：任意 agent 可调用；重启后通过 profile 级 inbox 回到触发会话。
  // 不要求宿主提供 tools/sessionController：缺服务时工具不注册或投递稍后重试，插件本身仍可加载。
  let restartController = null;
  let restartToolDisposer = null;
  let restartToolScopeDisposer = null;
  let restartToolNote = null;
  if (ctx !== null && ctx !== undefined) {
    try {
      restartController = createRestartController({ ctx, signal: lifecycle.signal });
      cleanupList.push({
        label: 'restart-dsh',
        fn: () => {
          if (restartToolDisposer !== null) {
            try { restartToolDisposer(); } catch { /* ignore */ }
            restartToolDisposer = null;
          }
          if (restartToolScopeDisposer !== null) {
            try { restartToolScopeDisposer(); } catch { /* ignore */ }
            restartToolScopeDisposer = null;
          }
          if (restartController !== null && typeof restartController.dispose === 'function') restartController.dispose();
        },
      });
    } catch (error) {
      restartToolNote = `重启 API 未启用：${error instanceof Error ? error.message : String(error)}`;
    }
  }
  if (restartController !== null) {
    const attachRestartTool = (targetCtx) => {
      if (disposed || restartToolDisposer !== null) return;
      const tools = readService(targetCtx, 'tools');
      if (!tools || typeof tools.register !== 'function') return;
      try {
        const raw = tools.register(createRestartToolDefinition(restartController));
        const normalized = normalizeDisposer(raw);
        if (normalized !== null) restartToolDisposer = normalized;
      } catch (error) {
        restartToolNote = `restart_dsh 工具未注册：${error instanceof Error ? error.message : String(error)}`;
      }
    };
    if (typeof ctx?.inject === 'function') {
      try {
        const scope = ctx.inject(['tools'], (childCtx) => {
          if (disposed) return;
          attachRestartTool(childCtx ?? ctx);
        });
        const normalized = normalizeDisposer(scope);
        if (normalized !== null) restartToolScopeDisposer = normalized;
      } catch (error) {
        restartToolNote = `restart_dsh 工具注入失败：${error instanceof Error ? error.message : String(error)}`;
      }
    } else {
      attachRestartTool(ctx);
    }
  }

  let routeRegistered = false;
  let routeDisposer = null;
  let routeError = null;
  let routeNote = '宿主未提供 ctx.webServer.register：/xinyun/admin 路由未注册（插件仍可加载）';
  let routeScopeDisposer = null;
  let routeEffectDisposer = null;
  handle = {
    name,
    configured: true,
    config: resolved,
    store,
    machine,
    preset,
    ctx: ctx ?? null,
    get llmPort() { return llmPort; },
    get runner() { return runner; },
    loopBridge,
    loopRegistered,
    restartController,
    onboarding,
    archiveAdmin,
    background,
    workspaceSettingsPath,
    archiveRoute: {
      get registered() { return routeRegistered; },
      prefix: ARCHIVE_ADMIN_ROUTE_PREFIX,
      get error() { return routeError; },
      get note() { return routeNote; },
    },
    get note() { return note; },
    ...(loopNote === undefined ? {} : { loopNote }),
    ...(restartToolNote === null ? {} : { restartToolNote }),
    get routeNote() { return routeNote; },
    dispose,
    isDisposed: () => disposed,
    lastDisposeErrors: [],
  };

  // llm 服务采用 Cordis inject：服务就绪（或 apply 后才出现）时接线；缺席不抛、卸载清理；重复回调不重复接线。
  const wireLlm = (targetCtx = ctx) => {
    if (disposed || llmPort !== null) return () => {};
    const llmService = readService(targetCtx, 'llm');
    if (typeof llmService !== 'object' || llmService === null) {
      note = llmMissingNote;
      return () => {};
    }
    const port = createDshLlmPort(ctx, {
      ...(typeof config.llm === 'object' && config.llm !== null ? config.llm : {}),
      ...(typeof config.provider === 'string' && config.provider.trim() !== '' ? { provider: config.provider.trim() } : {}),
      ...(typeof config.model === 'string' && config.model.trim() !== '' ? { model: config.model.trim() } : {}),
      ...(Number.isFinite(config.timeoutMs) ? { timeoutMs: config.timeoutMs } : {}),
      // 插件卸载/热更新时中止在飞调用（dsh-llm-port 负责清理定时器与监听）。
      signal: lifecycle.signal,
    });
    const nextRunner = new FirstTurnRunner({
      store,
      dataDir,
      speech: port.speech,
      modelAvailable: port.modelAvailable,
      signal: lifecycle.signal,
      // 〔memory-v2 迁移基础〕首轮提交后的时段收尾整理（ctx 可用时按原链判定；不阻断对话）。
      ...(ctx === null || ctx === undefined ? {} : { ctx }),
      memoryV2LlmConfig: {
        ...(typeof config.llm === 'object' && config.llm !== null ? { ...config.llm } : {}),
        ...(typeof config.provider === 'string' && config.provider.trim() !== '' ? { provider: config.provider.trim() } : {}),
        ...(typeof config.model === 'string' && config.model.trim() !== '' ? { model: config.model.trim() } : {}),
        ...(Number.isFinite(config.timeoutMs) ? { timeoutMs: config.timeoutMs } : {}),
      },
      ...(Number.isFinite(config.maxReplyChars) ? { maxReplyChars: config.maxReplyChars } : {}),
      ...(typeof config.tier === 'string' ? { tier: config.tier } : {}),
      ...(typeof config.nowIso === 'function' ? { nowIso: config.nowIso } : {}),
    });
    llmPort = port;
    runner = nextRunner;
    note = undefined;
    return () => {
      // 插件整体卸载时的清理交给 cleanupList（保留已 dispose 的句柄供 RUNNER_DISPOSED 断言）；
      // 这里仅在插件仍存活、服务被移除/替换时撤下接线以等待重新就绪。
      if (disposed || runner !== nextRunner) return;
      const oldRunner = runner;
      runner = null;
      llmPort = null;
      note = llmMissingNote;
      if (typeof oldRunner.dispose === 'function') oldRunner.dispose();
    };
  };

  const attachLlm = (targetCtx) => {
    if (disposed) return;
    const source = targetCtx ?? ctx;
    const llmService = readService(source, 'llm');
    if (typeof llmService !== 'object' || llmService === null) {
      // 兼容同步假 inject：服务尚未出现时不创建 effect；真实 Cordis 待服务就绪才调用回调。
      note = llmMissingNote;
      return;
    }
    if (llmPort !== null) return;
    const host = source !== null && source !== undefined && typeof source.effect === 'function'
      ? source
      : (ctx !== null && ctx !== undefined && typeof ctx.effect === 'function' ? ctx : null);
    if (host === null) {
      wireLlm(source);
      return;
    }
    try {
      const effectDisposerRaw = host.effect(() => wireLlm(source), 'xinyun-role.llm');
      const normalized = normalizeDisposer(effectDisposerRaw);
      if (normalized !== null) llmEffectDisposer = normalized;
    } catch (error) {
      note = `未提供 ctx.llm：speech 端口与 FirstTurnRunner 未接线（插件仍可加载；effect 注册失败：${error instanceof Error ? error.message : String(error)}）`;
    }
  };

  if (typeof ctx?.inject === 'function') {
    try {
      const scope = ctx.inject(['llm'], (childCtx) => {
        if (disposed) return;
        attachLlm(childCtx ?? ctx);
      });
      const normalized = normalizeDisposer(scope);
      if (normalized !== null) llmScopeDisposer = normalized;
    } catch (error) {
      note = `未提供 ctx.llm：speech 端口与 FirstTurnRunner 未接线（插件仍可加载；inject 失败：${error instanceof Error ? error.message : String(error)}）`;
    }
  } else if (readService(ctx, 'llm') !== null) {
    wireLlm(ctx);
  }

  cleanupList.push({
    label: 'runner',
    fn: () => {
      const errors = [];
      const attempt = (where, fn) => {
        try { fn(); } catch (error) { errors.push({ where, message: error instanceof Error ? error.message : String(error) }); }
      };
      const oldRunner = runner;
      if (oldRunner !== null && typeof oldRunner.dispose === 'function') attempt('runner.dispose', () => oldRunner.dispose());
      if (llmEffectDisposer !== null) {
        const d = llmEffectDisposer;
        llmEffectDisposer = null;
        attempt('llm.effect.dispose', d);
      }
      if (llmScopeDisposer !== null) {
        const d = llmScopeDisposer;
        llmScopeDisposer = null;
        attempt('llm.inject.dispose', d);
      }
      if (errors.length > 0) {
        throw new Error(errors.map((item) => `${item.where}: ${item.message}`).join('; '));
      }
    },
  });

  // /xinyun/admin 路由：必须等 webServer 服务就绪（Cordis inject）后在 child effect 中注册，
  // 随服务/插件生命周期清理；服务缺席不抛，晚到自动注册，重复回调不重复注册。
  const detachRoute = () => {
    const disposer = routeDisposer;
    if (disposer === null) return;
    routeDisposer = null;
    routeRegistered = false;
    disposer();
  };

  const registerRouteInScope = (targetCtx, givenWebServer = null) => {
    if (disposed || routeDisposer !== null) return () => {};
    const webServer = givenWebServer ?? readService(targetCtx, 'webServer');
    const register = webServer !== null && typeof webServer?.register === 'function' ? webServer.register : null;
    if (register === null) {
      routeNote = '宿主未提供 ctx.webServer.register：/xinyun/admin 路由未注册（插件仍可加载）';
      return () => {};
    }
    try {
      const handler = createArchiveAdminRouteHandler(archiveAdmin, {
        // 只读诊断（不写盘、不暴露给普通用户 UI）：供真实重载后 curl 验证工具确实注册。
        diagnostics: () => (loopBridge !== null && typeof loopBridge.diagnostics === 'function' ? loopBridge.diagnostics() : []),
        // 只读后台调度诊断：每档案 lastTimerAt/lastTickAt/fired/outbox pending/最近错误/heartbeat/配置来源。
        background: () => background.diagnostics(),
      });
      const rawDisposer = register.call(webServer, {
        kind: 'prefix',
        path: ARCHIVE_ADMIN_ROUTE_PREFIX,
        handler,
      });
      const disposer = normalizeDisposer(rawDisposer);
      if (disposer === null) {
        routeNote = 'ctx.webServer.register 未返回 disposer：/xinyun/admin 路由未纳入插件生命周期';
        return () => {};
      }
      routeDisposer = disposer;
      routeRegistered = true;
      routeError = null;
      routeNote = undefined;
      return () => {
        if (routeDisposer !== disposer) return;
        try {
          detachRoute();
        } catch (error) {
          routeError = error instanceof Error ? error.message : String(error);
          routeNote = `清理 /xinyun/admin 路由失败：${routeError}`;
        }
      };
    } catch (error) {
      routeError = error instanceof Error ? error.message : String(error);
      routeNote = `注册 /xinyun/admin 路由失败：${routeError}`;
      routeRegistered = false;
      return () => {};
    }
  };

  const resolveWebServer = (source, given = null) => {
    if (given !== null && given !== undefined) return given;
    try {
      const direct = source?.webServer;
      if (direct !== undefined && direct !== null) return direct;
    } catch { /* 再走通用查找 */ }
    return readService(source, 'webServer');
  };
  const attachRoute = (targetCtx, givenWebServer = null, options = {}) => {
    if (disposed) return;
    const source = targetCtx ?? ctx;
    if (routeDisposer !== null) return;
    const fromInject = options.fromInject === true;
    if (!fromInject) {
      const known = resolveWebServer(source, givenWebServer);
      if (known === null || typeof known?.register !== 'function') {
        routeNote = '宿主未提供 ctx.webServer.register：/xinyun/admin 路由未注册（插件仍可加载）';
        return;
      }
    } else if (resolveWebServer(source, givenWebServer) === null) {
      // 注入回调里属性可能稍后才挂上：只有真实 Cordis ctx（带 root）才用 effect 等待，测试 fake 无 root 直接返回。
      let hasRoot = false;
      try { hasRoot = source?.root !== undefined && source?.root !== null; } catch { hasRoot = false; }
      if (!hasRoot) {
        routeNote = '宿主未提供 ctx.webServer.register：/xinyun/admin 路由未注册（插件仍可加载）';
        return;
      }
    }
    const host = source !== null && source !== undefined && typeof source.effect === 'function'
      ? source
      : (ctx !== null && ctx !== undefined && typeof ctx.effect === 'function' ? ctx : null);
    // 注入回调里 webCtx.webServer 可能要在 effect 执行时才挂上；因此把解析放进 effect 回调里。
    const doRegister = () => {
      const webServer = resolveWebServer(source, givenWebServer);
      if (webServer === null || typeof webServer?.register !== 'function') {
        routeNote = '宿主未提供 ctx.webServer.register：/xinyun/admin 路由未注册（插件仍可加载）';
        return undefined;
      }
      return registerRouteInScope(source, webServer);
    };
    if (host === null) {
      doRegister();
      return;
    }
    try {
      const effectDisposerRaw = host.effect(() => doRegister(), 'xinyun-role.archive-admin-route');
      const normalized = normalizeDisposer(effectDisposerRaw);
      if (normalized !== null) routeEffectDisposer = normalized;
    } catch (error) {
      routeError = error instanceof Error ? error.message : String(error);
      routeNote = `注册 /xinyun/admin 路由失败：${routeError}`;
    }
  };

  if (typeof ctx?.inject === 'function') {
    try {
      const scope = ctx.inject(['webServer'], (childCtx) => {
        if (disposed) return;
        let direct = null;
        try { direct = childCtx?.webServer ?? null; } catch { /* 再走通用查找 */ }
        attachRoute(childCtx ?? ctx, direct, { fromInject: true });
      });
      const normalized = normalizeDisposer(scope);
      if (normalized !== null) routeScopeDisposer = normalized;
    } catch (error) {
      routeError = error instanceof Error ? error.message : String(error);
      routeNote = `注册 /xinyun/admin 路由失败：${routeError}`;
    }
  } else {
    const webServer = readService(ctx, 'webServer');
    if (webServer !== null && typeof webServer?.register === 'function') registerRouteInScope(ctx);
    else routeNote = '宿主未提供 ctx.webServer.register：/xinyun/admin 路由未注册（插件仍可加载）';
  }
  cleanupList.push({
    label: 'archive-admin-route',
    fn: () => {
      const errors = [];
      const attempt = (where, fn) => {
        try { fn(); } catch (error) { errors.push({ where, message: error instanceof Error ? error.message : String(error) }); }
      };
      if (routeEffectDisposer !== null) {
        const d = routeEffectDisposer;
        routeEffectDisposer = null;
        attempt('route.effect.dispose', d);
      }
      if (routeScopeDisposer !== null) {
        const d = routeScopeDisposer;
        routeScopeDisposer = null;
        attempt('route.inject.dispose', d);
      }
      attempt('route.detach', detachRoute);
      if (errors.length > 0) {
        throw new Error(errors.map((item) => `${item.where}: ${item.message}`).join('; '));
      }
    },
  });

  // 宿主卸载/热更新：ctx.effect 清理调用统一 dispose（桥接 ctx.on、缓存、在飞任务、路由）。
  if (typeof ctx?.effect === 'function') {
    try {
      const registeredEffect = ctx.effect(() => () => { cleanupCore(); });
      if (typeof registeredEffect === 'function') effectDisposer = registeredEffect;
    } catch (error) {
      handle.lastDisposeErrors = [{ where: 'ctx.effect.register', message: error instanceof Error ? error.message : String(error) }];
    }
  }

  // 定时器只负责叫醒 tick（unref）；启动补跑异步执行，失败不阻塞/不崩溃 apply。
  try {
    background.start();
  } catch (error) {
    background._recordError?.('*', 'start', error);
  }

  // 插件启动时按当前时刻刷新各档案世界行（唯一源 snapshot.world.section）；失败只记诊断，不阻断 apply。
  const startupWorldLines = [];
  try {
    const rawClock = typeof config.clock === 'function' ? config.clock() : Math.floor(Date.now() / 1000);
    const clockSeconds = typeof rawClock === 'number' ? rawClock : rawClock?.epochSeconds;
    if (Number.isFinite(clockSeconds)) {
      const refreshWorldLine = loadSync('./world-line.js').refreshWorldLine;
      for (const item of store.list()) {
        const id = typeof item?.id === 'string' ? item.id : '';
        if (id === '') continue;
        try {
          const reading = refreshWorldLine({
            runtimeDir: store.runtimeDirOf(id),
            dataDir,
            nowSeconds: Math.floor(clockSeconds),
            io: store.io,
          });
          startupWorldLines.push({ archiveId: id, ok: reading?.ok === true, changed: reading?.changed === true, reason: reading?.reason ?? null });
        } catch (error) {
          startupWorldLines.push({ archiveId: id, ok: false, changed: false, reason: error instanceof Error ? error.message : String(error) });
        }
      }
    }
  } catch { /* 启动世界行刷新失败不阻断插件加载 */ }
  handle.startupWorldLines = startupWorldLines;

  return handle;
}

export { ArchiveStore, InitMachine };
export {
  defineXinyunRolePreset,
  registerXinyunRolePreset,
  isXinyunRolePreset,
  preflight,
  assertPreflightOk,
  preflightOrThrow,
  buildSpeechPrompt,
  assertNoChatLogInSystem,
  FirstTurnRunner,
  TurnCommitter,
  createDshLlmPort,
  LoopBridge,
  createLoopBridge,
  createRoleToolDefinitions,
  ROLE_TOOL_NAMES,
  ROLE_TOOL_GAPS,
  ROLE_RECEIPT_BUDGET_CHARS,
  bindSession,
  releaseSession,
  readBinding,
  findArchiveByCwd,
  readMemoryLibrary,
  readMemoryEntries,
  recordTurnMemory,
  turnMemoryIdOf,
  memoryPathOf,
  MEMORY_LIBRARY_SCHEMA,
  TURN_MEMORY_SOURCE,
  recallMemories,
  memoryMaterialText,
  MEMORY_RECALL_SOURCE,
  STATE_ADVANCE_SCHEMA,
  OnboardingProvisioner,
  createOnboardingProvisioner,
  createOnboarding,
  ONBOARDING_STATE_SCHEMA,
  provisionArchive,
  confirmAndProvisionArchive,
  ensureWorkspace,
  ensureFirstSession,
  ensureBinding,
  recoverBinding,
  resetSession,
  ArchiveAdmin,
  createArchiveAdmin,
  ARCHIVE_EDIT_UNSUPPORTED,
  ARCHIVE_EDIT_STALE_CONFLICT,
  ARCHIVE_EDIT_FIELD_UNSUPPORTED,
  ARCHIVE_EDIT_DRAFT_MISSING,
  ARCHIVE_EDIT_WRITE_FAILED,
  SUPPORTED_EDIT_FIELDS,
  UNSUPPORTED_EDIT_FIELDS,
  EDIT_DRAFT_SCHEMA,
  ARCHIVE_DELETE_HOST_API_NOTE,
  createArchiveAdminHttp,
  createArchiveAdminHandlers,
  dispatchArchiveAdminRequest,
  ARCHIVE_ADMIN_ROUTES,
  RollbackStore,
  defaultRollbackRoot,
  createWorkspaceSettingsManager,
  loadWorkspaceSettings,
  resolveWorkspaceSettingsPath,
  WORKSPACE_SETTINGS_SCHEMA,
  DEFAULT_SHARED_WORKSPACE_TITLE,
  provisionArchive as provision,
  confirmAndProvisionArchive as confirmAndProvision,
};
