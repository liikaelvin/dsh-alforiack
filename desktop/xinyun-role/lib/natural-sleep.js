/**
 * lib/natural-sleep.js —— 自然入睡/自然醒纯决策 + 单次 tick 适配层（P2l，明示构造阈值）
 *
 * ⚠️ `NATURAL_SLEEP_BASELINE` 全部数值是 **CONSTRUCTED_BASELINE（明示构造阈值）**，
 *    **不是所有者真值、不是硬性作息、不是科学共识**，可显式 `baseline?` 替换：
 *  - S（睡眠压力，来自同一 `sleep-wake.json` 的 `sleepPressure/sleepDebt/pressureAt`）
 *    按既有 P2f 纯函数 `advanceSleepPressure`（含 P6 精力轴率缩放）推进到 `now`，
 *    睡眠中债经 `sleepDebtAfterSleep` 推进；本层**不复制公式、不新增轴**。
 *  - C（昼夜节律）经既有 `lib/circadian.js:circadianSleepPropensityOf`（同状态 `circadian`
 *    字段，缺省用宽弱先验）取 `propensity`（0..1，高=偏睡）。
 *  - 协同判定（构造阈值）：
 *    `pressure >= sleepPressureAt(0.75)` 且 `propensity >= sleepPropensityAt(0.55)`
 *      ⇒ 仅 awake/drowsy → `naturalSleep`；
 *    `pressure <= wakePressureAt(0.25)` 且 `propensity <= wakePropensityAt(0.45)`
 *      ⇒ 仅 asleep（且非 forced/request 入眠）→ `naturalWake`；
 *    其余 / 非适用相位 ⇒ `stay`。
 *  - 强制/显式请求状态不自动改：`phase==='asleep'` 且 `sleepOnset` 为 `forced`/`request`
 *    ⇒ 永远 `stay` + `NATURAL_SLEEP_EXPLICIT_OR_FORCED` gap（不自然叫醒）。
 *  - `band6` 等档位不豁免阈值：阈值不够即 `stay`；自然醒清 `wakeBand`/记 `wakeKind:'natural'`
 *    等全部沿用既有 `recordWorldWake`（自然睡沿用 `recordWorldSleep`，同状态文件）。
 *  - `naturalSleepDecision` 纯函数：不读盘/不写盘/不读系统时钟/随机/调模型/新增 timer。
 *  - `naturalSleepTick({runtimeDir, now, io?, timezone?, energyAxis?, baseline?})`：读同一
 *    `sleep-wake.json`；缺状态/坏状态 fail-visible 返回 gap 且不写半状态；决策入睡/醒时调既有
 *    `recordWorldSleep({sleepOnset:'natural'})` / `recordWorldWake({wakeKind:'natural'})`；
 *    自然事件由 P2k 学习进 C；不调模型、不新增状态文件/timer。
 */

import { XinyunError } from './errors.js';
import { circadianSleepPropensityOf } from './circadian.js';
import {
  advanceSleepPressure,
  sleepDebtAfterSleep,
  SLEEP_PRESSURE_SOURCE,
} from './sleep-pressure.js';
import {
  SLEEP_PHASES,
  SLEEP_PHASE,
  loadSleepWakeState,
  recordWorldSleep,
  recordWorldWake,
} from './sleep-wake.js';

export const NATURAL_SLEEP_SCHEMA = 'xinyun-natural-sleep/v1';
export const NATURAL_SLEEP_TICK_SCHEMA = 'xinyun-natural-sleep-tick/v1';
export const NATURAL_SLEEP_SOURCE = 'CONSTRUCTED_BASELINE';
export const NATURAL_SLEEP_NOTICE = 'CONSTRUCTED_BASELINE：明示构造的自然入睡/醒协同阈值（S 高压+C 偏睡入睡；S 低压+C 偏醒醒来），不是所有者真值、不是硬性作息、不是科学共识，可显式替换';

const deepFreeze = (value) => {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
};

/** 冻结的明示构造自然睡醒阈值（不是 owner 真值；可显式 baseline 替换）。 */
export const NATURAL_SLEEP_BASELINE = deepFreeze({
  source: NATURAL_SLEEP_SOURCE,
  constructed: true,
  notice: NATURAL_SLEEP_NOTICE,
  sleepPressureAt: 0.75,
  wakePressureAt: 0.25,
  sleepPropensityAt: 0.55,
  wakePropensityAt: 0.45,
  rules: {
    naturalSleep: 'phase awake/drowsy && pressure >= sleepPressureAt && propensity >= sleepPropensityAt',
    naturalWake: 'phase asleep && sleepOnset not forced/request && pressure <= wakePressureAt && propensity <= wakePropensityAt',
  },
});
export const CONSTRUCTED_NATURAL_SLEEP_BASELINE = NATURAL_SLEEP_BASELINE;

