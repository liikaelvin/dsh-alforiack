/**
 * test/awareness.test.mjs —— 旧觉醒度/唤醒能量纯函数薄适配层（P2a）
 *
 * 夹具（cuts/bounds/guards）来自旧 h104-awareness-check.mjs，只测试用，不是产品默认值。
 * 不读真实档案/配置、不写盘、不调模型；纯函数比对 compiled 旧核心。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AWARENESS_BANDS,
  AWARENESS_BAND_COUNT,
  AWARENESS_CUT_COUNT,
  AWARENESS_PENDING,
  AWARENESS_PENDING_IDS,
  INERTIA_SHAPES,
  SLEEPING_BANDS,
  accumulateWake,
  accumulateWakeSeries,
  awarenessBandSpec,
  bandOf,
  computeAwarenessReading,
  describeAccumulation,
  isAwarenessBand,
  isSleepingBand,
  wakeEnergyStep,
  wakeEnergyThreshold,
} from '../lib/awareness.js';
import * as compiledAwareness from '../../../app/dist/core/numeric/awareness.js';
import * as compiledWake from '../../../app/dist/core/numeric/wake-accumulator.js';

const FIXTURE_CUTS = Object.freeze([0.2, 0.4, 0.6, 0.8, 1.0]);
const FIXTURE_CONFIG = Object.freeze({
  cuts: FIXTURE_CUTS,
  bounds: Object.freeze({ floor: 0, ceiling: 1.2 }),
  guards: Object.freeze({ awakeLimitSeconds: 100, sleepEnoughSeconds: 50 }),
});
const fixtureData = (subject, overrides = {}) => ({
  subject,
  offsets: { weather: 0, emotion: 0, creedConflict: 0 },
  inertiaResidual: 0,
  awakeStreakSeconds: 1,
  sleepStreakSeconds: 1,
  ...overrides,
});

test('只读常量来自 compiled：六档表/入睡档 4–6/待定登记冻结可见、无默认数值', () => {
  assert.equal(AWARENESS_BAND_COUNT, 6);
  assert.equal(AWARENESS_CUT_COUNT, 5);
  assert.equal(AWARENESS_BANDS.length, 6);
  assert.deepEqual(AWARENESS_BANDS.map((spec) => spec.band), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...SLEEPING_BANDS], [4, 5, 6]);
  assert.equal(AWARENESS_BANDS.filter((spec) => spec.responds === false).map((spec) => spec.band).join(','), '4,5,6');
  assert.equal(Object.isFrozen(AWARENESS_BANDS), true);
  assert.equal(Object.isFrozen(AWARENESS_BANDS[0]), true);
  assert.equal(Object.isFrozen(SLEEPING_BANDS), true);
  assert.equal(Object.isFrozen(AWARENESS_PENDING), true);
  assert.equal(Object.isFrozen(AWARENESS_PENDING_IDS), true);
  assert.equal(Object.isFrozen(INERTIA_SHAPES), true);
  assert.deepEqual(AWARENESS_PENDING.map((spec) => spec.id), [...AWARENESS_PENDING_IDS]);
  assert.ok(AWARENESS_PENDING_IDS.includes('awareness.band_cuts'));
  assert.ok(AWARENESS_PENDING_IDS.includes('awareness.wake_energy_thresholds'));
  for (const spec of AWARENESS_PENDING) {
    assert.equal(Object.values(spec).some((value) => typeof value === 'number'), false, '待定登记不得含数值');
  }
  assert.deepEqual(AWARENESS_BANDS, compiledAwareness.AWARENESS_BANDS);
  assert.equal(awarenessBandSpec(4).state, compiledAwareness.awarenessBandSpec(4).state);
  assert.equal(isAwarenessBand(1), true);
  assert.equal(isAwarenessBand(7), false);
});

test('六档映射用旧夹具：切点归深一档；1–3 醒着、4–6 入睡；非法档抛', () => {
  const boundaries = [
    [0.19, 1], [0.2, 2], [0.39, 2], [0.4, 3], [0.59, 3], [0.6, 4],
    [0.79, 4], [0.8, 5], [0.99, 5], [1.0, 6], [1.2, 6],
  ];
  for (const [value, expected] of boundaries) {
    assert.equal(bandOf(value, FIXTURE_CUTS), expected, `bandOf(${value})`);
    assert.equal(bandOf(value, FIXTURE_CUTS), compiledAwareness.bandOf(value, FIXTURE_CUTS));
    assert.equal(isSleepingBand(expected), expected >= 4);
  }
  assert.equal(isSleepingBand(1), false);
  assert.equal(isSleepingBand(3), false);
  assert.equal(isSleepingBand(4), true);
  assert.equal(isSleepingBand(6), true);
  assert.throws(() => isSleepingBand(0), /未知档位/u);
  assert.throws(() => isSleepingBand(7), /未知档位/u);
  assert.throws(() => bandOf(0.5, undefined), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => bandOf(0.5, [0.2, 0.4]), /恰 5 条/u);
  assert.throws(() => bandOf(0.5, [0.2, 0.4, 0.4, 0.8, 1.0]), /严格递增/u);
});

test('computeAwarenessReading 复用旧 computeAwareness：显式 config/data；缺值返回旧 undetermined 不猜', () => {
  // 醒着/入睡两端与夹具一致（h104-awareness-check：subject 0.05→档1，1.1→档6）
  assert.deepEqual(
    computeAwarenessReading(FIXTURE_CONFIG, fixtureData(0.05)),
    compiledAwareness.computeAwareness(FIXTURE_CONFIG, fixtureData(0.05)),
  );
  assert.equal(computeAwarenessReading(FIXTURE_CONFIG, fixtureData(0.05)).value.band, 1);
  assert.equal(computeAwarenessReading(FIXTURE_CONFIG, fixtureData(1.1)).value.band, 6);

  // 截断/钳制 + 偏移 − 惯性：主体 0.5 + 0.1 + 0.05 + 0.05 − 0.1 = 0.6 ⇒ 档 4（切点归深）
  const mid = computeAwarenessReading(FIXTURE_CONFIG, fixtureData(0.5, {
    offsets: { weather: 0.1, emotion: 0.05, creedConflict: 0.05 },
    inertiaResidual: 0.1,
  }));
  assert.equal(mid.status, 'resolved');
  assert.equal(mid.value.continuous, 0.6);
  assert.equal(mid.value.band, 4);
  assert.equal(mid.value.parts.base, 0.6);
  assert.equal(mid.value.parts.offsetSum, 0.2);
  assert.equal(mid.value.parts.bandRaw, 4);
  assert.equal(isSleepingBand(mid.value.band), true);

  // 双向保底：清醒 ≥100 ⇒ 强制入睡档 6；睡眠 ≥50 ⇒ 强制清醒档 1
  const forcedSleep = computeAwarenessReading(FIXTURE_CONFIG, fixtureData(0.05, { awakeStreakSeconds: 100 }));
  assert.equal(forcedSleep.value.forced, 'sleep');
  assert.equal(forcedSleep.value.band, 6);
  assert.equal(forcedSleep.value.continuous, 1.0);
  const forcedAwake = computeAwarenessReading(FIXTURE_CONFIG, fixtureData(1.1, { sleepStreakSeconds: 50 }));
  assert.equal(forcedAwake.value.forced, 'awake');
  assert.equal(forcedAwake.value.band, 1);
  assert.equal(forcedAwake.value.continuous, 0.2);
  assert.throws(
    () => computeAwarenessReading(FIXTURE_CONFIG, fixtureData(0.5, { awakeStreakSeconds: 200, sleepStreakSeconds: 100 })),
    /双向保底冲突/u,
  );

  // data 内缺字段：沿用旧 undetermined（不补 0），原因点名缺项
  const missingSubject = computeAwarenessReading(FIXTURE_CONFIG, { ...fixtureData(0.5), subject: undefined });
  assert.equal(missingSubject.status, 'undetermined');
  assert.match(missingSubject.reason, /subject/u);
  const missingOffsets = computeAwarenessReading(FIXTURE_CONFIG, {
    subject: 0.5, inertiaResidual: 0, awakeStreakSeconds: 1, sleepStreakSeconds: 1,
  });
  assert.equal(missingOffsets.status, 'undetermined');
  assert.match(missingOffsets.reason, /offsets/u);
  assert.deepEqual(missingOffsets, compiledAwareness.computeAwareness(FIXTURE_CONFIG, {
    subject: 0.5, inertiaResidual: 0, awakeStreakSeconds: 1, sleepStreakSeconds: 1,
  }));
  const missingInertia = computeAwarenessReading(FIXTURE_CONFIG, fixtureData(0.5, { inertiaResidual: undefined }));
  assert.equal(missingInertia.status, 'undetermined');
  assert.match(missingInertia.reason, /inertiaResidual/u);

  // config/data 必须显式；config 缺注入字段按旧口径抛（无默认）
  assert.throws(() => computeAwarenessReading(undefined, fixtureData(0.5)), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => computeAwarenessReading(FIXTURE_CONFIG, undefined), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => computeAwarenessReading({ ...FIXTURE_CONFIG, cuts: undefined }, fixtureData(0.5)));
  assert.throws(() => computeAwarenessReading({ ...FIXTURE_CONFIG, guards: undefined }, fixtureData(0.5)));
});

test('唤醒能量 E 累积复用旧 wake-accumulator：门槛显式、达门槛跳档归零不结转', () => {
  const thresholds = Object.freeze({ 4: 0.5, 5: 0.8 });
  assert.equal(wakeEnergyThreshold(thresholds, 4), 0.5);
  assert.equal(wakeEnergyThreshold(thresholds, 5), 0.8);
  assert.throws(() => wakeEnergyThreshold(thresholds, 6), /档 6 的唤醒能量门槛未注入/u);
  assert.throws(() => wakeEnergyStep({ band: 2, energy: 0, value: 0.2, thresholds }), /醒着/u);
  assert.throws(() => wakeEnergyStep({ band: 4, energy: 0, value: 1.2, thresholds }), /\[0,1\]/u);

  const input = { band: 4, energy: 0.3, value: 0.2, thresholds };
  assert.deepEqual(wakeEnergyStep(input), compiledAwareness.wakeEnergyStep(input));
  assert.deepEqual(wakeEnergyStep({ band: 4, energy: 0, value: 0.2, thresholds }), {
    band: 4, energy: 0.2, jumped: false, threshold: 0.5,
  });
  assert.deepEqual(wakeEnergyStep({ band: 4, energy: 0.3, value: 0.2, thresholds }), {
    band: 3, energy: 0, jumped: true, threshold: 0.5,
  });

  const state = { band: 5, energy: 0 };
  assert.deepEqual(
    accumulateWake(state, 0.5, thresholds),
    compiledWake.accumulateWake(state, 0.5, thresholds),
  );
  const one = accumulateWake(state, 0.5, thresholds);
  assert.equal(one.jumped, false);
  assert.equal(one.band, 5);
  assert.equal(one.energy, 0.5);
  assert.equal(one.energyBefore, 0);
  assert.equal(one.accumulated, 0.5);
  assert.equal(one.awake, false);

  const series = accumulateWakeSeries(state, [0.5, 0.3, 0.5], thresholds);
  assert.deepEqual(series, compiledWake.accumulateWakeSeries(state, [0.5, 0.3, 0.5], thresholds));
  assert.deepEqual(series.map((step) => [step.band, step.energy, step.jumped, step.awake]), [
    [5, 0.5, false, false],
    [4, 0, true, false],
    [3, 0, true, true],
  ]);
  assert.equal(typeof describeAccumulation(series), 'string');
  assert.throws(() => accumulateWake(state, 0.5, undefined), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => accumulateWakeSeries(state, 'bad', thresholds), /必须是数组/u);
});

test('薄适配层不自读盘/不调模型/不造默认 config（源码面检查）', () => {
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'awareness.js'),
    'utf8',
  );
  for (const forbidden of ['node:fs', 'readFileSync', 'writeFileSync', 'readJsonFile', 'writeJsonAtomic', 'createDshLlmPort', 'Date.now', 'Math.random']) {
    assert.equal(source.includes(forbidden), false, `awareness.js 不应含 ${forbidden}`);
  }
  assert.match(source, /core\/numeric\/awareness\.js/u);
  assert.match(source, /core\/numeric\/wake-accumulator\.js/u);
  assert.match(source, /loadSync\(/u);
  assert.match(source, /AWARENESS_COMPILED_MISSING/u);
});
