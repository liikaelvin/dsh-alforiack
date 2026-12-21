/**
 * test/idle-wake-integration.test.mjs —— 真实模块级集成验证：
 * BackgroundService（createBackgroundService + 真实 _tickIdleSensor）
 *   → 默认 createIdleWakeHandler（idle-wake-wire）
 *   → 决策层 runIdleWake（idle-wake）
 *   → 真实 outbox / 同意运行态落盘。
 *
 * 只使用临时档案/临时 dataDir 与注入 fake llm；不调真实模型/网络，不写真实档案/DSH。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { dataDir as realDataDir, makeStore, tempRoot } from './_fixtures.mjs';
import { apply } from '../index.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { bindSession } from '../lib/session-binding.js';
import { createBackgroundService } from '../lib/background-service.js';
import { readActivitySensor } from '../lib/activity-sensor.js';
import { buildIdleCandidates } from '../lib/idle-candidates.js';
import {
  createIdleWakeHandler,
  idleOutboxPath,
  loadIdleOutbox,
  IDLE_OUTBOX_SCHEMA,
  IDLE_OUTBOX_VERSION,
} from '../lib/idle-wake-wire.js';
import { idleConsentPath, loadIdleConsent } from '../lib/idle-consent.js';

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

function writeExpectations(runtimeDir, now, what = '一起去看海') {
  writeJson(join(runtimeDir, 'expectations.json'), {
    kind: 'expectation-store',
    records: [
      { id: 'e1', what: '一起去看海', state: 'pending', dueAt: (now + 3600) * 1000, kind: 'explicit', weight: 0.5 },
      ...(what === '一起去看海' ? [] : [
        { id: 'e2', what, state: 'pending', dueAt: (now + 7200) * 1000, kind: 'explicit', weight: 0.4 },
      ]),
    ],
  });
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
  writeExpectations(runtimeDir, now);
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

function setupIntegration(options = {}) {
  const t = tempRoot('xinyun-idle-integration-');
  const state = { now: options.now ?? BASE_NOW };
  const clock = () => state.now;
  const store = makeStore(t.archivesRoot, { clock });
  const dataDir = options.dataDir ?? makeDataDir(t.dir, {
    enabled: options.enabled === undefined ? true : options.enabled,
    proactiveRaw: options.proactiveRaw ?? null,
  });
  const archive = store.create({ id: options.archiveId ?? 'arc-int', name: '小云' });
  const paths = xinyunPaths(archive.runtimeDir);
  writeRuntime(archive.runtimeDir, state.now);
  if (options.bind !== false) {
    bindSession({ store, archiveId: archive.archiveId, sessionId: `sess-${archive.archiveId}` });
  }
  const tools = options.tools ?? [
    { name: 'bilibili.browse', description: '打开 B 站看首页', parameters: { type: 'object' } },
  ];
  const llmCalls = [];
  const reply = options.reply ?? JSON.stringify({ action: 'message', messages: ['我回来了，带你去看海。'] });
  const llm = options.llm ?? {
    async complete(args) {
      llmCalls.push(args);
      return typeof reply === 'function' ? reply(args) : reply;
    },
  };
  const handler = createIdleWakeHandler({
    ctx: options.ctx ?? null,
    dataDir,
    llm,
  });
  const wakes = [];
  const results = [];
  const onIdleWake = async (payload) => {
    wakes.push(payload);
    const result = await handler(payload);
    results.push(result);
    return result;
  };
  const service = createBackgroundService({
    store,
    dataDir,
    clock,
    onIdleWake,
    idleToolsProvider: () => tools,
    ...(options.serviceOptions ?? {}),
  });
  return {
    t, state, clock, store, dataDir, archive, paths, tools, llmCalls, wakes, results, service,
    cleanup() {
      service.dispose();
      t.cleanup();
    },
  };
}

test('模块集成：基线不 wake→真实文件变化仅 wake 一次→默认 handler 落 outbox pending，诊断一致且无重复 wake', async () => {
  const fx = setupIntegration({
    reply: JSON.stringify({ action: 'message', messages: ['我回来了，带你去看海。'] }),
  });
  const { t, state, archive, paths, llmCalls, wakes, results, service } = fx;
  const runtimeDir = archive.runtimeDir;
  try {
    // 1) 首次 tick 只建基线：不调 onIdleWake / 模型 / outbox
    const t0 = state.now;
    const baseline = await service.tickArchive(archive.archiveId, { now: t0 });
    assert.equal(baseline.ok, true, JSON.stringify(baseline));
    assert.equal(wakes.length, 0, '基线不调用 onIdleWake');
    assert.equal(llmCalls.length, 0, '基线不调用模型');
    assert.equal(existsSync(paths.idleOutboxPath), false, '基线不写 outbox');
    assert.equal(baseline.idle.lastOutcome, 'baseline');
    assert.equal(baseline.idle.lastWakeAt, null);
    let diag = service.diagnostics();
    assert.equal(diag.idle.enabled, true);
    assert.equal(diag.idle.lastWakeAt, null);
    assert.equal(diag.idle.lastOutcome, 'baseline');

    // 2) 改变真实可感知文件（expectations.json 多一条 pending 期待）→ 再 tick
    const t1 = t0 + 60;
    state.now = t1;
    writeExpectations(runtimeDir, t1, '一起去看海·再看一次日落');
    const woken = await service.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(woken.ok, true, JSON.stringify(woken));
    assert.equal(wakes.length, 1, '有变化时只调用一次 onIdleWake');
    assert.equal(llmCalls.length, 1, '模型只调用一次');
    assert.equal(wakes[0].archiveId, archive.archiveId);
    assert.equal(wakes[0].runtimeDir, runtimeDir);
    assert.equal(wakes[0].now, t1);
    assert.equal(wakes[0].changes.some((change) => change.kind === 'expectations'), true);
    assert.equal(wakes[0].candidates.candidates.some((item) => item.id === 'bilibili.browse' && item.needsConsent === true), true);
    assert.equal(woken.idle.lastOutcome, 'wake-called');
    assert.equal(woken.idle.lastWakeAt, t1);
    assert.equal(results[0].kind, 'message');
    assert.equal(results[0].delivered, false, 'UI 未接：默认交付不假装已读');
    assert.equal(results[0].gaps.some((gap) => gap.includes('UI 未接')), true);

    // outbox 真实落盘：pending、内容与时刻准确、无 tmp 残留、不含内部路径
    assert.equal(existsSync(paths.idleOutboxPath), true);
    const loadedOutbox = loadIdleOutbox({ runtimeDir });
    assert.equal(loadedOutbox.status, 'ok', JSON.stringify(loadedOutbox));
    assert.equal(loadedOutbox.state.schema, IDLE_OUTBOX_SCHEMA);
    assert.equal(loadedOutbox.state.version, IDLE_OUTBOX_VERSION);
    assert.equal(loadedOutbox.state.entries.length, 1);
    assert.deepEqual(loadedOutbox.state.entries[0], {
      kind: 'message',
      messages: ['我回来了，带你去看海。'],
      tool: null,
      at: t1,
      status: 'pending',
    });
    assert.equal(readdirSync(dirname(paths.idleOutboxPath)).some((name) => name.endsWith('.tmp')), false, '无 tmp 残留');
    assert.equal(readFileSync(paths.idleOutboxPath, 'utf8').includes(t.dir), false, 'outbox 不得含内部路径');
    // 同意运行态未被 message 动作触碰
    assert.equal(existsSync(idleConsentPath(runtimeDir)), false);
    assert.equal(loadIdleConsent({ runtimeDir }).status, 'missing');

    // diagnostics：idle lastWakeAt/lastOutcome 与持久态一致、脱敏
    diag = service.diagnostics();
    assert.equal(diag.idle.enabled, true);
    assert.equal(diag.idle.lastWakeAt, t1);
    assert.equal(diag.idle.lastOutcome, 'wake-called');
    assert.equal(diag.idle.sensorStateStatus, 'ok');
    const entry = diag.archives.find((item) => item.archiveId === archive.archiveId);
    assert.equal(entry.idle.lastWakeAt, t1);
    assert.equal(entry.idle.lastOutcome, 'wake-called');
    assert.equal(entry.idle.sensorStateStatus, 'ok');
    assert.equal(JSON.stringify({ top: diag.idle, archive: entry.idle, tick: woken.idle }).includes(t.dir), false);
    const persisted = JSON.parse(readFileSync(paths.idleSensorStatePath, 'utf8'));
    assert.equal(persisted.lastResult, 'wake-called');
    assert.equal(persisted.lastWakeAt, t1);

    // 3) 同一状态再 tick：没有第二次 wake/模型调用/outbox 追加
    const t2 = t1 + 300;
    state.now = t2;
    const again = await service.tickArchive(archive.archiveId, { now: t2 });
    assert.equal(again.ok, true);
    assert.equal(again.idle.lastOutcome, 'no-change');
    assert.equal(again.idle.lastWakeAt, t1, 'lastWakeAt 保持上次唤醒时刻');
    assert.equal(wakes.length, 1, '不得第二次 wake');
    assert.equal(llmCalls.length, 1, '不得第二次调模型');
    assert.equal(loadIdleOutbox({ runtimeDir }).state.entries.length, 1, 'outbox 不得重复追加');
    diag = service.diagnostics();
    assert.equal(diag.idle.lastWakeAt, t1);
    assert.equal(diag.idle.lastOutcome, 'no-change');
  } finally {
    fx.cleanup();
  }
});

test('模块集成：master 关闭（proactive-config.enabled=false）不 wake/不写 outbox/不调模型；enabled=true 才走', async () => {
  const fx = setupIntegration({ enabled: false });
  const { t, state, archive, paths, dataDir, llmCalls, wakes, service } = fx;
  const runtimeDir = archive.runtimeDir;
  try {
    const t0 = state.now;
    const baseline = await service.tickArchive(archive.archiveId, { now: t0 });
    assert.equal(baseline.ok, true, JSON.stringify(baseline));
    assert.equal(wakes.length, 0);

    // 关闭时有真实变化：过门拒绝，不 wake / 不调模型 / 不写 outbox
    const t1 = t0 + 60;
    state.now = t1;
    writeExpectations(runtimeDir, t1, '关闭期间的新期待');
    const gated = await service.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(gated.ok, true, '调度 tick 不因门关闭失败');
    assert.equal(wakes.length, 0, 'master 关闭不得 wake');
    assert.equal(llmCalls.length, 0, 'master 关闭不得调模型');
    assert.equal(existsSync(paths.idleOutboxPath), false, 'master 关闭不得写 outbox');
    assert.equal(gated.idle.enabled, false);
    assert.equal(gated.idle.lastOutcome, 'gate-disabled');
    assert.equal(gated.idle.lastWakeAt, null);
    assert.equal(gated.idle.gaps.some((gap) => gap.includes('proactive-config.json')), true);
    const diagOff = service.diagnostics();
    assert.equal(diagOff.idle.enabled, false);
    assert.equal(diagOff.idle.lastOutcome, 'gate-disabled');
    assert.equal(diagOff.idle.gaps.some((gap) => gap.includes('proactive-config.json')), true);

    // 打开开关：关闭期间的基线已更新 ⇒ 同一状态不补演；新变化才走完整链
    writeJson(join(dataDir, 'proactive-config.json'), { schema: 'proactive-config/1', enabled: true });
    const t2 = t1 + 60;
    state.now = t2;
    const noReplay = await service.tickArchive(archive.archiveId, { now: t2 });
    assert.equal(noReplay.idle.enabled, true);
    assert.equal(noReplay.idle.lastOutcome, 'no-change');
    assert.equal(wakes.length, 0, '打开开关不补演旧变化');
    assert.equal(existsSync(paths.idleOutboxPath), false);

    const t3 = t2 + 60;
    state.now = t3;
    writeExpectations(runtimeDir, t3, '打开后的新期待');
    const woken = await service.tickArchive(archive.archiveId, { now: t3 });
    assert.equal(woken.ok, true, JSON.stringify(woken));
    assert.equal(wakes.length, 1);
    assert.equal(llmCalls.length, 1);
    assert.equal(woken.idle.enabled, true);
    assert.equal(woken.idle.lastOutcome, 'wake-called');
    assert.equal(woken.idle.lastWakeAt, t3);
    const loadedOutbox = loadIdleOutbox({ runtimeDir });
    assert.equal(loadedOutbox.status, 'ok');
    assert.equal(loadedOutbox.state.entries.length, 1);
    assert.equal(loadedOutbox.state.entries[0].status, 'pending');
    assert.equal(loadedOutbox.state.entries[0].at, t3);
    assert.deepEqual(loadedOutbox.state.entries[0].messages, ['我回来了，带你去看海。']);
    const diagOn = service.diagnostics();
    assert.equal(diagOn.idle.enabled, true);
    assert.equal(diagOn.idle.lastWakeAt, t3);
    assert.equal(diagOn.idle.lastOutcome, 'wake-called');
  } finally {
    fx.cleanup();
  }
});

test('模块集成：ask-consent 只写 pending 同意请求 + outbox 请求消息，不执行工具/不写 consent.tools', async () => {
  const executed = [];
  const fakeCtx = {
    get(name) {
      if (name === 'tools') {
        return {
          execute: async (input) => {
            executed.push(input);
            return { results: [] };
          },
        };
      }
      if (name === 'agents') return { get: () => ({ session: { id: `sess-arc-int` } }) };
      return null;
    },
  };
  const fx = setupIntegration({
    reply: JSON.stringify({ action: 'ask-consent', tool: 'bilibili.browse', messages: ['可以让我看看 B 站吗？'] }),
    ctx: fakeCtx,
  });
  const { t, state, archive, paths, llmCalls, wakes, results, service } = fx;
  const runtimeDir = archive.runtimeDir;
  try {
    const t0 = state.now;
    await service.tickArchive(archive.archiveId, { now: t0 });
    assert.equal(wakes.length, 0);

    const t1 = t0 + 60;
    state.now = t1;
    writeExpectations(runtimeDir, t1, '想一起看 B 站');
    const woken = await service.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(woken.ok, true, JSON.stringify(woken));
    assert.equal(wakes.length, 1);
    assert.equal(llmCalls.length, 1);
    assert.equal(executed.length, 0, 'ask-consent 绝不调用 tools.execute');
    assert.equal(woken.idle.lastOutcome, 'wake-called');
    assert.equal(woken.idle.lastWakeAt, t1);
    assert.equal(results[0].kind, 'ask-consent');
    assert.equal(results[0].tool, 'bilibili.browse');
    assert.deepEqual(results[0].consent, { state: 'consent-required' });
    assert.equal(results[0].executed, undefined, 'ask-consent 无执行标记');

    // 同意运行态：只有 pending 请求，tools 仍为空（模型不能自授）
    assert.equal(existsSync(idleConsentPath(runtimeDir)), true);
    const loadedConsent = loadIdleConsent({ runtimeDir });
    assert.equal(loadedConsent.status, 'ok', JSON.stringify(loadedConsent));
    assert.deepEqual(loadedConsent.state.tools, {});
    assert.equal(loadedConsent.state.pending.length, 1);
    assert.deepEqual(loadedConsent.state.pending[0], {
      tool: 'bilibili.browse',
      capabilityId: 'tool:bilibili.browse',
      label: '工具：bilibili.browse',
      requestedAt: t1,
      requestedBy: 'role',
    });

    // outbox：ask-consent 请求消息 pending，带 tool
    const loadedOutbox = loadIdleOutbox({ runtimeDir });
    assert.equal(loadedOutbox.status, 'ok', JSON.stringify(loadedOutbox));
    assert.equal(loadedOutbox.state.entries.length, 1);
    assert.deepEqual(loadedOutbox.state.entries[0], {
      kind: 'ask-consent',
      messages: ['可以让我看看 B 站吗？'],
      tool: 'bilibili.browse',
      at: t1,
      status: 'pending',
    });

    const diag = service.diagnostics();
    assert.equal(diag.idle.lastWakeAt, t1);
    assert.equal(diag.idle.lastOutcome, 'wake-called');
    assert.equal(existsSync(paths.idleOutboxPath), true);
  } finally {
    fx.cleanup();
  }
});

test('模块集成：模型返回 none 时过门只调一次模型，不写 outbox/同意/日记', async () => {
  const fx = setupIntegration({ reply: JSON.stringify({ action: 'none' }) });
  const { state, archive, paths, llmCalls, wakes, results, service } = fx;
  const runtimeDir = archive.runtimeDir;
  try {
    const t0 = state.now;
    await service.tickArchive(archive.archiveId, { now: t0 });
    const t1 = t0 + 60;
    state.now = t1;
    writeExpectations(runtimeDir, t1, '无动作测试');
    const woken = await service.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(woken.ok, true, JSON.stringify(woken));
    assert.equal(wakes.length, 1);
    assert.equal(llmCalls.length, 1);
    assert.equal(results[0].ok, true);
    assert.equal(results[0].kind, 'none');
    assert.equal(woken.idle.lastOutcome, 'wake-called');
    assert.equal(woken.idle.lastWakeAt, t1);
    assert.equal(existsSync(paths.idleOutboxPath), false, 'none 不写 outbox');
    assert.equal(existsSync(idleConsentPath(runtimeDir)), false, 'none 不写同意');
    assert.equal(existsSync(join(runtimeDir, 'diary')), false, 'none 不写日记');
  } finally {
    fx.cleanup();
  }
});

test('index 默认装配：onIdleWake 默认接入 createIdleWakeHandler（非 null），可经假宿主 ctx LLM 直接调用落 outbox', async () => {
  const indexUrl = new URL('../index.js', import.meta.url);
  const source = readFileSync(indexUrl, 'utf8');
  assert.match(source, /createIdleWakeHandler\s*\(/u, 'index 导入并调用 createIdleWakeHandler');
  assert.match(source, /onIdleWake:\s*idleWakeHandler/u, '默认把 idleWakeHandler 装配给 BackgroundService');
  assert.equal(/onIdleWake:\s*null/u.test(source), false, 'index 不得以 null 覆盖默认 onIdleWake');
  assert.match(source, /configuredOnIdleWake === null\s*\?\s*null/u, '显式 onIdleWake:null 仍可关闭');

  const t = tempRoot('xinyun-idle-index-wire-');
  const dataDir = makeDataDir(t.dir, { enabled: true });
  const archivesRoot = join(t.dir, 'archives');
  const homedir = join(t.dir, 'home');
  mkdirSync(archivesRoot, { recursive: true });
  mkdirSync(homedir, { recursive: true });
  const runtimeDir = join(t.dir, 'runtime');
  writeRuntime(runtimeDir, BASE_NOW);
  writeJson(join(runtimeDir, 'xinyun', 'session-binding.json'), {
    schema: 'xinyun-session-binding/v1',
    archiveId: 'arc-index',
    activeSessionId: 'sess-index',
    boundSessionIds: ['sess-index'],
  });

  const streamCalls = [];
  const fakeCtx = {
    get(name) {
      if (name === 'llm') {
        return {
          resolveModelInfo(provider, model) { return { id: model, provider }; },
          stream(request) {
            streamCalls.push(request);
            const text = JSON.stringify({ action: 'message', messages: ['我在这里陪着你。'] });
            return (async function* () {
              yield { type: 'text-delta', text };
              yield { type: 'finish', reason: { kind: 'stop' } };
            })();
          },
        };
      }
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) };
      }
      return null;
    },
  };

  const handle = apply(fakeCtx, { archivesRoot, homedir, dataDir });
  try {
    assert.equal(typeof handle.background.onIdleWake, 'function', 'index 默认 onIdleWake 未被 null 覆盖');
    const tools = [];
    const sensation = readActivitySensor({ runtimeDir, dataDir, now: BASE_NOW, tools });
    const candidates = buildIdleCandidates({ now: BASE_NOW, dataDir, runtimeDir, tools });
    const result = await handle.background.onIdleWake({
      archiveId: 'arc-index',
      runtimeDir,
      now: BASE_NOW,
      changes: [{ kind: 'expectations', text: '【变化】悬着的期待有变化' }],
      sensation,
      candidates,
    });
    assert.equal(streamCalls.length, 1, '经假宿主 ctx.llm 只调用一次模型');
    assert.equal(result.kind, 'message');
    assert.equal(result.delivered, false);
    assert.equal(result.gaps.some((gap) => gap.includes('UI 未接')), true);
    const loadedOutbox = loadIdleOutbox({ runtimeDir });
    assert.equal(loadedOutbox.status, 'ok', JSON.stringify(loadedOutbox));
    assert.equal(loadedOutbox.state.entries.length, 1);
    assert.deepEqual(loadedOutbox.state.entries[0], {
      kind: 'message',
      messages: ['我在这里陪着你。'],
      tool: null,
      at: BASE_NOW,
      status: 'pending',
    });
    assert.equal(existsSync(idleOutboxPath(runtimeDir)), true);
    const disposeResult = handle.dispose();
    assert.deepEqual(disposeResult.errors, []);
  } finally {
    if (!handle.isDisposed()) handle.dispose();
    t.cleanup();
  }
});
