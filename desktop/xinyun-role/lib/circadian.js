/**
 * lib/circadian.js —— 昼夜节律（生物节律 C）纯函数层（P2j，明示构造宽弱先验）
 *
 * 角色睡眠三块分工（本层只做 C，不碰 S/精力轴/模型/状态文件）：
 *  - C（本层）：「什么时候困 / 什么时候醒」——由本地小时驱动的睡眠倾向（circadian sleep propensity）；
 *  - S（`lib/sleep-pressure.js`）：睡眠压力/睡眠债/动态 guard，按真实 elapsed 推进；
 *  - 精力轴（P6）：经既有 P2f `advanceSleepPressure` 的率缩放表达「睡多/睡少」，本轮不新增轴/不新增 profile。
 *
 * ⚠️ `CIRCADIAN_BASELINE` 全部数值是 **CONSTRUCTED_BASELINE（明示构造的宽弱先验）**，
 *    **不是所有者真值、不是硬性作息、不是科学共识**：
 *  - 初始 `sleepCenterHour` 约 2.5 只是**可替换的构造中心**（宽弱先验，不是“必须 2:30 睡”），
 *    后续由自然睡醒样本的圆形统计调整；
 *  - 初始 `strength=0.2` 低（倾向只在 0.5±0.1 范围轻微变化），样本不足时保持弱先验不漂移；
 *  - `minSamples=6` 是明示构造的「自然样本足够开始调整」阈值，不足时保持弱先验但继续累计证据；
 *  - 命题 `propensity = clamp(0.5 + 0.5 * strength * cos(2π*(localHour - sleepCenterHour)/24), 0, 1)`；
 *    `subject = clamp(0.2 + 0.9 * propensity, 0.2, 1.1)`（旧 awareness 需要 subject 高 = 睡意高）。
 *
 * 纯函数：不读盘/不写盘/不调模型/不读随机；只用传入的 `now`（或注入 `localHour`）与
 *   Node 本地时区（或显式 `timezone`）取本地小时，不读系统当前时钟。
 *  - `circadianSleepPropensityOf({now?, localHour?, timezone?, state?})`：得 propensity/subject/inputs/gaps；
 *    缺 state 用宽弱先验（不 undetermined，标记 `CIRCADIAN_PRIOR_CONSTRUCTED`）；
 *    有统计状态（`sleepCenterHour`/`strength`/`sampleCount`）时按中心/强度与样本证据混合。
 *  - `circadianStateFromSamples({samples, timezone?, prior?})`：对**自然**睡醒时刻（epoch 秒）做
 *    24h 圆形均值/方差（跨午夜正确），先验+证据平滑；样本不足/无样本保持宽弱先验不漂移；
 *    非自然样本（`natural:false`、`sleepOnset` 非 natural、`wakeKind` 非 natural、`kind` 非 natural）
 *    被排除并记 `CIRCADIAN_SAMPLE_NOT_NATURAL` gap；不新增状态文件。
 *  - `updateCircadianState({state?, samples, timezone?, prior?})`：在已有圆形统计证据上累计自然样本，
 *    输出 `{sleepCenterHour, strength, sampleCount, sinSum, cosSum, ...}` 与 sleep-wake 可选 `circadian` 字段兼容。
 */
import { XinyunError } from './errors.js';

export const CIRCADIAN_SOURCE = 'CONSTRUCTED_BASELINE';
export const CIRCADIAN_NOTICE = 'CONSTRUCTED_BASELINE：明示构造的昼夜节律宽弱先验（睡眠中心只是可替换的构造中心，不是硬性作息、不是所有者真值）';

const deepFreeze = (value) => {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
};

