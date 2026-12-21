/**
 * lib/sleep-reply-verdict.js —— 「睡着不回」判定层纯适配（P3a）
 *
 * 口径（2026-12-20 P3a）：
 *  - **判定表只有一份**：经 `lib/lazy-load.js` 同步加载已编译旧核心 `app/dist/core/reply.js`，
 *    直接调用其 `awarenessReplyVerdict(reading, utterance)`；本文件不复制 wake token 表、
 *    不复制档位分支、不复制 detail/gap 文案；缺编译产物 ⇒ fail-visible
 *    （抛 `SLEEP_REPLY_VERDICT_COMPILED_MISSING`，不内嵌第二份判定）。
 *  - `replyVerdictOfReading({reading, utterance, wake?})`：把当前
 *    `awarenessReadingOfSleepState` 的 `status/reading/inputs/gaps` 或旧 Resolved 形状
 *    转成旧 `ReplyAwarenessReading`（`status/band/forced/wake/reason`），`utterance` 必须字符串；
 *    `wake` 只接受 `{name, stimuliNeeded, stimuliSoFar}`（缺省/null ⇒ null，**不猜**）；
 *    旧 verdict **原样返回**（含 responds/reason/detail/stimulus/forced/gaps）。
 *  - `replyVerdictOfSleepState({runtimeDir, now, utterance, name?})`：只读调用
 *    `lib/sleep-wake.js:awarenessReadingOfSleepState`；读数 `undetermined`/缺文件 ⇒ 返回结构化
 *    `{status:'undetermined', verdict:null, reason, gaps}`（**不默认正常，也不默认睡着**）；
 *    `resolved` ⇒ 交旧 verdict，返回 `{status:'resolved', verdict, gaps}`。
 *  - **只读纯适配**：不写盘、不改 phase/sleeping/wakeEnergy、不读时钟/随机、不调模型、
 *    不新增 timer；不接 DSH agent/pre-step、不处理 claimed 消息保留/重放、不产生代码回复或
 *    提示词兜底、不接旧睡眠巩固/母题；旧 13 轴不保兼容。
 */
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import { awarenessReadingOfSleepState } from './sleep-wake.js';

const COMPILED_REPLY_MODULE = '../../../app/dist/core/reply.js';
const STAGE = 'sleep-reply-verdict';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const show = (value) => JSON.stringify(value) ?? 'undefined';

function invalid(message, detail) {
  throw new XinyunError('INVALID_INPUT', `[sleep-reply-verdict] ${message}`, {
    stage: STAGE,
    retryable: false,
    ...(detail === undefined ? {} : { detail }),
  });
}

/** 经 lazy-load 取旧 compiled `awarenessReplyVerdict`（缺产物 fail-visible，不回退复制表）。 */
function compiledVerdictOf() {
  let loaded;
  try {
    loaded = loadSync(COMPILED_REPLY_MODULE);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new XinyunError(
      'SLEEP_REPLY_VERDICT_COMPILED_MISSING',
      `[sleep-reply-verdict] 缺已编译旧 reply 模块（${COMPILED_REPLY_MODULE}）：${reason}；不复制旧判定表，先构建 app/dist`,
      { stage: STAGE, retryable: false, cause: error },
    );
  }
  if (!loaded || typeof loaded.awarenessReplyVerdict !== 'function') {
    throw new XinyunError(
      'SLEEP_REPLY_VERDICT_COMPILED_MISSING',
      `[sleep-reply-verdict] 已编译旧 reply 模块缺 awarenessReplyVerdict 函数（${COMPILED_REPLY_MODULE}）；不复制旧判定表，先构建 app/dist`,
      { stage: STAGE, retryable: false },
    );
  }
  return loaded.awarenessReplyVerdict;
}

function requireUtterance(utterance) {
  if (typeof utterance !== 'string') {
    invalid(`utterance 必须是字符串（实得 ${show(utterance)}）；不猜`);
  }
  return utterance;
}

function normalizeNameForWake(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') invalid(`wake.name 必须是字符串或 null/缺省（实得 ${show(raw)}）`);
  const trimmed = raw.trim();
  return trimmed === '' ? null : trimmed;
}

function normalizeCount(raw, field) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    invalid(`${field} 必须是非负有限数或 null/缺省（实得 ${show(raw)}）`);
  }
  return raw;
}

/** `wake` 缺省/字段缺失 ⇒ null（交给旧 verdict 记它自己的缺口，不造名字/次数）。 */
function normalizeWake(wake) {
  if (wake === undefined || wake === null) {
    return { name: null, stimuliNeeded: null, stimuliSoFar: null };
  }
  if (!isRecord(wake)) {
    invalid(`wake 给出时必须是对象 {name, stimuliNeeded, stimuliSoFar} 或缺省（实得 ${show(wake)}）`);
  }
  return {
    name: normalizeNameForWake(wake.name),
    stimuliNeeded: normalizeCount(wake.stimuliNeeded, 'wake.stimuliNeeded'),
    stimuliSoFar: normalizeCount(wake.stimuliSoFar, 'wake.stimuliSoFar'),
  };
}

function normalizeReason(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') invalid(`reading.reason 必须是字符串或 null/缺省（实得 ${show(raw)}）`);
  return raw;
}

