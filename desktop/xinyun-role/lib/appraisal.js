/**
 * lib/appraisal.js —— 评价六数（appraisal → emotion）薄适配
 *
 * 复用已编译原实现（不重写算法/不复制数值）：
 *  - `app/dist/core/appraisal-delta.js`：`APPRAISAL_DELTA_SYSTEM` / `APPRAISAL_DELTA_OUTPUT_RULE` /
 *    `parseAppraisalDelta`（严格解析；`d_acceptance` 出现即抛 `AppraisalDeltaError`；
 *    `d_relief` 可选＝缺省未判、不补 0；`surprise` 必须键在、可为 null＝判不了）。
 *  - `app/dist/core/emotion10.js`：`PULLED` / `applyDelta` / `clearInstant`（由 state-advance 调用）。
 *  - 系数唯一来源：`<dataDir>/approved-values-stage3.json` 的 `inertia.push_gain_k`
 *    （与 `app/src/adapters/entry-pipeline.ts:195 EMOTION_PUSH_COEFF_ID` 同一条；本件不自定系数）。
 *
 * 调用口径（与原始设计一致）：
 *  - 每轮只对「她刚收到的那一句」调一次 DSH LLM：
 *      system = APPRAISAL_DELTA_SYSTEM
 *      user   = 那一句话 + APPRAISAL_DELTA_OUTPUT_RULE
 *    温度 0；不建 DSH 会话、不写聊天记录/档案、不读档案/记忆/世界。
 *  - 走 `lib/dsh-llm-port.js` 公开 `ctx.llm.stream`，支持超时与取消信号。
 *  - 失败/模型不可用/缺系数/解析失败一律返回带 `error` + `gaps` 的结果（不编造、不按 0 顶、
 *    不抛断调用方）；由 TurnCommitter 缓存进 prepared 账本、由 state-advance 记 gap 并只回落情绪。
 */
import { join } from 'node:path';

import { readJsonFile, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { createDshLlmPort } from './dsh-llm-port.js';
import { loadSync } from './lazy-load.js';

/** 十维拉动系数的唯一数据件 id（与 `adapters/entry-pipeline.ts:195` 同一条）。 */
export const EMOTION_PUSH_COEFF_ID = 'inertia.push_gain_k';
/** 评价模型调用默认超时（防止提交前模型卡住回合提交；可用配置覆盖）。 */
export const DEFAULT_APPRAISAL_TIMEOUT_MS = 30_000;
export const APPRAISAL_SOURCE_DSH_LLM = 'dsh-llm';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));

const compiledDelta = () => loadSync('../../../app/dist/core/appraisal-delta.js');

/** 原提示词常量（直接透出，供调用方/测试核对，不复制文案）。 */
export function appraisalPromptConstants() {
  const mod = compiledDelta();
  return Object.freeze({
    system: mod.APPRAISAL_DELTA_SYSTEM,
    outputRule: mod.APPRAISAL_DELTA_OUTPUT_RULE,
  });
}

/**
 * 读取十维统一推动系数 `inertia.push_gain_k`（显式 dataDir；不自定/不按 0 顶）。
 * @returns {{coeff: number|null, gap: string|null, source: string|null, file: string}}
 */
export function readPushCoeff(dataDir, io = NODE_IO) {
  const dir = typeof dataDir === 'string' ? dataDir.trim() : '';
  if (dir === '') {
    return { coeff: null, gap: '情绪推动系数读取跳过：未注入 dataDir（不依赖 cwd）', source: null, file: null };
  }
  const file = join(dir, 'approved-values-stage3.json');
  let raw;
  try {
    raw = readJsonFile(file, io);
  } catch (error) {
    return {
      coeff: null,
      gap: `情绪推动系数数据件不可读（${file}）：${errorMessage(error)} ⇒ 不推动（不发明系数、不按 0 顶）`,
      source: null,
      file,
    };
  }
  if (raw === null) {
    return {
      coeff: null,
      gap: `情绪推动系数数据件缺失（${file}，需含 ${EMOTION_PUSH_COEFF_ID}）⇒ 不推动（不发明系数、不按 0 顶）`,
      source: null,
      file,
    };
  }
  if (!isRecord(raw) || !Array.isArray(raw.values)) {
    return {
      coeff: null,
      gap: `情绪推动系数数据件形状不对（${file}：缺 values 数组，需含 ${EMOTION_PUSH_COEFF_ID}）⇒ 不推动（不发明系数）`,
      source: null,
      file,
    };
  }
  const entry = raw.values.find((item) => isRecord(item) && item.id === EMOTION_PUSH_COEFF_ID);
  if (!isRecord(entry)) {
    return {
      coeff: null,
      gap: `情绪推动系数缺失：${file} 无「${EMOTION_PUSH_COEFF_ID}」条目 ⇒ 不推动（不发明系数、不按 0 顶）`,
      source: null,
      file,
    };
  }
  if (typeof entry.value !== 'number' || !Number.isFinite(entry.value)) {
    return {
      coeff: null,
      gap: `情绪推动系数非法：${file}#${EMOTION_PUSH_COEFF_ID} 不是有限数（${JSON.stringify(entry.value) ?? 'undefined'}）⇒ 不推动（不按 0 顶）`,
      source: null,
      file,
    };
  }
  return { coeff: entry.value, gap: null, source: `${file}#${EMOTION_PUSH_COEFF_ID}`, file };
}

