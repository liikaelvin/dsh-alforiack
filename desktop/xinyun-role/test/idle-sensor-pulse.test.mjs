import test from 'node:test';
import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { dataDir as realDataDir, makeStore, readJson, tempRoot } from './_fixtures.mjs';
import { xinyunPaths } from '../lib/archive-store.js';
import { bindSession } from '../lib/session-binding.js';
import {
  BackgroundService,
  createBackgroundService,
  IDLE_SENSOR_STATE_SCHEMA,
  IDLE_SENSOR_STATE_VERSION,
  loadIdleSensorState,
} from '../lib/background-service.js';
import {
  markDrowsy,
  recordWorldSleep,
  recordWorldWake,
  settleWaking,
  sleepWakePath,
} from '../lib/sleep-wake.js';

const BASE_NOW = 1797676813;

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function snapshotOf({ emotion = {}, world = {} } = {}) {
  const axes = { S1: 20, S2: -10, S3: 30, S4: -40, S5: 50, S6: -60, S7: 70, S8: -80, P1: 10, P2: -20, P3: 30, P4: -40, P5: 50, P6: -30, P7: 20 };
  return {
    schema: 'snapshot/1',
    at: BASE_NOW,
    turn: 3,
    classId: 'RLRLRLRL',
    initParams: { axes, axisValues: { ...axes } },
    character: {
      emotion: { emo_joy: 1, emo_sadness: 0.9, emo_acceptance: 0.5, emo_disgust: 0.2, emo_fear: 0.1, emo_anger: 0.02, emo_surprise: 0.1, emo_relief: 0, emo_approach: 0.6, emo_distance: 0.07, ...emotion },
      affection: { aff_intimacy: 0.4, aff_trust: 0.36, aff_commitment: 0.08, aff_longing: 0.56, aff_attach_anx: 0.41, aff_attach_avo: 0.25 },
      derived: { valence: 0.43, ambivalence: 0.32, arousal: 0.67 },
    },
    world: { nature: '山地', civ: '孤居', sync: false, section: '用户的天气：阴；现在：夜晚', weather: '阴', daypart: '夜晚', mode: 'offline', ...world },
  };
}

function makeDataDir(root, { enabled = true, proactiveRaw = null } = {}) {
  const dir = join(root, 'data');
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(realDataDir, 'preset-axis.json'), join(dir, 'preset-axis.json'));
  copyFileSync(join(realDataDir, 'self-act-config.json'), join(dir, 'self-act-config.json'));
  writeJson(join(dir, 'refresh-config.json'), { schema: 'refresh-config/1', dayCut: { offsetHours: 0, splitHour: 0 } });
  writeJson(join(dir, 'calendar-config.json'), { schema: 'calendar-config/v1', weekStartDay: 1, birthdays: [], festivals: [] });
  if (proactiveRaw !== null) {
    writeFileSync(join(dir, 'proactive-config.json'), proactiveRaw, 'utf8');
  } else if (enabled !== null) {
    writeJson(join(dir, 'proactive-config.json'), { schema: 'proactive-config/1', enabled });
  }
  return dir;
}

function writeRuntime(runtimeDir, now) {
  mkdirSync(join(runtimeDir, 'turns'), { recursive: true });
  mkdirSync(join(runtimeDir, 'cache'), { recursive: true });
  writeJson(join(runtimeDir, 'snapshot.json'), snapshotOf());
  writeJson(join(runtimeDir, 'turns', '0003.json'), {
    schema: 'xinyun-turn/v1',
    turn: 3,
    at: now - 600,
    user: '我回来了，带你去看海。',
    her: ['好啊。'],
  });
  writeJson(join(runtimeDir, 'expectations.json'), {
    kind: 'expectation-store',
    records: [
      { id: 'e1', what: '一起去看海', state: 'pending', dueAt: (now + 3600) * 1000, kind: 'explicit', weight: 0.5 },
    ],
  });
  writeJson(join(runtimeDir, 'expectation-chains.json'), {
    kind: 'expectation-chain-store',
    version: 'expectation-chain/v1',
    chains: [
      { id: 'exp:a', topic: '一起去看海', status: 'open', points: [{ at: now - 100 }], lastAt: now - 100, expiresAt: now + 100000 },
    ],
  });
  writeJson(join(runtimeDir, 'cache', 'hibernate.json'), {
    schema: 'cache-partition/v1',
    owner: 'hibernate',
    entries: [{
      trace: { trigger: 'turn.commit', at: now - 600, seq: 0 },
      owner: 'hibernate',
      created: now - 600,
      data: { hibernating: false, lastSeenAt: now - 600, fallAsleepAt: null, wokeAt: null, asleepSeconds: 0, offlineDays: null },
    }],
  });
}

