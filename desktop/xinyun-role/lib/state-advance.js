/**
 * lib/state-advance.js —— M2-B2：提交后按真实经过时间推进角色状态（恰好一次 / 可重放）
 *
 * 依据：`snapshot.at`（上一轮提交时刻，epoch 秒）→ 本轮提交时刻的 Δt。
 *  - Δt > 0：对 `character.emotion` 的九个持续维按 `app/data/emotion-half-life.json`
 *    的 τ_base（分钟）与 P2 乘数回落，只作用于「偏离静息」的部分：
 *      value = clamp(resting + (current − resting) · exp(−Δt / (60·τ_eff)), 0, 1)
 *    静息取 `character.restingDrift.rest`（或 `character.resting`）；缺某维数据 ⇒ 跳过该维并记 gap，
 *    不发明默认值/阈值；推动量不编造（本轮无新推动）。
 *    纯函数复用已编译核心 `core/numeric/emotion-dynamics.js` 的 `decayFactorOf` /
 *    `recoveryMultiplierOf`，十维清单与值域取 `core/emotion10.js`。
 *  - `character.affection`：复用原 compiled `core/numeric/affection-state.js:buildAffectionState`
 *    （基线＝`initParams.affectionBase`／断面的 `character.affectionBase`／classId→`affectionBaseSeedOf`；
 *    已批标量＝`approved-values-stage3.json`；暂缺/驱动维＝`affection-weights.json`）＋
 *    `core/numeric/affection-impact.js:affectionStep`：
 *      · 时间回归：按真实 Δt（秒）折成小时（`aff.regression_coefficient` 单位为「每小时」，
 *        `regressionRate = regressionCoefficient × Δt/3600`）走原函数的 `-displacement × rate` 回归腿；
 *      · 期待驱动：`stateAdvance.expectation.driverValues`（如 `aff_longing`）按原装配口径送进
 *        `drivenIds/driverValues`；`trustDelta`（如 `aff_trust`）送进 `expectation`（染色腿）；
 *      · 缺参数件／缺基线／坏当前值／Δ 非法 ⇒ 不写假值、保留原 `character.affection` 并逐条记 gap；
 *        驱动维无驱动值时按原函数进 `skipped`（不按 0 顶、不拿当前值顶）并记 gap。
 *  - `character.derived`：若快照有该对象且 `app/data/vad-loads.json` 可读 ⇒ 用核心
 *    `core/derive/live-derived.js:derivedRowsLive`（驱动＝推进后的情绪十维）重算
 *    valence / ambivalence / arousal；算不出则保留并记 gap。
 *  - `character.expression`：核心 `expressionBaselineFrom` 需要 `preset.values` 与 resting 上游；
 *    快照只存 `classId` ⇒ 由 compiled `presetOf(bits)`／`emotionInitOfBits(bits)` ＋显式
 *    `dataDir/vad-loads.json` 现算（仅当情绪本轮已推进；算不出则保留原值并记 gap）。
 *  - 静息表（`character.restingDrift.rest`／`character.resting`）缺失时按 `classId` 调
 *    compiled `emotionInitOfBits(bits).base` 现算十维（不默认值）；`character.derived` 缺子对象时
 *    也可由推进后的情绪现算。
 *  - `snapshot.at` 缺失/非有限、Δt < 0（时钟回拨）⇒ 不推进并记 gap；Δt = 0 ⇒ 零回落（恒等）。
 *
 * 本模块不写盘、不读进程 cwd、不读写档案目录外文件；所有数据路径由显式 `dataDir` 推导。
 * 幂等由 TurnCommitter 保证：快照只在该轮提交原子写中写回一次，重放直接回放回执，
 * 崩溃重试若快照已是本轮则跳过推进。
 */
import './compiled-data-paths.js';

import { join } from 'node:path';

import { loadSync } from './lazy-load.js';

