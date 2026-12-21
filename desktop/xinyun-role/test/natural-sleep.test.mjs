/**
 * test/natural-sleep.test.mjs —— P2l 自然入睡/自然醒纯决策 + 单次 tick + BackgroundService 单脉冲接入
 *
 * 全程 tmpdir + fake clock/state；不写真实档案、不调真实模型、不新增 timer。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  CONSTRUCTED_NATURAL_SLEEP_BASELINE,
  NATURAL_SLEEP_BASELINE,
  NATURAL_SLEEP_GAP,
  NATURAL_SLEEP_NOTICE,
  NATURAL_SLEEP_SOURCE,
  naturalSleepDecision,
  naturalSleepTick,
} from '../lib/natural-sleep.js';
import { updateCircadianState } from '../lib/circadian.js';
import {
  SLEEP_PHASE,
  loadSleepWakeState,
  recordWorldSleep,
  recordWorldWake,
  sleepWakePath,
} from '../lib/sleep-wake.js';
import { createBackgroundService } from '../lib/background-service.js';
import { makeStore, tempRoot } from './_fixtures.mjs';

const DAY = 86_400;
const utcAt = (day, hour) => day * DAY + hour * 3600;
const localHourAt = (epochSeconds) => {
  const d = new Date(epochSeconds * 1000);
  return d.getHours() + (d.getMinutes() + (d.getSeconds() + d.getMilliseconds() / 1000) / 60) / 60;
};

function makeRuntime(prefix = 'xinyun-natural-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const runtimeDir = join(root, 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  return { root, runtimeDir, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function sleepState(overrides = {}) {
  return {
    schema: 'xinyun-sleep-wake/v1',
    version: 1,
    phase: 'awake',
    sleeping: false,
    since: 100,
    lastSleepAt: null,
    lastWakeAt: 100,
    sleepPressure: 0.9,
    sleepDebt: 0,
    pressureAt: 0,
    sleepOnset: 'natural',
    wakeKind: 'natural',
    bandBeforeWake: null,
    wakeEnergy: 0,
    wakeBand: null,
    circadian: { sleepCenterHour: 2.5, strength: 0.2, sampleCount: 6 },
    events: [],
    ...overrides,
  };
}

function writeSleepState(runtimeDir, state) {
  const file = sleepWakePath(runtimeDir);
  mkdirSync(dirname(file), { recursive: true });
  const text = `${JSON.stringify(state, null, 2)}\n`;
  writeFileSync(file, text, 'utf8');
  return { file, text };
}

function assertNoExtraFiles(runtimeDir, expected = ['sleep-wake.json']) {
  const dir = join(runtimeDir, 'xinyun');
  if (!existsSync(dir)) {
    assert.deepEqual(expected, [], 'xinyun 目录不应存在');
    return;
  }
  assert.deepEqual(readdirSync(dir).sort(), [...expected].sort(), '不新增第二状态文件/临时文件');
}

test('NATURAL_SLEEP_BASELINE：明示构造阈值冻结、非 owner 真值、可显式 baseline 替换', () => {
  assert.equal(NATURAL_SLEEP_SOURCE, 'CONSTRUCTED_BASELINE');
  assert.equal(NATURAL_SLEEP_BASELINE.source, NATURAL_SLEEP_SOURCE);
  assert.equal(NATURAL_SLEEP_BASELINE.constructed, true);
  assert.equal(CONSTRUCTED_NATURAL_SLEEP_BASELINE, NATURAL_SLEEP_BASELINE);
  assert.equal(NATURAL_SLEEP_BASELINE.notice, NATURAL_SLEEP_NOTICE);
  assert.match(NATURAL_SLEEP_NOTICE, /不是所有者真值/u);
  assert.match(NATURAL_SLEEP_NOTICE, /可显式替换/u);
  assert.equal(NATURAL_SLEEP_BASELINE.sleepPressureAt, 0.75);
  assert.equal(NATURAL_SLEEP_BASELINE.wakePressureAt, 0.25);
  assert.equal(NATURAL_SLEEP_BASELINE.sleepPropensityAt, 0.55);
  assert.equal(NATURAL_SLEEP_BASELINE.wakePropensityAt, 0.45);
  assert.equal(Object.isFrozen(NATURAL_SLEEP_BASELINE), true);
  assert.equal(Object.isFrozen(NATURAL_SLEEP_BASELINE.rules), true);
  assert.throws(() => { NATURAL_SLEEP_BASELINE.sleepPressureAt = 0; }, TypeError);

  const now = utcAt(0, 2.5);
  // 默认阈值下 pressure=0.65（<0.75）⇒ stay；显式替换构造基线后 ⇒ naturalSleep
  const baseState = sleepState({ phase: 'awake', sleepPressure: 0.65, pressureAt: now });
  assert.equal(naturalSleepDecision({ state: baseState, now, timezone: 'UTC' }).action, 'stay');
  const custom = naturalSleepDecision({
    state: baseState,
    now,
    timezone: 'UTC',
    baseline: { sleepPressureAt: 0.6, sleepPropensityAt: 0.5 },
  });
  assert.equal(custom.action, 'naturalSleep');
  assert.equal(custom.thresholds.sleepPressureAt, 0.6);
  assert.equal(custom.baseline.source, NATURAL_SLEEP_SOURCE);

  assert.throws(
    () => naturalSleepDecision({ state: baseState, now, timezone: 'UTC', baseline: { sleepPressureAt: 0.2, wakePressureAt: 0.3 } }),
    (error) => error?.code === 'INVALID_INPUT',
  );
  assert.throws(
    () => naturalSleepDecision({ state: baseState, now, timezone: 'UTC', baseline: 'bad' }),
    (error) => error?.code === 'INVALID_INPUT',
  );
});

test('纯决策：awake/drowsy + S 高 + C 偏睡 ⇒ naturalSleep；阈值边界包含且使用既有 P2f/C 纯层', () => {
  const now = utcAt(0, 2.5);
  const high = naturalSleepDecision({
    state: sleepState({ phase: 'awake', sleepPressure: 0.9, pressureAt: now }),
    now,
    timezone: 'UTC',
  });
  assert.equal(high.ok, true);
  assert.equal(high.action, 'naturalSleep');
  assert.equal(high.reason, 's-high-c-sleepy');
  assert.equal(high.checks.pressureHigh, true);
  assert.equal(high.checks.propensitySleepy, true);
  assert.ok(Math.abs(high.circadian.propensity - 0.6) < 1e-12);
  assert.ok(Math.abs(high.pressure.current - 0.9) < 1e-12);
  assert.equal(high.band, null);
  assert.ok(high.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.BASELINE_CONSTRUCTED));
  assert.ok(high.gaps.some((gap) => gap.code === 'ENERGY_AXIS_MISSING'), '缺 energyAxis 由 P2f 标 gap 不造轴');
  assert.match(high.gaps.find((gap) => gap.code === NATURAL_SLEEP_GAP.BASELINE_CONSTRUCTED).message, /不是所有者真值/u);

  // 边界：S 恰好 0.75 且 C 恰好 0.55（localHour 6.5，cos=0.5 ⇒ 0.5+0.1*0.5）⇒ 含等号可入睡
  const at65 = utcAt(0, 6.5);
  const boundary = naturalSleepDecision({
    state: sleepState({ phase: 'awake', sleepPressure: 0.75, pressureAt: at65 }),
    now: at65,
    timezone: 'UTC',
  });
  assert.ok(Math.abs(boundary.circadian.propensity - 0.55) < 1e-12);
  assert.equal(boundary.action, 'naturalSleep');
  // 略低于任一阈值（pressureAt 对齐 now 避免 elapsed 推进）⇒ stay
  const lowS = naturalSleepDecision({
    state: sleepState({ phase: 'awake', sleepPressure: 0.7499, pressureAt: at65 }),
    now: at65,
    timezone: 'UTC',
  });
  assert.equal(lowS.action, 'stay');
  const at66 = utcAt(0, 6.6);
  const notSleepyC = naturalSleepDecision({
    state: sleepState({ phase: 'awake', sleepPressure: 0.75, pressureAt: at66 }),
    now: at66,
    timezone: 'UTC',
  });
  assert.ok(notSleepyC.circadian.propensity < 0.55);
  assert.equal(notSleepyC.action, 'stay');

  // drowsy 也属普通入睡相位；waking 不自然入睡
  const drowsy = naturalSleepDecision({
    state: sleepState({ phase: 'drowsy', sleepPressure: 0.9, pressureAt: now }),
    now,
    timezone: 'UTC',
  });
  assert.equal(drowsy.action, 'naturalSleep');
  const waking = naturalSleepDecision({
    state: sleepState({ phase: 'waking', sleepPressure: 0.9, pressureAt: now }),
    now,
    timezone: 'UTC',
  });
  assert.equal(waking.action, 'stay');
  assert.equal(waking.reason, 'phase-not-eligible');
});

test('纯决策：asleep + S 低 + C 偏醒 ⇒ naturalWake；阈值边界/band6/forced/request 不自动改', () => {
  const now = utcAt(0, 14.5);
  const awakeC = naturalSleepDecision({
    state: sleepState({
      phase: 'asleep', sleeping: true, sleepPressure: 0.1, pressureAt: now, sleepOnset: 'natural', wakeBand: 4,
    }),
    now,
    timezone: 'UTC',
  });
  assert.equal(awakeC.action, 'naturalWake');
  assert.equal(awakeC.reason, 's-low-c-awake');
  assert.equal(awakeC.band, 4);
  assert.ok(Math.abs(awakeC.circadian.propensity - 0.4) < 1e-12);
  assert.equal(awakeC.checks.pressureLow, true);
  assert.equal(awakeC.checks.propensityAwake, true);

  // 边界：S=0.25、C=0.45（localHour 18.5，cos=-0.5）⇒ 含等号自然醒
  const at185 = utcAt(0, 18.5);
  const boundary = naturalSleepDecision({
    state: sleepState({
      phase: 'asleep', sleeping: true, sleepPressure: 0.25, pressureAt: at185, sleepOnset: 'natural', wakeBand: 4,
    }),
    now: at185,
    timezone: 'UTC',
  });
  assert.ok(Math.abs(boundary.circadian.propensity - 0.45) < 1e-12);
  assert.equal(boundary.action, 'naturalWake');
  const highS = naturalSleepDecision({
    state: sleepState({
      phase: 'asleep', sleeping: true, sleepPressure: 0.2501, pressureAt: at185, sleepOnset: 'natural',
    }),
    now: at185,
    timezone: 'UTC',
  });
  assert.equal(highS.action, 'stay');
  const at25 = utcAt(0, 2.5);
  const notAwakeC = naturalSleepDecision({
    state: sleepState({
      phase: 'asleep', sleeping: true, sleepPressure: 0.25, pressureAt: at25, sleepOnset: 'natural',
    }),
    now: at25,
    timezone: 'UTC',
  });
  assert.ok(notAwakeC.circadian.propensity > 0.55);
  assert.equal(notAwakeC.action, 'stay');

  // band6 不豁免阈值：阈值不够保持 asleep
  const band6 = naturalSleepDecision({
    state: sleepState({
      phase: 'asleep', sleeping: true, sleepPressure: 0.5, pressureAt: now, sleepOnset: 'natural', wakeBand: 6,
    }),
    now,
    timezone: 'UTC',
  });
  assert.equal(band6.action, 'stay');
  assert.equal(band6.band, 6);

  // 强制/显式请求入睡的状态不自动自然醒（即使阈值满足）
  for (const onset of ['forced', 'request']) {
    const explicit = naturalSleepDecision({
      state: sleepState({
        phase: 'asleep', sleeping: true, sleepPressure: 0.05, pressureAt: now, sleepOnset: onset, wakeBand: 4,
      }),
      now,
      timezone: 'UTC',
    });
    assert.equal(explicit.action, 'stay', `sleepOnset=${onset}`);
    assert.equal(explicit.reason, 'explicit-or-forced');
    assert.ok(explicit.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.EXPLICIT_OR_FORCED));
  }

  // 醒着（非 asleep）不 naturalWake：缺低 S/C 条件也 stay
  const awakeLow = naturalSleepDecision({
    state: sleepState({ phase: 'awake', sleepPressure: 0.1, pressureAt: now }),
    now,
    timezone: 'UTC',
  });
  assert.equal(awakeLow.action, 'stay');
});

test('纯决策：能量轴 P6 沿用 P2f 率缩放（高精力升得慢 stay、低精力升得快入睡），时间推进不复制公式', () => {
  const now = utcAt(1, 2.5);
  const pressureAt = now - 4 * 3600;
  const base = sleepState({ phase: 'awake', sleepPressure: 0.5, pressureAt });
  const high = naturalSleepDecision({ state: base, now, timezone: 'UTC', energyAxis: 100 });
  const low = naturalSleepDecision({ state: base, now, timezone: 'UTC', energyAxis: -100 });
  // 4h*1/16*(1∓0.3): +0.175 vs +0.325 ⇒ 0.675 stay / 0.825 naturalSleep
  assert.ok(Math.abs(high.pressure.current - 0.675) < 1e-12);
  assert.ok(Math.abs(low.pressure.current - 0.825) < 1e-12);
  assert.equal(high.action, 'stay');
  assert.equal(low.action, 'naturalSleep');
  assert.equal(high.pressure.energyAxis, 100);
  assert.equal(low.pressure.energyAxis, -100);
  assert.equal(high.gaps.some((gap) => gap.code === 'ENERGY_AXIS_MISSING'), false);
  assert.equal(low.gaps.some((gap) => gap.code === 'ENERGY_AXIS_MISSING'), false);
  // 中性（缺省 energyAxis ⇒ e=0）4h 后恰 0.75 ⇒ 边界入睡，且保留 ENERGY_AXIS_MISSING gap
  const neutral = naturalSleepDecision({ state: base, now, timezone: 'UTC' });
  assert.ok(Math.abs(neutral.pressure.current - 0.75) < 1e-12);
  assert.equal(neutral.action, 'naturalSleep');
  assert.ok(neutral.gaps.some((gap) => gap.code === 'ENERGY_AXIS_MISSING'));

  // 睡眠中压力下降也用 P2f 率缩放：高精力降得快（0.8 - 1/8*1.3*4h = 0.15）
  const asleepBase = sleepState({ phase: 'asleep', sleeping: true, sleepPressure: 0.8, pressureAt, sleepOnset: 'natural' });
  const fallHigh = naturalSleepDecision({ state: asleepBase, now, timezone: 'UTC', energyAxis: 100 });
  assert.ok(Math.abs(fallHigh.pressure.current - 0.15) < 1e-12);
  assert.equal(fallHigh.pressure.direction, 'fall');
});

test('纯决策：无状态/坏状态/缺压力字段/坏时间 fail-visible 返回 stay+gap（不猜不写）', () => {
  const now = utcAt(0, 2.5);
  const missing = naturalSleepDecision({ now, timezone: 'UTC' });
  assert.equal(missing.ok, false);
  assert.equal(missing.action, 'stay');
  assert.ok(missing.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.STATE_MISSING));

  const badState = naturalSleepDecision({ state: 'bad', now, timezone: 'UTC' });
  assert.equal(badState.ok, false);
  assert.equal(badState.action, 'stay');
  assert.ok(badState.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.STATE_INVALID));

  const badPhase = naturalSleepDecision({ state: sleepState({ phase: 'sleeping' }), now, timezone: 'UTC' });
  assert.equal(badPhase.ok, false);
  assert.ok(badPhase.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.STATE_INVALID));

  const noPressure = sleepState();
  delete noPressure.sleepPressure;
  const missingPressure = naturalSleepDecision({ state: noPressure, now, timezone: 'UTC' });
  assert.equal(missingPressure.ok, false);
  assert.equal(missingPressure.action, 'stay');
  assert.ok(missingPressure.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.PRESSURE_FIELDS_MISSING));

  const backward = naturalSleepDecision({
    state: sleepState({ sleepPressure: 0.9, pressureAt: now + 10 }),
    now,
    timezone: 'UTC',
  });
  assert.equal(backward.ok, false);
  assert.ok(backward.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.PRESSURE_INVALID));

  const outOfRange = naturalSleepDecision({
    state: sleepState({ sleepPressure: 1.5, pressureAt: now }),
    now,
    timezone: 'UTC',
  });
  assert.equal(outOfRange.ok, false);
  assert.ok(outOfRange.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.PRESSURE_INVALID));

  // 出错路径不得写盘/不调模型（纯函数无盘：仅靠零入参可复现）
  assert.throws(() => naturalSleepDecision(null), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(
    () => naturalSleepDecision({ state: sleepState(), now: -1, timezone: 'UTC' }),
    (error) => error?.code === 'INVALID_INPUT',
  );
  assert.throws(
    () => naturalSleepDecision({ state: sleepState(), now, timezone: 'UTC', energyAxis: 200 }),
    (error) => error?.code === 'INVALID_INPUT',
  );
});

test('naturalSleepTick：缺状态/坏状态 gap 且不写半状态；自然入睡/醒经既有事件入口写同一文件并喂 C', () => {
  const t = makeRuntime();
  try {
    // 1) 缺状态：返回 gap、不创建任何文件
    const missing = naturalSleepTick({ runtimeDir: t.runtimeDir, now: utcAt(0, 2.5), timezone: 'UTC' });
    assert.equal(missing.ok, true);
    assert.equal(missing.action, 'stay');
    assert.equal(missing.skipped, 'state-missing');
    assert.equal(missing.written, false);
    assert.ok(missing.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.STATE_MISSING));
    assert.equal(existsSync(sleepWakePath(t.runtimeDir)), false);
    assertNoExtraFiles(t.runtimeDir, []);

    // 2) 坏状态：FILE_CORRUPT fail-visible gap，原文件字节不变、无临时文件
    const badFile = sleepWakePath(t.runtimeDir);
    mkdirSync(dirname(badFile), { recursive: true });
    const badText = '{"schema":"xinyun-sleep-wake/v1","version":1,"phase":"asleep","sleeping":false}\n';
    writeFileSync(badFile, badText, 'utf8');
    const corrupt = naturalSleepTick({ runtimeDir: t.runtimeDir, now: utcAt(0, 2.5), timezone: 'UTC' });
    assert.equal(corrupt.ok, false);
    assert.equal(corrupt.action, 'stay');
    assert.equal(corrupt.skipped, 'state-corrupt');
    assert.equal(corrupt.written, false);
    assert.ok(corrupt.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.STATE_CORRUPT));
    assert.equal(readFileSync(badFile, 'utf8'), badText, '坏文件不被覆盖');
    assertNoExtraFiles(t.runtimeDir, ['sleep-wake.json']);

    // 3) 缺压力字段的旧状态：决策 gap、不写盘
    const legacy = writeSleepState(t.runtimeDir, {
      schema: 'xinyun-sleep-wake/v1', version: 1, phase: 'awake', sleeping: false,
      since: 100, lastSleepAt: null, lastWakeAt: 100, events: [],
    });
    const legacyResult = naturalSleepTick({ runtimeDir: t.runtimeDir, now: utcAt(0, 2.5), timezone: 'UTC' });
    assert.equal(legacyResult.ok, false);
    assert.equal(legacyResult.action, 'stay');
    assert.equal(legacyResult.written, false);
    assert.ok(legacyResult.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.PRESSURE_FIELDS_MISSING));
    assert.equal(readFileSync(legacy.file, 'utf8'), legacy.text);

    // 4) 自然入睡 tick：写同一 sleep-wake.json（asleep/sleepOnset:'natural'/wakeBand 4/C 样本 +1）
    const sleepAt = utcAt(0, 2.5);
    const awakeState = sleepState({
      phase: 'awake', sleepPressure: 0.9, pressureAt: sleepAt, sleepOnset: null, wakeKind: null,
      circadian: undefined,
    });
    writeSleepState(t.runtimeDir, awakeState);
    const slept = naturalSleepTick({ runtimeDir: t.runtimeDir, now: sleepAt, timezone: 'UTC' });
    assert.equal(slept.ok, true);
    assert.equal(slept.action, 'naturalSleep');
    assert.equal(slept.changed, true);
    assert.equal(slept.written, true);
    assert.equal(slept.state.phase, 'asleep');
    assert.equal(slept.state.sleepOnset, 'natural');
    assert.equal(slept.state.wakeBand, 4);
    const expectedSleepCircadian = updateCircadianState({ samples: [{ at: sleepAt, natural: true }] });
    assert.deepEqual(slept.state.circadian, expectedSleepCircadian, '自然入睡样本喂给 C 层（P2k）');
    assert.equal(slept.state.events.at(-1).type, 'sleep');
    const loadedAfterSleep = loadSleepWakeState({ runtimeDir: t.runtimeDir }).state;
    assert.equal(loadedAfterSleep.phase, 'asleep');
    assert.deepEqual(loadedAfterSleep.circadian, expectedSleepCircadian);
    assertNoExtraFiles(t.runtimeDir, ['sleep-wake.json']);

    // 同 now 再 tick：已 asleep 且 S 高/C 偏睡 ⇒ stay，不重复写/不重复事件
    const beforeSecond = readFileSync(sleepWakePath(t.runtimeDir), 'utf8');
    const mtimeBefore = statSync(sleepWakePath(t.runtimeDir)).mtimeMs;
    const again = naturalSleepTick({ runtimeDir: t.runtimeDir, now: sleepAt, timezone: 'UTC' });
    assert.equal(again.action, 'stay');
    assert.equal(again.changed, false);
    assert.equal(again.written, false);
    assert.equal(readFileSync(sleepWakePath(t.runtimeDir), 'utf8'), beforeSecond);
    assert.equal(statSync(sleepWakePath(t.runtimeDir)).mtimeMs, mtimeBefore);
    assert.equal(again.state.events.length, 1);

    // 5) 自然醒来 tick：asleep + S 低 + C 偏醒 ⇒ wakeKind:'natural'/phase waking/wakeBand 清空/C 再+1
    const wakeAt = utcAt(0, 14.5);
    const asleepState = sleepState({
      phase: 'asleep', sleeping: true, sleepPressure: 0.1, pressureAt: wakeAt,
      sleepOnset: 'natural', wakeKind: null, wakeBand: 4, lastSleepAt: wakeAt - 8 * 3600,
      circadian: undefined,
    });
    writeSleepState(t.runtimeDir, asleepState);
    const woke = naturalSleepTick({ runtimeDir: t.runtimeDir, now: wakeAt, timezone: 'UTC' });
    assert.equal(woke.ok, true);
    assert.equal(woke.action, 'naturalWake');
    assert.equal(woke.changed, true);
    assert.equal(woke.written, true);
    assert.equal(woke.state.phase, 'waking');
    assert.equal(woke.state.wakeKind, 'natural');
    assert.equal(woke.state.wakeBand, null, 'recordWorldWake 清理 wakeBand');
    const expectedWakeCircadian = updateCircadianState({ samples: [{ at: wakeAt, natural: true }] });
    assert.deepEqual(woke.state.circadian, expectedWakeCircadian);
    assert.equal(woke.state.events.at(-1).type, 'wake');
    assert.equal(woke.state.events.at(-1).at, wakeAt);

    // 6) forced/request asleep：tick 保持 asleep 不写
    for (const onset of ['forced', 'request']) {
      const forced = writeSleepState(t.runtimeDir, sleepState({
        phase: 'asleep', sleeping: true, sleepPressure: 0.05, pressureAt: wakeAt, sleepOnset: onset, wakeBand: 4,
      }));
      const stayed = naturalSleepTick({ runtimeDir: t.runtimeDir, now: wakeAt, timezone: 'UTC' });
      assert.equal(stayed.ok, true);
      assert.equal(stayed.action, 'stay');
      assert.equal(stayed.reason, 'explicit-or-forced');
      assert.equal(stayed.written, false);
      assert.ok(stayed.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.EXPLICIT_OR_FORCED));
      assert.equal(readFileSync(forced.file, 'utf8'), forced.text);
    }

    // 7) 自然醒写盘与 recordWorldWake(wakeKind:'natural') 等价（样本时间 = now）
    const nativeAt = utcAt(1, 14.5);
    const directRuntime = join(t.root, 'direct');
    const tickRuntime = join(t.root, 'tick');
    mkdirSync(directRuntime, { recursive: true });
    mkdirSync(tickRuntime, { recursive: true });
    const stateForBoth = sleepState({
      phase: 'asleep', sleeping: true, sleepPressure: 0.1, pressureAt: nativeAt, sleepOnset: 'natural', wakeBand: 4,
    });
    writeSleepState(directRuntime, stateForBoth);
    writeSleepState(tickRuntime, stateForBoth);
    const direct = recordWorldWake({
      runtimeDir: directRuntime, at: nativeAt, now: nativeAt, wakeKind: 'natural',
    });
    const tickResult = naturalSleepTick({ runtimeDir: tickRuntime, now: nativeAt, timezone: 'UTC' });
    assert.equal(tickResult.action, 'naturalWake');
    assert.deepEqual(tickResult.state, direct.state);
    assert.deepEqual(tickResult.state, loadSleepWakeState({ runtimeDir: tickRuntime }).state);
  } finally {
    t.cleanup();
  }
});

function makeBackgroundCtx(now) {
  const t = tempRoot('xinyun-natural-bg-');
  const dataDir = join(t.dir, 'data');
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(dataDir, 'refresh-config.json'), `${JSON.stringify({
    schema: 'refresh-config/1',
    dayCut: { offsetHours: 0, splitHour: 0 },
  })}\n`, 'utf8');
  writeFileSync(join(dataDir, 'calendar-config.json'), `${JSON.stringify({
    schema: 'calendar-config/v1',
    weekStartDay: 1,
    birthdays: [],
    festivals: [],
  })}\n`, 'utf8');
  const state = { now };
  const clock = () => state.now;
  const store = makeStore(t.archivesRoot, { clock });
  const archive = store.create({ id: 'nat-a', name: '小云' });
  const service = createBackgroundService({ store, dataDir, clock });
  return { t, dataDir, state, clock, store, archive, service, runtimeDir: archive.runtimeDir };
}

test('BackgroundService 唯一 tick：一次脉冲自然入睡/自然醒，`_lastTicks`/diagnostics 透出，不重复、无新 timer', async () => {
  const now = 1790000000;
  const ctx = makeBackgroundCtx(now);
  try {
    const hour = localHourAt(now);
    const { file, text } = writeSleepState(ctx.runtimeDir, sleepState({
      phase: 'awake', sleepPressure: 0.9, pressureAt: now,
      sleepOnset: null, wakeKind: null,
      circadian: { sleepCenterHour: hour, strength: 1, sampleCount: 6 },
    }));
    const first = await ctx.service.tickArchive(ctx.archive.archiveId, { now });
    assert.equal(first.ok, true);
    assert.equal(first.naturalSleep.ok, true);
    assert.equal(first.naturalSleep.action, 'naturalSleep');
    assert.equal(first.naturalSleep.written, true);
    assert.equal(first.naturalSleepError, null);
    const afterFirst = loadSleepWakeState({ runtimeDir: ctx.runtimeDir }).state;
    assert.equal(afterFirst.phase, SLEEP_PHASE.ASLEEP);
    assert.equal(afterFirst.sleepOnset, 'natural');
    assert.equal(afterFirst.events.length, 1);
    assert.equal(afterFirst.circadian.sampleCount, 7, '自然入睡事件再喂 C 样本');
    assert.equal(existsSync(join(ctx.runtimeDir, 'xinyun', 'scheduler-state.json')), true);

    const diag = ctx.service.diagnostics().archives.find((item) => item.archiveId === ctx.archive.archiveId);
    assert.equal(diag.naturalSleep.action, 'naturalSleep');
    assert.equal(diag.naturalSleep.written, true);
    assert.equal(diag.naturalSleepError, null);
    assert.equal(diag.lastTickResult.naturalSleep.action, 'naturalSleep');

    // 同 now 再 tick：不再自然入睡/不重复事件，sleep-wake 字节不变
    const snapAfterFirst = readFileSync(file, 'utf8');
    const second = await ctx.service.tickArchive(ctx.archive.archiveId, { now });
    assert.equal(second.ok, true);
    assert.equal(second.naturalSleep.action, 'stay');
    assert.equal(second.naturalSleep.written, false);
    assert.equal(readFileSync(file, 'utf8'), snapAfterFirst, '自然事件不重复写');
    assert.equal(loadSleepWakeState({ runtimeDir: ctx.runtimeDir }).state.events.length, 1);
    assert.notEqual(text, snapAfterFirst);

    // fake clock 推进：不看真实时钟；自然醒由同一 tick 脉冲触发
    const wakeNow = now + 12 * 3600;
    ctx.state.now = wakeNow;
    const wakeState = sleepState({
      phase: 'asleep', sleeping: true, sleepPressure: 0.1, pressureAt: wakeNow,
      sleepOnset: 'natural', wakeBand: 4, lastSleepAt: wakeNow - 6 * 3600,
      circadian: { sleepCenterHour: (localHourAt(wakeNow) + 12) % 24, strength: 1, sampleCount: 6 },
    });
    writeSleepState(ctx.runtimeDir, wakeState);
    const woke = await ctx.service.tickArchive(ctx.archive.archiveId); // 用注入 fake clock，不传 now
    assert.equal(woke.ok, true);
    assert.equal(woke.now, wakeNow);
    assert.equal(woke.naturalSleep.action, 'naturalWake');
    assert.equal(woke.naturalSleep.written, true);
    const afterWake = loadSleepWakeState({ runtimeDir: ctx.runtimeDir }).state;
    assert.equal(afterWake.phase, 'waking');
    assert.equal(afterWake.wakeKind, 'natural');
    assert.equal(afterWake.wakeBand, null);
    assert.equal(afterWake.circadian.sampleCount, 7);

    // 源码面：natural-sleep.js 无 timer/真实时钟/随机/模型/直接写盘
    const source = readFileSync(new URL('../lib/natural-sleep.js', import.meta.url), 'utf8');
    for (const forbidden of ['setInterval', 'setTimeout', 'Date.now', 'Math.random', 'createDshLlmPort', 'writeFileSync', 'writeJsonAtomic']) {
      assert.equal(source.includes(forbidden), false, `natural-sleep.js 不应含 ${forbidden}`);
    }
    // background-service 仍只有既有单一定时器注册入口（不新增 setInterval 调用）
    const bgSource = readFileSync(new URL('../lib/background-service.js', import.meta.url), 'utf8');
    assert.equal((bgSource.match(/setIntervalFn\s*\(/gu) ?? []).length, 1, '仅既有单个 interval 注册');
    assert.equal((bgSource.match(/setTimeout\s*\(/gu) ?? []).length, 0, '不新增 timeout');
  } finally {
    ctx.t.cleanup();
  }
});

test('BackgroundService：自然睡醒失败隔离（坏 sleep-wake 不阻断调度/其它后台、不覆盖坏文件）', async () => {
  const now = 1790000000;
  const ctx = makeBackgroundCtx(now);
  try {
    const file = sleepWakePath(ctx.runtimeDir);
    mkdirSync(dirname(file), { recursive: true });
    const badText = '{"schema":"xinyun-sleep-wake/v1","version":1,"phase":"asleep","sleeping":false}\n';
    writeFileSync(file, badText, 'utf8');
    const result = await ctx.service.tickArchive(ctx.archive.archiveId, { now });
    assert.equal(result.ok, true, '自然睡醒失败不阻断调度 tick');
    assert.equal(result.naturalSleep.ok, false);
    assert.equal(result.naturalSleep.action, 'stay');
    assert.equal(result.naturalSleep.written, false);
    assert.ok(result.naturalSleep.gaps.some((gap) => gap.code === NATURAL_SLEEP_GAP.STATE_CORRUPT));
    assert.ok(result.naturalSleepError !== null);
    assert.equal(result.naturalSleepError.phase, 'natural-sleep');
    assert.equal(readFileSync(file, 'utf8'), badText, '坏文件不覆盖');
    assert.equal(existsSync(join(ctx.runtimeDir, 'xinyun', 'scheduler-state.json')), true, '调度状态仍写入');
    const diag = ctx.service.diagnostics().archives.find((item) => item.archiveId === ctx.archive.archiveId);
    assert.equal(diag.naturalSleep.ok, false);
    assert.ok(diag.naturalSleepError !== null);
    assert.equal(diag.lastError, null, '自然睡醒失败不污染调度 lastError');
  } finally {
    ctx.t.cleanup();
  }
});
