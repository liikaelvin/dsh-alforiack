/**
 * lib/sleep-pressure.js —— 睡眠压力/睡眠债/动态 guard 纯函数模型（P2f，明示构造）
 *
 * ⚠️ 本文件全部数值与算式都是 **CONSTRUCTED_BASELINE（明示构造的共享 lab 模型）**，
 *    **不是所有者真值，也不是科学共识**；仅纯函数/测试/显式入参用，不自造 per-character 参数。
 *  - 构造基线 `SLEEP_PRESSURE_BASELINE`（`source:'CONSTRUCTED_BASELINE'`）只给率/阈值/缩放，
 *    **不是固定清醒/睡眠时长**：`risePerHour=1/16`、`fallPerHour=1/8`、`forcedSleepAt=1`、
 *    `forcedAwakeAt=0.1`、`debtSleepShift=0.2`、`debtAwakeShift=0.15`、
 *    `energyRiseScale=0.3`、`energyFallScale=0.3`。
 *  - `advanceSleepPressure({pressure, at, now, phase, energyAxis?, baseline?})`：纯函数，按真实 elapsed
 *    演化压力（`phase==='asleep'` 下降，否则上升）；`e=clamp(energyAxis/100,-1,1)`，
 *    `rise=risePerHour*(1-energyRiseScale*e)`、`fall=fallPerHour*(1+energyFallScale*e)`
 *    （高精力升得慢/降得快）；结果 clamp 0..1。缺/非法入参抛 `INVALID_INPUT`（不猜）；
 *    `energyAxis` 缺省/null ⇒ e=0 + `ENERGY_AXIS_MISSING` gap；不改输入、不读盘、不读时钟。
 *  - `sleepDebtAfterWake` / `sleepDebtAfterSleep`：明示构造的睡眠债更新（先只按压力/时间，
 *    没有真实睡眠阶段）：醒来残留压力→债增加 `+pressureAtWake*debtSleepShift`；
 *    睡眠中压力下降/时间经过→债减少 `-fallPerHour*(elapsed/3600)*(1-pressure)`；保持 0..1，
 *    非法入参（越界/非有限/负 elapsed）抛 `INVALID_INPUT`，不静默截断。
 *  - `dynamicSleepGuardsOf({pressure, sleepDebt, energyAxis?, baseline?})`：**仿生动态 guard 新入口**：
 *    `thresholds.sleepPressure = forcedSleepAt - debtSleepShift*sleepDebt`（构造基线 1 时即
 *    `1-debtSleepShift*debt`）、`thresholds.awakePressure = forcedAwakeAt + debtAwakeShift*sleepDebt`；
 *    `forcedSleep = pressure >= sleepPressure`、`forcedAwake = pressure <= awakePressure`；
 *    两者同时为真 ⇒ 抛 `SLEEP_GUARD_CONFLICT`（不静默取一）；**不返回固定 `awakeLimitSeconds`/
 *    `sleepEnoughSeconds`，不伪造小时数**。
 *  - 旧 `lib/awareness-baseline.js:awarenessConfigForEnergy` 的固定 guards 仍是占位；本模块本轮
 *    不接 sleep-wake 运行态、不改旧 awareness；下一步 P2g 才接入。
 *  - `SLEEP_ONSET_KIND` / `WAKE_KIND` 只是纯常量标签（不驱动状态机）。
 */
import { XinyunError } from './errors.js';

export const SLEEP_PRESSURE_SOURCE = 'CONSTRUCTED_BASELINE';
export const SLEEP_PRESSURE_NOTICE = 'CONSTRUCTED_BASELINE：明示构造的共享 lab 睡眠压力/睡眠债/动态 guard 模型基线（率/阈值/缩放），不是所有者真值，不是科学共识';
export const SLEEP_PRESSURE_PHASES = Object.freeze(['awake', 'drowsy', 'asleep', 'waking']);

/** 入眠/醒来方式常量标签（先纯，不接运行态）。 */
export const SLEEP_ONSET_KIND = Object.freeze({
  NATURAL: 'natural',
  FORCED: 'forced',
  REQUESTED: 'request',
});
export const WAKE_KIND = Object.freeze({
  NATURAL: 'natural',
  FORCED: 'forced',
  WOKEN: 'woken',
});
export const SLEEP_ONSET_KINDS = Object.freeze(Object.values(SLEEP_ONSET_KIND));
export const WAKE_KINDS = Object.freeze(Object.values(WAKE_KIND));