function normalizeForced(raw) {
  if (raw === undefined || raw === null) return null;
  if (raw !== 'sleep' && raw !== 'awake') {
    invalid(`reading.forced 只能是 'sleep'|'awake'|null/缺省（实得 ${show(raw)}）`);
  }
  return raw;
}

function oldReadingOf(reading, wake) {
  if (reading === undefined || reading === null) {
    return { status: 'not-injected', band: null, forced: null, wake, reason: null };
  }
  if (!isRecord(reading)) {
    invalid('reading 必须是 awarenessReadingOfSleepState 结果、旧 Resolved 形状对象或 null/缺省');
  }
  const status = reading.status;
  if (status !== 'not-injected' && status !== 'undetermined' && status !== 'resolved') {
    invalid(`reading.status 只能是 not-injected|undetermined|resolved（实得 ${show(status)}）`);
  }
  const reason = normalizeReason(reading.reason);
  if (status !== 'resolved') {
    return { status, band: null, forced: null, wake, reason };
  }
  // 当前 awarenessReadingOfSleepState 形状：{status:'resolved', reading:{status:'resolved', value:{band,forced}}}
  // 也接受旧 Resolved 形状 {status:'resolved', value:{band,forced}} 与旧 ReplyAwarenessReading 顶层字段。
  const source = isRecord(reading.reading)
    ? (isRecord(reading.reading.value) ? reading.reading.value : {})
    : (isRecord(reading.value) ? reading.value : reading);
  const band = source.band === undefined ? null : source.band;
  return { status: 'resolved', band, forced: normalizeForced(source.forced), wake, reason };
}

/**
 * 当前觉醒度读数/状态 → 旧 `awarenessReplyVerdict` 判定（原样返回旧 verdict）。
 * - 缺 `reading`/null/`status:'not-injected'` ⇒ 旧口径「不判、照常回应」；
 * - `status:'undetermined'` ⇒ 旧口径「不判、照常回应」并记原因 gap；
 * - 缺名字/缺次数 ⇒ 交给旧 verdict 记它自己的 gaps（不造名字、不猜次数）。
 */
export function replyVerdictOfReading(input = {}) {
  if (!isRecord(input)) invalid('replyVerdictOfReading 需要对象入参 {reading, utterance, wake?}');
  const utterance = requireUtterance(input.utterance);
  const wake = normalizeWake(input.wake);
  const oldReading = oldReadingOf(input.reading, wake);
  const verdictOf = compiledVerdictOf();
  return verdictOf(oldReading, utterance);
}

/**
 * 从睡眠状态只读算出「回不回」判定：
 * - 调 `awarenessReadingOfSleepState({runtimeDir, now})`（只读，不写盘/不改状态）；
 * - `undetermined`/缺文件 ⇒ `{status:'undetermined', verdict:null, reason, gaps}`；
 * - `resolved` ⇒ 转旧形状后调旧 verdict，返回 `{status:'resolved', verdict, gaps}`；
 * - 坏状态文件/坏形状 ⇒ 由下层抛 `FILE_CORRUPT`（fail-visible，不吞、不覆盖）。
 */
export function replyVerdictOfSleepState(input = {}) {
  if (!isRecord(input)) invalid('replyVerdictOfSleepState 需要对象入参 {runtimeDir, now, utterance, name?}');
  const utterance = requireUtterance(input.utterance);
  const name = normalizeNameForWake(input.name);
  const awareness = awarenessReadingOfSleepState({ runtimeDir: input.runtimeDir, now: input.now });
  if (!isRecord(awareness) || awareness.status !== 'resolved') {
    const reason = isRecord(awareness) && typeof awareness.reason === 'string' ? awareness.reason : null;
    const phase = isRecord(awareness) && isRecord(awareness.inputs)
      && typeof awareness.inputs.phase === 'string' ? awareness.inputs.phase : null;
    const awarenessGaps = isRecord(awareness) && Array.isArray(awareness.gaps) ? awareness.gaps : [];
    const gaps = [
      `undetermined：${reason ?? '觉醒度读数未定（未给原因）'}（不判回不回；不默认正常，也不默认睡着）`,
      ...awarenessGaps.map((gap) => (
        isRecord(gap)
          ? `${typeof gap.code === 'string' ? gap.code : 'UNKNOWN'}: ${typeof gap.message === 'string' ? gap.message : ''}`
          : String(gap)
      )),
    ];
    if (phase === 'asleep') {
      gaps.push(`SLEEP_PHASE_ASLEEP_AWARENESS_UNDETERMINED：state.phase=asleep 是显式插件睡眠态，旧觉醒度读数 undetermined（${reason ?? '未给原因'}）⇒ 走睡眠态提示词兜底，不伪造 band/verdict`);
      return {
        status: 'undetermined',
        verdict: null,
        reason,
        phase,
        action: 'prompt-fallback',
        gaps,
      };
    }
    return {
      status: 'undetermined',
      verdict: null,
      reason,
      phase,
      gaps,
    };
  }
  const verdict = replyVerdictOfReading({ reading: awareness, utterance, wake: { name } });
  return { status: 'resolved', verdict, gaps: verdict.gaps };
}

export default {
  replyVerdictOfReading,
  replyVerdictOfSleepState,
};
