/**
 * test/circadian.test.mjs —— P2j 昼夜节律（C 层，明示构造宽弱先验）＋ awareness 改用 circadian subject
 *
 * 全程 fake 临时 runtimeDir（tmpdir）或纯函数；不读写真实档案、不调模型、不写盘、不新增 timer。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

import {
  CIRCADIAN_BASELINE,
  CIRCADIAN_GAP,
  CIRCADIAN_NOTICE,
  CIRCADIAN_SOURCE,
  CONSTRUCTED_CIRCADIAN_BASELINE,
  circadianSleepPropensityOf,
  circadianStateFromSamples,
  updateCircadianState,
} from '../lib/circadian.js';
import {
  AWARENESS_READING_GAP,
  SLEEP_PHASE,
  awarenessReadingOfSleepState,
  loadSleepWakeState,
  recordWorldSleep,
  recordWorldWake,
  requestSleep,
  sleepWakePath,
} from '../lib/sleep-wake.js';

const DAY = 86_400;
const epochAtUtcHour = (day, hour) => day * DAY + hour * 3600;

function makeTemp(prefix = 'xinyun-circadian-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const runtimeDir = join(root, 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  return { root, runtimeDir, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function writeState(runtimeDir, overrides = {}) {
  const file = sleepWakePath(runtimeDir);
  mkdirSync(dirname(file), { recursive: true });
  const state = {
    schema: 'xinyun-sleep-wake/v1',
    version: 1,
    phase: 'awake',
    sleeping: false,
    since: 1600,
    lastSleepAt: null,
    lastWakeAt: 1600,
    sleepPressure: 0.5,
    sleepDebt: 0,
    pressureAt: 1600,
    sleepOnset: 'natural',
    wakeKind: 'natural',
    bandBeforeWake: null,
    wakeEnergy: 0,
    wakeBand: null,
    events: [],
    ...overrides,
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

test('CIRCADIAN_BASELINE：明示构造宽弱先验、中心 2.5 只是可替换构造中心（非硬作息/非 owner 真值）、强度低、阈值明示', () => {
  assert.equal(CIRCADIAN_SOURCE, 'CONSTRUCTED_BASELINE');
  assert.equal(CIRCADIAN_BASELINE.source, 'CONSTRUCTED_BASELINE');
  assert.equal(CIRCADIAN_BASELINE.constructed, true);
  assert.equal(CONSTRUCTED_CIRCADIAN_BASELINE, CIRCADIAN_BASELINE);
  assert.equal(CIRCADIAN_BASELINE.notice, CIRCADIAN_NOTICE);
  assert.match(CIRCADIAN_NOTICE, /不是所有者真值/u);
  assert.match(CIRCADIAN_NOTICE, /可替换/u);
  assert.match(CIRCADIAN_NOTICE, /不是硬性作息/u);
  assert.equal(CIRCADIAN_BASELINE.sleepCenterHour, 2.5);
  assert.ok(CIRCADIAN_BASELINE.strength <= 0.25, '初始 strength 低（宽弱先验）');
  assert.ok(CIRCADIAN_BASELINE.minSamples >= 1);
  assert.equal(CIRCADIAN_BASELINE.minSamples, 6);
  assert.ok(CIRCADIAN_BASELINE.subject.base === 0.2 && CIRCADIAN_BASELINE.subject.max === 1.1);
  assert.equal(Object.isFrozen(CIRCADIAN_BASELINE), true);
  assert.equal(Object.isFrozen(CIRCADIAN_BASELINE.propensity), true);
  assert.equal(Object.isFrozen(CIRCADIAN_BASELINE.subject), true);
  assert.throws(() => { CIRCADIAN_BASELINE.sleepCenterHour = 0; }, TypeError);
});

test('circadianSleepPropensityOf：缺 state 用宽弱先验（propensity 0..1、subject 0.2+0.9p、不 undetermined）；中心/强度与样本混合', () => {
  // 宽弱先验：中心 2.5 最高、对侧 14.5 最低，但变化幅度小（0.4..0.6）
  const atCenter = circadianSleepPropensityOf({ now: epochAtUtcHour(0, 2.5), timezone: 'UTC' });
  const atOpposite = circadianSleepPropensityOf({ now: epochAtUtcHour(0, 14.5), timezone: 'UTC' });
  assert.ok(Math.abs(atCenter.propensity - 0.6) < 1e-12);
  assert.ok(Math.abs(atOpposite.propensity - 0.4) < 1e-12);
  assert.ok(Math.abs(atCenter.subject - (0.2 + 0.9 * atCenter.propensity)) < 1e-12);
  assert.ok(Math.abs(atCenter.subject - 0.74) < 1e-12);
  assert.ok(Math.abs(atOpposite.subject - 0.56) < 1e-12);
  assert.ok(atCenter.propensity >= 0 && atCenter.propensity <= 1);
  assert.ok(atCenter.subject >= 0.2 && atCenter.subject <= 1.1);
  assert.equal(atCenter.priorApplied, true);
  assert.equal(atCenter.source, 'CONSTRUCTED_BASELINE');
  assert.equal(atCenter.constructed, true);
  assert.deepEqual(atCenter.gaps.map((gap) => gap.code), [CIRCADIAN_GAP.PRIOR_CONSTRUCTED]);
  assert.match(atCenter.gaps[0].message, /宽弱先验|可替换/u);
  assert.equal(atCenter.inputs.localHour, 2.5);
  assert.equal(atCenter.inputs.sleepCenterHour, 2.5);
  assert.equal(atCenter.inputs.strength, 0.2);
  assert.equal(atCenter.inputs.stateSource, 'prior');

  // 有统计状态：中心 10、强度 1、样本够阈值 ⇒ 10 点 propensity=1 subject=1.1，22 点 propensity=0 subject=0.2
  const stats = { sleepCenterHour: 10, strength: 1, sampleCount: 6 };
  const fullHigh = circadianSleepPropensityOf({ localHour: 10, state: stats });
  assert.ok(Math.abs(fullHigh.propensity - 1) < 1e-12);
  assert.ok(Math.abs(fullHigh.subject - 1.1) < 1e-12);
  assert.equal(fullHigh.priorApplied, false);
  assert.deepEqual(fullHigh.gaps, []);
  const fullLow = circadianSleepPropensityOf({ localHour: 22, state: stats });
  assert.ok(Math.abs(fullLow.propensity - 0) < 1e-12);
  assert.ok(Math.abs(fullLow.subject - 0.2) < 1e-12);

  // 中心/强度中间：中心 3.5 strength 0.5 localHour 3.5 ⇒ p=0.75；localHour 15.5 ⇒ p=0.25
  const mid = circadianSleepPropensityOf({
    localHour: 3.5, state: { sleepCenterHour: 3.5, strength: 0.5, sampleCount: 6 },
  });
  assert.ok(Math.abs(mid.propensity - 0.75) < 1e-12);
  const midOpp = circadianSleepPropensityOf({
    localHour: 15.5, state: { sleepCenterHour: 3.5, strength: 0.5, sampleCount: 6 },
  });
  assert.ok(Math.abs(midOpp.propensity - 0.25) < 1e-12);

  // 样本不足阈值：与宽弱先验按权重混合（不漂移成满强度），标 PRIOR_CONSTRUCTED
  const fewSamples = circadianSleepPropensityOf({
    localHour: 10, state: { sleepCenterHour: 10, strength: 1, sampleCount: 1 },
  });
  assert.equal(fewSamples.priorApplied, true);
  assert.ok(fewSamples.strength < 1 && fewSamples.strength > 0.2);
  assert.ok(fewSamples.propensity < 1);
  assert.ok(fewSamples.gaps.some((gap) => gap.code === CIRCADIAN_GAP.PRIOR_CONSTRUCTED));

  // 部分状态缺字段：缺项用先验补 + STATE_PARTIAL gap，不猜
  const partial = circadianSleepPropensityOf({ localHour: 2.5, state: { strength: 0.5 } });
  assert.equal(partial.sleepCenterHour, 2.5);
  assert.equal(partial.strength, 0.5);
  assert.ok(partial.gaps.some((gap) => gap.code === CIRCADIAN_GAP.STATE_PARTIAL));

  // 自定义 prior（可替换构造中心，不是硬编码）
  const customPrior = circadianSleepPropensityOf({ localHour: 12, prior: { sleepCenterHour: 12, strength: 0.4 } });
  assert.ok(Math.abs(customPrior.propensity - 0.7) < 1e-12);
  assert.equal(customPrior.inputs.prior.sleepCenterHour, 12);
});

test('circadianSleepPropensityOf：本地时区/DST 与可注入 localHour（同一 epoch 不同时区本地小时不同）', () => {
  // 2026-01-15T12:00:00Z 与 2026-07-15T12:00:00Z
  const janNoonUtc = Date.UTC(2026, 0, 15, 12, 0, 0) / 1000;
  const julNoonUtc = Date.UTC(2026, 6, 15, 12, 0, 0) / 1000;

  const utc = circadianSleepPropensityOf({ now: janNoonUtc, timezone: 'UTC' });
  const shanghai = circadianSleepPropensityOf({ now: janNoonUtc, timezone: 'Asia/Shanghai' });
  const offset8 = circadianSleepPropensityOf({ now: janNoonUtc, timezone: 8 });
  assert.equal(utc.localHour, 12);
  assert.equal(shanghai.localHour, 20);
  assert.equal(offset8.localHour, 20);
  assert.ok(Math.abs(shanghai.propensity - offset8.propensity) < 1e-12);
  assert.ok(Math.abs(utc.propensity - shanghai.propensity) > 1e-6, '不同时区本地小时不同 ⇒ 节律倾向不同');

  // DST：纽约冬令时 UTC-5（本地 7 点）vs 夏令时 UTC-4（本地 8 点）
  const nyWinter = circadianSleepPropensityOf({ now: janNoonUtc, timezone: 'America/New_York' });
  const nySummer = circadianSleepPropensityOf({ now: julNoonUtc, timezone: 'America/New_York' });
  assert.equal(nyWinter.localHour, 7);
  assert.equal(nySummer.localHour, 8);

  // 缺省 Node 本地时区（不注入 timezone）返回 0..24 本地小时；显式 localHour 直接注入
  const nodeLocal = circadianSleepPropensityOf({ now: janNoonUtc });
  assert.ok(nodeLocal.localHour >= 0 && nodeLocal.localHour < 24);
  assert.equal(nodeLocal.inputs.timezone, 'local');
  const injected = circadianSleepPropensityOf({
    now: janNoonUtc, timezone: 'UTC', localHour: 14.5,
  });
  assert.equal(injected.localHour, 14.5);
  assert.ok(Math.abs(injected.propensity - 0.4) < 1e-12);
  assert.equal(circadianSleepPropensityOf({ localHour: -1.5 }).localHour, 22.5);

  // 非法入参结构化 INVALID_INPUT
  assert.throws(() => circadianSleepPropensityOf(null), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => circadianSleepPropensityOf({ now: -1 }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => circadianSleepPropensityOf({ now: 1, localHour: 'x' }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => circadianSleepPropensityOf({ now: 1, timezone: 'Not/AZone' }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => circadianSleepPropensityOf({ now: 1, timezone: 99 }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => circadianSleepPropensityOf({ localHour: 1, state: 'bad' }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(
    () => circadianSleepPropensityOf({ localHour: 1, state: { sleepCenterHour: 30, strength: 0.2 } }),
    (error) => error?.code === 'INVALID_INPUT',
  );
  assert.throws(
    () => circadianSleepPropensityOf({ localHour: 1, state: { sleepCenterHour: 2, strength: 2 } }),
    (error) => error?.code === 'INVALID_INPUT',
  );
});

test('circadianStateFromSamples：跨午夜圆形均值正确（23:30 与 00:30 均值≈0 点不是 12 点），方差/强度平滑', () => {
  // 3 个 23.5 点 + 3 个 0.5 点（跨午夜对称）⇒ 圆形均值 0 点
  const samples = [
    23.5 * 3600,
    0.5 * 3600,
    23.5 * 3600 + DAY,
    0.5 * 3600 + DAY,
    23.5 * 3600 + 2 * DAY,
    0.5 * 3600 + 2 * DAY,
  ];
  const state = circadianStateFromSamples({ samples, timezone: 'UTC' });
  assert.equal(state.sampleCount, 6);
  assert.equal(state.estimatedFromSamples, true);
  // 先验中心 2.5 的权重把数据均值（0 点）向 2.5 轻拉，但仍在午夜附近（不是线性均值 12 点）
  assert.ok(state.sleepCenterHour < 1.5 || state.sleepCenterHour > 22.5, `跨午夜均值应≈午夜（实得 ${state.sleepCenterHour}）`);
  const distToMidnight = Math.min(state.sleepCenterHour, 24 - state.sleepCenterHour);
  assert.ok(distToMidnight < 1.5, `圆形均值应在午夜附近（实得 ${state.sleepCenterHour}）`);
  assert.ok(Math.abs(state.sleepCenterHour - 12) > 10, '不得把跨午夜样本线性平均成 12 点');
  // 极低先验权重时数据圆形均值精确回到 0 点
  const nearlyPure = circadianStateFromSamples({
    samples, timezone: 'UTC', prior: { priorWeightSamples: 1e-9 },
  });
  assert.ok(Math.min(nearlyPure.sleepCenterHour, 24 - nearlyPure.sleepCenterHour) < 1e-6);
  assert.ok(state.circularVariance > 0 && state.circularVariance < 0.05);
  assert.ok(Math.abs(state.meanResultantLength - Math.cos(Math.PI / 24)) < 1e-12);
  // 先验(0.2, 权重2) + 数据 R≈0.9914, n=6 ⇒ strength=(0.4+5.948)/8≈0.7936
  const expectedStrength = (0.2 * 2 + Math.cos(Math.PI / 24) * 6) / 8;
  assert.ok(Math.abs(state.strength - expectedStrength) < 1e-12);
  assert.ok(state.strength > 0.7 && state.strength < 0.85);
  assert.equal(state.source, CIRCADIAN_SOURCE);
  assert.equal(state.constructed, true);
  assert.equal(state.priorApplied, true);
  assert.ok(state.gaps.some((gap) => gap.code === CIRCADIAN_GAP.PRIOR_CONSTRUCTED));
});

test('样本不足不漂移：少于阈值保持宽弱先验但累计证据；足够后由自然样本调整中心/强度', () => {
  const twoAt10 = [epochAtUtcHour(0, 10), epochAtUtcHour(1, 10)];
  const insufficient = circadianStateFromSamples({ samples: twoAt10, timezone: 'UTC' });
  assert.equal(insufficient.sampleCount, 2);
  assert.equal(insufficient.sleepCenterHour, CIRCADIAN_BASELINE.sleepCenterHour);
  assert.equal(insufficient.strength, CIRCADIAN_BASELINE.strength);
  assert.equal(insufficient.estimatedFromSamples, false);
  assert.equal(insufficient.priorApplied, true);
  assert.deepEqual(insufficient.gaps.map((gap) => gap.code), [
    CIRCADIAN_GAP.PRIOR_CONSTRUCTED,
    CIRCADIAN_GAP.SAMPLES_INSUFFICIENT,
  ]);

  // 增量累计：2→4 仍保持弱先验（不漂移），4→6 达到阈值才调整
  const step1 = updateCircadianState({ state: insufficient, samples: twoAt10, timezone: 'UTC' });
  assert.equal(step1.sampleCount, 4);
  assert.equal(step1.sleepCenterHour, CIRCADIAN_BASELINE.sleepCenterHour);
  assert.equal(step1.strength, CIRCADIAN_BASELINE.strength);
  assert.equal(step1.estimatedFromSamples, false);
  assert.ok(step1.gaps.some((gap) => gap.code === CIRCADIAN_GAP.SAMPLES_INSUFFICIENT));

  const step2 = updateCircadianState({ state: step1, samples: twoAt10, timezone: 'UTC' });
  assert.equal(step2.sampleCount, 6);
  assert.equal(step2.estimatedFromSamples, true);
  assert.ok(step2.sleepCenterHour > 7 && step2.sleepCenterHour < 11, `中心应向 10 点移动（实得 ${step2.sleepCenterHour}）`);
  assert.ok(step2.strength > CIRCADIAN_BASELINE.strength);

  // 空样本 ⇒ 保持先验 + 样本不足 gap，不造中心
  const empty = circadianStateFromSamples({ samples: [], timezone: 'UTC' });
  assert.equal(empty.sampleCount, 0);
  assert.equal(empty.sleepCenterHour, CIRCADIAN_BASELINE.sleepCenterHour);
  assert.equal(empty.strength, CIRCADIAN_BASELINE.strength);
  assert.ok(empty.gaps.some((gap) => gap.code === CIRCADIAN_GAP.SAMPLES_INSUFFICIENT));
});

test('只接受自然样本：forced/request/woken 被排除+gap；自然样本 21 点更新中心，propensity 随中心抬升', () => {
  const naturalEpochs = [0, 1, 2, 3, 4, 5].map((day) => epochAtUtcHour(day, 21) + day * 60);
  const forcedEpochs = [0, 1, 2, 3, 4, 5, 6].map((day) => epochAtUtcHour(day, 8));
  const samples = [
    ...naturalEpochs.map((at) => ({ at, natural: true })),
    ...forcedEpochs.map((at) => ({ at, sleepOnset: 'forced' })),
    { at: epochAtUtcHour(0, 8), sleepOnset: 'request' },
    { at: epochAtUtcHour(0, 8), wakeKind: 'woken' },
    { at: epochAtUtcHour(0, 8), kind: 'forced' },
    { at: epochAtUtcHour(0, 8), natural: false },
  ];
  const state = circadianStateFromSamples({ samples, timezone: 'UTC' });
  assert.equal(state.sampleCount, 6, '仅 6 个自然样本参与统计');
  assert.equal(state.estimatedFromSamples, true);
  assert.ok(state.sleepCenterHour > 20.5 && state.sleepCenterHour < 23, `中心应接近 21 点（先验平滑后约 22 点，实得 ${state.sleepCenterHour}）`);
  assert.ok(state.gaps.some((gap) => gap.code === CIRCADIAN_GAP.SAMPLE_NOT_NATURAL));

  // 非自然样本全部被排除 ⇒ 空证据保持宽弱先验
  const onlyForced = circadianStateFromSamples({
    samples: forcedEpochs.map((at) => ({ at, natural: false })),
    timezone: 'UTC',
  });
  assert.equal(onlyForced.sampleCount, 0);
  assert.equal(onlyForced.sleepCenterHour, CIRCADIAN_BASELINE.sleepCenterHour);
  assert.equal(onlyForced.strength, CIRCADIAN_BASELINE.strength);
  assert.ok(onlyForced.gaps.some((gap) => gap.code === CIRCADIAN_GAP.SAMPLE_NOT_NATURAL));

  // 统计状态喂给 propensity：21 点比先验更困，9 点比先验更清醒
  const at21 = circadianSleepPropensityOf({ localHour: 21, state });
  const priorAt21 = circadianSleepPropensityOf({ localHour: 21 });
  assert.ok(at21.propensity > priorAt21.propensity);
  assert.equal(at21.priorApplied, false);
  assert.deepEqual(at21.gaps, []);
  const at9 = circadianSleepPropensityOf({ localHour: 9, state });
  const priorAt9 = circadianSleepPropensityOf({ localHour: 9 });
  assert.ok(at9.propensity < priorAt9.propensity);

  // updateCircadianState 兼容 sleep-wake 可选字段名；非法入参抛 INVALID_INPUT
  assert.throws(() => circadianStateFromSamples({ samples: 'bad' }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => circadianStateFromSamples({ samples: [null] }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => circadianStateFromSamples({ samples: [-1] }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => updateCircadianState({ state: 'bad', samples: [] }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(
    () => circadianStateFromSamples({ samples: [], prior: { minSamples: 0 } }),
    (error) => error?.code === 'INVALID_INPUT',
  );
});

test('awarenessReading：新档无 chat-log 也有 circadian subject（宽弱先验+CIRCADIAN_PRIOR_CONSTRUCTED）；user presence 只是独立观测', () => {
  const t = makeTemp();
  try {
    // 新档：只有 requestSleep 状态，没有 chat-log/snapshot
    assert.equal(existsSync(join(t.runtimeDir, 'chat-log.json')), false);
    const slept = requestSleep({ runtimeDir: t.runtimeDir, at: 1600, now: 1601 });
    assert.equal(slept.state.phase, 'asleep');
    const before = snapshotTree(t.root);
    const reading = awarenessReadingOfSleepState({
      runtimeDir: t.runtimeDir, now: 1600, localHour: 2.5,
    });
    assert.equal(reading.status, 'resolved');
    assert.equal(reading.inputs.subjectSource, 'circadian');
    assert.equal(reading.inputs.subjectPriorApplied, true);
    assert.ok(Math.abs(reading.inputs.subject - 0.74) < 1e-12);
    assert.ok(Math.abs(reading.inputs.circadian.propensity - 0.6) < 1e-12);
    assert.equal(reading.inputs.circadian.inputs.stateSource, 'prior');
    assert.equal(reading.inputs.userPresence.status, 'missing');
    assert.equal(reading.inputs.userPresence.constructedSubject, null);
    assert.ok(reading.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.CIRCADIAN_PRIOR_CONSTRUCTED));
    assert.ok(
      reading.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.CIRCADIAN_PRIOR_CONSTRUCTED),
      'CIRCADIAN_PRIOR_CONSTRUCTED 标记可见',
    );
    assert.equal(reading.gaps.some((gap) => gap.code === 'CHAT_LOG_MISSING'), false, 'chat-log 缺失不阻断/不污染主 gaps');
    assert.deepEqual(snapshotTree(t.root), before, '只读 reading 不写盘/不改 mtime');
  } finally {
    t.cleanup();
  }
});

test('awarenessReading：用户在场分布不再改 subject（旧 subjectOfUserPresence 仍保留单测）；state.circadian 统计状态生效', () => {
  const t = makeTemp();
  try {
    writeState(t.runtimeDir, { phase: 'awake' });
    const base = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000, localHour: 14.5 });
    assert.equal(base.status, 'resolved');
    assert.equal(base.inputs.subjectSource, 'circadian');
    assert.ok(Math.abs(base.inputs.subject - 0.56) < 1e-12);
    assert.equal(base.inputs.userPresence.status, 'missing');
    assert.equal(base.inputs.circadian.localHour, 14.5);

    // 写入 8 条用户在场样本（UTC 3 槽，高在场）后：userPresence 观测变了，但 subject 不变
    const samples = Array.from({ length: 8 }, (_, i) => i + 3 * 3600);
    writeFileSync(
      join(t.runtimeDir, 'chat-log.json'),
      `${JSON.stringify({ schema: 'chat-log/v1', lines: samples.map((at) => ({ at, who: 'user', text: '在' })) })}\n`,
      'utf8',
    );
    const withPresence = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000, localHour: 14.5 });
    assert.equal(withPresence.status, 'resolved');
    assert.equal(withPresence.inputs.subject, base.inputs.subject, '用户在场分布不驱动 subject');
    assert.equal(withPresence.inputs.subjectSource, 'circadian');
    assert.equal(withPresence.inputs.userPresence.status, 'ok');
    assert.ok(withPresence.inputs.userPresence.share >= 0);
    assert.equal(withPresence.inputs.circadian.localHour, 14.5);

    // state.circadian 统计状态（中心 10、强度 1、样本 6）：localHour 10 高睡意、22 低睡意
    writeState(t.runtimeDir, {
      phase: 'awake',
      circadian: { sleepCenterHour: 10, strength: 1, sampleCount: 6 },
    });
    const learnedHigh = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000, localHour: 10 });
    assert.equal(learnedHigh.status, 'resolved');
    assert.equal(learnedHigh.inputs.subjectPriorApplied, false);
    assert.ok(Math.abs(learnedHigh.inputs.subject - 1.1) < 1e-12);
    assert.equal(learnedHigh.gaps.some((gap) => gap.code === 'CIRCADIAN_PRIOR_CONSTRUCTED'), false);
    const learnedLow = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000, localHour: 22 });
    assert.equal(learnedLow.status, 'resolved');
    assert.ok(Math.abs(learnedLow.inputs.subject - 0.2) < 1e-12);

    // 状态文件里的 circadian 字段可读且坏值 fail-visible；旧状态缺 circadian 不补造
    const loaded = loadSleepWakeState({ runtimeDir: t.runtimeDir });
    assert.equal(loaded.state.circadian.sleepCenterHour, 10);
    writeState(t.runtimeDir, { circadian: { sleepCenterHour: 99 } });
    assert.throws(
      () => loadSleepWakeState({ runtimeDir: t.runtimeDir }),
      (error) => error?.code === 'FILE_CORRUPT',
    );
    writeState(t.runtimeDir, { phase: 'awake' });
    const legacy = loadSleepWakeState({ runtimeDir: t.runtimeDir });
    assert.equal(Object.hasOwn(legacy.state, 'circadian'), false, '旧状态缺 circadian 不补造');
  } finally {
    t.cleanup();
  }
});

const localEpoch = (dayOffset, hour, minute = 0) => (
  Math.floor(new Date(2026, 0, 10 + dayOffset, hour, minute, 0, 0).getTime() / 1000)
);

test('P2k：自然 sleep/wake 事件累计同一 sleep-wake.json 的 circadian；request/forced/woken 不新增也不创建；单文件', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    // 非自然来源（request/forced/woken）不创建/不写 circadian key
    const requested = requestSleep({ runtimeDir: t.runtimeDir, at: localEpoch(0, 8), now: localEpoch(0, 8) + 1 });
    assert.equal(requested.sleepOnset, 'request');
    assert.equal(Object.hasOwn(requested.state, 'circadian'), false);
    const woken1 = recordWorldWake({
      runtimeDir: t.runtimeDir, at: localEpoch(0, 9), now: localEpoch(0, 9) + 1, wakeKind: 'woken',
    });
    assert.equal(Object.hasOwn(woken1.state, 'circadian'), false);
    const forced = recordWorldSleep({
      runtimeDir: t.runtimeDir, at: localEpoch(0, 10), now: localEpoch(0, 10) + 1, sleepOnset: 'forced',
    });
    assert.equal(Object.hasOwn(forced.state, 'circadian'), false);
    const woken2 = recordWorldWake({
      runtimeDir: t.runtimeDir, at: localEpoch(0, 11), now: localEpoch(0, 11) + 1, wakeKind: 'woken',
    });
    assert.equal(Object.hasOwn(woken2.state, 'circadian'), false);
    assert.deepEqual(readdirSync(join(t.runtimeDir, 'xinyun')), ['sleep-wake.json']);

    // 自然入睡：同一状态文件新增 circadian（1 个自然样本；中心/强度保持构造先验）
    const sleepAt = localEpoch(0, 21);
    const slept = recordWorldSleep({
      runtimeDir: t.runtimeDir, at: sleepAt, now: sleepAt + 1, sleepOnset: 'natural',
    });
    const afterSleep = updateCircadianState({ samples: [{ at: sleepAt, natural: true }] });
    assert.equal(slept.sleepOnset, 'natural');
    assert.deepEqual(slept.state.circadian, afterSleep);
    assert.equal(slept.state.circadian.sampleCount, 1);
    assert.ok(Math.abs(slept.state.circadian.sleepCenterHour - CIRCADIAN_BASELINE.sleepCenterHour) < 1e-12);
    assert.ok(Math.abs(slept.state.circadian.strength - CIRCADIAN_BASELINE.strength) < 1e-12);
    assert.deepEqual(readJson(file).circadian, afterSleep);
    const loadedAfterSleep = loadSleepWakeState({ runtimeDir: t.runtimeDir });
    assert.deepEqual(loadedAfterSleep.state.circadian, afterSleep, '含 null circularVariance 的 circadian 可回读');
    assert.deepEqual(readdirSync(join(t.runtimeDir, 'xinyun')), ['sleep-wake.json'], '不新增第二状态文件');

    // 自然醒来：同一次写更新 circadian（样本时间用事件 at，不是 recordedAt）
    const wakeAt = localEpoch(0, 22);
    const woke = recordWorldWake({
      runtimeDir: t.runtimeDir, at: wakeAt, now: wakeAt + 7, wakeKind: 'natural',
    });
    const afterWake = updateCircadianState({
      state: afterSleep,
      samples: [{ at: wakeAt, natural: true }],
    });
    assert.equal(woke.wakeKind, 'natural');
    assert.deepEqual(woke.state.circadian, afterWake);
    assert.equal(woke.state.circadian.sampleCount, 2);
    assert.deepEqual(readJson(file).circadian, afterWake);
    assert.equal(readJson(file).events.at(-1).at, wakeAt);

    // 已有 circadian 后：request/forced/woken 不新增样本且保留原 circadian
    const requestedAgain = requestSleep({
      runtimeDir: t.runtimeDir, at: localEpoch(0, 23), now: localEpoch(0, 23) + 1,
    });
    assert.deepEqual(requestedAgain.state.circadian, afterWake);
    const wokenAgain = recordWorldWake({
      runtimeDir: t.runtimeDir, at: localEpoch(0, 23) + 10, now: localEpoch(0, 23) + 11, wakeKind: 'woken',
    });
    assert.deepEqual(wokenAgain.state.circadian, afterWake);
    const forcedAgain = recordWorldSleep({
      runtimeDir: t.runtimeDir, at: localEpoch(0, 23) + 20, now: localEpoch(0, 23) + 21,
      sleepOnset: 'forced',
    });
    assert.deepEqual(forcedAgain.state.circadian, afterWake);
    const wokenLast = recordWorldWake({
      runtimeDir: t.runtimeDir, at: localEpoch(0, 23) + 30, now: localEpoch(0, 23) + 31, wakeKind: 'woken',
    });
    assert.deepEqual(wokenLast.state.circadian, afterWake);
    assert.equal(wokenLast.state.circadian.sampleCount, 2);
    assert.deepEqual(readdirSync(join(t.runtimeDir, 'xinyun')), ['sleep-wake.json']);
  } finally {
    t.cleanup();
  }
});

test('P2k：同日多个自然样本圆形统计累计（sinSum/cosSum/样本数），达阈值后 center/strength 由自然样本调整', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    const events = [
      ['sleep', localEpoch(0, 8)],
      ['wake', localEpoch(0, 10)],
      ['sleep', localEpoch(0, 12)],
      ['wake', localEpoch(0, 14)],
      ['sleep', localEpoch(0, 16)],
      ['wake', localEpoch(0, 18)],
    ];
    let expected = undefined;
    for (const [index, [type, at]] of events.entries()) {
      const result = type === 'sleep'
        ? recordWorldSleep({ runtimeDir: t.runtimeDir, at, now: at + 1, sleepOnset: 'natural' })
        : recordWorldWake({ runtimeDir: t.runtimeDir, at, now: at + 1, wakeKind: 'natural' });
      expected = updateCircadianState({
        ...(expected === undefined ? {} : { state: expected }),
        samples: [{ at, natural: true }],
      });
      assert.deepEqual(result.state.circadian, expected, `第 ${String(index + 1)} 个自然样本累计`);
      assert.equal(result.state.circadian.sampleCount, index + 1);
      assert.deepEqual(readJson(file).circadian, expected);
    }
    assert.equal(expected.sampleCount, 6);
    assert.equal(expected.estimatedFromSamples, true);
    assert.ok(expected.strength > CIRCADIAN_BASELINE.strength, '样本达阈值后强度上调');
    assert.ok(
      Math.abs(expected.sleepCenterHour - CIRCADIAN_BASELINE.sleepCenterHour) > 1,
      `样本达阈值后中心移向自然样本（实得 ${expected.sleepCenterHour}）`,
    );
    // 圆形统计可加性：sinSum/cosSum 是各样本角度求和（不是覆盖/线性平均）
    const angleSum = events.reduce((acc, [, at]) => {
      const d = new Date(at * 1000);
      const hour = d.getHours() + (d.getMinutes() + d.getSeconds() / 60 + d.getMilliseconds() / 3_600_000) / 60;
      const angle = (hour / 24) * Math.PI * 2;
      return { sin: acc.sin + Math.sin(angle), cos: acc.cos + Math.cos(angle) };
    }, { sin: 0, cos: 0 });
    assert.ok(Math.abs(expected.sinSum - angleSum.sin) < 1e-12);
    assert.ok(Math.abs(expected.cosSum - angleSum.cos) < 1e-12);
    assert.deepEqual(readdirSync(join(t.runtimeDir, 'xinyun')), ['sleep-wake.json'], '事件与样本同一文件');
  } finally {
    t.cleanup();
  }
});

test('P2k：坏 circadian 状态/无法累计时 fail-visible，不覆盖原文件、不写半状态', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    const baseAsleep = {
      schema: 'xinyun-sleep-wake/v1',
      version: 1,
      phase: 'asleep',
      sleeping: true,
      since: 100,
      lastSleepAt: 100,
      lastWakeAt: null,
      sleepPressure: 0.5,
      sleepDebt: 0,
      pressureAt: 100,
      sleepOnset: 'natural',
      wakeKind: null,
      wakeBand: 4,
      events: [],
    };
    for (const badCircadian of [
      { sleepCenterHour: 99 },
      { strength: 2 },
      { sampleCount: -1 },
      { sinSum: 'x', cosSum: 0 },
      { circularVariance: 2 },
      { meanResultantLength: -0.5 },
    ]) {
      mkdirSync(dirname(file), { recursive: true });
      const raw = `${JSON.stringify({ ...baseAsleep, circadian: badCircadian })}\n`;
      writeFileSync(file, raw, 'utf8');
      assert.throws(
        () => recordWorldWake({ runtimeDir: t.runtimeDir, at: 200, now: 201, wakeKind: 'natural' }),
        (error) => error?.code === 'FILE_CORRUPT' && !error.message.includes(t.runtimeDir),
        JSON.stringify(badCircadian),
      );
      assert.equal(readFileSync(file, 'utf8'), raw, '坏 circadian 不得被覆盖');
    }

    // 通过读取校验但 updateCircadianState 无法累计（缺 strength）：写前失败，不写半状态
    const partialRaw = `${JSON.stringify({ ...baseAsleep, circadian: { sleepCenterHour: 2.5 } })}\n`;
    writeFileSync(file, partialRaw, 'utf8');
    assert.throws(
      () => recordWorldWake({ runtimeDir: t.runtimeDir, at: 200, now: 201, wakeKind: 'natural' }),
      (error) => error?.code === 'FILE_CORRUPT' && error?.stage === 'sleep-wake',
    );
    assert.equal(readFileSync(file, 'utf8'), partialRaw, 'update 失败不写半状态/不覆盖原文件');
    assert.equal(existsSync(`${file}.tmp`), false, '无临时文件残留');
  } finally {
    t.cleanup();
  }
});

test('circadian.js 源码面：纯函数无盘/无写盘/无 Date.now/随机/模型/timer', () => {
  const source = readFileSync(new URL('../lib/circadian.js', import.meta.url), 'utf8');
  for (const forbidden of [
    'node:fs', 'readFileSync', 'writeFileSync', 'writeJsonAtomic', 'readJsonFile',
    'Date.now', 'Math.random', 'createDshLlmPort', 'setTimeout', 'setInterval',
  ]) {
    assert.equal(source.includes(forbidden), false, `circadian.js 不应含 ${forbidden}`);
  }
  assert.match(source, /CONSTRUCTED_BASELINE/u);
  assert.match(source, /不是所有者真值/u);
  assert.match(source, /可替换/u);
});
