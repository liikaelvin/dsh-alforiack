/**
 * lib/sleep-inertia.js —— 睡眠惯性余量纯函数模型（P2h，明示构造）
 *
 * ⚠️ 本文件全部基线与因子都是 **CONSTRUCTED_BASELINE（明示构造的共享 lab 模型）**，
 *    **不是所有者真值，也不是科学共识**；仅纯函数/测试/显式入参用，不自造 per-character 参数。
 *  - 衰减算式**不复制**：一律经 `lib/awareness.js:inertiaResidual` 调旧核心
 *    `app/dist/core/numeric/awareness.js:inertiaResidual`（linear/exponential 形状由基线给）。
 *  - `inertiaResidualOf({wakeKind, bandBeforeWake, sleepDebt, energyAxis, awakenedSeconds, baseline?})`：
 *      构造基线 `SLEEP_INERTIA_BASELINE`（`source:'CONSTRUCTED_BASELINE'`）明示：
 *        - `baseInitialResidual = AWARENESS_BASELINE.inertia.initialResidual`（0.35）、
 *          `baseHorizonSeconds = 1800`、`rateSeconds = 600`、`shape = 'linear'`；
 *        - 醒来方式因子 `wakeKindFactor`：`natural < woken`（自然醒轻、被叫醒重）；
 *        - 醒来前档位因子 `bandBeforeFactor`：`4 < 5 < 6`（缺省/未知档 ⇒ 中性 1 + gap）；
 *        - 睡眠债因子 `1 + sleepDebtFactorGain * sleepDebt`（债高 ⇒ 更大）；
 *        - 精力因子 `1 - energyFactorGain * clamp(energyAxis/100,-1,1)`
 *          （低精力 ⇒ 更大、高精力 ⇒ 更小；缺省/null ⇒ 中性 1 + `ENERGY_AXIS_MISSING` gap）；
 *      初始余量＝基准初值 × 四因子；衰减按真实 `awakenedSeconds` 交给旧 `inertiaResidual`，
 *      到 `horizonSeconds` 恰为 0。
 *  - 缺 `wakeKind` / `awakenedSeconds` / `sleepDebt` ⇒ 返回 `value:null` + 对应 gap（不猜、不补 0）；
 *    缺/未知 `bandBeforeWake`、缺 `energyAxis` ⇒ 中性因子 1 + gap（明示，不猜具体档位/轴值）；
 *    其余坏值/越界 ⇒ 抛 `INVALID_INPUT`（不静默截断）。
 *  - 不改输入、不读盘、不读时钟/随机、不调模型；基线可经 `baseline` 显式覆盖（校验方向）。
 */
import { XinyunError } from './errors.js';
import { inertiaResidual, INERTIA_SHAPES } from './awareness.js';
import { AWARENESS_BASELINE } from './awareness-baseline.js';

export const SLEEP_INERTIA_SOURCE = 'CONSTRUCTED_BASELINE';
export const SLEEP_INERTIA_NOTICE = 'CONSTRUCTED_BASELINE：明示构造的共享 lab 睡眠惯性余量基线（基准初值/地平线/方式·档位·债·精力因子），不是所有者真值，不是科学共识';

export const SLEEP_INERTIA_GAP = Object.freeze({
  WAKE_KIND_MISSING: 'WAKE_KIND_MISSING',
  AWAKENED_SECONDS_MISSING: 'AWAKENED_SECONDS_MISSING',
  SLEEP_DEBT_MISSING: 'SLEEP_DEBT_MISSING',
  BAND_BEFORE_WAKE_MISSING: 'BAND_BEFORE_WAKE_MISSING',
  BAND_BEFORE_WAKE_UNKNOWN: 'BAND_BEFORE_WAKE_UNKNOWN',
  ENERGY_AXIS_MISSING: 'ENERGY_AXIS_MISSING',
});

const WAKE_KINDS = Object.freeze(['natural', 'woken']);
const SLEEPING_BAND_KEYS = Object.freeze([4, 5, 6]);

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
  throw new XinyunError('INVALID_INPUT', `[sleep-inertia] ${message}`, {
    stage: 'sleep-inertia',
    retryable: false,
    ...(detail === undefined ? {} : { detail }),
  });
}

