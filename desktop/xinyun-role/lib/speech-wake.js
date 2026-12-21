/**
 * lib/speech-wake.js —— 言语唤醒分类 ＋ 唤醒能量累积（P2i，纯函数薄层）
 *
 * 口径（所有者原话：「只剩言语唤醒和唤醒能量」）：
 *  - **只有言语**：没有触觉通道；能叫醒她的言语只有「喂」「嗨」、叫名字
 *    （旧 `app/src/core/reply.ts:SPEC_WAKE_TOKENS / isWakingUtterance`；
 *    「继续叽里咕噜叫不醒」）。本文件不设任何触觉/第二唤醒入口。
 *  - **不复制旧算式**：
 *      - 分类：若已编译 `app/dist/core/reply.js` 可用，经 `lib/lazy-load.js` 同步加载并
 *        委派旧 `isWakingUtterance` / `SPEC_WAKE_TOKENS`；不可用时严格回退到同一
 *        token 表 `['喂','嗨']` ＋ 名字包含（与旧件同口径，不自造词）。
 *      - 能量：一律调用 `lib/awareness.js:wakeEnergyStep`（内部委派已编译
 *        `app/dist/core/numeric/awareness.js:wakeEnergyStep`）；`E += v`、
 *        `E >= thresholds[band] ⇒ 档 −1、E=0` 的算式不在这里重写。
 *  - **明示构造基线（CONSTRUCTED_BASELINE）**：
 *      - 唤醒价值 `name=1`、`喂/嗨=0.5`；非唤醒言语 `0`（不增 E，但仍调旧 step 验证）。
 *      - 门槛默认取 `lib/awareness-baseline.js:AWARENESS_BASELINE.wakeEnergyThresholds`
 *        （4:0.35 / 5:0.65 / 6:1.0，构造值，不是所有者真值/不是科学共识）。
 *  - **只读、纯函数**：不改入参字符串/对象；不读盘、不写盘、不读时钟/随机、不调模型；
 *    不做 DSH pre-step/回复门/消息重放/提示词兜底。
 *  - 缺 `name`（缺省/null/空白）⇒ 只记 `NAME_MISSING` gap 但仍认「喂」「嗨」；
 *    非法/缺 `utterance` 等坏入参 ⇒ 抛 `INVALID_INPUT`（不猜）或空串记 gap。
 *  - 纯层只允许入睡档 4–6（1–3 醒着不给唤醒价值）；非法 band/energy/value 抛。
 */
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import { wakeEnergyStep } from './awareness.js';
import { AWARENESS_BASELINE } from './awareness-baseline.js';

const COMPILED_REPLY_MODULE = '../../../app/dist/core/reply.js';
const FALLBACK_WAKE_TOKENS = Object.freeze(['喂', '嗨']);

export const SPEECH_WAKE_SOURCE = 'CONSTRUCTED_BASELINE';
export const SPEECH_WAKE_NOTICE =
  'CONSTRUCTED_BASELINE：言语唤醒价值（name=1、喂/嗨=0.5、非唤醒=0）与门槛（取 awareness-baseline 的 4/5/6 构造门槛）为明示构造 lab 基线，不是所有者真值，不是科学共识';

export const SPEECH_WAKE_GAP = Object.freeze({
  NAME_MISSING: 'NAME_MISSING',
  UTTERANCE_EMPTY: 'UTTERANCE_EMPTY',
});

const deepFreeze = (value) => {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
};

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const show = (value) => JSON.stringify(value) ?? 'undefined';

function invalid(message, detail) {
  throw new XinyunError('INVALID_INPUT', `[speech-wake] ${message}`, {
    stage: 'speech-wake',
    retryable: false,
    ...(detail === undefined ? {} : { detail }),
  });
}

function gapOf(code, message) {
  return { code, message };
}

let compiledReplyLoaded = false;
let compiledReplyModule = null;

/** 经 lazy-load 取旧 compiled reply（只读；缺编译产物返回 null 走同口径 token 回退）。 */
function compiledReply() {
  if (compiledReplyLoaded) return compiledReplyModule;
  compiledReplyLoaded = true;
  try {
    const loaded = loadSync(COMPILED_REPLY_MODULE);
    compiledReplyModule = loaded && typeof loaded.isWakingUtterance === 'function' ? loaded : null;
  } catch {
    compiledReplyModule = null;
  }
  return compiledReplyModule;
}

