/**
 * lib/loop-bridge.js —— M2-A：正式 speech 切回 DSH agent loop + 严格 1:1 会话↔档案绑定
 *
 * 接缝（除标注“待真实宿主验证”者外，均为已核对 DSH API）：
 *  - `agent/created`（serial）：仅当明确 `agentPreset === xinyun-role`，或该 sessionId 已记录在档案
 *    绑定文件（`boundSessionIds`，用于 preset 取不到的恢复场景）时才接管；否则只读跳过（不绑定、
 *    不注册 hooks、不提交、不注入）。接管后先完成 snapshot/材料校验，再写绑定，最后注册 hooks；
 *    任一步失败回滚本次新建的绑定文件（或恢复原绑定），不留下 boundSessionIds。
 *    → 按 `session.header.cwd` 找档案 → `bindSession`（档案内 `app/runtime/xinyun/session-binding.json`，严格 1:1）
 *    → 绑定后在该 agent 作用域经 `agent.ctx.tools.register(definition)`（未 inject 时用
 *      `agent.ctx.inject(['tools'], childCtx => childCtx.tools.register(definition))` 的 childCtx.tools）
 *      注册七件固定角色工具（edit_cognition / memory_recall / cognition_read / diary_read /
 *      lexicon_query / lexicon_remember / request_sleep），并用
 *      `tools.get(name, agent)` / `tools.schemas(agent)` 核对 agent 可见视图；只有 register 成功且
 *      agent 可见才把 `buildSpeechPrompt` 的 `toolsEnabled` 置 true，否则保持 false 并记 gap（不抛）；
 *      agent disposed / 卸载时逐个 dispose，重复绑定/重连不重复注册；
 *    → 用现有 `buildSpeechPrompt` 准备首轮材料并注册：
 *      · `agent.ctx.systemPrompt.section`（稳定层，name `xinyun:stable`，text 只读缓存）
 *      · `agent.ctx.systemPrompt.context`（状态层，name `xinyun:state`，text 只读本轮快照）
 *        ⚠ H-2：agent 作用域 `systemPrompt.section/context` 在可获取的 DSH 实源/官方文档中尚未核实
 *        （官方仅写 `ctx.systemPrompt.section()` 与 `agent.inject()`），接入真实宿主前必须实测；
 *        若签名不同，此处于 agent/created 抛 `LOOP_BRIDGE_UNAVAILABLE`（fail-visible，不写坏数据）。
 *      · `agent.ctx.on('agent/pre-step', ...)`（校验绑定/快照、必要时补材料；不改写历史消息；
 *        M2-B1 用当前用户句检索长期记忆，把未在 system/context/历史出现过的命中作为
 *        source.kind='xinyun:memory' 的额外 user 材料消息追加在本步 decision.messages 尾部）
 *  - `agent/disposed`：清理该 agent 作用域注册，并释放绑定（activeSessionId → null，保留历史）。
 *  - `session/event`：
 *      · `user/message`（source.kind==='user'）记录本轮用户原话；
 *      · `assistant/message` 记录 DSH loop 产出的台词文本（带 tool-call 的不是终句）；
 *        一轮内若有多条 assistant 文本消息，按口径只保留最后一条作为本轮 speech
 *        （`inspect.lastAssistantTextCount` 给出本轮 assistant 文本条数作审计读数）；
 *      · `turn/end`（reason.kind==='completed'）把本轮交给 `TurnCommitter` 提交，
 *        幂等键 = archiveId + sessionId + messageId（缺 id 时用 user/message 的 seq），
 *        失败保留 pendingCommit 供 pre-step / `retryPending` 恢复；提交成功后按同一幂等键
 *        把用户原话写入档案 `app/runtime/memory.json`（lib/memory-store.js）。
 *        若 completed 但末条 assistant 带 tool-call/空台词/缺失，则不提交状态，改为
 *        写可见 gaps / lastCommitError（TURN_NOT_COMMITTED）/ skippedTurns 诊断读数。
 *
 * 本模块不调用模型、不读全局配置、不调用 process.chdir。
 * 唯一的档案目录外写入是回滚点（RollbackStore），且只写独立受控根目录，不碰档案工作区。
 * 多轮对话历史完全由 DSH Session 自身派生（deriveMessages）；插件不向 system/context 塞聊天记录。
 */
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import { readJsonFile, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { OPENING_PROMPT_TEXT, isOpeningPromptText } from './opening-placeholder.js';
import { xinyunPaths, sha256Hex } from './archive-store.js';
import { RollbackStore, defaultRollbackRoot } from './rollback-store.js';
import { TurnCommitter } from './turn-committer.js';
import { buildSpeechPrompt } from './speech-prompt.js';
import { bindSession, releaseSession, readBinding, findArchiveByCwd, findArchiveBySessionId } from './session-binding.js';
import { isXinyunRolePreset, XINYUN_ROLE_PRESET_ID } from './preset.js';
import { recordSpeechMemory, recordTurnMemory } from './memory-store.js';
import { MEMORY_RECALL_SOURCE } from './memory-recall.js';
import { readService } from './host-service.js';
import { SessionTitleSync, EMPTY_ROLE_NAME } from './session-title.js';
import { createRoleToolDefinitions, ROLE_TOOL_NAMES } from './role-tools.js';
import { buildMigrationGuide } from './migration-guide.js';
import { createMigrationToolDefinitions } from './migration-tools.js';
import { userContentTextOf } from './content-projection.js';
import { archiveAttachmentBlocks, pruneArchiveAttachments, hasArchiveAttachments } from './attachment-store.js';
import { TOOL_ATTACHMENT_READ, createAttachmentToolDefinition } from './attachment-tools.js';
import { loadSync } from './lazy-load.js';
import { appraiseTurn } from './appraisal.js';
import { isSafeToolName, sanitizeIdleText } from './idle-candidates.js';
import { buildIdleOutboxMaterial } from './idle-outbox-material.js';
import { armUsher, disarmUsher } from './idle-usher.js';
import { gateOfSleepState, SLEEP_PROMPT_FALLBACK_CONTEXT } from './sleep-reply-gate.js';
import {
  awarenessReadingOfSleepState,
  recordWorldWake,
  writeWakeEnergyOfSleepState,
} from './sleep-wake.js';

export const LOOP_STABLE_SECTION_NAME = 'xinyun:stable';
export const LOOP_STATE_CONTEXT_NAME = 'xinyun:state';
export const LOOP_STABLE_ORDER = 100;
export const LOOP_STATE_ORDER = 200;
export const LOOP_MEMORY_SOURCE = MEMORY_RECALL_SOURCE;
export const IDLE_SAY_SOURCE_KIND = 'xinyun-idle';
export const IDLE_SAY_MAX_MESSAGES = 4;
export const IDLE_SAY_MAX_CHARS = 700;
/** P3b：睡眠态提示词兜底上下文消息的 source.kind（与空闲上下文同族，不是真实用户消息）。 */
export const SLEEP_PROMPT_FALLBACK_SOURCE_KIND = IDLE_SAY_SOURCE_KIND;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const trimOr = (value, fallback) => (isNonEmptyText(value) ? value.trim() : fallback);
const asDisposer = (value) => {
  if (typeof value === 'function') return value;
  if (value !== null && typeof value === 'object' && typeof value.dispose === 'function') {
    return () => value.dispose();
  }
  return null;
};

/** 从 DSH session/event 的消息 content 块里取纯文本。 */
function extractText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => {
      if (typeof block === 'string') return block;
      if (isRecord(block) && block.type === 'text' && typeof block.text === 'string') return block.text;
      return '';
    })
    .join('');
}

/** 识别会话 preset：sessionProjections 的 agentPreset → header.agentPreset → agent.options。 */
function resolveSessionPreset(ctx, session, agent) {
  try {
    const projections = readService(ctx, 'sessionProjections');
    const value = projections?.stateOf?.(session, 'agentPreset');
    if (value !== undefined && value !== null) return value;
  } catch { /* 宿主未提供 projection 时退回 header */ }
  if (isNonEmptyText(session?.header?.agentPreset)) return session.header.agentPreset;
  if (isNonEmptyText(session?.agentPreset)) return session.agentPreset;
  const option = agent?.options?.agentPreset;
  if (isNonEmptyText(option)) return option;
  if (isRecord(option)) return option;
  return null;
}

function resolveModelForAgent(ctx, agent) {
  const candidates = [
    agent?.options?.model,
    (() => {
      try {
        return readService(ctx, 'agentDefaultModel')?.currentSelection?.()?.model;
      } catch {
        return null;
      }
    })(),
  ];
  for (const candidate of candidates) {
    if (isNonEmptyText(candidate)) return candidate.trim();
  }
  return null;
}

export class LoopBridge {
  /**
   * @param {{
   *   ctx?: unknown,
   *   store: import('./archive-store.js').ArchiveStore,
   *   dataDir: string,
   *   io?: typeof NODE_IO,
   *   clock?: () => number,
   *   nowIso?: () => string,
   *   buildPrompt?: Function,
   *   committer?: import('./turn-committer.js').TurnCommitter,
   *   validateSpeech?: Function,
   *   maxReplyChars?: number,
   *   tier?: 'local' | 'cloud',
   * }} options
   */
  constructor(options = {}) {
    if (!options.store || typeof options.store.withArchiveLock !== 'function') {
      throw new XinyunError('INVALID_INPUT', 'LoopBridge 需要注入带 withArchiveLock 的 ArchiveStore', { stage: 'commit', retryable: false });
    }
    const dataDir = typeof options.dataDir === 'string' ? options.dataDir.trim() : '';
    if (dataDir === '') {
      throw new XinyunError('PROMPT_PATH_INVALID', 'LoopBridge 的 dataDir 必须显式注入（不允许依赖 cwd）', { stage: 'prompt', retryable: false });
    }
    this.ctx = options.ctx ?? null;
    this.store = options.store;
    this.dataDir = dataDir;
    this.io = options.io ?? options.store.io ?? NODE_IO;
    this.clock = options.clock ?? (() => Math.floor(Date.now() / 1000));
    this.nowIso = options.nowIso ?? (() => new Date().toISOString());
    this.buildPrompt = options.buildPrompt ?? buildSpeechPrompt;
    this.maxReplyChars = Number.isFinite(options.maxReplyChars) && options.maxReplyChars > 0 ? options.maxReplyChars : null;
    this.tier = options.tier ?? undefined;
    this.recordMemory = typeof options.recordMemory === 'function' ? options.recordMemory : recordTurnMemory;
    this.recordSpeechMemory = typeof options.recordSpeechMemory === 'function' ? options.recordSpeechMemory : recordSpeechMemory;
    // 白板迁移会话：迁移期由 ArchiveAdmin 写草稿/封存；没有注入时迁移工具不注册。
    this.migrationAdmin = options.migrationAdmin ?? null;
    // 附件副本保留窗口（天）：超期只删副本、保留索引里的路径；默认 30 天。
    this.attachmentRetentionDays = Number.isFinite(options.attachmentRetentionDays) && options.attachmentRetentionDays >= 0
      ? options.attachmentRetentionDays
      : 30;
    // 回滚点默认关闭：写盘越出 archivesRoot 是显式决定，不悄悄发生。
    // 只有注入 rollbackStore 或 rollbackRoot 才启用（真机由配置显式开启）。
    this.rollbackStore = options.rollbackStore ?? (
      typeof options.rollbackRoot === 'string' && options.rollbackRoot.trim() !== ''
        ? new RollbackStore({ rollbackRoot: options.rollbackRoot, io: this.io, nowIso: this.nowIso })
        : null
    );
    const llmOptions = isRecord(options.llm) ? options.llm : {};
    const appraisalProvider = trimOr(options.provider, trimOr(llmOptions.provider, ''));
    const appraisalModel = trimOr(options.model, trimOr(llmOptions.model, ''));
    this.appraisalTimeoutMs = Number.isFinite(options.appraisalTimeoutMs) && options.appraisalTimeoutMs > 0
      ? options.appraisalTimeoutMs
      : undefined;
    // 评价六数端口：每轮提交前对 userMessage 做一次一次性 DSH LLM 调用（不建会话、不写聊天记录）。
    this.appraise = typeof options.appraise === 'function'
      ? options.appraise
      : (input) => appraiseTurn({
        ctx: this.ctx,
        dataDir: this.dataDir,
        userMessage: input.userMessage,
        signal: input.signal,
        archiveId: input.archiveId,
        sessionId: input.sessionId,
        messageId: input.messageId,
        ...(appraisalProvider === '' ? {} : { provider: appraisalProvider }),
        ...(appraisalModel === '' ? {} : { model: appraisalModel }),
        ...(this.appraisalTimeoutMs === undefined ? {} : { timeoutMs: this.appraisalTimeoutMs }),
      });
    this.committer = options.committer ?? new TurnCommitter({
      store: this.store,
      dataDir: this.dataDir,
      io: this.io,
      clock: this.clock,
      nowIso: this.nowIso,
      rollbackStore: this.rollbackStore,
      appraise: (input) => this.appraise(input),
      // 〔memory-v2 迁移基础〕提交成功后按时段收尾整理钩子（显式注入优先；缺省在 cx.llm 可用时走原链）。
      ...(typeof options.memoryV2Tidy === 'function' ? { memoryV2Tidy: options.memoryV2Tidy } : {}),
      ...(this.ctx === null || this.ctx === undefined ? {} : { ctx: this.ctx }),
      memoryV2LlmConfig: {
        ...llmOptions,
        ...(appraisalProvider === '' ? {} : { provider: appraisalProvider }),
        ...(appraisalModel === '' ? {} : { model: appraisalModel }),
      },
      ...(typeof options.validateSpeech === 'function' ? { validateSpeech: options.validateSpeech } : {}),
      ...(this.maxReplyChars === null ? {} : { maxReplyChars: this.maxReplyChars }),
      ...(this.tier === undefined ? {} : { tier: this.tier }),
      ownerSessionId: 'loop-bridge',
    });
    this.sessions = new Map();
    this._adopting = new Map();
    this._backfillTasks = new Map();
    this.disposers = [];
    this.registered = false;
    this.disposed = false;
    this.ctxEffectDisposer = null;
    this.errors = [];
    // M3-TITLE：绑定会话标题跟随角色当前有效名（可选宿主服务，缺席只记 gap）。
    this.titleSync = new SessionTitleSync({ ctx: this.ctx, store: this.store, io: this.io, nowIso: this.nowIso });
  }

  /** 当前 agent 是否处于忙碌回合（初始绑定时不武装）。 */
  _isAgentBusy(state) {
    if (state.turnDraft !== null && state.turnDraft !== undefined) return true;
    const agent = state.agent;
    if (agent === null || typeof agent !== 'object') return false;
    return agent.busy === true
      || agent.status === 'running'
      || agent.status === 'busy'
      || agent.status === 'active';
  }

  /** 替身武装：显式 runtimeDir/at；失败只记诊断（脱敏、不含路径），绝不抛断普通回合。 */
  _armUsher(state, reason, lastTurn) {
    let at = null;
    try {
      if (!state || typeof state.runtimeDir !== 'string' || state.runtimeDir.trim() === '') return null;
      at = this._nowSeconds();
      const result = armUsher({
        runtimeDir: state.runtimeDir,
        at,
        sessionId: state.sessionId,
        reason,
        io: this.io,
        ...(Number.isInteger(lastTurn) ? { lastTurn } : {}),
      });
      state.lastUsher = {
        action: 'arm',
        ok: true,
        at,
        generation: result.generation,
        sessionId: state.sessionId,
        reason,
        error: null,
      };
      return result;
    } catch (error) {
      const entry = {
        code: typeof error?.code === 'string' ? error.code : null,
        message: sanitizeIdleText(error instanceof Error ? error.message : String(error), 240),
      };
      state.lastUsher = {
        action: 'arm',
        ok: false,
        at,
        generation: null,
        sessionId: state.sessionId ?? null,
        reason,
        error: entry,
      };
      this._recordError('usher.arm', entry);
      return null;
    }
  }

  /** 替身解除武装：显式 runtimeDir/at；失败只记诊断，绝不抛断普通回合。 */
  _disarmUsher(state, reason, lastTurn) {
    let at = null;
    try {
      if (!state || typeof state.runtimeDir !== 'string' || state.runtimeDir.trim() === '') return null;
      at = this._nowSeconds();
      const result = disarmUsher({
        runtimeDir: state.runtimeDir,
        at,
        sessionId: state.sessionId,
        reason,
        io: this.io,
        ...(Number.isInteger(lastTurn) ? { lastTurn } : {}),
      });
      state.lastUsher = {
        action: 'disarm',
        ok: true,
        at,
        generation: result.generation,
        sessionId: state.sessionId,
        reason,
        error: null,
      };
      return result;
    } catch (error) {
      const entry = {
        code: typeof error?.code === 'string' ? error.code : null,
        message: sanitizeIdleText(error instanceof Error ? error.message : String(error), 240),
      };
      state.lastUsher = {
        action: 'disarm',
        ok: false,
        at,
        generation: null,
        sessionId: state.sessionId ?? null,
        reason,
        error: entry,
      };
      this._recordError('usher.disarm', entry);
      return null;
    }
  }

  _recordError(where, error) {
    const entry = {
      where,
      code: error instanceof XinyunError ? error.code : (error?.code ?? null),
      message: error instanceof Error ? error.message : String(error),
      at: this.nowIso(),
    };
    this.errors.push(entry);
    // 有界诊断：保留最近 50 条，避免长时间运行/反复失败无限增长。
    if (this.errors.length > 50) this.errors.splice(0, this.errors.length - 50);
    return entry;
  }

  _nowSeconds() {
    const value = this.clock();
    const seconds = typeof value === 'number' ? value : value?.epochSeconds;
    if (!Number.isFinite(seconds)) throw new XinyunError('INVALID_INPUT', 'clock 必须返回 epoch 秒', { stage: 'commit' });
    return Math.floor(seconds);
  }