function gapOf(code, message) {
  return { code, message };
}

/** 冻结的明示构造睡眠惯性基线（非 owner 真值/非科学共识）。 */
export const SLEEP_INERTIA_BASELINE = deepFreeze({
  source: SLEEP_INERTIA_SOURCE,
  constructed: true,
  notice: SLEEP_INERTIA_NOTICE,
  shape: AWARENESS_BASELINE.inertia.shape,
  baseInitialResidual: AWARENESS_BASELINE.inertia.initialResidual,
  baseHorizonSeconds: AWARENESS_BASELINE.inertia.horizonSeconds,
  rateSeconds: AWARENESS_BASELINE.inertia.rateSeconds,
  wakeKindFactor: { natural: 0.35, woken: 1 },
  bandBeforeFactor: { 4: 0.55, 5: 0.75, 6: 1 },
  bandBeforeUnknownFactor: 1,
  sleepDebtFactorGain: 0.5,
  energyFactorGain: 0.25,
});
export const CONSTRUCTED_SLEEP_INERTIA_BASELINE = SLEEP_INERTIA_BASELINE;

function requireFactorTable(value, name, defaults, keys) {
  if (!isRecord(value)) invalid(`baseline.${name} 给出时必须是对象`);
  const resolved = {};
  for (const key of keys) {
    const candidate = value[key] === undefined ? defaults[key] : value[key];
    if (!isFiniteNumber(candidate) || !(candidate > 0)) {
      invalid(`baseline.${name}.${String(key)} 必须是正有限数（实得 ${show(candidate)}）`);
    }
    resolved[key] = candidate;
  }
  return resolved;
}

function resolveBaseline(baseline) {
  if (baseline === undefined || baseline === null) return SLEEP_INERTIA_BASELINE;
  if (!isRecord(baseline)) invalid('baseline 给出时必须是对象（缺省用明示构造基线）');

  const shape = baseline.shape === undefined ? SLEEP_INERTIA_BASELINE.shape : baseline.shape;
  if (!INERTIA_SHAPES.includes(shape)) {
    invalid(`baseline.shape 必须是 ${INERTIA_SHAPES.join('/')} 之一（实得 ${show(shape)}）`);
  }
  const numericOf = (key) => {
    const value = baseline[key] === undefined ? SLEEP_INERTIA_BASELINE[key] : baseline[key];
    if (!isFiniteNumber(value) || !(value > 0)) {
      invalid(`baseline.${key} 必须是正有限数（实得 ${show(value)}）`);
    }
    return value;
  };
  const baseInitialResidual = numericOf('baseInitialResidual');
  const baseHorizonSeconds = numericOf('baseHorizonSeconds');
  const rateSeconds = numericOf('rateSeconds');
  const bandBeforeUnknownFactor = numericOf('bandBeforeUnknownFactor');

  const wakeKindFactor = requireFactorTable(
    baseline.wakeKindFactor === undefined ? SLEEP_INERTIA_BASELINE.wakeKindFactor : baseline.wakeKindFactor,
    'wakeKindFactor',
    SLEEP_INERTIA_BASELINE.wakeKindFactor,
    WAKE_KINDS,
  );
  if (!(wakeKindFactor.natural < wakeKindFactor.woken)) {
    invalid(`baseline.wakeKindFactor 方向必须 natural < woken（实得 natural=${String(wakeKindFactor.natural)}, woken=${String(wakeKindFactor.woken)}）`);
  }

  const bandBeforeFactor = requireFactorTable(
    baseline.bandBeforeFactor === undefined ? SLEEP_INERTIA_BASELINE.bandBeforeFactor : baseline.bandBeforeFactor,
    'bandBeforeFactor',
    SLEEP_INERTIA_BASELINE.bandBeforeFactor,
    SLEEPING_BAND_KEYS,
  );
  if (!(bandBeforeFactor[4] < bandBeforeFactor[5] && bandBeforeFactor[5] < bandBeforeFactor[6])) {
    invalid(
      `baseline.bandBeforeFactor 方向必须 4 < 5 < 6（实得 4=${String(bandBeforeFactor[4])}, ` +
        `5=${String(bandBeforeFactor[5])}, 6=${String(bandBeforeFactor[6])}）`,
    );
  }

  const debtGain = baseline.sleepDebtFactorGain === undefined
    ? SLEEP_INERTIA_BASELINE.sleepDebtFactorGain
    : baseline.sleepDebtFactorGain;
  if (!isFiniteNumber(debtGain) || debtGain < 0) {
    invalid(`baseline.sleepDebtFactorGain 必须是 ≥0 的有限数（实得 ${show(debtGain)}）`);
  }
  const energyGain = baseline.energyFactorGain === undefined
    ? SLEEP_INERTIA_BASELINE.energyFactorGain
    : baseline.energyFactorGain;
  if (!isFiniteNumber(energyGain) || energyGain < 0 || energyGain >= 1) {
    invalid(`baseline.energyFactorGain 必须在 [0,1) 内（实得 ${show(energyGain)}）`);
  }

  return Object.freeze({
    source: SLEEP_INERTIA_SOURCE,
    constructed: true,
    notice: SLEEP_INERTIA_NOTICE,
    shape,
    baseInitialResidual,
    baseHorizonSeconds,
    rateSeconds,
    wakeKindFactor: Object.freeze(wakeKindFactor),
    bandBeforeFactor: Object.freeze(bandBeforeFactor),
    bandBeforeUnknownFactor,
    sleepDebtFactorGain: debtGain,
    energyFactorGain: energyGain,
  });
}

