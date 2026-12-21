/**
 * test/sleep-inertia.test.mjs —— P2h：睡眠惯性余量（CONSTRUCTED_BASELINE）纯函数 + sleep-wake/awareness 接入
 *
 * 全程 fake 临时 runtimeDir（tmpdir）：不写真实档案/不调真实模型/不接 DSH 回复门/不新增 timer。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

import {
  CONSTRUCTED_SLEEP_INERTIA_BASELINE,
  SLEEP_INERTIA_BASELINE,
  SLEEP_INERTIA_GAP,
  SLEEP_INERTIA_NOTICE,
  SLEEP_INERTIA_SOURCE,
  inertiaResidualOf,
} from '../lib/sleep-inertia.js';
import { inertiaResidual } from '../lib/awareness.js';
import * as compiledAwareness from '../../../app/dist/core/numeric/awareness.js';
import {
  AWARENESS_READING_GAP,
  SLEEP_WAKE_GAP,
  SLEEP_WAKE_SCHEMA,
  SLEEP_WAKE_VERSION,
  awarenessReadingOfSleepState,
  loadSleepWakeState,
  recordWorldSleep,
  recordWorldWake,
  sleepWakePath,
  validateSleepWakeState,
} from '../lib/sleep-wake.js';

const BASE_INPUT = Object.freeze({
  wakeKind: 'woken',
  bandBeforeWake: 6,
  sleepDebt: 0.4,
  energyAxis: 0,
  awakenedSeconds: 0,
});

const codesOf = (result) => result.gaps.map((gap) => gap.code);
const isInvalid = (error) => error?.code === 'INVALID_INPUT' && error?.stage === 'sleep-inertia';

function makeTemp(prefix = 'xinyun-sleep-inertia-') {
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
    lastSleepAt: 1000,
    lastWakeAt: 1000,
    sleepPressure: 0.2,
    sleepDebt: 0.4,
    pressureAt: 1000,
    sleepOnset: 'natural',
    wakeKind: 'woken',
    bandBeforeWake: 6,
    events: [],
    ...fields,
  };
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  return file;
}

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

test('构造基线明示：CONSTRUCTED_BASELINE、冻结、非 owner、方向 natural<woken 与 4<5<6；坏基线方向抛', () => {
  const baseline = SLEEP_INERTIA_BASELINE;
  assert.equal(baseline, CONSTRUCTED_SLEEP_INERTIA_BASELINE);
  assert.equal(baseline.source, SLEEP_INERTIA_SOURCE);
  assert.equal(baseline.source, 'CONSTRUCTED_BASELINE');
  assert.equal(baseline.constructed, true);
  assert.match(SLEEP_INERTIA_NOTICE, /CONSTRUCTED_BASELINE/u);
  assert.match(SLEEP_INERTIA_NOTICE, /不是所有者真值/u);
  assert.match(SLEEP_INERTIA_NOTICE, /不是科学共识/u);
  assert.ok(baseline.wakeKindFactor.natural < baseline.wakeKindFactor.woken);
  assert.ok(baseline.bandBeforeFactor[4] < baseline.bandBeforeFactor[5]);
  assert.ok(baseline.bandBeforeFactor[5] < baseline.bandBeforeFactor[6]);
  assert.ok(baseline.sleepDebtFactorGain > 0);
  assert.ok(baseline.energyFactorGain > 0);
  assert.equal(Object.isFrozen(baseline), true);
  assert.equal(Object.isFrozen(baseline.wakeKindFactor), true);
  assert.equal(Object.isFrozen(baseline.bandBeforeFactor), true);

  assert.throws(
    () => inertiaResidualOf({ ...BASE_INPUT, baseline: { wakeKindFactor: { natural: 1, woken: 0.5 } } }),
    isInvalid,
  );
  assert.throws(
    () => inertiaResidualOf({ ...BASE_INPUT, baseline: { bandBeforeFactor: { 4: 1, 5: 0.8, 6: 0.9 } } }),
    isInvalid,
  );
  assert.throws(
    () => inertiaResidualOf({ ...BASE_INPUT, baseline: { shape: 'bogus' } }),
    isInvalid,
  );
  assert.throws(
    () => inertiaResidualOf({ ...BASE_INPUT, baseline: { baseHorizonSeconds: 0 } }),
    isInvalid,
  );
  assert.throws(
    () => inertiaResidualOf({ ...BASE_INPUT, baseline: { energyFactorGain: 1 } }),
    isInvalid,
  );
});

test('因子与衰减：natural 轻于 woken、band 6>5>4、债高更大、低精力更大、awakenedSeconds 真实衰减到 0', () => {
  const natural = inertiaResidualOf({ ...BASE_INPUT, wakeKind: 'natural', awakenedSeconds: 0 });
  const woken = inertiaResidualOf({ ...BASE_INPUT, wakeKind: 'woken', awakenedSeconds: 0 });
  assert.ok(natural.initialResidual < woken.initialResidual);
  assert.ok(natural.value < woken.value);
  assert.equal(natural.factors.wakeKind, SLEEP_INERTIA_BASELINE.wakeKindFactor.natural);
  assert.equal(woken.factors.wakeKind, SLEEP_INERTIA_BASELINE.wakeKindFactor.woken);

  const band4 = inertiaResidualOf({ ...BASE_INPUT, bandBeforeWake: 4, awakenedSeconds: 0 });
  const band5 = inertiaResidualOf({ ...BASE_INPUT, bandBeforeWake: 5, awakenedSeconds: 0 });
  const band6 = inertiaResidualOf({ ...BASE_INPUT, bandBeforeWake: 6, awakenedSeconds: 0 });
  assert.ok(band4.value < band5.value);
  assert.ok(band5.value < band6.value);

  const lowDebt = inertiaResidualOf({ ...BASE_INPUT, sleepDebt: 0.1, awakenedSeconds: 0 });
  const highDebt = inertiaResidualOf({ ...BASE_INPUT, sleepDebt: 0.9, awakenedSeconds: 0 });
  assert.ok(highDebt.value > lowDebt.value);
  assert.ok(highDebt.factors.sleepDebt > lowDebt.factors.sleepDebt);

  const lowEnergy = inertiaResidualOf({ ...BASE_INPUT, energyAxis: -100, awakenedSeconds: 0 });
  const midEnergy = inertiaResidualOf({ ...BASE_INPUT, energyAxis: 0, awakenedSeconds: 0 });
  const highEnergy = inertiaResidualOf({ ...BASE_INPUT, energyAxis: 100, awakenedSeconds: 0 });
  assert.ok(lowEnergy.value > midEnergy.value);
  assert.ok(highEnergy.value < midEnergy.value);
  assert.ok(lowEnergy.factors.energy > 1);
  assert.ok(highEnergy.factors.energy < 1);

  // 衰减式来自旧 awareness.inertiaResidual：同一参数严格相等，到 horizon 恰为 0
  const probe = inertiaResidualOf({ ...BASE_INPUT, awakenedSeconds: 600 });
  assert.equal(probe.value, inertiaResidual({
    shape: probe.shape,
    initialResidual: probe.initialResidual,
    horizonSeconds: probe.horizonSeconds,
    rateSeconds: probe.rateSeconds,
    awakenedSeconds: 600,
  }));
  assert.equal(probe.value, compiledAwareness.inertiaResidual({
    shape: probe.shape,
    initialResidual: probe.initialResidual,
    horizonSeconds: probe.horizonSeconds,
    rateSeconds: probe.rateSeconds,
    awakenedSeconds: 600,
  }));
  assert.equal(inertiaResidual({
    shape: 'linear', initialResidual: 0.35, horizonSeconds: 1800, rateSeconds: 600, awakenedSeconds: 900,
  }), 0.175);
  assert.throws(() => inertiaResidual(undefined), (error) => error?.code === 'INVALID_INPUT' && error?.stage === 'awareness');

  const start = inertiaResidualOf({ ...BASE_INPUT, awakenedSeconds: 0 });
  const mid = inertiaResidualOf({ ...BASE_INPUT, awakenedSeconds: 600 });
  const late = inertiaResidualOf({ ...BASE_INPUT, awakenedSeconds: 1200 });
  const horizon = inertiaResidualOf({ ...BASE_INPUT, awakenedSeconds: 1800 });
  const beyond = inertiaResidualOf({ ...BASE_INPUT, awakenedSeconds: 5000 });
  assert.ok(start.value > mid.value && mid.value > late.value && late.value > horizon.value);
  assert.equal(horizon.value, 0);
  assert.equal(beyond.value, 0);
  assert.equal(start.value, start.inertiaResidual);
  assert.equal(start.source, 'CONSTRUCTED_BASELINE');
  assert.equal(start.constructed, true);
  assert.deepEqual(codesOf(start), []);

  // 不改输入
  const saved = JSON.stringify(BASE_INPUT);
  inertiaResidualOf(BASE_INPUT);
  assert.equal(JSON.stringify(BASE_INPUT), saved);

  // 显式 baseline 可覆盖（仍是构造值），不影响默认基线
  const custom = inertiaResidualOf({
    ...BASE_INPUT,
    awakenedSeconds: 0,
    baseline: { baseInitialResidual: 0.5, wakeKindFactor: { natural: 0.5, woken: 1 } },
  });
  assert.ok(custom.value > start.value);
  assert.equal(custom.source, 'CONSTRUCTED_BASELINE');
  assert.equal(inertiaResidualOf({ ...BASE_INPUT, awakenedSeconds: 0 }).value, start.value);
});

test('缺字段不猜：缺 wakeKind/awakenedSeconds/sleepDebt ⇒ null+gap；缺/未知档位、缺精力 ⇒ 中性 1+gap；坏值抛', () => {
  for (const [field, code] of [
    ['wakeKind', SLEEP_INERTIA_GAP.WAKE_KIND_MISSING],
    ['awakenedSeconds', SLEEP_INERTIA_GAP.AWAKENED_SECONDS_MISSING],
    ['sleepDebt', SLEEP_INERTIA_GAP.SLEEP_DEBT_MISSING],
  ]) {
    const input = { ...BASE_INPUT, [field]: undefined };
    const result = inertiaResidualOf(input);
    assert.equal(result.value, null, `${field} missing -> value null`);
    assert.equal(result.inertiaResidual, null);
    assert.equal(result.factors, null);
    assert.ok(codesOf(result).includes(code));
    assert.equal(Object.hasOwn(input, field), true, '不改输入 shapes');
  }
  const allMissing = inertiaResidualOf({});
  assert.equal(allMissing.value, null);
  for (const code of [
    SLEEP_INERTIA_GAP.WAKE_KIND_MISSING,
    SLEEP_INERTIA_GAP.AWAKENED_SECONDS_MISSING,
    SLEEP_INERTIA_GAP.SLEEP_DEBT_MISSING,
  ]) {
    assert.ok(codesOf(allMissing).includes(code));
  }

  const noBand = inertiaResidualOf({ ...BASE_INPUT, bandBeforeWake: undefined });
  assert.equal(noBand.value > 0, true);
  assert.equal(noBand.factors.bandBefore, SLEEP_INERTIA_BASELINE.bandBeforeUnknownFactor);
  assert.ok(codesOf(noBand).includes(SLEEP_INERTIA_GAP.BAND_BEFORE_WAKE_MISSING));

  const unknownBand = inertiaResidualOf({ ...BASE_INPUT, bandBeforeWake: 2 });
  assert.equal(unknownBand.value > 0, true);
  assert.equal(unknownBand.factors.bandBefore, SLEEP_INERTIA_BASELINE.bandBeforeUnknownFactor);
  assert.ok(codesOf(unknownBand).includes(SLEEP_INERTIA_GAP.BAND_BEFORE_WAKE_UNKNOWN));

  const noEnergy = inertiaResidualOf({ ...BASE_INPUT, energyAxis: undefined });
  assert.equal(noEnergy.value > 0, true);
  assert.equal(noEnergy.factors.energy, 1);
  assert.equal(noEnergy.normalizedEnergy, 0);
  assert.ok(codesOf(noEnergy).includes(SLEEP_INERTIA_GAP.ENERGY_AXIS_MISSING));

  for (const patch of [
    { wakeKind: 'forced' },
    { wakeKind: '' },
    { awakenedSeconds: -1 },
    { awakenedSeconds: '600' },
    { sleepDebt: 1.2 },
    { sleepDebt: -0.1 },
    { sleepDebt: '0.4' },
    { bandBeforeWake: 0 },
    { bandBeforeWake: 7 },
    { bandBeforeWake: 4.5 },
    { bandBeforeWake: '6' },
    { energyAxis: 101 },
    { energyAxis: -101 },
    { energyAxis: '0' },
  ]) {
    assert.throws(() => inertiaResidualOf({ ...BASE_INPUT, ...patch }), isInvalid, JSON.stringify(patch));
  }
  assert.throws(() => inertiaResidualOf(undefined), isInvalid);
  assert.throws(() => inertiaResidualOf(null), isInvalid);
  assert.throws(() => inertiaResidualOf([]), isInvalid);
});

test('纯函数约束（源码面）：不读盘/不读钟/随机/模型，衰减经旧 awareness.inertiaResidual', () => {
  const source = readFileSync(new URL('../lib/sleep-inertia.js', import.meta.url), 'utf8');
  for (const forbidden of [
    'node:fs', 'readFileSync', 'writeFileSync', 'readJsonFile', 'writeJsonAtomic',
    'Date.now', 'Math.random', 'createDshLlmPort', 'process.cwd', 'node:child_process',
  ]) {
    assert.equal(source.includes(forbidden), false, `sleep-inertia.js 不应含 ${forbidden}`);
  }
  assert.match(source, /from '\.\/awareness\.js'/u);
  assert.match(source, /inertiaResidual\(/u);
  assert.equal(source.includes('Math.expm1'), false, '不复制指数衰减算式');
  assert.equal(source.includes('1 - t / horizon'), false, '不复制线性衰减算式');
});

test('recordWorldWake 记录/校验 bandBeforeWake：合法写入状态与文件、缺省 null+gap、坏值 INVALID_INPUT 不写', () => {
  const t = makeTemp();
  try {
    recordWorldSleep({ runtimeDir: t.runtimeDir, at: 1000, now: 1001, sleepOnset: 'natural' });
    const woke = recordWorldWake({
      runtimeDir: t.runtimeDir,
      at: 2000,
      now: 2001,
      wakeKind: 'woken',
      bandBeforeWake: 6,
    });
    assert.equal(woke.ok, true);
    assert.equal(woke.woke, true);
    assert.equal(woke.bandBeforeWake, 6);
    assert.equal(woke.state.bandBeforeWake, 6);
    assert.equal(woke.state.wakeKind, 'woken');
    assert.equal(JSON.parse(readFileSync(sleepWakePath(t.runtimeDir), 'utf8')).bandBeforeWake, 6);
    assert.equal(codesOf(woke).includes(SLEEP_WAKE_GAP.BAND_BEFORE_WAKE_MISSING), false);
    assert.ok(codesOf(woke).includes('ENERGY_AXIS_MISSING'));

    // 再睡再醒：缺省 bandBeforeWake ⇒ null + gap
    recordWorldSleep({ runtimeDir: t.runtimeDir, at: 3000, now: 3001, sleepOnset: 'forced' });
    const missing = recordWorldWake({ runtimeDir: t.runtimeDir, at: 4000, now: 4001, wakeKind: 'natural' });
    assert.equal(missing.state.bandBeforeWake, null);
    assert.equal(missing.bandBeforeWake, null);
    assert.ok(codesOf(missing).includes(SLEEP_WAKE_GAP.BAND_BEFORE_WAKE_MISSING));
    assert.equal(JSON.parse(readFileSync(sleepWakePath(t.runtimeDir), 'utf8')).bandBeforeWake, null);

    // 所有 1..6 均合法记录
    for (const band of [1, 2, 3, 4, 5, 6]) {
      recordWorldSleep({ runtimeDir: t.runtimeDir, at: 5000 + band * 100, now: 5000 + band * 100 });
      const w = recordWorldWake({
        runtimeDir: t.runtimeDir,
        at: 5000 + band * 100 + 10,
        now: 5000 + band * 100 + 11,
        wakeKind: 'natural',
        bandBeforeWake: band,
      });
      assert.equal(w.state.bandBeforeWake, band);
    }

    // 坏入参：INVALID_INPUT 且不改原文件
    const bytes = readFileSync(sleepWakePath(t.runtimeDir), 'utf8');
    recordWorldSleep({ runtimeDir: t.runtimeDir, at: 9000, now: 9001 });
    const bytesAsleep = readFileSync(sleepWakePath(t.runtimeDir), 'utf8');
    for (const bad of [0, 7, -1, 4.5, '6', true, NaN]) {
      assert.throws(
        () => recordWorldWake({
          runtimeDir: t.runtimeDir, at: 9100, now: 9101, wakeKind: 'natural', bandBeforeWake: bad,
        }),
        (error) => error?.code === 'INVALID_INPUT' && error?.stage === 'sleep-wake',
        String(bad),
      );
    }
    assert.equal(readFileSync(sleepWakePath(t.runtimeDir), 'utf8'), bytesAsleep);
    assert.ok(bytesAsleep.length > 0 && bytes.length > 0);
  } finally {
    t.cleanup();
  }
});

test('状态 bandBeforeWake 校验：1..6|null 合法；坏状态 FILE_CORRUPT 不覆盖', () => {
  const t = makeTemp();
  try {
    const state = {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'awake',
      sleeping: false,
      since: 10,
      lastSleepAt: null,
      lastWakeAt: 10,
      wakeKind: 'natural',
      bandBeforeWake: 3,
      events: [],
    };
    assert.equal(validateSleepWakeState(state).bandBeforeWake, 3);
    assert.equal(validateSleepWakeState({ ...state, bandBeforeWake: null }).bandBeforeWake, null);
    assert.equal(Object.hasOwn(validateSleepWakeState({ ...state, bandBeforeWake: undefined }), 'bandBeforeWake'), false);
    for (const bad of [0, 7, 4.5, -1, '6', true, NaN]) {
      assert.throws(
        () => validateSleepWakeState({ ...state, bandBeforeWake: bad }),
        (error) => error?.code === 'FILE_CORRUPT',
        `validate ${String(bad)}`,
      );
    }

    const file = sleepWakePath(t.runtimeDir);
    mkdirSync(dirname(file), { recursive: true });
    for (const bad of [0, 7, 4.5, -1, '6', true]) {
      const raw = { ...state, bandBeforeWake: bad };
      writeFileSync(file, `${JSON.stringify(raw)}\n`, 'utf8');
      const before = readFileSync(file, 'utf8');
      assert.throws(
        () => loadSleepWakeState({ runtimeDir: t.runtimeDir }),
        (error) => error?.code === 'FILE_CORRUPT',
        String(bad),
      );
      assert.equal(readFileSync(file, 'utf8'), before, '坏值不得被覆盖');
    }
  } finally {
    t.cleanup();
  }
});

test('awareness 使用动态惯性：inputs/reading 用计算值替换固定 0；natural<woken、band6>band4、时间衰减到 0；零写入', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir);
    const wakeAt = 50_000;
    const now = wakeAt + 600;

    const file = writeState(t.runtimeDir, {
      phase: 'awake',
      sleeping: false,
      since: wakeAt,
      lastSleepAt: wakeAt - 3600,
      lastWakeAt: wakeAt,
      pressureAt: now,
      sleepOnset: 'natural',
      wakeKind: 'woken',
      bandBeforeWake: 6,
    });
    const before = snapshotTree(t.root);

    const reading = awarenessReadingOfSleepState({
      runtimeDir: t.runtimeDir,
      now,
      subject: 0.5,
      energyAxis: 0,
    });
    assert.equal(reading.status, 'resolved');
    const expected = inertiaResidualOf({
      wakeKind: 'woken',
      bandBeforeWake: 6,
      sleepDebt: 0.4,
      energyAxis: 0,
      awakenedSeconds: 600,
    });
    assert.equal(reading.inputs.inertiaResidual, expected.value);
    assert.ok(reading.inputs.inertiaResidual > 0);
    assert.equal(reading.inputs.inertia.value, expected.value);
    assert.equal(reading.inputs.inertia.factors.bandBefore, SLEEP_INERTIA_BASELINE.bandBeforeFactor[6]);
    assert.equal(reading.inputs.inertia.source, 'CONSTRUCTED_BASELINE');
    assert.equal(reading.inputs.bandBeforeWake, 6);
    assert.equal(reading.reading.value.parts.inertiaResidual, expected.value);
    assert.ok(codesOf(reading).includes(AWARENESS_READING_GAP.INERTIA_CONSTRUCTED));
    assert.equal(codesOf(reading).includes(AWARENESS_READING_GAP.INERTIA_NOT_FROM_MODEL), false);
    assert.match(
      reading.gaps.find((gap) => gap.code === AWARENESS_READING_GAP.INERTIA_CONSTRUCTED).message,
      /CONSTRUCTED_BASELINE/u,
    );
    assert.equal(existsSync(join(t.runtimeDir, 'memory.json')), false, '不写记忆档案');
    assert.deepEqual(snapshotTree(t.root), before, '只读读数不得写盘/改 mtime');

    // natural 比 woken 轻（连续数更高）
    writeState(t.runtimeDir, {
      phase: 'awake',
      sleeping: false,
      since: wakeAt,
      lastSleepAt: wakeAt - 3600,
      lastWakeAt: wakeAt,
      pressureAt: now,
      sleepOnset: 'natural',
      wakeKind: 'natural',
      bandBeforeWake: 6,
    });
    const natural = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now, subject: 0.5, energyAxis: 0 });
    assert.ok(natural.inputs.inertiaResidual < reading.inputs.inertiaResidual);
    assert.ok(natural.reading.value.continuous > reading.reading.value.continuous);

    // band6 比 band4 重
    writeState(t.runtimeDir, {
      phase: 'awake',
      sleeping: false,
      since: wakeAt,
      lastSleepAt: wakeAt - 3600,
      lastWakeAt: wakeAt,
      pressureAt: now,
      sleepOnset: 'natural',
      wakeKind: 'woken',
      bandBeforeWake: 4,
    });
    const band4 = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now, subject: 0.5, energyAxis: 0 });
    assert.ok(band4.inputs.inertiaResidual < reading.inputs.inertiaResidual);
    assert.ok(band4.reading.value.continuous > reading.reading.value.continuous);

    // 时间衰减到 0：到 horizon 恰为 0 仍标 INERTIA_CONSTRUCTED（不是 fallback 0）
    writeState(t.runtimeDir, {
      phase: 'awake',
      sleeping: false,
      since: wakeAt,
      lastSleepAt: wakeAt - 3600,
      lastWakeAt: wakeAt,
      pressureAt: wakeAt + 1800,
      sleepOnset: 'natural',
      wakeKind: 'woken',
      bandBeforeWake: 6,
    });
    const horizon = awarenessReadingOfSleepState({
      runtimeDir: t.runtimeDir,
      now: wakeAt + 1800,
      subject: 0.5,
      energyAxis: 0,
    });
    assert.equal(horizon.inputs.inertiaResidual, 0);
    assert.equal(horizon.inputs.inertia.value, 0);
    assert.ok(codesOf(horizon).includes(AWARENESS_READING_GAP.INERTIA_CONSTRUCTED));
    assert.equal(codesOf(horizon).includes(AWARENESS_READING_GAP.INERTIA_NOT_FROM_MODEL), false);

    // 缺 bandBeforeWake：仍计算，档位因子中性 1 + gap
    writeState(t.runtimeDir, {
      phase: 'awake',
      sleeping: false,
      since: wakeAt,
      lastSleepAt: wakeAt - 3600,
      lastWakeAt: wakeAt,
      pressureAt: now,
      sleepOnset: 'natural',
      wakeKind: 'woken',
      bandBeforeWake: undefined,
    });
    const noBand = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now, subject: 0.5, energyAxis: 0 });
    assert.ok(noBand.inputs.inertiaResidual > 0);
    assert.equal(noBand.inputs.inertia.factors.bandBefore, 1);
    assert.ok(codesOf(noBand).includes(AWARENESS_READING_GAP.BAND_BEFORE_WAKE_MISSING));
    assert.equal(noBand.inputs.bandBeforeWake, null);

    // 缺 wakeKind：保持 0 + INERTIA_NOT_FROM_MODEL，不冒充已算
    writeState(t.runtimeDir, {
      phase: 'awake',
      sleeping: false,
      since: wakeAt,
      lastSleepAt: wakeAt - 3600,
      lastWakeAt: wakeAt,
      pressureAt: now,
      sleepOnset: 'natural',
      wakeKind: null,
      bandBeforeWake: 6,
    });
    const noWakeKind = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now, subject: 0.5, energyAxis: 0 });
    assert.equal(noWakeKind.inputs.inertiaResidual, 0);
    assert.equal(noWakeKind.inputs.inertia, null);
    assert.ok(codesOf(noWakeKind).includes(AWARENESS_READING_GAP.INERTIA_NOT_FROM_MODEL));
    assert.equal(codesOf(noWakeKind).includes(AWARENESS_READING_GAP.INERTIA_CONSTRUCTED), false);

    // asleep：无醒来后惯性锚点 ⇒ 0 + INERTIA_NOT_FROM_MODEL
    writeState(t.runtimeDir, {
      phase: 'asleep',
      sleeping: true,
      since: wakeAt,
      lastSleepAt: wakeAt,
      lastWakeAt: wakeAt - 3600,
      pressureAt: now,
      sleepOnset: 'natural',
      wakeKind: 'woken',
      bandBeforeWake: 6,
    });
    const asleep = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now, subject: 0.5, energyAxis: 0 });
    assert.equal(asleep.inputs.inertiaResidual, 0);
    assert.equal(asleep.inputs.inertia, null);
    assert.ok(codesOf(asleep).includes(AWARENESS_READING_GAP.INERTIA_NOT_FROM_MODEL));
    assert.equal(existsSync(join(t.runtimeDir, 'memory.json')), false, '不写记忆档案');
    assert.equal(existsSync(file), true);
  } finally {
    t.cleanup();
  }
});
