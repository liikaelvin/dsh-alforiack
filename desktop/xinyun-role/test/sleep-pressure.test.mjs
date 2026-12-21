/**
 * test/sleep-pressure.test.mjs —— P2f 睡眠压力/睡眠债/动态 guard 纯函数模型
 *
 * 全程纯函数/常量断言：不读写真实档案、不调模型、不接 sleep-wake 运行态、不改旧 awareness。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  CONSTRUCTED_SLEEP_PRESSURE_BASELINE,
  SLEEP_ONSET_KIND,
  SLEEP_ONSET_KINDS,
  SLEEP_PRESSURE_BASELINE,
  SLEEP_PRESSURE_GAP,
  SLEEP_PRESSURE_NOTICE,
  SLEEP_PRESSURE_PHASES,
  SLEEP_PRESSURE_SOURCE,
  WAKE_KIND,
  WAKE_KINDS,
  advanceSleepPressure,
  dynamicSleepGuardsOf,
  sleepDebtAfterSleep,
  sleepDebtAfterWake,
} from '../lib/sleep-pressure.js';

const closeTo = (actual, expected, epsilon = 1e-12) => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${actual} ≈ ${expected}`);
};
const isInvalid = (error) => error?.code === 'INVALID_INPUT' && error?.stage === 'sleep-pressure';
const advance = (hours, extra = {}) => advanceSleepPressure({
  pressure: 0,
  at: 1000,
  now: 1000 + hours * 3600,
  phase: 'awake',
  energyAxis: 0,
  ...extra,
});

test('构造基线：明示 CONSTRUCTED_BASELINE（非 owner 真值/非科学共识）、率/阈值/缩放冻结且不含固定时长', () => {
  assert.equal(SLEEP_PRESSURE_SOURCE, 'CONSTRUCTED_BASELINE');
  assert.equal(SLEEP_PRESSURE_BASELINE.source, 'CONSTRUCTED_BASELINE');
  assert.equal(SLEEP_PRESSURE_BASELINE.constructed, true);
  assert.equal(SLEEP_PRESSURE_BASELINE.notice, SLEEP_PRESSURE_NOTICE);
  assert.match(SLEEP_PRESSURE_NOTICE, /CONSTRUCTED_BASELINE/u);
  assert.match(SLEEP_PRESSURE_NOTICE, /不是所有者真值/u);
  assert.match(SLEEP_PRESSURE_NOTICE, /不是科学共识/u);
  assert.equal(CONSTRUCTED_SLEEP_PRESSURE_BASELINE, SLEEP_PRESSURE_BASELINE);

  assert.equal(SLEEP_PRESSURE_BASELINE.risePerHour, 1 / 16);
  assert.equal(SLEEP_PRESSURE_BASELINE.fallPerHour, 1 / 8);
  assert.equal(SLEEP_PRESSURE_BASELINE.forcedSleepAt, 1);
  assert.equal(SLEEP_PRESSURE_BASELINE.forcedAwakeAt, 0.1);
  assert.equal(SLEEP_PRESSURE_BASELINE.debtSleepShift, 0.2);
  assert.equal(SLEEP_PRESSURE_BASELINE.debtAwakeShift, 0.15);
  assert.equal(SLEEP_PRESSURE_BASELINE.energyRiseScale, 0.3);
  assert.equal(SLEEP_PRESSURE_BASELINE.energyFallScale, 0.3);

  // 这些是率/阈值/缩放，不是固定清醒/睡眠时长
  assert.equal('awakeLimitSeconds' in SLEEP_PRESSURE_BASELINE, false);
  assert.equal('sleepEnoughSeconds' in SLEEP_PRESSURE_BASELINE, false);
  assert.equal(Object.isFrozen(SLEEP_PRESSURE_BASELINE), true);
  assert.throws(() => { SLEEP_PRESSURE_BASELINE.risePerHour = 1; }, TypeError);
  assert.equal(SLEEP_PRESSURE_BASELINE.risePerHour, 1 / 16);

  assert.deepEqual(SLEEP_PRESSURE_PHASES, ['awake', 'drowsy', 'asleep', 'waking']);
  assert.deepEqual(SLEEP_ONSET_KIND, { NATURAL: 'natural', FORCED: 'forced', REQUESTED: 'request' });
  assert.deepEqual(WAKE_KIND, { NATURAL: 'natural', FORCED: 'forced', WOKEN: 'woken' });
  assert.deepEqual(SLEEP_ONSET_KINDS, ['natural', 'forced', 'request']);
  assert.deepEqual(WAKE_KINDS, ['natural', 'forced', 'woken']);
  assert.equal(Object.isFrozen(WAKE_KIND), true);
  assert.equal(Object.isFrozen(SLEEP_ONSET_KIND), true);
});

test('advanceSleepPressure：按真实 elapsed 上升/下降、clamp 0..1、不改输入', () => {
  // 清醒相位（awake/drowsy/waking）都上升：1/16 每小时
  const awake1h = advance(1);
  assert.equal(awake1h.pressure, 1 / 16);
  assert.equal(awake1h.direction, 'rise');
  assert.equal(awake1h.phase, 'awake');
  assert.equal(awake1h.elapsedSeconds, 3600);
  assert.equal(awake1h.ratePerHour, 1 / 16);
  assert.equal(awake1h.source, 'CONSTRUCTED_BASELINE');
  assert.equal(awake1h.constructed, true);
  assert.deepEqual(awake1h.gaps, []);

  assert.equal(advance(1, { phase: 'drowsy' }).pressure, 1 / 16);
  assert.equal(advance(1, { phase: 'waking' }).pressure, 1 / 16);
  assert.equal(advance(8).pressure, 0.5);
  assert.equal(advance(16).pressure, 1);
  assert.equal(advance(30).pressure, 1, '长清醒 clamp 到 1');
  assert.equal(advance(0).pressure, 0, 'elapsed=0 恒等');
  assert.equal(advance(2, { pressure: 0.5 }).pressure, 0.625);

  // 真实 elapsed：不是固定步长，at/now 差值直接决定量
  const stepped = advanceSleepPressure({ pressure: 0.25, at: 10_000, now: 10_000 + 1800, phase: 'awake' });
  assert.equal(stepped.elapsedSeconds, 1800);
  assert.equal(stepped.pressure, 0.25 + (1 / 16) * 0.5);

  // asleep 下降：1/8 每小时
  const asleep1h = advanceSleepPressure({ pressure: 0.5, at: 0, now: 3600, phase: 'asleep' });
  assert.equal(asleep1h.direction, 'fall');
  assert.equal(asleep1h.ratePerHour, 1 / 8);
  assert.equal(asleep1h.pressure, 0.375);
  assert.equal(advanceSleepPressure({ pressure: 1, at: 0, now: 8 * 3600, phase: 'asleep' }).pressure, 0);
  assert.equal(advanceSleepPressure({ pressure: 0.2, at: 0, now: 20 * 3600, phase: 'asleep' }).pressure, 0);
  assert.equal(
    advanceSleepPressure({ pressure: 0.5, at: 100, now: 100, phase: 'asleep' }).pressure,
    0.5,
    'elapsed=0 恒等（asleep）',
  );

  // 不改输入（冻结入参可正常调用）
  const frozenInput = Object.freeze({ pressure: 0.4, at: 1000, now: 1000 + 3600, phase: 'awake' });
  const frozenBefore = JSON.stringify(frozenInput);
  const out = advanceSleepPressure(frozenInput);
  assert.equal(JSON.stringify(frozenInput), frozenBefore);
  assert.notEqual(out.pressure, frozenInput.pressure);
  assert.equal(out.previousPressure, 0.4);

  // 缺/非法入参 ⇒ INVALID_INPUT（不猜）
  for (const bad of [
    { pressure: -0.01, at: 0, now: 1, phase: 'awake' },
    { pressure: 1.01, at: 0, now: 1, phase: 'awake' },
    { pressure: Number.NaN, at: 0, now: 1, phase: 'awake' },
    { pressure: '0.5', at: 0, now: 1, phase: 'awake' },
    { pressure: 0.5, at: -1, now: 1, phase: 'awake' },
    { pressure: 0.5, at: 0, now: Number.NaN, phase: 'awake' },
    { pressure: 0.5, at: 10, now: 5, phase: 'awake' },
    { pressure: 0.5, at: 0, now: 1, phase: 'sleeping' },
    { pressure: 0.5, at: 0, now: 1, phase: null },
    { pressure: 0.5, at: 0, now: 1 },
    { pressure: 0.5, at: 0, now: 1, phase: 'awake', energyAxis: 101 },
    { pressure: 0.5, at: 0, now: 1, phase: 'awake', energyAxis: -101 },
    { pressure: 0.5, at: 0, now: 1, phase: 'awake', energyAxis: Number.NaN },
    { pressure: 0.5, at: 0, now: 1, phase: 'awake', energyAxis: '50' },
  ]) {
    assert.throws(() => advanceSleepPressure(bad), isInvalid, `应拒绝 ${JSON.stringify(bad)}`);
  }
  assert.throws(() => advanceSleepPressure(null), isInvalid);
  assert.throws(() => advanceSleepPressure([]), isInvalid);
});

test('精力轴：高精力升得慢/降得快；缺省 e=0 + ENERGY_AXIS_MISSING gap', () => {
  // 上升：rise = risePerHour * (1 - 0.3e)
  const highRise = advance(8, { energyAxis: 100 });
  const lowRise = advance(8, { energyAxis: -100 });
  const neutralRise = advance(8, { energyAxis: 0 });
  closeTo(highRise.pressure, (1 / 16) * 0.7 * 8); // 0.35
  closeTo(neutralRise.pressure, 0.5);
  closeTo(lowRise.pressure, (1 / 16) * 1.3 * 8); // 0.65
  assert.ok(highRise.pressure < neutralRise.pressure);
  assert.ok(neutralRise.pressure < lowRise.pressure);
  assert.equal(highRise.normalizedEnergy, 1);
  assert.equal(lowRise.normalizedEnergy, -1);

  // 下降：fall = fallPerHour * (1 + 0.3e)
  const highFall = advanceSleepPressure({ pressure: 1, at: 0, now: 4 * 3600, phase: 'asleep', energyAxis: 100 });
  const lowFall = advanceSleepPressure({ pressure: 1, at: 0, now: 4 * 3600, phase: 'asleep', energyAxis: -100 });
  const neutralFall = advanceSleepPressure({ pressure: 1, at: 0, now: 4 * 3600, phase: 'asleep', energyAxis: 0 });
  closeTo(highFall.pressure, 1 - (1 / 8) * 1.3 * 4); // 0.35
  closeTo(neutralFall.pressure, 0.5);
  closeTo(lowFall.pressure, 1 - (1 / 8) * 0.7 * 4); // 0.65
  assert.ok(highFall.pressure < neutralFall.pressure);
  assert.ok(neutralFall.pressure < lowFall.pressure);

  // e clamp 到 -1..1（入参在 -100..100 内；边界值）
  assert.equal(advanceSleepPressure({ pressure: 0.5, at: 0, now: 0, phase: 'awake', energyAxis: 100 }).normalizedEnergy, 1);
  assert.equal(advanceSleepPressure({ pressure: 0.5, at: 0, now: 0, phase: 'awake', energyAxis: -100 }).normalizedEnergy, -1);

  // 缺省/null ⇒ e=0 + gap
  for (const energyAxis of [undefined, null]) {
    const neutral = advanceSleepPressure({ pressure: 0.5, at: 0, now: 3600, phase: 'awake', energyAxis });
    assert.equal(neutral.normalizedEnergy, 0);
    assert.equal(neutral.energyAxis, null);
    assert.equal(neutral.ratePerHour, 1 / 16);
    assert.equal(neutral.pressure, 0.5 + 1 / 16);
    assert.deepEqual(neutral.gaps.map((gap) => gap.code), [SLEEP_PRESSURE_GAP.ENERGY_AXIS_MISSING]);
    assert.equal(neutral.gaps[0].code, 'ENERGY_AXIS_MISSING');
    assert.match(neutral.gaps[0].message, /中性/u);
  }
  // 明确给出轴 ⇒ 无 gap
  assert.deepEqual(advance(1, { energyAxis: 57 }).gaps, []);
});

test('睡眠债：醒来残留压力使债增加、睡眠压力下降使债减少，clamp 0..1、越界不静默截断', () => {
  const wakeUp = sleepDebtAfterWake({ sleepDebt: 0.2, pressureAtWake: 0.5 });
  assert.equal(wakeUp.sleepDebt, 0.2 + 0.5 * 0.2);
  closeTo(wakeUp.debtIncrease, 0.5 * 0.2);
  assert.equal(wakeUp.source, 'CONSTRUCTED_BASELINE');
  assert.deepEqual(wakeUp.gaps, []);
  assert.equal(sleepDebtAfterWake({ sleepDebt: 0.2, pressureAtWake: 0 }).sleepDebt, 0.2, '无残留压力不增债');
  assert.equal(sleepDebtAfterWake({ sleepDebt: 0.95, pressureAtWake: 1 }).sleepDebt, 1, '债 clamp 到 1');
  assert.equal(sleepDebtAfterWake({ sleepDebt: 1, pressureAtWake: 1 }).sleepDebt, 1);

  const sleepDown = sleepDebtAfterSleep({ sleepDebt: 0.8, pressure: 0.5, elapsedSeconds: 4 * 3600 });
  // recoveryPerHour = (1/8) * (1-0.5) = 0.0625；4h ⇒ 减 0.25
  closeTo(sleepDown.recoveryPerHour, 0.0625);
  closeTo(sleepDown.sleepDebt, 0.55);
  closeTo(sleepDown.debtDecrease, 0.25);
  assert.equal(sleepDown.source, 'CONSTRUCTED_BASELINE');

  // 睡眠压越低（下降越多）⇒ 债减得越多
  const lowPressure = sleepDebtAfterSleep({ sleepDebt: 0.8, pressure: 0.2, elapsedSeconds: 2 * 3600 });
  const highPressure = sleepDebtAfterSleep({ sleepDebt: 0.8, pressure: 0.8, elapsedSeconds: 2 * 3600 });
  assert.ok(lowPressure.sleepDebt < highPressure.sleepDebt);
  assert.ok(lowPressure.debtDecrease > highPressure.debtDecrease);

  assert.equal(
    sleepDebtAfterSleep({ sleepDebt: 0.5, pressure: 0, elapsedSeconds: 8 * 3600 }).sleepDebt,
    0,
    '8h 压力≈0 可清掉 1 债（构造率）',
  );
  assert.equal(
    sleepDebtAfterSleep({ sleepDebt: 0.1, pressure: 0, elapsedSeconds: 20 * 3600 }).sleepDebt,
    0,
    '债 clamp 到 0',
  );
  assert.equal(
    sleepDebtAfterSleep({ sleepDebt: 0.5, pressure: 0, elapsedSeconds: 0 }).sleepDebt,
    0.5,
    'elapsed=0 恒等',
  );

  // 冻结入参不被修改
  const frozenSleep = Object.freeze({ sleepDebt: 0.5, pressure: 0.25, elapsedSeconds: 3600 });
  const before = JSON.stringify(frozenSleep);
  sleepDebtAfterSleep(frozenSleep);
  assert.equal(JSON.stringify(frozenSleep), before);

  // 越界/非法入参 ⇒ INVALID_INPUT（不静默截断/不补 0）
  for (const bad of [
    () => sleepDebtAfterWake({ sleepDebt: 1.01, pressureAtWake: 0.5 }),
    () => sleepDebtAfterWake({ sleepDebt: -0.01, pressureAtWake: 0.5 }),
    () => sleepDebtAfterWake({ sleepDebt: Number.NaN, pressureAtWake: 0.5 }),
    () => sleepDebtAfterWake({ sleepDebt: 0.5, pressureAtWake: 1.1 }),
    () => sleepDebtAfterWake({ sleepDebt: 0.5, pressureAtWake: -0.1 }),
    () => sleepDebtAfterWake({ sleepDebt: 0.5, pressureAtWake: '0.5' }),
    () => sleepDebtAfterWake({ pressureAtWake: 0.5 }),
    () => sleepDebtAfterWake(null),
    () => sleepDebtAfterSleep({ sleepDebt: 1.1, pressure: 0.5, elapsedSeconds: 1 }),
    () => sleepDebtAfterSleep({ sleepDebt: 0.5, pressure: 1.1, elapsedSeconds: 1 }),
    () => sleepDebtAfterSleep({ sleepDebt: 0.5, pressure: 0.5, elapsedSeconds: -1 }),
    () => sleepDebtAfterSleep({ sleepDebt: 0.5, pressure: 0.5, elapsedSeconds: Number.NaN }),
    () => sleepDebtAfterSleep({ sleepDebt: 0.5, pressure: 0.5 }),
    () => sleepDebtAfterSleep({ sleepDebt: 0.5, pressure: 0.5, elapsedSeconds: 1, baseline: { fallPerHour: 0 } }),
    () => sleepDebtAfterSleep({ sleepDebt: 0.5, pressure: 0.5, elapsedSeconds: 1, baseline: 5 }),
    () => sleepDebtAfterWake({ sleepDebt: 0.5, pressureAtWake: 0.5, baseline: { debtSleepShift: 2 } }),
  ]) {
    assert.throws(bad, isInvalid);
  }
});

test('动态 guard：阈值随债移动、不返回固定小时、双 guard 冲突抛、精力缩放/gap 明示', () => {
  const neutral = dynamicSleepGuardsOf({ pressure: 0.5, sleepDebt: 0, energyAxis: 0 });
  assert.equal(neutral.forcedSleep, false);
  assert.equal(neutral.forcedAwake, false);
  assert.deepEqual(neutral.thresholds, { sleepPressure: 1, awakePressure: 0.1 });
  assert.equal('awakeLimitSeconds' in neutral, false);
  assert.equal('sleepEnoughSeconds' in neutral, false);
  assert.equal('awakeLimitSeconds' in neutral.thresholds, false);
  assert.equal('sleepEnoughSeconds' in neutral.thresholds, false);
  assert.equal(JSON.stringify(neutral).includes('Hours'), false);
  assert.equal(neutral.source, 'CONSTRUCTED_BASELINE');
  assert.equal(neutral.constructed, true);
  assert.deepEqual(neutral.gaps, []);
  assert.deepEqual(neutral.energyScale, {
    energyAxis: 0, normalizedEnergy: 0, riseFactor: 1, fallFactor: 1,
  });

  assert.equal(dynamicSleepGuardsOf({ pressure: 1, sleepDebt: 0, energyAxis: 0 }).forcedSleep, true);
  assert.equal(dynamicSleepGuardsOf({ pressure: 1, sleepDebt: 0, energyAxis: 0 }).forcedAwake, false);
  assert.equal(dynamicSleepGuardsOf({ pressure: 0.1, sleepDebt: 0, energyAxis: 0 }).forcedAwake, true);
  assert.equal(dynamicSleepGuardsOf({ pressure: 0.1, sleepDebt: 0, energyAxis: 0 }).forcedSleep, false);

  // 睡眠债使强制入睡更早（入睡阈值下降），并抬高 awakePressure
  const indebted = dynamicSleepGuardsOf({ pressure: 0.9, sleepDebt: 0.5, energyAxis: 0 });
  closeTo(indebted.thresholds.sleepPressure, 0.9);
  closeTo(indebted.thresholds.awakePressure, 0.175);
  assert.equal(indebted.forcedSleep, true, '同一 pressure=0.9 无债不触发，有债触发');
  assert.equal(neutral.forcedSleep, false);
  const debtAtBelowAwake = dynamicSleepGuardsOf({ pressure: 0.15, sleepDebt: 0.5, energyAxis: 0 });
  assert.equal(debtAtBelowAwake.forcedAwake, true, '债务抬高 awakePressure ⇒ pressure=0.15 低于阈值');
  assert.equal(dynamicSleepGuardsOf({ pressure: 0.15, sleepDebt: 0, energyAxis: 0 }).forcedAwake, false);

  // 精力缩放因子：e=±1
  const high = dynamicSleepGuardsOf({ pressure: 0.5, sleepDebt: 0, energyAxis: 100 });
  assert.deepEqual(high.energyScale, {
    energyAxis: 100, normalizedEnergy: 1, riseFactor: 0.7, fallFactor: 1.3,
  });
  const low = dynamicSleepGuardsOf({ pressure: 0.5, sleepDebt: 0, energyAxis: -100 });
  assert.deepEqual(low.energyScale, {
    energyAxis: -100, normalizedEnergy: -1, riseFactor: 1.3, fallFactor: 0.7,
  });

  // energyAxis 缺省/null ⇒ 中性缩放 + ENERGY_AXIS_MISSING gap
  for (const energyAxis of [undefined, null]) {
    const missing = dynamicSleepGuardsOf({ pressure: 0.5, sleepDebt: 0.25, energyAxis });
    assert.equal(missing.energyScale.energyAxis, null);
    assert.equal(missing.energyScale.normalizedEnergy, 0);
    assert.deepEqual(missing.energyScale, {
      energyAxis: null, normalizedEnergy: 0, riseFactor: 1, fallFactor: 1,
    });
    assert.deepEqual(missing.gaps.map((gap) => gap.code), [SLEEP_PRESSURE_GAP.ENERGY_AXIS_MISSING]);
  }

  // 双 guard 同时为真 ⇒ 结构化抛 SLEEP_GUARD_CONFLICT，不静默取一
  assert.throws(
    () => dynamicSleepGuardsOf({
      pressure: 0.9,
      sleepDebt: 0.5,
      energyAxis: 0,
      baseline: { forcedAwakeAt: 0.85 }, // awakePressure=0.925 > sleepPressure=0.9 ⇒ 重叠
    }),
    (error) => error?.code === 'SLEEP_GUARD_CONFLICT'
      && error?.stage === 'sleep-pressure'
      && error?.detail?.thresholds?.sleepPressure === 0.9
      && Math.abs(error?.detail?.thresholds?.awakePressure - 0.925) < 1e-12,
  );

  // 非法/缺失入参 ⇒ INVALID_INPUT（不猜）
  for (const bad of [
    { pressure: 1.1, sleepDebt: 0 },
    { pressure: -0.1, sleepDebt: 0 },
    { pressure: Number.NaN, sleepDebt: 0 },
    { pressure: '0.5', sleepDebt: 0 },
    { sleepDebt: 0.5 },
    { pressure: 0.5, sleepDebt: 1.1 },
    { pressure: 0.5, sleepDebt: -0.1 },
    { pressure: 0.5, sleepDebt: Number.NaN },
    { pressure: 0.5, sleepDebt: 0.5, energyAxis: 101 },
    { pressure: 0.5, sleepDebt: 0.5, energyAxis: 'x' },
    { pressure: 0.5, sleepDebt: 0.5, baseline: { forcedSleepAt: 1.5 } },
    { pressure: 0.5, sleepDebt: 0.5, baseline: { energyFallScale: -0.1 } },
    { pressure: 0.5, sleepDebt: 0.5, baseline: [] },
  ]) {
    assert.throws(() => dynamicSleepGuardsOf(bad), isInvalid, `应拒绝 ${JSON.stringify(bad)}`);
  }
  assert.throws(() => dynamicSleepGuardsOf(null), isInvalid);

  // 入参不改：冻结对象可调用，结果不与入参共享引用
  const frozen = Object.freeze({ pressure: 0.5, sleepDebt: 0.25, energyAxis: 50 });
  const guards = dynamicSleepGuardsOf(frozen);
  assert.deepEqual(frozen, { pressure: 0.5, sleepDebt: 0.25, energyAxis: 50 });
  assert.notEqual(guards.thresholds, frozen);
});

test('纯函数源码面：无盘/无时钟/随机/模型/网络；不依赖 sleep-wake 运行态', () => {
  const source = readFileSync(new URL('../lib/sleep-pressure.js', import.meta.url), 'utf8');
  for (const forbidden of [
    'node:fs', 'readFileSync', 'writeFileSync', 'existsSync',
    'Date.now', 'new Date', 'Math.random', 'process.cwd', 'setTimeout', 'setInterval',
    'createDshLlmPort', "from './sleep-wake", "from './awareness-baseline",
  ]) {
    assert.equal(source.includes(forbidden), false, `sleep-pressure.js 不应含 ${forbidden}`);
  }
  assert.match(source, /CONSTRUCTED_BASELINE/u);
  assert.match(source, /不是所有者真值/u);
  assert.match(source, /不是科学共识/u);
  assert.match(source, /P2g/u);
  assert.match(source, /SLEEP_GUARD_CONFLICT/u);
});