export const NATURAL_SLEEP_GAP = Object.freeze({
  BASELINE_CONSTRUCTED: 'NATURAL_SLEEP_BASELINE_CONSTRUCTED',
  STATE_MISSING: 'NATURAL_SLEEP_STATE_MISSING',
  STATE_INVALID: 'NATURAL_SLEEP_STATE_INVALID',
  STATE_CORRUPT: 'NATURAL_SLEEP_STATE_CORRUPT',
  PRESSURE_FIELDS_MISSING: 'NATURAL_SLEEP_PRESSURE_FIELDS_MISSING',
  PRESSURE_INVALID: 'NATURAL_SLEEP_PRESSURE_INVALID',
  EXPLICIT_OR_FORCED: 'NATURAL_SLEEP_EXPLICIT_OR_FORCED',
  WRITE_FAILED: 'NATURAL_SLEEP_WRITE_FAILED',
});

const BASELINE_NUMERIC_KEYS = Object.freeze([
  'sleepPressureAt', 'wakePressureAt', 'sleepPropensityAt', 'wakePropensityAt',
]);

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const show = (value) => JSON.stringify(value) ?? 'undefined';
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

function invalid(message) {
  throw new XinyunError('INVALID_INPUT', `[natural-sleep] ${message}`, {
    stage: 'natural-sleep',
    retryable: false,
  });
}

function gapOf(code, message) {
  return { code, message };
}

function requireTime(value, name) {
  if (!isFiniteNumber(value) || value < 0) {
    invalid(`${name} 必须是 ≥0 的有限 epoch 秒（实得 ${show(value)}）`);
  }
  return value;
}

function requireRuntimeDir(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    invalid('runtimeDir 必须显式传入（不允许依赖 cwd）');
  }
  return value.trim();
}

function resolveBaseline(baseline) {
  if (baseline === undefined || baseline === null) return NATURAL_SLEEP_BASELINE;
  if (!isRecord(baseline)) invalid('baseline 给出时必须是对象（缺省用明示构造阈值）');
  const resolved = {};
  for (const key of BASELINE_NUMERIC_KEYS) {
    const value = baseline[key] === undefined ? NATURAL_SLEEP_BASELINE[key] : baseline[key];
    if (!isFiniteNumber(value) || value < 0 || value > 1) {
      invalid(`baseline.${key} 必须是 0..1 的有限数（实得 ${show(value)}）`);
    }
    resolved[key] = value;
  }
  if (!(resolved.wakePressureAt < resolved.sleepPressureAt)) {
    invalid(`baseline.wakePressureAt 必须 < sleepPressureAt（实得 ${String(resolved.wakePressureAt)} / ${String(resolved.sleepPressureAt)}）`);
  }
  if (!(resolved.wakePropensityAt <= resolved.sleepPropensityAt)) {
    invalid(`baseline.wakePropensityAt 必须 <= sleepPropensityAt（实得 ${String(resolved.wakePropensityAt)} / ${String(resolved.sleepPropensityAt)}）`);
  }
  return {
    source: NATURAL_SLEEP_SOURCE,
    constructed: true,
    notice: NATURAL_SLEEP_NOTICE,
    ...resolved,
    rules: NATURAL_SLEEP_BASELINE.rules,
  };
}

function thresholdsOf(baseline) {
  return {
    sleepPressureAt: baseline.sleepPressureAt,
    wakePressureAt: baseline.wakePressureAt,
    sleepPropensityAt: baseline.sleepPropensityAt,
    wakePropensityAt: baseline.wakePropensityAt,
  };
}

function baseGaps(thresholds) {
  return [gapOf(
    NATURAL_SLEEP_GAP.BASELINE_CONSTRUCTED,
    `自然睡醒阈值来自明示构造基线（${NATURAL_SLEEP_SOURCE}）：sleepPressureAt=${String(thresholds.sleepPressureAt)}, wakePressureAt=${String(thresholds.wakePressureAt)}, sleepPropensityAt=${String(thresholds.sleepPropensityAt)}, wakePropensityAt=${String(thresholds.wakePropensityAt)}（不是所有者真值/不是硬性作息，可 baseline? 替换）`,
  )];
}