export const SLEEP_PRESSURE_GAP = Object.freeze({
  ENERGY_AXIS_MISSING: 'ENERGY_AXIS_MISSING',
});

const BASELINE_NUMERIC_KEYS = Object.freeze([
  'risePerHour',
  'fallPerHour',
  'forcedSleepAt',
  'forcedAwakeAt',
  'debtSleepShift',
  'debtAwakeShift',
  'energyRiseScale',
  'energyFallScale',
]);

const deepFreeze = (value) => {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
};

/** 冻结的明示构造睡眠压力基线（率/阈值/缩放；不是固定时长，不是 owner 真值/科学共识）。 */
export const SLEEP_PRESSURE_BASELINE = deepFreeze({
  source: SLEEP_PRESSURE_SOURCE,
  constructed: true,
  notice: SLEEP_PRESSURE_NOTICE,
  risePerHour: 1 / 16,
  fallPerHour: 1 / 8,
  forcedSleepAt: 1,
  forcedAwakeAt: 0.1,
  debtSleepShift: 0.2,
  debtAwakeShift: 0.15,
  energyRiseScale: 0.3,
  energyFallScale: 0.3,
});
export const CONSTRUCTED_SLEEP_PRESSURE_BASELINE = SLEEP_PRESSURE_BASELINE;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const show = (value) => JSON.stringify(value) ?? 'undefined';

function invalid(message, detail) {
  throw new XinyunError('INVALID_INPUT', `[sleep-pressure] ${message}`, {
    stage: 'sleep-pressure',
    retryable: false,
    ...(detail === undefined ? {} : { detail }),
  });
}

function gapOf(code, message) {
  return { code, message };
}

function requireInputRecord(input, name) {
  if (!isRecord(input)) invalid(`${name} 需要对象入参`);
}

function requirePressure(value, name) {
  if (!isFiniteNumber(value) || value < 0 || value > 1) {
    invalid(`${name} 必须是 0..1 的有限数（实得 ${show(value)}）；不静默截断`);
  }
  return value;
}

function requireSleepDebt(value) {
  if (!isFiniteNumber(value) || value < 0 || value > 1) {
    invalid(`sleepDebt 必须是 0..1 的有限数（实得 ${show(value)}）；不静默截断`);
  }
  return value;
}

function requireTime(value, name) {
  if (!isFiniteNumber(value) || value < 0) {
    invalid(`${name} 必须是 ≥0 的有限 epoch 秒（实得 ${show(value)}）`);
  }
  return value;
}

function resolveBaseline(baseline) {
  if (baseline === undefined || baseline === null) return SLEEP_PRESSURE_BASELINE;
  if (!isRecord(baseline)) invalid('baseline 给出时必须是对象（缺省用明示构造基线）');
  const resolved = {};
  for (const key of BASELINE_NUMERIC_KEYS) {
    const value = baseline[key] === undefined ? SLEEP_PRESSURE_BASELINE[key] : baseline[key];
    if (!isFiniteNumber(value)) invalid(`baseline.${key} 必须是有限数（实得 ${show(value)}）`);
    resolved[key] = value;
  }
  if (!(resolved.risePerHour > 0)) invalid(`baseline.risePerHour 必须 > 0（实得 ${String(resolved.risePerHour)}）`);
  if (!(resolved.fallPerHour > 0)) invalid(`baseline.fallPerHour 必须 > 0（实得 ${String(resolved.fallPerHour)}）`);
  for (const key of ['forcedSleepAt', 'forcedAwakeAt', 'debtSleepShift', 'debtAwakeShift', 'energyRiseScale', 'energyFallScale']) {
    if (resolved[key] < 0 || resolved[key] > 1) {
      invalid(`baseline.${key} 必须在 0..1 内（实得 ${String(resolved[key])}）`);
    }
  }
  return Object.freeze(resolved);
}

function energyOf(energyAxis) {
  if (energyAxis === undefined || energyAxis === null) {
    return {
      energyAxis: null,
      normalizedEnergy: 0,
      gaps: [gapOf(
        SLEEP_PRESSURE_GAP.ENERGY_AXIS_MISSING,
        'energyAxis 缺省/null ⇒ e=0 中性缩放（不造轴值）+ gap',
      )],
    };
  }
  if (!isFiniteNumber(energyAxis) || energyAxis < -100 || energyAxis > 100) {
    invalid(`energyAxis 必须是 -100..100 的有限数或缺省（实得 ${show(energyAxis)}）`);
  }
  return {
    energyAxis,
    normalizedEnergy: Math.min(1, Math.max(-1, energyAxis / 100)),
    gaps: [],
  };
}

