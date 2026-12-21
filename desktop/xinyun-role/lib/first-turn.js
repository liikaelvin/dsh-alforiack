/**
 * lib/first-turn.js —— 首轮纵切编排（M0-2 §4.1/§4.2、A5–A8 / F1–F10）
 *
 * 时序：claim messageId → 预检 → 取提示词 → 调 speech（依赖注入）→ 校验台词
 *      → 单写者原子提交（轮档 / 聊天记录 / snapshot / 提交账本）→ 幂等回执。
 *
 * M2-A 起：共享的提交逻辑已拆到 `lib/turn-committer.js`（TurnCommitter），
 * 正式多轮 speech 走 DSH agent loop（`lib/loop-bridge.js`）也复用同一个 committer；
 * 本文件的直连 `ctx.llm` speech 路径**仅保留用于首轮验证（H-1 范围）**。
 *
 * 关键不变量：
 *  - 预检失败 / 台词不合规：**不写盘、不推进 turn**，错误以 XinyunError 可见；
 *  - 同一 (archiveId, sessionId, messageId) 已 committed：直接回放，**不二次调模型**；
 *  - 提交在档案锁内完成，`turn-commit.json` 先写 `prepared`（含台词文本+txid）再落文件，
 *    snapshot 最后原子写；崩溃后重跑复用 prepared 台词，不重新调模型，文件按 hash 幂等跳过；
 *  - 同 messageId 并发投递按单飞串行化（M-1），只调一次模型；
 *  - 所有路径由注入的 store/runtimeDir/dataDir 推导，不依赖 cwd。
 *
 * ⚠ H-1 范围裁定：本模块的直连 speech 路径（绕过 DSH agent loop / session log）**仅限首轮验证**，
 * 正式多轮对话必须走 `lib/loop-bridge.js`（DSH session 自身派生历史）。
 */
import { readJsonFile } from '../../../app/dist/core/cache/atomic.js';

import { XinyunError } from './errors.js';
import { hashCanonical } from './archive-store.js';
import { preflight as runPreflight, assertPreflightOk } from './preflight.js';
import { loadSync } from './lazy-load.js';
import { buildSpeechPrompt } from './speech-prompt.js';
import {
  TurnCommitter,
  TURN_COMMIT_SCHEMA,
  TURN_FILE_SCHEMA,
  CHAT_LOG_SCHEMA,
  CHAT_LOG_MAX_LINES,
  defaultValidateSpeech,
} from './turn-committer.js';

/** M-1：进程内单飞表（按账本路径+消息键），并发同 messageId 只触发一次模型调用。 */
const INFLIGHT = new Map();
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 诊断用：当前在飞表大小（正常应为 0；测试/排查泄漏）。 */
export function firstTurnInflightSize() {
  return INFLIGHT.size;
}

export class FirstTurnRunner extends TurnCommitter {
  /**
   * @param {{
   *   store: import('./archive-store.js').ArchiveStore,
   *   dataDir: string,
   *   speech: (args: object) => Promise<string> | string,
   *   io?: typeof NODE_IO,
   *   clock?: () => number,
   *   nowIso?: () => string,
   *   runtimeDirFor?: (archiveId: string) => string,
   *   buildPrompt?: Function,
   *   runPreflight?: Function,
   *   preflightDeps?: object,
   *   modelAvailable?: (args: {model?: string, sessionId?: string}) => boolean | Promise<boolean>,
   *   validateSpeech?: Function,
   *   maxReplyChars?: number,
   *   tier?: 'local' | 'cloud',
   *   ownerSessionId?: string,
   * }} options
   */
  constructor(options = {}) {
    super({ ...options, ownerSessionId: options.ownerSessionId ?? 'first-turn' });
    this.speech = options.speech ?? null;
    this.buildPrompt = options.buildPrompt ?? buildSpeechPrompt;

    const pfDeps = options.preflightDeps ?? {};
    this.modelAvailable = typeof options.modelAvailable === 'function' ? options.modelAvailable : null;
    this.preflightDeps = {
      store: this.store,
      readJson: (file) => readJsonFile(file, this.io),
      dataDir: this.dataDir,
      ...(this.modelAvailable === null ? {} : { modelAvailable: this.modelAvailable }),
      ...pfDeps,
    };
    this.runPreflight = options.runPreflight ?? (async (input) => assertPreflightOk(await runPreflight(input, this.preflightDeps)));

    // 生命周期：外部 signal（插件卸载 abort）或 dispose() 取消在飞首轮运行/模型调用。
    this._disposed = false;
    this._abort = new AbortController();
    this._ownedInflight = new Map();
    this._externalSignal = options.signal instanceof AbortSignal ? options.signal : null;
    this._externalAbortListener = null;
    if (this._externalSignal !== null) {
      if (this._externalSignal.aborted) this._abort.abort();
      else {
        this._externalAbortListener = () => this._abort.abort();
        this._externalSignal.addEventListener('abort', this._externalAbortListener, { once: true });
      }
    }
  }