  /** 在插件 ctx 上注册 agent/created、agent/disposed、session/event 监听。 */
  register() {
    if (this.disposed) return false;
    if (this.registered) return true;
    if (typeof this.ctx?.on !== 'function') return false;
    const add = (name, listener) => {
      let called = false;
      const rawDisposer = asDisposer(this.ctx.on(name, listener));
      if (rawDisposer !== null) {
        this.disposers.push(() => {
          if (called) return;
          called = true;
          rawDisposer();
        });
      }
    };
    // agent/created 是 serial 监听：返回的 Promise 仍对宿主 reject（fail-visible），
    // 但先挂一个观察 catch，宿主不 await 时也不会变成 unhandledRejection。
    add('agent/created', (payload) => {
      const pending = Promise.resolve().then(() => this.onAgentCreated(payload));
      pending.catch((error) => { this._recordError('agent/created', error); });
      return pending;
    });
    add('agent/disposed', (payload) => {
      try {
        return this.onAgentDisposed(payload);
      } catch (error) {
        this._recordError('agent/disposed', error);
        return null;
      }
    });
    add('session/event', (session, event) => {
      try {
        this.onSessionEvent(session, event);
      } catch (error) {
        // 单个事件处理失败不得打断宿主的 session append；记录诊断供排查。
        this._recordError('session/event', error);
      }
    });
    // 宿主 effect 双保险：插件卸载/HMR 时即使调用方没手动 dispose 也清理本桥。
    if (typeof this.ctx.effect === 'function') {
      try {
        const effectDisposer = asDisposer(this.ctx.effect(() => () => { this._cleanupAll(); }, 'xinyun-role.loop-bridge'));
        if (effectDisposer !== null) this.ctxEffectDisposer = effectDisposer;
      } catch (error) {
        this._recordError('ctx.effect', error);
      }
    }
    this.registered = true;
    // 启动扫描：插件重载/安装时已存在的 live agent 不会再发 agent/created，按现有接管流程幂等补挂。
    // 服务缺席/读取失败不抛（adoptLiveAgents 内部隔离并记录诊断）。
    this.adoptLiveAgents(this.ctx, 'register-scan').catch((error) => {
      this._recordError('startup.scan', error);
    });
    return true;
  }

  // ── 生命周期 ───────────────────────────────────────────────────────────────

  async onAgentCreated(payload) {
    if (this.disposed) return null;
    const agent = isRecord(payload) ? payload.agent : null;
    return this._adoptAgent(agent, 'agent/created');
  }

  /** 同一 sessionId 的在飞接管去重（agent/created / 启动扫描 / session/event 补挂竞态只接管一次）。 */
  _adoptAgent(agent, source) {
    const session = agent?.session;
    if (!session) return Promise.resolve(null);
    const sessionId = trimOr(session.id, trimOr(agent.id, ''));
    if (sessionId === '') return Promise.resolve(null);
    const inflight = this._adopting.get(sessionId);
    if (inflight) return inflight;
    let tracked;
    tracked = this._adoptAgentCore(agent, sessionId, source).finally(() => {
      if (this._adopting.get(sessionId) === tracked) this._adopting.delete(sessionId);
    });
    this._adopting.set(sessionId, tracked);
    return tracked;
  }

  async _adoptAgentCore(agent, sessionId, source) {
    if (this.disposed) return null;
    const session = agent?.session;
    if (!session) return null;

    const preset = resolveSessionPreset(this.ctx, session, agent);
    const cwd = typeof session.header?.cwd === 'string' ? session.header.cwd : '';

    // RULECHANGE-2026-12-17：共享 workspace 后所有会话 cwd 相同，匹配主键改为 sessionId→binding。
    // 主键 = findArchiveBySessionId；cwd 仅作旧会话兜底与一致性诊断，不再作为匹配依据。
    let sessionMatch = null;
    let sessionMatchError = null;
    try {
      sessionMatch = findArchiveBySessionId(this.store, sessionId, { io: this.io });
    } catch (error) {
      // 多档案声称同一会话 = 数据损坏，fail-closed（不猜、不串档）。
      throw error;
    }
    const cwdMatch = cwd.trim() !== '' ? findArchiveByCwd(this.store, cwd) : null;
    let match = sessionMatch;
    let cwdMismatch = false;
    if (sessionMatch !== null && cwdMatch !== null && cwdMatch.archiveId !== sessionMatch.archiveId) {
      // binding 与 cwd 指向不同档案：以 binding 为准，绝不因 cwd 改绑（共享工作区下这是可预期的）。
      cwdMismatch = true;
    }
    if (match === null && cwdMatch !== null) {
      // 旧会话兜底：没有 binding 记录但 cwd 命中某档案子目录。仅在此情形下用 cwd，
      // 且必须在下面确认 preset/记录后才接管；真正的绑定仍由 bindSession 幂等建立。
      match = cwdMatch;
    }

    // 同一 session 已经在活跃状态：以已绑定的档案为准，不允许改绑。
    if (this.sessions.has(sessionId)) {
      const existing = this.sessions.get(sessionId);
      if (sessionMatch !== null && sessionMatch.archiveId !== existing.archiveId) {
        throw new XinyunError('SESSION_BINDING_CONFLICT', `会话 ${sessionId} 已绑定档案 ${existing.archiveId}，不能改绑档案 ${sessionMatch.archiveId}`, {
          stage: 'archive', archiveId: sessionMatch.archiveId, sessionId,
          detail: { boundArchiveId: existing.archiveId, requestedArchiveId: sessionMatch.archiveId },
          fix: '一个会话只能绑定一个档案',
        });
      }
      // 共享工作区下 cwd 可能与绑定档案不同；以绑定为准，差异记为诊断。
      if (cwdMismatch && cwdMatch !== null) {
        this._recordToolGap(existing,
          `CWD_BINDING_MISMATCH：会话 cwd 指向的档案与绑定不一致（binding=${existing.archiveId}, cwd=${cwdMatch.archiveId}）；按绑定处理`);
      }
      // 打开已有绑定会话：校正标题为当前有效名（防外部改名/旧标题残留）。
      await this._syncTitleState(existing, source);
      return this.inspect(sessionId);
    }

    // H-1：只有明确 preset===xinyun-role，或该 sessionId 已在档案 binding 记录中（恢复场景）才接管；
    //      preset 取不到（null）且未绑定时只读跳过，不写盘/不占唯一绑定名额/不提交/不注入。
    if (preset !== null) {
      if (!isXinyunRolePreset(preset)) return null;
    } else {
      if (match === null) return null; // 无 preset 且 cwd 也不是任何档案：不是本插件会话
      if (sessionMatch === null && !this._isSessionRecordedInBinding(match.archiveId, sessionId)) return null;
    }
    if (match === null) {
      throw new XinyunError('ARCHIVE_NOT_FOUND', `xinyun-role 会话未找到绑定档案（sessionId=${sessionId}，cwd=${cwd || '(空)'}）`, {
        stage: 'archive', sessionId,
        detail: { sessionId, cwd, preset: isRecord(preset) ? (preset.id ?? preset.presetId ?? null) : preset, expectedPreset: XINYUN_ROLE_PRESET_ID },
        fix: '为该档案创建 xinyun-role 会话，或检查档案的 session-binding.json',
      });
    }
    // cwdMismatch 的诊断延后到 state 创建后写入 state.gaps（此处 state 尚未创建）。
    const cwdMismatchText = cwdMismatch
      ? `CWD_BINDING_MISMATCH：会话 cwd 指向的档案与绑定不一致（binding=${sessionMatch.archiveId}, cwd=${cwdMatch.archiveId}）；按绑定处理`
      : null;

    const archive = this.store.get(match.archiveId);

    const state = {
      sessionId,
      agentId: trimOr(agent.id, sessionId),
      agent,
      session,
      archiveId: archive.archiveId,
      runtimeDir: archive.runtimeDir,
      workspacePath: archive.workspacePath,
      model: resolveModelForAgent(this.ctx, agent),
      stableText: '',
      stableHash: null,
      contextText: '',
      promptContextText: '',
      preparedQueryText: '',
      lastLogBlock: null,
      idleOutboxText: '',
      lastIdleOutbox: null,
      gaps: [],
      materialsReady: false,
      preparedArchiveRevision: null,
      preparedWorldSection: null,
      lastWorldLine: null,
      materialPreparations: 0,
      turnSnapshot: null,
      lastRefreshError: null,
      openTurn: null,
      turnDraft: null,
      pendingCommit: null,
      lastCommit: null,
      lastCommitError: null,
      committedTurns: 0,
      replayedCommits: 0,
      skippedTurns: 0,
      lastSkippedTurn: null,
      lastAssistantTextCount: null,
      memoryWrites: 0,
      memoryDuplicates: 0,
      speechMemoryWrites: 0,
      speechMemoryDuplicates: 0,
      experienceMemoryWrites: 0,
      experienceMemoryDuplicates: 0,
      lastExperienceMemory: null,
      memoryRecalls: 0,
      memoryInjections: 0,
      lastMemoryWrite: null,
      lastSpeechMemoryWrite: null,
      lastMemoryRecall: null,
      queue: Promise.resolve(),
      disposers: [],
      effectDisposer: null,
      ownCleaned: false,
      hooksCleaned: false,
      released: false,
      aborted: false,
      scopeTornDown: false,
      abortController: new AbortController(),
      signal: null,
      binding: null,
      lastTitleSync: null,
      lastOpeningReplace: null,
      migrationTurn: false,
      lastUsher: null,
      lastSleepGate: null,
      lastSleepWake: null,
      sleepWakeAppliedKeys: [],
      sleepGateFallbacks: 0,
      titleSyncQueue: Promise.resolve(),
      toolsRegistered: false,
      toolRegisteredCall: false,
      toolVisibleInScope: false,
      visibleToolNames: [],
      availableToolSchemas: [],
      toolNames: [],
      toolGaps: [],
      toolsWatchInstalled: false,
      toolsRetryViaInject: false,
    };
    state.signal = state.abortController.signal;
    // 共享工作区下 cwd 与 binding 指向不同档案：以 binding 为准，cwd 差异只作诊断上报。
    if (cwdMismatchText) this._recordToolGap(state, cwdMismatchText);

    // H-3：绑定前先完成 snapshot/材料校验（这一步失败不会写任何绑定状态）。
    try {
      await this._assertSnapshot(state);
      await this._prepareMaterials(state, { firstRound: true, reason: source, toolsEnabled: false });
    } catch (error) {
      throw error;
    }
    // 卸载/HMR 发生在异步材料准备期间：不再写绑定/注册 hooks。
    if (this.disposed) {
      throw new XinyunError('LOOP_BRIDGE_DISPOSED', '插件已卸载/释放，取消 agent 接管', {
        stage: 'preflight', archiveId: archive.archiveId, sessionId, retryable: false,
      });
    }

    // 严格 1:1 绑定：冲突在这里抛错（serial agent/created listener 失败），且不写任何档案状态。
    let binding = null;
    try {
      binding = bindSession({
        store: this.store,
        archiveId: archive.archiveId,
        sessionId,
        io: this.io,
        nowIso: this.nowIso,
        ownerSessionId: `agent:${sessionId}`,
      });
      state.binding = binding;
      this._pruneAttachments(state);
      this._registerAgentHooks(state, agent);
      const toolsRegistered = this._registerRoleTools(state, agent);
      if (toolsRegistered) {
        // 工具真正注册成功后才使用带工具说明的提示词（stable-tools 块）；重新装配首轮材料。
        await this._prepareMaterials(state, { firstRound: true, reason: `${source}:tools-ready`, toolsEnabled: true });
      }
    } catch (error) {
      this._cleanupStateHooks(state);
      this._rollbackBinding(state, binding);
      throw error;
    }
    if (this.disposed) {
      // 极端竞态：hooks 注册后桥已卸载 ⇒ 回滚并放弃接管。
      this._teardownState(state, `bridge-dispose:${sessionId}`);
      throw new XinyunError('LOOP_BRIDGE_DISPOSED', '插件已卸载/释放，取消 agent 接管', {
        stage: 'preflight', archiveId: archive.archiveId, sessionId, retryable: false,
      });
    }

    this.sessions.set(sessionId, state);
    // 回合间隙替身生命周期 v1：初始绑定且当前非忙碌回合时武装（失败只记诊断，不阻断接管）。
    if (!this._isAgentBusy(state)) this._armUsher(state, 'agent-created');
    // M3-TITLE：接管绑定后把会话标题校正为角色当前有效名；失败只记诊断不阻断接管。
    await this._syncTitleState(state, source);
    return this.inspect(sessionId);
  }

  /**
   * 扫描宿主 live agents（ctx.get('agents').list()），对属于 xinyun 档案且 preset/绑定匹配的
   * 按 onAgentCreated 流程幂等接管（注册 hooks/绑定/七件工具/材料 toolsEnabled:true/同步标题）。
   * agents 服务缺席或 list 抛错不抛，只记录诊断；逐 agent 隔离失败。只读遍历。
   */
  async adoptLiveAgents(targetCtx = this.ctx, source = 'startup-scan') {
    const summary = { scanned: 0, adopted: 0, skipped: 0, failed: 0, unavailable: false };
    if (this.disposed) return summary;
    const agents = readService(targetCtx ?? this.ctx, 'agents');
    if (agents === null || typeof agents.list !== 'function') {
      summary.unavailable = true;
      return summary;
    }
    let listed;
    try {
      listed = agents.list();
    } catch (error) {
      this._recordError('agents.list', error);
      summary.unavailable = true;
      return summary;
    }
    const items = Array.isArray(listed)
      ? listed
      : (listed !== null && typeof listed === 'object' && typeof listed[Symbol.iterator] === 'function' ? [...listed] : []);
    for (const agent of items) {
      if (this.disposed) break;
      if (!isRecord(agent)) continue;
      const sessionId = trimOr(agent.session?.id, trimOr(agent.id, ''));
      if (sessionId === '') continue;
      summary.scanned += 1;
      const already = this.sessions.has(sessionId);
      try {
        const result = await this.onAgentCreated({ agent });
        if (result === null) summary.skipped += 1;
        else if (already) summary.skipped += 1;
        else summary.adopted += 1;
      } catch (error) {
        summary.failed += 1;
        this._recordError(source.endsWith('scan') ? 'startup.scan' : 'agents.adopt', error);
      }
    }
    return summary;
  }

  /** session/event 收到无 state 的会话时，经 ctx.get('agents').get(sessionId) 异步补挂（catch 记录）。 */
  _scheduleSessionBackfill(session) {
    if (this.disposed) return null;
    const sessionId = trimOr(session?.id, '');
    if (sessionId === '') return null;
    const inflight = this._adopting.get(sessionId);
    if (inflight) return inflight;
    const pending = this._backfillTasks.get(sessionId);
    if (pending) return pending;
    const agents = readService(this.ctx, 'agents');
    if (agents === null || typeof agents.get !== 'function') return null;
    let agent;
    try {
      agent = agents.get(sessionId);
    } catch (error) {
      this._recordError('backfill.agents.get', error);
      return null;
    }
    if (!isRecord(agent) || !isRecord(agent.session)) return null;
    let task;
    let started;
    try {
      started = this.onAgentCreated({ agent });
    } catch (error) {
      this._recordError('session/event.backfill', error);
      return null;
    }
    task = Promise.resolve(started)
      .catch((error) => {
        this._recordError('session/event.backfill', error);
        return null;
      })
      .finally(() => {
        if (this._backfillTasks.get(sessionId) === task) this._backfillTasks.delete(sessionId);
      });
    this._backfillTasks.set(sessionId, task);
    return task;
  }

  /** 串行同步该会话标题（防抖/防循环：同名跳过由 SessionTitleSync 读当前标题判断）。 */
  _syncTitleState(state, reason) {
    if (!state || state.released || state.aborted) return Promise.resolve(null);
    const run = async () => {
      if (state.released || state.aborted) return null;
      const result = await this.titleSync.syncArchiveTitle(state.archiveId, { sessionId: state.sessionId, reason });
      state.lastTitleSync = result;
      return result;
    };
    const next = state.titleSyncQueue.then(run, run);
    state.titleSyncQueue = next.catch(() => {});
    return next;
  }

  /** 等待某会话（或全部会话）已排队的标题同步完成。 */
  async flushTitleSync(sessionId) {
    const ids = isNonEmptyText(sessionId) ? [sessionId.trim()] : [...this.sessions.keys()];
    for (const id of ids) {
      const state = this.sessions.get(id);
      if (!state) continue;
      await state.titleSyncQueue.catch(() => {});
    }
    if (isNonEmptyText(sessionId)) {
      const state = this.sessions.get(sessionId.trim());
      return state?.lastTitleSync ? structuredClone(state.lastTitleSync) : null;
    }
    return [...this.sessions.keys()].map((id) => {
      const state = this.sessions.get(id);
      return state?.lastTitleSync ? structuredClone(state.lastTitleSync) : null;
    });
  }

  /** 该 sessionId 是否已记录在某档案的绑定文件里（恢复场景判定；只读，不写盘）。 */
  _isSessionRecordedInBinding(archiveId, sessionId) {
    let binding;
    try {
      binding = readBinding(this.store, archiveId, this.io);
    } catch (error) {
      // 只读恢复判定失败时记录诊断（不静默吞掉损坏的绑定文件）。
      this._recordError('binding.read', error);
      return false;
    }
    if (binding === null) return false;
    return binding.activeSessionId === sessionId || binding.boundSessionIds.includes(sessionId);
  }

  /** 回滚本次 agent/created 期间的绑定变更：新建的绑定文件删除；恢复激活的恢复为释放态。 */
  _rollbackBinding(state, binding) {
    try {
      if (binding !== null && binding.created === true) {
        const remove = () => {
          try {
            if (binding.path && this.io.existsSync(binding.path)) this.io.rmSync(binding.path, { force: true });
          } catch (error) { this._recordError('rollback.removeBinding', error); }
        };
        if (typeof this.store.withArchiveLockSync === 'function') {
          try {
            this.store.withArchiveLockSync(state.archiveId, {
              ownerSessionId: `rollback:${state.sessionId}`, leaseSeconds: 10,
            }, remove);
          } catch (lockError) {
            this._recordError('rollback.lock', lockError);
            remove();
          }
        } else {
          remove();
        }
        return;
      }
      if (binding !== null && binding.changed === true) {
        releaseSession({
          store: this.store, archiveId: state.archiveId, sessionId: state.sessionId,
          io: this.io, nowIso: this.nowIso, ownerSessionId: `rollback:${state.sessionId}`,
        });
      }
    } catch (error) { this._recordError('rollback', error); }
  }