function setupPulse(options = {}) {
  const t = tempRoot('xinyun-idle-pulse-');
  const state = { now: options.now ?? BASE_NOW };
  const clock = () => state.now;
  const store = makeStore(t.archivesRoot, { clock });
  const dataDir = options.dataDir ?? makeDataDir(t.dir, {
    enabled: options.enabled === undefined ? true : options.enabled,
    proactiveRaw: options.proactiveRaw ?? null,
  });
  const archive = store.create({ id: options.archiveId ?? 'pulse-a', name: '小云' });
  const paths = xinyunPaths(archive.runtimeDir);
  writeRuntime(archive.runtimeDir, state.now);
  if (options.bind !== false) {
    bindSession({ store, archiveId: archive.archiveId, sessionId: options.sessionId ?? `sess-${archive.archiveId}` });
  }
  const calls = [];
  const onIdleWake = options.onIdleWake === undefined
    ? async (payload) => { calls.push(payload); }
    : options.onIdleWake;
  const service = createBackgroundService({
    store,
    dataDir,
    clock,
    ...(onIdleWake === null ? {} : { onIdleWake }),
    ...(options.serviceOptions ?? {}),
  });
  return { t, state, clock, store, dataDir, archive, paths, calls, service };
}

function changeSnapshot(runtimeDir, options = {}) {
  writeJson(join(runtimeDir, 'snapshot.json'), snapshotOf({
    emotion: options.emotion ?? { emo_joy: 0.4 },
    world: options.world ?? { weather: '晴', daypart: '清晨' },
  }));
}