function failResult({ now, thresholds, baseline, ok = false, reason, gaps }) {
  return {
    schema: NATURAL_SLEEP_SCHEMA,
    ok,
    action: 'stay',
    reason,
    now,
    phase: null,
    pressure: null,
    circadian: null,
    thresholds,
    checks: null,
    band: null,
    baseline: { source: baseline.source, constructed: true, notice: baseline.notice },
    gaps,
  };
}

/**
 * 纯决策：由同一状态里的 S（压力/债/时间，用 P2f 纯函数推进 + P6 率缩放）与 C
 * （`circadianSleepPropensityOf`，同状态 `circadian` 或缺省宽弱先验）判定
 * `naturalSleep` / `naturalWake` / `stay`。不读盘/不写盘/不读时钟/随机/模型/timer。
 */
export function naturalSleepDecision(input = {}) {
  if (!isRecord(input)) invalid('naturalSleepDecision 需要对象入参 {state, now, timezone?, energyAxis?, baseline?}');
  const now = requireTime(input.now, 'now');
  if (input.energyAxis !== undefined && input.energyAxis !== null
    && (!isFiniteNumber(input.energyAxis) || input.energyAxis < -100 || input.energyAxis > 100)) {
    invalid(`energyAxis 必须是 -100..100 的有限数或缺省（实得 ${show(input.energyAxis)}）`);
  }
  const baseline = resolveBaseline(input.baseline);
  const thresholds = thresholdsOf(baseline);
  const gaps = baseGaps(thresholds);

  const state = input.state;
  if (state === undefined || state === null) {
    gaps.push(gapOf(NATURAL_SLEEP_GAP.STATE_MISSING, '缺 state（sleep-wake 状态）⇒ 不决策、不写半状态'));
    return failResult({ now, thresholds, baseline, reason: 'state-missing', gaps });
  }
  if (!isRecord(state)) {
    gaps.push(gapOf(NATURAL_SLEEP_GAP.STATE_INVALID, 'state 不是对象 ⇒ 不决策、不写半状态'));
    return failResult({ now, thresholds, baseline, reason: 'state-invalid', gaps });
  }
  if (typeof state.phase !== 'string' || !SLEEP_PHASES.includes(state.phase)) {
    gaps.push(gapOf(NATURAL_SLEEP_GAP.STATE_INVALID, `state.phase 无效（实得 ${show(state.phase)}）⇒ 不决策`));
    return failResult({ now, thresholds, baseline, reason: 'state-invalid', gaps });
  }
  const hasPressure = isFiniteNumber(state.sleepPressure);
  const hasDebt = isFiniteNumber(state.sleepDebt);
  const hasPressureAt = isFiniteNumber(state.pressureAt);
  if (!hasPressure || !hasDebt || !hasPressureAt) {
    const missing = [
      hasPressure ? null : 'sleepPressure',
      hasDebt ? null : 'sleepDebt',
      hasPressureAt ? null : 'pressureAt',
    ].filter(Boolean).join('/');
    gaps.push(gapOf(
      NATURAL_SLEEP_GAP.PRESSURE_FIELDS_MISSING,
      `state 缺 ${missing} ⇒ S 无法按真实 elapsed 推进（不按 0/固定值顶）⇒ stay/不写`,
    ));
    return failResult({ now, thresholds, baseline, reason: 'pressure-fields-missing', gaps });
  }
  if (state.sleepPressure < 0 || state.sleepPressure > 1
    || state.sleepDebt < 0 || state.sleepDebt > 1
    || state.pressureAt < 0 || now < state.pressureAt) {
    gaps.push(gapOf(
      NATURAL_SLEEP_GAP.PRESSURE_INVALID,
      `state 压力字段越界或 now=${String(now)} < pressureAt=${String(state.pressureAt)} ⇒ 不推进负 elapsed、不决策`,
    ));
    return failResult({ now, thresholds, baseline, reason: 'pressure-invalid', gaps });
  }

  let advanced;
  let currentDebt;
  try {
    advanced = advanceSleepPressure({
      pressure: state.sleepPressure,
      at: state.pressureAt,
      now,
      phase: state.phase,
      ...(input.energyAxis === undefined || input.energyAxis === null ? {} : { energyAxis: input.energyAxis }),
    });
    for (const gap of advanced.gaps) gaps.push({ ...gap });
    if (state.phase === SLEEP_PHASE.ASLEEP) {
      const debtAdvanced = sleepDebtAfterSleep({
        sleepDebt: state.sleepDebt,
        pressure: advanced.pressure,
        elapsedSeconds: now - state.pressureAt,
      });
      currentDebt = debtAdvanced.sleepDebt;
    } else {
      currentDebt = state.sleepDebt;
    }
  } catch (error) {
    gaps.push(gapOf(
      NATURAL_SLEEP_GAP.PRESSURE_INVALID,
      `S 压力推进失败（P2f 纯函数拒绝入参）：${messageOf(error)} ⇒ stay/不写`,
    ));
    return failResult({ now, thresholds, baseline, reason: 'pressure-invalid', gaps });
  }

  let circadian;
  try {
    circadian = circadianSleepPropensityOf({
      now,
      ...(state.circadian === undefined || state.circadian === null ? {} : { state: state.circadian }),
      ...(input.timezone === undefined || input.timezone === null ? {} : { timezone: input.timezone }),
    });
  } catch (error) {
    gaps.push(gapOf(
      NATURAL_SLEEP_GAP.STATE_INVALID,
      `C 层昼夜节律无法取得 propensity：${messageOf(error)} ⇒ stay/不写`,
    ));
    return failResult({ now, thresholds, baseline, reason: 'circadian-invalid', gaps });
  }
  for (const gap of circadian.gaps) gaps.push({ ...gap });

  const pressure = advanced.pressure;
  const propensity = circadian.propensity;
  const checks = {
    pressureHigh: pressure >= baseline.sleepPressureAt,
    pressureLow: pressure <= baseline.wakePressureAt,
    propensitySleepy: propensity >= baseline.sleepPropensityAt,
    propensityAwake: propensity <= baseline.wakePropensityAt,
  };
  const band = Number.isInteger(state.wakeBand) ? state.wakeBand : null;
  const result = {
    schema: NATURAL_SLEEP_SCHEMA,
    ok: true,
    action: 'stay',
    reason: 'thresholds-not-met',
    now,
    phase: state.phase,
    pressure: {
      previous: state.sleepPressure,
      current: pressure,
      sleepDebt: currentDebt,
      elapsedSeconds: advanced.elapsedSeconds,
      direction: advanced.direction,
      ratePerHour: advanced.ratePerHour,
      energyAxis: advanced.energyAxis,
      normalizedEnergy: advanced.normalizedEnergy,
      source: SLEEP_PRESSURE_SOURCE,
    },
    circadian: {
      propensity,
      subject: circadian.subject,
      localHour: circadian.localHour,
      sleepCenterHour: circadian.sleepCenterHour,
      strength: circadian.strength,
      sampleCount: circadian.sampleCount,
      source: circadian.source,
      priorApplied: circadian.priorApplied,
    },
    thresholds,
    checks,
    band,
    baseline: { source: baseline.source, constructed: true, notice: baseline.notice },
    gaps,
  };

  if (state.phase === SLEEP_PHASE.ASLEEP) {
    // 强制/显式请求入睡不被自然醒自动改写（当前这一睡眠 episode）
    if (state.sleepOnset === 'forced' || state.sleepOnset === 'request') {
      gaps.push(gapOf(
        NATURAL_SLEEP_GAP.EXPLICIT_OR_FORCED,
        `state.sleepOnset=${state.sleepOnset}（强制/显式请求）⇒ 不自动自然醒，保持 asleep`,
      ));
      result.reason = 'explicit-or-forced';
      return result;
    }
    if (checks.pressureLow && checks.propensityAwake) {
      result.action = 'naturalWake';
      result.reason = 's-low-c-awake';
    }
    return result;
  }
  if (state.phase === SLEEP_PHASE.AWAKE || state.phase === SLEEP_PHASE.DROWSY) {
    if (checks.pressureHigh && checks.propensitySleepy) {
      result.action = 'naturalSleep';
      result.reason = 's-high-c-sleepy';
    }
    return result;
  }
  result.reason = 'phase-not-eligible';
  return result;
}