function missingResult(gaps, fields) {
  return {
    value: null,
    inertiaResidual: null,
    source: SLEEP_INERTIA_SOURCE,
    constructed: true,
    notice: SLEEP_INERTIA_NOTICE,
    factors: null,
    ...fields,
    gaps,
  };
}

/**
 * 由醒来方式/醒来前档位/睡眠债/精力轴/已醒秒数构造惯性余量（纯函数；不改输入）。
 * 缺必需字段 ⇒ `value:null` + gaps；衰减实际调用旧 `inertiaResidual`（不复制算式）。
 */
export function inertiaResidualOf(input) {
  if (!isRecord(input)) invalid('inertiaResidualOf 需要对象入参 {wakeKind, bandBeforeWake, sleepDebt, energyAxis, awakenedSeconds}');
  const baseline = resolveBaseline(input.baseline);
  const gaps = [];
  let incomplete = false;

  let wakeKind = null;
  if (input.wakeKind === undefined || input.wakeKind === null) {
    gaps.push(gapOf(
      SLEEP_INERTIA_GAP.WAKE_KIND_MISSING,
      'wakeKind 缺失/null ⇒ 惯性余量未定（返回 null + gap，不猜醒来方式）',
    ));
    incomplete = true;
  } else if (!WAKE_KINDS.includes(input.wakeKind)) {
    invalid(`wakeKind 必须是 ${WAKE_KINDS.join('/')} 之一（实得 ${show(input.wakeKind)}）`);
  } else {
    wakeKind = input.wakeKind;
  }

  let awakenedSeconds = null;
  if (input.awakenedSeconds === undefined || input.awakenedSeconds === null) {
    gaps.push(gapOf(
      SLEEP_INERTIA_GAP.AWAKENED_SECONDS_MISSING,
      'awakenedSeconds 缺失/null ⇒ 无法按真实已醒时长衰减（返回 null + gap，不猜时间）',
    ));
    incomplete = true;
  } else if (!isFiniteNumber(input.awakenedSeconds) || input.awakenedSeconds < 0) {
    invalid(`awakenedSeconds 必须是 ≥0 的有限秒数（实得 ${show(input.awakenedSeconds)}）`);
  } else {
    awakenedSeconds = input.awakenedSeconds;
  }

  let sleepDebt = null;
  if (input.sleepDebt === undefined || input.sleepDebt === null) {
    gaps.push(gapOf(
      SLEEP_INERTIA_GAP.SLEEP_DEBT_MISSING,
      'sleepDebt 缺失/null ⇒ 惯性余量未定（返回 null + gap，不猜睡眠债）',
    ));
    incomplete = true;
  } else if (!isFiniteNumber(input.sleepDebt) || input.sleepDebt < 0 || input.sleepDebt > 1) {
    invalid(`sleepDebt 必须是 0..1 的有限数（实得 ${show(input.sleepDebt)}）`);
  } else {
    sleepDebt = input.sleepDebt;
  }

  let bandBeforeWake = null;
  let bandFactor = baseline.bandBeforeUnknownFactor;
  if (input.bandBeforeWake === undefined || input.bandBeforeWake === null) {
    gaps.push(gapOf(
      SLEEP_INERTIA_GAP.BAND_BEFORE_WAKE_MISSING,
      'bandBeforeWake 缺失/null ⇒ 档位因子取中性 1 + gap（不猜成 4/5/6 哪一档）',
    ));
  } else if (!Number.isInteger(input.bandBeforeWake) || input.bandBeforeWake < 1 || input.bandBeforeWake > 6) {
    invalid(`bandBeforeWake 必须是 1..6 的整数、null 或缺省（实得 ${show(input.bandBeforeWake)}）`);
  } else {
    bandBeforeWake = input.bandBeforeWake;
    if (SLEEPING_BAND_KEYS.includes(bandBeforeWake)) {
      bandFactor = baseline.bandBeforeFactor[bandBeforeWake];
    } else {
      gaps.push(gapOf(
        SLEEP_INERTIA_GAP.BAND_BEFORE_WAKE_UNKNOWN,
        `bandBeforeWake=${String(bandBeforeWake)} 不是醒来前入睡档 4/5/6 ⇒ 档位因子取中性 1 + gap（不猜）`,
      ));
    }
  }

  let energyAxis = null;
  let normalizedEnergy = 0;
  if (input.energyAxis === undefined || input.energyAxis === null) {
    gaps.push(gapOf(
      SLEEP_INERTIA_GAP.ENERGY_AXIS_MISSING,
      'energyAxis 缺省/null ⇒ 精力因子取中性 1 + gap（不造轴值）',
    ));
  } else if (!isFiniteNumber(input.energyAxis) || input.energyAxis < -100 || input.energyAxis > 100) {
    invalid(`energyAxis 必须是 -100..100 的有限数或缺省（实得 ${show(input.energyAxis)}）`);
  } else {
    energyAxis = input.energyAxis;
    normalizedEnergy = Math.min(1, Math.max(-1, energyAxis / 100));
  }

  if (incomplete) {
    return missingResult(gaps, {
      wakeKind,
      bandBeforeWake,
      sleepDebt,
      energyAxis,
      normalizedEnergy,
      awakenedSeconds,
    });
  }

  const wakeKindFactor = baseline.wakeKindFactor[wakeKind];
  const debtFactor = 1 + baseline.sleepDebtFactorGain * sleepDebt;
  const energyFactor = 1 - baseline.energyFactorGain * normalizedEnergy;
  const initialResidual = baseline.baseInitialResidual
    * wakeKindFactor
    * bandFactor
    * debtFactor
    * energyFactor;

  const params = {
    shape: baseline.shape,
    initialResidual,
    horizonSeconds: baseline.baseHorizonSeconds,
    rateSeconds: baseline.rateSeconds,
    awakenedSeconds,
  };
  const value = inertiaResidual(params);

  return {
    value,
    inertiaResidual: value,
    wakeKind,
    bandBeforeWake,
    sleepDebt,
    energyAxis,
    normalizedEnergy,
    awakenedSeconds,
    initialResidual,
    shape: baseline.shape,
    horizonSeconds: baseline.baseHorizonSeconds,
    rateSeconds: baseline.rateSeconds,
    factors: {
      wakeKind: wakeKindFactor,
      bandBefore: bandFactor,
      sleepDebt: debtFactor,
      energy: energyFactor,
    },
    source: SLEEP_INERTIA_SOURCE,
    constructed: true,
    notice: SLEEP_INERTIA_NOTICE,
    gaps,
  };
}

export default {
  SLEEP_INERTIA_SOURCE,
  SLEEP_INERTIA_NOTICE,
  SLEEP_INERTIA_GAP,
  SLEEP_INERTIA_BASELINE,
  CONSTRUCTED_SLEEP_INERTIA_BASELINE,
  inertiaResidualOf,
};
