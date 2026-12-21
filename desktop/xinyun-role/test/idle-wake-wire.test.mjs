/**
 * test/idle-wake-wire.test.mjs —— onIdleWake 默认接线（决策层 + outbox + 日记 + 同意门 + tools.execute）
 *
 * 只使用临时档案/临时数据目录与假 ctx/LLM/tools/agents；不调用真实模型/网络，不写真实档案或真实 DSH。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { dataDir as realDataDir, tempRoot } from './_fixtures.mjs';
import { apply } from '../index.js';
import { readActivitySensor } from '../lib/activity-sensor.js';
import { buildIdleCandidates } from '../lib/idle-candidates.js';
import { grantIdleConsent, idleConsentPath, loadIdleConsent } from '../lib/idle-consent.js';
import {
  appendIdleOutboxEntry,
  createIdleWakeHandler,
  idleOutboxPath,
  IDLE_OUTBOX_RELATIVE,
  IDLE_OUTBOX_SCHEMA,
  IDLE_OUTBOX_VERSION,
  validateIdleOutbox,
} from '../lib/idle-wake-wire.js';

const NOW = 1797676813;

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function snapshotOf({ emotion = {}, world = {} } = {}) {
  const axes = { S1: 20, S2: -10, S3: 30, S4: -40, S5: 50, S6: -60, S7: 70, S8: -80, P1: 10, P2: -20, P3: 30, P4: -40, P5: 50, P6: -30, P7: 20 };
  return {
    schema: 'snapshot/1',
    at: NOW,
    turn: 3,
    classId: 'RLRLRLRL',
    initParams: { axes, axisValues: { ...axes } },
    character: {
      emotion: { emo_joy: 1, emo_sadness: 0.9, emo_acceptance: 0.5, emo_disgust: 0.2, emo_fear: 0.1, emo_anger: 0.02, emo_surprise: 0.1, emo_relief: 0, emo_approach: 0.6, emo_distance: 0.07, ...emotion },
      affection: { aff_intimacy: 0.4, aff_trust: 0.36, aff_commitment: 0.08, aff_longing: 0.56, aff_attach_anx: 0.41, aff_attach_avo: 0.25 },
      derived: { valence: 0.43, ambivalence: 0.32, arousal: 0.67 },
    },
    world: {
      nature: '山地', civ: '孤居', sync: false, seed: 'idle-wake-wire-seed',
      section: '用户的天气：阴；现在：夜晚', weather: '阴', daypart: '夜晚', mode: 'offline', ...world,
    },
  };
}

function makeFixture(options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'xinyun-idle-wire-'));
  const runtimeDir = join(root, 'runtime');
  const dataDir = join(root, 'data');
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
  writeJson(join(runtimeDir, 'xinyun', 'session-binding.json'), {
    schema: 'xinyun-session-binding/v1',
    archiveId: options.archiveId ?? 'arc-wire',
    activeSessionId: options.sessionId ?? 'sess-wire',
    boundSessionIds: [options.sessionId ?? 'sess-wire'],
  });
  const tools = options.tools ?? [
    { name: 'bilibili.browse', description: '打开 B 站看首页', parameters: { type: 'object' } },
  ];
  const sensation = readActivitySensor({ runtimeDir, dataDir, now: NOW, tools });
  const candidates = buildIdleCandidates({ now: NOW, dataDir, runtimeDir, tools });
  const payload = {
    archiveId: options.archiveId ?? 'arc-wire',
    runtimeDir,
    now: NOW,
    changes: [{ kind: 'world', text: '【变化】世界／时段有变化' }],
    sensation,
    candidates,
  };
  return {
    root, runtimeDir, dataDir, payload,
    outboxPath: idleOutboxPath(runtimeDir),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function makeCtx(options = {}) {
  const streamCalls = [];
  const reply = options.reply ?? JSON.stringify({ action: 'none' });
  const ctx = {
    get(name) {
      if (name === 'llm') {
        return {
          resolveModelInfo(provider, model) { return { id: model, provider }; },
          stream(request) {
            streamCalls.push(request);
            const text = typeof reply === 'function' ? reply() : reply;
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
      if (name === 'tools' && options.toolsService !== undefined) return options.toolsService;
      if (name === 'agents' && options.agentsService !== undefined) return options.agentsService;
      return null;
    },
  };
  return { ctx, streamCalls };
}

function readOutbox(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

test('默认 handler（message）：ctx LLM 决策 → outbox pending + gap 说明 UI 未接；不抛断、无路径泄漏、不写会话', async () => {
  const fx = makeFixture();
  try {
    const { ctx, streamCalls } = makeCtx({
      reply: JSON.stringify({ action: 'message', messages: ['我回来了，带你去看海。'] }),
    });
    const handler = createIdleWakeHandler({ ctx, dataDir: fx.dataDir });
    const result = await handler(fx.payload);
    assert.equal(streamCalls.length, 1, '模型只调用一次');
    assert.equal(result.kind, 'message');
    assert.equal(result.action, 'message');
    assert.equal(result.delivered, false);
    assert.equal(result.ok, false, '未交付 UI 不得假装 ok');
    assert.deepEqual(result.messages, ['我回来了，带你去看海。']);
    assert.equal(result.gaps.some((gap) => gap.includes('UI 未接')), true, JSON.stringify(result.gaps));
    assert.equal(result.gaps.some((gap) => gap.includes('idle-outbox.json')), true);
    assert.equal(JSON.stringify(result).includes(fx.root), false, '结果不得泄漏临时路径');
    assert.equal(JSON.stringify(result).includes(fx.dataDir), false);

    assert.equal(existsSync(fx.outboxPath), true);
    const outbox = readOutbox(fx.outboxPath);
    assert.equal(outbox.schema, IDLE_OUTBOX_SCHEMA);
    assert.equal(outbox.version, IDLE_OUTBOX_VERSION);
    assert.equal(outbox.entries.length, 1);
    assert.deepEqual(outbox.entries[0], {
      kind: 'message',
      messages: ['我回来了，带你去看海。'],
      tool: null,
      at: NOW,
      status: 'pending',
    });
    assert.equal(readFileSync(fx.outboxPath, 'utf8').includes(fx.root), false, 'outbox 不含内部路径');
    assert.equal(readdirSync(dirname(fx.outboxPath)).some((name) => name.endsWith('.tmp')), false, '无残留 tmp');
    // 会话绑定/断面/轮档不被改写
    assert.equal(existsSync(join(fx.runtimeDir, 'turns', '0003.json')), true);
    assert.equal(loadIdleConsent({ runtimeDir: fx.runtimeDir }).status, 'missing');
  } finally {
    fx.cleanup();
  }
});

test('默认 handler：none 不写 outbox；注入回调优先且不落 outbox；payload 畸形/无 ctx 只回 gap 不抛出', async () => {
  const fx = makeFixture();
  try {
    const { ctx, streamCalls } = makeCtx({ reply: JSON.stringify({ action: 'none' }) });
    const noneHandler = createIdleWakeHandler({ ctx, dataDir: fx.dataDir });
    const none = await noneHandler(fx.payload);
    assert.equal(none.ok, true);
    assert.equal(none.kind, 'none');
    assert.equal(streamCalls.length, 1);
    assert.equal(existsSync(fx.outboxPath), false, 'none 不写 outbox');

    // 注入 deliverMessage 回调优先（成功即 ok，不写 outbox）
    const delivered = [];
    const { ctx: ctx2 } = makeCtx({ reply: JSON.stringify({ action: 'message', messages: ['自定义交付'] }) });
    const customHandler = createIdleWakeHandler({
      ctx: ctx2,
      dataDir: fx.dataDir,
      deliverMessage: (args) => { delivered.push(args); },
    });
    const custom = await customHandler(fx.payload);
    assert.equal(custom.ok, true, JSON.stringify(custom));
    assert.equal(custom.kind, 'message');
    assert.equal(custom.delivered, true);
    assert.deepEqual(delivered, [{ messages: ['自定义交付'], kind: 'message' }]);
    assert.equal(existsSync(fx.outboxPath), false);

    // 畸形入参 & 无 ctx：不抛，回结构化作 gap
    const noCtx = createIdleWakeHandler({ ctx: null, dataDir: fx.dataDir });
    const malformed = await noCtx({});
    assert.equal(malformed.ok, false);
    assert.equal(malformed.kind, 'gap');
    assert.equal(malformed.gaps.length > 0, true);
    const notObject = await noCtx(null);
    assert.equal(notObject.ok, false);
    assert.equal(notObject.kind, 'gap');
    const invalidOpts = await createIdleWakeHandler(null)(fx.payload);
    assert.equal(invalidOpts.ok, false);
    assert.equal(invalidOpts.kind, 'gap');
    assert.equal(JSON.stringify(malformed).includes(fx.root), false);
  } finally {
    fx.cleanup();
  }
});

test('默认 handler（ask-consent）：只写 pending 同意请求 + outbox 通知，绝不 executeTool', async () => {
  const fx = makeFixture();
  try {
    const executed = [];
    const toolsService = { execute: async (input) => { executed.push(input); return { results: [] }; } };
    const agentsService = { get: () => ({ session: { id: 'sess-wire' } }) };
    const { ctx, streamCalls } = makeCtx({
      reply: JSON.stringify({ action: 'ask-consent', tool: 'bilibili.browse', messages: ['可以让我看看 B 站吗？'] }),
      toolsService,
      agentsService,
    });
    const handler = createIdleWakeHandler({ ctx, dataDir: fx.dataDir });
    const result = await handler(fx.payload);
    assert.equal(streamCalls.length, 1);
    assert.equal(result.kind, 'ask-consent');
    assert.equal(result.action, 'ask-consent');
    assert.equal(result.tool, 'bilibili.browse');
    assert.deepEqual(result.consent, { state: 'consent-required' });
    assert.equal(result.delivered, false);
    assert.equal(result.ok, false);
    assert.equal(result.gaps.some((gap) => gap.includes('UI 未接')), true);
    assert.equal(executed.length, 0, 'ask-consent 绝不执行工具');

    const loaded = loadIdleConsent({ runtimeDir: fx.runtimeDir });
    assert.equal(loaded.status, 'ok');
    assert.equal(loaded.state.pending.length, 1);
    assert.equal(loaded.state.pending[0].tool, 'bilibili.browse');
    assert.deepEqual(loaded.state.tools, {});

    const outbox = readOutbox(fx.outboxPath);
    assert.equal(outbox.entries.length, 1);
    assert.deepEqual(outbox.entries[0], {
      kind: 'ask-consent',
      messages: ['可以让我看看 B 站吗？'],
      tool: 'bilibili.browse',
      at: NOW,
      status: 'pending',
    });
  } finally {
    fx.cleanup();
  }
});

test('默认 handler（ask-consent）：即使有真实对话 sayIdle，也不得把同意请求注入 Agent 回合（防先斩后奏）', async () => {
  const fx = makeFixture();
  try {
    const sayIdleCalls = [];
    const { ctx } = makeCtx({
      reply: JSON.stringify({ action: 'ask-consent', tool: 'bilibili.browse', messages: ['可以让我看看 B 站吗？'] }),
    });
    const handler = createIdleWakeHandler({
      ctx,
      dataDir: fx.dataDir,
      sayIdle: async (archiveId, messages, options) => {
        sayIdleCalls.push({ archiveId, messages, options });
        return { ok: true, sessionId: 'sess-wire', queued: true };
      },
    });
    const result = await handler(fx.payload);
    assert.equal(sayIdleCalls.length, 0, 'ask-consent 不应触发 DSH 对话回合，否则普通 Agent 会先调用工具');
    assert.equal(result.kind, 'ask-consent');
    assert.equal(result.delivered, false);
    const outbox = readOutbox(fx.outboxPath);
    assert.equal(outbox.entries.length, 1);
    assert.equal(outbox.entries[0].kind, 'ask-consent');
    assert.equal(outbox.entries[0].tool, 'bilibili.browse');
    const loaded = loadIdleConsent({ runtimeDir: fx.runtimeDir });
    assert.equal(loaded.state.pending.length, 1);
  } finally {
    fx.cleanup();
  }
});

test('默认 handler（tool）：未授权绝不调用 tools.execute；用户 grant 后经 tools.execute 执行且不传 log', async () => {
  const fx = makeFixture();
  try {
    const executeCalls = [];
    const toolsService = {
      execute(input) {
        executeCalls.push(input);
        const callId = input.calls[0].id;
        return Promise.resolve({
          results: [{ callId, result: { isError: false, content: [{ type: 'text', text: 'ok' }] } }],
          additionalContexts: [],
          concluded: false,
        });
      },
    };
    const fakeAgent = { session: { id: 'sess-wire' }, status: 'idle' };
    const agentsService = { get: (sessionId) => (sessionId === 'sess-wire' ? fakeAgent : undefined) };
    const reply = JSON.stringify({ action: 'tool', tool: 'bilibili.browse', args: { keyword: '猫' } });
    const { ctx } = makeCtx({ reply, toolsService, agentsService });
    const handler = createIdleWakeHandler({ ctx, dataDir: fx.dataDir, signal: new AbortController().signal });

    const denied = await handler(fx.payload);
    assert.equal(denied.ok, false);
    assert.equal(denied.kind, 'tool');
    assert.deepEqual(denied.consent, { state: 'consent-required' });
    assert.equal(denied.executed, false);
    assert.equal(denied.gaps.some((gap) => gap.includes('未获用户同意')), true);
    assert.equal(executeCalls.length, 0, '未授权绝不执行');

    grantIdleConsent({ runtimeDir: fx.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', now: NOW });
    const allowed = await handler(fx.payload);
    assert.equal(allowed.ok, true, JSON.stringify(allowed));
    assert.equal(allowed.kind, 'tool');
    assert.equal(allowed.executed, true);
    assert.deepEqual(allowed.consent, { state: 'granted' });
    assert.equal(executeCalls.length, 1);
    const call = executeCalls[0];
    assert.equal(Array.isArray(call.calls) && call.calls.length === 1, true);
    assert.match(call.calls[0].id, /^idle-wake:/u);
    assert.equal(call.calls[0].name, 'bilibili.browse');
    assert.equal(call.calls[0].arguments, JSON.stringify({ keyword: '猫' }));
    assert.equal(call.agent, fakeAgent, '以当前绑定会话的活跃 agent 为 scope');
    assert.ok(call.signal instanceof AbortSignal);
    assert.equal('log' in call, false, '程序化调用不传 log（不 append 会话事件）');
    assert.equal(JSON.stringify(allowed).includes(fx.root), false);
  } finally {
    fx.cleanup();
  }
});

test('默认 handler（tool）：tools.execute 错误/不可用/无活跃 agent 只回 gap 且脱敏，不抛断', async () => {
  const fx = makeFixture();
  try {
    grantIdleConsent({ runtimeDir: fx.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', now: NOW });
    const reply = JSON.stringify({ action: 'tool', tool: 'bilibili.browse', args: {} });

    const errorTools = {
      execute: async (input) => ({
        results: [{
          callId: input.calls[0].id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `boom C:\\Users\\me\\secret.json api_key=topsecret ${fx.root}` }],
          },
        }],
      }),
    };
    const fakeAgent = { session: { id: 'sess-wire' } };
    const { ctx: ctxError } = makeCtx({
      reply, toolsService: errorTools, agentsService: { get: () => fakeAgent },
    });
    const errored = await createIdleWakeHandler({ ctx: ctxError, dataDir: fx.dataDir })(fx.payload);
    assert.equal(errored.ok, false);
    assert.equal(errored.kind, 'tool');
    assert.equal(errored.executed, false);
    assert.equal(errored.gaps.some((gap) => gap.includes('执行失败')), true);
    assert.equal(JSON.stringify(errored).includes('topsecret'), false);
    assert.equal(JSON.stringify(errored).includes('secret.json'), false);
    assert.equal(JSON.stringify(errored).includes(fx.root), false);

    // tools 服务缺失
    const { ctx: ctxNoTools } = makeCtx({ reply, agentsService: { get: () => fakeAgent } });
    const noTools = await createIdleWakeHandler({ ctx: ctxNoTools, dataDir: fx.dataDir })(fx.payload);
    assert.equal(noTools.ok, false);
    assert.equal(noTools.executed, false);
    assert.equal(noTools.gaps.some((gap) => gap.includes('tools.execute 不可用')), true);

    // 无活跃 agent
    const { ctx: ctxNoAgent } = makeCtx({ reply, toolsService: errorTools, agentsService: { get: () => undefined } });
    const noAgent = await createIdleWakeHandler({ ctx: ctxNoAgent, dataDir: fx.dataDir })(fx.payload);
    assert.equal(noAgent.ok, false);
    assert.equal(noAgent.executed, false);
    assert.equal(noAgent.gaps.some((gap) => gap.includes('无活跃 agent') || gap.includes('无匹配的活跃 agent')), true);

    // 绑定文件损坏
    writeFileSync(join(fx.runtimeDir, 'xinyun', 'session-binding.json'), '{bad binding', 'utf8');
    const corrupt = await createIdleWakeHandler({ ctx: ctxError, dataDir: fx.dataDir })(fx.payload);
    assert.equal(corrupt.ok, false);
    assert.equal(corrupt.executed, false);
    assert.equal(JSON.stringify(corrupt).includes(fx.root), false);
  } finally {
    fx.cleanup();
  }
});

test('默认 handler（diary）：复用既有 diary-store.writeDiaryEntry 追加到档案日记', async () => {
  const fx = makeFixture();
  try {
    const { ctx, streamCalls } = makeCtx({ reply: JSON.stringify({ action: 'diary', diary: '今天他回来说要带我去看海。' }) });
    const handler = createIdleWakeHandler({ ctx, dataDir: fx.dataDir });
    const result = await handler(fx.payload);
    assert.equal(streamCalls.length, 1);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.kind, 'diary');
    assert.equal(result.executed, true);
    const diaryDir = join(fx.runtimeDir, 'diary');
    assert.equal(existsSync(diaryDir), true);
    const files = readdirSync(diaryDir).filter((name) => name.endsWith('.md'));
    assert.equal(files.length, 1);
    const content = readFileSync(join(diaryDir, files[0]), 'utf8');
    assert.equal(content.includes('今天他回来说要带我去看海。'), true);
    assert.equal(existsSync(fx.outboxPath), false, 'diary 不写 outbox');
    assert.equal(JSON.stringify(result).includes(fx.root), false);
  } finally {
    fx.cleanup();
  }
});

test('outbox：坏文件/坏形状 fail-visible 不覆盖；原子写失败不留半份/不泄漏路径', async () => {
  const fx = makeFixture();
  try {
    // 坏 JSON：不覆盖、handler 不抛断，返回 gap 说明
    const broken = '{broken outbox';
    writeFileSync(fx.outboxPath, broken, 'utf8');
    const { ctx } = makeCtx({ reply: JSON.stringify({ action: 'message', messages: ['不该覆盖'] }) });
    const result = await createIdleWakeHandler({ ctx, dataDir: fx.dataDir })(fx.payload);
    assert.equal(result.ok, false);
    assert.equal(result.kind, 'message');
    assert.equal(result.delivered, false);
    assert.equal(result.gaps.some((gap) => gap.includes('idle-outbox.json')), true);
    assert.equal(readFileSync(fx.outboxPath, 'utf8'), broken, '坏文件原样保留');
    assert.equal(JSON.stringify(result).includes(fx.root), false);

    // 坏形状（schema 对但条目 status 非法）：仍不覆盖
    const badShape = JSON.stringify({
      schema: IDLE_OUTBOX_SCHEMA, version: IDLE_OUTBOX_VERSION,
      entries: [{ kind: 'message', messages: ['旧'], tool: null, at: NOW, status: 'unknown' }],
    });
    writeFileSync(fx.outboxPath, badShape, 'utf8');
    const shapeResult = await createIdleWakeHandler({ ctx, dataDir: fx.dataDir })(fx.payload);
    assert.equal(shapeResult.ok, false);
    assert.equal(shapeResult.delivered, false);
    assert.equal(readFileSync(fx.outboxPath, 'utf8'), badShape, '坏形状原样保留');

    // 原子写失败：目标文件不变、无 tmp 残留、错误信息脱敏
    const fresh = join(fx.root, 'atomic');
    mkdirSync(fresh, { recursive: true });
    const runtimeDir = join(fresh, 'runtime');
    mkdirSync(runtimeDir, { recursive: true });
    const first = appendIdleOutboxEntry({
      runtimeDir,
      kind: 'message',
      messages: ['第一条'],
      tool: null,
      at: NOW,
    });
    assert.equal(first.ok, true);
    assert.equal(first.file, IDLE_OUTBOX_RELATIVE);
    const file = idleOutboxPath(runtimeDir);
    const before = readFileSync(file, 'utf8');
    const failingIo = {
      existsSync: (p) => existsSync(p),
      mkdirSync: (p, o) => mkdirSync(p, o),
      writeFileSync: (p, text) => writeFileSync(p, text, 'utf8'),
      renameSync: () => { throw new Error(`rename fail ${runtimeDir}`); },
      readFileSync: (p) => readFileSync(p, 'utf8'),
      rmSync: (p, o) => rmSync(p, o),
      readdirSync: (p) => readdirSync(p),
    };
    assert.throws(
      () => appendIdleOutboxEntry({ runtimeDir, kind: 'message', messages: ['第二条'], tool: null, at: NOW + 1, io: failingIo }),
      (error) => {
        assert.equal(error.code, 'OUTBOX_WRITE_FAILED');
        assert.equal(String(error.message).includes(runtimeDir), false, '错误消息不得泄漏内部路径');
        return true;
      },
    );
    assert.equal(readFileSync(file, 'utf8'), before, '原子写失败目标文件保持原样');
    assert.equal(readdirSync(join(runtimeDir, 'xinyun')).some((name) => name.endsWith('.tmp')), false, '无 tmp 残留');

    // 校验器接受 pending/read 两种状态
    const valid = validateIdleOutbox({
      schema: IDLE_OUTBOX_SCHEMA,
      version: IDLE_OUTBOX_VERSION,
      entries: [
        { kind: 'message', messages: ['a'], tool: null, at: NOW, status: 'pending' },
        { kind: 'ask-consent', messages: ['b'], tool: 'bilibili.browse', at: NOW + 1, status: 'read' },
      ],
    });
    assert.equal(valid.entries.length, 2);
    assert.equal(valid.entries[1].status, 'read');
    assert.throws(() => validateIdleOutbox({ schema: 'other', version: 1, entries: [] }));
  } finally {
    fx.cleanup();
  }
});

test('index.js：默认接线 onIdleWake 为处理器（非 null）；显式 null 可关闭；真实 disabled 配置默认关闭', () => {
  const t = tempRoot('xinyun-idle-wire-apply-');
  try {
    const handle = apply(undefined, {
      archivesRoot: t.archivesRoot,
      homedir: t.dir,
      dataDir: realDataDir,
    });
    try {
      assert.equal(typeof handle.background.onIdleWake, 'function', '默认已接 onIdleWake 处理器');
      const diag = handle.background.diagnostics();
      assert.equal(diag.idle.enabled, false, '真实 proactive-config.enabled=false 保持关闭');
      assert.equal(diag.idle.gaps.some((gap) => String(gap).includes('未启用') || String(gap).includes('enabled')), true);
    } finally {
      handle.dispose();
    }
    const disabled = apply(undefined, {
      archivesRoot: t.archivesRoot,
      dataDir: realDataDir,
      onIdleWake: null,
    });
    try {
      assert.equal(disabled.background.onIdleWake, null, '显式 onIdleWake:null 保留关闭能力');
    } finally {
      disabled.dispose();
    }
  } finally {
    t.cleanup();
  }
});