function wakeTokens() {
  const compiled = compiledReply();
  if (compiled && Array.isArray(compiled.SPEC_WAKE_TOKENS) && compiled.SPEC_WAKE_TOKENS.length > 0) {
    return compiled.SPEC_WAKE_TOKENS;
  }
  return FALLBACK_WAKE_TOKENS;
}

/** 旧件 `SPEC_WAKE_TOKENS` 的只读冻结副本（compiled 可用时取自 compiled）。 */
export const SPEC_WAKE_TOKENS = Object.freeze([...wakeTokens()]);

/** 明示构造的言语唤醒价值/门槛基线（冻结；非 owner 真值/非科学共识）。 */
export const SPEECH_WAKE_BASELINE = deepFreeze({
  source: SPEECH_WAKE_SOURCE,
  constructed: true,
  notice: SPEECH_WAKE_NOTICE,
  tokens: [...SPEC_WAKE_TOKENS],
  values: { name: 1, token: 0.5, nonWaking: 0 },
  thresholds: { ...AWARENESS_BASELINE.wakeEnergyThresholds },
});
export const CONSTRUCTED_SPEECH_WAKE_BASELINE = SPEECH_WAKE_BASELINE;

function normalizeName(rawName, gaps) {
  if (rawName === undefined || rawName === null) {
    gaps.push(gapOf(
      SPEECH_WAKE_GAP.NAME_MISSING,
      '未给出 name（称呼来源缺失）⇒ 只认「喂」「嗨」，名字这条判定记 gap（不造名字、不拿空串当名字）',
    ));
    return null;
  }
  if (typeof rawName !== 'string') {
    invalid(`name 给出时必须是字符串或 null/缺省（实得 ${show(rawName)}）`);
  }
  const trimmed = rawName.trim();
  if (trimmed === '') {
    gaps.push(gapOf(
      SPEECH_WAKE_GAP.NAME_MISSING,
      'name 为空/空白（不见称呼来源）⇒ 只认「喂」「嗨」，名字这条判定记 gap（不拿空串当名字）',
    ));
    return null;
  }
  return trimmed;
}

function classify(input) {
  if (!isRecord(input)) invalid('需要对象入参 {utterance, name}');
  if (!Object.hasOwn(input, 'utterance') || input.utterance === undefined) {
    invalid('必须显式传入 utterance（字符串；不猜）');
  }
  const rawUtterance = input.utterance;
  if (typeof rawUtterance !== 'string') {
    invalid(`utterance 必须是字符串（实得 ${show(rawUtterance)}）`);
  }
  const gaps = [];
  const name = normalizeName(input.name, gaps);
  const text = rawUtterance.trim();
  if (text === '') {
    return {
      wakingUtterance: false,
      match: null,
      gaps: [
        ...gaps,
        ...(gaps.some((gap) => gap.code === SPEECH_WAKE_GAP.UTTERANCE_EMPTY)
          ? []
          : [gapOf(SPEECH_WAKE_GAP.UTTERANCE_EMPTY, 'utterance 为空/空白 ⇒ 不是唤醒言语（不猜）')]),
      ],
    };
  }

  const tokens = wakeTokens();
  const compiled = compiledReply();
  const tokenMatch = tokens.some((token) => typeof token === 'string' && token !== '' && text.includes(token));
  const nameMatch = name !== null && text.includes(name);
  const wakingUtterance = compiled !== null
    ? compiled.isWakingUtterance(rawUtterance, name) === true
    : (tokenMatch || nameMatch);
  const match = wakingUtterance ? (nameMatch ? 'name' : (tokenMatch ? 'token' : null)) : null;
  return { wakingUtterance, match, gaps };
}

/**
 * 这一句是不是能叫醒她的**言语**（只有言语，没有触觉）。
 * 返回 `{wakingUtterance, gaps}`；只读字符串，不改入参。缺 name 记 `NAME_MISSING` gap 但仍认喂/嗨；
 * 非法/缺 utterance 或非字符串 name 抛 `INVALID_INPUT`；空 utterance 记 `UTTERANCE_EMPTY` gap。
 */
