/**
 * lib/awareness.js —— 旧觉醒度（awareness）／唤醒能量累积的**纯函数薄适配层**
 *
 * 口径（2026-12-20 P2a）：
 *  - 机制不重写、算式不复制：经 `lib/lazy-load.js` 同步加载已编译旧核心
 *    `app/dist/core/numeric/awareness.js` 与 `app/dist/core/numeric/wake-accumulator.js`；
 *    缺编译产物 ⇒ fail-visible（抛 `AWARENESS_COMPILED_MISSING`，不内嵌第二份实现）。
 *  - 只导出纯函数与只读常量；不读盘、不写盘、不读时钟/随机、不调模型、不读 cwd。
 *  - 数值纪律沿用旧件：切点/边界/保底时长/门槛/偏移**都由调用方显式注入**；
 *    本模块**不提供默认 config、不造数值**。`computeAwarenessReading` 缺 config/data
 *    显式入参 ⇒ 抛 `INVALID_INPUT`；data 内缺测量值 ⇒ 原样返回旧口径 `undetermined`（不补 0）。
 *  - 六档 1–6 中入睡档 4–6（`SLEEPING_BANDS`）；档位只是读数，不是状态源。
 */
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';

const AWARENESS_MODULE = '../../../app/dist/core/numeric/awareness.js';
const WAKE_ACCUMULATOR_MODULE = '../../../app/dist/core/numeric/wake-accumulator.js';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function loadCompiled(specifier, label) {
  try {
    return loadSync(specifier);
  } catch (error) {
    const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'LOAD_FAILED';
    throw new XinyunError(
      'AWARENESS_COMPILED_MISSING',
      `[awareness] 缺已编译旧模块（${label}）：${specifier}（${code}）；不复制算式，先构建 app/dist`,
      { stage: 'awareness', retryable: false, cause: error },
    );
  }
}

const compiledAwareness = () => loadCompiled(AWARENESS_MODULE, 'awareness');
const compiledWakeAccumulator = () => loadCompiled(WAKE_ACCUMULATOR_MODULE, 'wake-accumulator');

function invalid(message) {
  return new XinyunError('INVALID_INPUT', `[awareness] ${message}`, { stage: 'awareness', retryable: false });
}

/* ───────────────────────── 只读常量（来自 compiled，冻结副本） ───────────────────────── */

const baseAwareness = compiledAwareness();

export const AWARENESS_BAND_COUNT = baseAwareness.AWARENESS_BAND_COUNT;
export const AWARENESS_CUT_COUNT = baseAwareness.AWARENESS_CUT_COUNT;
export const AWARENESS_BANDS = Object.freeze(
  baseAwareness.AWARENESS_BANDS.map((spec) => Object.freeze({ ...spec })),
);
export const SLEEPING_BANDS = Object.freeze([...baseAwareness.SLEEPING_BANDS]);
export const AWARENESS_PENDING = Object.freeze(
  baseAwareness.AWARENESS_PENDING.map((spec) => Object.freeze({ ...spec })),
);
export const AWARENESS_PENDING_IDS = Object.freeze([...baseAwareness.AWARENESS_PENDING_IDS]);
export const INERTIA_SHAPES = Object.freeze([...baseAwareness.INERTIA_SHAPES]);

/* ───────────────────────── 纯函数包装（全部委派 compiled，不复制算式） ───────────────────────── */

/** 档号守卫（1–6）。 */
export function isAwarenessBand(value) {
  return compiledAwareness().isAwarenessBand(value);
}

/** 惯性余量（旧 `inertiaResidual`；形状/参数全部显式传入，不复制衰减算式）。 */
export function inertiaResidual(params) {
  if (!isRecord(params)) {
    throw invalid('inertiaResidual 需要对象入参 {shape, initialResidual, horizonSeconds, rateSeconds, awakenedSeconds}');
  }
  return compiledAwareness().inertiaResidual(params);
}

/** 按档号取登记项（取不到 ⇒ 旧口径抛）。 */
export function awarenessBandSpec(band) {
  return compiledAwareness().awarenessBandSpec(band);
}

/** 按 id 取待定登记项（取不到 ⇒ 旧口径抛）。 */
export function awarenessPendingSpec(id) {
  return compiledAwareness().awarenessPendingSpec(id);
}

/** 六档映射（切点必须显式传入，归深一档）。 */
export function bandOf(continuous, cuts) {
  if (!Array.isArray(cuts)) {
    throw invalid('bandOf 必须显式传入 cuts（五条切点；不自造切点/默认值）');
  }
  return compiledAwareness().bandOf(continuous, cuts);
}

/** 这一档是不是「不回」的入睡档（4–6）。 */
export function isSleepingBand(band) {
  return compiledAwareness().isSleepingBand(band);
}

/**
 * 一轮觉醒度读数（旧 `computeAwareness`）：
 * config 与 data 都必须显式传入；data 内缺测量值由旧口径返回 `undetermined`（不补 0、不猜）。
 */
export function computeAwarenessReading(config, data) {
  if (!isRecord(config)) {
    throw invalid('computeAwarenessReading 必须显式传入 config（切点/边界/保底时长；无默认值）');
  }
  if (!isRecord(data)) {
    throw invalid('computeAwarenessReading 必须显式传入 data（本轮测量值；缺字段按旧口径 undetermined）');
  }
  return compiledAwareness().computeAwareness(config, data);
}

function requireThresholds(thresholds, name) {
  if (!isRecord(thresholds)) {
    throw invalid(`${name} 必须显式传入 thresholds（按档门槛；无默认值）`);
  }
  return thresholds;
}

/** 取某档唤醒能量门槛（缺项/非正有限 ⇒ 旧口径抛）。 */
export function wakeEnergyThreshold(thresholds, band) {
  return compiledAwareness().wakeEnergyThreshold(requireThresholds(thresholds, 'wakeEnergyThreshold'), band);
}

/** 一次刺激的 E 累积跃迁（E += v；达门槛跳一档、E 归零）。 */
export function wakeEnergyStep(input) {
  if (!isRecord(input)) throw invalid('wakeEnergyStep 需要对象入参 {band, energy, value, thresholds}');
  return compiledAwareness().wakeEnergyStep(input);
}

/** 一次刺激 ⇒ 单步累积读数（复用旧 wake-accumulator，不复制状态/算式）。 */
export function accumulateWake(state, value, thresholds) {
  return compiledWakeAccumulator().accumulateWake(state, value, requireThresholds(thresholds, 'accumulateWake'));
}

/** 同档连续多次刺激 ⇒ 逐步读数（复用旧 wake-accumulator）。 */
export function accumulateWakeSeries(state, values, thresholds) {
  return compiledWakeAccumulator().accumulateWakeSeries(state, values, requireThresholds(thresholds, 'accumulateWakeSeries'));
}

/** 累积读数摘要（旧件提供；透明透出供诊断）。 */
export function describeAccumulation(steps) {
  return compiledWakeAccumulator().describeAccumulation(steps);
}

export default {
  AWARENESS_BAND_COUNT,
  AWARENESS_CUT_COUNT,
  AWARENESS_BANDS,
  SLEEPING_BANDS,
  AWARENESS_PENDING,
  AWARENESS_PENDING_IDS,
  INERTIA_SHAPES,
  isAwarenessBand,
  awarenessBandSpec,
  awarenessPendingSpec,
  bandOf,
  isSleepingBand,
  inertiaResidual,
  computeAwarenessReading,
  wakeEnergyThreshold,
  wakeEnergyStep,
  accumulateWake,
  accumulateWakeSeries,
  describeAccumulation,
};
