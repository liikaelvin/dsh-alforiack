/**
 * lib/dsh-llm-port.js —— DSH `ctx.llm` → 首轮 speech 调用端口（M1-C1）
 *
 * 设计要点：
 *  - **显式接线**：只使用公开 `ctx.llm.stream(options)`、`ctx.llm.resolveModelInfo(provider, model)`
 *    与 `ctx.agentDefaultModel.currentSelection()`；不走 `prepareCall`（真实路由会做 callConfig
 *    相等性校验并物化默认值，直传 options 会抛 INVALID_PREPARED_CALL，见 REVIEW-M1 B-1），
 *    不读进程 cwd、不读全局配置、不安装插件。
 *  - **直连路径范围（H-1）**：本端口只用于首轮验证；M2 接入 DSH agent loop 前不得用于多轮对话
 *    （绕开 session log，模型可见内容不可重建）。
 *  - **reasoningEffort（H-3）**：默认不传；仅当 selection/config 显式给出时，先经
 *    `resolveModelInfo` 校验合法 effort，不支持时 medium→high 映射或省略并记 gap，
 *    绝不把非法值发给路由。
 *  - **流式映射**：`text-delta` 累积为台词并回调 `onDelta`；`reasoning-delta` 只回调 `onReasoning`
 *    （不混入台词）；`finish.reason.kind === 'error' | 'aborted'` 均拒绝。
 *  - **超时**：把 `deadline`（绝对时刻；支持 `{epochSeconds}` / `{epochMs}` / 数字）或
 *    `timeoutMs` 转成 `AbortController`，通过 `signal` 传给宿主调用，并在超时后拒绝
 *    `LLM_TIMEOUT`（即使底层流不响应 signal 也会由竞速拒绝）。
 *  - **路由**：`provider`/`model` 优先取配置，缺省取 `agentDefaultModel.currentSelection()`；
 *    两者都无 ⇒ 拒绝 `LLM_CONFIG_MISSING`。
 */
import { XinyunError } from './errors.js';
import { readService } from './host-service.js';

export const DEFAULT_TIMEOUT_MS = 120_000;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const firstText = (...values) => {
  for (const value of values) {
    if (isNonEmptyText(value)) return value.trim();
  }
  return '';
};

function readSelection(ctx) {
  try {
    const defaultModel = readService(ctx, 'agentDefaultModel');
    const raw = defaultModel?.currentSelection?.();
    return isRecord(raw) ? raw : null;
  } catch {
    return null;
  }
}

/** 兼容 Number / {epochSeconds} / {epochMs} / {__kind:'timestamp', epochSeconds} 的绝对截止时刻。 */
export function deadlineToEpochMs(deadline) {
  if (deadline === undefined || deadline === null) return null;
  if (typeof deadline === 'number' && Number.isFinite(deadline)) {
    // 小于 1e12 视为 epoch 秒（与 { epochSeconds } 同口径），否则视为 epoch 毫秒。
    return deadline < 1e12 ? deadline * 1000 : deadline;
  }
  if (isRecord(deadline)) {
    if (typeof deadline.epochMs === 'number' && Number.isFinite(deadline.epochMs)) return deadline.epochMs;
    if (typeof deadline.epochSeconds === 'number' && Number.isFinite(deadline.epochSeconds)) return deadline.epochSeconds * 1000;
  }
  return null;
}

function failureMessage(failure) {
  if (isNonEmptyText(failure)) return failure.trim();
  if (failure instanceof Error && isNonEmptyText(failure.message)) return failure.message;
  if (isRecord(failure)) {
    if (isNonEmptyText(failure.message)) return failure.message.trim();
    if (isNonEmptyText(failure.code)) return failure.code.trim();
    if (isNonEmptyText(failure.reason)) return failure.reason.trim();
  }
  return '模型调用失败';
}

function failureDetail(failure) {
  if (!isRecord(failure)) return undefined;
  const detail = {};
  if (isNonEmptyText(failure.code)) detail.failureCode = failure.code.trim();
  if (typeof failure.status === 'number' && Number.isFinite(failure.status)) detail.status = failure.status;
  if (isNonEmptyText(failure.requestId)) detail.requestId = failure.requestId.trim();
  return Object.keys(detail).length > 0 ? detail : undefined;
}