export function isWakingUtteranceOf(input) {
  const outcome = classify(input);
  return {
    wakingUtterance: outcome.wakingUtterance,
    gaps: outcome.gaps.map((gap) => ({ ...gap })),
  };
}

function constructedValueOf(match) {
  if (match === 'name') return SPEECH_WAKE_BASELINE.values.name;
  if (match === 'token') return SPEECH_WAKE_BASELINE.values.token;
  return SPEECH_WAKE_BASELINE.values.nonWaking;
}

function resolveThresholds(rawThresholds) {
  if (rawThresholds === undefined || rawThresholds === null) {
    return SPEECH_WAKE_BASELINE.thresholds;
  }
  if (!isRecord(rawThresholds)) {
    invalid(`thresholds 给出时必须是对象（如 {4,5,6}；实得 ${show(rawThresholds)}）`);
  }
  return rawThresholds;
}

function validateEnergyInput(band, energy) {
  if (!Number.isInteger(band) || band < 4 || band > 6) {
    invalid(`band 只允许入睡档 4/5/6（1–3 醒着不给唤醒价值；实得 ${show(band)}）`);
  }
  if (!isFiniteNumber(energy) || energy < 0) {
    invalid(`energy 必须是非负有限数（实得 ${show(energy)}）`);
  }
}

function validateExplicitValue(value) {
  if (!isFiniteNumber(value) || value < 0 || value > 1) {
    invalid(`value 必须是 [0,1] 的有限数（实得 ${show(value)}）`);
  }
}

/**
 * 一句言语之后的唤醒能量累积（只允许入睡档 4–6）：
 *  - 能唤醒的言语按明示构造价值（名字 1、喂/嗨 0.5；可由显式 `value` 覆盖，需在 [0,1]）；
 *    非唤醒言语 `value=0`（E 不增加，但仍调用旧 `wakeEnergyStep` 走同一验证路径）。
 *  - 调用旧 `wakeEnergyStep`（不复制 `E += v / >= threshold ⇒ 跳一档、E=0` 算式）；
 *    门槛缺省取 `awareness-baseline` 的 4/5/6 构造门槛。
 *  - 返回 `{band, energy, jumped, threshold, value, wakingUtterance, gaps}`；
 *    不改入参、不读盘/不读钟/不调模型、不做 DSH 回复/消息重放。
 */
export function wakeEnergyAfterSpeech(input) {
  if (!isRecord(input)) invalid('需要对象入参 {band, energy, utterance, name, thresholds?}');
  validateEnergyInput(input.band, input.energy);
  if (Object.hasOwn(input, 'value') && input.value !== undefined) {
    validateExplicitValue(input.value);
  }
  const outcome = classify({ utterance: input.utterance, name: input.name });
  const thresholds = resolveThresholds(input.thresholds);
  const effectiveValue = outcome.wakingUtterance
    ? (input.value !== undefined ? input.value : constructedValueOf(outcome.match))
    : SPEECH_WAKE_BASELINE.values.nonWaking;

  let step;
  try {
    step = wakeEnergyStep({
      band: input.band,
      energy: input.energy,
      value: effectiveValue,
      thresholds,
    });
  } catch (error) {
    // 旧件对门槛缺项/坏项抛 Error；统一包成结构化 INVALID_INPUT（不猜默认门槛）。
    if (error instanceof XinyunError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    invalid(`旧 wakeEnergyStep 拒绝入参：${reason}`);
  }

  return {
    band: step.band,
    energy: step.energy,
    jumped: step.jumped,
    threshold: step.threshold,
    value: effectiveValue,
    wakingUtterance: outcome.wakingUtterance,
    gaps: outcome.gaps.map((gap) => ({ ...gap })),
  };
}

export default {
  SPEECH_WAKE_SOURCE,
  SPEECH_WAKE_NOTICE,
  SPEECH_WAKE_GAP,
  SPEC_WAKE_TOKENS,
  SPEECH_WAKE_BASELINE,
  CONSTRUCTED_SPEECH_WAKE_BASELINE,
  isWakingUtteranceOf,
  wakeEnergyAfterSpeech,
};