/** 冻结的明示构造宽弱先验（不是所有者真值/不是硬性作息）。 */
export const CIRCADIAN_BASELINE = deepFreeze({
  source: CIRCADIAN_SOURCE,
  constructed: true,
  notice: CIRCADIAN_NOTICE,
  sleepCenterHour: 2.5,
  strength: 0.2,
  minSamples: 6,
  priorWeightSamples: 2,
  minStrength: 0.05,
  maxStrength: 0.95,
  propensity: {
    formula: 'propensity = clamp(0.5 + 0.5 * strength * cos(2π*(localHour - sleepCenterHour)/24), 0, 1)',
    min: 0,
    max: 1,
  },
  subject: {
    formula: 'subject = clamp(0.2 + 0.9 * propensity, 0.2, 1.1)',
    base: 0.2,
    span: 0.9,
    min: 0.2,
    max: 1.1,
  },
});
export const CONSTRUCTED_CIRCADIAN_BASELINE = CIRCADIAN_BASELINE;

export const CIRCADIAN_GAP = Object.freeze({
  PRIOR_CONSTRUCTED: 'CIRCADIAN_PRIOR_CONSTRUCTED',
  SAMPLES_INSUFFICIENT: 'CIRCADIAN_SAMPLES_INSUFFICIENT',
  SAMPLE_NOT_NATURAL: 'CIRCADIAN_SAMPLE_NOT_NATURAL',
  STATE_PARTIAL: 'CIRCADIAN_STATE_PARTIAL',
});

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const show = (value) => JSON.stringify(value) ?? 'undefined';
const TWO_PI = Math.PI * 2;
const HOURS_PER_DAY = 24;

function invalid(message) {
  throw new XinyunError('INVALID_INPUT', `[circadian] ${message}`, {
    stage: 'circadian',
    retryable: false,
  });
}

