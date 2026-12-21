/**
 * test/sleep-pressure-wake.test.mjs —— P2g：睡眠压力/债/来源接入 sleep-wake 运行态与动态 awareness guard
 *
 * 全程 fake 临时 runtimeDir（tmpdir）：不写真实档案/不调模型/不接 DSH 回复门/不新增 timer。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

import {
  advanceSleepPressure,
  sleepDebtAfterSleep,
  sleepDebtAfterWake,
} from '../lib/sleep-pressure.js';
import { updateCircadianState } from '../lib/circadian.js';
import {
  AWARENESS_READING_GAP,
  AWARENESS_READING_SCHEMA,
  SLEEP_PHASE,
  SLEEP_WAKE_GAP,
  SLEEP_WAKE_SCHEMA,
  SLEEP_WAKE_VERSION,
  awarenessReadingOfSleepState,
  loadSleepWakeState,
  recordWorldSleep,
  recordWorldWake,
  requestSleep,
  sleepWakePath,
  validateSleepWakeState,
} from '../lib/sleep-wake.js';

function makeTemp(prefix = 'xinyun-sleep-pressure-wake-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const runtimeDir = join(root, 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  return { root, runtimeDir, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function writeAwarenessInputs(runtimeDir, options = {}) {
  const samples = options.samples ?? Array.from({ length: 24 }, (_, hour) => hour * 3600);
  writeFileSync(
    join(runtimeDir, 'chat-log.json'),
    `${JSON.stringify({ schema: 'chat-log/v1', lines: samples.map((at) => ({ at, who: 'user', text: '在' })) })}\n`,
    'utf8',
  );
  writeFileSync(
    join(runtimeDir, 'snapshot.json'),
    `${JSON.stringify({
      schema: 'snapshot/1',
      initParams: {
        version: 'init-params/v1',
        at: 1,
        classId: 'c',
        axisValues: options.axisValues ?? { P6: 0, P7: 0 },
      },
    })}\n`,
    'utf8',
  );
}

function writeState(runtimeDir, fields) {
  const file = sleepWakePath(runtimeDir);
  mkdirSync(dirname(file), { recursive: true });
  const state = {
    schema: SLEEP_WAKE_SCHEMA,
    version: SLEEP_WAKE_VERSION,
    phase: 'awake',
    sleeping: false,
    since: 1000,
    lastSleepAt: null,
    lastWakeAt: 1000,
    events: [],
    ...fields,
  };
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  return file;
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function snapshotTree(root) {
  const acc = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const rel = relative(root, full).split(sep).join('/');
      if (entry.isDirectory()) {
        acc.push(`${rel}/`);
        walk(full);
      } else {
        acc.push(`${rel}:${readFileSync(full).toString('base64')}:${statSync(full).mtimeMs}`);
      }
    }
  };
  walk(root);
  return acc.sort();
}

const closeTo = (actual, expected, epsilon = 1e-12) => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${actual} ≈ ${expected}`);
};

test('事件写压力/债/来源：新状态经 P2f 构造初值，sleepOnset/wakeKind 记录，单一状态文件', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir);
    const file = sleepWakePath(t.runtimeDir);
    assert.equal(existsSync(file), false);

    const slept = recordWorldSleep({ runtimeDir: t.runtimeDir, at: 1000, now: 1001, sleepOnset: 'natural' });
    assert.equal(slept.ok, true);
    assert.equal(slept.written, true);
    assert.equal(slept.sleepOnset, 'natural');
    assert.equal(slept.wakeKind, null);
    assert.deepEqual(slept.state, {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'asleep',
      sleeping: true,
      since: 1000,
      lastSleepAt: 1000,
      lastWakeAt: null,
      sleepPressure: 0.5,
      sleepDebt: 0,
      pressureAt: 1000,
      sleepOnset: 'natural',
      wakeKind: null,
      wakeBand: 4,
      circadian: updateCircadianState({ samples: [{ at: 1000, natural: true }] }),
      events: [{ type: 'sleep', at: 1000, recordedAt: 1001 }],
    });
    assert.ok(slept.gaps.some((gap) => gap.code === SLEEP_WAKE_GAP.SLEEP_PRESSURE_INITIALIZED));
    assert.ok(slept.gaps.some((gap) => gap.code === `ENERGY_AXIS_MISSING`));
    assert.ok(slept.gaps.some((gap) => gap.code === SLEEP_WAKE_GAP.WAKE_BAND_INITIAL_CONSTRUCTED));
    assert.deepEqual(readdirSync(join(t.runtimeDir, 'xinyun')), ['sleep-wake.json']);

    const wakeAt = 1000 + 3600;
    const woke = recordWorldWake({ runtimeDir: t.runtimeDir, at: wakeAt, now: wakeAt + 1, wakeKind: 'woken' });
    assert.equal(woke.woke, true);
    assert.equal(woke.written, true);
    assert.equal(woke.wakeKind, 'woken');
    assert.equal(woke.sleepOnset, 'natural');
    assert.deepEqual(woke.gaps.map((gap) => gap.code), ['BAND_BEFORE_WAKE_MISSING', 'ENERGY_AXIS_MISSING']);

    const expectedPressure = advanceSleepPressure({
      pressure: 0.5, at: 1000, now: wakeAt, phase: 'asleep',
    }).pressure;
    const debtDuringSleep = sleepDebtAfterSleep({
      sleepDebt: 0, pressure: expectedPressure, elapsedSeconds: 3600,
    }).sleepDebt;
    const expectedDebt = sleepDebtAfterWake({
      sleepDebt: debtDuringSleep, pressureAtWake: expectedPressure,
    }).sleepDebt;
    assert.ok(woke.state.sleepPressure < 0.5);
    closeTo(woke.state.sleepPressure, expectedPressure);
    closeTo(woke.state.sleepDebt, expectedDebt);
    assert.equal(woke.state.pressureAt, wakeAt);
    assert.equal(woke.state.wakeKind, 'woken');
    assert.equal(woke.state.sleepOnset, 'natural');
    assert.deepEqual(readJson(file), woke.state);
    assert.equal(existsSync(join(t.runtimeDir, 'memory.json')), false);
  } finally {
    t.cleanup();
  }
});

test('requestSleep 记 sleepOnset=request；worldSleep 可带 forced；缺省来源记 null+gap 不猜', () => {
  const t = makeTemp();
  try {
    const requested = requestSleep({ runtimeDir: t.runtimeDir, at: 100, now: 101, reason: '困' });
    assert.equal(requested.sleepOnset, 'request');
    assert.equal(requested.state.sleepOnset, 'request');
    assert.equal(requested.state.wakeKind, null);
    assert.equal(requested.state.sleepPressure, 0.5);
    assert.equal(requested.state.pressureAt, 100);
    assert.deepEqual(requested.gaps.map((gap) => gap.code), [
      'SLEEP_PRESSURE_INITIALIZED',
      'ENERGY_AXIS_MISSING',
      SLEEP_WAKE_GAP.WAKE_BAND_INITIAL_CONSTRUCTED,
    ]);

    const wokeDefault = recordWorldWake({ runtimeDir: t.runtimeDir, at: 200, now: 201 });
    assert.equal(wokeDefault.wakeKind, null);
    assert.equal(wokeDefault.state.wakeKind, null);
    assert.deepEqual(wokeDefault.gaps.map((gap) => gap.code), [
      'WAKE_KIND_MISSING',
      'BAND_BEFORE_WAKE_MISSING',
      'ENERGY_AXIS_MISSING',
    ]);
    assert.equal(wokeDefault.state.bandBeforeWake, null);

    const forced = recordWorldSleep({ runtimeDir: t.runtimeDir, at: 300, now: 301, sleepOnset: 'forced' });
    assert.equal(forced.sleepOnset, 'forced');
    assert.equal(forced.state.sleepOnset, 'forced');
    assert.equal(forced.state.wakeKind, null, '保留上一次醒来来源');
    assert.equal(forced.state.pressureAt, 300);

    const omitted = recordWorldSleep({ runtimeDir: t.runtimeDir, at: 350, now: 351 });
    assert.equal(omitted.duplicate, true);
    assert.equal(omitted.written, false);
    const wroteMissing = recordWorldWake({ runtimeDir: t.runtimeDir, at: 400, now: 401, wakeKind: 'natural' });
    assert.equal(wroteMissing.wakeKind, 'natural');
    const nextSleep = recordWorldSleep({ runtimeDir: t.runtimeDir, at: 500, now: 501 });
    assert.equal(nextSleep.duplicate, false);
    assert.equal(nextSleep.sleepOnset, null);
    assert.equal(nextSleep.state.sleepOnset, null);
    assert.deepEqual(nextSleep.gaps.map((gap) => gap.code), [
      SLEEP_WAKE_GAP.SLEEP_ONSET_MISSING,
      'ENERGY_AXIS_MISSING',
      SLEEP_WAKE_GAP.WAKE_BAND_INITIAL_CONSTRUCTED,
    ]);
  } finally {
    t.cleanup();
  }
});

test('旧状态缺压力/债字段：读取不造/不写、awareness 明确 gap；事件不补造字段只记来源', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir);
    const oldState = {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'asleep',
      sleeping: true,
      since: 1000,
      lastSleepAt: 1000,
      lastWakeAt: null,
      events: [{ type: 'sleep', at: 1000, recordedAt: 1001 }],
    };
    const file = sleepWakePath(t.runtimeDir);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(oldState)}\n`, 'utf8');
    const before = readFileSync(file, 'utf8');

    const loaded = loadSleepWakeState({ runtimeDir: t.runtimeDir });
    assert.equal(loaded.status, 'ok');
    assert.equal('sleepPressure' in loaded.state, false);
    assert.equal('sleepDebt' in loaded.state, false);
    assert.equal('pressureAt' in loaded.state, false);
    assert.equal('sleepOnset' in loaded.state, false);
    assert.equal('wakeKind' in loaded.state, false);
    assert.deepEqual(validateSleepWakeState(oldState), validateSleepWakeState(oldState));
    assert.equal(Object.hasOwn(validateSleepWakeState(oldState), 'sleepPressure'), false);

    const reading = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 2000 });
    assert.equal(reading.status, 'undetermined');
    assert.equal(reading.reading, undefined);
    assert.match(reading.reason, /sleepPressure/u);
    for (const code of [
      AWARENESS_READING_GAP.SLEEP_PRESSURE_MISSING,
      AWARENESS_READING_GAP.SLEEP_DEBT_MISSING,
      AWARENESS_READING_GAP.PRESSURE_AT_MISSING,
      AWARENESS_READING_GAP.SLEEP_ONSET_MISSING,
      AWARENESS_READING_GAP.WAKE_KIND_MISSING,
    ]) {
      assert.ok(reading.gaps.some((gap) => gap.code === code), `应含 gap ${code}`);
    }
    assert.equal(readFileSync(file, 'utf8'), before, '只读不得改写旧状态');
    assert.equal(reading.inputs.sleepPressure, null);
    assert.equal(reading.inputs.sleepDebt, null);
    assert.equal(reading.inputs.sleepOnset, null);
    assert.equal(reading.inputs.wakeKind, null);

    const detected = recordWorldWake({ runtimeDir: t.runtimeDir, at: 2000, now: 2001, wakeKind: 'woken' });
    assert.equal(detected.written, true);
    assert.equal(detected.state.wakeKind, 'woken');
    assert.equal(Object.hasOwn(detected.state, 'sleepPressure'), false, '旧状态不补造压力字段');
    assert.equal(Object.hasOwn(detected.state, 'sleepDebt'), false);
    assert.equal(Object.hasOwn(detected.state, 'pressureAt'), false);
    assert.ok(detected.gaps.some((gap) => gap.code === SLEEP_WAKE_GAP.SLEEP_PRESSURE_FIELDS_MISSING));
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(Object.hasOwn(raw, 'sleepPressure'), false);
    assert.equal(raw.wakeKind, 'woken');
  } finally {
    t.cleanup();
  }
});

test('坏值 fail-visible：坏状态/坏入参不覆盖原文件', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    mkdirSync(dirname(file), { recursive: true });
    const badStates = [
      { sleepPressure: 1.5 },
      { sleepPressure: '0.5' },
      { sleepDebt: -0.1 },
      { pressureAt: -1 },
      { sleepOnset: 'requested' },
      { sleepOnset: 'unknown' },
      { wakeKind: 'forced' },
    ];
    for (const extra of badStates) {
      const bad = {
        schema: SLEEP_WAKE_SCHEMA,
        version: SLEEP_WAKE_VERSION,
        phase: 'awake',
        sleeping: false,
        since: 10,
        lastSleepAt: null,
        lastWakeAt: 10,
        events: [],
        ...extra,
      };
      writeFileSync(file, `${JSON.stringify(bad)}\n`, 'utf8');
      const before = readFileSync(file, 'utf8');
      for (const fn of [
        () => loadSleepWakeState({ runtimeDir: t.runtimeDir }),
        () => recordWorldSleep({ runtimeDir: t.runtimeDir, at: 20, now: 21, sleepOnset: 'natural' }),
        () => requestSleep({ runtimeDir: t.runtimeDir, at: 20, now: 21 }),
        () => recordWorldWake({ runtimeDir: t.runtimeDir, at: 20, now: 21, wakeKind: 'natural' }),
        () => awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 20 }),
      ]) {
        assert.throws(fn, (error) => error?.code === 'FILE_CORRUPT');
      }
      assert.equal(readFileSync(file, 'utf8'), before, '坏值不得被覆盖');
    }

    // 入参坏值：结构化 INVALID_INPUT 且不创建/不改文件
    const fresh = makeTemp();
    try {
      for (const fn of [
        () => recordWorldSleep({ runtimeDir: fresh.runtimeDir, at: 1, sleepOnset: 'request' }),
        () => recordWorldSleep({ runtimeDir: fresh.runtimeDir, at: 1, sleepOnset: 'bogus' }),
        () => recordWorldWake({ runtimeDir: fresh.runtimeDir, at: 1, wakeKind: 'forced' }),
        () => recordWorldWake({ runtimeDir: fresh.runtimeDir, at: 1, wakeKind: 'bogus' }),
        () => requestSleep({ runtimeDir: fresh.runtimeDir, at: 1, sleepOnset: 'natural' }),
        () => requestSleep({ runtimeDir: fresh.runtimeDir, at: 1, sleepOnset: 'bogus' }),
      ]) {
        assert.throws(fn, (error) => error?.code === 'INVALID_INPUT' && error?.stage === 'sleep-wake');
      }
      assert.equal(existsSync(sleepWakePath(fresh.runtimeDir)), false, '非法入参不得创建状态文件');
    } finally {
      fresh.cleanup();
    }
  } finally {
    t.cleanup();
  }
});

test('动态 guard 覆盖旧固定 16h/8h：未到 16h 压力达标→forced sleep；未到 8h 压力低→forced awake', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir);

    // awakeStreak=1h（<16h），压力=1 ⇒ 动态 forcedSleep ⇒ band 6 / forced:'sleep'
    writeState(t.runtimeDir, {
      phase: 'awake',
      sleeping: false,
      since: 1000,
      lastSleepAt: null,
      lastWakeAt: 1000,
      sleepPressure: 1,
      sleepDebt: 0,
      pressureAt: 1000,
      sleepOnset: 'natural',
      wakeKind: 'woken',
    });
    const forcedSleep = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1000 + 3600 });
    assert.equal(forcedSleep.status, 'resolved');
    assert.equal(forcedSleep.inputs.awakeStreakSeconds, 3600);
    assert.equal(forcedSleep.inputs.dynamicGuards.forcedSleep, true);
    assert.equal(forcedSleep.inputs.dynamicGuards.forcedAwake, false);
    assert.equal(forcedSleep.reading.value.forced, 'sleep');
    assert.equal(forcedSleep.reading.value.band, 6);
    assert.equal(forcedSleep.inputs.sleepPressure, 1);
    assert.ok(forcedSleep.reading.value.continuous >= 1);
    assert.ok(forcedSleep.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.SLEEP_GUARDS_CONSTRUCTED));
    assert.match(
      forcedSleep.gaps.find((gap) => gap.code === AWARENESS_READING_GAP.SLEEP_GUARDS_CONSTRUCTED).message,
      /CONSTRUCTED_BASELINE/u,
    );

    // sleepStreak=1h（<8h），压力=0.05 → 睡眠中降到 0 ⇒ 动态 forcedAwake ⇒ band 1 / forced:'awake'
    writeState(t.runtimeDir, {
      phase: 'asleep',
      sleeping: true,
      since: 1000,
      lastSleepAt: 1000,
      lastWakeAt: null,
      sleepPressure: 0.05,
      sleepDebt: 0,
      pressureAt: 1000,
      sleepOnset: 'natural',
      wakeKind: null,
    });
    const forcedAwake = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1000 + 3600 });
    assert.equal(forcedAwake.status, 'resolved');
    assert.equal(forcedAwake.inputs.sleepStreakSeconds, 3600);
    assert.equal(forcedAwake.inputs.dynamicGuards.forcedAwake, true);
    assert.equal(forcedAwake.inputs.dynamicGuards.forcedSleep, false);
    assert.equal(forcedAwake.reading.value.forced, 'awake');
    assert.equal(forcedAwake.reading.value.band, 1);
    assert.equal(forcedAwake.inputs.sleepPressure, 0);
    assert.equal(forcedAwake.reading.value.continuous, 0.2);
  } finally {
    t.cleanup();
  }
});

test('不再把固定 16h/8h（或显式 config.guards）当真实 guard；sleepOnset/wakeKind 诊断可读', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir);
    // 清醒连续 20h（>16h）但压力低（pressureAt=now 不推进）⇒ 不强睡
    writeState(t.runtimeDir, {
      phase: 'awake',
      sleeping: false,
      since: 1000,
      lastWakeAt: 1000,
      lastSleepAt: null,
      sleepPressure: 0.2,
      sleepDebt: 0,
      pressureAt: 1000 + 20 * 3600,
      sleepOnset: 'request',
      wakeKind: 'natural',
    });
    const longAwake = awarenessReadingOfSleepState({
      runtimeDir: t.runtimeDir,
      now: 1000 + 20 * 3600,
      config: {
        cuts: [0.2, 0.4, 0.6, 0.8, 1.0],
        bounds: { floor: 0, ceiling: 1.2 },
        guards: { awakeLimitSeconds: 50, sleepEnoughSeconds: 50 },
      },
    });
    assert.equal(longAwake.status, 'resolved');
    assert.equal(longAwake.inputs.configSource, 'explicit');
    assert.equal(longAwake.inputs.awakeStreakSeconds, 20 * 3600);
    assert.equal(longAwake.inputs.dynamicGuards.forcedSleep, false);
    assert.equal(longAwake.inputs.dynamicGuards.forcedAwake, false);
    assert.equal(longAwake.reading.value.forced, null);
    assert.equal(longAwake.inputs.sleepOnset, 'request');
    assert.equal(longAwake.inputs.wakeKind, 'natural');

    // 睡眠连续 10h（>8h）但压力仍高（pressureAt=now 不推进）⇒ 不 forced awake
    writeState(t.runtimeDir, {
      phase: 'asleep',
      sleeping: true,
      since: 1000,
      lastSleepAt: 1000,
      lastWakeAt: null,
      sleepPressure: 0.9,
      sleepDebt: 0,
      pressureAt: 1000 + 10 * 3600,
      sleepOnset: 'forced',
      wakeKind: 'woken',
    });
    const longAsleep = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1000 + 10 * 3600 });
    assert.equal(longAsleep.status, 'resolved');
    assert.equal(longAsleep.inputs.phase, SLEEP_PHASE.ASLEEP);
    assert.equal(longAsleep.inputs.sleepStreakSeconds, 10 * 3600);
    assert.equal(longAsleep.inputs.dynamicGuards.forcedAwake, false);
    assert.equal(longAsleep.reading.value.forced, null);
    assert.equal(longAsleep.inputs.sleepOnset, 'forced');
    assert.equal(longAsleep.inputs.wakeKind, 'woken');
  } finally {
    t.cleanup();
  }
});

test('动态 guard 缺字段/坏时间 ⇒ undetermined+gap；状态只读零写入、单一文件', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir);
    // 部分字段缺失（只有 pressure）⇒ undetermined + 缺债/缺时间 gap
    writeState(t.runtimeDir, {
      phase: 'awake',
      sleeping: false,
      since: 1000,
      lastWakeAt: 1000,
      sleepPressure: 0.6,
      sleepOnset: 'natural',
      wakeKind: 'natural',
    });
    const before = snapshotTree(t.root);
    const partial = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 2000 });
    assert.equal(partial.status, 'undetermined');
    assert.equal(partial.reading, undefined);
    assert.match(partial.reason, /sleepDebt/u);
    assert.match(partial.reason, /pressureAt/u);
    assert.ok(partial.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.SLEEP_DEBT_MISSING));
    assert.ok(partial.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.PRESSURE_AT_MISSING));
    assert.equal(partial.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.SLEEP_PRESSURE_MISSING), false);
    assert.deepEqual(snapshotTree(t.root), before, '只读读数不得写盘');

    // pressureAt 晚于 now ⇒ 负 elapsed 不猜，undetermined + gap
    writeState(t.runtimeDir, {
      phase: 'awake',
      sleeping: false,
      since: 1000,
      lastWakeAt: 1000,
      sleepPressure: 0.6,
      sleepDebt: 0.2,
      pressureAt: 5000,
      sleepOnset: 'natural',
      wakeKind: 'natural',
    });
    const beforeFuture = snapshotTree(t.root);
    const future = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 4000 });
    assert.equal(future.status, 'undetermined');
    assert.match(future.reason, /pressureAt/u);
    assert.ok(future.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.PRESSURE_AT_AFTER_NOW));
    assert.deepEqual(snapshotTree(t.root), beforeFuture);
    assert.equal(existsSync(join(t.runtimeDir, 'memory.json')), false, '不写真实/记忆档案');
  } finally {
    t.cleanup();
  }
});