import { readJsonFile, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { EMOTION10_PERSISTENT, INSTANT_DIM, LEVEL_RANGE, PULLED, applyDelta, clearInstant, acceptanceOf, approachOf, distanceOf } from '../../../app/dist/core/emotion10.js';
import { parseAppraisalDelta } from '../../../app/dist/core/appraisal-delta.js';
import { decayFactorOf, recoveryMultiplierOf } from '../../../app/dist/core/numeric/emotion-dynamics.js';
import { derivedRowsLive } from '../../../app/dist/core/derive/live-derived.js';
import { readVadLoads } from '../../../app/dist/core/numeric/vad-loads.js';
import { affectionStep } from '../../../app/dist/core/numeric/affection-impact.js';
import { buildAffectionState, pendingDriverDimsOf, drivenDimsOf } from '../../../app/dist/core/numeric/affection-state.js';

import { readPushCoeff, EMOTION_PUSH_COEFF_ID } from './appraisal.js';
import { STATE_ADVANCE_SCHEMA } from './state-advance-schema.js';

export { STATE_ADVANCE_SCHEMA };

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const clampLevel = (value) => Math.min(LEVEL_RANGE[1], Math.max(LEVEL_RANGE[0], value));

const compiledEmotion = () => loadSync('../../../app/dist/core/init/snapshot-emotion.js');
const compiledPreset = () => loadSync('../../../app/dist/core/init/preset-gen.js');
const compiledExpression = () => loadSync('../../../app/dist/core/derive/expression-baseline.js');

function bitsOfSnapshot(snapshot) {
  const classId = snapshot?.classId;
  if (typeof classId !== 'string' || !/^[LR]+$/u.test(classId)) return null;
  return [...classId];
}

/** 静息表：优先断面已有（restingDrift.rest → resting → initParams.resting → emotionResting）；无则按原口径由 classId 现算（emotionInitOfBits(bits).base，十维）。 */
function restTableOf(snapshot, character, gaps) {
  if (isRecord(character.restingDrift) && isRecord(character.restingDrift.rest)) return character.restingDrift.rest;
  if (isRecord(character.resting)) return character.resting;
  if (isRecord(snapshot?.initParams) && isRecord(snapshot.initParams.resting) && Object.keys(snapshot.initParams.resting).length > 0) return snapshot.initParams.resting;
  if (isRecord(character.emotionResting)) return character.emotionResting;
  const bits = bitsOfSnapshot(snapshot);
  if (bits === null) return null;
  try {
    return compiledEmotion().emotionInitOfBits(bits).base;
  } catch (error) {
    gaps.push(`情绪回落静息值算不出（classId=${String(snapshot?.classId)}）：${error instanceof Error ? error.message : String(error)} ⇒ 保留原值`);
    return null;
  }
}

function readHalfLifeSpec(dataDir, io) {
  const file = join(dataDir, 'emotion-half-life.json');
  let raw;
  try {
    raw = readJsonFile(file, io);
  } catch (error) {
    return { spec: null, gaps: [`情绪回落数据件不可读（${file}）：${error instanceof Error ? error.message : String(error)} ⇒ 情绪不回落，保留原值`] };
  }
  if (raw === null) {
    return { spec: null, gaps: [`情绪回落数据件缺失（${file}）⇒ 情绪不回落，保留原值`] };
  }
  if (!isRecord(raw) || !isRecord(raw.dims) || !isRecord(raw.recoveryAxis)) {
    return { spec: null, gaps: [`情绪回落数据件形状不对（${file}：缺 dims／recoveryAxis）⇒ 情绪不回落，保留原值`] };
  }
  const { fastEnd, slowEnd } = raw.recoveryAxis;
  if (!finite(fastEnd) || !finite(slowEnd) || fastEnd <= 0 || slowEnd <= 0) {
    return { spec: null, gaps: [`情绪回落数据件形状不对（${file}：recoveryAxis 缺有效 fastEnd／slowEnd）⇒ 情绪不回落，保留原值`] };
  }
  return { spec: raw, gaps: [] };
}

function resolveMultiplier(snapshot, spec, gaps) {
  const t = snapshot?.initParams?.personaAxes?.P2;
  if (!finite(t)) {
    gaps.push('P2 轴位缺（snapshot.initParams.personaAxes.P2 无值）⇒ 按核心 resolveEmotionHalfLife 口径乘数取精确 1.0 并点名（不按 0.5 顶）');
    return {
      multiplier: 1,
      recovery: { status: 'missing', why: 'P2（per_recovery）无值：snapshot.initParams.personaAxes.P2 不是有限数 ⇒ 乘数取精确 1.0（＝不传 P2）' },
      usable: true,
    };
  }
  try {
    const multiplier = recoveryMultiplierOf(t, spec);
    return { multiplier, recovery: { status: 'given', t }, usable: true };
  } catch (error) {
    gaps.push(`P2／半衰期乘数算不出（t=${String(t)}）：${error instanceof Error ? error.message : String(error)} ⇒ 情绪不回落，保留原值`);
    return {
      multiplier: null,
      recovery: { status: 'missing', why: error instanceof Error ? error.message : String(error) },
      usable: false,
    };
  }
}

function advanceEmotion({ snapshot, character, dt, dataDir, io, gaps }) {
  const emotionCurrent = isRecord(character.emotion) ? character.emotion : null;
  const reading = {
    applied: false,
    preserved: true,
    multiplier: null,
    recovery: null,
    dims: {},
    skippedDims: [],
    instantDims: [INSTANT_DIM],
  };
  if (emotionCurrent === null) {
    gaps.push('状态推进：快照缺 character.emotion ⇒ 情绪不回落，保留原值');
    return { emotion: null, reading };
  }
  if (dt === 0) {
    reading.reason = 'no-elapsed-time';
    return { emotion: null, reading };
  }
  const { spec, gaps: specGaps } = readHalfLifeSpec(dataDir, io);
  if (spec === null) {
    gaps.push(...specGaps);
    reading.reason = 'half-life-data-unavailable';
    return { emotion: null, reading };
  }
  const mult = resolveMultiplier(snapshot, spec, gaps);
  reading.multiplier = mult.multiplier;
  reading.recovery = mult.recovery;
  if (!mult.usable) {
    reading.reason = 'recovery-multiplier-unavailable';
    return { emotion: null, reading };
  }

  const restTable = restTableOf(snapshot, character, gaps);
  if (restTable === null) {
    reading.reason = 'resting-table-unavailable';
    reading.skippedDims.push(...EMOTION10_PERSISTENT.map((dim) => ({ dim, why: '缺静息表（character.restingDrift.rest／character.resting 不存在，且无法由 classId 现算）' })));
    gaps.push('情绪回落跳过：快照缺静息表（restingDrift.rest／resting 都不存在，且无法由 classId 现算）⇒ 保留原值（不按 0 顶）');
    return { emotion: null, reading };
  }
  const nextEmotion = { ...emotionCurrent };
  let changed = 0;

  for (const dim of EMOTION10_PERSISTENT) {
    const current = emotionCurrent[dim];
    if (!finite(current)) {
      reading.skippedDims.push({ dim, why: '当前值缺或不是有限数' });
      gaps.push(`情绪回落跳过「${dim}」：快照 character.emotion.${dim} 缺当前值（保留原值；不按 0 顶）`);
      continue;
    }
    const resting = restTable[dim];
    if (!finite(resting)) {
      reading.skippedDims.push({ dim, why: '缺该维静息值' });
      gaps.push(`情绪回落跳过「${dim}」：静息值不是有限数（缺 resting[${dim}]）⇒ 保留原值（不按 0 顶）`);
      continue;
    }
    const tauBase = spec.dims[dim]?.tauMinutes;
    if (!finite(tauBase) || tauBase <= 0) {
      reading.skippedDims.push({ dim, why: '缺该维 τ_base（emotion-half-life.json）' });
      gaps.push(`情绪回落跳过「${dim}」：emotion-half-life.json 缺有效 tauMinutes（保留原值；不发明默认值）`);
      continue;
    }
    const tauMinutes = tauBase * mult.multiplier;
    const factor = decayFactorOf(tauMinutes, dt);
    const rawValue = resting + (current - resting) * factor;
    const value = clampLevel(rawValue);
    nextEmotion[dim] = value;
    reading.dims[dim] = { from: current, to: value, resting, tauMinutes, factor };
    changed += 1;
  }

  if (changed === 0) {
    reading.reason = 'no-decayable-dim';
    gaps.push('情绪回落：没有任何情绪维可回落（逐维 gap 见上）⇒ 保留原值');
    return { emotion: null, reading };
  }
  reading.applied = true;
  reading.preserved = false;
  return { emotion: nextEmotion, reading };
}

function preservedAffectionDims(affection) {
  const dims = {};
  if (!isRecord(affection)) return dims;
  for (const [dim, value] of Object.entries(affection)) {
    if (finite(value)) dims[dim] = { from: value, to: value, preserved: true };
  }
  return dims;
}

function readDataJson(dataDir, fileName, io, label) {
  const file = join(dataDir, fileName);
  let raw;
  try {
    raw = readJsonFile(file, io);
  } catch (error) {
    return { value: null, gap: `${label}不可读（${fileName}）：${error instanceof Error ? error.message : String(error)} ⇒ 感情不推进，保留原值` };
  }
  if (raw === null) {
    return { value: null, gap: `${label}缺失（${fileName}）⇒ 感情不推进，保留原值（不发明默认值）` };
  }
  return { value: raw, gap: null };
}

/** 感情基线：断面 initParams.affectionBase → character.affectionBase → classId 经 compiled affectionBaseSeedOf 现算。 */
function affectionBaseOfSnapshot(snapshot) {
  const fromInit = isRecord(snapshot?.initParams) && isRecord(snapshot.initParams.affectionBase) ? snapshot.initParams.affectionBase : null;
  if (fromInit !== null && Object.keys(fromInit).length > 0) return { base: fromInit, source: 'initParams.affectionBase', gap: null };
  const fromCharacter = isRecord(snapshot?.character) && isRecord(snapshot.character.affectionBase) ? snapshot.character.affectionBase : null;
  if (fromCharacter !== null && Object.keys(fromCharacter).length > 0) return { base: fromCharacter, source: 'character.affectionBase', gap: null };
  const bits = bitsOfSnapshot(snapshot);
  if (bits !== null) {
    try {
      const seeded = compiledEmotion().affectionBaseSeedOf(bits);
      if (isRecord(seeded) && Object.keys(seeded).length > 0) {
        return { base: seeded, source: 'classId→compiled affectionBaseSeedOf', gap: null };
      }
    } catch (error) {
      return {
        base: null,
        source: null,
        gap: `感情基线算不出（classId=${String(snapshot?.classId)}，compiled affectionBaseSeedOf）：${error instanceof Error ? error.message : String(error)} ⇒ 感情不推进，保留原值`,
      };
    }
  }
  return {
    base: null,
    source: null,
    gap: '感情推进跳过：缺感情基线（initParams.affectionBase／character.affectionBase 都没有，且无法由 classId 经 compiled affectionBaseSeedOf 现算）⇒ 保留原值（不按 0 顶）',
  };
}

function advanceAffection({ snapshot, character, dt, expectation, dataDir, io, gaps }) {
  const reading = {
    applied: false,
    preserved: true,
    status: 'skipped',
    reason: null,
    deltaSeconds: finite(dt) ? dt : null,
    dims: {},
    skipped: [],
    gaps: [],
  };
  const note = (gap) => {
    if (typeof gap !== 'string' || gap.trim() === '') return;
    if (!reading.gaps.includes(gap)) reading.gaps.push(gap);
    if (!gaps.includes(gap)) gaps.push(gap);
  };
  const currentAffection = isRecord(character.affection) ? character.affection : null;
  if (currentAffection === null) {
    reading.reason = 'affection-missing';
    note('感情未推进：快照缺 character.affection ⇒ 保留');
    return { affection: null, reading };
  }
  reading.dims = preservedAffectionDims(currentAffection);
  if (!finite(dt) || dt < 0) {
    reading.status = 'failed';
    reading.reason = 'delta-seconds-invalid';
    note(`感情推进跳过：Δt 不是非负有限秒（收到 ${String(dt)}）⇒ 保留原值`);
    return { affection: null, reading };
  }

  const approvedRead = readDataJson(dataDir, 'approved-values-stage3.json', io, '感情已批数值数据件');
  if (approvedRead.value === null) {
    reading.status = 'failed';
    reading.reason = 'approved-values-unavailable';
    note(approvedRead.gap);
    return { affection: null, reading };
  }
  const weightsRead = readDataJson(dataDir, 'affection-weights.json', io, '感情权重数据件');
  if (weightsRead.value === null) {
    reading.status = 'failed';
    reading.reason = 'affection-weights-unavailable';
    note(weightsRead.gap);
    return { affection: null, reading };
  }
  let pending;
  let driven;
  try {
    pending = pendingDriverDimsOf(weightsRead.value);
    driven = drivenDimsOf(weightsRead.value);
  } catch (error) {
    reading.status = 'failed';
    reading.reason = 'affection-weights-invalid';
    note(`感情权重数据件形状不对（affection-weights.json）：${error instanceof Error ? error.message : String(error)} ⇒ 保留原值（不猜缺哪些维）`);
    return { affection: null, reading };
  }
  const baseRead = affectionBaseOfSnapshot(snapshot);
  if (baseRead.base === null) {
    reading.status = 'failed';
    reading.reason = 'affection-base-unavailable';
    note(baseRead.gap);
    return { affection: null, reading };
  }

  let state;
  try {
    // 原装配口径（core/numeric/affection-state.ts:buildAffectionState）：base/bounds/已批标量/暂缺维/驱动维全部原函数现算。
    state = buildAffectionState(baseRead.base, approvedRead.value, pending, currentAffection, driven);
  } catch (error) {
    reading.status = 'failed';
    reading.reason = 'affection-state-invalid';
    note(`感情状态装配失败（compiled buildAffectionState）：${error instanceof Error ? error.message : String(error)} ⇒ 保留原值（不按 0 顶）`);
    return { affection: null, reading };
  }
  if (!finite(state.regressionRate) || state.regressionRate < 0) {
    reading.status = 'failed';
    reading.reason = 'regression-rate-invalid';
    note(`感情回归系数非法（aff.regression_coefficient=${String(state.regressionRate)}）⇒ 保留原值`);
    return { affection: null, reading };
  }

  // 驱动维（aff_longing）：只认 affection-weights.json 里带 driver 的行；缺值按原函数放进 skipped（不按 0 顶）。
  const expectationRecord = isRecord(expectation) ? expectation : null;
  const driverValuesInput = expectationRecord !== null && isRecord(expectationRecord.driverValues) ? expectationRecord.driverValues : null;
  const trustDeltaInput = expectationRecord !== null && isRecord(expectationRecord.trustDelta) ? expectationRecord.trustDelta : null;
  const skipped = [...state.skipped];
  const drivenIds = [];
  const driverGiven = {};
  for (const row of state.driven) {
    const value = driverValuesInput !== null ? driverValuesInput[row.id] : undefined;
    if (!finite(value)) {
      const skip = {
        id: row.id,
        reason: `驱动源「${row.driver}」这一轮没有可算输入（期待窗口无 driverValues.${row.id}）⇒ 不出值（不按 0 顶、不拿当前值顶）`,
        upstreamValue: null,
      };
      skipped.push(skip);
      note(`感情驱动维「${row.id}」跳过：${skip.reason}`);
      continue;
    }
    drivenIds.push(row.id);
    driverGiven[row.id] = value;
  }

  // 期待结账信任位移：只把有限数送进原 `expectation` 染色腿（不另写加减）；非有限值点名不落。
  let expectationInput = null;
  if (trustDeltaInput !== null && Object.keys(trustDeltaInput).length > 0) {
    const clean = {};
    for (const [dim, delta] of Object.entries(trustDeltaInput)) {
      if (!finite(delta)) {
        note(`期待信任位移「${dim}」不是有限数（${String(delta)}）⇒ 不送进感情更新（不按 0 顶）`);
        continue;
      }
      clean[dim] = delta;
    }
    if (Object.keys(clean).length > 0) expectationInput = clean;
  }

  // 按真实 Δt 做时间回归：aff.regression_coefficient 申报单位为「每小时」⇒ 有效 rate＝原始 rate×Δt秒/3600。
  // 原 affectionStep 公式 `-displacement * regressionRate` 不再复制，直接交原 compiled 函数执行。
  const elapsedHours = dt / 3600;
  const effectiveRegressionRate = state.regressionRate * elapsedHours;
  let result;
  try {
    result = affectionStep({
      current: state.current,
      base: state.base,
      bounds: state.bounds,
      regressionRate: effectiveRegressionRate,
      driftCoefficient: state.driftCoefficient,
      beta: state.beta,
      gain: state.gain,
      impact: null,
      push: null,
      skipped: skipped.map((row) => row.id),
      ...(drivenIds.length === 0 ? {} : { drivenIds, driverValues: driverGiven }),
      ...(expectationInput === null ? {} : { expectation: expectationInput }),
    });
  } catch (error) {
    reading.status = 'failed';
    reading.reason = 'affection-step-failed';
    note(`感情一步失败（compiled affectionStep）：${error instanceof Error ? error.message : String(error)} ⇒ 保留原值（不伪造更新）`);
    return { affection: null, reading };
  }
  if (result.status !== 'resolved') {
    reading.status = 'failed';
    reading.reason = 'affection-step-undetermined';
    note(`感情一步未定（compiled affectionStep）：${result.reason} ⇒ 保留原值（不按 0 顶）`);
    return { affection: null, reading };
  }
  const step = result.value;
  for (const gap of Array.isArray(step.gaps) ? step.gaps : []) note(gap);

  const after = { ...step.after };
  const changedIds = new Set((Array.isArray(step.changed) ? step.changed : []).map((row) => row.id));
  reading.dims = {};
  for (const [dim, to] of Object.entries(after)) {
    const rawFrom = currentAffection[dim];
    const from = finite(rawFrom) ? rawFrom : null;
    reading.dims[dim] = {
      from,
      to,
      delta: from === null ? null : to - from,
      changed: changedIds.has(dim),
    };
  }
  reading.applied = true;
  reading.preserved = false;
  reading.status = 'applied';
  reading.reason = null;
  reading.baseSource = baseRead.source;
  reading.regression = {
    deltaSeconds: dt,
    elapsedHours,
    ratePerHour: state.regressionRate,
    effectiveRate: effectiveRegressionRate,
    source: 'approved-values-stage3.json#aff.regression_coefficient（每小时）× Δt/3600',
  };
  reading.skipped = skipped.map((row) => ({ ...row }));
  reading.step = {
    changed: Array.isArray(step.changed) ? step.changed.map((row) => ({ ...row })) : [],
    impact: step.impact === null ? null : structuredClone(step.impact),
    consolidation: structuredClone(step.consolidation),
    driven: {
      applied: Array.isArray(step.driven?.applied) ? step.driven.applied.map((row) => ({ ...row })) : [],
      why: step.driven?.why ?? null,
    },
    drift: structuredClone(step.drift),
    impulse: structuredClone(step.impulse),
    expectation: structuredClone(step.expectation),
    settle: structuredClone(step.settle),
  };
  return { affection: after, reading };
}

function advanceDerived({ character, emotionNext, dataDir, gaps }) {
  const reading = { applied: false, preserved: true, values: {}, gaps: [] };
  const emotion = emotionNext;
  if (emotion === null) {
    const gap = '派生量未重算：情绪本轮未推进（驱动源未变）⇒ 保留原值';
    reading.gaps.push(gap);
    gaps.push(gap);
    return { derived: null, reading };
  }
  const vadFile = join(dataDir, 'vad-loads.json');
  let vad;
  try {
    vad = readVadLoads(vadFile);
  } catch (error) {
    const gap = `派生量未重算：读取 VAD 负载数据件失败（${vadFile}：${error instanceof Error ? error.message : String(error)}）⇒ 保留原值`;
    reading.gaps.push(gap);
    gaps.push(gap);
    return { derived: null, reading };
  }
  let result;
  try {
    result = derivedRowsLive({ values: emotion, inputs: { vad } });
  } catch (error) {
    const gap = `派生量未重算：核心 derivedRowsLive 失败（${error instanceof Error ? error.message : String(error)}）⇒ 保留原值`;
    reading.gaps.push(gap);
    gaps.push(gap);
    return { derived: null, reading };
  }
  if (!isRecord(result) || result.status !== 'rows' || !Array.isArray(result.rows)) {
    const gap = '派生量未重算：derivedRowsLive 未返回 rows（上游缺）⇒ 保留原值';
    reading.gaps.push(gap);
    gaps.push(gap);
    return { derived: null, reading };
  }
  const rows = new Map(result.rows.map((row) => [row?.id, row]));
  const mapping = [['emo_valence', 'valence'], ['emo_ambivalence', 'ambivalence'], ['emo_arousal', 'arousal']];
  const nextDerived = isRecord(character.derived) ? { ...character.derived } : {};
  let changed = 0;
  for (const [rowId, key] of mapping) {
    const row = rows.get(rowId);
    if (row !== undefined && row.status === 'computed' && finite(row.value)) {
      nextDerived[key] = row.value;
      reading.values[key] = row.value;
      changed += 1;
    } else {
      const gap = `派生根「${rowId}」未重算（${row?.reason ?? '核心未给出 computed 值'}）⇒ 保留原值`;
      reading.gaps.push(gap);
      gaps.push(gap);
    }
  }
  if (changed === 0) {
    reading.reason = 'no-derived-row-computed';
    return { derived: null, reading };
  }
  reading.applied = true;
  reading.preserved = false;
  return { derived: nextDerived, reading };
}

function advanceExpression(snapshot, character, dataDir, gaps) {
  const reading = {
    applied: false,
    preserved: true,
    reason: null,
  };
  try {
    const bits = bitsOfSnapshot(snapshot);
    if (bits === null) throw new Error(`断面缺合法 classId（收到 ${String(snapshot?.classId)}）`);
    const preset = compiledPreset().presetOf(bits);
    const init = compiledEmotion().emotionInitOfBits(bits);
    const vad = readVadLoads(join(dataDir, 'vad-loads.json'));
    const baseline = compiledExpression().expressionBaselineFrom(preset.values, init.base, { vadRestingArousal: vad.resting });
    const profile = baseline.profile;
    const nextExpression = {
      ...(isRecord(character.expression) ? character.expression : {}),
      actionDensity: profile.actionDensity,
      metaphorTemperature: profile.metaphorTemperature,
      selfDisclosure: profile.selfDisclosure,
      initiative: profile.initiative,
      addressForm: profile.addressForm,
    };
    reading.applied = true;
    reading.preserved = false;
    reading.reason = null;
    reading.source = 'core/derive/expression-baseline.js:expressionBaselineFrom(presetOf(bits).values, emotionInitOfBits(bits).base)';
    return { expression: nextExpression, reading };
  } catch (error) {
    reading.reason = isRecord(character.expression) ? 'expression-baseline-unavailable' : 'expression-missing';
    const gap = `表达 expression 未重算：核心 expressionBaselineFrom／classId 输入不可用（${error instanceof Error ? error.message : String(error)}）⇒ 保留原值`;
    reading.gaps = [gap];
    gaps.push(gap);
    return { expression: null, reading };
  }
}

function collectAppraisalGaps(appraisal) {
  const out = [];
  if (Array.isArray(appraisal?.gaps)) {
    for (const gap of appraisal.gaps) {
      if (typeof gap === 'string' && gap.trim() !== '') out.push(gap.trim());
    }
  }
  if (out.length === 0 && isRecord(appraisal?.error)) {
    const code = typeof appraisal.error.code === 'string' ? appraisal.error.code : 'APPRAISAL_FAILED';
    const message = typeof appraisal.error.message === 'string' ? appraisal.error.message : '';
    out.push(`评价六数（appraisal）未产出（${code}）：${message || '未给原因'} ⇒ 本轮不推动情绪（保留回落结果）`);
  }
  return [...new Set(out)];
}

function collectExpectationGaps(expectation) {
  if (!Array.isArray(expectation?.gaps)) return [];
  return [...new Set(
    expectation.gaps
      .filter((gap) => typeof gap === 'string' && gap.trim() !== '')
      .map((gap) => gap.trim()),
  )];
}

/** 评价六数 → 情绪十维推动（先由调用方按真实 Δt 回落，再调用本函数；轮末 clearInstant）。 */
function applyAppraisalPush({ emotionBefore, dataDir, io, appraisal, gaps }) {
  const reading = {
    applied: false,
    preserved: true,
    status: 'absent',
    reason: null,
    source: typeof appraisal.source === 'string' ? appraisal.source : null,
    delta: isRecord(appraisal.delta) ? structuredClone(appraisal.delta) : null,
    error: isRecord(appraisal.error) ? structuredClone(appraisal.error) : null,
    coeffId: EMOTION_PUSH_COEFF_ID,
    coeff: null,
    coeffSource: null,
    dims: {},
    relief: null,
    levels: null,
    instantSurprise: null,
    nextState: null,
    gaps: [],
  };
  const pushGaps = collectAppraisalGaps(appraisal);
  for (const gap of pushGaps) {
    reading.gaps.push(gap);
    gaps.push(gap);
  }
  if (emotionBefore === null) {
    reading.status = 'skipped';
    reading.reason = 'emotion-missing';
    gaps.push('评价推动跳过：快照缺 character.emotion ⇒ 保留（不推动）');
    return { emotion: null, reading };
  }

  const rawDelta = appraisal.delta;
  if (!isRecord(rawDelta)) {
    reading.status = reading.error !== null ? 'failed' : 'missing';
    reading.reason = reading.status === 'failed' ? (reading.error?.code ?? 'appraisal-failed') : 'delta-missing';
    if (reading.gaps.length === 0) {
      const gap = reading.status === 'failed'
        ? '评价六数失败：本轮无有效读数 ⇒ 不推动情绪（保留回落结果）'
        : '评价六数：本轮无有效读数（未判/未产出）⇒ 不推动情绪（保留回落结果）';
      reading.gaps.push(gap);
      gaps.push(gap);
    }
    return { emotion: null, reading };
  }

  let delta;
  try {
    // 严格复核（缓存读数/直接调用均走原解析器）：d_acceptance 出现即抛、缺键/越界/非法 JSON 点名。
    delta = parseAppraisalDelta(JSON.stringify(rawDelta));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const gap = `评价六数读数非法（不推动情绪）：${message}`;
    reading.status = 'invalid';
    reading.reason = 'delta-invalid';
    reading.error = {
      code: 'APPRAISAL_DELTA_INVALID',
      message,
      ...(typeof error?.name === 'string' && error.name !== '' ? { name: error.name } : {}),
    };
    reading.gaps.push(gap);
    gaps.push(gap);
    return { emotion: null, reading };
  }
  reading.delta = { ...delta };

  const coeffRead = readPushCoeff(dataDir, io);
  reading.coeffSource = coeffRead.source;
  if (coeffRead.coeff === null) {
    const gap = `评价推动跳过：${coeffRead.gap}`;
    reading.status = 'coeff-missing';
    reading.reason = 'push-coeff-unavailable';
    reading.error = { code: 'APPRAISAL_COEFF_MISSING', message: coeffRead.gap };
    reading.gaps.push(gap);
    gaps.push(gap);
    return { emotion: null, reading };
  }
  reading.coeff = coeffRead.coeff;

  const levelsBefore = {};
  for (const dim of EMOTION10_PERSISTENT) {
    const value = emotionBefore[dim];
    if (finite(value)) levelsBefore[dim] = value;
  }
  // 六维统一系数（与 entry-pipeline.ts:emotion9OfSnapshot 同口径）：对象键＝情绪维 id。
  const coeffs = Object.fromEntries(PULLED.map((dim) => [dim, coeffRead.coeff]));
  let applied;
  try {
    applied = applyDelta({ levels: levelsBefore, instantSurprise: null }, delta, coeffs);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const gap = `评价推动失败（applyDelta 原文，不推动、保留回落结果）：${message}`;
    reading.status = 'failed';
    reading.reason = 'apply-delta-failed';
    reading.error = { code: 'APPRAISAL_APPLY_FAILED', message };
    reading.gaps.push(gap);
    gaps.push(gap);
    return { emotion: null, reading };
  }

  reading.status = 'applied';
  reading.reason = null;
  reading.applied = true;
  reading.preserved = false;
  reading.levels = { ...applied.levels };
  reading.instantSurprise = applied.instantSurprise;
  for (const [key, dim] of [
    ['d_joy', 'emo_joy'], ['d_sadness', 'emo_sadness'], ['d_disgust', 'emo_disgust'],
    ['d_fear', 'emo_fear'], ['d_anger', 'emo_anger'], ['d_relief', 'emo_relief'],
  ]) {
    if (!(key in delta)) continue;
    const from = levelsBefore[dim];
    reading.dims[dim] = {
      from: finite(from) ? from : null,
      to: applied.levels[dim],
      delta: delta[key],
      push: delta[key] * coeffRead.coeff,
    };
  }
  reading.relief = {
    judged: 'd_relief' in delta,
    delta: 'd_relief' in delta ? delta.d_relief : null,
    valueBeforeClear: applied.levels.emo_relief,
  };

  // 轮末：原 clearInstant —— 瞬时惊讶清空（只存在一轮）＋ emo_relief 归零（不跨轮累积）。
  const cleared = clearInstant(applied);
  reading.nextState = { levels: { ...cleared.levels }, instantSurprise: cleared.instantSurprise };
  reading.relief.valueAfterClear = cleared.levels.emo_relief;

  // 断面十维持久化（对齐原 adapters/snapshot-entry.ts:265-268）：
  // 九持续维取轮末值（emo_relief 已归零）；`emo_surprise` 记**当轮**惊讶（只存在一轮；下一轮
  // 无新惊讶/失败时清 0）；判不了(null) 时读数保留 null（不按 0 顶），快照十维仍须有限数 ⇒ 记 0（清除态）。
  const surpriseOut = typeof applied.instantSurprise === 'number' && finite(applied.instantSurprise)
    ? applied.instantSurprise
    : 0;
  const nextEmotion = { ...emotionBefore, ...cleared.levels, emo_surprise: surpriseOut };
  return { emotion: nextEmotion, reading };
}

/**
 * 基于 snapshot.at → atEpochSeconds 的 Δt 推进快照角色状态（不改入参对象）。
 * @param {{snapshot: object, atEpochSeconds: number, dataDir: string, io?: object, appraisal?: object|null}} input
 * @returns {{snapshot: object, reading: object}}
 */
export function advanceSnapshotState(input = {}) {
  const { snapshot } = input;
  const appraisal = isRecord(input.appraisal) ? input.appraisal : null;
  const expectation = isRecord(input.expectation) ? structuredClone(input.expectation) : null;
  const io = input.io ?? NODE_IO;
  const at = input.atEpochSeconds;
  const dataDir = typeof input.dataDir === 'string' ? input.dataDir.trim() : '';
  const gaps = [];
  const reading = {
    schema: STATE_ADVANCE_SCHEMA,
    applied: false,
    status: 'skipped',
    reason: null,
    previousAt: null,
    at: finite(at) ? at : null,
    deltaSeconds: null,
    emotion: null,
    affection: null,
    derived: null,
    expression: null,
    gaps,
  };
  // 期待链（承诺/兑现/渴望/信任）当轮读数与 gap：与 appraisal 一样作为 stateAdvance 的单一源随快照落盘，
  // 不另建库、不改封存档案；失败/缺轴/缺参数件只记 gap 不阻断。
  if (expectation !== null) {
    reading.expectation = structuredClone(expectation);
    for (const gap of collectExpectationGaps(expectation)) {
      if (!gaps.includes(gap)) gaps.push(gap);
    }
  }
  const annotateSkippedAppraisal = () => {
    if (appraisal === null) return;
    const pushGaps = collectAppraisalGaps(appraisal);
    for (const gap of pushGaps) gaps.push(gap);
    reading.appraisal = {
      applied: false,
      preserved: true,
      status: appraisal.error !== null ? 'failed' : 'missing',
      reason: reading.reason,
      source: typeof appraisal.source === 'string' ? appraisal.source : null,
      delta: isRecord(appraisal.delta) ? structuredClone(appraisal.delta) : null,
      error: isRecord(appraisal.error) ? structuredClone(appraisal.error) : null,
      coeffId: EMOTION_PUSH_COEFF_ID,
      coeff: null,
      dims: {},
      gaps: pushGaps,
    };
  };

  if (!isRecord(snapshot)) {
    gaps.push('状态推进跳过：snapshot 不是对象 ⇒ 保留');
    reading.reason = 'snapshot-invalid';
    annotateSkippedAppraisal();
    return { snapshot, reading };
  }
  if (dataDir === '') {
    gaps.push('状态推进跳过：未注入 dataDir（不依赖 cwd）⇒ 保留原值');
    reading.reason = 'dataDir-missing';
    annotateSkippedAppraisal();
    return { snapshot, reading };
  }
  if (!finite(at)) {
    gaps.push('状态推进跳过：本轮提交时刻不是有限数 ⇒ 不推进');
    reading.reason = 'at-missing';
    annotateSkippedAppraisal();
    return { snapshot, reading };
  }
  const previousAt = snapshot.at;
  reading.previousAt = finite(previousAt) ? previousAt : null;
  if (!finite(previousAt)) {
    gaps.push('状态推进跳过：快照缺 snapshot.at（或不是有限数）⇒ 不推进、保留原值');
    reading.reason = 'snapshot-at-missing';
    annotateSkippedAppraisal();
    return { snapshot, reading };
  }
  const dt = at - previousAt;
  reading.deltaSeconds = dt;
  if (dt < 0) {
    gaps.push(`状态推进跳过：时钟回拨（Δt=${String(dt)} 秒 < 0）⇒ 不推进、保留原值`);
    reading.reason = 'clock-rollback';
    annotateSkippedAppraisal();
    return { snapshot, reading };
  }
  if (dt === 0 && appraisal === null) {
    // Δt = 0 且无评价推动 ⇒ 零回落（恒等）：不动情绪/派生/感情/表达，也不产生缺参数 gap。
    reading.reason = 'no-elapsed-time';
    return { snapshot, reading };
  }

  const character = isRecord(snapshot.character) ? snapshot.character : null;
  if (character === null) {
    gaps.push('状态推进跳过：快照缺 character 对象 ⇒ 保留');
    reading.reason = 'character-missing';
    annotateSkippedAppraisal();
    return { snapshot, reading };
  }

  const emotionCurrent = isRecord(character.emotion) ? character.emotion : null;
  let emotionResult;
  if (dt > 0) {
    emotionResult = advanceEmotion({ snapshot, character, dt, dataDir, io, gaps });
  } else {
    emotionResult = {
      emotion: null,
      reading: {
        applied: false,
        preserved: true,
        multiplier: null,
        recovery: null,
        reason: 'no-elapsed-time',
        dims: {},
        skippedDims: [],
        instantDims: [INSTANT_DIM],
      },
    };
  }
  // 先时间回落（decay），再评价推动（push）；缺回落数据时仍可推动（保留回落失败 gap）。
  const baseForPush = emotionResult.emotion !== null ? emotionResult.emotion : emotionCurrent;
  let pushResult = { emotion: null, reading: null };
  if (appraisal !== null) {
    pushResult = applyAppraisalPush({ emotionBefore: baseForPush, dataDir, io, appraisal, gaps });
    reading.appraisal = pushResult.reading;
  }
  let emotionNext = null;
  if (pushResult.emotion !== null) emotionNext = pushResult.emotion;
  else if (emotionResult.emotion !== null) {
    emotionNext = appraisal === null
      ? emotionResult.emotion
      : { ...emotionResult.emotion, emo_surprise: 0 }; // 本轮评价未推动 ⇒ 上一轮瞬时惊讶只存在一轮，轮末清 0
  }
  // 关系向度（接纳／趋近／疏离）：由「上一轮感情」＋本轮情绪现算（原 H192/H193；不走评价推动量）。
  // 缺感情或缺少所需维 ⇒ 保持上一轮值并记 gap（缺一份感情＝没判，不按 0 顶）。
  let relationImpulse = { applied: false, source: 'missing', values: {}, gaps: [] };
  const priorAffection = isRecord(character.affection) ? character.affection : null;
  if (emotionNext !== null && priorAffection !== null) {
    try {
      const levels = emotionNext;
      const acceptance = acceptanceOf({ affection: priorAffection, levels });
      const approach = approachOf({ affection: priorAffection, levels });
      const distance = distanceOf({ affection: priorAffection, levels });
      emotionNext = { ...emotionNext, emo_acceptance: acceptance, emo_approach: approach, emo_distance: distance };
      relationImpulse = {
        applied: true,
        source: 'previous-affection',
        values: { emo_acceptance: acceptance, emo_approach: approach, emo_distance: distance },
        gaps: [],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      gaps.push(`关系向度（接纳／趋近／疏离）未重算：${message} ⇒ 保持上一轮值（不按 0 顶）`);
      relationImpulse = { applied: false, source: 'missing', values: {}, gaps: [message] };
    }
  }
  const pushApplied = pushResult.reading?.applied === true;
  const emotionApplied = emotionResult.reading.applied || pushApplied || relationImpulse.applied;
  if (relationImpulse.applied) {
    emotionResult.reading.applied = true;
    emotionResult.reading.preserved = false;
  }
  if (pushResult.reading !== null) {
    emotionResult.reading.push = pushResult.reading;
    if (pushApplied) {
      emotionResult.reading.applied = true;
      emotionResult.reading.preserved = false;
    }
  }

  const affectionResult = advanceAffection({
    snapshot, character, dt, expectation, dataDir, io, gaps,
  });
  const affectionApplied = affectionResult.reading.applied === true;
  if (isRecord(expectation) && affectionResult.reading.preserved && typeof affectionResult.reading.reason === 'string' && affectionResult.reading.reason !== 'affection-missing') {
    const names = [];
    if (isRecord(expectation.driverValues)) names.push(...Object.keys(expectation.driverValues));
    if (isRecord(expectation.trustDelta)) names.push(...Object.keys(expectation.trustDelta));
    if (names.length > 0) {
      gaps.push(
        `期待链驱动值/信任位移（${[...new Set(names)].join('、')}）未写入 character.affection（${affectionResult.reading.reason}）⇒ 保留原值（不伪造更新；读数见 stateAdvance.expectation）`,
      );
    }
  }
  const derivedResult = advanceDerived({ character, emotionNext, dataDir, gaps });
  const expressionResult = emotionApplied
    ? advanceExpression(snapshot, character, dataDir, gaps)
    : {
      expression: null,
      reading: {
        applied: false,
        preserved: true,
        reason: emotionResult.reading.reason ?? 'emotion-not-advanced',
      },
    };

  reading.emotion = emotionResult.reading;
  reading.relationImpulse = relationImpulse;
  reading.affection = affectionResult.reading;
  reading.derived = derivedResult.reading;
  reading.expression = expressionResult.reading;

  const anyApplied = emotionApplied || affectionApplied || derivedResult.reading.applied || expressionResult.reading.applied;
  reading.applied = anyApplied;
  reading.status = anyApplied ? 'applied' : 'skipped';
  if (!anyApplied && reading.reason === null) reading.reason = 'nothing-advanced';

  const nextCharacter = { ...character };
  if (emotionNext !== null) nextCharacter.emotion = emotionNext;
  if (affectionResult.affection !== null) nextCharacter.affection = affectionResult.affection;
  if (derivedResult.derived !== null) nextCharacter.derived = derivedResult.derived;
  if (expressionResult.expression !== null) nextCharacter.expression = expressionResult.expression;
  if (emotionNext === null && affectionResult.affection === null && derivedResult.derived === null && expressionResult.expression === null) {
    return { snapshot, reading };
  }
  const nextSnapshot = { ...snapshot, character: nextCharacter };
  return { snapshot: nextSnapshot, reading };
}