function failure({ code, message, source = 'none', name = null, gap = null }) {
  const text = gap ?? `评价六数（appraisal）未完成：${code}：${message}`;
  return {
    delta: null,
    source,
    error: { code, message, ...(name === null ? {} : { name }) },
    gaps: [text],
  };
}

/**
 * 对「她刚收到的那一句」做一次一次性 DSH LLM 评价调用（不建会话、不写聊天/档案）。
 * 任何失败（缺系数、模型不可用、超时、非法 JSON、d_acceptance 等）都转成可见 error/gaps，不抛出。
 *
 * @param {{
 *   ctx: unknown, dataDir: string, userMessage: string,
 *   signal?: AbortSignal, provider?: string, model?: string,
 *   timeoutMs?: number, now?: () => number, io?: object,
 * }} input
 * @returns {Promise<{delta: object|null, source: string, error: {code:string,message:string,name?:string}|null, gaps: string[]}>}
 */
export async function appraiseTurn(input = {}) {
  const sentence = typeof input.userMessage === 'string' ? input.userMessage.trim() : '';
  if (sentence === '') {
    return failure({ code: 'APPRAISAL_INPUT_MISSING', message: '缺少待评价的句子（userMessage 为空）' });
  }
  // 系数先判可见：缺系数时本轮不推动（仍返回可见 gap；不调模型省费用，也不编造 delta）。
  const coeff = readPushCoeff(input.dataDir, input.io ?? NODE_IO);
  if (coeff.coeff === null) {
    return failure({
      code: 'APPRAISAL_COEFF_MISSING',
      message: coeff.gap,
      gap: `评价六数未调用：${coeff.gap}`,
    });
  }

  const mod = compiledDelta();
  const userContent = `${sentence}\n\n${mod.APPRAISAL_DELTA_OUTPUT_RULE}`;
  const now = typeof input.now === 'function' ? input.now : undefined;
  const timeoutMs = Number.isFinite(input.timeoutMs) && input.timeoutMs > 0
    ? input.timeoutMs
    : DEFAULT_APPRAISAL_TIMEOUT_MS;
  const port = createDshLlmPort(input.ctx, {
    temperature: 0,
    timeoutMs,
    ...(isNonEmptyText(input.provider) ? { provider: input.provider.trim() } : {}),
    ...(isNonEmptyText(input.model) ? { model: input.model.trim() } : {}),
    ...(now === undefined ? {} : { now }),
  });

  let reply;
  try {
    reply = await port.speech({
      stableSystem: mod.APPRAISAL_DELTA_SYSTEM,
      // 用户消息＝那一句话＋原输出要求（逐字）；不传聊天/档案材料。
      userMessage: userContent,
      timeoutMs,
      ...(input.signal instanceof AbortSignal ? { signal: input.signal } : {}),
    });
  } catch (error) {
    const code = isNonEmptyText(error?.code) ? error.code : 'APPRAISAL_LLM_FAILED';
    return failure({
      code,
      message: errorMessage(error),
      source: APPRAISAL_SOURCE_DSH_LLM,
      name: isNonEmptyText(error?.name) ? error.name : null,
      gap: `评价六数模型调用失败：${code}：${errorMessage(error)}（本轮不推动情绪，保留回落结果）`,
    });
  }

  try {
    const delta = mod.parseAppraisalDelta(reply);
    return {
      delta: { ...delta },
      source: APPRAISAL_SOURCE_DSH_LLM,
      error: null,
      gaps: [],
    };
  } catch (error) {
    const code = error?.name === 'AppraisalDeltaError' ? 'APPRAISAL_DELTA_INVALID' : 'APPRAISAL_PARSE_FAILED';
    return failure({
      code,
      message: errorMessage(error),
      source: APPRAISAL_SOURCE_DSH_LLM,
      name: isNonEmptyText(error?.name) ? error.name : null,
      gap: `评价六数解析失败：${errorMessage(error)}（本轮不推动情绪，保留回落结果）`,
    });
  }
}

export default { appraiseTurn, readPushCoeff, appraisalPromptConstants, EMOTION_PUSH_COEFF_ID };