  onAgentDisposed(payload) {
    const agent = isRecord(payload) ? payload.agent : payload;
    const sessionId = trimOr(agent?.session?.id, trimOr(agent?.id, ''));
    if (sessionId === '') return null;
    const state = this.sessions.get(sessionId);
    if (!state) return null;
    // 只释放与当前状态同一 agent/session 的绑定（防止陈旧 disposed 干扰新 agent/新实例）。
    const sameRef = state.agent === agent || state.session === agent?.session;
    if (!sameRef) {
      // 兼容宿主只传精简 payload（无 session 引用、仅 id）：按 id 匹配；带不同 session 对象视为新实例。
      if (isRecord(agent?.session) || agent?.id === undefined || trimOr(agent.id, '') !== state.agentId) return null;
    }
    const teardown = this._teardownState(state, `dispose:${sessionId}`);
    return {
      released: true,
      sessionId,
      archiveId: state.archiveId,
      ...(teardown.releaseError === null ? {} : { releaseError: teardown.releaseError }),
    };
  }

  _abortState(state, reason) {
    state.released = true;
    if (!state.aborted) {
      state.aborted = true;
      state.abortReason = reason;
      try { state.abortController.abort(new Error(reason)); } catch (error) { this._recordError('state.abort', error); }
    }
  }

  /** 统一拆除一个 agent 状态：取消在飞任务 → 清理 hooks → 释放绑定 → 从 sessions Map 删除。幂等。 */
  _teardownState(state, ownerSessionId) {
    state.released = true;
    this._abortState(state, ownerSessionId);
    // agent 释放/销毁/桥卸载：解除替身武装（失败只记诊断，不阻断拆除）。
    this._disarmUsher(state, 'agent-disposed');
    this._cleanupStateHooks(state);
    if (state.scopeTornDown) {
      return { releaseError: state.releaseError ?? null };
    }
    state.scopeTornDown = true;
    let releaseError = null;
    try {
      releaseSession({
        store: this.store, archiveId: state.archiveId, sessionId: state.sessionId,
        io: this.io, nowIso: this.nowIso, ownerSessionId,
      });
    } catch (error) {
      releaseError = error instanceof Error ? error.message : String(error);
      state.releaseError = releaseError;
      this._recordError('releaseSession', error);
    }
    if (this.sessions.get(state.sessionId) === state) this.sessions.delete(state.sessionId);
    // 释放对 agent/session/内容缓存的强引用，避免已 disposed 的 agent 被桥长期持有。
    state.agent = null;
    state.session = null;
    state.turnDraft = null;
    state.openTurn = null;
    state.stableText = '';
    state.contextText = '';
    state.promptContextText = '';
    state.idleOutboxText = '';
    state.lastIdleOutbox = null;
    state.turnSnapshot = null;
    state.preparedWorldSection = null;
    state.lastWorldLine = null;
    state.pendingCommit = null;
    state.lastCommit = null;
    state.lastCommitError = null;
    state.lastRefreshError = null;
    state.lastSkippedTurn = null;
    state.lastMemoryWrite = null;
    state.lastMemoryRecall = null;
    state.lastTitleSync = null;
    state.lastUsher = null;
    state.lastSleepGate = null;
    state.lastSleepWake = null;
    state.sleepWakeAppliedKeys = [];
    state.toolsRegistered = false;
    state.toolRegisteredCall = false;
    state.toolVisibleInScope = false;
    state.visibleToolNames = [];
    state.availableToolSchemas = [];
    state.toolNames = [];
    state.toolGaps = [];
    state.gaps = [];
    return { releaseError };
  }

  _cleanupAll() {
    if (this.disposed) return;
    this.disposed = true;
    for (const state of [...this.sessions.values()]) {
      try {
        this._teardownState(state, `bridge-dispose:${state.sessionId}`);
      } catch (error) {
        this._recordError('dispose.state', error);
      }
    }
    this.sessions.clear();
    this._adopting.clear();
    this._backfillTasks.clear();
    for (const disposer of this.disposers.splice(0).reverse()) {
      try { disposer(); } catch (error) { this._recordError('dispose.listener', error); }
    }
    this.registered = false;
  }

  dispose() {
    this._cleanupAll();
    if (this.ctxEffectDisposer !== null) {
      const disposer = this.ctxEffectDisposer;
      this.ctxEffectDisposer = null;
      try { disposer(); } catch (error) { this._recordError('dispose.ctx.effect', error); }
    }
    return { disposed: true, errors: [...this.errors] };
  }

  // ── agent 作用域注册 ───────────────────────────────────────────────────────

  _registerAgentHooks(state, agent) {
    const agentCtx = agent?.ctx;
    if (!agentCtx || typeof agentCtx.on !== 'function') {
      throw new XinyunError('LOOP_BRIDGE_UNAVAILABLE', '宿主 agent 未提供 agent.ctx.on（无法注册 agent/pre-step）', {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId,
      });
    }
    // 经 agentCtx.get('systemPrompt') 读取：返回值仍绑定 agentCtx 的 scope（traceable useSite），
    // section/context 注册归属该 agent 作用域；直接读 agentCtx.systemPrompt 在 Cordis 下需 inject 会抛错。
    const sys = readService(agentCtx, 'systemPrompt');
    if (!sys || typeof sys.section !== 'function' || typeof sys.context !== 'function') {
      throw new XinyunError('LOOP_BRIDGE_UNAVAILABLE', '宿主 agent.ctx 未提供 systemPrompt.section/context', {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId,
      });
    }

    const own = [];
    try {
      // 稳定层：text 每次装配只返回缓存字符串（不做 I/O / 不读聊天记录）。
      const dSection = sys.section({
        name: LOOP_STABLE_SECTION_NAME,
        order: LOOP_STABLE_ORDER,
        interpolate: false,
        text: () => state.stableText,
      });
      if (asDisposer(dSection) !== null) own.push(asDisposer(dSection));

      // 状态层：text 只读本轮/最近准备的状态快照字符串（不做 I/O）。
      const dContext = sys.context({
        name: LOOP_STATE_CONTEXT_NAME,
        order: LOOP_STATE_ORDER,
        text: () => state.contextText,
      });
      if (asDisposer(dContext) !== null) own.push(asDisposer(dContext));

      // agent/pre-step：校验绑定/快照、必要时准备本轮材料；不改写历史消息，原样 next()。
      // 宿主 waterfall 语义：业务错误（XinyunError）保持可见抛出，不静默吞掉。
      const dPreStep = asDisposer(agentCtx.on('agent/pre-step', (payload, next) => this._onPreStep(state, payload, next)));
      if (dPreStep !== null) own.push(dPreStep);
    } catch (error) {
      for (const disposer of own.reverse()) { try { disposer(); } catch (cleanupError) { this._recordError('agent.hook.cleanup', cleanupError); } }
      throw error;
    }
    state.disposers = own;

    if (typeof agentCtx.effect === 'function') {
      // 按宿主约定：在 agent.ctx.effect 内托管清理，插件自身也保留 disposer（卸载/销毁任一先到即清理）。
      // 若 agent 作用域被单独销毁（未发 agent/disposed），也从桥 sessions Map 摘除并释放绑定。
      const effectDisposer = asDisposer(agentCtx.effect(() => () => {
        this._cleanupOwn(state);
        if (!state.scopeTornDown) {
          try {
            this._teardownState(state, `scope-dispose:${state.sessionId}`);
          } catch (error) {
            this._recordError('scope.dispose', error);
          }
        }
      }, 'xinyun-role.loop-bridge'));
      if (effectDisposer !== null) state.effectDisposer = effectDisposer;
    }
  }

  _recordToolGap(state, gap) {
    if (typeof gap !== 'string' || gap === '') return;
    if (!state.toolGaps.includes(gap)) state.toolGaps = [...state.toolGaps, gap];
    if (!state.gaps.includes(gap)) state.gaps = [...state.gaps, gap];
  }

  _clearToolGaps(state) {
    const old = Array.isArray(state.toolGaps) ? state.toolGaps : [];
    if (old.length > 0) {
      const remaining = [...state.gaps];
      for (const gap of old) {
        const index = remaining.indexOf(gap);
        if (index >= 0) remaining.splice(index, 1);
      }
      state.gaps = remaining;
    }
    state.toolGaps = [];
  }

  /**
   * 解析某个 context 上的 tools 句柄。优先直接属性（Cordis 下绑定到该 context 的
   * scope，tools.register 的作用域由调用 context 决定）；直接属性因未 inject 抛错时，
   * 不退回 ctx.get('tools')（那可能绑定到插件/全局作用域），而是交给 inject 路径。
   * 仅在 context 为注入子 context 或直接属性不存在（极简假宿主）时兼容 get。
   */
  _resolveToolsHandle(targetCtx, options = {}) {
    if (targetCtx === null || targetCtx === undefined) return { tools: null, via: null, directError: null };
    let directError = null;
    try {
      const direct = targetCtx.tools;
      if (direct !== null && direct !== undefined && typeof direct.register === 'function') {
        return { tools: direct, via: 'property', directError: null };
      }
    } catch (error) {
      directError = error;
    }
    if (options.viaInject === true || options.deferred === true || directError === null) {
      const service = readService(targetCtx, 'tools');
      if (service !== null && typeof service.register === 'function') {
        return { tools: service, via: 'get', directError };
      }
    }
    return { tools: null, via: null, directError };
  }

  /** 把 tools.schemas(agent) 的可见工具脱敏成可给空闲候选用的描述清单（不存 parameters 对象/默认值）。 */
  _sanitizeVisibleToolSchemas(list) {
    const out = [];
    const seen = new Set();
    for (const item of list) {
      if (!isRecord(item) || typeof item.name !== 'string') continue;
      const name = item.name.trim();
      if (!isSafeToolName(name) || seen.has(name)) continue;
      seen.add(name);
      out.push({
        name,
        description: sanitizeIdleText(typeof item.description === 'string' ? item.description : '', 200),
        hasParameters: item.parameters !== undefined || item.hasParameters === true,
      });
    }
    return out;
  }

  /** 用 DSH tools 服务核对角色工具是否真的进入该 agent 的可见工具集（只读）；同时记录全部可见工具的脱敏描述。
   *  DSH 0.3.0-rc.3+ 的 ToolsService 提供 getAll(scope)；旧版提供 schemas(scope)。优先 getAll，旧版回退 schemas。 */
  _verifyRoleToolsVisibility(tools, agent, expectedNames) {
    const scope = agent ?? null;
    const gaps = [];
    let schemaNames = null;
    let getNames = null;
    let availableToolSchemas = [];
    const listMethod = tools !== null && typeof tools.getAll === 'function'
      ? 'getAll'
      : (tools !== null && typeof tools.schemas === 'function' ? 'schemas' : null);
    if (listMethod !== null) {
      try {
        const list = tools[listMethod](scope);
        if (Array.isArray(list)) {
          const names = [];
          for (const item of list) {
            if (item !== null && typeof item === 'object' && typeof item.name === 'string') names.push(item.name);
          }
          schemaNames = names;
          availableToolSchemas = this._sanitizeVisibleToolSchemas(list);
        } else {
          gaps.push(`tools.${listMethod}(agent) 未返回数组：无法核对 agent 可见工具`);
        }
      } catch (error) {
        gaps.push(`tools.${listMethod}(agent) 校验失败：${error instanceof Error ? error.message : String(error)}`);
      }
    } else {
      gaps.push('tools 服务缺少 getAll(agent)/schemas(agent)：无法核对 agent 可见工具');
    }
    if (tools !== null && typeof tools.get === 'function') {
      getNames = [];
      for (const name of expectedNames) {
        try {
          const definition = tools.get(name, scope);
          if (definition !== undefined && definition !== null) getNames.push(name);
        } catch { /* 校验失败按不可见处理 */ }
      }
    } else {
      gaps.push('tools 服务缺少 get(name, agent)：无法核对 agent 可见工具');
    }
    const visibleToolNames = schemaNames !== null ? [...new Set(schemaNames)] : [...new Set(getNames ?? [])];
    const missing = expectedNames.filter((name) => !visibleToolNames.includes(name));
    if (getNames !== null) {
      for (const name of expectedNames) {
        if (!getNames.includes(name) && !missing.includes(name)) missing.push(name);
      }
    }
    const visibleOk = schemaNames !== null && getNames !== null && missing.length === 0;
    if (missing.length > 0) {
      gaps.push(`角色工具注册后不在 agent 可见工具集：缺 ${missing.join(', ')}（visible=${visibleToolNames.length > 0 ? visibleToolNames.join(',') : '(none)'}）`);
    }
    return {
      visibleOk,
      visibleToolNames,
      availableToolSchemas: visibleOk ? availableToolSchemas : [],
      missing,
      gaps,
    };
  }

  /** 归档用户消息里的图片/文件；返回 shortId -> 绝对路径，供占位文本附路径。 */
  _archiveAttachmentsForMessage(state, message) {
    const content = Array.isArray(message?.content) ? message.content : [];
    const hasBlocks = content.some((block) => isRecord(block) && (block.type === 'image' || block.type === 'file'));
    if (!hasBlocks) return new Map();
    try {
      const result = archiveAttachmentBlocks({
        runtimeDir: state.runtimeDir,
        content,
        attachments: readService(this.ctx, 'attachments'),
        at: this._nowSeconds(),
        messageId: isNonEmptyText(message?.id) ? message.id.trim() : null,
        turn: state.openTurn,
        io: this.io,
      });
      return result.paths instanceof Map ? result.paths : new Map();
    } catch (error) {
      this._recordError('attachments.archive', error);
      return new Map();
    }
  }

  /** 清理超过保留窗口的附件副本（只删副本，保留索引与路径）。 */
  _pruneAttachments(state) {
    if (!isRecord(state) || !isNonEmptyText(state.runtimeDir)) return;
    let nowSeconds;
    try {
      nowSeconds = this._nowSeconds();
    } catch {
      nowSeconds = Math.floor(Date.now() / 1000);
    }
    try {
      pruneArchiveAttachments({
        runtimeDir: state.runtimeDir,
        nowSeconds,
        retentionDays: this.attachmentRetentionDays,
        io: this.io,
      });
    } catch (error) {
      this._recordError('attachments.prune', error);
    }
  }

  /** 有附件时才动态注册读取工具；没有附件的普通会话仍然只有七件角色工具。 */
  _ensureAttachmentTool(state) {
    if (state.attachmentToolRegistered === true || this.disposed || state.aborted || state.released || state.hooksCleaned) return false;
    const agent = state.agent;
    if (!agent) return false;
    let tools = null;
    try {
      tools = this._resolveToolsHandle(agent.ctx, {}).tools;
    } catch {
      tools = null;
    }
    if (tools === null) return false;
    try {
      const definition = createAttachmentToolDefinition({ runtimeDir: state.runtimeDir, ctx: this.ctx, io: this.io });
      const disposer = asDisposer(tools.register(definition));
      if (disposer === null) return false;
      state.disposers.push(disposer);
      state.attachmentToolRegistered = true;
      if (Array.isArray(state.toolNames) && !state.toolNames.includes(TOOL_ATTACHMENT_READ)) {
        state.toolNames = [...state.toolNames, TOOL_ATTACHMENT_READ];
      }
      if (Array.isArray(state.visibleToolNames) && !state.visibleToolNames.includes(TOOL_ATTACHMENT_READ)) {
        state.visibleToolNames = [...state.visibleToolNames, TOOL_ATTACHMENT_READ];
      }
      return true;
    } catch (error) {
      this._recordError('tools.attachment', error);
      return false;
    }
  }