function llmError(code, message, options = {}) {
  return new XinyunError(code, message, {
    stage: 'speech',
    retryable: options.retryable ?? (code === 'LLM_ERROR' || code === 'LLM_TIMEOUT'),
    ...(options.detail === undefined ? {} : { detail: options.detail }),
    ...(options.cause === undefined ? {} : { cause: options.cause }),
  });
}

function timeoutError() {
  return llmError('LLM_TIMEOUT', '模型调用超时（deadline 已到，已中止）', { retryable: true });
}

function abortError() {
  return llmError('LLM_ABORTED', '模型调用已中止', { retryable: false });
}

/**
 * @param {unknown} ctx 宿主上下文（要求暴露公开 ctx.llm.stream；可选 ctx.llm.resolveModelInfo）
 * @param {{
 *   provider?: string, model?: string, reasoningEffort?: string,
 *   temperature?: number, maxTokens?: number, stop?: string[],
 *   timeoutMs?: number, deadline?: unknown,
 *   onDelta?: (text: string) => void, onReasoning?: (text: string) => void,
 *   onGap?: (gap: string) => void,
 *   now?: () => number, sessionId?: string,
 * }} [options]
 */
export function createDshLlmPort(ctx, options = {}) {
  const config = isRecord(options) ? options : {};
  // 宿主可选服务：调用时再经 ctx.get 读取，apply/构造期不缓存（服务晚到/热替换仍可用）。
  const gaps = [];
  const recordGap = (gap) => {
    if (!isNonEmptyText(gap)) return;
    gaps.push(gap);
    if (typeof config.onGap === 'function') {
      try { config.onGap(gap); } catch { /* gap 回调失败不掩盖主流程 */ }
    }
  };

  function resolveRoute(extra = {}) {
    const selection = readSelection(ctx);
    const provider = firstText(config.provider, extra.provider, selection?.provider);
    const model = firstText(config.model, selection?.model, extra.model);
    const reasoningEffort = firstText(config.reasoningEffort, selection?.reasoningEffort);
    return {
      provider,
      model,
      ...(reasoningEffort === '' ? {} : { reasoningEffort }),
    };
  }

  function controlsOf() {
    const controls = {};
    if (typeof config.temperature === 'number' && Number.isFinite(config.temperature)) controls.temperature = config.temperature;
    if (typeof config.maxTokens === 'number' && Number.isFinite(config.maxTokens) && config.maxTokens > 0) controls.maxTokens = config.maxTokens;
    if (Array.isArray(config.stop) && config.stop.every((item) => typeof item === 'string')) controls.stop = [...config.stop];
    return controls;
  }

  function requestedEffort() {
    return firstText(config.reasoningEffort, readSelection(ctx)?.reasoningEffort);
  }

  /**
   * H-3：校验并归一化 reasoningEffort。默认不传；无法校验/不支持时省略并记 gap。
   * @returns {Promise<{effort?: string}>}
   */
  async function resolveReasoningEffort(requested, route, signal, abortPromise) {
    if (requested === '') return {};
    const llm = readService(ctx, 'llm');
    if (typeof llm?.resolveModelInfo !== 'function') {
      recordGap(`reasoningEffort：宿主未提供 resolveModelInfo，无法校验 ${requested}，已省略（${route.provider}/${route.model}）`);
      return {};
    }
    let info;
    try {
      info = await Promise.race([
        Promise.resolve().then(() => llm.resolveModelInfo(route.provider, route.model, signal)),
        abortPromise,
      ]);
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      recordGap(`reasoningEffort：resolveModelInfo 校验 ${requested} 失败，已省略（${route.provider}/${route.model}：${failureMessage(error)}）`);
      return {};
    }
    const reasoning = isRecord(info) ? info.reasoning : null;
    const efforts = new Set();
    if (isRecord(reasoning) && Array.isArray(reasoning.efforts)) {
      for (const item of reasoning.efforts) {
        const id = typeof item === 'string'
          ? item.trim()
          : (isRecord(item) && typeof item.id === 'string' ? item.id.trim() : '');
        if (id !== '') efforts.add(id);
      }
    }
    if (efforts.has(requested)) return { effort: requested };
    if (requested === 'medium' && efforts.has('high')) {
      recordGap(`reasoningEffort：medium 不受支持，已按裁定映射为 high（${route.provider}/${route.model}）`);
      return { effort: 'high' };
    }
    recordGap(`reasoningEffort：${requested} 不受支持，已省略（${route.provider}/${route.model}）`);
    return {};
  }

  async function speech(args = {}) {
    const input = isRecord(args) ? args : {};
    const userMessage = typeof input.userMessage === 'string' ? input.userMessage : '';
    if (userMessage.trim() === '') {
      throw new XinyunError('INVALID_INPUT', 'speech 需要非空 userMessage', { stage: 'speech', retryable: false });
    }
    const llm = readService(ctx, 'llm');
    if (typeof llm?.stream !== 'function') {
      throw new XinyunError('LLM_UNAVAILABLE', '宿主 ctx.llm 未提供公开 stream', { stage: 'speech', retryable: false });
    }

    const route = resolveRoute(input);
    if (route.provider === '' || route.model === '') {
      throw new XinyunError('LLM_CONFIG_MISSING', '未解析到 provider/model（配置与 agentDefaultModel.currentSelection() 均为空）', {
        stage: 'speech', retryable: false, detail: { provider: route.provider || null, model: route.model || null },
      });
    }

    const systemParts = [input.stableSystem, input.dynamicContext]
      .filter((part) => typeof part === 'string' && part.trim() !== '');
    const system = systemParts.join('\n\n');
    const messages = Object.freeze([
      Object.freeze({
        role: 'user',
        content: Object.freeze([Object.freeze({ type: 'text', text: userMessage })]),
      }),
    ]);

    const onDelta = typeof input.onDelta === 'function' ? input.onDelta : (typeof config.onDelta === 'function' ? config.onDelta : null);
    const onReasoning = typeof input.onReasoning === 'function' ? input.onReasoning : (typeof config.onReasoning === 'function' ? config.onReasoning : null);

    const now = typeof config.now === 'function' ? Number(config.now()) : Date.now();
    const baseNow = Number.isFinite(now) ? now : Date.now();
    let deadlineMs = deadlineToEpochMs(input.deadline ?? config.deadline);
    const explicitTimeout = typeof input.timeoutMs === 'number' && Number.isFinite(input.timeoutMs) && input.timeoutMs > 0
      ? input.timeoutMs
      : (typeof config.timeoutMs === 'number' && Number.isFinite(config.timeoutMs) && config.timeoutMs > 0
        ? config.timeoutMs
        : DEFAULT_TIMEOUT_MS);
    const timeoutDeadline = baseNow + explicitTimeout;
    deadlineMs = deadlineMs === null ? timeoutDeadline : Math.min(deadlineMs, timeoutDeadline);

    let rejectAbort;
    const abortPromise = new Promise((_, reject) => { rejectAbort = reject; });
    abortPromise.catch(() => {});

    const controller = new AbortController();
    let timedOut = false;
    let timer = null;
    let externalSignal = null;
    let onExternalAbort = null;

    const abortWithTimeout = () => {
      timedOut = true;
      controller.abort();
    };
    controller.signal.addEventListener('abort', () => {
      rejectAbort(timedOut ? timeoutError() : abortError());
    }, { once: true });

    const external = input.signal instanceof AbortSignal
      ? input.signal
      : (config.signal instanceof AbortSignal ? config.signal : null);
    if (external !== null) {
      externalSignal = external;
      onExternalAbort = () => controller.abort();
      if (external.aborted) controller.abort();
      else external.addEventListener('abort', onExternalAbort, { once: true });
    }

    if (!controller.signal.aborted) {
      const remaining = deadlineMs - baseNow;
      if (remaining <= 0) {
        queueMicrotask(abortWithTimeout);
      } else {
        timer = setTimeout(abortWithTimeout, remaining);
      }
    }

    const inputGap = typeof input.onGap === 'function' ? input.onGap : null;
    const reportGap = (gap) => {
      if (inputGap !== null) {
        try { inputGap(gap); } catch { /* gap 回调失败不掩盖主流程 */ }
      }
    };
    let earlierGaps = gaps.length;

    let text = '';
    try {
      const effort = await resolveReasoningEffort(requestedEffort(), route, controller.signal, abortPromise);
      const callOptions = {
        provider: route.provider,
        model: route.model,
        system,
        messages,
        signal: controller.signal,
        ...controlsOf(),
        ...(effort.effort === undefined ? {} : { reasoningEffort: effort.effort }),
        ...(isNonEmptyText(input.sessionId) ? { sessionId: input.sessionId.trim() }
          : (isNonEmptyText(config.sessionId) ? { sessionId: config.sessionId.trim() } : {})),
      };
      while (earlierGaps < gaps.length) {
        reportGap(gaps[earlierGaps]);
        earlierGaps += 1;
      }

      // B-1：统一走公开 ctx.llm.stream(options)，不再使用 prepareCall（真实路由有
      // callConfigEquals 校验并物化默认 effort/maxTokens，prepareCall 路径会必抛 INVALID_PREPARED_CALL）。
      const iterable = llm.stream(callOptions);
      if (!iterable || typeof iterable[Symbol.asyncIterator] !== 'function') {
        throw llmError('LLM_ERROR', 'ctx.llm 未返回异步可迭代流', { retryable: false });
      }
      const iterator = iterable[Symbol.asyncIterator]();
      while (true) {
        const step = await Promise.race([iterator.next(), abortPromise]);
        if (step.done) break;
        const chunk = step.value;
        if (!isRecord(chunk)) continue;
        if (chunk.type === 'text-delta') {
          if (typeof chunk.text === 'string') {
            text += chunk.text;
            if (onDelta !== null) onDelta(chunk.text);
          }
          continue;
        }
        if (chunk.type === 'reasoning-delta') {
          if (typeof chunk.text === 'string' && onReasoning !== null) onReasoning(chunk.text);
          continue;
        }
        if (chunk.type === 'finish') {
          const reason = chunk.reason;
          const kind = isRecord(reason) ? reason.kind : undefined;
          if (kind === 'error') {
            const failure = reason.failure;
            throw llmError('LLM_ERROR', failureMessage(failure), { detail: failureDetail(failure), cause: failure instanceof Error ? failure : undefined });
          }
          if (kind === 'aborted') {
            if (timedOut) throw timeoutError();
            const failure = reason.failure;
            throw llmError('LLM_ABORTED', failureMessage(failure), { retryable: false, detail: failureDetail(failure), cause: failure instanceof Error ? failure : undefined });
          }
          continue;
        }
      }
      while (earlierGaps < gaps.length) {
        reportGap(gaps[earlierGaps]);
        earlierGaps += 1;
      }
      if (timedOut) throw timeoutError();
      if (controller.signal.aborted) throw abortError();
      return text;
    } catch (error) {
      if (timedOut && !(error instanceof XinyunError && error.code === 'LLM_TIMEOUT')) throw timeoutError();
      if (error instanceof XinyunError) throw error;
      if (controller.signal.aborted && !timedOut) throw abortError();
      throw llmError('LLM_ERROR', `模型流失败：${failureMessage(error)}`, { cause: error });
    } finally {
      if (timer !== null) clearTimeout(timer);
      if (externalSignal !== null && onExternalAbort !== null) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  async function modelAvailable(args = {}) {
    const llm = readService(ctx, 'llm');
    if (typeof llm?.stream !== 'function') return false;
    const extra = isRecord(args) ? args : {};
    const selection = readSelection(ctx);
    const provider = firstText(config.provider, selection?.provider);
    const model = firstText(config.model, selection?.model);
    if (provider === '' || model === '') return false;
    const requested = isNonEmptyText(extra.model) ? extra.model.trim() : '';
    if (requested !== '' && requested !== model) return false;
    if (typeof llm?.resolveModelInfo === 'function') {
      try {
        const info = await llm.resolveModelInfo(provider, model);
        if (!isRecord(info) || info.id !== model) return false;
        if (info.provider !== undefined && info.provider !== provider) return false;
        return true;
      } catch (error) {
        recordGap(`modelAvailable：resolveModelInfo 探测失败（${provider}/${model}：${failureMessage(error)}）`);
        return false;
      }
    }
    // 旧宿主无 resolveModelInfo：回退 provider 列表检查，并记录未做真探测。
    recordGap('modelAvailable：ctx.llm.resolveModelInfo 不可用，回退 provider 列表检查（未做真探测）');
    if (typeof llm?.listProviders === 'function') {
      try {
        const providers = llm.listProviders();
        if (Array.isArray(providers)) {
          const ok = providers.some((item) => (typeof item === 'string' ? item : item?.id) === provider);
          if (!ok) return false;
        }
      } catch {
        return false;
      }
    }
    return true;
  }

  return Object.freeze({
    speech,
    modelAvailable,
    resolveRoute: () => resolveRoute({}),
    selection: () => readSelection(ctx),
    gaps: () => [...gaps],
  });
}

export default createDshLlmPort;