/**
 * 按真实 elapsed 推进睡眠压力（纯函数；无盘/无时钟/随机/模型；不改输入）。
 * - `phase==='asleep'` ⇒ 压力下降；`awake/drowsy/waking` ⇒ 上升；
 * - `e=clamp(energyAxis/100,-1,1)`（缺省/null ⇒ e=0+`ENERGY_AXIS_MISSING` gap）；
 * - 上升 `rate=risePerHour*(1-energyRiseScale*e)`，下降 `rate=fallPerHour*(1+energyFallScale*e)`；
 * - 结果 clamp 0..1；pressure/at/now/phase/energyAxis 缺失或非法 ⇒ 抛 `INVALID_INPUT`（不猜）。
 */
export function advanceSleepPressure(input = {}) {
  requireInputRecord(input, 'advanceSleepPressure');
  const { pressure, at, now, phase } = input;
  requirePressure(pressure, 'pressure');
  requireTime(at, 'at');
  requireTime(now, 'now');
  if (now < at) {
    invalid(`now 必须 ≥ at（真实 elapsed 不得为负：at=${String(at)}, now=${String(now)}）`);
  }
  if (typeof phase !== 'string' || !SLEEP_PRESSURE_PHASES.includes(phase)) {
    invalid(`phase 必须是 ${SLEEP_PRESSURE_PHASES.join('/')} 之一（实得 ${show(phase)}）`);
  }
  const energy = energyOf(input.energyAxis);
  const baseline = resolveBaseline(input.baseline);
  const elapsedSeconds = now - at;
  const elapsedHours = elapsedSeconds / 3600;
  const direction = phase === 'asleep' ? 'fall' : 'rise';
  const e = energy.normalizedEnergy;
  const ratePerHour = direction === 'fall'
    ? baseline.fallPerHour * (1 + baseline.energyFallScale * e)
    : baseline.risePerHour * (1 - baseline.energyRiseScale * e);
  const raw = direction === 'fall'
    ? pressure - ratePerHour * elapsedHours
    : pressure + ratePerHour * elapsedHours;
  const next = Math.min(1, Math.max(0, raw));
  return {
    pressure: next,
    previousPressure: pressure,
    elapsedSeconds,
    phase,
    direction,
    ratePerHour,
    energyAxis: energy.energyAxis,
    normalizedEnergy: e,
    source: SLEEP_PRESSURE_SOURCE,
    constructed: true,
    gaps: energy.gaps.map((gap) => ({ ...gap })),
  };
}

/**
 * 醒来后更新睡眠债（明示构造；先只按压力/时间）：
 * `sleepDebt' = clamp(sleepDebt + pressureAtWake * debtSleepShift, 0, 1)`。
 * 醒来残留压力越高 ⇒ 债增加越多；sleepDebt 保持 0..1，越界/非法入参抛 `INVALID_INPUT`（不静默截断）。
 */
export function sleepDebtAfterWake(input = {}) {
  requireInputRecord(input, 'sleepDebtAfterWake');
  const sleepDebt = requireSleepDebt(input.sleepDebt);
  const pressureAtWake = requirePressure(input.pressureAtWake, 'pressureAtWake');
  const baseline = resolveBaseline(input.baseline);
  const raw = sleepDebt + pressureAtWake * baseline.debtSleepShift;
  const next = Math.min(1, Math.max(0, raw));
  return {
    sleepDebt: next,
    previousSleepDebt: sleepDebt,
    pressureAtWake,
    debtIncrease: next - sleepDebt,
    source: SLEEP_PRESSURE_SOURCE,
    constructed: true,
    gaps: [],
  };
}

/**
 * 睡眠中更新睡眠债（明示构造；先只按压力/时间）：
 * `recoveryPerHour = fallPerHour * (1 - pressure)`；
 * `sleepDebt' = clamp(sleepDebt - recoveryPerHour * elapsedSeconds/3600, 0, 1)`。
 * 睡眠压越低（已下降得越多）且 elapsed 越长 ⇒ 债减少越多；保持 0..1，
 * 非法/越界/负 elapsed 抛 `INVALID_INPUT`（不静默截断）。
 */