  /**
   * 在 agent 作用域注册七件固定角色工具，并用 tools.get(name, agent) / tools.schemas(agent)
   * 校验其确实对该 agent 可见。优先 agent.ctx.tools（直接属性，scope 绑定到 agent）；
   * 未 inject 抛错时经 agent.ctx.inject(['tools'], childCtx => childCtx.tools.register(...))。
   * 注册返回 disposer 但可见性校验失败时：记 gap、回滚注册、尝试 inject 正确作用域，
   * 仍失败则保持 toolsRegistered=false（绝不只报 toolsRegistered:true）。绝不抛断 agent/created。
   */
  _registerRoleTools(state, agent, options = {}) {
    if (this.disposed || state.aborted || state.released) return false;
    if (state.toolsRegistered === true) return true;
    state.availableToolSchemas = [];
    const agentCtx = agent?.ctx;
    const lookupCtx = options.ctx ?? agentCtx;
    const resolved = this._resolveToolsHandle(lookupCtx, options);
    const tools = resolved.tools;
    if (tools === null) {
      if (options.deferred === true || options.viaInject === true) return false;
      const gap = 'tools 服务缺席（agent.ctx.tools / agent.ctx.get("tools").register 不可用）：角色七件工具未注册；提示词保持 toolsEnabled:false';
      this._recordToolGap(state, gap);
      state.toolsRegistered = false;
      state.toolRegisteredCall = false;
      state.toolVisibleInScope = false;
      state.availableToolSchemas = [];
      // 服务晚到 / 需要 Cordis inject：按 agent.ctx.inject(['tools']) 等待 tools 出现。
      this._watchRoleToolsReady(state, agent);
      return state.toolsRegistered === true;
    }
    let definitions;
    try {
      definitions = createRoleToolDefinitions({
        store: this.store,
        archiveId: state.archiveId,
        sessionId: state.sessionId,
        runtimeDir: state.runtimeDir,
        dataDir: this.dataDir,
        io: this.io,
        ctx: this.ctx,
        titleSync: this.titleSync,
        nowSeconds: () => this._nowSeconds(),
        nowIso: this.nowIso,
        onTitleSync: (result) => { state.lastTitleSync = result; },
        getBoundState: () => state,
      });
      if (this.migrationAdmin !== null && this._isMigrationActive(state)) {
        definitions = [
          ...definitions,
          ...createMigrationToolDefinitions({
            archiveId: state.archiveId,
            admin: this.migrationAdmin,
            getBoundState: () => state,
          }),
        ];
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this._recordToolGap(state, `角色工具定义构造失败：${message}`);
      state.toolsRegistered = false;
      state.toolRegisteredCall = false;
      state.toolVisibleInScope = false;
      state.availableToolSchemas = [];
      this._recordError('tools.define', error);
      return false;
    }
    const expectedNames = definitions.map((definition) => definition.name);
    const own = [];
    const rollback = () => {
      for (const disposer of own.splice(0).reverse()) {
        try { disposer(); } catch (error) { this._recordError('tools.rollback', error); }
      }
    };
    for (const definition of definitions) {
      let rawDisposer;
      try {
        rawDisposer = tools.register(definition);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this._recordToolGap(state, `注册角色工具 ${definition.name} 失败：${message}`);
        this._recordError('tools.register', error);
        rollback();
        state.toolsRegistered = false;
        state.toolRegisteredCall = false;
        state.toolVisibleInScope = false;
        state.visibleToolNames = [];
        state.availableToolSchemas = [];
        state.toolNames = [];
        return false;
      }
      const disposer = asDisposer(rawDisposer);
      if (disposer === null) {
        this._recordToolGap(state, `tools.register(${definition.name}) 未返回 disposer：无法保证卸载清理`);
        rollback();
        state.toolsRegistered = false;
        state.toolRegisteredCall = false;
        state.toolVisibleInScope = false;
        state.visibleToolNames = [];
        state.availableToolSchemas = [];
        state.toolNames = [];
        return false;
      }
      own.push(disposer);
    }
    // register 调用都成功返回 disposer；但必须核对 agent scope 的可见视图，不能只信调用没抛错。
    const verification = this._verifyRoleToolsVisibility(tools, agent, expectedNames);
    state.toolRegisteredCall = true;
    state.toolVisibleInScope = verification.visibleOk;
    state.visibleToolNames = [...verification.visibleToolNames];
    state.availableToolSchemas = verification.visibleOk
      ? verification.availableToolSchemas.map((item) => ({ ...item }))
      : [];
    if (!verification.visibleOk) {
      for (const gap of verification.gaps) this._recordToolGap(state, gap);
      rollback();
      state.toolsRegistered = false;
      state.availableToolSchemas = [];
      state.toolNames = [];
      // 记录已尝试错误作用域后，若尚未通过 inject 尝试，则走正确注入子 context 再试一次。
      if (options.viaInject !== true && options.deferred !== true && state.toolsRetryViaInject !== true
        && typeof agentCtx?.inject === 'function') {
        state.toolsRetryViaInject = true;
        const installed = this._watchRoleToolsReady(state, agent, { force: true });
        if (installed && state.toolsRegistered === true) return true;
      }
      return false;
    }
    for (const disposer of own) state.disposers.push(disposer);
    this._clearToolGaps(state);
    state.toolsRegistered = true;
    state.toolRegisteredCall = true;
    state.toolVisibleInScope = true;
    state.toolNames = [...expectedNames];
    // 档案里已经有附件时，补上读取工具；普通无附件会话仍只有七件角色工具。
    if (hasArchiveAttachments(state.runtimeDir, this.io)) this._ensureAttachmentTool(state);
    return true;
  }

  /** 等待 agent 作用域 tools 服务就绪（Cordis inject）：用 childCtx.tools 注册角色工具并刷新 prompt；卸载/销毁清理。 */
  _watchRoleToolsReady(state, agent, options = {}) {
    if (this.disposed || state.aborted || state.released || state.hooksCleaned) return false;
    if (state.toolsWatchInstalled && options.force !== true) return false;
    const agentCtx = agent?.ctx;
    if (!agentCtx || typeof agentCtx.inject !== 'function') return false;
    state.toolsWatchInstalled = true;

    const onReady = (targetCtx) => {
      if (this.disposed || state.aborted || state.released || state.hooksCleaned || state.toolsRegistered) return () => {};
      const before = state.disposers.length;
      const registered = this._registerRoleTools(state, agent, { ctx: targetCtx, deferred: true, viaInject: true });
      if (!registered) return () => {};
      const added = state.disposers.slice(before);
      const cleanup = () => {
        for (const disposer of added.splice(0).reverse()) {
          const index = state.disposers.indexOf(disposer);
          if (index < 0) continue;
          state.disposers.splice(index, 1);
          try { disposer(); } catch (error) { this._recordError('tools.dispose', error); }
        }
        if (state.toolsRegistered === true) {
          state.toolsRegistered = false;
          state.toolRegisteredCall = false;
          state.toolVisibleInScope = false;
          state.visibleToolNames = [];
          state.availableToolSchemas = [];
          state.toolNames = [];
        }
      };
      // 工具真正注册成功后切到带工具说明的提示词；失败只记诊断不抛。
      Promise.resolve()
        .then(async () => {
          if (this.disposed || state.aborted || state.released || state.hooksCleaned) return;
          try {
            await this._prepareMaterials(state, { firstRound: true, reason: 'tools-ready', toolsEnabled: true });
          } catch (error) {
            this._recordError('tools.prepareMaterials', error);
          }
        });
      return cleanup;
    };

    try {
      const scope = agentCtx.inject(['tools'], (childCtx) => {
        if (this.disposed || state.aborted || state.released || state.hooksCleaned) return;
        const targetCtx = childCtx ?? agentCtx;
        const effectHost = targetCtx && typeof targetCtx.effect === 'function'
          ? targetCtx
          : (typeof agentCtx.effect === 'function' ? agentCtx : null);
        if (effectHost !== null) {
          try {
            effectHost.effect(() => onReady(targetCtx), 'xinyun-role.role-tools');
          } catch (error) {
            this._recordError('tools.inject.effect', error);
          }
        } else {
          onReady(targetCtx);
        }
      });
      const disposer = asDisposer(scope);
      if (disposer !== null) state.disposers.push(disposer);
      return state.toolsRegistered === true;
    } catch (error) {
      this._recordError('tools.inject', error);
      return false;
    }
  }

  _cleanupOwn(state) {
    if (state.ownCleaned === true) return;
    state.ownCleaned = true;
    for (const disposer of state.disposers.splice(0).reverse()) {
      try { disposer(); } catch (error) { this._recordError('agent.disposer', error); }
    }
    state.availableToolSchemas = [];
  }

  _cleanupStateHooks(state) {
    if (state.hooksCleaned === true) return;
    state.hooksCleaned = true;
    this._cleanupOwn(state);
    if (typeof state.effectDisposer === 'function') {
      const disposer = state.effectDisposer;
      state.effectDisposer = null;
      try { disposer(); } catch (error) { this._recordError('agent.effect.dispose', error); }
    }
  }

  // ── 校验与材料准备 ─────────────────────────────────────────────────────────

  _assertBindingActive(state) {
    const binding = readBinding(this.store, state.archiveId, this.io);
    if (binding === null || binding.activeSessionId !== state.sessionId) {
      throw new XinyunError('SESSION_BINDING_INVALID', `会话 ${state.sessionId} 对档案 ${state.archiveId} 的绑定已失效（active=${binding === null ? 'null' : String(binding.activeSessionId)}）`, {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId,
        detail: { activeSessionId: binding?.activeSessionId ?? null },
        fix: '重新创建/恢复该档案的 xinyun-role 会话',
      });
    }
    return binding;
  }

  _isMigrationActive(state) {
    try {
      const manifest = this.store.readManifest(state.archiveId, state.runtimeDir);
      return manifest?.state?.migration?.active === true;
    } catch {
      return false;
    }
  }

  async _assertSnapshot(state) {
    const manifest = this.store.readManifest(state.archiveId, state.runtimeDir);
    if (manifest.state.sealed !== true) {
      // 白板迁移：尚未封存，还没有普通 snapshot；迁移期不跑普通提示词，也不做 snapshot 回填。
      if (manifest.state.migration?.active === true) return null;
      throw new XinyunError('ARCHIVE_NOT_SEALED', `档案 ${state.archiveId} 尚未封存（manifest.sealed≠true）`, {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId,
      });
    }
    const paths = xinyunPaths(state.runtimeDir);
    let snapshot;
    try {
      snapshot = readJsonFile(paths.snapshotPath, this.io);
    } catch (error) {
      throw new XinyunError('SNAPSHOT_BROKEN', `断面 JSON 损坏（${paths.snapshotPath}）：${error instanceof Error ? error.message : String(error)}`, {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId, detail: { path: paths.snapshotPath }, cause: error,
      });
    }
    if (snapshot === null) {
      throw new XinyunError('SNAPSHOT_INCOMPLETE', '断面不存在（snapshot.json）', {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId, detail: { path: paths.snapshotPath },
      });
    }
    if (!isRecord(snapshot)) {
      throw new XinyunError('SNAPSHOT_BROKEN', '断面不是 JSON 对象', {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId, detail: { path: paths.snapshotPath },
      });
    }
    if (typeof snapshot.schema === 'string' && snapshot.schema !== 'snapshot/1') {
      throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `断面 schema 不支持：${snapshot.schema}（期望 snapshot/1）`, {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId, detail: { path: paths.snapshotPath, schema: snapshot.schema },
      });
    }
    if (!Number.isInteger(snapshot.turn) || snapshot.turn < 0) {
      throw new XinyunError('SNAPSHOT_BROKEN', '断面 turn 必须是非负整数', {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId, detail: { path: paths.snapshotPath, turn: snapshot.turn },
      });
    }
    try {
      const initSnapshot = loadSync('./init-snapshot.js');
      const alreadyComplete = initSnapshot.snapshotCompletionOf(snapshot).complete === true;
      if (!alreadyComplete) {
        const runBackfill = () => {
          if (state.snapshotBackfillPromise === undefined) {
            state.snapshotBackfillPromise = this.store.withArchiveLock(state.archiveId, { ownerSessionId: 'loop-bridge:snapshot-backfill' }, () => initSnapshot.ensureSnapshotCompleteLocked({
              runtimeDir: state.runtimeDir,
              dataDir: this.dataDir,
              nowSeconds: this._nowSeconds(),
              io: this.io,
            })).finally(() => { state.snapshotBackfillPromise = undefined; });
          }
          return state.snapshotBackfillPromise;
        };
        const completion = await runBackfill();
        if (completion?.ok === true && completion.changed === true) {
          snapshot = readJsonFile(paths.snapshotPath, this.io);
        }
      }
    } catch (error) {
      throw new XinyunError('SNAPSHOT_BACKFILL_FAILED', `旧档案断面自动补全失败（${paths.snapshotPath}）：${error instanceof Error ? error.message : String(error)}`, {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId, retryable: false,
        detail: { path: paths.snapshotPath }, cause: error,
      });
    }
    return snapshot;
  }

