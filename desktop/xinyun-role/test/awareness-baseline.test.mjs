/**
 * test/awareness-baseline.test.mjs —— P2c 明示构造共享基线 ＋ 精力纯缩放 ＋ sleep-wake 只读觉醒度读数
 *
 * 全程 fake 临时 runtimeDir（tmpdir），不读写真实档案、不调模型、不改真实 DSH。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

import {
  AWARENESS_BASELINE,
  AWARENESS_BASELINE_NOTICE,
  AWARENESS_BASELINE_SOURCE,
  AWARENESS_ENERGY_SCALING,
  CONSTRUCTED_AWARENESS_BASELINE,
  awarenessConfigForEnergy,
} from '../lib/awareness-baseline.js';
import {
  AWARENESS_READING_SCHEMA,
  SLEEP_PHASE,
  awarenessReadingOfSleepState,
  loadSleepWakeState,
  markDrowsy,
  recordWorldSleep,
  recordWorldWake,
  requestSleep,
  settleWaking,
  sleepWakePath,
} from '../lib/sleep-wake.js';

function makeTemp(prefix = 'xinyun-awareness-baseline-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const runtimeDir = join(root, 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  return { root, runtimeDir, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/** 写入满足 P2d 输入的最小只读夹具：24 槽均匀用户样本（share=maxShare ⇒ subject 恒 0.2）＋ P6/P7 轴值。 */
function writeAwarenessInputs(t, options = {}) {
  const samples = options.samples ?? Array.from({ length: 24 }, (_, hour) => hour * 3600);
  writeFileSync(
    join(t.runtimeDir, 'chat-log.json'),
    `${JSON.stringify({ schema: 'chat-log/v1', lines: samples.map((at) => ({ at, who: 'user', text: '在' })) })}\n`,
    'utf8',
  );
  if (options.snapshot !== false) {
    const axisValues = options.axisValues ?? { P6: options.P6 ?? 0, P7: options.P7 ?? 0 };
    writeFileSync(
      join(t.runtimeDir, 'snapshot.json'),
      `${JSON.stringify({ schema: 'snapshot/1', initParams: { version: 'init-params/v1', at: 1, classId: 'c', axisValues } })}\n`,
      'utf8',
    );
  }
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

test('构造共享基线：来源声明/冻结/数值与旧仪器量尺一致，不自造 per-character 参数', () => {
  assert.equal(AWARENESS_BASELINE_SOURCE, 'CONSTRUCTED_BASELINE');
  assert.equal(AWARENESS_BASELINE.source, 'CONSTRUCTED_BASELINE');
  assert.equal(AWARENESS_BASELINE.constructed, true);
  assert.equal(AWARENESS_BASELINE_NOTICE.includes('不是所有者真值'), true);
  assert.equal(AWARENESS_BASELINE.notice, AWARENESS_BASELINE_NOTICE);
  assert.equal(CONSTRUCTED_AWARENESS_BASELINE, AWARENESS_BASELINE);

  assert.deepEqual(AWARENESS_BASELINE.cuts, [0.2, 0.4, 0.6, 0.8, 1.0]);
  assert.deepEqual(AWARENESS_BASELINE.bounds, { floor: 0, ceiling: 1.2 });
  assert.deepEqual(AWARENESS_BASELINE.guards, { awakeLimitSeconds: 16 * 3600, sleepEnoughSeconds: 8 * 3600 });
  assert.deepEqual(AWARENESS_BASELINE.inertia, {
    shape: 'linear', initialResidual: 0.35, horizonSeconds: 1800, rateSeconds: 600, awakenedSeconds: 0,
  });
  assert.deepEqual(AWARENESS_BASELINE.wakeEnergyThresholds, { 4: 0.35, 5: 0.65, 6: 1.0 });
  assert.deepEqual(AWARENESS_BASELINE.data, {
    subject: 0.5, offsets: { weather: 0, emotion: 0, creedConflict: 0 }, inertiaResidual: 0,
  });

  // 深冻结：顶层与嵌套都不可改
  assert.equal(Object.isFrozen(AWARENESS_BASELINE), true);
  for (const key of ['cuts', 'bounds', 'guards', 'inertia', 'wakeEnergyThresholds', 'data']) {
    assert.equal(Object.isFrozen(AWARENESS_BASELINE[key]), true, `${key} 应冻结`);
  }
  assert.equal(Object.isFrozen(AWARENESS_BASELINE.data.offsets), true);
  assert.throws(() => { AWARENESS_BASELINE.guards.awakeLimitSeconds = 1; }, TypeError);
  assert.equal(AWARENESS_BASELINE.guards.awakeLimitSeconds, 16 * 3600);
});

test('awarenessConfigForEnergy：缺省=中性 1；e=axis/100 只缩放 guards/inertia 共享基线并 clamp 为正', () => {
  const neutral = awarenessConfigForEnergy();
  assert.equal(neutral.source, 'CONSTRUCTED_BASELINE');
  assert.equal(neutral.constructed, true);
  assert.equal(neutral.energyAxis, 0);
  assert.equal(neutral.normalizedEnergy, 0);
  assert.deepEqual(neutral.guards, AWARENESS_BASELINE.guards);
  assert.deepEqual(neutral.inertia, AWARENESS_BASELINE.inertia);
  assert.deepEqual(neutral.cuts, AWARENESS_BASELINE.cuts);
  assert.deepEqual(neutral.bounds, AWARENESS_BASELINE.bounds);
  assert.deepEqual(neutral.wakeEnergyThresholds, AWARENESS_BASELINE.wakeEnergyThresholds);
  assert.deepEqual(awarenessConfigForEnergy({}), neutral);
  assert.deepEqual(awarenessConfigForEnergy({ energyAxis: null }), neutral);
  assert.deepEqual(awarenessConfigForEnergy({ energyAxis: 0 }), neutral);

  const high = awarenessConfigForEnergy({ energyAxis: 100 });
  assert.equal(high.energyAxis, 100);
  assert.equal(high.normalizedEnergy, 1);
  assert.equal(high.guards.awakeLimitSeconds, 16 * 3600 * 1.25);
  assert.equal(high.guards.sleepEnoughSeconds, 8 * 3600 * 0.85);
  assert.equal(high.inertia.initialResidual, 0.35 * 0.75);
  assert.equal(high.inertia.horizonSeconds, 1800);
  assert.equal(high.inertia.rateSeconds, 600);
  assert.equal(high.inertia.shape, 'linear');
  assert.equal(high.inertia.awakenedSeconds, 0);

  const low = awarenessConfigForEnergy({ energyAxis: -100 });
  assert.equal(low.normalizedEnergy, -1);
  assert.equal(low.guards.awakeLimitSeconds, 16 * 3600 * 0.75);
  assert.equal(low.guards.sleepEnoughSeconds, 8 * 3600 * 1.15);
  assert.equal(low.inertia.initialResidual, 0.35 * 1.25);

  // 中间值与单调方向：高精力更能撑/需要更少睡眠/醒后惯性更小
  const mid = awarenessConfigForEnergy({ energyAxis: 40 });
  assert.equal(mid.normalizedEnergy, 0.4);
  assert.equal(mid.guards.awakeLimitSeconds, 16 * 3600 * (1 + 0.25 * 0.4));
  assert.equal(mid.guards.sleepEnoughSeconds, 8 * 3600 * (1 - 0.15 * 0.4));
  assert.equal(mid.inertia.initialResidual, 0.35 * (1 - 0.25 * 0.4));
  assert.ok(low.guards.awakeLimitSeconds < neutral.guards.awakeLimitSeconds);
  assert.ok(neutral.guards.awakeLimitSeconds < high.guards.awakeLimitSeconds);
  assert.ok(high.guards.sleepEnoughSeconds < neutral.guards.sleepEnoughSeconds);
  assert.ok(high.inertia.initialResidual < neutral.inertia.initialResidual);

  // 合法正数 clamp（缩放系数为构造明示值）
  assert.equal(AWARENESS_ENERGY_SCALING.minPositive > 0, true);
  for (const axis of [-100, -37, 0, 37, 100]) {
    const cfg = awarenessConfigForEnergy({ energyAxis: axis });
    assert.ok(cfg.guards.awakeLimitSeconds > 0);
    assert.ok(cfg.guards.sleepEnoughSeconds > 0);
    assert.ok(cfg.inertia.initialResidual > 0);
    assert.equal(Object.isFrozen(cfg), true);
    assert.equal(Object.isFrozen(cfg.guards), true);
    assert.equal(Object.isFrozen(cfg.inertia), true);
  }

  // 不改基线/入参；非法 axis 结构化抛 INVALID_INPUT
  assert.throws(() => awarenessConfigForEnergy({ energyAxis: 101 }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => awarenessConfigForEnergy({ energyAxis: -101 }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => awarenessConfigForEnergy({ energyAxis: Number.NaN }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => awarenessConfigForEnergy({ energyAxis: '50' }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => awarenessConfigForEnergy(null), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => awarenessConfigForEnergy([]), (error) => error?.code === 'INVALID_INPUT');

  // 纯函数源码面：不读盘/不写盘/不读时钟/随机/模型
  const source = readFileSync(new URL('../lib/awareness-baseline.js', import.meta.url), 'utf8');
  for (const forbidden of ['node:fs', 'readFileSync', 'writeFileSync', 'Date.now', 'Math.random', 'createDshLlmPort']) {
    assert.equal(source.includes(forbidden), false, `awareness-baseline.js 不应含 ${forbidden}`);
  }
  assert.match(source, /CONSTRUCTED_BASELINE/u);
  assert.match(source, /不是所有者真值/u);
});

test('sleep-wake 时间戳 → 连续清醒/睡眠秒数（awake/drowsy/waking/asleep；四相位仍保留不宣称投影）', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t);
    // asleep：now - lastSleepAt
    recordWorldSleep({ runtimeDir: t.runtimeDir, at: 100000, now: 100000 });
    const sleeping = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 100000 + 3600, localHour: 14.5 });
    assert.equal(sleeping.schema, AWARENESS_READING_SCHEMA);
    assert.equal(sleeping.status, 'resolved');
    assert.equal(sleeping.inputs.stateStatus, 'ok');
    assert.equal(sleeping.inputs.phase, SLEEP_PHASE.ASLEEP);
    assert.equal(sleeping.inputs.sleepStreakSeconds, 3600);
    assert.equal(sleeping.inputs.awakeStreakSeconds, 0);
    assert.equal(sleeping.reading.status, 'resolved');
    assert.ok(Math.abs(sleeping.inputs.subject - 0.56) < 1e-12, '宽弱先验 14.5 点 subject=0.56（不再用 chat-log 分布）');
    assert.equal(sleeping.inputs.subjectSource, 'circadian');
    assert.ok(Math.abs(sleeping.reading.value.continuous - 0.56) < 1e-12);
    assert.equal(sleeping.reading.value.band, 4, 'P3e： asleep 构造初始 wakeBand=4 作为当前有效档位');
    assert.equal(sleeping.inputs.computedBand, 3, '旧公式仍算出 3 并保留');
    assert.equal(sleeping.inputs.effectiveBand, 4);
    assert.equal(sleeping.inputs.wakeBand, 4);
    assert.equal(sleeping.reading.value.forced, null);

    // asleep 达 8h 睡眠保底 ⇒ 强制清醒档 1
    const sleepEnough = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 100000 + 8 * 3600, localHour: 14.5 });
    assert.equal(sleepEnough.status, 'resolved');
    assert.equal(sleepEnough.inputs.sleepStreakSeconds, 8 * 3600);
    assert.equal(sleepEnough.reading.value.forced, 'awake');
    assert.equal(sleepEnough.reading.value.band, 1);
    assert.equal(sleepEnough.reading.value.continuous, 0.2, '强制清醒分支沿用旧口径下界 0.2（非 subject）');

    // world.wake ⇒ waking：lastWakeAt 起算连续清醒，sleepStreak=0
    recordWorldWake({ runtimeDir: t.runtimeDir, at: 140000, now: 140000 });
    const waking = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 140000 + 600, localHour: 14.5 });
    assert.equal(waking.inputs.phase, SLEEP_PHASE.WAKING);
    assert.equal(waking.inputs.awakeStreakSeconds, 600);
    assert.equal(waking.inputs.sleepStreakSeconds, 0);

    // settleWaking ⇒ awake：仍从 lastWakeAt 起算
    settleWaking({ runtimeDir: t.runtimeDir, at: 141000, now: 141000 });
    const awake = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 140000 + 1800, localHour: 14.5 });
    assert.equal(awake.inputs.phase, SLEEP_PHASE.AWAKE);
    assert.equal(awake.inputs.awakeStreakSeconds, 1800);
    assert.equal(awake.inputs.sleepStreakSeconds, 0);

    // markDrowsy ⇒ drowsy：仍从 lastWakeAt 起算
    markDrowsy({ runtimeDir: t.runtimeDir, at: 142000, now: 142000 });
    const drowsy = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 140000 + 3600, localHour: 14.5 });
    assert.equal(drowsy.inputs.phase, SLEEP_PHASE.DROWSY);
    assert.equal(drowsy.inputs.awakeStreakSeconds, 3600);
    assert.equal(drowsy.inputs.sleepStreakSeconds, 0);

    // 清醒达 16h 保底 ⇒ 强制入睡档 6
    const awakeLimit = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 140000 + 16 * 3600, localHour: 14.5 });
    assert.equal(awakeLimit.status, 'resolved');
    assert.equal(awakeLimit.inputs.awakeStreakSeconds, 16 * 3600);
    assert.equal(awakeLimit.reading.value.forced, 'sleep');
    assert.equal(awakeLimit.reading.value.band, 6);

    // 精力缩放只喂纯函数：高精力 awakeLimit 16h→20h（清醒 18h 时强睡解除）
    const highEnergy = awarenessReadingOfSleepState({
      runtimeDir: t.runtimeDir, now: 140000 + 18 * 3600, energyAxis: 100, localHour: 14.5,
    });
    assert.equal(highEnergy.inputs.configSource, 'CONSTRUCTED_BASELINE');
    assert.equal(highEnergy.inputs.energyAxis, 100);
    assert.equal(highEnergy.reading.value.forced, null);
    const neutralAt18h = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 140000 + 18 * 3600, localHour: 14.5 });
    assert.equal(neutralAt18h.reading.value.forced, 'sleep');

    // 显式 config 优先（configSource:'explicit'）；但其固定 guards 不再当真实 guard（动态 guard 未达阈值 ⇒ 不强制）
    const explicit = awarenessReadingOfSleepState({
      runtimeDir: t.runtimeDir,
      now: 140000 + 6000,
      localHour: 14.5,
      config: { cuts: [0.2, 0.4, 0.6, 0.8, 1.0], bounds: { floor: 0, ceiling: 1.2 }, guards: { awakeLimitSeconds: 50, sleepEnoughSeconds: 50 } },
    });
    assert.equal(explicit.inputs.configSource, 'explicit');
    assert.equal(explicit.inputs.energyAxis, 0);
    assert.equal(explicit.reading.value.forced, null);
    assert.equal(explicit.reading.value.band, 3);
    assert.equal(explicit.inputs.dynamicGuards.forcedSleep, false);
    assert.equal(explicit.inputs.dynamicGuards.forcedAwake, false);

    // now 早于 pressureAt ⇒ 负 elapsed 不猜，undetermined + gap（旧连续量仍钳 0 可见）
    const before = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1, localHour: 14.5 });
    assert.equal(before.status, 'undetermined');
    assert.match(before.reason, /pressureAt/u);
    assert.ok(before.gaps.some((gap) => gap.code === 'PRESSURE_AT_AFTER_NOW'));
    assert.equal(before.inputs.awakeStreakSeconds, 0);
    assert.equal(before.inputs.sleepStreakSeconds, 0);
  } finally {
    t.cleanup();
  }
});

