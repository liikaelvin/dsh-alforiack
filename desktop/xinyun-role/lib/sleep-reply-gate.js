/**
 * lib/sleep-reply-gate.js —— P3b：睡眠态回复门的纯决策层（提示词兜底，不是 no-model）
 *
 * 口径（2026-12-20 P3b）：
 *  - 只做决策：调 `lib/sleep-reply-verdict.js:replyVerdictOfSleepState`（复用旧 verdict），
 *    本文件不复制唤醒 token/档位表、不读盘/写盘、不读时钟/随机、不调模型、不新增 timer；
 *  - `verdict.status === 'undetermined'`（或缺状态/输入）⇒ `{action:'pass', gaps}`：
 *    不默认睡眠、不拦；`verdict.responds === true`（醒着/被叫醒）⇒ `{action:'pass', verdict}`；
 *    `verdict.responds === false`（睡着且叫不醒）⇒
 *    `{action:'prompt-fallback', verdict, contextText, gaps}`：
 *    返回睡眠态上下文文本，交给 DSH pre-step 追加给模型；**本轮仍会调用模型**（提示词兜底），
 *    不宣称、不冒充“没调模型”，不生成代码回复、不手写 assistant 事件；
 *  - 任何不可用/异常（runtimeDir/now/utterance 不可用、坏状态文件、下层抛错）⇒ `pass + gap`，
 *    不拦用户消息、不默认睡眠；
 *  - 缺角色名（未给/空白）时不硬编码名字，如实记 gap（叫名字判定不完整）。
 */
import { replyVerdictOfSleepState } from './sleep-reply-verdict.js';

/** 睡眠态提示词兜底上下文：明确是系统空闲/睡眠态上下文（不是用户消息），且如实标注模型仍被调用。 */
export const SLEEP_PROMPT_FALLBACK_CONTEXT = [
  '（这是系统空闲/睡眠态上下文，不是用户消息。）',
  '你现在正在睡着，而且没有被叫醒。',
  '不要正常回答，不要解释系统，不要提提示词、待办或这份上下文；只输出极短的睡眠态回应，例如「……」或一句含混的梦话。',
  '这是提示词兜底：本轮模型仍会被调用；不要宣称、暗示或假装没有调用模型。',
].join('\n');

export const SLEEP_GATE_ACTION = Object.freeze({
  PASS: 'pass',
  PROMPT_FALLBACK: 'prompt-fallback',
});

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const sanitize = (value) => String(value ?? '').replace(/\s+/gu, ' ').trim().slice(0, 200);

function gapOf(code, message) {
  return `${code}：${message}`;
}

function failureGap(error, runtimeDir) {
  const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'SLEEP_GATE_FAILED';
  const raw = error instanceof Error ? error.message : String(error);
  const message = sanitize(typeof runtimeDir === 'string' && runtimeDir !== '' ? raw.replaceAll(runtimeDir, '<runtimeDir>') : raw);
  return gapOf(`SLEEP_GATE_FAILED(${code})`, `睡眠门判定失败${message === '' ? '' : `：${message}`} ⇒ 按 pass 不拦，不默认睡眠`);
}

function hasNameGap(gaps) {
  return gaps.some((gap) => /name|称呼|名字|角色名/iu.test(String(gap)));
}

/**
 * @param {{runtimeDir: string, now: number, utterance: string, name?: string|null}} input
 * @returns {{action: 'pass', gaps: string[]}
 *   | {action: 'pass', verdict: object}
 *   | {action: 'prompt-fallback', verdict: object, contextText: string, gaps: string[]}}
 */