/**
 * 单次 tick 适配：读同一 `<runtimeDir>/xinyun/sleep-wake.json`，经纯决策后
 * 以既有事件入口落同一状态文件；缺/坏状态 fail-visible 返回 gap、不写半状态。
 * 不调用模型、不新增状态文件/timer。
 */
export function naturalSleepTick(input = {}) {
  if (!isRecord(input)) invalid('naturalSleepTick 需要对象入参 {runtimeDir, now, io?, timezone?, energyAxis?, baseline?}');
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const now = requireTime(input.now, 'now');
  const io = input.io;
  const ioArg = io === undefined ? {} : { io };
  const sanitize = (text) => String(text).replaceAll(runtimeDir, '<runtimeDir>');

  let loaded;
  try {
    loaded = loadSleepWakeState({ runtimeDir, ...ioArg });
  } catch (error) {
    const code = typeof error?.code === 'string' ? error.code : 'FILE_CORRUPT';
    const message = sanitize(messageOf(error));
    return {
      schema: NATURAL_SLEEP_TICK_SCHEMA,
      ok: false,
      action: 'stay',
      reason: 'state-corrupt',
      skipped: 'state-corrupt',
      now,
      phase: null,
      decision: null,
      changed: false,
      written: false,
      state: null,
      error: { code, message },
      gaps: [gapOf(NATURAL_SLEEP_GAP.STATE_CORRUPT, `睡眠记账状态损坏或不可读：${message} ⇒ 不决策/不覆盖坏文件`)],
    };
  }
  if (loaded.status === 'missing' || loaded.exists !== true) {
    return {
      schema: NATURAL_SLEEP_TICK_SCHEMA,
      ok: true,
      action: 'stay',
      reason: 'state-missing',
      skipped: 'state-missing',
      now,
      phase: null,
      decision: null,
      changed: false,
      written: false,
      state: null,
      gaps: [gapOf(
        NATURAL_SLEEP_GAP.STATE_MISSING,
        '缺 xinyun/sleep-wake.json ⇒ 不决策、不创建状态文件、不写',
      )],
    };
  }

  const decision = naturalSleepDecision({
    state: loaded.state,
    now,
    ...(input.timezone === undefined ? {} : { timezone: input.timezone }),
    ...(input.energyAxis === undefined ? {} : { energyAxis: input.energyAxis }),
    ...(input.baseline === undefined ? {} : { baseline: input.baseline }),
  });
  const base = {
    schema: NATURAL_SLEEP_TICK_SCHEMA,
    now,
    phase: loaded.state.phase,
    decision,
    thresholds: decision.thresholds ?? null,
    gaps: [...decision.gaps],
  };

  if (decision.ok !== true || decision.action === 'stay') {
    return {
      ...base,
      ok: decision.ok === true,
      action: 'stay',
      reason: decision.reason,
      changed: false,
      written: false,
      duplicate: false,
      state: loaded.state,
    };
  }

  try {
    const result = decision.action === 'naturalSleep'
      ? recordWorldSleep({ runtimeDir, at: now, now, sleepOnset: 'natural', ...ioArg })
      : recordWorldWake({ runtimeDir, at: now, now, wakeKind: 'natural', ...ioArg });
    return {
      ...base,
      ok: true,
      action: decision.action,
      reason: decision.reason,
      changed: result.changed === true,
      written: result.written === true,
      duplicate: result.duplicate === true,
      phase: result.phase,
      state: result.state,
      result,
      gaps: [...decision.gaps, ...result.gaps],
    };
  } catch (error) {
    const message = sanitize(messageOf(error));
    return {
      ...base,
      ok: false,
      action: decision.action,
      reason: 'write-failed',
      changed: false,
      written: false,
      duplicate: false,
      state: loaded.state,
      error: { code: typeof error?.code === 'string' ? error.code : 'NATURAL_SLEEP_WRITE_FAILED', message },
      gaps: [
        ...decision.gaps,
        gapOf(NATURAL_SLEEP_GAP.WRITE_FAILED, `自然${decision.action === 'naturalSleep' ? '入睡' : '醒来'}事件写入失败：${message} ⇒ 不写半状态/不覆盖原文件`),
      ],
    };
  }
}

export default {
  NATURAL_SLEEP_SCHEMA,
  NATURAL_SLEEP_TICK_SCHEMA,
  NATURAL_SLEEP_SOURCE,
  NATURAL_SLEEP_NOTICE,
  NATURAL_SLEEP_BASELINE,
  CONSTRUCTED_NATURAL_SLEEP_BASELINE,
  NATURAL_SLEEP_GAP,
  naturalSleepDecision,
  naturalSleepTick,
};