function gapOf(code, message) {
  return { code, message };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeHour(hour) {
  return ((hour % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
}

function hourToAngle(hour) {
  return (hour / HOURS_PER_DAY) * TWO_PI;
}

function angleToHour(angle) {
  return normalizeHour((angle / TWO_PI) * HOURS_PER_DAY);
}

function resolvePrior(prior) {
  if (prior === undefined || prior === null) return CIRCADIAN_BASELINE;
  if (!isRecord(prior)) invalid('prior 给出时必须是对象（缺省用明示构造宽弱先验）');
  const pick = (key) => (prior[key] === undefined ? CIRCADIAN_BASELINE[key] : prior[key]);
  const sleepCenterHour = pick('sleepCenterHour');
  if (!isFiniteNumber(sleepCenterHour) || sleepCenterHour < 0 || sleepCenterHour > 24) {
    invalid(`prior.sleepCenterHour 必须是 0..24 的有限数（实得 ${show(sleepCenterHour)}）`);
  }
  const strength = pick('strength');
  if (!isFiniteNumber(strength) || strength < 0 || strength > 1) {
    invalid(`prior.strength 必须是 0..1 的有限数（实得 ${show(strength)}）`);
  }
  const minSamples = pick('minSamples');
  if (!Number.isInteger(minSamples) || minSamples < 1) {
    invalid(`prior.minSamples 必须是 ≥1 的整数（实得 ${show(minSamples)}）`);
  }
  const priorWeightSamples = pick('priorWeightSamples');
  if (!isFiniteNumber(priorWeightSamples) || priorWeightSamples <= 0) {
    invalid(`prior.priorWeightSamples 必须是 >0 的有限数（实得 ${show(priorWeightSamples)}）`);
  }
  const minStrength = pick('minStrength');
  const maxStrength = pick('maxStrength');
  if (!isFiniteNumber(minStrength) || minStrength < 0 || minStrength > 1) {
    invalid(`prior.minStrength 必须是 0..1 的有限数（实得 ${show(minStrength)}）`);
  }
  if (!isFiniteNumber(maxStrength) || maxStrength < 0 || maxStrength > 1 || maxStrength < minStrength) {
    invalid(`prior.maxStrength 必须是 minStrength..1 的有限数（实得 ${show(maxStrength)}）`);
  }
  return Object.freeze({
    source: CIRCADIAN_SOURCE,
    sleepCenterHour: normalizeHour(sleepCenterHour),
    strength,
    minSamples,
    priorWeightSamples,
    minStrength,
    maxStrength,
    propensity: CIRCADIAN_BASELINE.propensity,
    subject: CIRCADIAN_BASELINE.subject,
  });
}

function localHourInNodeLocal(epochSeconds) {
  const d = new Date(epochSeconds * 1000);
  return d.getHours() + (d.getMinutes() + (d.getSeconds() + d.getMilliseconds() / 1000) / 60) / 60;
}

function localHourInTimezone(epochSeconds, timezone) {
  if (typeof timezone === 'number') {
    if (!isFiniteNumber(timezone) || timezone < -24 || timezone > 24) {
      invalid(`timezone 数值偏移必须是 -24..24 的有限小时数（实得 ${show(timezone)}）`);
    }
    const d = new Date((epochSeconds + timezone * 3600) * 1000);
    return d.getUTCHours() + (d.getUTCMinutes() + (d.getUTCSeconds() + d.getUTCMilliseconds() / 1000) / 60) / 60;
  }
  if (typeof timezone === 'string') {
    const zone = timezone.trim();
    if (zone === '') invalid('timezone 字符串不能为空（可用 IANA 时区名如 UTC/Asia/Shanghai，或数值小时偏移）');
    let parts;
    try {
      parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hourCycle: 'h23',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).formatToParts(new Date(epochSeconds * 1000));
    } catch (error) {
      invalid(`timezone 无法解析（收到 ${show(timezone)}）：${error instanceof Error ? error.message : String(error)}`);
    }
    const get = (type) => Number(parts.find((part) => part.type === type)?.value);
    const hour = get('hour');
    const minute = get('minute');
    const second = get('second');
    if (!Number.isFinite(hour) || !Number.isFinite(minute) || !Number.isFinite(second)) {
      invalid(`timezone 本地时间解析失败（收到 ${show(timezone)}）`);
    }
    return (hour === 24 ? 0 : hour) + (minute + second / 60) / 60;
  }
  invalid(`timezone 必须是 IANA 时区名、数值小时偏移或缺省（实得 ${show(timezone)}）`);
}

function resolveLocalHour(input) {
  const hasLocalHour = input.localHour !== undefined && input.localHour !== null;
  let now = null;
  if (input.now !== undefined && input.now !== null) {
    if (!isFiniteNumber(input.now) || input.now < 0) {
      invalid(`now 必须是 ≥0 的有限 epoch 秒（实得 ${show(input.now)}）`);
    }
    now = input.now;
  }
  if (hasLocalHour) {
    if (!isFiniteNumber(input.localHour)) {
      invalid(`localHour 必须是有限小时数（实得 ${show(input.localHour)}）`);
    }
    return { localHour: normalizeHour(input.localHour), now };
  }
  if (now === null) {
    invalid('circadian 需要 now（≥0 有限 epoch 秒）或显式 localHour');
  }
  const hour = input.timezone === undefined || input.timezone === null
    ? localHourInNodeLocal(now)
    : localHourInTimezone(now, input.timezone);
  return { localHour: normalizeHour(hour), now };
}

function sampleNaturalOf(item, index) {
  if (typeof item === 'number') {
    if (!isFiniteNumber(item) || item < 0) {
      invalid(`samples[${String(index)}] 必须是 ≥0 的有限 epoch 秒（实得 ${show(item)}）`);
    }
    return { at: item, natural: true };
  }
  if (!isRecord(item)) {
    invalid(`samples[${String(index)}] 必须是 epoch 秒或对象 {at, natural?}（实得 ${show(item)}）`);
  }
  if (!isFiniteNumber(item.at) || item.at < 0) {
    invalid(`samples[${String(index)}].at 必须是 ≥0 的有限 epoch 秒（实得 ${show(item.at)}）`);
  }
  if (item.natural !== undefined) {
    if (typeof item.natural !== 'boolean') {
      invalid(`samples[${String(index)}].natural 给出时必须是布尔值（实得 ${show(item.natural)}）`);
    }
    return { at: item.at, natural: item.natural };
  }
  if (item.sleepOnset !== undefined && item.sleepOnset !== null) {
    return { at: item.at, natural: item.sleepOnset === 'natural' };
  }
  if (item.wakeKind !== undefined && item.wakeKind !== null) {
    return { at: item.at, natural: item.wakeKind === 'natural' };
  }
  if (item.kind !== undefined && item.kind !== null) {
    return { at: item.at, natural: item.kind === 'natural' };
  }
  return { at: item.at, natural: true };
}

function collectNaturalSamples(samples, timezone) {
  if (!Array.isArray(samples)) {
    invalid('samples 必须是自然睡醒时刻（epoch 秒或 {at, natural?}）数组');
  }
  let sinSum = 0;
  let cosSum = 0;
  let count = 0;
  let rejected = 0;
  for (const [index, item] of samples.entries()) {
    const parsed = sampleNaturalOf(item, index);
    if (!parsed.natural) {
      rejected += 1;
      continue;
    }
    const hour = timezone === undefined || timezone === null
      ? localHourInNodeLocal(parsed.at)
      : localHourInTimezone(parsed.at, timezone);
    const angle = hourToAngle(normalizeHour(hour));
    sinSum += Math.sin(angle);
    cosSum += Math.cos(angle);
    count += 1;
  }
  const gaps = [];
  if (rejected > 0) {
    gaps.push(gapOf(
      CIRCADIAN_GAP.SAMPLE_NOT_NATURAL,
      `排除 ${String(rejected)} 个非自然睡醒样本（forced/request/woken 等）⇒ 只接受自然样本`,
    ));
  }
  return { sinSum, cosSum, count, gaps };
}

function stateFromAccumulated({ sinSum, cosSum, count, prior, extraGaps }) {
  const gaps = [...extraGaps];
  if (count < prior.minSamples) {
    gaps.push(gapOf(
      CIRCADIAN_GAP.PRIOR_CONSTRUCTED,
      `自然样本不足（${String(count)} < minSamples=${String(prior.minSamples)}）⇒ 保持明示构造宽弱先验 center=${String(prior.sleepCenterHour)}, strength=${String(prior.strength)}（宽弱先验不是硬性作息/不是所有者真值，可替换）`,
    ));
    gaps.push(gapOf(
      CIRCADIAN_GAP.SAMPLES_INSUFFICIENT,
      `自然样本不足：${String(count)} < ${String(prior.minSamples)} ⇒ 不漂移，继续累计证据`,
    ));
    return {
      source: CIRCADIAN_SOURCE,
      constructed: true,
      priorApplied: true,
      estimatedFromSamples: false,
      sleepCenterHour: prior.sleepCenterHour,
      strength: prior.strength,
      sampleCount: count,
      circularVariance: null,
      meanResultantLength: null,
      sinSum,
      cosSum,
      gaps,
    };
  }
  const resultant = Math.hypot(sinSum, cosSum);
  const meanResultantLength = clamp(resultant / count, 0, 1);
  const circularVariance = clamp(1 - meanResultantLength, 0, 1);
  const priorAngle = hourToAngle(prior.sleepCenterHour);
  const priorX = Math.cos(priorAngle);
  const priorY = Math.sin(priorAngle);
  const priorWeight = prior.priorWeightSamples;
  const x = priorWeight * priorX + cosSum;
  const y = priorWeight * priorY + sinSum;
  const combinedMagnitude = Math.hypot(x, y);
  const centerAngle = combinedMagnitude > 1e-12 ? Math.atan2(y, x) : priorAngle;
  const sleepCenterHour = angleToHour(centerAngle);
  const strengthRaw = (prior.strength * priorWeight + meanResultantLength * count) / (priorWeight + count);
  const strength = clamp(strengthRaw, prior.minStrength, prior.maxStrength);
  if (priorWeight > 0) {
    gaps.push(gapOf(
      CIRCADIAN_GAP.PRIOR_CONSTRUCTED,
      `先验+后验平滑：宽弱先验 center=${String(prior.sleepCenterHour)}, strength=${String(prior.strength)}（可替换构造中心，不是硬性作息/不是所有者真值）与 ${String(count)} 个自然样本圆形统计（R=${meanResultantLength.toFixed(3)}）混合`,
    ));
  }
  return {
    source: CIRCADIAN_SOURCE,
    constructed: true,
    priorApplied: true,
    estimatedFromSamples: true,
    sleepCenterHour,
    strength,
    sampleCount: count,
    circularVariance,
    meanResultantLength,
    sinSum,
    cosSum,
    gaps,
  };
}

function existingStatsOf(state, gaps) {
  if (state === undefined || state === null) return { sinSum: 0, cosSum: 0, count: 0 };
  if (!isRecord(state)) invalid('state 给出时必须是对象（缺省从宽弱先验开始）');
  const hasFiniteStats = state.sinSum !== undefined || state.cosSum !== undefined;
  if (hasFiniteStats) {
    if (!isFiniteNumber(state.sinSum) || !isFiniteNumber(state.cosSum)) {
      invalid(`state.sinSum/state.cosSum 必须是有限数（实得 ${show(state.sinSum)} / ${show(state.cosSum)}）`);
    }
    const count = state.sampleCount === undefined ? 0 : state.sampleCount;
    if (!Number.isInteger(count) || count < 0) {
      invalid(`state.sampleCount 必须是 ≥0 的整数（实得 ${show(count)}）`);
    }
    return { sinSum: state.sinSum, cosSum: state.cosSum, count };
  }
  const hasCenter = state.sleepCenterHour !== undefined || state.strength !== undefined;
  if (hasCenter) {
    if (!isFiniteNumber(state.sleepCenterHour) || state.sleepCenterHour < 0 || state.sleepCenterHour > 24) {
      invalid(`state.sleepCenterHour 必须是 0..24 的有限数（实得 ${show(state.sleepCenterHour)}）`);
    }
    if (!isFiniteNumber(state.strength) || state.strength < 0 || state.strength > 1) {
      invalid(`state.strength 必须是 0..1 的有限数（实得 ${show(state.strength)}）`);
    }
    const count = state.sampleCount === undefined ? 0 : state.sampleCount;
    if (!Number.isInteger(count) || count < 0) {
      invalid(`state.sampleCount 必须是 ≥0 的整数（实得 ${show(count)}）`);
    }
    const angle = hourToAngle(normalizeHour(state.sleepCenterHour));
    const magnitude = state.strength * count;
    return { sinSum: magnitude * Math.sin(angle), cosSum: magnitude * Math.cos(angle), count };
  }
  gaps.push(gapOf(CIRCADIAN_GAP.STATE_PARTIAL, 'state 缺已累积圆形统计（sinSum/cosSum/sleepCenterHour/strength）⇒ 按空证据从宽弱先验开始'));
  return { sinSum: 0, cosSum: 0, count: 0 };
}

/** 由自然睡醒样本（epoch 秒）算圆形统计状态（纯函数；不读盘/不写盘/不读时钟/随机/模型）。 */
export function circadianStateFromSamples(input = {}) {
  if (!isRecord(input)) invalid('circadianStateFromSamples 需要对象入参 {samples, timezone?, prior?}');
  const samples = input.samples === undefined ? [] : input.samples;
  const prior = resolvePrior(input.prior);
  const collected = collectNaturalSamples(samples, input.timezone);
  return stateFromAccumulated({
    sinSum: collected.sinSum,
    cosSum: collected.cosSum,
    count: collected.count,
    prior,
    extraGaps: collected.gaps,
  });
}

/** 在已有圆形统计状态上累计新的自然样本并重新平滑（纯函数；不读盘/不写盘/不读时钟/随机/模型）。 */
export function updateCircadianState(input = {}) {
  if (!isRecord(input)) invalid('updateCircadianState 需要对象入参 {state?, samples, timezone?, prior?}');
  const samples = input.samples === undefined ? [] : input.samples;
  const prior = resolvePrior(input.prior);
  const gaps = [];
  const base = existingStatsOf(input.state, gaps);
  const collected = collectNaturalSamples(samples, input.timezone);
  for (const gap of collected.gaps) gaps.push(gap);
  return stateFromAccumulated({
    sinSum: base.sinSum + collected.sinSum,
    cosSum: base.cosSum + collected.cosSum,
    count: base.count + collected.count,
    prior,
    extraGaps: gaps,
  });
}

function resolvePropensityState(state, prior) {
  if (state === undefined || state === null) {
    return {
      centerHour: prior.sleepCenterHour,
      strength: prior.strength,
      sampleCount: 0,
      evidenceWeight: 0,
      stateSource: 'prior',
      gaps: [gapOf(
        CIRCADIAN_GAP.PRIOR_CONSTRUCTED,
        `缺 circadian 统计状态 ⇒ 用明示构造宽弱先验 center=${String(prior.sleepCenterHour)}, strength=${String(prior.strength)}（可替换构造中心，不是硬性作息/不是所有者真值）`,
      )],
    };
  }
  if (!isRecord(state)) invalid('state 给出时必须是对象（含 sleepCenterHour/strength/sampleCount）');
  const gaps = [];
  const hasCenter = state.sleepCenterHour !== undefined && state.sleepCenterHour !== null;
  const hasStrength = state.strength !== undefined && state.strength !== null;
  let centerHour = prior.sleepCenterHour;
  let strength = prior.strength;
  if (hasCenter) {
    if (!isFiniteNumber(state.sleepCenterHour) || state.sleepCenterHour < 0 || state.sleepCenterHour > 24) {
      invalid(`state.sleepCenterHour 必须是 0..24 的有限数（实得 ${show(state.sleepCenterHour)}）`);
    }
    centerHour = normalizeHour(state.sleepCenterHour);
  }
  if (hasStrength) {
    if (!isFiniteNumber(state.strength) || state.strength < 0 || state.strength > 1) {
      invalid(`state.strength 必须是 0..1 的有限数（实得 ${show(state.strength)}）`);
    }
    strength = state.strength;
  }
  if (!hasCenter || !hasStrength) {
    gaps.push(gapOf(
      CIRCADIAN_GAP.STATE_PARTIAL,
      `state 缺 ${[hasCenter ? null : 'sleepCenterHour', hasStrength ? null : 'strength'].filter(Boolean).join('/')} ⇒ 缺项用宽弱先验补（不猜）`,
    ));
  }
  let sampleCount = null;
  if (state.sampleCount !== undefined && state.sampleCount !== null) {
    if (!Number.isInteger(state.sampleCount) || state.sampleCount < 0) {
      invalid(`state.sampleCount 必须是 ≥0 的整数（实得 ${show(state.sampleCount)}）`);
    }
    sampleCount = state.sampleCount;
  }
  // 样本不足阈值时，把统计状态与宽弱先验按证据权重混合（样本不足不漂移）
  const evidenceWeight = sampleCount === null ? 1 : clamp(sampleCount / prior.minSamples, 0, 1);
  let effectiveCenter = centerHour;
  let effectiveStrength = strength;
  if (evidenceWeight < 1) {
    const stateAngle = hourToAngle(centerHour);
    const priorAngle = hourToAngle(prior.sleepCenterHour);
    const x = evidenceWeight * Math.cos(stateAngle) + (1 - evidenceWeight) * Math.cos(priorAngle);
    const y = evidenceWeight * Math.sin(stateAngle) + (1 - evidenceWeight) * Math.sin(priorAngle);
    const mag = Math.hypot(x, y);
    effectiveCenter = mag > 1e-12 ? angleToHour(Math.atan2(y, x)) : prior.sleepCenterHour;
    effectiveStrength = prior.strength * (1 - evidenceWeight) + strength * evidenceWeight;
    gaps.push(gapOf(
      CIRCADIAN_GAP.PRIOR_CONSTRUCTED,
      `circadian 样本不足阈值（sampleCount=${String(sampleCount ?? 0)} < ${String(prior.minSamples)}）⇒ 与明示构造宽弱先验 center=${String(prior.sleepCenterHour)}, strength=${String(prior.strength)} 按证据权重 ${evidenceWeight.toFixed(3)} 混合（可替换构造中心，不是硬性作息/不是所有者真值）`,
    ));
  }
  return {
    centerHour: effectiveCenter,
    strength: effectiveStrength,
    sampleCount: sampleCount ?? 0,
    evidenceWeight,
    stateSource: sampleCount === null ? 'state-explicit' : (sampleCount >= prior.minSamples ? 'state-samples' : 'state-blended-prior'),
    gaps,
  };
}

/**
 * 本地小时 → 昼夜节律睡眠倾向与 subject（纯函数；不读盘/不写盘/不调模型/不读系统时钟）。
 * - `localHour` 可显式注入（0..24 归一化，便于测试）；否则由 `now`（≥0 epoch 秒）经 `timezone`
 *   （缺省 Node 本地时区/DST；可给 IANA 名或数值小时偏移）取本地小时；
 * - `state` 缺省/null ⇒ 宽弱先验（不 undetermined，gaps 标 `CIRCADIAN_PRIOR_CONSTRUCTED`）；
 *   给出 `sleepCenterHour`/`strength`/`sampleCount` 时按中心/强度混合（样本不足阈值时与先验按权重混合）；
 * - `propensity = clamp(0.5 + 0.5*strength*cos(2π*(localHour-center)/24), 0, 1)`；
 *   `subject = clamp(0.2 + 0.9*propensity, 0.2, 1.1)`（subject 高 = 睡意高，供旧 awareness）；
 * - 返回 `{propensity, subject, localHour, sleepCenterHour, strength, sampleCount, source, constructed,
 *   priorApplied, gaps, inputs}`；非法入参抛结构化 `INVALID_INPUT`。
 */
export function circadianSleepPropensityOf(input = {}) {
  if (!isRecord(input)) invalid('circadianSleepPropensityOf 需要对象入参 {now?, localHour?, timezone?, state?}');
  const prior = resolvePrior(input.prior);
  const { localHour, now } = resolveLocalHour(input);
  const resolved = resolvePropensityState(input.state, prior);
  const angle = hourToAngle(localHour) - hourToAngle(resolved.centerHour);
  const rawPropensity = 0.5 + 0.5 * resolved.strength * Math.cos(angle);
  const propensity = clamp(rawPropensity, prior.propensity.min, prior.propensity.max);
  const rawSubject = prior.subject.base + prior.subject.span * propensity;
  const subject = clamp(rawSubject, prior.subject.min, prior.subject.max);
  return {
    propensity,
    propensityRaw: rawPropensity,
    subject,
    subjectRaw: rawSubject,
    localHour,
    sleepCenterHour: resolved.centerHour,
    strength: resolved.strength,
    sampleCount: resolved.sampleCount,
    source: CIRCADIAN_SOURCE,
    constructed: true,
    priorApplied: resolved.evidenceWeight < 1,
    gaps: resolved.gaps.map((gap) => ({ ...gap })),
    inputs: {
      now,
      localHour,
      timezone: input.timezone === undefined || input.timezone === null ? 'local' : input.timezone,
      sleepCenterHour: resolved.centerHour,
      strength: resolved.strength,
      sampleCount: resolved.sampleCount,
      evidenceWeight: resolved.evidenceWeight,
      stateSource: resolved.stateSource,
      prior: {
        sleepCenterHour: prior.sleepCenterHour,
        strength: prior.strength,
        minSamples: prior.minSamples,
      },
    },
  };
}

export default {
  CIRCADIAN_SOURCE,
  CIRCADIAN_NOTICE,
  CIRCADIAN_BASELINE,
  CONSTRUCTED_CIRCADIAN_BASELINE,
  CIRCADIAN_GAP,
  circadianSleepPropensityOf,
  circadianStateFromSamples,
  updateCircadianState,
};
