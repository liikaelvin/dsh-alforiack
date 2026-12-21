/**
 * test/idle-say-poc.test.mjs —— 空闲主动消息经 DSH Agent.followup 注入 PoC
 *
 * 仅使用临时档案/临时数据目录与假 LoopBridge state/agent.followup/fake LLM；
 * 不调用真实模型/网络，不写真实档案或真实 DSH，不 append 会话事件。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { apply, LoopBridge, bindSession } from '../index.js';
import { dataDir as realDataDir, makeMachine, makeStore, runThrough, tempRoot } from './_fixtures.mjs';
import { createIdleWakeHandler, idleOutboxPath, loadIdleOutbox } from '../lib/idle-wake-wire.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { readActivitySensor } from '../lib/activity-sensor.js';
import { buildIdleCandidates } from '../lib/idle-candidates.js';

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
    world: { nature: '山地', civ: '孤居', sync: false, seed: 'idle-say-seed', section: '用户的天气：阴；现在：夜晚', weather: '阴', daypart: '夜晚', mode: 'offline' },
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
    archiveId,
    sessionId,
    agent,
    released: false,
    aborted: false,
    scopeTornDown: false,
    turnDraft: null,
  };
}

function makeFakeAgent(overrides = {}) {
  const calls = [];
  const session = { id: 'sess-say', events: [], append() { throw new Error('sayIdle 不得调用 session.append'); } };
  const agent = {
    id: 'sess-say',
    session,
    status: 'idle',
    followup(message) { calls.push(message); },
    ...overrides,
  };
  return { agent, calls, session };
}

test('LoopBridge.sayIdle：经 agent.followup 注入一条 source.kind=xinyun-idle 上下文，不写 session.append', async () => {
  const { t, store, archive } = await sealedFixture('xinyun-say-idle-');
  const bridge = new LoopBridge({ store, dataDir: join(t.dir, 'data') });
  try {
    const { agent, calls, session } = makeFakeAgent();
    bindSession({ store, archiveId: archive.archiveId, sessionId: 'sess-say' });
    bridge.sessions.set('sess-say', activeState({ archiveId: archive.archiveId, sessionId: 'sess-say', agent }));

    const result = bridge.sayIdle(archive.archiveId, ['我回来了。', '带你去看海。']);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.sessionId, 'sess-say');
    assert.equal(result.queued, true);
    assert.equal(calls.length, 1, 'followup 只调用一次');
    const message = calls[0];
    assert.match(message.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u);
    assert.equal(message.role, 'user');
    assert.equal(Array.isArray(message.content), true);
    assert.equal(message.content.length, 1);
    assert.equal(message.content[0].type, 'text');
    assert.match(message.content[0].text, /（这是你在空闲时主动想对他说的话/u);
    assert.match(message.content[0].text, /我回来了。/u);
    assert.match(message.content[0].text, /带你去看海。/u);
    assert.equal(message.source.kind, 'xinyun-idle');
    assert.notEqual(message.source.kind, 'user');
    assert.equal(message.source.form, 'notice');
    assert.equal(typeof message.source.summary, 'string');
    assert.equal(message.source.summary.length > 0 && message.source.summary.length <= 80, true);
    assert.equal(session.events.length, 0, '不得 append 或伪造 session 事件');
    bridge.sayIdle(archive.archiveId, '再来一句');
    assert.equal(calls.length, 2);
    assert.notEqual(calls[0].id, calls[1].id, 'MessageId 每次随机 UUID');
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('LoopBridge.sayIdle：无 state/无绑定/released/agent 正忙/回合进行中/无 followup/throw ⇒ 结构化 gap 不抛', async () => {
  const { t, store, archive } = await sealedFixture('xinyun-say-idle-gap-');
  const bridge = new LoopBridge({ store, dataDir: join(t.dir, 'data') });
  try {
    const noState = bridge.sayIdle(archive.archiveId, 'hi');
    assert.equal(noState.ok, false);
    assert.equal(typeof noState.gap, 'string');

    const { agent, calls } = makeFakeAgent();
    bindSession({ store, archiveId: archive.archiveId, sessionId: 'sess-say' });
    const state = activeState({ archiveId: archive.archiveId, sessionId: 'sess-say', agent });
    bridge.sessions.set('sess-say', state);

    state.released = true;
    assert.equal(bridge.sayIdle(archive.archiveId, 'hi').ok, false);
    state.released = false;

    agent.status = 'running';
    const busy = bridge.sayIdle(archive.archiveId, 'hi');
    assert.equal(busy.ok, false);
    assert.match(busy.gap, /正忙/u);
    agent.status = 'idle';

    state.turnDraft = { turn: 1 };
    const inTurn = bridge.sayIdle(archive.archiveId, 'hi');
    assert.equal(inTurn.ok, false);
    assert.match(inTurn.gap, /回合/u);
    state.turnDraft = null;

    state.agent = { id: 'sess-say', session: agent.session, status: 'idle' };
    assert.equal(bridge.sayIdle(archive.archiveId, 'hi').ok, false);
    state.agent = agent;

    state.agent = {
      ...agent,
      followup() { throw new Error(`boom C:\\Users\\me\\secret.json api_key=topsecret ${t.dir}`); },
    };
    const thrown = bridge.sayIdle(archive.archiveId, 'hi');
    assert.equal(thrown.ok, false);
    assert.equal(thrown.gap.includes('topsecret'), false);
    assert.equal(thrown.gap.includes('secret.json'), false);
    assert.equal(thrown.gap.includes(t.dir), false);

    state.agent = agent;
    writeJson(xinyunPaths(store.runtimeDirOf(archive.archiveId)).sessionBindingPath, {
      schema: 'xinyun-session-binding/v1',
      archiveId: archive.archiveId,
      activeSessionId: 'sess-other',
      boundSessionIds: ['sess-say', 'sess-other'],
    });
    assert.equal(bridge.sayIdle(archive.archiveId, 'hi').ok, false);
    assert.equal(calls.length, 0);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('LoopBridge.sayIdle：最多 4 条/合计 ≤800 字符，脱敏路径与密钥', async () => {
  const { t, store, archive } = await sealedFixture('xinyun-say-idle-limit-');
  const bridge = new LoopBridge({ store, dataDir: join(t.dir, 'data') });
  try {
    const { agent, calls } = makeFakeAgent();
    bindSession({ store, archiveId: archive.archiveId, sessionId: 'sess-say' });
    bridge.sessions.set('sess-say', activeState({ archiveId: archive.archiveId, sessionId: 'sess-say', agent }));

    const long = `${'甲'.repeat(1200)} C:\\Users\\me\\secret.json api_key=topsecret`;
    const result = bridge.sayIdle(archive.archiveId, [long, '第二条', '第三条', '第四条', '第五条不应出现']);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(calls.length, 1, '一条上下文一条 followup');
    const text = calls[0].content[0].text;
    assert.equal(text.length <= 800, true, `总长度应 ≤800，实得 ${text.length}`);
    assert.equal(text.includes('…'), true);
    assert.match(text, /现在请直接、自然地对他讲出来/u);
    assert.equal(text.includes('topsecret'), false);
    assert.equal(text.includes('secret.json'), false);
    assert.equal(text.includes('第五条不应出现'), false, '最多 4 条');

    // 短文本脱敏：路径/密钥不得泄漏
    bridge.sayIdle(archive.archiveId, '看 C:/Users/me/secret.json api_key=topsecret');
    const redacted = calls[1].content[0].text;
    assert.equal(redacted.includes('（内部路径）'), true);
    assert.equal(redacted.includes('topsecret'), false);
    assert.equal(redacted.includes('secret.json'), false);

    bridge.sayIdle(archive.archiveId, ['a', 'b', 'c', 'd', 'e']);
    assert.match(calls[2].content[0].text, /- a\n- b\n- c\n- d/u);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

function makeWakePayload(prefix, options = {}) {
  const t = tempRoot(prefix);
  const runtimeDir = join(t.dir, 'runtime');
  const dataDir = join(t.dir, 'data');
  writeRuntime(runtimeDir, dataDir);
  const tools = options.tools ?? [];
  const sensation = readActivitySensor({ runtimeDir, dataDir, now: NOW, tools });
  const candidates = buildIdleCandidates({ now: NOW, dataDir, runtimeDir, tools });
  return {
    t, runtimeDir, dataDir,
    payload: {
      archiveId: 'arc-say-wire',
      runtimeDir,
      now: NOW,
      sensation,
      changes: [{ kind: 'world', text: '【变化】世界／时段有变化' }],
      candidates,
    },
  };
}

test('createIdleWakeHandler 默认交付：优先 sayIdle 对话成功（via:dsi-session、不写 outbox、只交付一次）', async () => {
  const fx = makeWakePayload('xinyun-say-wire-msg-');
  try {
    const calls = [];
    const llm = { complete: async () => JSON.stringify({ action: 'message', messages: ['我回来了，带你去看海。'] }) };
    const handler = createIdleWakeHandler({
      dataDir: fx.dataDir,
      llm,
      sayIdle: (archiveId, messages, options) => {
        calls.push({ archiveId, messages, options });
        return { ok: true, sessionId: 'sess-wire', queued: true };
      },
    });
    const result = await handler(fx.payload);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.kind, 'message');
    assert.equal(result.delivered, true);
    assert.equal(result.via, 'dsi-session');
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].messages, ['我回来了，带你去看海。']);
    assert.equal(existsSync(idleOutboxPath(fx.runtimeDir)), false, '对话成功不写 outbox');
  } finally {
    fx.t.cleanup();
  }
});

test('createIdleWakeHandler 默认交付：sayIdle 失败 gap 回落 outbox（不丢、不阻断、只交付一次），显式 deliverMessage 覆盖', async () => {
  const fx = makeWakePayload('xinyun-say-wire-fb-');
  try {
    const calls = [];
    const llm = { complete: async () => JSON.stringify({ action: 'message', messages: ['消息A', '消息B'] }) };
    const handler = createIdleWakeHandler({
      dataDir: fx.dataDir,
      llm,
      sayIdle: (archiveId, messages) => {
        calls.push({ archiveId, messages });
        return { ok: false, gap: '档案当前没有活跃绑定会话' };
      },
    });
    const result = await handler(fx.payload);
    assert.equal(result.ok, false);
    assert.equal(result.kind, 'message');
    assert.equal(result.delivered, false);
    assert.equal(calls.length, 1, '只尝试一次对话交付');
    assert.equal(result.gaps.some((gap) => gap.includes('UI 未接')), true);
    assert.equal(result.gaps.some((gap) => gap.includes('idle-outbox.json')), true);
    const outbox = loadIdleOutbox({ runtimeDir: fx.runtimeDir });
    assert.equal(outbox.status, 'ok');
    assert.equal(outbox.state.entries.length, 1, '回落 outbox 只写一次、不重复');
    assert.deepEqual(outbox.state.entries[0].messages, ['消息A', '消息B']);

    // 显式 deliverMessage 仍可覆盖（不调 sayIdle）
    const delivered = [];
    const llm2 = { complete: async () => JSON.stringify({ action: 'message', messages: ['自定义交付'] }) };
    const fx2 = makeWakePayload('xinyun-say-wire-override-');
    try {
      const overrideHandler = createIdleWakeHandler({
        dataDir: fx2.dataDir,
        llm: llm2,
        sayIdle: () => { throw new Error('不应调用 sayIdle'); },
        deliverMessage: (args) => { delivered.push(args); return { ok: true, via: 'custom' }; },
      });
      const override = await overrideHandler(fx2.payload);
      assert.equal(override.ok, true);
      assert.equal(override.via, 'custom');
      assert.deepEqual(delivered, [{ messages: ['自定义交付'], kind: 'message' }]);
      assert.equal(existsSync(idleOutboxPath(fx2.runtimeDir)), false);
    } finally {
      fx2.t.cleanup();
    }
  } finally {
    fx.t.cleanup();
  }
});

test('createIdleWakeHandler 默认交付：ask-consent 只进 outbox，不注入 Agent 回合（防未同意先调工具）', async () => {
  const fx = makeWakePayload('xinyun-say-wire-consent-', {
    tools: [{ name: 'bilibili.browse', description: '打开 B 站看首页', parameters: { type: 'object' } }],
  });
  try {
    const calls = [];
    let executed = 0;
    const llm = {
      complete: async () => JSON.stringify({ action: 'ask-consent', tool: 'bilibili.browse', messages: ['可以让我看看 B 站吗？'] }),
    };
    const handler = createIdleWakeHandler({
      dataDir: fx.dataDir,
      llm,
      sayIdle: (archiveId, messages, options) => {
        calls.push({ archiveId, messages, options });
        return { ok: true, sessionId: 'sess-wire' };
      },
      executeTool: () => { executed += 1; return { ok: true }; },
    });
    const result = await handler(fx.payload);
    assert.equal(result.kind, 'ask-consent');
    assert.equal(result.delivered, false);
    assert.equal(result.ok, false);
    assert.equal(executed, 0, 'ask-consent 绝不执行工具');
    assert.equal(calls.length, 0, 'ask-consent 不得注入 Agent 回合');
    assert.equal(existsSync(idleOutboxPath(fx.runtimeDir)), true);
    const outbox = JSON.parse(readFileSync(idleOutboxPath(fx.runtimeDir), 'utf8'));
    assert.equal(outbox.entries.length, 1);
    assert.equal(outbox.entries[0].kind, 'ask-consent');
    assert.equal(outbox.entries[0].tool, 'bilibili.browse');
  } finally {
    fx.t.cleanup();
  }
});

test('index 默认接线：活跃绑定 agent 时 onIdleWake 经 loopBridge.sayIdle 对话交付；agent 忙回落 outbox', async () => {
  const t = tempRoot('xinyun-say-index-');
  const dataDir = join(t.dir, 'data');
  const archivesRoot = join(t.dir, 'archives');
  const homedir = join(t.dir, 'home');
  mkdirSync(archivesRoot, { recursive: true });
  mkdirSync(homedir, { recursive: true });
  const streamCalls = [];
  const ctx = {
    on() { return () => {}; },
    get(name) {
      if (name === 'llm') {
        return {
          resolveModelInfo(provider, model) { return { id: model, provider }; },
          stream(request) {
            streamCalls.push(request);
            return (async function* () {
              yield { type: 'text-delta', text: JSON.stringify({ action: 'message', messages: ['我在这里陪着你。'] }) };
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
  let handle = null;
  try {
    handle = apply(ctx, { archivesRoot, homedir, dataDir });
    const archive = handle.store.create({ name: '小云' });
    const { machine } = makeMachine(handle.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    assert.ok(handle.loopBridge instanceof LoopBridge);
    writeRuntime(handle.store.runtimeDirOf(archive.archiveId), dataDir);
    const runtimeDir = handle.store.runtimeDirOf(archive.archiveId);
    bindSession({ store: handle.store, archiveId: archive.archiveId, sessionId: 'sess-index-say' });

    const { agent, calls, session } = makeFakeAgent();
    handle.loopBridge.sessions.set('sess-index-say', activeState({
      archiveId: archive.archiveId, sessionId: 'sess-index-say', agent,
    }));
    const tools = [];
    const sensation = readActivitySensor({ runtimeDir, dataDir, now: NOW, tools });
    const candidates = buildIdleCandidates({ now: NOW, dataDir, runtimeDir, tools });
    const payload = {
      archiveId: archive.archiveId,
      runtimeDir,
      now: NOW,
      sensation,
      changes: [{ kind: 'world', text: '【变化】世界／时段有变化' }],
      candidates,
    };

    const delivered = await handle.background.onIdleWake(payload);
    assert.equal(streamCalls.length, 1);
    assert.equal(delivered.ok, true, JSON.stringify(delivered));
    assert.equal(delivered.kind, 'message');
    assert.equal(delivered.delivered, true);
    assert.equal(delivered.via, 'dsi-session');
    assert.equal(calls.length, 1, '一次 idle wake 只交付一次');
    assert.equal(calls[0].source.kind, 'xinyun-idle');
    assert.equal(calls[0].source.kind === 'user', false);
    assert.equal(calls[0].content[0].text.includes('我在这里陪着你。'), true);
    assert.equal(session.events.length, 0);
    assert.equal(existsSync(idleOutboxPath(runtimeDir)), false, '对话成功不写 outbox');

    // agent 正忙（用户回合进行中）⇒ 回落 outbox，不丢消息
    agent.status = 'running';
    const fallback = await handle.background.onIdleWake(payload);
    assert.equal(fallback.kind, 'message');
    assert.equal(fallback.delivered, false);
    assert.equal(calls.length, 1, '忙时不调用 followup');
    assert.equal(fallback.gaps.some((gap) => gap.includes('UI 未接')), true);
    const outbox = loadIdleOutbox({ runtimeDir });
    assert.equal(outbox.status, 'ok');
    assert.equal(outbox.state.entries.length, 1, '回落 outbox 只写一次，不重复');
    assert.deepEqual(outbox.state.entries[0].messages, ['我在这里陪着你。']);
    handle.loopBridge.sessions.delete('sess-index-say');
  } finally {
    if (handle !== null && !handle.isDisposed()) handle.dispose();
    t.cleanup();
  }
});