  /** 生命周期清理：取消在飞 speech/提交，移除外部 abort 监听（幂等）。 */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this._externalSignal !== null && this._externalAbortListener !== null) {
      try { this._externalSignal.removeEventListener('abort', this._externalAbortListener); } catch { /* 监听清理失败不阻断 abort */ }
    }
    this._externalAbortListener = null;
    this._abort.abort();
    // 释放本运行器拥有的在飞表单飞项（取消后不再让旧操作阻塞后续/泄漏引用）。
    for (const [flightKey, pending] of this._ownedInflight) {
      if (INFLIGHT.get(flightKey) === pending) INFLIGHT.delete(flightKey);
    }
    this._ownedInflight.clear();
  }

  /**
   * 首轮执行。
   * @param {{archiveId: string, sessionId: string, messageId: string, userMessage: string,
   *          cwd: string, agentPreset: unknown, model: string, maxReplyChars?: number}} input
   */
  async run(input = {}) {
    if (this._disposed || this._abort.signal.aborted) {
      throw new XinyunError('RUNNER_DISPOSED', '首轮运行器已释放（插件已卸载/热更新），拒绝启动新的首轮', {
        stage: 'commit', retryable: false,
      });
    }
    const archiveId = typeof input.archiveId === 'string' ? input.archiveId.trim() : '';
    const sessionId = typeof input.sessionId === 'string' && input.sessionId !== '' ? input.sessionId : null;
    const messageId = typeof input.messageId === 'string' && input.messageId !== '' ? input.messageId : null;
    if (archiveId === '' || sessionId === null || messageId === null) {
      throw new XinyunError('INVALID_INPUT', '首轮需要显式 archiveId / sessionId / messageId', { stage: 'commit', retryable: false, detail: { archiveId, sessionId, messageId } });
    }
    if (typeof input.userMessage !== 'string' || input.userMessage.trim() === '') {
      throw new XinyunError('INVALID_INPUT', '用户消息不能为空（入口应拦截空串）', { stage: 'commit', retryable: false });
    }
    const userMessage = input.userMessage.trim();
    const textHash = hashCanonical({ userMessage });
    const key = `${archiveId}:${sessionId}:${messageId}`;
    const { runtimeDir, ledgerPath } = this._ledgerOf(archiveId);
    const flightKey = `${ledgerPath}::${key}`;

    // M-1 单飞：同 messageId 已有请求在途 ⇒ 等它完成后再按持久账本判定（已提交即回放，不二次调模型）。
    const active = INFLIGHT.get(flightKey);
    if (active !== undefined) {
      try { await active; } catch { /* 前一次失败：允许本次独立重试 */ }
    }
    const pending = this._execute({
      archiveId, sessionId, messageId, userMessage, textHash, key, runtimeDir, ledgerPath,
      cwd: input.cwd, agentPreset: input.agentPreset, model: input.model, maxReplyChars: input.maxReplyChars,
    });
    INFLIGHT.set(flightKey, pending);
    this._ownedInflight.set(flightKey, pending);
    try {
      return await pending;
    } finally {
      if (INFLIGHT.get(flightKey) === pending) INFLIGHT.delete(flightKey);
      if (this._ownedInflight.get(flightKey) === pending) this._ownedInflight.delete(flightKey);
    }
  }

  async _execute(ctx) {
    const assertActive = () => {
      if (this._disposed || this._abort.signal.aborted) {
        throw new XinyunError('LLM_ABORTED', '首轮运行已中止（插件/运行器已释放）', {
          stage: 'commit', retryable: false, archiveId: ctx.archiveId, sessionId: ctx.sessionId,
        });
      }
    };
    assertActive();
    const { archiveId, sessionId, messageId, userMessage, textHash, key, runtimeDir, ledgerPath } = ctx;
    // ① claim messageId：读持久账本，已 committed 直接回放（绝不二次调模型）。
    const before = this._readLedger(ledgerPath);
    const claimed = isRecord(before.entries?.[key]) ? before.entries[key] : null;
    if (claimed?.phase === 'committed') {
      if (claimed.textHash !== textHash) {
        throw new XinyunError('MESSAGE_ID_CONFLICT', `messageId=${messageId} 已提交但内容不同`, {
          stage: 'commit', retryable: false, archiveId, sessionId, detail: { messageId, expected: claimed.textHash, actual: textHash },
        });
      }
      return { ...structuredClone(claimed.receipt ?? {}), duplicate: true, replayed: true };
    }

    // ② 预检：失败即抛，不进模型（runPreflight 内部不会调 speech）。
    await this.runPreflight({
      archiveId, sessionId, messageId, cwd: ctx.cwd, agentPreset: ctx.agentPreset, model: ctx.model,
    });
    assertActive();

    // ③ 提示词：构建前刷新当前时刻世界行（失败只记诊断，不阻断对话）；首轮封闭材料，不塞对话日志。
    // 直连 speech 不带 tools ⇒ M-5：首轮提示词不得承诺"四件工具"（toolsEnabled:false）。
    const nowSeconds = this._nowSeconds();
    try {
      loadSync('./world-line.js').refreshWorldLine({
        runtimeDir, dataDir: this.dataDir, nowSeconds, io: this.io,
      });
    } catch { /* 世界行读取/写盘失败不阻断本轮对话 */ }
    const prompt = await this.buildPrompt({
      runtimeDir,
      dataDir: this.dataDir,
      nowSeconds,
      firstRound: true,
      toolsEnabled: false,
    });
    assertActive();
    const stableSystem = prompt?.stableSystem ?? '';
    const dynamicContext = prompt?.dynamicContext ?? '';
    const stableHash = prompt?.stableHash ?? null;
    const gaps = Array.isArray(prompt?.gaps) ? [...prompt.gaps] : [];

    // ④ 台词：prepared 已存台词时复用（崩溃恢复，绝不重新调模型）；否则调注入的 speech 一次。
    let speechText;
    let reusedSpeech = false;
    if (claimed?.phase === 'prepared' && typeof claimed.speech === 'string' && claimed.speech !== '') {
      if (claimed.textHash !== textHash) {
        throw new XinyunError('MESSAGE_ID_CONFLICT', `messageId=${messageId} 处于未完成提交但内容不同`, {
          stage: 'commit', retryable: false, archiveId, sessionId, detail: { messageId, expected: claimed.textHash, actual: textHash },
        });
      }
      speechText = claimed.speech;
      reusedSpeech = true;
    } else {
      if (typeof this.speech !== 'function') {
        throw new XinyunError('SPEECH_UNAVAILABLE', '未注入 speech 端口（依赖注入，不允许隐式调用模型）', { stage: 'speech', retryable: false });
      }
      let produced;
      try {
        produced = await this.speech({
          stableSystem, dynamicContext, userMessage, archiveId, sessionId, messageId, model: ctx.model,
          signal: this._abort.signal,
          onGap: (gap) => {
            if (typeof gap === 'string' && gap.trim() !== '') gaps.push(gap.trim());
          },
        });
      } catch (error) {
        if (error instanceof XinyunError) throw error;
        if (this._disposed || this._abort.signal.aborted) {
          throw new XinyunError('LLM_ABORTED', '首轮模型调用已中止（插件/运行器已释放）', {
            stage: 'speech', retryable: false, archiveId, sessionId, cause: error,
          });
        }
        throw new XinyunError('MODEL_ERROR', `speech 调用失败：${error instanceof Error ? error.message : String(error)}`, {
          stage: 'speech', retryable: true, archiveId, sessionId, cause: error,
        });
      }
      if (this._disposed || this._abort.signal.aborted) {
        throw new XinyunError('LLM_ABORTED', '首轮模型调用已中止（插件/运行器已释放）', {
          stage: 'speech', retryable: false, archiveId, sessionId,
        });
      }
      if (typeof produced !== 'string' || produced.trim() === '') {
        throw new XinyunError('SPEECH_INVALID', 'speech 端口返回空文本', { stage: 'speech', retryable: true, detail: { produced } });
      }
      speechText = produced;
    }

    // ⑤⑥ 提交前台词校验 + 单写者原子提交（与 loop 路径共用 TurnCommitter）。
    // 提交前也检查释放状态，避免卸载后继续写档案。
    if (this._disposed || this._abort.signal.aborted) {
      throw new XinyunError('LLM_ABORTED', '首轮运行已中止（插件/运行器已释放）', {
        stage: 'commit', retryable: false, archiveId, sessionId,
      });
    }
    return this.commitTurn({
      archiveId, sessionId, messageId, userMessage, speech: speechText,
      stableHash, gaps, reusedSpeech, model: ctx.model,
      signal: this._abort.signal,
      ...(Number.isFinite(ctx.maxReplyChars) ? { maxReplyChars: ctx.maxReplyChars } : {}),
    });
  }
}

// 兼容 M1 导出面。
export { TURN_COMMIT_SCHEMA, TURN_FILE_SCHEMA, CHAT_LOG_SCHEMA, CHAT_LOG_MAX_LINES, defaultValidateSpeech };