export function sleepDebtAfterSleep(input = {}) {
  requireInputRecord(input, 'sleepDebtAfterSleep');
  const sleepDebt = requireSleepDebt(input.sleepDebt);
  const pressure = requirePressure(input.pressure, 'pressure');
  const { elapsedSeconds } = input;
  if (!isFiniteNumber(elapsedSeconds) || elapsedSeconds < 0) {
    invalid(`elapsedSeconds 必须是 ≥0 的有限秒数（实得 ${show(elapsedSeconds)}）`);
  }
  const baseline = resolveBaseline(input.baseline);
  const recoveryPerHour = baseline.fallPerHour * (1 - pressure);
  const raw = sleepDebt - recoveryPerHour * (elapsedSeconds / 3600);
  const next = Math.min(1, Math.max(0, raw));
  return {
    sleepDebt: next,
    previousSleepDebt: sleepDebt,
    pressure,
    elapsedSeconds,
    recoveryPerHour,
    debtDecrease: sleepDebt - next,
    source: SLEEP_PRESSURE_SOURCE,
    constructed: true,
    gaps: [],
  };
}

/**
 * 仿生动态睡眠 guard（新入口；P2g 才接入 sleep-wake 运行态/旧 awareness）：
 * - `thresholds.sleepPressure = forcedSleepAt - debtSleepShift*sleepDebt`
 *   （构造基线 `forcedSleepAt=1` ⇒ `1-debtSleepShift*debt`）；
 * - `thresholds.awakePressure = forcedAwakeAt + debtAwakeShift*sleepDebt`；
 * - `forcedSleep = pressure >= sleepPressure`；`forcedAwake = pressure <= awakePressure`；
 * - 两者同时为真 ⇒ 抛 `SLEEP_GUARD_CONFLICT`（不静默取一）；
 * - `energyScale` 给出精力轴的纯缩放因子（不冒充固定小时）；
 * - 不返回固定 `awakeLimitSeconds`/`sleepEnoughSeconds`；`baseline` 可显式覆盖用于测试/构造替换。
 */
export function dynamicSleepGuardsOf(input = {}) {
  requireInputRecord(input, 'dynamicSleepGuardsOf');
  const pressure = requirePressure(input.pressure, 'pressure');
  const sleepDebt = requireSleepDebt(input.sleepDebt);
  const baseline = resolveBaseline(input.baseline);
  const energy = energyOf(input.energyAxis);
  const e = energy.normalizedEnergy;
  const sleepPressure = baseline.forcedSleepAt - baseline.debtSleepShift * sleepDebt;
  const awakePressure = baseline.forcedAwakeAt + baseline.debtAwakeShift * sleepDebt;
  const forcedSleep = pressure >= sleepPressure;
  const forcedAwake = pressure <= awakePressure;
  if (forcedSleep && forcedAwake) {
    throw new XinyunError(
      'SLEEP_GUARD_CONFLICT',
      `[sleep-pressure] 动态 guard 冲突：pressure=${String(pressure)} 同时 ≥ 入睡阈值 ${String(sleepPressure)}（forcedSleep）且 ≤ 清醒阈值 ${String(awakePressure)}（forcedAwake）——不静默取一`,
      {
        stage: 'sleep-pressure',
        retryable: false,
        detail: { pressure, sleepDebt, thresholds: { sleepPressure, awakePressure } },
      },
    );
  }
  return {
    forcedSleep,
    forcedAwake,
    thresholds: { sleepPressure, awakePressure },
    energyScale: {
      energyAxis: energy.energyAxis,
      normalizedEnergy: e,
      riseFactor: 1 - baseline.energyRiseScale * e,
      fallFactor: 1 + baseline.energyFallScale * e,
    },
    source: SLEEP_PRESSURE_SOURCE,
    constructed: true,
    gaps: energy.gaps.map((gap) => ({ ...gap })),
  };
}

export default {
  SLEEP_PRESSURE_SOURCE,
  SLEEP_PRESSURE_NOTICE,
  SLEEP_PRESSURE_PHASES,
  SLEEP_PRESSURE_BASELINE,
  CONSTRUCTED_SLEEP_PRESSURE_BASELINE,
  SLEEP_PRESSURE_GAP,
  SLEEP_ONSET_KIND,
  SLEEP_ONSET_KINDS,
  WAKE_KIND,
  WAKE_KINDS,
  advanceSleepPressure,
  sleepDebtAfterWake,
  sleepDebtAfterSleep,
  dynamicSleepGuardsOf,
};
