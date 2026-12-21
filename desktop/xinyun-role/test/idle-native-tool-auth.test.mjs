/**
 * test/idle-native-tool-auth.test.mjs —— 主路径工具权限归 DSH 原生权限：
 * LoopBridge.sayIdleTool / buildIdlePrompt nativeToolAuth / runIdleWake 跳过自建同意门 /
 * handler 与 index 默认接线。全部 fake，不调真实模型/工具/真实档案，不写真实 DSH，不新增 timer。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { apply, LoopBridge, bindSession } from '../index.js';
import { dataDir as realDataDir, tempRoot, makeStore, makeMachine, runThrough } from './_fixtures.mjs';
import { readActivitySensor } from '../lib/activity-sensor.js';
import { buildIdleCandidates } from '../lib/idle-candidates.js';
import { grantIdleCapability, idleConsentPath, loadIdleConsent } from '../lib/idle-consent.js';
import { buildIdlePrompt } from '../lib/idle-prompt.js';
import { runIdleWake } from '../lib/idle-wake.js';
import { createIdleWakeHandler, idleOutboxPath } from '../lib/idle-wake-wire.js';

const NOW = 1797676813;

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function snapshotOf() {
  const axes = { S1: 20, S2: -10, S3: 30, S4: -40, S5: 50, S6: -60, S7: 70, S8: -80, P1: 10, P2: -20, P3: 30, P4: -40, P5: 50, P6: -30, P7: 20 };
  return {
    schema: 'snapshot/1',
    at: NOW,
    turn: 3,
    classId: 'RLRLRLRL',
    initParams: { axes, axisValues: { ...axes } },
    character: {
      emotion: { emo_joy: 1, emo_sadness: 0.9, emo_acceptance: 0.5, emo_disgust: 0.2, emo_fear: 0.1, emo_anger: 0.02, emo_surprise: 0.1, emo_relief: 0, emo_approach: 0.6, emo_distance: 0.07 },
      affection: { aff_intimacy: 0.4, aff_trust: 0.36, aff_commitment: 0.08, aff_longing: 0.56, aff_attach_anx: 0.41, aff_attach_avo: 0.25 },
      derived: { valence: 0.43, ambivalence: 0.32, arousal: 0.67 },
    },
    world: { nature: '山地', civ: '孤居', sync: false, seed: 'idle-native-tool-seed', section: '用户的天气：阴；现在：夜晚', weather: '阴', daypart: '夜晚', mode: 'offline' },
  };
}

function writeRuntime(runtimeDir, dataDir) {
  mkdirSync(join(runtimeDir, 'turns'), { recursive: true });
  mkdirSync(join(runtimeDir, 'cache'), { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  copyFileSync(join(realDataDir, 'preset-axis.json'), join(dataDir, 'preset-axis.json'));
  copyFileSync(join(realDataDir, 'self-act-config.json'), join(dataDir, 'self-act-config.json'));
  writeJson(join(runtimeDir, 'snapshot.json'), snapshotOf());
  writeJson(join(runtimeDir, 'turns', '0003.json'), {
    schema: 'xinyun-turn/v1', turn: 3, at: NOW - 600, user: '我回来了，带你去看海。', her: ['好啊。'],
  });
  writeJson(join(runtimeDir, 'expectations.json'), {
    kind: 'expectation-store',
    records: [{ id: 'e1', what: '一起去看海', state: 'pending', dueAt: (NOW + 3600) * 1000, kind: 'explicit', weight: 0.5 }],
  });
  writeJson(join(runtimeDir, 'expectation-chains.json'), {
    kind: 'expectation-chain-store', version: 'expectation-chain/v1',
    chains: [{ id: 'exp:a', topic: '一起去看海', status: 'open', points: [{ at: NOW - 100 }], lastAt: NOW - 100, expiresAt: NOW + 100000 }],
  });
  writeJson(join(runtimeDir, 'cache', 'hibernate.json'), {
    schema: 'cache-partition/v1', owner: 'hibernate',
    entries: [{
      trace: { trigger: 'turn.commit', at: NOW - 600, seq: 0 }, owner: 'hibernate', created: NOW - 600,
      data: { hibernating: false, lastSeenAt: NOW - 600, fallAsleepAt: null, wokeAt: null, asleepSeconds: 0, offlineDays: null },
    }],
  });
}

async function sealedFixture(prefix) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, archive };
}

function activeState({ archiveId, sessionId, agent }) {
  return {
    archiveId, sessionId, agent,
    released: false, aborted: false, scopeTornDown: false, turnDraft: null,
  };
}

function makeFakeAgent(overrides = {}) {
  const calls = [];
  const session = { id: 'sess-native-tool', events: [], append() { throw new Error('sayIdleTool 不得调用 session.append'); } };
  const agent = {
    id: 'sess-native-tool',
    session,
    status: 'idle',
    followup(message) { calls.push(message); },
    ...overrides,
  };
  return { agent, calls, session };
}

function makeWakeFixture(prefix, options = {}) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const runtimeDir = join(root, 'runtime');
  const dataDir = join(root, 'data');
  writeRuntime(runtimeDir, dataDir);
  const tools = options.tools ?? [
    { name: 'bilibili.browse', description: '打开 B 站看首页', parameters: { type: 'object' } },
  ];
  const sensation = readActivitySensor({ runtimeDir, dataDir, now: NOW, tools });
  const candidates = buildIdleCandidates({ now: NOW, dataDir, runtimeDir, tools });
  const payload = {
    archiveId: options.archiveId ?? 'arc-native',
    runtimeDir,
    now: NOW,
    sensation,
    changes: [{ kind: 'world', text: '【变化】世界／时段有变化' }],
    candidates,
  };
  return {
    root, runtimeDir, dataDir, payload, sensation, changes: payload.changes, candidates,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function fakeLlm(reply, calls = []) {
  return {
    async complete(request) {
      calls.push(request);
      return typeof reply === 'function' ? reply(request) : reply;
    },
  };
}

test('LoopBridge.sayIdleTool：followup 一次注入 xinyun-idle/notice 能力使用上下文；不调 tools.execute、不写 session；无活跃会话 gap', async () => {
  const { t, store, archive } = await sealedFixture('xinyun-native-tool-say-');
  const executeCalls = [];
  const ctx = { get: (name) => (name === 'tools' ? { execute: async (input) => { executeCalls.push(input); return { results: [] }; } } : null) };
  const bridge = new LoopBridge({ ctx, store, dataDir: join(t.dir, 'data') });
  try {
    const { agent, calls, session } = makeFakeAgent();
    bindSession({ store, archiveId: archive.archiveId, sessionId: 'sess-native-tool' });
    bridge.sessions.set('sess-native-tool', activeState({ archiveId: archive.archiveId, sessionId: 'sess-native-tool', agent }));

    const result = bridge.sayIdleTool(archive.archiveId, {
      tool: 'bilibili.browse',
      args: { keyword: '猫', path: 'C:\\Users\\me\\secret.json', token: 'api_key=topsecret' },
      reason: '看看 B 站 C:\\Users\\me\\secret.json api_key=topsecret',
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.sessionId, 'sess-native-tool');
    assert.equal(result.queued, true);
    assert.equal(calls.length, 1, 'followup 只调用一次');
    const message = calls[0];
    assert.match(message.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u);
    assert.equal(message.role, 'user');
    assert.equal(message.source.kind, 'xinyun-idle');
    assert.equal(message.source.form, 'notice');
    assert.equal(typeof message.source.summary, 'string');
    assert.equal(message.source.summary.length > 0 && message.source.summary.length <= 80, true);
    const text = message.content[0].text;
    assert.match(text, /能力 bilibili\.browse/u);
    assert.match(text, /请按系统工具权限正常调用它/u);
    assert.match(text, /若系统要求授权，按流程请求用户/u);
    assert.match(text, /如果不需要就自然说明/u);
    assert.match(text, /不要伪造执行结果/u);
    assert.match(text, /看看 B 站/u);
    assert.equal(text.includes('topsecret'), false);
    assert.equal(text.includes('secret.json'), false);
    assert.equal(text.includes('（内部路径）'), true);
    assert.equal(session.events.length, 0, '不得 append 或伪造 session 事件');
    assert.equal(executeCalls.length, 0, '不得直接调用 tools.execute');

    // 截断：长 reason + 长 args 总文本 ≤800 且含省略号
    bridge.sayIdleTool(archive.archiveId, {
      tool: 'bilibili.browse',
      args: { keyword: '甲'.repeat(1200) },
      reason: '乙'.repeat(1200),
    });
    const longText = calls[1].content[0].text;
    assert.equal(longText.length <= 800, true, `总长度应 ≤800，实得 ${longText.length}`);
    assert.equal(longText.includes('…'), true);

    // 无活跃会话 / 非法参数 ⇒ 结构化 gap，不调用 followup
    const fresh = new LoopBridge({ store, dataDir: join(t.dir, 'data') });
    try {
      const none = fresh.sayIdleTool(archive.archiveId, { tool: 'bilibili.browse', args: {} });
      assert.equal(none.ok, false);
      assert.equal(typeof none.gap, 'string');
    } finally {
      fresh.dispose();
    }
    assert.equal(bridge.sayIdleTool(archive.archiveId, { tool: 'bad name', args: {} }).ok, false);
    assert.equal(bridge.sayIdleTool(archive.archiveId, { tool: 'bilibili.browse', args: [] }).ok, false);
    assert.equal(bridge.sayIdleTool(archive.archiveId, null).ok, false);
    assert.equal(calls.length, 2, '无效调用不 followup');

    agent.status = 'running';
    const busy = bridge.sayIdleTool(archive.archiveId, { tool: 'bilibili.browse', args: {} });
    assert.equal(busy.ok, false);
    assert.match(busy.gap, /正忙/u);
    assert.equal(calls.length, 2);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('buildIdlePrompt nativeToolAuth：true 时 needsConsent 候选标 native-tool/DSH 原生权限说明；false 保持旧 ask-consent 口径', () => {
  const sensor = {
    now: NOW,
    axes: { items: [] }, emotion: { text: '' }, affection: { text: '' },
    world: { text: '' }, sleep: { text: '' }, lastUserActivity: null,
    expectations: { text: '' }, chains: { text: '' }, changes: [],
  };
  const candidates = [
    { id: 'message', name: 'message', kind: 'builtin', available: true, needsConsent: false, execution: 'direct' },
    { id: 'bilibili.browse', name: 'bilibili.browse', kind: 'capability', label: 'bilibili.browse', available: true, needsConsent: true, execution: 'consent-required' },
  ];

  const legacy = buildIdlePrompt({ sensor, candidates, now: NOW });
  assert.equal(legacy.nativeToolAuth, false);
  const legacyRow = legacy.annotatedCandidates.find((row) => row.id === 'bilibili.browse');
  assert.equal(legacyRow.execution, 'ask-consent');
  assert.equal(legacy.consentRequired.includes('bilibili.browse'), true);
  assert.match(legacy.text, /还没征得他同意：现在不能直接做/u);
  assert.equal(legacy.text.includes('DSH 原生权限管理'), false);

  const native = buildIdlePrompt({ sensor, candidates, now: NOW, nativeToolAuth: true });
  assert.equal(native.nativeToolAuth, true);
  const nativeRow = native.annotatedCandidates.find((row) => row.id === 'bilibili.browse');
  assert.equal(nativeRow.execution, 'native-tool');
  assert.deepEqual(native.consentRequired, []);
  assert.match(native.text, /由 DSH 原生权限管理：首次使用会请求用户授权，之后仅提示；可以直接选择 tool 动作/u);
  assert.equal(native.text.includes('还没征得他同意'), false);
  assert.equal(native.text.includes('只能先问用户是否允许用该能力'), false);
  assert.match(native.text, /可以直接选择 tool 动作/u);
});


test('runIdleWake：能力级同意是硬门，nativeToolAuth=true 也不绕过', async () => {
  const fx = makeWakeFixture('xinyun-cap-gate-wake-');
  try {
    const executed = [];
    const reply = JSON.stringify({ action: 'tool', tool: 'bilibili.browse', args: { keyword: '猫' } });
    const denied = await runIdleWake({
      ...fx.payload, runtimeDir: fx.runtimeDir, dataDir: fx.dataDir,
      llm: fakeLlm(reply), nativeToolAuth: true,
      executeTool: (args) => { executed.push(args); },
    });
    assert.equal(denied.ok, false, JSON.stringify(denied));
    assert.deepEqual(denied.consent, { state: 'consent-required' });
    assert.equal(denied.executed, false);
    assert.equal(executed.length, 0);

    grantIdleCapability({ runtimeDir: fx.runtimeDir, capabilityId: 'tool:bilibili.browse', label: 'bilibili.browse', grantedBy: 'user', now: NOW });
    const granted = await runIdleWake({
      ...fx.payload, runtimeDir: fx.runtimeDir, dataDir: fx.dataDir,
      llm: fakeLlm(reply), nativeToolAuth: true,
      executeTool: (args) => { executed.push(args); },
    });
    assert.equal(granted.ok, true, JSON.stringify(granted));
    assert.equal(granted.executed, true);
    assert.deepEqual(granted.consent, { state: 'granted' });
    assert.equal(executed.length, 1);
  } finally { fx.cleanup(); }
});

test('createIdleWakeHandler：未同意不调 sayIdleTool；能力授权后默认交回 sayIdleTool', async () => {
  const fx = makeWakeFixture('xinyun-cap-gate-wire-');
  try {
    const toolsCalls = [];
    const sayToolCalls = [];
    const ctx = {
      get(name) {
        if (name === 'tools') return { execute: async (input) => { toolsCalls.push(input); return { results: [] }; } };
        return null;
      },
    };
    const loopBridge = {
      async sayIdleTool(archiveId, input) {
        sayToolCalls.push({ archiveId, input });
        return { ok: true, sessionId: 'sess-cap-wire', queued: true };
      },
    };
    const reply = JSON.stringify({ action: 'tool', tool: 'bilibili.browse', args: { keyword: '猫' } });
    const handler = createIdleWakeHandler({
      ctx, dataDir: fx.dataDir, llm: fakeLlm(reply), loopBridge: () => loopBridge,
    });
    const denied = await handler(fx.payload);
    assert.equal(denied.ok, false, JSON.stringify(denied));
    assert.equal(sayToolCalls.length, 0);
    assert.equal(toolsCalls.length, 0);

    grantIdleCapability({ runtimeDir: fx.runtimeDir, capabilityId: 'tool:bilibili.browse', label: 'bilibili.browse', grantedBy: 'user', now: NOW });
    const granted = await handler(fx.payload);
    assert.equal(granted.ok, true, JSON.stringify(granted));
    assert.equal(granted.executed, true);
    assert.equal(sayToolCalls.length, 1);
    assert.equal(toolsCalls.length, 0);
    assert.equal(granted.notice?.delivered, true);
    const outbox = JSON.parse(readFileSync(idleOutboxPath(fx.runtimeDir), 'utf8'));
    assert.equal(outbox.entries.length, 1);
    assert.equal(outbox.entries[0].kind, 'notice');
    assert.match(outbox.entries[0].messages[0], /自主使用能力/u);
    assert.match(outbox.entries[0].messages[0], /bilibili\.browse/u);
  } finally { fx.cleanup(); }
});