  async _prepareMaterials(state, { firstRound, reason, toolsEnabled, queryText = '', currentTurn = null }) {
    if (state.aborted) {
      throw new XinyunError('LOOP_BRIDGE_DISPOSED', '会话已释放，取消材料准备', {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId, retryable: false,
      });
    }
    if (this._isMigrationActive(state)) {
      const guide = buildMigrationGuide(this.dataDir);
      const manifest = this.store.readManifest(state.archiveId, state.runtimeDir);
      state.stableText = guide;
      state.stableHash = `sha256:${sha256Hex(guide)}`;
      state.promptContextText = '';
      state.contextText = '';
      state.gaps = [];
      state.materialsReady = true;
      state.preparedArchiveRevision = manifest?.state?.revision ?? null;
      state.preparedQueryText = typeof queryText === 'string' ? queryText : '';
      state.lastLogBlock = { chars: 0, hasLog: false, source: 'migration' };
      state.preparedWorldSection = null;
      state.materialPreparations += 1;
      return;
    }
    const snapshot = await this._assertSnapshot(state);
    // 构建提示词前按当前时刻刷新世界行（唯一源 snapshot.world.section）；失败只记诊断、不阻断。
    const nowSeconds = this._nowSeconds();
    try {
      state.lastWorldLine = loadSync('./world-line.js').refreshWorldLine({
        runtimeDir: state.runtimeDir, dataDir: this.dataDir, nowSeconds, io: this.io,
      });
      state.preparedWorldSection = state.lastWorldLine?.ok === true ? state.lastWorldLine.section : null;
    } catch (error) {
      state.lastWorldLine = { ok: false, reason: error instanceof Error ? error.message : String(error) };
      state.preparedWorldSection = null;
    }
    // 按各自生命周期折叠历史：当前时段原文 / topic-store 块头 / 7 天窗口外折叠提示。
    // 这段历史只来自插件自己的 chat-log + topic-store，不来自 DSH session。
    const logGaps = [];
    let logBlock = null;
    let logSource = 'none';
    const beforeTurn = Number.isInteger(currentTurn)
      ? currentTurn
      : (Number.isInteger(state.openTurn) ? state.openTurn : null);
    try {
      // 优先用 DSH session log 的派生镜像；它才是原始事实源。
      // DSH Session 的实现字段是 log；测试/旧适配器可能给 events，两者都接受。
      const sessionEvents = Array.isArray(state.session?.log)
        ? state.session.log
        : (Array.isArray(state.session?.events) ? state.session.events : []);
      const manifestForLog = this.store.readManifest(state.archiveId, state.runtimeDir);
      const migrationLogStartTurn = manifestForLog?.state?.migrationLogStartTurn;
      const mirrored = loadSync('./session-mirror.js').buildSessionLogBlock({
        events: sessionEvents,
        beforeTurn,
        ...(Number.isInteger(migrationLogStartTurn) ? { minTurn: migrationLogStartTurn } : {}),
        nowSeconds,
        runtimeDir: state.runtimeDir,
        dataDir: this.dataDir,
        memoryIndexFile: join(state.runtimeDir, 'memory-index.json'),
        expectationChainsFile: join(state.runtimeDir, 'expectation-chains.json'),
        topicStoreFile: join(state.runtimeDir, 'topic-store.json'),
        ...(Number.isInteger(snapshot.turn) ? { turn: snapshot.turn + 1 } : {}),
      });
      if (typeof mirrored === 'string' && mirrored.trim() !== '') {
        logBlock = mirrored;
        logSource = 'dsh-session';
      }
    } catch (error) {
      logGaps.push(`DSH session 镜像失败：${error instanceof Error ? error.message : String(error)}`);
    }
    if (logBlock === null) {
      try {
        // 兼容路径：没有可用 DSH 事件时间戳时，退回插件 chat-log 的已折叠块。
        const actionLabelsBySeg = loadSync('./session-mirror.js').actionLabelsBySegOf(state.runtimeDir);
        logBlock = loadSync('../../../app/dist/adapters/ui-api-prompt-log.js').buildPromptLogBlock({
          nowSeconds,
          chatFile: join(state.runtimeDir, 'chat-log.json'),
          topicStoreFile: join(state.runtimeDir, 'topic-store.json'),
          ...(actionLabelsBySeg === null ? {} : { actionsBySeg: actionLabelsBySeg }),
          ...(Number.isInteger(snapshot.turn) ? { turn: snapshot.turn + 1 } : {}),
          log: (line) => { if (isNonEmptyText(line)) logGaps.push(line.trim()); },
        });
        if (typeof logBlock === 'string' && logBlock.trim() !== '') logSource = 'chat-log-fallback';
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes('[记忆被篡改]')) {
          throw new XinyunError('FILE_CORRUPT', message, {
            stage: 'prompt', archiveId: state.archiveId, sessionId: state.sessionId, retryable: false, cause: error,
          });
        }
        logGaps.push(`折叠历史块生成失败：${message}`);
      }
    }
    let prompt;
    try {
      prompt = await this.buildPrompt({
        runtimeDir: state.runtimeDir,
        dataDir: this.dataDir,
        nowSeconds,
        firstRound: firstRound === true,
        queryText: typeof queryText === 'string' ? queryText : '',
        ...(typeof logBlock === 'string' && logBlock.trim() !== '' ? { logBlock } : {}),
        // 只有角色工具真正按 agent 作用域注册成功才承诺工具；否则保持无工具规则变体（M-5）+ gap。
        toolsEnabled: typeof toolsEnabled === 'boolean' ? toolsEnabled : state.toolsRegistered === true,
      });
    } catch (error) {
      if (state.aborted) {
        throw new XinyunError('LOOP_BRIDGE_DISPOSED', '会话已释放，取消材料准备', {
          stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId, retryable: false, cause: error,
        });
      }
      throw error;
    }
    if (state.aborted) {
      throw new XinyunError('LOOP_BRIDGE_DISPOSED', '会话已释放，取消材料准备', {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId, retryable: false,
      });
    }
    if (!isRecord(prompt) || typeof prompt.stableSystem !== 'string') {
      throw new XinyunError('PROMPT_RENDER_FAILED', 'speech-prompt 未返回 stableSystem', {
        stage: 'prompt', archiveId: state.archiveId, sessionId: state.sessionId,
      });
    }
    state.stableText = prompt.stableSystem;
    state.stableHash = prompt.stableHash ?? null;
    state.promptContextText = typeof prompt.dynamicContext === 'string' ? prompt.dynamicContext : '';
    const idleReading = this._readIdleOutboxMaterial(state);
    state.idleOutboxText = idleReading.text;
    state.contextText = composeContextText(state.promptContextText, state.idleOutboxText);
    const toolGaps = Array.isArray(state.toolGaps) ? state.toolGaps : [];
    const idleGaps = idleReading.gap === null ? [] : [idleReading.gap];
    state.gaps = [...(Array.isArray(prompt.gaps) ? prompt.gaps : []), ...logGaps, ...toolGaps, ...idleGaps];
    state.preparedQueryText = typeof queryText === 'string' ? queryText : '';
    state.lastLogBlock = typeof logBlock === 'string'
      ? { chars: logBlock.length, hasLog: true, source: logSource }
      : { chars: 0, hasLog: false, source: logSource };
    state.materialsReady = true;
    const manifest = this.store.readManifest(state.archiveId, state.runtimeDir);
    state.preparedArchiveRevision = manifest?.state?.revision ?? null;
    state.materialPreparations += 1;
    state.turnSnapshot = {
      firstRound: firstRound === true,
      preparedAt: this.nowIso(),
      stableHash: state.stableHash,
      archiveTurn: snapshot.turn,
      archiveRevision: state.preparedArchiveRevision,
      reason,
    };
    return state.turnSnapshot;
  }

  /**
   * 只读读取空闲主动消息 outbox → 下一轮提示词上下文材料（不写盘、不写会话事件、不抛）。
   * 仅更新内存中的诊断读数 lastIdleOutbox；返回 {text, gap, ...}。
   */
  _readIdleOutboxMaterial(state) {
    let reading;
    try {
      reading = buildIdleOutboxMaterial({ runtimeDir: state.runtimeDir, io: this.io });
    } catch (error) {
      reading = {
        status: 'error',
        text: '',
        count: 0,
        total: 0,
        conservative: false,
        lastTurnAt: null,
        gap: `空闲主动消息 outbox 读取异常（本轮不注入）：${sanitizeIdleText(error instanceof Error ? error.message : String(error), 160)}`,
      };
    }
    state.lastIdleOutbox = {
      status: reading.status,
      count: reading.count,
      total: reading.total,
      conservative: reading.conservative === true,
      lastTurnAt: Number.isFinite(reading.lastTurnAt) ? reading.lastTurnAt : null,
      gap: reading.gap ?? null,
      at: this.nowIso(),
    };
    return {
      ...reading,
      text: isNonEmptyText(reading.text) ? reading.text : '',
      gap: isNonEmptyText(reading.gap) ? reading.gap : null,
    };
  }

  /** 每轮 pre-step 前只读刷新 outbox 材料（空闲唤醒发生在上轮提交之后）；内容不变则 contextText 不变。 */
  _refreshIdleOutboxMaterial(state) {
    const idleReading = this._readIdleOutboxMaterial(state);
    state.idleOutboxText = idleReading.text;
    const nextContext = composeContextText(state.promptContextText, state.idleOutboxText);
    const changed = nextContext !== state.contextText;
    if (changed) state.contextText = nextContext;
    if (idleReading.gap !== null && !state.gaps.includes(idleReading.gap)) {
      state.gaps = [...state.gaps, idleReading.gap];
    }
    return changed;
  }

  // ── agent/pre-step ─────────────────────────────────────────────────────────

  /**
   * 轮末清洗在 DSH surface 层的落点：只保留头部 system/message（稳定身份/状态），
   * 用一条空内容的 user/message 替换掉其余全部旧消息。空 user 消息不提供任何上下文，
   * 只作为 surface 的占位节点；原始事件仍在 session log 中，后续可审计/回放。
   */
  _resetCrossTurnSurface(state) {
    const session = state?.session;
    const nodes = Array.isArray(session?.surface?.nodes) ? [...session.surface.nodes] : [];
    if (nodes.length === 0 || typeof session.append !== 'function' || typeof session.eventAt !== 'function') {
      return false;
    }
    let startIdx = 0;
    try {
      const head = session.eventAt(nodes[0]);
      if (isRecord(head) && head.type === 'system/message') startIdx = 1;
    } catch {
      startIdx = 0;
    }
    if (startIdx >= nodes.length) return false;
    const shadowedSeqs = nodes.slice(startIdx);
    const startSeq = shadowedSeqs[0];
    const endSeq = shadowedSeqs[shadowedSeqs.length - 1];
    try {
      session.append('user/message', {
        id: randomUUID(),
        role: 'user',
        content: [],
        source: { kind: 'xinyun:context-reset' },
      }, {
        surfaceOp: { op: 'replace', startSeq, endSeq },
        sourceEventSeqs: shadowedSeqs,
      });
      state.lastContextReset = {
        ok: true, at: this.nowIso(), shadowed: shadowedSeqs.length,
        startSeq, endSeq,
      };
      return true;
    } catch (error) {
      state.lastContextReset = {
        ok: false, at: this.nowIso(), startSeq, endSeq,
        gap: error instanceof Error ? error.message : String(error),
      };
      this._recordError('context.reset-surface', error);
      return false;
    }
  }

  async _onPreStep(state, payload, next) {
    const payloadAgent = payload?.agent;
    if (payloadAgent !== undefined && payloadAgent !== state.agent
      && payloadAgent?.id !== state.agentId && payloadAgent?.session?.id !== state.sessionId) {
      return next();
    }
    if (state.released || state.aborted) {
      throw new XinyunError('SESSION_BINDING_INVALID', `会话 ${state.sessionId} 已释放，不能再推进轮次`, {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId,
      });
    }
    this._assertBindingActive(state);
    if (this._isMigrationActive(state) || state.migrationTurn === true) {
      // 白板期不是普通回合：不跑 snapshot/后台经历/正常 prompt 重置；让白板对话自然连续。
      // 封存工具就在这一轮里调用，所以 migrationTurn 可能比 manifest 的 active 多活半轮。
      state.migrationTurn = true;
      this._disarmUsher(state, 'migration');
      if (!state.materialsReady) {
        await this._prepareMaterials(state, {
          firstRound: state.committedTurns === 0, reason: 'migration-pre-step',
          queryText: payload && Number.isInteger(payload.step) && payload.step === 1 ? this._currentUserQuery(payload, null) : '',
          currentTurn: payload?.turn ?? null,
        });
      }
      return next();
    }
    await this._assertSnapshot(state);

    // 进入模型前把上一段间隙里真实发生的日记/作息动作补进长期记忆（幂等；失败只记 gap 不阻断）。
    this._recordExperienceMemories(state, 'pre-step');

    // 上一轮提交失败：在下一步准入前重试（可恢复；仍失败则可见抛错）。
    const pending = state.pendingCommit;
    if (pending !== null && pending.status !== 'committed') {
      try {
        await this._enqueue(state, () => this._commitPending(state));
      } catch (error) {
        if (state.aborted) {
          throw new XinyunError('LOOP_BRIDGE_DISPOSED', '会话已释放，取消待提交恢复', {
            stage: 'commit', archiveId: state.archiveId, sessionId: state.sessionId, retryable: false, cause: error,
          });
        }
        throw error instanceof XinyunError
          ? error
          : new XinyunError('TURN_COMMIT_FAILED', `上一轮提交恢复失败：${error instanceof Error ? error.message : String(error)}`, {
            stage: 'commit', retryable: true, archiveId: state.archiveId, sessionId: state.sessionId, cause: error,
          });
      }
    }
    if (state.released || state.aborted) {
      throw new XinyunError('SESSION_BINDING_INVALID', `会话 ${state.sessionId} 已释放，不能再推进轮次`, {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId,
      });
    }

    // 回合间隙替身生命周期 v1：用户下一轮开始（或 sayIdle 的 xinyun-idle 上下文 pre-step）→ 解除武装；
    // 由模型回合结束（turn/end）再武装。失败只记诊断，不阻断本轮。
    this._disarmUsher(state, 'user-turn');

    // 每轮 pre-step 按当前时刻刷新世界行（时段/天气可能已变）；与已装配提示词不同则重新装配材料。
    let preWorld = null;
    try {
      preWorld = loadSync('./world-line.js').refreshWorldLine({
        runtimeDir: state.runtimeDir, dataDir: this.dataDir, nowSeconds: this._nowSeconds(), io: this.io,
      });
      state.lastWorldLine = preWorld;
    } catch (error) {
      preWorld = { ok: false, reason: error instanceof Error ? error.message : String(error) };
      state.lastWorldLine = preWorld;
    }
    const worldChanged = preWorld?.ok === true && (preWorld.section ?? null) !== (state.preparedWorldSection ?? null);
    // 封存后编辑会 bump manifest.state.revision：检测到新 revision 时下一轮重新装配材料（读新档案产物）。
    const currentManifest = this.store.readManifest(state.archiveId, state.runtimeDir);
    const currentRevision = currentManifest?.state?.revision ?? null;
    const queryText = payload && Number.isInteger(payload.step) && payload.step === 1
      ? this._currentUserQuery(payload, null)
      : (state.preparedQueryText ?? '');
    if (!state.materialsReady || state.preparedArchiveRevision !== currentRevision || worldChanged
      || queryText !== (state.preparedQueryText ?? '')) {
      await this._prepareMaterials(state, {
        firstRound: state.committedTurns === 0, reason: 'pre-step', queryText,
        currentTurn: payload?.turn ?? null,
      });
    }
    // 空闲唤醒在上一轮提交后写 outbox：每轮进入模型前只读刷新，作为 systemPrompt.context 只读材料。
    this._refreshIdleOutboxMaterial(state);
    // 不修改、不重写历史/claimed 消息：先让下游给出决定，再只在尾部追加本轮记忆材料消息。
    const decision = await next();
    if (state.released || state.aborted) {
      throw new XinyunError('SESSION_BINDING_INVALID', `会话 ${state.sessionId} 已释放，不能再推进轮次`, {
        stage: 'preflight', archiveId: state.archiveId, sessionId: state.sessionId,
      });
    }
    if (!isRecord(decision) || decision.kind !== 'enter') return decision;
    // 接管上下文生命周期：每轮第一步先把上一轮留在 DSH surface 的非 system 消息清掉，
    // 轮内（后续工具步）继续保留；原始 session log 仍保留作审计，但下一轮模型请求不再携带。
    if (payload && Number.isInteger(payload.step) && payload.step === 1) {
      this._resetCrossTurnSurface(state);
    }
    // 长期记忆不另作为 user 消息硬塞；它由提示词核心按 queryText 在记忆材料里浮现。
    return this._applySleepPromptFallback(state, payload, decision);
  }

  /**
   * 当前步的「最新真实用户消息」：只认 role=user 且 source.kind 为 user/缺省，
   * 排除 xinyun-idle/记忆/工具/运行时上下文。返回 `{text, id}` 或 null。
   */
  _latestRealUserMessage(payload, decision) {
    const pick = (messages) => {
      if (!Array.isArray(messages)) return null;
      let latest = null;
      for (const message of messages) {
        if (!isRecord(message) || message.role !== 'user') continue;
        const kind = message.source?.kind;
        if (kind !== undefined && kind !== null && kind !== 'user') continue;
        const text = userContentTextOf(message.content).trim();
        if (text !== '') {
          latest = {
            text,
            id: isNonEmptyText(message.id) ? message.id.trim() : null,
          };
        }
      }
      return latest;
    };
    const fromPayload = pick(payload?.messages);
    if (fromPayload !== null) return fromPayload;
    return pick(decision?.messages);
  }

  /** 当前步的「最新真实用户话」：只认 role=user 且 source.kind 为 user/缺省，排除 xinyun-idle/记忆/工具/运行时上下文。 */
  _latestRealUserUtterance(payload, decision) {
    return this._latestRealUserMessage(payload, decision)?.text ?? null;
  }

  /** 从现有角色名/档案快照只读解析当前有效名；缺失/未命名/读取失败 ⇒ null + 如实 gap（不硬编码名字）。 */
  _effectiveRoleNameOf(state) {
    try {
      const resolved = typeof this.titleSync?.effectiveNameOf === 'function'
        ? this.titleSync.effectiveNameOf(state.archiveId)
        : null;
      const name = typeof resolved?.effectiveName === 'string' ? resolved.effectiveName.trim() : '';
      if (name !== '' && name !== EMPTY_ROLE_NAME) return { name, gap: null };
      return {
        name: null,
        gap: `SLEEP_GATE_NAME_MISSING：角色当前有效名缺失（${name === '' ? '空' : name}；不硬编码名字）`,
      };
    } catch (error) {
      return {
        name: null,
        gap: `SLEEP_GATE_NAME_READ_FAILED：读取角色当前有效名失败（${sanitizeIdleText(error instanceof Error ? error.message : String(error), 160)}；不硬编码名字）`,
      };
    }
  }

  _safeNowIso() {
    try {
      const value = this.nowIso();
      return typeof value === 'string' ? value : null;
    } catch {
      return null;
    }
  }

  /**
   * P3c/P3d：真实用户言语 → 唤醒能量（只接 asleep，只有言语、无触觉）。
   * - 当前 band 优先用状态 `wakeBand`（asleep 下有效 4–6），否则再用 awareness 读数 band；
   * - 状态 `wakeEnergy`（缺省 0 + gap）与 band4–6 调 `wakeEnergyAfterSpeech`；
   * - 能量变化/跳档时把 `wakeBand=step.band` 与 `wakeEnergy` 原子写回同一 sleep-wake 状态
   *   （普通话语不增 E、不写盘；写失败记 gap 不阻断）；
   * - band6 强制睡眠：言语不唤醒/不跳档/不累积 E/不写盘（只等睡够），记 gap；
   * - 同一消息重复 pre-step 以 message key 幂等跳过，不重复加能量；
   * - 不 reject、不改用户消息/会话事件、不调模型、不新增 timer；失败/坏状态/坏读数 fail-open 记 gap。
   */
  _applySpeechWakeEnergy(state, { payload, message, utterance, now, nameReading }) {
    const gaps = [];
    const outcome = {
      phaseBefore: null,
      bandBefore: null,
      bandAfter: null,
      wakeBandBefore: null,
      wakeBandAfter: null,
      jumped: false,
      jumpedToAwake: false,
      energyBefore: null,
      energyAfter: null,
      energyWritten: false,
      duplicate: false,
      gaps,
    };
    let awareness;
    try {
      awareness = awarenessReadingOfSleepState({
        runtimeDir: state.runtimeDir,
        now,
        ...(this.io === undefined ? {} : { io: this.io }),
      });
    } catch (error) {
      gaps.push(`SLEEP_WAKE_ENERGY_READ_FAILED：觉醒度读数失败（${sanitizeIdleText(error instanceof Error ? error.message : String(error), 160)}）⇒ 本次不累积唤醒能量、不阻断`);
      return outcome;
    }
    const phase = awareness?.inputs?.phase;
    if (typeof phase !== 'string' || phase === '') {
      gaps.push('SLEEP_WAKE_ENERGY_UNDETERMINED：睡眠状态相位不可读（不累积唤醒能量、不猜）');
      return outcome;
    }
    outcome.phaseBefore = phase;
    if (phase !== 'asleep') return outcome;

    const key = this._speechWakeMessageKey(payload, message);
    const seenKeys = Array.isArray(state.sleepWakeAppliedKeys) ? state.sleepWakeAppliedKeys : [];
    if (key !== null && seenKeys.includes(key)) {
      outcome.duplicate = true;
      return outcome;
    }
    let keyApplied = true;
    const rememberKey = () => {
      if (key !== null && keyApplied) {
        state.sleepWakeAppliedKeys = [...seenKeys, key].slice(-64);
      }
    };

    const rawWakeBand = awareness.inputs?.wakeBand;
    const persistedWakeBand = Number.isInteger(rawWakeBand) && rawWakeBand >= 4 && rawWakeBand <= 6
      ? rawWakeBand
      : null;
    outcome.wakeBandBefore = Number.isInteger(rawWakeBand) && rawWakeBand >= 1 && rawWakeBand <= 6
      ? rawWakeBand
      : null;
    const awarenessResolved = awareness.status === 'resolved'
      && isRecord(awareness.reading) && isRecord(awareness.reading.value);
    let band;
    if (persistedWakeBand !== null) {
      band = persistedWakeBand;
    } else if (awarenessResolved) {
      band = awareness.reading.value.band;
    } else {
      const reason = typeof awareness?.reason === 'string' && awareness.reason !== '' ? awareness.reason : '无原因';
      gaps.push(`SLEEP_WAKE_ENERGY_UNDETERMINED：觉醒度读数未定（${sanitizeIdleText(reason, 160)}）且状态无有效 wakeBand(4–6) ⇒ 不猜档位、不累积唤醒能量、不阻断`);
      return outcome;
    }
    if (!Number.isInteger(band) || band < 1 || band > 6) {
      gaps.push('SLEEP_WAKE_ENERGY_BAND_INVALID：觉醒度档位不可用（不猜档位、不累积唤醒能量）');
      return outcome;
    }
    outcome.bandBefore = band;
    if (band <= 3) {
      outcome.bandAfter = band;
      outcome.wakeBandAfter = outcome.wakeBandBefore;
      return outcome;
    }
    if (band === 6) {
      // band6 forced sleep: wait until sleep is enough; speech never accumulates/jumps/writes.
      const heldEnergy = awareness.inputs?.wakeEnergy;
      const held = typeof heldEnergy === 'number' && Number.isFinite(heldEnergy) && heldEnergy >= 0
        ? heldEnergy
        : null;
      outcome.bandAfter = 6;
      outcome.wakeBandAfter = outcome.wakeBandBefore;
      outcome.energyBefore = held;
      outcome.energyAfter = held;
      gaps.push('SLEEP_WAKE_BAND6_FORCED_SLEEP：当前档 6 强制睡眠（只等睡够，言语不唤醒）⇒ 不累积唤醒能量、不跳档、不写盘');
      rememberKey();
      return outcome;
    }

    const rawEnergy = awareness.inputs?.wakeEnergy;
    let currentEnergy = 0;
    if (typeof rawEnergy === 'number' && Number.isFinite(rawEnergy) && rawEnergy >= 0) {
      currentEnergy = rawEnergy;
    } else {
      gaps.push('WAKE_ENERGY_MISSING：状态缺 wakeEnergy（≥0）⇒ 本次按 0 起算并如实记 gap（不把 0 当既有真值）');
    }
    outcome.energyBefore = currentEnergy;

    let step;
    try {
      step = loadSync('./speech-wake.js').wakeEnergyAfterSpeech({
        band,
        energy: currentEnergy,
        utterance,
        ...(nameReading?.name === null || nameReading?.name === undefined ? {} : { name: nameReading.name }),
      });
    } catch (error) {
      gaps.push(`SLEEP_WAKE_ENERGY_FAILED：唤醒能量计算失败（${sanitizeIdleText(error instanceof Error ? error.message : String(error), 160)}）⇒ 保持 asleep、不阻断`);
      return outcome;
    }
    for (const gap of Array.isArray(step.gaps) ? step.gaps : []) {
      const code = isRecord(gap) && typeof gap.code === 'string' ? gap.code : 'WAKE_ENERGY_GAP';
      const message = isRecord(gap) && typeof gap.message === 'string' ? gap.message : String(gap);
      gaps.push(`${code}：${message}`);
    }
    outcome.jumped = step.jumped === true;
    outcome.bandAfter = step.band;
    outcome.energyAfter = step.energy;
    outcome.jumpedToAwake = step.jumped === true && step.band <= 3;
    outcome.wakeBandAfter = outcome.wakeBandBefore;

    if (step.jumped === true || step.energy !== currentEnergy) {
      try {
        const written = writeWakeEnergyOfSleepState({
          runtimeDir: state.runtimeDir,
          wakeEnergy: step.energy,
          wakeBand: step.band,
          ...(step.jumped === true ? { force: true } : {}),
          ...(this.io === undefined ? {} : { io: this.io }),
        });
        outcome.energyWritten = written.written === true;
        if (written.written === true) outcome.wakeBandAfter = step.band;
        for (const gap of Array.isArray(written.gaps) ? written.gaps : []) {
          if (isRecord(gap)) gaps.push(`${String(gap.code ?? 'SLEEP_WAKE_ENERGY_NOT_APPLIED')}：${String(gap.message ?? '')}`);
        }
      } catch (error) {
        keyApplied = false;
        gaps.push(`SLEEP_WAKE_ENERGY_WRITE_FAILED：唤醒能量写回失败（${sanitizeIdleText(error instanceof Error ? error.message : String(error), 160)}）⇒ 记 gap/不阻断`);
      }
    }
    rememberKey();
    return outcome;
  }

  /** 同一真实用户消息的幂等键（消息 id 优先；无 id 时用 turn/step；再退回文本）。 */
  _speechWakeMessageKey(payload, message) {
    if (typeof message?.id === 'string' && message.id.trim() !== '') return `id:${message.id.trim()}`;
    const turn = isRecord(payload) && Number.isInteger(payload.turn) ? payload.turn : null;
    const step = isRecord(payload) && Number.isInteger(payload.step) ? payload.step : null;
    if (turn !== null && step !== null) return `turn:${turn}:step:${step}`;
    if (turn !== null) return `turn:${turn}`;
    return typeof message?.text === 'string' ? `text:${message.text}` : null;
  }

  /**
   * P3b/P3c：睡着且叫不醒 ⇒ 提示词兜底（不改用户消息、不 reject、不手写 assistant/会话事件）。
   * P3c：真实用户话在 asleep 时先累积/跳档唤醒能量；跳档后 band<=3 或 reply verdict responds ⇒
   * 用现有 recordWorldWake 记录醒来（wakeKind:'woken'、bandBeforeWake=原 band、phase 进入 waking）；
   * 仍叫不醒则保持 asleep 并在 decision.messages 末尾追加睡眠态上下文（模型仍被调用）；
   * 醒着/叫醒/undetermined/无真实用户话/失败 ⇒ 原样 pass（失败只记 gap，不拦）。
   */
  _applySleepPromptFallback(state, payload, decision) {
    if (!isRecord(decision) || decision.kind !== 'enter') return decision;
    const message = this._latestRealUserMessage(payload, decision);
    if (message === null) return decision;
    const utterance = message.text;
    const recordGate = (gate, nameReading, extraGaps = []) => {
      const gaps = Array.isArray(gate?.gaps) ? gate.gaps.map((gap) => String(gap)) : [];
      for (const gap of extraGaps) {
        if (typeof gap === 'string' && gap !== '' && !gaps.includes(gap)) gaps.push(gap);
      }
      if (nameReading?.gap && !gaps.some((gap) => /name|称呼|名字|角色名/iu.test(gap))) {
        gaps.push(nameReading.gap);
      }
      const verdict = isRecord(gate?.verdict) ? gate.verdict : null;
      state.lastSleepGate = {
        action: gate?.action === 'prompt-fallback' ? 'prompt-fallback' : 'pass',
        band: verdict && Number.isFinite(verdict.band) ? verdict.band : null,
        reason: verdict && typeof verdict.reason === 'string' ? verdict.reason : null,
        responds: verdict ? verdict.responds === true : null,
        forced: verdict && (verdict.forced === 'sleep' || verdict.forced === 'awake') ? verdict.forced : null,
        gaps,
        at: this._safeNowIso(),
      };
      return gaps;
    };

    if (typeof state.runtimeDir !== 'string' || state.runtimeDir.trim() === '') {
      recordGate({
        action: 'pass',
        gaps: ['SLEEP_GATE_RUNTIME_DIR_MISSING：runtimeDir 不可用（不判睡眠门，按 pass 不拦）'],
      }, null);
      return decision;
    }
    let now;
    try {
      now = this._nowSeconds();
    } catch (error) {
      recordGate({
        action: 'pass',
        gaps: [`SLEEP_GATE_NOW_INVALID：now 不可用（${sanitizeIdleText(error instanceof Error ? error.message : String(error), 160)}）⇒ 按 pass 不拦`],
      }, null);
      return decision;
    }
    const nameReading = this._effectiveRoleNameOf(state);
    const wakeEffect = this._applySpeechWakeEnergy(state, {
      payload, message, utterance, now, nameReading,
    });
    let wakeRecord = null;
    const wakeGaps = [...wakeEffect.gaps];
    let woke = false;
    let gate;
    try {
      gate = gateOfSleepState({
        runtimeDir: state.runtimeDir,
        now,
        utterance,
        ...(nameReading.name === null ? {} : { name: nameReading.name }),
      });
    } catch (error) {
      gate = {
        action: 'pass',
        gaps: [`SLEEP_GATE_FAILED：睡眠门判定异常（${sanitizeIdleText(error instanceof Error ? error.message : String(error), 160)}）⇒ 按 pass 不拦`],
      };
    }
    const verdictResponds = isRecord(gate?.verdict) && gate.verdict.responds === true;
    // P3d：只有言语能量实际把档位打到醒档 3 或以下（step.band<=3）才记录醒来；
    // 仅靠 verdict 仍叫不醒（避免 band5 跳 4 时同轮误醒；band6 强制睡眠永不醒）。
    if (wakeEffect.phaseBefore === 'asleep' && wakeEffect.jumpedToAwake === true) {
      try {
        wakeRecord = recordWorldWake({
          runtimeDir: state.runtimeDir,
          at: now,
          now,
          ...(this.io === undefined ? {} : { io: this.io }),
          wakeKind: 'woken',
          ...(Number.isInteger(wakeEffect.bandBefore) && wakeEffect.bandBefore >= 1 && wakeEffect.bandBefore <= 6
            ? { bandBeforeWake: wakeEffect.bandBefore }
            : {}),
        });
        woke = wakeRecord.woke === true;
        if (!woke) {
          wakeGaps.push(`SLEEP_WAKE_NOT_RECORDED：recordWorldWake 未进入 waking（duplicate=${String(wakeRecord.duplicate)}；不阻断）`);
        }
      } catch (error) {
        wakeGaps.push(`SLEEP_WAKE_RECORD_FAILED：记录醒来失败（${sanitizeIdleText(error instanceof Error ? error.message : String(error), 160)}）⇒ 记 gap/不阻断`);
      }
    }
    let effectiveGate = woke && gate?.action === 'prompt-fallback'
      ? { ...gate, action: 'pass' }
      : gate;
    // 仍 asleep（未叫醒）即使 gate 按新 wakeBand（如 4）判 responds:true，也必须保持睡眠态提示词兜底，
    // 不当作正常清醒回应；下一轮再用 wakeBand 4–3 才醒。
    if (!woke && wakeEffect.phaseBefore === 'asleep'
      && effectiveGate?.action === 'pass' && verdictResponds) {
      effectiveGate = {
        ...effectiveGate,
        action: 'prompt-fallback',
        contextText: SLEEP_PROMPT_FALLBACK_CONTEXT,
        gaps: [
          ...(Array.isArray(effectiveGate.gaps) ? effectiveGate.gaps : []),
          'SLEEP_WAKE_NOT_WOKEN_ASLEEP：仍 asleep（言语能量未降到醒档 3 或以下）⇒ 按提示词兜底注入，不当作正常回应',
        ],
      };
    }
    const gaps = recordGate(effectiveGate, nameReading, wakeGaps);
    state.lastSleepWake = {
      phaseBefore: wakeEffect.phaseBefore,
      bandBefore: wakeEffect.bandBefore,
      bandAfter: wakeEffect.bandAfter,
      wakeBandBefore: wakeEffect.wakeBandBefore,
      wakeBandAfter: wakeEffect.wakeBandAfter,
      jumped: wakeEffect.jumped === true,
      energyBefore: wakeEffect.energyBefore,
      energyAfter: wakeEffect.energyAfter,
      energyWritten: wakeEffect.energyWritten === true,
      duplicate: wakeEffect.duplicate === true,
      woke,
      wakeKind: woke ? 'woken' : null,
      bandBeforeWake: woke && Number.isInteger(wakeEffect.bandBefore) ? wakeEffect.bandBefore : null,
      gaps: wakeGaps,
      at: this._safeNowIso(),
    };
    if (woke || effectiveGate?.action !== 'prompt-fallback') return decision;
    if (!isNonEmptyText(effectiveGate.contextText)) {
      state.lastSleepGate = {
        ...state.lastSleepGate,
        action: 'pass',
        gaps: [...gaps, 'SLEEP_GATE_CONTEXT_MISSING：提示词兜底上下文为空（不注入，按 pass 不拦）'],
      };
      return decision;
    }
    const turn = isRecord(payload) && Number.isInteger(payload.turn) ? payload.turn : null;
    const step = isRecord(payload) && Number.isInteger(payload.step) ? payload.step : null;
    const contextText = effectiveGate.contextText;
    const contextMessage = {
      id: `xinyun-sleep-${turn ?? 0}-${step ?? 1}-${sha256Hex(contextText).slice(0, 12)}`,
      role: 'user',
      content: [{ type: 'text', text: contextText }],
      source: {
        kind: SLEEP_PROMPT_FALLBACK_SOURCE_KIND,
        form: 'notice',
        summary: '睡眠态提示词兜底上下文（模型仍被调用）',
      },
    };
    state.sleepGateFallbacks += 1;
    const messages = Array.isArray(decision.messages) ? decision.messages : [];
    return { ...decision, messages: [...messages, contextMessage] };
  }

  // ── M2-B1 长期记忆：写（随轮提交）与检索注入（pre-step） ─────────────────────

  _recordExperienceMemories(state, reason, providedReading = null) {
    if (!isRecord(state) || !isNonEmptyText(state.runtimeDir)) return null;
    let reading = isRecord(providedReading) ? providedReading : null;
    try {
      if (reading === null) {
        reading = loadSync('./memory-store.js').collectExperienceMemories({
          runtimeDir: state.runtimeDir,
          archiveId: state.archiveId,
          dataDir: this.dataDir,
          store: this.store,
          io: this.io,
          ownerSessionId: `loop:${state.sessionId}`,
        });
      }
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      const message = `经历记忆采集失败：${sanitizeIdleText(raw, 240) || '未知错误'}`;
      state.lastExperienceMemory = {
        ok: false, added: 0, duplicates: 0, changed: false,
        gaps: [message], reason, at: this.nowIso(),
      };
      if (!Array.isArray(state.gaps)) state.gaps = [];
      if (!state.gaps.includes(message)) state.gaps = [...state.gaps, message];
      return null;
    }
    const added = Number.isInteger(reading.added) && reading.added > 0 ? reading.added : 0;
    const duplicates = Number.isInteger(reading.duplicates) && reading.duplicates > 0 ? reading.duplicates : 0;
    const gaps = Array.isArray(reading.gaps) ? reading.gaps.filter((gap) => typeof gap === 'string' && gap !== '') : [];
    state.experienceMemoryWrites = (Number.isInteger(state.experienceMemoryWrites) ? state.experienceMemoryWrites : 0) + added;
    state.experienceMemoryDuplicates = (Number.isInteger(state.experienceMemoryDuplicates) ? state.experienceMemoryDuplicates : 0) + duplicates;
    state.lastExperienceMemory = {
      ok: reading.ok === true,
      added,
      duplicates,
      changed: reading.changed === true,
      ...(isRecord(reading.diary) ? { diary: structuredClone(reading.diary) } : {}),
      ...(isRecord(reading.actions) ? { actions: structuredClone(reading.actions) } : {}),
      gaps: [...gaps],
      reason,
      at: this.nowIso(),
    };
    if (gaps.length > 0) {
      if (!Array.isArray(state.gaps)) state.gaps = [];
      for (const gap of gaps) {
        if (!state.gaps.includes(gap)) state.gaps = [...state.gaps, gap];
      }
    }
    return reading;
  }

  _recordIdleSpeechMemory(state, draft, data) {
    if (!isRecord(draft) || draft.idle !== true) return null;
    if (typeof this._recordExperienceMemories === 'function') {
      try { this._recordExperienceMemories(state, 'idle-turn-end'); } catch { /* 不阻断空闲台词记忆 */ }
    }
    const assistant = draft.assistant;
    if (!isRecord(assistant) || assistant.hasToolCalls === true || !isNonEmptyText(assistant.speech)) return null;
    const turn = Number.isInteger(draft.turn) ? draft.turn : (isRecord(data) && Number.isInteger(data.turn) ? data.turn : null);
    const messageId = isNonEmptyText(assistant.messageId)
      ? assistant.messageId
      : `${state.sessionId}:idle-turn-${turn ?? 'x'}:speech`;
    try {
      const result = this.recordSpeechMemory({
        runtimeDir: state.runtimeDir,
        archiveId: state.archiveId,
        sessionId: state.sessionId,
        messageId,
        speech: assistant.speech,
        at: this._nowSeconds(),
        clock: this.clock,
        ...(turn === null ? {} : { turn }),
        ...(Number.isInteger(assistant.seq) ? { assistantSeq: assistant.seq } : {}),
        ...(isNonEmptyText(assistant.messageId) ? { assistantMessageId: assistant.messageId } : {}),
        store: this.store,
        io: this.io,
        ownerSessionId: `loop:${state.sessionId}`,
      });
      if (result.duplicate === true) state.speechMemoryDuplicates += 1;
      else if (result.added === true) state.speechMemoryWrites += 1;
      state.lastSpeechMemoryWrite = {
        memoryId: result.memoryId ?? null,
        path: result.path ?? null,
        duplicate: result.duplicate === true,
        added: result.added === true,
        idle: true,
        at: this.nowIso(),
      };
      return result;
    } catch (error) {
      state.lastSpeechMemoryWrite = { error: errorInfo(error), idle: true };
      state.gaps.push(`她自主轮次台词记忆写入失败：${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  _recordTurnMemory(state, pending, receipt) {
    let result;
    try {
      result = this.recordMemory({
        runtimeDir: state.runtimeDir,
        archiveId: pending.archiveId,
        sessionId: pending.sessionId,
        messageId: pending.messageId,
        userMessage: pending.userMessage,
        at: Number.isFinite(receipt?.at) ? receipt.at : this._nowSeconds(),
        clock: this.clock,
        ...(Number.isInteger(receipt?.turn) ? { turn: receipt.turn } : (Number.isInteger(pending.turn) ? { turn: pending.turn } : {})),
        ...(Number.isInteger(pending.userSeq) ? { userSeq: pending.userSeq } : {}),
        ...(Number.isInteger(pending.assistantSeq) ? { assistantSeq: pending.assistantSeq } : {}),
        ...(isNonEmptyText(pending.assistantMessageId) ? { assistantMessageId: pending.assistantMessageId } : {}),
        store: this.store,
        io: this.io,
        ownerSessionId: `loop:${pending.sessionId}`,
      });
    } catch (error) {
      const err = error instanceof XinyunError
        ? error
        : new XinyunError('MEMORY_WRITE_FAILED', `长期记忆写入失败：${error instanceof Error ? error.message : String(error)}`, {
          stage: 'memory', archiveId: pending.archiveId, sessionId: pending.sessionId, cause: error,
        });
      state.lastMemoryWrite = { error: errorInfo(err) };
      throw err;
    }
    if (result.duplicate === true) state.memoryDuplicates += 1;
    else if (result.added === true) state.memoryWrites += 1;
    state.lastMemoryWrite = {
      memoryId: result.memoryId ?? null,
      path: result.path ?? null,
      duplicate: result.duplicate === true,
      added: result.added === true,
      at: this.nowIso(),
    };
    // 她的最终台词也是经历：单独落一条 xinyun:speech，按 assistantMessageId 幂等；失败不阻断已提交回合。
    if (isNonEmptyText(pending.speech)) {
      try {
        const speech = this.recordSpeechMemory({
          runtimeDir: state.runtimeDir,
          archiveId: pending.archiveId,
          sessionId: pending.sessionId,
          messageId: isNonEmptyText(pending.assistantMessageId) ? pending.assistantMessageId : `${pending.messageId}:speech`,
          speech: pending.speech,
          at: Number.isFinite(receipt?.at) ? receipt.at : this._nowSeconds(),
          clock: this.clock,
          ...(Number.isInteger(receipt?.turn) ? { turn: receipt.turn } : (Number.isInteger(pending.turn) ? { turn: pending.turn } : {})),
          ...(Number.isInteger(pending.assistantSeq) ? { assistantSeq: pending.assistantSeq } : {}),
          ...(isNonEmptyText(pending.assistantMessageId) ? { assistantMessageId: pending.assistantMessageId } : {}),
          store: this.store,
          io: this.io,
          ownerSessionId: `loop:${pending.sessionId}`,
        });
        if (speech.duplicate === true) state.speechMemoryDuplicates += 1;
        else if (speech.added === true) state.speechMemoryWrites += 1;
        state.lastSpeechMemoryWrite = {
          memoryId: speech.memoryId ?? null,
          path: speech.path ?? null,
          duplicate: speech.duplicate === true,
          added: speech.added === true,
          at: this.nowIso(),
        };
      } catch (error) {
        state.lastSpeechMemoryWrite = { error: errorInfo(error) };
        state.gaps.push(`她说的话记忆写入失败：${error instanceof Error ? error.message : String(error)}`);
      }
    }
    // 提交同时已由 TurnCommitter 采集过经历记忆；这里只同步读数（无读数才兜底采集）。
    const committerReading = typeof this.committer?.experienceMemoryLastOf === 'function'
      ? this.committer.experienceMemoryLastOf(state.archiveId)
      : null;
    this._recordExperienceMemories(state, 'turn-commit', committerReading);
    return result;
  }

  _currentUserQuery(payload, decision) {
    const pick = (messages) => {
      if (!Array.isArray(messages)) return [];
      const out = [];
      for (const message of messages) {
        if (!isRecord(message) || message.role !== 'user') continue;
        const kind = message.source?.kind;
        if (kind === 'runtime-context') continue;
        if (typeof kind === 'string' && kind.startsWith('xinyun:')) continue;
        if (kind !== undefined && kind !== null && kind !== 'user') continue;
        const text = extractText(message.content).trim();
        if (text !== '') out.push(text);
      }
      return out;
    };
    let texts = pick(payload?.messages);
    if (texts.length === 0) texts = pick(decision?.messages);
    return texts.join('\n');
  }

  _existingTextsForDedupe(state, payload, decision) {
    const blocks = [];
    const push = (value) => { if (isNonEmptyText(value)) blocks.push(value); };
    const collectMessages = (messages) => {
      if (!Array.isArray(messages)) return;
      for (const message of messages) {
        if (!isRecord(message)) continue;
        push(extractText(message.content));
      }
    };
    push(state.stableText);
    push(state.contextText);
    collectMessages(payload?.messages);
    collectMessages(decision?.messages);
    try {
      if (typeof state.session?.deriveMessages === 'function') collectMessages(state.session.deriveMessages());
    } catch { /* 历史读取失败不阻止既有文本去重（至少已收 payload/decision） */ }
    if (Array.isArray(state.session?.events)) {
      for (const event of state.session.events) {
        if (!isRecord(event)) continue;
        if (event.type === 'user/message') {
          if (isRecord(event.data)) push(extractText(event.data.content));
        } else if (event.type === 'assistant/message' || event.type === 'system/message') {
          const message = isRecord(event.data) && isRecord(event.data.message) ? event.data.message : event.data;
          if (isRecord(message)) push(extractText(message.content));
        }
      }
    }
    return blocks;
  }

  // ── session/event ──────────────────────────────────────────────────────────

  /**
   * 开场占位轮收尾：用 DSH 官方 surface `replace` 把 user→assistant 这一段遮掉，
   * 替换成一条系统占位提示。下一轮 deriveMessages() 就看不到这一轮的回复。
   * 失败只记诊断（占位轮本就不提交档案状态，不影响档案）。
   */
  _finalizeOpeningTurn(state, draft) {
    // 〔会话格式修复〕DSH v4 校验要求 system/message 必须落在「已打开且未结束」的 turn/step 内；
    // 占位轮是在 turn/end 之后才收尾，过去在此 append('system/message', ...) 会让会话历史永久 corrupt
    // （SessionFormatError: system/message does not match an open turn and step）。
    // 安全口径：不再在回合外追加系统消息；保留占位轮原样（它不提交档案、不进记忆），只记录诊断。
    const openingStartSeq = Number.isInteger(draft?.userSeq) ? draft.userSeq : null;
    const openingEndSeq = draft?.assistant !== null && Number.isInteger(draft?.assistant?.seq) ? draft.assistant.seq : null;
    state.lastOpeningReplace = {
      ok: false,
      skipped: true,
      message: '为保持 DSH v4 会话历史合法，不在回合外追加 system/message 遮罩；占位轮保留但不提交档案',
      startSeq: openingStartSeq,
      endSeq: openingEndSeq,
      sourceEventSeqs: [],
      at: typeof this.nowIso === 'function' ? this.nowIso() : null,
    };
    return;
  }

  onSessionEvent(session, event) {
    const sessionId = trimOr(session?.id, '');
    if (sessionId === '') return;
    const state = this.sessions.get(sessionId);
    if (!state) {
      // 插件重载后旧会话继续发事件时，桥内尚无 state：异步从 live agents 补挂，避免下一次请求缺工具。
      this._scheduleSessionBackfill(session);
      return;
    }
    if (state.released || state.aborted) return;
    if (!isRecord(event) || typeof event.type !== 'string') return;

    if (event.type === 'session/title') {
      // M3-TITLE：外部改标题（或宿主自动标题）触发时校正回当前有效名；
      // 自身 rename 触发的同事件在下一次同步里读到标题已等于有效名 ⇒ 直接跳过（防循环）。
      this._syncTitleState(state, 'session/title').catch((error) => { this._recordError('title.sync', error); });
      return;
    }

    if (event.type === 'turn/start') {
      const turn = isRecord(event.data) && Number.isInteger(event.data.turn) ? event.data.turn : null;
      state.openTurn = turn;
      state.turnDraft = {
        turn,
        userParts: [],
        userMessage: null,
        userMessageId: null,
        userSeq: null,
        assistant: null,
        assistantTextCount: 0,
        idle: false,
      };
      return;
    }

    if (event.type === 'user/message') {
      const message = event.data;
      if (!isRecord(message) || message.role !== 'user') return;
      // 空闲主动开口的上下文轮：不把它当用户原话，但记下这是她的自主回合，最终台词要进记忆。
      if (message.source?.kind === IDLE_SAY_SOURCE_KIND) {
        if (state.turnDraft === null) {
          state.turnDraft = {
            turn: state.openTurn, userParts: [], userMessage: null, userMessageId: null, userSeq: null,
            assistant: null, assistantTextCount: 0, idle: false,
          };
        }
        const summary = typeof message.source?.summary === 'string' ? message.source.summary : '';
        if (!summary.includes('睡眠态')) state.turnDraft.idle = true;
        return;
      }
      // 只采集真实用户输入；runtime-context / plugin / model-selection 材料消息不是聊天用户句。
      if (message.source?.kind !== 'user') return;
      // 图片/文件块也属于用户输入：复制进档案并把占位文本（含 #att-id 与绝对路径）写进账本，
      // 避免“只发图片”被判成没有用户消息而整轮不提交。
      const attachmentPaths = this._archiveAttachmentsForMessage(state, message);
      const text = userContentTextOf(message.content, attachmentPaths.size > 0 ? { paths: attachmentPaths } : {}).trim();
      if (text === '') return;
      if (state.turnDraft === null) {
        state.turnDraft = {
          turn: state.openTurn,
          userParts: [],
          userMessage: null,
          userMessageId: null,
          userSeq: null,
          assistant: null,
          assistantTextCount: 0,
        };
      }
      if (state.turnDraft.userSeq === null && Number.isInteger(event.seq)) state.turnDraft.userSeq = event.seq;
      if (isOpeningPromptText(text)) {
        // 开场占位轮（onboarding 发的占位 prompt）：不是真实用户句——不采集进 chat-log/记忆/回合。
        state.turnDraft.opening = true;
        return;
      }
      if (attachmentPaths.size > 0) this._ensureAttachmentTool(state);
      state.turnDraft.userParts.push(text);
      state.turnDraft.userMessage = state.turnDraft.userParts.join('\n');
      if (isNonEmptyText(message.id)) state.turnDraft.userMessageId = message.id;
      return;
    }

    if (event.type === 'assistant/message') {
      const data = event.data;
      const message = isRecord(data) ? data.message : null;
      if (!isRecord(message) || message.role !== 'assistant') return;
      const content = Array.isArray(message.content) ? message.content : [];
      const hasToolCalls = content.some((block) => isRecord(block) && block.type === 'tool-call');
      const text = extractText(content).trim();
      if (state.turnDraft === null) {
        state.turnDraft = {
          turn: isRecord(data) && Number.isInteger(data.turn) ? data.turn : state.openTurn,
          userParts: [],
          userMessage: null,
          userMessageId: null,
          userSeq: null,
          assistant: null,
          assistantTextCount: 0,
        };
      }
      if (isRecord(data) && Number.isInteger(data.turn)) state.turnDraft.turn = data.turn;
      // M-4 口径：一轮多条 assistant 文本只保留最后一条作为本轮 speech；条数记入 assistantTextCount 供审计。
      if (isNonEmptyText(text)) state.turnDraft.assistantTextCount += 1;
      state.turnDraft.assistant = {
        seq: Number.isInteger(event.seq) ? event.seq : null,
        messageId: isNonEmptyText(message.id) ? message.id : null,
        speech: text,
        hasToolCalls,
        turn: isRecord(data) && Number.isInteger(data.turn) ? data.turn : null,
        step: isRecord(data) && Number.isInteger(data.step) ? data.step : null,
      };
      return;
    }

    if (event.type === 'turn/end') {
      const data = event.data;
      const reasonKind = isRecord(data) && isRecord(data.reason) ? data.reason.kind : null;
      const draft = state.turnDraft;
      state.turnDraft = null;
      if (isRecord(data) && Number.isInteger(data.turn)) state.openTurn = data.turn;
      this._pruneAttachments(state);
      if (draft !== null && draft.opening === true) {
        // 开场占位轮：不提交（两方视角都当这一轮没发生）；完成后把 user+assistant 遮成系统占位提示。
        if (reasonKind === 'completed') this._finalizeOpeningTurn(state, draft);
        state.migrationTurn = false;
        return;
      }
      if (state.migrationTurn === true) {
        // 白板迁移期：所有轮次都不进普通档案/记忆；只留下迁移草稿与最终那一条迁移动作。
        state.migrationTurn = false;
        return;
      }
      if (reasonKind !== 'completed') return;
      if (draft === null || !isNonEmptyText(draft.userMessage)) {
        // 含 sayIdle 注入的 xinyun-idle 上下文回合：不提交档案（无用户原话），但她的最终台词属于自主经历，单独进记忆。
        this._recordIdleSpeechMemory(state, draft, data);
        this._armUsher(state, 'turn-end');
        return;
      }
      const turn = draft.turn ?? (isRecord(data) && Number.isInteger(data.turn) ? data.turn : null);
      if (draft.assistant === null || draft.assistant.hasToolCalls === true || !isNonEmptyText(draft.assistant.speech)) {
        // M-1：completed 但末条 assistant 缺失/带 tool-call/空台词 ⇒ 不静默丢弃，也不提交状态；
        // 写入可见 gaps / lastCommitError / skippedTurns 诊断读数供 inspect/UI 读取。
        const reason = draft.assistant === null
          ? 'assistant-missing'
          : (draft.assistant.hasToolCalls === true ? 'assistant-tool-call' : 'assistant-empty-speech');
        this._recordSkippedTurn(state, reason, turn, draft);
        this._armUsher(state, 'turn-end', turn);
        return;
      }

      const messageId = isNonEmptyText(draft.userMessageId)
        ? draft.userMessageId
        : (Number.isInteger(draft.userSeq) ? `seq-${draft.userSeq}` : null);
      if (messageId === null) {
        this._recordSkippedTurn(state, 'message-id-missing', turn, draft);
        this._armUsher(state, 'turn-end', turn);
        return;
      }

      const pending = {
        archiveId: state.archiveId,
        sessionId: state.sessionId,
        messageId,
        userMessage: draft.userMessage,
        userSeq: draft.userSeq,
        assistantSeq: draft.assistant.seq,
        assistantMessageId: draft.assistant.messageId,
        speech: draft.assistant.speech,
        assistantTextCount: Number.isInteger(draft.assistantTextCount) ? draft.assistantTextCount : 1,
        turn,
        stableHash: state.stableHash,
        gaps: [...state.gaps],
        model: state.model,
        status: 'pending',
        attempts: 0,
        error: null,
        receipt: null,
      };
      state.pendingCommit = pending;
      // 失败已记录在 pendingCommit.error / lastCommitError，可由 retryPending/pre-step 恢复；
      // 这里仍挂 catch 防止宿主未等待时产生 unhandledRejection，并记入桥诊断。
      // 回合间隙替身生命周期 v1：提交成功后（模型结束一轮）再武装；arm 失败不阻断已成功的 turn，只记诊断。
      this._enqueue(state, () => this._commitPending(state))
        .then(() => { this._armUsher(state, 'turn-end', turn); })
        .catch((error) => {
          if (!state.aborted) this._recordError('commit.enqueue', error);
        });
      return;
    }
  }

  _recordSkippedTurn(state, reason, turn, draft) {
    const label = {
      'assistant-missing': '末条 assistant 缺失',
      'assistant-tool-call': '末条 assistant 带 tool-call（不是终句）',
      'assistant-empty-speech': '末条 assistant 台词为空',
      'message-id-missing': '缺少可用的 user messageId/seq',
    }[reason] ?? reason;
    const message = `轮次未提交（turn/end completed 但${label}${turn === null ? '' : `，turn=${turn}`}）⇒ 不推进快照、不写记忆`;
    const err = new XinyunError('TURN_NOT_COMMITTED', message, {
      stage: 'commit', archiveId: state.archiveId, sessionId: state.sessionId, retryable: true,
      detail: {
        reason,
        turn,
        userMessageId: isNonEmptyText(draft?.userMessageId) ? draft.userMessageId : null,
        assistantSeq: draft?.assistant?.seq ?? null,
        assistantMessageId: draft?.assistant?.messageId ?? null,
        hasToolCalls: draft?.assistant?.hasToolCalls === true,
        speechLength: typeof draft?.assistant?.speech === 'string' ? draft.assistant.speech.length : 0,
      },
      fix: '检查 DSH loop 的 assistant 终句/tool-call 配置；本轮未提交，可重试或诊断',
    });
    state.skippedTurns += 1;
    state.lastSkippedTurn = {
      reason,
      turn,
      message,
      at: this.nowIso(),
      userMessageId: isNonEmptyText(draft?.userMessageId) ? draft.userMessageId : null,
    };
    state.gaps = [...state.gaps, message];
    state.lastCommitError = err;
    return err;
  }

  async _commitPending(state) {
    if (state.aborted) {
      throw new XinyunError('LOOP_BRIDGE_DISPOSED', '会话已释放，取消提交', {
        stage: 'commit', archiveId: state.archiveId, sessionId: state.sessionId, retryable: false,
      });
    }
    const pending = state.pendingCommit;
    if (pending === null) return null;
    if (pending.status === 'committed') return pending.receipt;
    pending.status = 'committing';
    pending.attempts += 1;
    try {
      // memory-v2 的时段整理也吃同一份 DSH session 镜像行；不另建第二事实源。
      let mirrorRows = null;
      try {
        const sessionEvents = Array.isArray(state.session?.log)
          ? state.session.log
          : (Array.isArray(state.session?.events) ? state.session.events : []);
        const beforeTurn = Number.isInteger(pending.turn) ? pending.turn : (Number.isInteger(state.openTurn) ? state.openTurn : null);
        mirrorRows = loadSync('./session-mirror.js').mirrorSessionRows(sessionEvents, { beforeTurn }).rows;
      } catch {
        mirrorRows = null;
      }
      const receipt = await this.committer.commitTurn({
        archiveId: pending.archiveId,
        sessionId: pending.sessionId,
        messageId: pending.messageId,
        userMessage: pending.userMessage,
        speech: pending.speech,
        stableHash: pending.stableHash,
        gaps: pending.gaps,
        model: pending.model ?? state.model ?? null,
        signal: state.signal,
        ...(mirrorRows === null ? {} : { mirrorRows }),
        ...(Number.isInteger(pending.userSeq) ? { userSeq: pending.userSeq } : {}),
        ...(Number.isInteger(pending.assistantSeq) ? { assistantSeq: pending.assistantSeq } : {}),
        ...(isNonEmptyText(pending.assistantMessageId) ? { assistantMessageId: pending.assistantMessageId } : {}),
      });
      if (state.aborted) {
        throw new XinyunError('LOOP_BRIDGE_DISPOSED', '提交完成时会话已释放，不再写入后续记忆/材料', {
          stage: 'commit', archiveId: pending.archiveId, sessionId: pending.sessionId, retryable: false,
        });
      }
      // M2-B1：提交成功后把本轮用户事实幂等写入档案长期记忆；重放/恢复重复调用不新增条目。
      this._recordTurnMemory(state, pending, receipt);
      pending.status = 'committed';
      pending.error = null;
      pending.receipt = receipt;
      state.lastCommit = receipt;
      state.lastCommitError = null;
      state.lastAssistantTextCount = Number.isInteger(pending.assistantTextCount) ? pending.assistantTextCount : null;
      if (receipt.duplicate === true) state.replayedCommits += 1;
      else state.committedTurns += 1;

      if (receipt.duplicate !== true || state.materialsReady !== true) {
        try {
          await this._prepareMaterials(state, { firstRound: false, reason: 'post-commit' });
          state.lastRefreshError = null;
        } catch (error) {
          if (state.aborted) {
            state.lastRefreshError = error instanceof XinyunError
              ? error.toJSON()
              : { code: 'LOOP_BRIDGE_DISPOSED', message: error instanceof Error ? error.message : String(error) };
          } else {
            state.lastRefreshError = error instanceof XinyunError
              ? error.toJSON()
              : { code: 'PROMPT_RENDER_FAILED', message: error instanceof Error ? error.message : String(error) };
          }
        }
      }
      return receipt;
    } catch (error) {
      if (state.aborted) {
        const aborted = error instanceof XinyunError && (error.code === 'LOOP_BRIDGE_DISPOSED' || error.code === 'COMMIT_ABORTED')
          ? error
          : new XinyunError('LOOP_BRIDGE_DISPOSED', '会话释放期间提交被取消', {
            stage: 'commit', archiveId: pending.archiveId, sessionId: pending.sessionId, retryable: false, cause: error,
          });
        pending.status = 'failed';
        pending.error = aborted;
        state.lastCommitError = aborted;
        throw aborted;
      }
      const err = error instanceof XinyunError
        ? error
        : new XinyunError('TURN_COMMIT_FAILED', `提交失败：${error instanceof Error ? error.message : String(error)}`, {
          stage: 'commit', retryable: true, archiveId: pending.archiveId, sessionId: pending.sessionId, cause: error,
        });
      pending.status = 'failed';
      pending.error = err;
      state.lastCommitError = err;
      throw err;
    }
  }

  _enqueue(state, task) {
    if (state.aborted) {
      return Promise.reject(new XinyunError('LOOP_BRIDGE_DISPOSED', '会话已释放，取消排队任务', {
        stage: 'commit', archiveId: state.archiveId, sessionId: state.sessionId, retryable: false,
      }));
    }
    const run = () => Promise.resolve().then(task);
    const next = state.queue.then(run, run);
    state.queue = next.catch(() => {});
    return next;
  }

  /** 等待某会话（或全部会话）已排队的提交/材料刷新完成；不吞错误状态（错误可从 inspect 读取）。 */
  async flush(sessionId) {
    const ids = isNonEmptyText(sessionId) ? [sessionId.trim()] : [...this.sessions.keys()];
    for (const id of ids) {
      const state = this.sessions.get(id);
      if (!state) continue;
      await state.queue.catch(() => {});
      await state.titleSyncQueue.catch(() => {});
    }
    if (isNonEmptyText(sessionId)) return this.inspect(sessionId.trim());
    return [...this.sessions.keys()].map((id) => this.inspect(id));
  }

  /** 重试失败的待提交轮（提交失败可恢复）；无待提交/已提交返回 null。 */
  async retryPending(sessionId) {
    const id = trimOr(sessionId, '');
    const state = this.sessions.get(id);
    if (!state) return null;
    const pending = state.pendingCommit;
    if (pending === null) return null;
    if (pending.status === 'committed') return pending.receipt;
    return this._enqueue(state, () => this._commitPending(state));
  }

  /**
   * 与 sayIdle / sayIdleTool / idleToolSchemasOf 同一活跃会话匹配：只认 sessions 内该档案未释放/
   * 未 abort/未拆除的 state，并以当前 binding.activeSessionId 指定唯一活跃会话。要求 agent.followup 可用。
   */
  _resolveIdleFollowupTarget(archiveId) {
    const gap = (message) => ({ ok: false, gap: sanitizeIdleText(String(message ?? ''), 240) || '（空 gap）' });
    if (this.disposed) return gap('LoopBridge 已释放，无法对话交付');
    const id = trimOr(archiveId, '');
    if (id === '') return gap('archiveId 为空，无法对话交付');
    const states = [...this.sessions.values()].filter((state) => (
      state.archiveId === id
      && state.released !== true
      && state.aborted !== true
      && state.scopeTornDown !== true
    ));
    if (states.length === 0) return gap('档案当前没有活跃会话状态');
    let binding;
    try {
      binding = readBinding(this.store, id, this.io);
    } catch (error) {
      return gap(`读取会话绑定失败：${error instanceof Error ? error.message : String(error)}`);
    }
    if (binding === null || !isNonEmptyText(binding.activeSessionId)) {
      return gap('档案当前没有活跃绑定会话');
    }
    const active = states.find((state) => state.sessionId === binding.activeSessionId);
    if (!active) return gap('档案当前没有匹配的活跃绑定会话');
    const agent = active.agent;
    if (agent === null || typeof agent !== 'object') return gap('活跃绑定会话没有可用 agent');
    if (typeof agent.followup !== 'function') return gap('活跃 agent 不支持 followup，无法对话交付');
    if (agent.disposed === true || agent.released === true) return gap('活跃 agent 已释放，无法对话交付');
    if (active.turnDraft !== null && active.turnDraft !== undefined) return gap('用户回合进行中，暂不对话交付');
    if (agent.busy === true || agent.status === 'running' || agent.status === 'busy' || agent.status === 'active') {
      return gap('agent 正忙，暂不对话交付');
    }
    return { ok: true, active, agent, sessionId: active.sessionId };
  }

  /**
   * 空闲主动消息 PoC：经 DSH 公开 `agent.followup(UserMessage)` 向该档案当前活跃绑定会话注入一条
   * source.kind='xinyun-idle' 的上下文消息，由真实 DSH Agent loop 在模型自己的回合里生成回复。
   * 与 idleToolSchemasOf 同一匹配：只认 sessions 内该档案未释放/未 abort 的 state，并以当前
   * binding.activeSessionId 指定唯一活跃会话。要求 state.agent 且 agent.followup 为函数。
   * 不写 session.append、不伪造 user/assistant 气泡；agent 正忙/不活跃/无 state/无绑定 ⇒ 结构化 gap（不抛）。
   * 文本脱敏/截断：最多 4 条、合计 ≤800 字符、summary ≤80 字符；不泄漏路径/密钥。
   * @param {string} archiveId
   * @param {string|readonly string[]} textOrMessages
   * @param {{summary?: string, kind?: string, tool?: string}} [options]
   * @returns {{ok: true, sessionId: string, queued: true} | {ok: false, gap: string}}
   */
  sayIdle(archiveId, textOrMessages, options = {}) {
    const gap = (message) => ({
      ok: false,
      gap: sanitizeIdleText(String(message ?? ''), 240) || '（空 gap）',
    });
    try {
      const target = this._resolveIdleFollowupTarget(archiveId);
      if (target.ok !== true) return gap(target.gap);
      const { agent, sessionId } = target;
      const source = typeof textOrMessages === 'string'
        ? [textOrMessages]
        : (Array.isArray(textOrMessages) ? textOrMessages : null);
      if (source === null) return gap('消息必须是字符串或字符串数组');
      const texts = [];
      let used = 0;
      for (const item of source) {
        if (texts.length >= IDLE_SAY_MAX_MESSAGES) break;
        if (typeof item !== 'string') continue;
        const separator = texts.length > 0 ? 1 : 0;
        const remaining = IDLE_SAY_MAX_CHARS - used - separator;
        if (remaining <= 0) break;
        const clean = sanitizeIdleText(item, IDLE_SAY_MAX_CHARS);
        if (clean === '') continue;
        const chars = [...clean];
        const piece = chars.length > remaining
          ? `${chars.slice(0, Math.max(0, remaining - 1)).join('')}…`
          : clean;
        if (piece === '' || piece === '…') continue;
        texts.push(piece);
        used += separator + [...piece].length;
      }
      if (texts.length === 0) return gap('消息为空，无可交付文本');
      const summaryRaw = isRecord(options) && isNonEmptyText(options.summary) ? options.summary : '空闲主动消息';
      const summary = sanitizeIdleText(summaryRaw, 80) || '空闲主动消息';
      const message = {
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text: ['（这是你在空闲时主动想对他说的话，不是他说的；这是上下文，不是用户消息。）', ...texts.map((t) => `- ${t}`), '现在请直接、自然地对他讲出来；不要解释系统、上下文、待办或这份提示。'].join('\n') }],
        source: {
          kind: IDLE_SAY_SOURCE_KIND,
          form: 'notice',
          summary,
        },
      };
      try {
        agent.followup(message);
      } catch (error) {
        return gap(`agent.followup 调用失败：${error instanceof Error ? error.message : String(error)}`);
      }
      return { ok: true, sessionId, queued: true };
    } catch (error) {
      return gap(`对话交付异常：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 空闲时「使用某个能力」的上下文注入（主路径工具权限归 DSH）：与 sayIdle 同一活跃 state 匹配，
   * 构造 source.kind='xinyun-idle'、form='notice' 的上下文消息经 agent.followup 交给真实 DSH Agent；
   * 不直接 tools.execute、不写 session、不写任何文件。由 DSH 自己按原生权限（一次性授权/之后仅提示）处理。
   * 参数/文本经 sanitizeIdleText 脱敏并截断（工具名 ≤100、reason ≤160、args ≤300、总文本 ≤800）。
   * @param {string} archiveId
   * @param {{tool: string, args?: object, reason?: string}} input
   * @returns {{ok: true, sessionId: string, queued: true} | {ok: false, gap: string}}
   */
  sayIdleTool(archiveId, input = {}) {
    const gap = (message) => ({
      ok: false,
      gap: sanitizeIdleText(String(message ?? ''), 240) || '（空 gap）',
    });
    try {
      if (!isRecord(input)) return gap('sayIdleTool 需要对象入参');
      const tool = typeof input.tool === 'string' ? input.tool.trim() : '';
      if (!isSafeToolName(tool)) return gap('tool 不是合法工具名（只认 [A-Za-z0-9_.:-]，长度 1–100）');
      const rawArgs = input.args === undefined ? {} : input.args;
      if (!isRecord(rawArgs)) return gap('args 必须是对象（给了的话）');
      const target = this._resolveIdleFollowupTarget(archiveId);
      if (target.ok !== true) return gap(target.gap);
      const { agent, sessionId } = target;

      const reasonText = sanitizeIdleText(typeof input.reason === 'string' ? input.reason : '', 160);
      let argsText = '';
      try {
        const serialized = JSON.stringify(rawArgs);
        if (typeof serialized === 'string' && serialized !== '{}') argsText = sanitizeIdleText(serialized, 300);
      } catch {
        return gap('工具参数无法序列化');
      }
      const want = reasonText === '' ? '这件事' : reasonText;
      const lines = [
        '（这是你在空闲时想使用某项能力的上下文；这是上下文，不是用户消息。）',
        `空闲时你想用能力 ${tool} 做 ${want}；`,
        ...(argsText === '' ? [] : [`调用参数：${argsText}`]),
        '请按系统工具权限正常调用它；若系统要求授权，按流程请求用户；如果不需要就自然说明；不要伪造执行结果。',
      ];
      const bodyChars = [...lines.join('\n')];
      const body = bodyChars.length > 800 ? `${bodyChars.slice(0, 799).join('')}…` : lines.join('\n');
      const summary = sanitizeIdleText(`空闲时想用能力 ${tool}`, 80) || '空闲时想用能力';
      const message = {
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text: body }],
        source: {
          kind: IDLE_SAY_SOURCE_KIND,
          form: 'notice',
          summary,
        },
      };
      try {
        agent.followup(message);
      } catch (error) {
        return gap(`agent.followup 调用失败：${error instanceof Error ? error.message : String(error)}`);
      }
      return { ok: true, sessionId, queued: true };
    } catch (error) {
      return gap(`能力使用上下文交付异常：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 按档案读取当前绑定会话的可见工具脱敏描述清单（给 BackgroundService 的 idleToolsProvider 用）。
   * 仅认 `sessions` 里该档案且未释放/未 abort 的 state，并以当前 binding.activeSessionId 指定唯一活跃
   * 会话（严格 1:1；多 state 场景只取 active/bound，不合并、不猜其它档案）；未绑定/无 session/读取失败 ⇒ []。
   * 只返回 `{name, description, hasParameters}` 的副本，不含 parameters 对象/默认值/内部路径/密钥。
   */
  idleToolSchemasOf(archiveId) {
    if (this.disposed) return [];
    const id = trimOr(archiveId, '');
    if (id === '') return [];
    const states = [...this.sessions.values()].filter((state) => (
      state.archiveId === id
      && state.released !== true
      && state.aborted !== true
      && state.scopeTornDown !== true
    ));
    if (states.length === 0) return [];
    let binding;
    try {
      binding = readBinding(this.store, id, this.io);
    } catch {
      return [];
    }
    if (binding === null || !isNonEmptyText(binding.activeSessionId)) return [];
    const active = states.find((state) => state.sessionId === binding.activeSessionId);
    if (!active) return [];
    const schemas = Array.isArray(active.availableToolSchemas) ? active.availableToolSchemas : [];
    return schemas.map((item) => ({
      name: item.name,
      description: item.description,
      hasParameters: item.hasParameters === true,
    }));
  }

  /** live bridge sessions 的只读诊断摘要（不写盘；供 /xinyun/admin/diagnostics 验证工具注册）。 */
  diagnostics() {
    return [...this.sessions.values()].map((state) => ({
      sessionId: state.sessionId,
      archiveId: state.archiveId,
      toolsRegistered: state.toolsRegistered === true,
      toolRegisteredCall: state.toolRegisteredCall === true,
      toolVisibleInScope: state.toolVisibleInScope === true,
      visibleToolNames: [...state.visibleToolNames],
      availableToolSchemas: (Array.isArray(state.availableToolSchemas) ? state.availableToolSchemas : []).map((item) => ({ ...item })),
      toolNames: state.toolsRegistered === true ? [...state.toolNames] : [],
      toolGaps: [...state.toolGaps],
      gaps: [...state.gaps],
      logBlock: state.lastLogBlock === null ? null : structuredClone(state.lastLogBlock),
      memoryV2: this.committer !== null && this.committer !== undefined && typeof this.committer.memoryV2LastOf === 'function'
        ? (() => {
          const reading = this.committer.memoryV2LastOf(state.archiveId);
          return reading === null || reading === undefined ? null : structuredClone(reading);
        })()
        : null,
      preparedQueryText: state.preparedQueryText,
      openingReplace: state.lastOpeningReplace === null || state.lastOpeningReplace === undefined
        ? null
        : structuredClone(state.lastOpeningReplace),
      contextReset: state.lastContextReset === null || state.lastContextReset === undefined
        ? null
        : structuredClone(state.lastContextReset),
    }));
  }

  /** 只读诊断快照（不落盘）。 */
  inspect(sessionId) {
    const id = trimOr(sessionId, '');
    const state = this.sessions.get(id);
    if (!state) return null;
    const pending = state.pendingCommit;
    return {
      sessionId: state.sessionId,
      archiveId: state.archiveId,
      workspacePath: state.workspacePath,
      bound: !state.released,
      stableHash: state.stableHash,
      stableText: state.stableText,
      contextText: state.contextText,
      preparedQueryText: state.preparedQueryText,
      logBlock: state.lastLogBlock === null ? null : structuredClone(state.lastLogBlock),
      idleOutbox: state.lastIdleOutbox === null ? null : structuredClone(state.lastIdleOutbox),
      gaps: [...state.gaps],
      materialsReady: state.materialsReady,
      materialPreparations: state.materialPreparations,
      turnSnapshot: state.turnSnapshot === null ? null : { ...state.turnSnapshot },
      committedTurns: state.committedTurns,
      replayedCommits: state.replayedCommits,
      skippedTurns: state.skippedTurns,
      lastSkippedTurn: state.lastSkippedTurn === null ? null : structuredClone(state.lastSkippedTurn),
      lastAssistantTextCount: state.lastAssistantTextCount,
      memoryWrites: state.memoryWrites,
      memoryDuplicates: state.memoryDuplicates,
      speechMemoryWrites: state.speechMemoryWrites,
      speechMemoryDuplicates: state.speechMemoryDuplicates,
      memoryRecalls: state.memoryRecalls,
      memoryInjections: state.memoryInjections,
      lastMemoryWrite: state.lastMemoryWrite === null ? null : structuredClone(state.lastMemoryWrite),
      lastSpeechMemoryWrite: state.lastSpeechMemoryWrite === null ? null : structuredClone(state.lastSpeechMemoryWrite),
      experienceMemoryWrites: Number.isInteger(state.experienceMemoryWrites) ? state.experienceMemoryWrites : 0,
      experienceMemoryDuplicates: Number.isInteger(state.experienceMemoryDuplicates) ? state.experienceMemoryDuplicates : 0,
      lastExperienceMemory: state.lastExperienceMemory === null || state.lastExperienceMemory === undefined
        ? null
        : structuredClone(state.lastExperienceMemory),
      lastMemoryRecall: state.lastMemoryRecall === null ? null : structuredClone(state.lastMemoryRecall),
      lastCommit: state.lastCommit === null ? null : structuredClone(state.lastCommit),
      lastCommitError: state.lastCommitError === null ? null : errorInfo(state.lastCommitError),
      lastRefreshError: state.lastRefreshError ?? null,
      worldLine: state.lastWorldLine === null ? null : structuredClone(state.lastWorldLine),
      openingReplace: state.lastOpeningReplace === null || state.lastOpeningReplace === undefined
        ? null
        : structuredClone(state.lastOpeningReplace),
      contextReset: state.lastContextReset === null || state.lastContextReset === undefined
        ? null
        : structuredClone(state.lastContextReset),
      titleSync: {
        last: state.lastTitleSync === null ? null : structuredClone(state.lastTitleSync),
        gaps: this.titleSync.gaps.filter((gap) => gap.archiveId === state.archiveId || gap.sessionId === state.sessionId).map((gap) => ({ ...gap })),
      },
      usher: state.lastUsher === null ? null : structuredClone(state.lastUsher),
      sleepGate: state.lastSleepGate === null ? null : structuredClone(state.lastSleepGate),
      sleepWake: state.lastSleepWake === null || state.lastSleepWake === undefined
        ? null
        : structuredClone(state.lastSleepWake),
      sleepGateFallbacks: state.sleepGateFallbacks,
      tools: {
        registered: state.toolsRegistered === true,
        toolRegisteredCall: state.toolRegisteredCall === true,
        toolVisibleInScope: state.toolVisibleInScope === true,
        visibleToolNames: [...state.visibleToolNames],
        availableToolSchemas: (Array.isArray(state.availableToolSchemas) ? state.availableToolSchemas : []).map((item) => ({ ...item })),
        names: state.toolsRegistered === true ? [...state.toolNames] : [],
        expected: [...ROLE_TOOL_NAMES],
        gaps: [...state.toolGaps],
      },
      pendingCommit: pending === null ? null : {
        messageId: pending.messageId,
        status: pending.status,
        attempts: pending.attempts,
        error: pending.error === null ? null : errorInfo(pending.error),
        receipt: pending.receipt === null ? null : structuredClone(pending.receipt),
      },
    };
  }
}

const composeContextText = (base, idle) => {
  const baseText = typeof base === 'string' ? base : '';
  if (!isNonEmptyText(idle)) return baseText;
  return isNonEmptyText(baseText) ? `${baseText}\n\n${idle}` : idle;
};

function errorInfo(error) {
  if (isRecord(error) && typeof error.toJSON === 'function') return error.toJSON();
  if (error instanceof Error) return { message: error.message, ...(isRecord(error) ? error : {}) };
  if (isRecord(error)) return { ...error };
  return { message: String(error) };
}

export function createLoopBridge(options) {
  const bridge = new LoopBridge(options);
  const registered = bridge.register();
  return { bridge, registered };
}