test('gap 明示：subject 由 circadian 宽弱先验、weather/emotion 构造 offsets、信条/惯性仍缺、P7 已接只缩放天气', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t);
    requestSleep({ runtimeDir: t.runtimeDir, at: 50000, now: 50000 });
    const reading = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000 + 10, localHour: 2.5 });
    assert.equal(reading.status, 'resolved');
    assert.ok(Math.abs(reading.inputs.subject - 0.74) < 1e-12, '宽弱先验中心 2.5 点 subject=0.74');
    assert.equal(reading.inputs.subjectSource, 'circadian');
    assert.equal(reading.inputs.subjectPriorApplied, true);
    assert.deepEqual(reading.inputs.offsets, { weather: 0, emotion: 0, creedConflict: 0 });
    assert.equal(reading.inputs.offsetsParts.weather.scale, 1);
    assert.equal(reading.inputs.offsetsParts.weather.envSensitivityAxis, 0);
    assert.equal(reading.inputs.offsetsParts.creedConflict.wired, false);
    assert.equal(reading.inputs.inertiaResidual, 0);
    assert.equal(reading.inputs.axisValues.P6, 0);
    assert.equal(reading.inputs.axisValues.P7, 0);
    assert.deepEqual(reading.gaps.map((gap) => gap.code), [
      'CIRCADIAN_PRIOR_CONSTRUCTED',
      'OFFSETS_CONSTRUCTED',
      'CREED_OFFSET_NOT_WIRED',
      'WEATHER_INPUT_MISSING',
      'EMOTION_INPUT_MISSING',
      'ENV_SENSITIVITY_SCALED',
      'EMOTION_INPUT_GAP',
      'WAKE_KIND_MISSING',
      'WAKE_ENERGY_MISSING',
      'SLEEP_GUARDS_CONSTRUCTED',
      'INERTIA_NOT_FROM_MODEL',
    ]);
    assert.ok(reading.gaps.every((gap) => typeof gap.message === 'string' && gap.message.length > 0));
    const text = reading.gaps.map((gap) => gap.message).join('\n');
    assert.match(text, /CONSTRUCTED_BASELINE/u);
    assert.match(text, /不是所有者真值/u);
    assert.match(text, /宽弱先验/u);
    assert.match(text, /weather\/emotion/u);
    assert.match(text, /CONSTRUCTED_OFFSET_MAPPING/u);
    assert.match(text, /信条冲突 provider 尚未接入/u);
    // 用户在场分布降为独立观测（保留在 inputs.userPresence，不再驱动 subject）
    assert.equal(reading.inputs.userPresence.status, 'ok');
    assert.match(reading.inputs.userPresence.notice, /独立观测/u);
    assert.equal(reading.inputs.userPresence.gaps.some((gap) => gap.code === 'SUBJECT_MAPPING_CONSTRUCTED'), true);
    assert.equal(reading.inputs.sleepOnset, 'request');
    assert.equal(reading.inputs.wakeKind, null);
    assert.equal(reading.inputs.dynamicGuards.source, 'CONSTRUCTED_BASELINE');
    assert.equal(reading.inputs.dynamicGuards.constructed, true);
  } finally {
    t.cleanup();
  }
});

