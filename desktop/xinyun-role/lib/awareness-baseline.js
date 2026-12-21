/**
 * lib/awareness-baseline.js —— 觉醒度**明示构造共享基线**（P2c）
 *
 * ⚠️ 本文件里的数值全部是**构造值（CONSTRUCTED_BASELINE）**，**不是所有者真值**，
 *    **仅 lab 基线/测试与显式构造入参用**；不冒充 owner 给定参数，不自造 per-character 参数。
 *    - 来源：`source:'CONSTRUCTED_BASELINE'`（每个返回值都带）。
 *    - cuts [0.2,0.4,0.6,0.8,1.0] 沿用旧仪器量尺（h104-awareness-check 夹具量尺），**不当 owner 值**。
 *    - 其余切点/边界/保底时长/惯性/门槛同上：是共享构造基线，等真实 owner 值到来后替换。
 *    - 真实输入提供者部分接入：会话在场时段分布→subject、快照 weather/emotion→明示构造 offsets
 *      （见 `lib/awareness-inputs.js`，`CONSTRUCTED_OFFSET_MAPPING` 可显式替换、非 owner 真值）；
 *      信条矛盾偏移、惯性模型仍缺口；本文件只提供共享基线常量与精力轴的纯缩放函数，不读盘、不写盘、不读时钟/随机、不调模型。
 */
import { XinyunError } from './errors.js';

export const AWARENESS_BASELINE_SOURCE = 'CONSTRUCTED_BASELINE';
export const AWARENESS_BASELINE_NOTICE = 'CONSTRUCTED_BASELINE：明示构造的共享 lab 基线，不是所有者真值，不是 per-character 参数';

const deepFreeze = (value) => {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
};

const BASELINE_CUTS = Object.freeze([0.2, 0.4, 0.6, 0.8, 1.0]);
const BASELINE_BOUNDS = Object.freeze({ floor: 0, ceiling: 1.2 });
const BASELINE_GUARDS = Object.freeze({ awakeLimitSeconds: 16 * 3600, sleepEnoughSeconds: 8 * 3600 });
const BASELINE_INERTIA = Object.freeze({
  shape: 'linear',
  initialResidual: 0.35,
  horizonSeconds: 1800,
  rateSeconds: 600,
  awakenedSeconds: 0,
});
const BASELINE_WAKE_ENERGY_THRESHOLDS = Object.freeze({ 4: 0.35, 5: 0.65, 6: 1.0 });
const BASELINE_DATA = Object.freeze({
  subject: 0.5,
  offsets: Object.freeze({ weather: 0, emotion: 0, creedConflict: 0 }),
  inertiaResidual: 0,
});

/** 精力轴（-100..100）缩放共享基线的构造系数；不是轴接线，只是纯函数缩放。 */
const ENERGY_SCALING = Object.freeze({
  awakeLimitGainPerUnit: 0.25,
  sleepEnoughGainPerUnit: -0.15,
  inertiaInitialGainPerUnit: -0.25,
  minPositive: 1e-6,
});

/** 冻结的明示构造共享基线（不是所有者真值/仅 lab 基线）。 */
export const AWARENESS_BASELINE = deepFreeze({
  source: AWARENESS_BASELINE_SOURCE,
  constructed: true,
  notice: AWARENESS_BASELINE_NOTICE,
  cuts: [...BASELINE_CUTS],
  bounds: { ...BASELINE_BOUNDS },
  guards: { ...BASELINE_GUARDS },
  inertia: { ...BASELINE_INERTIA },
  wakeEnergyThresholds: { ...BASELINE_WAKE_ENERGY_THRESHOLDS },
  data: { ...BASELINE_DATA, offsets: { ...BASELINE_DATA.offsets } },
});

export const CONSTRUCTED_AWARENESS_BASELINE = AWARENESS_BASELINE;
export const AWARENESS_ENERGY_SCALING = ENERGY_SCALING;

function invalid(message) {
  return new XinyunError('INVALID_INPUT', `[awareness-baseline] ${message}`, {
    stage: 'awareness-baseline',
    retryable: false,
  });
}

function normalizedEnergyOf(input) {
  if (input === undefined || input === null) return 0;
  if (typeof input !== 'number' || !Number.isFinite(input) || input < -100 || input > 100) {
    throw invalid(`energyAxis 必须是 -100..100 的有限数或缺省（实得 ${JSON.stringify(input) ?? 'undefined'}）`);
  }
  return input / 100;
}

const clampPositive = (value) => Math.max(ENERGY_SCALING.minPositive, value);

/**
 * 按精力轴构造一份觉醒度配置（纯函数，无盘/无时钟）。
 * - `energyAxis` 可缺省/null 或数值 -100..100；归一化 `e = energyAxis / 100`；缺省 ⇒ e=0（中性 1）。
 * - 高精力只缩放 guards/inertia 的**共享构造基线**（不是轴接线，不自造 per-character 参数）：
 *     guards.awakeLimitSeconds × (1 + 0.25e)
 *     guards.sleepEnoughSeconds × (1 - 0.15e)
 *     inertia.initialResidual × (1 - 0.25e)
 *   其余 cuts/bounds/inertia 其他字段/wakeEnergyThresholds 原样取自共享构造基线；
 *   缩放结果 clamp 到合法正数（防御性下限 minPositive）。
 * - 返回值可整体传给 `lib/awareness.js:computeAwarenessReading(config, data)`；带 source 声明。
 */
export function awarenessConfigForEnergy(input = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw invalid('awarenessConfigForEnergy 需要对象入参（可空对象；energyAxis 可选）');
  }
  const axis = input.energyAxis;
  const e = normalizedEnergyOf(axis);
  const { awakeLimitGainPerUnit, sleepEnoughGainPerUnit, inertiaInitialGainPerUnit } = ENERGY_SCALING;
  const guards = {
    awakeLimitSeconds: clampPositive(BASELINE_GUARDS.awakeLimitSeconds * (1 + awakeLimitGainPerUnit * e)),
    sleepEnoughSeconds: clampPositive(BASELINE_GUARDS.sleepEnoughSeconds * (1 + sleepEnoughGainPerUnit * e)),
  };
  const inertia = {
    shape: BASELINE_INERTIA.shape,
    initialResidual: clampPositive(BASELINE_INERTIA.initialResidual * (1 + inertiaInitialGainPerUnit * e)),
    horizonSeconds: BASELINE_INERTIA.horizonSeconds,
    rateSeconds: BASELINE_INERTIA.rateSeconds,
    awakenedSeconds: BASELINE_INERTIA.awakenedSeconds,
  };
  return deepFreeze({
    source: AWARENESS_BASELINE_SOURCE,
    constructed: true,
    notice: AWARENESS_BASELINE_NOTICE,
    energyAxis: axis === undefined || axis === null ? 0 : axis,
    normalizedEnergy: e,
    cuts: [...BASELINE_CUTS],
    bounds: { ...BASELINE_BOUNDS },
    guards,
    inertia,
    wakeEnergyThresholds: { ...BASELINE_WAKE_ENERGY_THRESHOLDS },
  });
}

export default {
  AWARENESS_BASELINE_SOURCE,
  AWARENESS_BASELINE_NOTICE,
  AWARENESS_BASELINE,
  CONSTRUCTED_AWARENESS_BASELINE,
  AWARENESS_ENERGY_SCALING,
  awarenessConfigForEnergy,
};