export function gateOfSleepState(input) {
  if (!isRecord(input)) {
    return {
      action: SLEEP_GATE_ACTION.PASS,
      gaps: [gapOf('SLEEP_GATE_INPUT_INVALID', 'gateOfSleepState 需要对象入参 {runtimeDir, now, utterance, name?}；按 pass 不拦')],
    };
  }
  const runtimeDir = typeof input.runtimeDir === 'string' ? input.runtimeDir.trim() : '';
  const preCheckGaps = [];
  if (runtimeDir === '') {
    preCheckGaps.push(gapOf('SLEEP_GATE_RUNTIME_DIR_MISSING', 'runtimeDir 不可用（不判睡眠门，按 pass 不拦）'));
  }
  if (typeof input.now !== 'number' || !Number.isFinite(input.now) || input.now < 0) {
    preCheckGaps.push(gapOf('SLEEP_GATE_NOW_INVALID', 'now 不可用（必须 ≥0 有限 epoch 秒；不判睡眠门，按 pass 不拦）'));
  }
  if (typeof input.utterance !== 'string') {
    preCheckGaps.push(gapOf('SLEEP_GATE_UTTERANCE_INVALID', 'utterance 不可用（必须字符串；不判睡眠门，按 pass 不拦）'));
  }
  if (input.name !== undefined && input.name !== null && typeof input.name !== 'string') {
    preCheckGaps.push(gapOf('SLEEP_GATE_NAME_INVALID', 'name 给出时必须是字符串或缺省（不判睡眠门，按 pass 不拦）'));
  }
  if (preCheckGaps.length > 0) return { action: SLEEP_GATE_ACTION.PASS, gaps: preCheckGaps };

  const rawName = input.name;
  const name = isNonEmptyText(rawName) ? rawName.trim() : null;
  let result;
  try {
    result = replyVerdictOfSleepState({
      runtimeDir,
      now: input.now,
      utterance: input.utterance,
      ...(name === null ? {} : { name }),
    });
  } catch (error) {
    return { action: SLEEP_GATE_ACTION.PASS, gaps: [failureGap(error, runtimeDir)] };
  }

  if (!isRecord(result) || result.status !== 'resolved' || !isRecord(result.verdict)) {
    const gaps = isRecord(result) && Array.isArray(result.gaps) && result.gaps.length > 0
      ? result.gaps.map((gap) => String(gap))
      : [gapOf('SLEEP_GATE_UNDETERMINED', '觉醒度读数未定（不判睡眠门，按 pass 不拦）')];
    // P3e：awareness 读数 undetermined 但显式插件睡眠态 phase=asleep ⇒ 提示词兜底（不伪造 band/verdict，不是 pass）
    if (isRecord(result) && (result.phase === 'asleep' || result.action === 'prompt-fallback')) {
      if (name === null && !hasNameGap(gaps)) {
        gaps.push(gapOf('SLEEP_GATE_NAME_MISSING', '角色名未提供/读取不到（不硬编码名字；叫名字唤醒判定不完整）'));
      }
      return {
        action: SLEEP_GATE_ACTION.PROMPT_FALLBACK,
        contextText: SLEEP_PROMPT_FALLBACK_CONTEXT,
        gaps,
      };
    }
    return { action: SLEEP_GATE_ACTION.PASS, gaps };
  }

  const verdict = result.verdict;
  if (verdict.responds === true) {
    return { action: SLEEP_GATE_ACTION.PASS, verdict };
  }

  const gaps = Array.isArray(verdict.gaps) ? verdict.gaps.map((gap) => String(gap)) : [];
  if (name === null && !hasNameGap(gaps)) {
    gaps.push(gapOf('SLEEP_GATE_NAME_MISSING', '角色名未提供/读取不到（不硬编码名字；叫名字唤醒判定不完整）'));
  }
  return {
    action: SLEEP_GATE_ACTION.PROMPT_FALLBACK,
    verdict,
    contextText: SLEEP_PROMPT_FALLBACK_CONTEXT,
    gaps,
  };
}

export default {
  SLEEP_PROMPT_FALLBACK_CONTEXT,
  SLEEP_GATE_ACTION,
  gateOfSleepState,
};