test('空闲脉冲：首次只建基线不 wake；无变化不 wake；有变化只 wake 一次并写状态；诊断脱敏', async () => {
  const ctx = setupPulse();
  const { t, state, archive, paths, calls, service } = ctx;
  try {
    const t0 = state.now;
    const first = await service.tickArchive(archive.archiveId, { now: t0 });
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(calls.length, 0, '首次只建基线，不调 onIdleWake');
    assert.equal(first.idle.lastOutcome, 'baseline');
    assert.equal(first.idle.lastWakeAt, null);
    assert.equal(existsSync(paths.idleSensorStatePath), true);
    let persisted = readJson(paths.idleSensorStatePath);
    assert.equal(persisted.schema, IDLE_SENSOR_STATE_SCHEMA);
    assert.equal(persisted.version, IDLE_SENSOR_STATE_VERSION);
    assert.equal(persisted.lastSampledAt, t0);
    assert.equal(persisted.lastWakeAt, null);
    assert.equal(persisted.lastResult, 'baseline');
    assert.equal(persisted.nextReason, 'waiting-for-change');
    assert.equal(typeof persisted.lastFingerprint, 'object');
    assert.equal(readFileSync(paths.idleSensorStatePath, 'utf8').includes(t.dir), false, '运行态不得带内部绝对路径');
    const loaded = loadIdleSensorState(archive.runtimeDir);
    assert.equal(loaded.status, 'ok');

    // 无变化：不 wake，只更新采样时刻
    const t1 = t0 + 5;
    state.now = t1;
    const second = await service.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(second.ok, true);
    assert.equal(calls.length, 0, '无变化不调 onIdleWake');
    assert.equal(second.idle.lastOutcome, 'no-change');
    persisted = readJson(paths.idleSensorStatePath);
    assert.equal(persisted.lastSampledAt, t1);
    assert.equal(persisted.lastResult, 'no-change');
    assert.equal(persisted.lastWakeAt, null);

    // 有变化：过门只 wake 一次，带结构化字段
    const t2 = t1 + 60;
    state.now = t2;
    changeSnapshot(archive.runtimeDir);
    const third = await service.tickArchive(archive.archiveId, { now: t2 });
    assert.equal(third.ok, true, JSON.stringify(third));
    assert.equal(calls.length, 1, '有变化且过门时只调用一次 onIdleWake');
    const payload = calls[0];
    assert.equal(payload.archiveId, archive.archiveId);
    assert.equal(payload.runtimeDir, archive.runtimeDir);
    assert.equal(payload.now, t2);
    assert.ok(Array.isArray(payload.changes) && payload.changes.length >= 2);
    assert.equal(payload.sensation.schema, 'xinyun-activity-sensor/v1');
    assert.equal(typeof payload.sensation.fingerprint, 'object');
    assert.equal(payload.candidates.schema, 'xinyun-idle-candidates/v1');
    assert.ok(payload.candidates.available.includes('message'));
    assert.equal(payload.candidates.candidates.some((item) => item.id === 'message'), true);
    persisted = readJson(paths.idleSensorStatePath);
    assert.equal(persisted.lastResult, 'wake-called');
    assert.equal(persisted.lastWakeAt, t2);
    assert.equal(persisted.lastFingerprint.world, payload.sensation.fingerprint.world);

    // 同一状态再 tick：不重复触发
    const t3 = t2 + 5;
    state.now = t3;
    const fourth = await service.tickArchive(archive.archiveId, { now: t3 });
    assert.equal(fourth.ok, true);
    assert.equal(fourth.idle.lastOutcome, 'no-change');
    assert.equal(calls.length, 1, '同一状态不得重复触发');
    persisted = readJson(paths.idleSensorStatePath);
    assert.equal(persisted.lastWakeAt, t2);

    // 再变化：可再次只 wake 一次
    const t4 = t3 + 30;
    state.now = t4;
    changeSnapshot(archive.runtimeDir, { emotion: { emo_joy: 0.2 }, world: { weather: '雨', daypart: '夜晚' } });
    const fifth = await service.tickArchive(archive.archiveId, { now: t4 });
    assert.equal(fifth.idle.lastOutcome, 'wake-called');
    assert.equal(calls.length, 2);
    assert.equal(calls[1].now, t4);

    // 诊断：background/每档案 idle 形状 + 脱敏
    const diag = service.diagnostics();
    assert.equal(diag.idle.enabled, true);
    assert.equal(diag.idle.lastSampledAt, t4);
    assert.equal(diag.idle.lastWakeAt, t4);
    assert.equal(diag.idle.lastOutcome, 'wake-called');
    assert.equal(diag.idle.sensorStateStatus, 'ok');
    assert.equal(diag.idle.lastReason, 'wake-already-triggered');
    assert.equal(Array.isArray(diag.idle.gaps), true);
    const entry = diag.archives.find((item) => item.archiveId === archive.archiveId);
    assert.deepEqual(Object.keys(entry.idle).sort(), [
      'enabled', 'gaps', 'lastOutcome', 'lastReason', 'lastSampledAt', 'lastWakeAt', 'sensorStateStatus',
    ]);
    assert.equal(entry.idle.enabled, true);
    assert.equal(entry.idle.sensorStateStatus, 'ok');
    assert.equal(entry.idle.lastOutcome, 'wake-called');
    assert.equal(entry.idle.lastWakeAt, t4);
    assert.equal(JSON.stringify({ top: diag.idle, archive: entry.idle }).includes(t.dir), false, 'idle 诊断不得泄内部路径');
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('空闲脉冲：master 开关关闭（注入/proactive-config=false/缺/坏）不 wake 且坏配置不崩、gap 可见', async () => {
  const ctx = setupPulse({ enabled: false });
  const { t, state, archive, paths, calls, service, dataDir } = ctx;
  try {
    const t0 = state.now;
    await service.tickArchive(archive.archiveId, { now: t0 });
    const t1 = t0 + 60;
    state.now = t1;
    changeSnapshot(archive.runtimeDir);
    const gated = await service.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(gated.ok, true, '调度 tick 不因门关闭失败');
    assert.equal(calls.length, 0, 'master 关闭不得 wake');
    assert.equal(gated.idle.enabled, false);
    assert.equal(gated.idle.lastOutcome, 'gate-disabled');
    assert.equal(readJson(paths.idleSensorStatePath).lastResult, 'gate-disabled');
    assert.equal(gated.idle.gaps.some((gap) => gap.includes('proactive-config.json')), true);
    assert.equal(JSON.stringify(gated.idle).includes(t.dir), false);
    // 关开关期间的基线已更新：打开后同一状态不补演
    writeJson(join(dataDir, 'proactive-config.json'), { schema: 'proactive-config/1', enabled: true });
    const t2 = t1 + 5;
    state.now = t2;
    const noReplay = await service.tickArchive(archive.archiveId, { now: t2 });
    assert.equal(noReplay.idle.lastOutcome, 'no-change');
    assert.equal(calls.length, 0, '关开关期间的变化不补演');
    // 打开后新变化才 wake
    const t3 = t2 + 10;
    state.now = t3;
    changeSnapshot(archive.runtimeDir, { emotion: { emo_joy: 0.1 }, world: { weather: '雪', daypart: '清晨' } });
    const woke = await service.tickArchive(archive.archiveId, { now: t3 });
    assert.equal(woke.idle.lastOutcome, 'wake-called');
    assert.equal(calls.length, 1);

    // 注入 idleEnabled=false 同样不 wake
    const ctx2 = setupPulse({ enabled: true, serviceOptions: { idleEnabled: false } });
    try {
      await ctx2.service.tickArchive(ctx2.archive.archiveId, { now: ctx2.state.now });
      ctx2.state.now += 60;
      changeSnapshot(ctx2.archive.runtimeDir);
      const r = await ctx2.service.tickArchive(ctx2.archive.archiveId, { now: ctx2.state.now });
      assert.equal(r.idle.enabled, false);
      assert.equal(r.idle.lastOutcome, 'gate-disabled');
      assert.equal(ctx2.calls.length, 0);
    } finally {
      ctx2.service.dispose();
      ctx2.t.cleanup();
    }

    // 坏 proactive-config.json：不崩、按 false + gap，不 wake
    const ctxBad = setupPulse({ proactiveRaw: '{broken json' });
    try {
      const tBad0 = ctxBad.state.now;
      await ctxBad.service.tickArchive(ctxBad.archive.archiveId, { now: tBad0 });
      ctxBad.state.now = tBad0 + 60;
      changeSnapshot(ctxBad.archive.runtimeDir);
      const rBad = await ctxBad.service.tickArchive(ctxBad.archive.archiveId, { now: ctxBad.state.now });
      assert.equal(rBad.ok, true, '坏 proactive-config 不崩');
      assert.equal(rBad.idle.enabled, false);
      assert.equal(rBad.idle.lastOutcome, 'gate-disabled');
      assert.equal(rBad.idle.gaps.some((gap) => gap.includes('proactive-config.json')), true);
      assert.equal(JSON.stringify(rBad.idle).includes(ctxBad.t.dir), false);
      assert.equal(ctxBad.calls.length, 0);
      const diag = ctxBad.service.diagnostics();
      assert.equal(diag.idle.enabled, false);
      assert.equal(diag.idle.gaps.some((gap) => gap.includes('proactive-config.json')), true);
    } finally {
      ctxBad.service.dispose();
      ctxBad.t.cleanup();
    }

    // 缺 proactive-config.json：按 false + gap
    const ctxMissing = setupPulse({ enabled: null });
    try {
      const rMissing = await ctxMissing.service.tickArchive(ctxMissing.archive.archiveId, { now: ctxMissing.state.now });
      assert.equal(rMissing.ok, true);
      assert.equal(rMissing.idle.enabled, false);
      assert.equal(rMissing.idle.gaps.some((gap) => gap.includes('proactive-config.json')), true);
    } finally {
      ctxMissing.service.dispose();
      ctxMissing.t.cleanup();
    }
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('空闲脉冲：坏 sensor-state fail-visible、不覆盖、不调回调；坏 sensor 输入不覆盖旧状态', async () => {
  const ctx = setupPulse();
  const { t, archive, paths, calls, service } = ctx;
  try {
    mkdirSync(dirname(paths.idleSensorStatePath), { recursive: true });
    const badText = '{broken sensor state';
    writeFileSync(paths.idleSensorStatePath, badText, 'utf8');
    const result = await service.tickArchive(archive.archiveId, { now: ctx.state.now });
    assert.equal(result.ok, true, '坏 sensor-state 不阻断调度 tick');
    assert.equal(result.idle.ok, false);
    assert.equal(result.idle.sensorStateStatus, 'corrupt');
    assert.equal(result.idle.lastOutcome, 'sensor-state-corrupt');
    assert.equal(result.idle.gaps.some((gap) => gap.includes('idle-sensor-state.json')), true);
    assert.equal(JSON.stringify(result.idle).includes(t.dir), false);
    assert.equal(readFileSync(paths.idleSensorStatePath, 'utf8'), badText, '坏 sensor-state 不得被覆盖');
    assert.equal(calls.length, 0);

    const diag = service.diagnostics();
    const entry = diag.archives.find((item) => item.archiveId === archive.archiveId);
    assert.equal(entry.idle.sensorStateStatus, 'corrupt');
    assert.equal(entry.idle.lastOutcome, 'sensor-state-corrupt');
    assert.equal(entry.idle.gaps.some((gap) => gap.includes('idle-sensor-state.json')), true);
    assert.equal(JSON.stringify({ top: diag.idle, archive: entry.idle }).includes(t.dir), false);

    // 未知 schema 同样不覆盖
    const wrongSchema = `${JSON.stringify({ schema: 'unknown/v9', version: 9 })}\n`;
    writeFileSync(paths.idleSensorStatePath, wrongSchema, 'utf8');
    const wrong = await service.tickArchive(archive.archiveId, { now: ctx.state.now + 1 });
    assert.equal(wrong.idle.sensorStateStatus, 'corrupt');
    assert.equal(readFileSync(paths.idleSensorStatePath, 'utf8'), wrongSchema);

    // 修好状态后基线正常；再写坏 snapshot：sensor 报错 fail-visible 且不覆盖旧 sensor-state
    rmSync(paths.idleSensorStatePath, { force: true });
    await service.tickArchive(archive.archiveId, { now: ctx.state.now + 2 });
    const goodBefore = readFileSync(paths.idleSensorStatePath, 'utf8');
    writeFileSync(paths.snapshotPath, '{bad snapshot', 'utf8');
    const sensorBad = await service.tickArchive(archive.archiveId, { now: ctx.state.now + 3 });
    assert.equal(sensorBad.ok, true);
    assert.equal(sensorBad.idle.ok, false);
    assert.equal(sensorBad.idle.lastOutcome, 'sensor-error');
    assert.equal(sensorBad.idle.gaps.some((gap) => gap.includes('snapshot.json')), true);
    assert.equal(readFileSync(paths.idleSensorStatePath, 'utf8'), goodBefore, 'sensor 失败不改写旧 sensor-state');
    assert.equal(calls.length, 0);
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('空闲脉冲：回调失败可见 gap 且不重复触发；睡眠/无候选/无材料不 wake', async () => {
  // 回调失败
  const failing = [];
  const ctx = setupPulse({
    onIdleWake: async () => {
      failing.push(1);
      throw new Error('callback boom C:\\\\secret\\\\key.json api_key=topsecret');
    },
  });
  try {
    const t0 = ctx.state.now;
    await ctx.service.tickArchive(ctx.archive.archiveId, { now: t0 });
    const t1 = t0 + 60;
    ctx.state.now = t1;
    changeSnapshot(ctx.archive.runtimeDir);
    const failed = await ctx.service.tickArchive(ctx.archive.archiveId, { now: t1 });
    assert.equal(failed.ok, true);
    assert.equal(failing.length, 1, '过门只调一次回调');
    assert.equal(failed.idle.ok, false);
    assert.equal(failed.idle.lastOutcome, 'wake-callback-failed');
    assert.equal(failed.idle.lastWakeAt, t1);
    assert.equal(failed.idle.gaps.some((gap) => gap.includes('onIdleWake 回调失败')), true);
    assert.equal(JSON.stringify(failed.idle).includes('topsecret'), false, '诊断不得泄密钥样式');
    assert.equal(JSON.stringify(failed.idle).includes('secret'), false);
    assert.equal(readJson(ctx.paths.idleSensorStatePath).lastResult, 'wake-callback-failed');
    const diag = ctx.service.diagnostics();
    const entry = diag.archives.find((item) => item.archiveId === ctx.archive.archiveId);
    assert.equal(entry.idle.lastOutcome, 'wake-callback-failed');
    assert.equal(entry.idle.gaps.some((gap) => gap.includes('onIdleWake')), true);
    assert.equal(JSON.stringify(entry.idle).includes('topsecret'), false);
    // 同一状态不重复触发回调
    const t2 = t1 + 5;
    ctx.state.now = t2;
    const next = await ctx.service.tickArchive(ctx.archive.archiveId, { now: t2 });
    assert.equal(next.idle.lastOutcome, 'no-change');
    assert.equal(failing.length, 1, '回调失败后同一状态也不可重复触发');
  } finally {
    ctx.service.dispose();
    ctx.t.cleanup();
  }

  // 无候选/无材料不 wake（缺 self-act-config ⇒ 候选不可用，记 gap）
  const noCandidates = setupPulse();
  try {
    const t0 = noCandidates.state.now;
    await noCandidates.service.tickArchive(noCandidates.archive.archiveId, { now: t0 });
    rmSync(join(noCandidates.dataDir, 'self-act-config.json'), { force: true });
    const t1 = t0 + 60;
    noCandidates.state.now = t1;
    changeSnapshot(noCandidates.archive.runtimeDir);
    const r = await noCandidates.service.tickArchive(noCandidates.archive.archiveId, { now: t1 });
    assert.equal(r.idle.lastOutcome, 'no-candidates');
    assert.equal(r.idle.gaps.some((gap) => gap.includes('self-act-config.json')), true);
    assert.equal(noCandidates.calls.length, 0, '无候选不 wake');
  } finally {
    noCandidates.service.dispose();
    noCandidates.t.cleanup();
  }

  // 无材料不 wake（缺 snapshot 等 ⇒ sensor.ok=false，不 wake）
  const noMaterials = setupPulse();
  try {
    const t0 = noMaterials.state.now;
    await noMaterials.service.tickArchive(noMaterials.archive.archiveId, { now: t0 });
    rmSync(join(noMaterials.archive.runtimeDir, 'snapshot.json'), { force: true });
    const t1 = t0 + 60;
    noMaterials.state.now = t1;
    const r = await noMaterials.service.tickArchive(noMaterials.archive.archiveId, { now: t1 });
    // snapshot 缺失属于 sensor gap（非坏 JSON）；有变化但缺材料 ⇒ 不 wake
    assert.equal(r.idle.lastOutcome === 'no-materials' || r.idle.lastOutcome === 'no-change', true);
    assert.equal(noMaterials.calls.length, 0, '无材料不 wake');
    assert.equal(r.idle.gaps.some((gap) => gap.includes('snapshot.json')), true);
  } finally {
    noMaterials.service.dispose();
    noMaterials.t.cleanup();
  }
});

test('空闲脉冲：多档案独立（各自基线/状态/唤醒）；未绑定档案跳过；不新增定时器；工具 provider 注入', async () => {
  const t = tempRoot('xinyun-idle-pulse-multi-');
  const state = { now: BASE_NOW };
  const clock = () => state.now;
  const store = makeStore(t.archivesRoot, { clock });
  const dataDir = makeDataDir(t.dir, { enabled: true });
  const a = store.create({ id: 'pulse-a', name: '小云' });
  const b = store.create({ id: 'pulse-b', name: '小雪' });
  const unbound = store.create({ id: 'pulse-c', name: '小雾' });
  const pathsA = xinyunPaths(a.runtimeDir);
  const pathsB = xinyunPaths(b.runtimeDir);
  const pathsC = xinyunPaths(unbound.runtimeDir);
  writeRuntime(a.runtimeDir, state.now);
  writeRuntime(b.runtimeDir, state.now);
  writeRuntime(unbound.runtimeDir, state.now);
  bindSession({ store, archiveId: a.archiveId, sessionId: 'sess-pulse-a' });
  bindSession({ store, archiveId: b.archiveId, sessionId: 'sess-pulse-b' });
  const calls = [];
  const toolCalls = [];
  const service = createBackgroundService({
    store,
    dataDir,
    clock,
    onIdleWake: async (payload) => { calls.push(payload); },
    idleToolsProvider: (context) => {
      toolCalls.push(context);
      return [{ name: 'bilibili.browse', description: '打开 B 站看首页', parameters: {} }];
    },
  });
  try {
    // 首次 tickAll：两个已绑定档建基线，未绑定跳过
    const t0 = state.now;
    const allFirst = await service.tickAll({ now: t0 });
    assert.equal(allFirst.ok, true, JSON.stringify(allFirst));
    assert.equal(calls.length, 0);
    assert.equal(existsSync(pathsA.idleSensorStatePath), true);
    assert.equal(existsSync(pathsB.idleSensorStatePath), true);
    assert.equal(existsSync(pathsC.idleSensorStatePath), false, '未绑定档案不写 sensor 状态');
    assert.equal(existsSync(pathsC.schedulerStatePath), true, '未绑定档案调度照常');
    assert.equal(toolCalls.length >= 2, true, 'tools provider 按已绑定档案注入');
    assert.equal(toolCalls.every((item) => item.runtimeDir === a.runtimeDir || item.runtimeDir === b.runtimeDir), true);

    // 只改 B：只有 B wake，A 不动
    const t1 = t0 + 60;
    state.now = t1;
    changeSnapshot(b.runtimeDir, { world: { weather: '晴', daypart: '清晨' } });
    await service.tickAll({ now: t1 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].archiveId, b.archiveId);
    assert.equal(calls[0].candidates.candidates.some((item) => item.id === 'bilibili.browse'), true);
    assert.equal(calls[0].candidates.candidates.find((item) => item.id === 'bilibili.browse').needsConsent, true);
    assert.equal(readJson(pathsA.idleSensorStatePath).lastResult, 'no-change');
    assert.equal(readJson(pathsB.idleSensorStatePath).lastResult, 'wake-called');
    assert.equal(readJson(pathsB.idleSensorStatePath).lastWakeAt, t1);

    // 再只改 A：只有 A wake，B 不动；各自状态互不覆盖
    const t2 = t1 + 60;
    state.now = t2;
    changeSnapshot(a.runtimeDir, { emotion: { emo_joy: 0.3 }, world: { weather: '雾', daypart: '夜晚' } });
    await service.tickAll({ now: t2 });
    assert.equal(calls.length, 2);
    assert.equal(calls[1].archiveId, a.archiveId);
    assert.equal(readJson(pathsA.idleSensorStatePath).lastWakeAt, t2);
    assert.equal(readJson(pathsB.idleSensorStatePath).lastWakeAt, t1, 'B 的状态不被 A 的 tick 改写');
    const diag = service.diagnostics();
    const entryA = diag.archives.find((item) => item.archiveId === a.archiveId);
    const entryB = diag.archives.find((item) => item.archiveId === b.archiveId);
    const entryC = diag.archives.find((item) => item.archiveId === unbound.archiveId);
    assert.equal(entryA.idle.lastWakeAt, t2);
    assert.equal(entryB.idle.lastWakeAt, t1);
    assert.equal(entryC.idle.lastOutcome, 'unbound');
    assert.equal(entryC.idle.sensorStateStatus, 'missing');

    // 仍然只有一个 timer（timers 注入验证 start 只注册 1 个 interval，且无新增 source setInterval）
    const intervals = [];
    const timers = {
      setInterval(fn, ms) { const h = { fn, ms, unref() {} }; intervals.push(h); return h; },
      clearInterval() {},
      setImmediate(fn) { const h = { fn, unref() {} }; return h; },
      clearImmediate() {},
    };
    const timed = createBackgroundService({ store, dataDir, clock, timers });
    try {
      timed.start({ runStartup: false });
      assert.equal(intervals.length, 1, '仍只有原有单个 setInterval');
      timed.dispose();
    } finally {
      timed.dispose();
    }
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('唯一脉冲睡眠相位门控：asleep/waking 不主动 wake；drowsy 按既有可 wake；无新 timer', async () => {
  const ctx = setupPulse();
  const { t, state, archive, paths, calls, service } = ctx;
  try {
    const t0 = state.now;
    await service.tickArchive(archive.archiveId, { now: t0 });

    // asleep：即使 sensor 变化也不 wake
    recordWorldSleep({ runtimeDir: archive.runtimeDir, at: t0, now: t0 });
    state.now = t0 + 60;
    changeSnapshot(archive.runtimeDir, { emotion: { emo_joy: 0.3 }, world: { weather: '雨', daypart: '夜晚' } });
    const asleepTick = await service.tickArchive(archive.archiveId, { now: state.now });
    assert.equal(asleepTick.ok, true, JSON.stringify(asleepTick));
    assert.equal(asleepTick.idle.lastOutcome, 'sleeping');
    assert.equal(asleepTick.idle.lastReason, 'sleeping');
    assert.equal(asleepTick.idle.lastWakeAt, null);
    assert.equal(calls.length, 0, 'asleep 不主动 idle wake');
    assert.equal(readJson(paths.idleSensorStatePath).lastResult, 'sleeping');

    // waking：刚醒有睡眠惯性，不触发主动空闲；后续普通回合不受影响（另测）
    recordWorldWake({ runtimeDir: archive.runtimeDir, at: state.now, now: state.now });
    state.now += 60;
    changeSnapshot(archive.runtimeDir, { emotion: { emo_joy: 0.25 }, world: { weather: '雪', daypart: '清晨' } });
    const wakingTick = await service.tickArchive(archive.archiveId, { now: state.now });
    assert.equal(wakingTick.ok, true, JSON.stringify(wakingTick));
    assert.equal(wakingTick.idle.lastOutcome, 'waking');
    assert.equal(wakingTick.idle.lastReason, 'waking-settling');
    assert.equal(wakingTick.idle.lastWakeAt, null);
    assert.equal(calls.length, 0, 'waking 不主动 idle wake');
    assert.equal(readJson(paths.idleSensorStatePath).lastResult, 'waking');

    // waking→awake：恢复按既有变化才 wake
    settleWaking({ runtimeDir: archive.runtimeDir, at: state.now + 10, now: state.now + 10 });
    state.now += 60;
    changeSnapshot(archive.runtimeDir, { emotion: { emo_joy: 0.2 }, world: { weather: '晴', daypart: '清晨' } });
    const awakeTick = await service.tickArchive(archive.archiveId, { now: state.now });
    assert.equal(awakeTick.ok, true, JSON.stringify(awakeTick));
    assert.equal(awakeTick.idle.lastOutcome, 'wake-called', JSON.stringify(awakeTick.idle.gaps));
    assert.equal(calls.length, 1);

    // drowsy：仍能说话，按既有门控可 wake
    markDrowsy({ runtimeDir: archive.runtimeDir, at: state.now + 10, now: state.now + 10 });
    state.now += 60;
    changeSnapshot(archive.runtimeDir, { emotion: { emo_joy: 0.15 }, world: { weather: '阴', daypart: '上午' } });
    const drowsyTick = await service.tickArchive(archive.archiveId, { now: state.now });
    assert.equal(drowsyTick.ok, true, JSON.stringify(drowsyTick));
    assert.equal(drowsyTick.idle.lastOutcome, 'wake-called', JSON.stringify(drowsyTick.idle.gaps));
    assert.equal(calls.length, 2, 'drowsy 不阻止既有 idle 门控');
    assert.equal(existsSync(sleepWakePath(archive.runtimeDir)), true);
  } finally {
    service.dispose();
    t.cleanup();
  }
});