test('undetermined：缺状态文件/缺锚点时刻透传旧 undetermined；坏文件/坏形状抛结构化 FILE_CORRUPT', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t);
    // 缺文件 ⇒ 不造状态、不写盘，返回 undetermined（原因点名缺的压力/债状态字段）
    const missing = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 123456 });
    assert.equal(missing.status, 'undetermined');
    assert.equal(missing.reading, undefined);
    assert.equal(missing.inputs.stateStatus, 'missing');
    assert.equal(missing.inputs.awakeStreakSeconds, null);
    assert.match(missing.reason, /sleepPressure/u);
    assert.match(missing.reason, /sleepDebt/u);
    assert.match(missing.reason, /pressureAt/u);
    assert.deepEqual(missing.gaps.map((gap) => gap.code), [
      'CIRCADIAN_PRIOR_CONSTRUCTED',
      'OFFSETS_CONSTRUCTED',
      'CREED_OFFSET_NOT_WIRED',
      'WEATHER_INPUT_MISSING',
      'EMOTION_INPUT_MISSING',
      'ENV_SENSITIVITY_SCALED',
      'EMOTION_INPUT_GAP',
      'SLEEP_PRESSURE_MISSING',
      'SLEEP_DEBT_MISSING',
      'PRESSURE_AT_MISSING',
      'SLEEP_ONSET_MISSING',
      'WAKE_KIND_MISSING',
      'WAKE_ENERGY_MISSING',
      'INERTIA_NOT_FROM_MODEL',
    ]);
    assert.equal(existsSync(sleepWakePath(t.runtimeDir)), false, '缺文件读数不得创建状态文件');
    assert.equal(existsSync(join(t.runtimeDir, 'xinyun')), false, '缺文件读数不得创建 xinyun 目录');

    // 已有文件但 asleep 缺 lastSleepAt ⇒ 透传 undetermined（不补 0）
    const file = sleepWakePath(t.runtimeDir);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({
      schema: 'xinyun-sleep-wake/v1',
      version: 1,
      phase: 'asleep',
      sleeping: true,
      since: 100,
      lastSleepAt: null,
      lastWakeAt: null,
      sleepPressure: 0.5,
      sleepDebt: 0,
      pressureAt: 100,
      sleepOnset: 'request',
      wakeKind: null,
      events: [],
    })}\n`, 'utf8');
    const noAnchor = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1000 });
    assert.equal(noAnchor.status, 'undetermined');
    assert.match(noAnchor.reason, /sleepStreakSeconds/u);
    assert.deepEqual(noAnchor.gaps.map((gap) => gap.code), [
      'CIRCADIAN_PRIOR_CONSTRUCTED',
      'OFFSETS_CONSTRUCTED',
      'CREED_OFFSET_NOT_WIRED',
      'WEATHER_INPUT_MISSING',
      'EMOTION_INPUT_MISSING',
      'ENV_SENSITIVITY_SCALED',
      'EMOTION_INPUT_GAP',
      'WAKE_KIND_MISSING',
      'WAKE_ENERGY_MISSING',
      'SLEEP_GUARDS_CONSTRUCTED',
      'INERTIA_NOT_FROM_MODEL',
    ]);

    // 坏 JSON ⇒ 结构化 FILE_CORRUPT，不覆盖
    writeFileSync(file, '{not json', 'utf8');
    assert.throws(
      () => awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1000 }),
      (error) => error?.code === 'FILE_CORRUPT' && error?.stage === 'sleep-wake' && !error.message.includes(t.runtimeDir),
    );
    assert.equal(readFileSync(file, 'utf8'), '{not json');

    // 坏形状（phase 与 sleeping 不一致）⇒ FILE_CORRUPT
    writeFileSync(file, JSON.stringify({
      schema: 'xinyun-sleep-wake/v1', version: 1, phase: 'awake', sleeping: true,
      since: null, lastSleepAt: null, lastWakeAt: null, events: [],
    }), 'utf8');
    assert.throws(
      () => awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1000 }),
      (error) => error?.code === 'FILE_CORRUPT' && !error.message.includes(t.runtimeDir),
    );

    // 参数非法 ⇒ INVALID_INPUT
    assert.throws(() => awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir }), (error) => error?.code === 'INVALID_INPUT');
    assert.throws(() => awarenessReadingOfSleepState({ runtimeDir: '', now: 1 }), (error) => error?.code === 'INVALID_INPUT');
    assert.throws(() => awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: -1 }), (error) => error?.code === 'INVALID_INPUT');
    assert.throws(() => awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1, energyAxis: 999 }), (error) => error?.code === 'INVALID_INPUT');
  } finally {
    t.cleanup();
  }
});

test('零写入/不改相位：多次只读计算后文件树、字节与 mtime 完全不变', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t);
    recordWorldSleep({ runtimeDir: t.runtimeDir, at: 200000, now: 200000 });
    const before = snapshotTree(t.root);
    const stateBefore = loadSleepWakeState({ runtimeDir: t.runtimeDir });

    for (const now of [200000, 203600, 200000 + 8 * 3600, 200000 + 16 * 3600]) {
      const out = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now, energyAxis: 50 });
      assert.ok(out.status === 'resolved' || out.status === 'undetermined');
    }
    assert.deepEqual(snapshotTree(t.root), before, '只读读数不得写盘或改 mtime');
    const stateAfter = loadSleepWakeState({ runtimeDir: t.runtimeDir });
    assert.deepEqual(stateAfter, stateBefore, '只读读数不得改变 phase/sleeping/state');
    assert.equal(stateAfter.state.phase, SLEEP_PHASE.ASLEEP);
    assert.equal(stateAfter.state.sleeping, true);

    // 源码面：读数函数所在文件不新增写口/不读第二状态文件
    const source = readFileSync(new URL('../lib/sleep-wake.js', import.meta.url), 'utf8');
    const start = source.indexOf('export function awarenessReadingOfSleepState');
    assert.ok(start > 0);
    const end = source.indexOf('export function recordWorldSleep', start);
    const body = source.slice(start, end);
    for (const forbidden of ['writeJsonAtomic', 'writeFileSync', 'writeSleepWakeState', 'recordWorldSleep(', 'requestSleep(']) {
      assert.equal(body.includes(forbidden), false, `awarenessReadingOfSleepState 不应含 ${forbidden}`);
    }
    assert.match(body, /loadSleepWakeState/u);
    assert.match(body, /computeAwarenessReading/u);
    assert.match(body, /awarenessConfigForEnergy/u);
  } finally {
    t.cleanup();
  }
});
