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

import { dataDir as realDataDir } from './_fixtures.mjs';
import { readActivitySensor } from '../lib/activity-sensor.js';
import { buildIdleCandidates } from '../lib/idle-candidates.js';
import { grantIdleConsent, idleConsentPath, loadIdleConsent } from '../lib/idle-consent.js';
import { parseIdleWakeOutput, runIdleWake, IDLE_WAKE_SCHEMA } from '../lib/idle-wake.js';

const NOW = 1797676813;

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function listTree(root, current = root, acc = []) {
  if (!existsSync(root)) return acc;
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) listTree(root, full, acc);
    else acc.push(full);
  }
  return acc.sort();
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
    world: { nature: '山地', civ: '孤居', sync: false, section: '用户的天气：阴；现在：夜晚', weather: '阴', daypart: '夜晚', mode: 'offline', ...world },
  };
}

function makeFixture(prefix = 'xinyun-idle-wake-', options = {}) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const runtimeDir = join(root, 'runtime');
  const dataDir = join(root, 'data');
  mkdirSync(join(runtimeDir, 'turns'), { recursive: true });
  mkdirSync(join(runtimeDir, 'cache'), { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  copyFileSync(join(realDataDir, 'preset-axis.json'), join(dataDir, 'preset-axis.json'));
  copyFileSync(join(realDataDir, 'self-act-config.json'), join(dataDir, 'self-act-config.json'));
  writeJson(join(runtimeDir, 'snapshot.json'), snapshotOf());
  writeJson(join(runtimeDir, 'turns', '0003.json'), {
    schema: 'xinyun-turn/v1',
    turn: 3,
    at: NOW - 600,
    user: '我回来了，带你去看海。',
    her: ['好啊。'],
  });
  writeJson(join(runtimeDir, 'expectations.json'), {
    kind: 'expectation-store',
    records: [
      { id: 'e1', what: '一起去看海', state: 'pending', dueAt: (NOW + 3600) * 1000, kind: 'explicit', weight: 0.5 },
    ],
  });
  writeJson(join(runtimeDir, 'expectation-chains.json'), {
    kind: 'expectation-chain-store',
    version: 'expectation-chain/v1',
    chains: [
      { id: 'exp:a', topic: '一起去看海', status: 'open', points: [{ at: NOW - 100 }], lastAt: NOW - 100, expiresAt: NOW + 100000 },
    ],
  });
  writeJson(join(runtimeDir, 'cache', 'hibernate.json'), {
    schema: 'cache-partition/v1',
    owner: 'hibernate',
    entries: [{
      trace: { trigger: 'turn.commit', at: NOW - 600, seq: 0 },
      owner: 'hibernate',
      created: NOW - 600,
      data: { hibernating: false, lastSeenAt: NOW - 600, fallAsleepAt: null, wokeAt: null, asleepSeconds: 0, offlineDays: null },
    }],
  });
  const tools = options.tools ?? [
    { name: 'bilibili.browse', description: '打开 B 站看首页', parameters: { type: 'object' } },
  ];
  const sensation = readActivitySensor({ runtimeDir, dataDir, now: NOW, tools });
  const candidates = buildIdleCandidates({ now: NOW, dataDir, runtimeDir, tools });
  const base = {
    archiveId: 'arc-wake',
    runtimeDir,
    dataDir,
    now: NOW,
    sensation,
    changes: [{ kind: 'world', text: '【变化】世界／时段有变化' }],
    candidates,
  };
  return {
    root,
    runtimeDir,
    dataDir,
    sensation,
    candidates,
    base,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function fakeLlm(reply, calls = []) {
  return {
    async complete(request) {
      calls.push(request);
      return reply;
    },
  };
}

function failingCtx() {
  const state = { streamCalls: 0 };
  const ctx = {
    get(name) {
      if (name === 'llm') {
        return {
          stream() {
            state.streamCalls += 1;
            throw new Error('不应调用 stream');
          },
        };
      }
      return null;
    },
  };
  return { ctx, state };
}

test('idle-wake：none 不调任何回调；模型只调用一次；结果形状稳定且无路径泄漏', async () => {
  const fx = makeFixture();
  try {
    const calls = [];
    const delivered = [];
    const diaries = [];
    const tools = [];
    const reply = JSON.stringify({ action: 'none' });
    const result = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(reply, calls),
      deliverMessage: (args) => delivered.push(args),
      writeDiary: (args) => diaries.push(args),
      executeTool: (args) => tools.push(args),
    });
    assert.equal(IDLE_WAKE_SCHEMA, 'xinyun-idle-wake/v1');
    assert.equal(calls.length, 1, '模型只调用一次');
    assert.equal(delivered.length, 0);
    assert.equal(diaries.length, 0);
    assert.equal(tools.length, 0);
    assert.equal(result.ok, true);
    assert.equal(result.kind, 'none');
    assert.equal(result.action, 'none');
    assert.equal(Array.isArray(result.reflections), true);
    assert.deepEqual(result.gaps, []);
    assert.equal(JSON.stringify(result).includes(fx.root), false);
  } finally {
    fx.cleanup();
  }
});

test('idle-wake：message 调 deliverMessage（llm 函数口可用）；diary 调 writeDiary；未知动作/错误形状 gap', async () => {
  const fx = makeFixture();
  try {
    const delivered = [];
    const messages = ['我回来了，带你去看海。'];
    const byFn = await runIdleWake({
      ...fx.base,
      llm: async () => JSON.stringify({ action: 'message', messages }),
      deliverMessage: (args) => { delivered.push(args); },
    });
    assert.equal(byFn.ok, true, JSON.stringify(byFn));
    assert.equal(byFn.kind, 'message');
    assert.equal(byFn.action, 'message');
    assert.deepEqual(byFn.messages, messages);
    assert.equal(byFn.delivered, true);
    assert.equal(delivered.length, 1);
    assert.deepEqual(delivered[0], { messages, kind: 'message' });
    assert.equal('tool' in delivered[0], false);

    // 代码围栏（```json）明确容忍
    const fenced = await runIdleWake({
      ...fx.base,
      llm: async () => '```json\n{"action":"message","messages":["围栏里"]}\n```',
      deliverMessage: (args) => { delivered.push(args); },
    });
    assert.equal(fenced.ok, true, JSON.stringify(fenced));
    assert.deepEqual(fenced.messages, ['围栏里']);

    // diary
    const diaries = [];
    const diaryRes = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'diary', diary: '今天他回来说要带我去看海。' })),
      writeDiary: (args) => { diaries.push(args); },
    });
    assert.equal(diaryRes.ok, true, JSON.stringify(diaryRes));
    assert.equal(diaryRes.kind, 'diary');
    assert.equal(diaryRes.action, 'diary');
    assert.equal(diaryRes.executed, true);
    assert.equal(diaries.length, 1);
    assert.deepEqual(diaries[0], { diary: '今天他回来说要带我去看海。' });
    assert.equal(JSON.stringify(diaryRes).includes(fx.root), false);

    // 非法模型输出：不迁移模型错误，不调任何回调
    const badOutputs = [
      '不是 JSON',
      '你好 {"action":"none"}',
      '{"action":"none"}\n{"action":"none"}',
      '```json\n{"action":"none"}\n``` 多余',
      '[]',
      '{"action":"sleep"}',
      '{"action":"message","messages":[]}',
      '{"action":"message","messages":[1]}',
      '{"action":"diary"}',
      '{"action":"diary","diary":"  "}',
      '{"action":"ask-consent"}',
      '{"action":"ask-consent","tool":"bad name"}',
      '{"action":"tool","tool":"bilibili.browse","args":[]}',
    ];
    const noCallbacks = { delivered: [], diaries: [], tools: [] };
    for (const raw of badOutputs) {
      const modelCalls = [];
      const res = await runIdleWake({
        ...fx.base,
        llm: fakeLlm(raw, modelCalls),
        deliverMessage: (a) => noCallbacks.delivered.push(a),
        writeDiary: (a) => noCallbacks.diaries.push(a),
        executeTool: (a) => noCallbacks.tools.push(a),
      });
      assert.equal(res.ok, false, raw);
      assert.equal(res.kind, 'gap', raw);
      assert.equal(res.action, null, raw);
      assert.equal(res.gaps.length > 0, true, raw);
      assert.equal(modelCalls.length, 1, raw);
    }
    assert.equal(noCallbacks.delivered.length, 0);
    assert.equal(noCallbacks.diaries.length, 0);
    assert.equal(noCallbacks.tools.length, 0);

    // 直接解析器：围栏里多个 JSON 也拒绝
    assert.equal(parseIdleWakeOutput('```json\n{"action":"none"}{"action":"none"}\n```').ok, false);
    assert.equal(parseIdleWakeOutput('{"action":"none"}').ok, true);
  } finally {
    fx.cleanup();
  }
});

test('idle-wake：ask-consent 只 request+deliver，绝不 execute；已授权返回 already-granted', async () => {
  const fx = makeFixture();
  try {
    const delivered = [];
    const executed = [];
    const beforeTree = listTree(fx.root);
    const result = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'ask-consent', tool: 'bilibili.browse', messages: ['可以让我看看 B 站吗？'] })),
      deliverMessage: (args) => { delivered.push(args); },
      executeTool: (args) => { executed.push(args); },
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.kind, 'ask-consent');
    assert.equal(result.action, 'ask-consent');
    assert.equal(result.tool, 'bilibili.browse');
    assert.deepEqual(result.consent, { state: 'consent-required' });
    assert.equal(result.delivered, true);
    assert.deepEqual(result.messages, ['可以让我看看 B 站吗？']);
    assert.equal(executed.length, 0, 'ask-consent 绝不能 executeTool');
    assert.equal(delivered.length, 1);
    assert.deepEqual(delivered[0], { messages: ['可以让我看看 B 站吗？'], tool: 'bilibili.browse', kind: 'ask-consent' });

    // 仅新增同意运行态（pending 一条；tools 仍为空），不改其它文件
    const afterTree = listTree(fx.root);
    const consentFile = idleConsentPath(fx.runtimeDir);
    assert.deepEqual(afterTree.filter((f) => f !== consentFile), beforeTree, '除 consent 请求外不写盘');
    const loaded = loadIdleConsent({ runtimeDir: fx.runtimeDir });
    assert.equal(loaded.status, 'ok');
    assert.equal(loaded.state.pending.length, 1);
    assert.equal(loaded.state.pending[0].tool, 'bilibili.browse');
    assert.equal(Object.keys(loaded.state.tools).length, 0);

    // 已授权后再 ask-consent：already-granted，不新增 pending，仍不 execute
    grantIdleConsent({ runtimeDir: fx.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', now: NOW });
    const again = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'ask-consent', tool: 'bilibili.browse', messages: ['想再用一下'] })),
      deliverMessage: (args) => { delivered.push(args); },
      executeTool: (args) => { executed.push(args); },
    });
    assert.equal(again.ok, true, JSON.stringify(again));
    assert.deepEqual(again.consent, { state: 'already-granted' });
    assert.equal(again.delivered, true);
    assert.equal(loaded.state.pending.length, 1);
    assert.equal(executed.length, 0);
    assert.equal(loadIdleConsent({ runtimeDir: fx.runtimeDir }).state.pending.length, 0);
  } finally {
    fx.cleanup();
  }
});

test('idle-wake：第三方工具未授权绝不 executeTool（记 consent-required、不写盘）；用户 grant 后才 executeTool；过期不放行', async () => {
  const fx = makeFixture();
  try {
    const executed = [];
    const beforeTree = listTree(fx.root);
    const denied = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'tool', tool: 'bilibili.browse', args: { keyword: '猫' } })),
      executeTool: (args) => { executed.push(args); },
    });
    assert.equal(executed.length, 0, '未授权绝不 executeTool');
    assert.equal(denied.ok, false);
    assert.equal(denied.kind, 'tool');
    assert.equal(denied.action, 'tool');
    assert.equal(denied.tool, 'bilibili.browse');
    assert.deepEqual(denied.consent, { state: 'consent-required' });
    assert.equal(denied.executed, false);
    assert.equal(denied.gaps.some((gap) => gap.includes('未获用户同意')), true);
    assert.deepEqual(listTree(fx.root), beforeTree, '拒绝执行不写盘');

    // 用户显式 grant 后才执行
    grantIdleConsent({ runtimeDir: fx.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', now: NOW });
    const grantedTree = listTree(fx.root);
    const allowed = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'tool', tool: 'bilibili.browse', args: { keyword: '猫' } })),
      executeTool: (args) => { executed.push(args); },
    });
    assert.equal(allowed.ok, true, JSON.stringify(allowed));
    assert.equal(allowed.kind, 'tool');
    assert.equal(allowed.action, 'tool');
    assert.equal(allowed.tool, 'bilibili.browse');
    assert.deepEqual(allowed.consent, { state: 'granted' });
    assert.equal(allowed.executed, true);
    assert.deepEqual(allowed.gaps, []);
    assert.equal(executed.length, 1);
    assert.deepEqual(executed[0], { tool: 'bilibili.browse', args: { keyword: '猫' } });
    assert.deepEqual(listTree(fx.root), grantedTree, 'grant 后执行不额外写盘');

    // 过期授权不放行
    grantIdleConsent({ runtimeDir: fx.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', now: NOW, expiresAt: NOW + 10 });
    const expired = await runIdleWake({
      ...fx.base,
      now: NOW + 11,
      llm: fakeLlm(JSON.stringify({ action: 'tool', tool: 'bilibili.browse', args: {} })),
      executeTool: (args) => { executed.push(args); },
    });
    assert.equal(expired.ok, false);
    assert.deepEqual(expired.consent, { state: 'consent-required' });
    assert.equal(expired.executed, false);
    assert.equal(executed.length, 1, '过期后不得再 executeTool');
  } finally {
    fx.cleanup();
  }
});

test('idle-wake：未知/不可用/内建 direct 候选拒绝并可见 gap；ask-consent 也要求 available+needsConsent 候选', async () => {
  const fx = makeFixture();
  try {
    const executed = [];
    const delivered = [];
    const diaries = [];
    const callbacks = {
      executeTool: (a) => executed.push(a),
      deliverMessage: (a) => delivered.push(a),
      writeDiary: (a) => diaries.push(a),
    };

    const unknown = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'tool', tool: 'unknown.tool', args: {} })),
      ...callbacks,
    });
    assert.equal(unknown.ok, false);
    assert.equal(unknown.kind, 'gap');
    assert.equal(unknown.action, 'tool');
    assert.equal(unknown.tool, 'unknown.tool');
    assert.equal(unknown.gaps.some((gap) => gap.includes('不在当前候选清单')), true);

    for (const builtin of ['message', 'diary']) {
      const direct = await runIdleWake({
        ...fx.base,
        llm: fakeLlm(JSON.stringify({ action: 'tool', tool: builtin, args: {} })),
        ...callbacks,
      });
      assert.equal(direct.ok, false, builtin);
      assert.equal(direct.kind, 'gap', builtin);
      assert.equal(direct.gaps.some((gap) => gap.includes('内建 direct')), true, builtin);
    }
    assert.equal(executed.length, 0);
    assert.equal(delivered.length, 0);
    assert.equal(diaries.length, 0);

    // 不可用候选（available:false）＋ ask-consent 非需同意候选
    const customCandidates = [
      { id: 'message', name: 'message', kind: 'builtin', available: true, needsConsent: false, execution: 'direct' },
      { id: 'diary', name: 'diary', kind: 'builtin', available: true, needsConsent: false, execution: 'direct' },
      { id: 'weather.lookup', name: 'weather.lookup', kind: 'capability', available: false, needsConsent: true, execution: 'consent-required' },
    ];
    const unavailable = await runIdleWake({
      ...fx.base,
      candidates: customCandidates,
      llm: fakeLlm(JSON.stringify({ action: 'tool', tool: 'weather.lookup', args: {} })),
      ...callbacks,
    });
    assert.equal(unavailable.kind, 'gap');
    assert.equal(unavailable.gaps.some((gap) => gap.includes('当前不可用')), true);

    const askUnavailable = await runIdleWake({
      ...fx.base,
      candidates: customCandidates,
      llm: fakeLlm(JSON.stringify({ action: 'ask-consent', tool: 'weather.lookup', messages: ['能查天气吗'] })),
      ...callbacks,
    });
    assert.equal(askUnavailable.kind, 'gap');
    assert.equal(askUnavailable.gaps.some((gap) => gap.includes('当前不可用')), true);
    assert.equal(existsSync(idleConsentPath(fx.runtimeDir)), false, '不合格 ask-consent 不写 pending');

    const askNonConsent = await runIdleWake({
      ...fx.base,
      candidates: customCandidates,
      llm: fakeLlm(JSON.stringify({ action: 'ask-consent', tool: 'message', messages: ['问一下'] })),
      ...callbacks,
    });
    assert.equal(askNonConsent.kind, 'gap');
    assert.equal(askNonConsent.gaps.some((gap) => gap.includes('不是需同意候选')), true);
    assert.equal(delivered.length, 0, '被拒绝的 ask-consent 不交付');
  } finally {
    fx.cleanup();
  }
});

test('idle-wake：无模型/模型不可用返回 gap 且不伪造；DSH port 可用时才调用 speech', async () => {
  const fx = makeFixture();
  try {
    const delivered = [];
    const noModel = await runIdleWake({
      ...fx.base,
      deliverMessage: (a) => delivered.push(a),
    });
    assert.equal(noModel.ok, false);
    assert.equal(noModel.kind, 'gap');
    assert.equal(noModel.action, null);
    assert.equal(noModel.gaps.some((gap) => gap.includes('未调用模型')), true);
    assert.equal(delivered.length, 0);

    // ctx 有 llm 服务但无 selection ⇒ modelAvailable=false，不调用 stream
    const failing = failingCtx();
    const unavailable = await runIdleWake({
      ...fx.base,
      ctx: failing.ctx,
      deliverMessage: (a) => delivered.push(a),
    });
    assert.equal(unavailable.ok, false);
    assert.equal(unavailable.kind, 'gap');
    assert.equal(unavailable.gaps.some((gap) => gap.includes('宿主模型不可用')), true);
    assert.equal(failing.state.streamCalls, 0, '不可用不得调 speech/stream');
    assert.equal(delivered.length, 0);

    // 无效注入 llm 不静默回落，直接 gap
    const badInjected = await runIdleWake({
      ...fx.base,
      llm: { nope: true },
      deliverMessage: (a) => delivered.push(a),
    });
    assert.equal(badInjected.kind, 'gap');
    assert.equal(badInjected.gaps.some((gap) => gap.includes('llm 既无 complete 方法也不是函数')), true);

    // 可用 DSH port：modelAvailable=true + speech 经 ctx.llm.stream 产出动作
    const streamCalls = [];
    const ctx = {
      get(name) {
        if (name === 'llm') {
          return {
            resolveModelInfo(provider, model) { return { id: model, provider }; },
            stream(options) {
              streamCalls.push(options);
              return (async function* () {
                yield { type: 'text-delta', text: '{"action":"message","messages":["经 DSH 端口"]}' };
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
    const messages = [];
    const viaPort = await runIdleWake({
      ...fx.base,
      ctx,
      deliverMessage: (a) => messages.push(a),
    });
    assert.equal(viaPort.ok, true, JSON.stringify(viaPort));
    assert.equal(viaPort.kind, 'message');
    assert.deepEqual(viaPort.messages, ['经 DSH 端口']);
    assert.equal(streamCalls.length, 1);
    assert.equal(messages.length, 1);
    assert.equal(streamCalls[0].provider, 'fake-provider');
    assert.equal(streamCalls[0].model, 'fake-model');
  } finally {
    fx.cleanup();
  }
});

test('idle-wake：坏同意文件 fail-visible 记 gap、不覆盖、不调模型；模型自授文件同样拒认', async () => {
  const fx = makeFixture();
  try {
    const consentFile = idleConsentPath(fx.runtimeDir);
    mkdirSync(dirname(consentFile), { recursive: true });
    const broken = '{broken consent json';
    writeFileSync(consentFile, broken, 'utf8');
    const calls = [];
    const delivered = [];
    const executed = [];
    const result = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'message', messages: ['不该发出去'] }), calls),
      deliverMessage: (a) => delivered.push(a),
      executeTool: (a) => executed.push(a),
    });
    assert.equal(result.ok, false);
    assert.equal(result.kind, 'gap');
    assert.equal(result.gaps.some((gap) => gap.includes('加载同意运行态失败')), true);
    assert.equal(readFileSync(consentFile, 'utf8'), broken, '坏 consent 文件不得被覆盖');
    assert.equal(calls.length, 0, '坏 consent 不调模型');
    assert.equal(delivered.length, 0);
    assert.equal(executed.length, 0);
    assert.equal(JSON.stringify(result).includes(fx.root), false);

    // 文件里 grantedBy 不是 user：同样按坏文件拒认、不执行、不覆盖
    const forged = JSON.stringify({
      schema: 'xinyun-idle-consent/v1', version: 1,
      tools: { 'bilibili.browse': { grantedAt: NOW, grantedBy: 'model' } }, pending: [],
    });
    writeFileSync(consentFile, forged, 'utf8');
    const forgedResult = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'tool', tool: 'bilibili.browse', args: {} }), calls),
      executeTool: (a) => executed.push(a),
    });
    assert.equal(forgedResult.kind, 'gap');
    assert.equal(executed.length, 0);
    assert.equal(readFileSync(consentFile, 'utf8'), forged);
    assert.equal(calls.length, 0);
  } finally {
    fx.cleanup();
  }
});

test('idle-wake：回调缺失只记 gap 不伪造；回调抛错脱敏且不泄漏路径/密钥', async () => {
  const fx = makeFixture();
  try {
    // message 缺 deliverMessage
    const noDeliver = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'message', messages: ['你好'] })),
    });
    assert.equal(noDeliver.ok, false);
    assert.equal(noDeliver.kind, 'message');
    assert.equal(noDeliver.delivered, false);
    assert.equal(noDeliver.gaps.some((gap) => gap.includes('未注入 deliverMessage')), true);

    // diary 缺 writeDiary
    const noDiary = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'diary', diary: '今天的日记' })),
    });
    assert.equal(noDiary.ok, false);
    assert.equal(noDiary.kind, 'diary');
    assert.equal(noDiary.executed, false);
    assert.equal(noDiary.gaps.some((gap) => gap.includes('未注入 writeDiary')), true);

    // 已授权 tool 缺 executeTool
    grantIdleConsent({ runtimeDir: fx.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', now: NOW });
    const noExec = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'tool', tool: 'bilibili.browse', args: {} })),
    });
    assert.equal(noExec.ok, false);
    assert.equal(noExec.kind, 'tool');
    assert.deepEqual(noExec.consent, { state: 'granted' });
    assert.equal(noExec.executed, false);
    assert.equal(noExec.gaps.some((gap) => gap.includes('未注入 executeTool')), true);

    // ask-consent 带 messages 但缺 deliverMessage：仍记录请求但 gap 可见
    const askNoDeliver = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'ask-consent', tool: 'bilibili.browse', messages: ['再问一次'] })),
    });
    assert.equal(askNoDeliver.kind, 'ask-consent');
    assert.equal(askNoDeliver.ok, false);
    assert.deepEqual(askNoDeliver.consent, { state: 'already-granted' });
    assert.equal(askNoDeliver.delivered, false);
    assert.equal(askNoDeliver.gaps.some((gap) => gap.includes('未注入 deliverMessage')), true);

    // 回调抛错：gap 脱敏，结果不含绝对路径/密钥
    const secretError = new Error(`boom C:\\Users\\me\\secret.json api_key=topsecret ${fx.root}`);
    const called = [{ action: 'message', messages: ['你好'] }];
    assert.equal(called.length, 1);
    const thrown = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'message', messages: ['带路径 C:\\Users\\me\\secret.json api_key=topsecret'] })),
      deliverMessage: () => { throw secretError; },
    });
    assert.equal(thrown.ok, false);
    assert.equal(thrown.kind, 'message');
    assert.equal(thrown.delivered, false);
    assert.equal(thrown.gaps.some((gap) => gap.includes('deliverMessage 回调失败')), true);
    const serialized = JSON.stringify(thrown);
    assert.equal(serialized.includes(fx.root), false, '不得泄漏临时根路径');
    assert.equal(serialized.includes('C:\\\\Users'), false, '不得泄漏内部路径');
    assert.equal(serialized.includes('secret.json'), false);
    assert.equal(serialized.includes('topsecret'), false, '不得泄漏密钥样式');
    assert.equal(serialized.includes('api_key=topsecret'), false);

    // 模型消息里的路径/密钥同样脱敏后才交付与回传
    const captured = [];
    const sanitized = await runIdleWake({
      ...fx.base,
      llm: fakeLlm(JSON.stringify({ action: 'message', messages: ['看看 C:\\Users\\me\\secret.json api_key=topsecret'] })),
      deliverMessage: (args) => { captured.push(args); },
    });
    assert.equal(sanitized.ok, true);
    assert.equal(JSON.stringify(sanitized).includes('topsecret'), false);
    assert.equal(JSON.stringify(captured).includes('topsecret'), false);
    assert.equal(JSON.stringify(captured).includes('C:\\\\Users'), false);
  } finally {
    fx.cleanup();
  }
});

test('idle-wake：不写盘（除显式 ask-consent 请求临时）；显式入参缺失 fail-visible', async () => {
  const fx = makeFixture();
  try {
    const before = listTree(fx.root);
    const calls = [];
    const llm = fakeLlm(JSON.stringify({ action: 'message', messages: ['你好'] }), calls);
    const executed = [];
    grantIdleConsent({ runtimeDir: fx.runtimeDir, tool: 'bilibili.browse', grantedBy: 'user', now: NOW });
    const baseline = listTree(fx.root);
    await runIdleWake({ ...fx.base, llm, deliverMessage: () => {} });
    await runIdleWake({ ...fx.base, llm: fakeLlm(JSON.stringify({ action: 'none' })) });
    await runIdleWake({ ...fx.base, llm: fakeLlm(JSON.stringify({ action: 'diary', diary: '日记' })), writeDiary: () => {} });
    await runIdleWake({ ...fx.base, llm: fakeLlm(JSON.stringify({ action: 'tool', tool: 'bilibili.browse', args: {} })), executeTool: (a) => executed.push(a) });
    await runIdleWake({ ...fx.base, llm: fakeLlm(JSON.stringify({ action: 'tool', tool: 'unknown.tool', args: {} })), executeTool: (a) => executed.push(a) });
    assert.equal(executed.length, 1);
    assert.equal(calls.length, 1);
    assert.deepEqual(listTree(fx.root), baseline, '运行决策层不得写任何新文件/改文件');
    assert.deepEqual(baseline.filter((f) => !f.endsWith('idle-consent.json')), before, '仅 grant 写入既有同意文件');

    // 显式入参校验（不落 cwd、不猜默认）
    const { archiveId, runtimeDir, dataDir, now, sensation, changes, candidates } = fx.base;
    await assert.rejects(() => runIdleWake(), /对象入参/u);
    await assert.rejects(() => runIdleWake({ runtimeDir, dataDir, now, sensation, changes, candidates }), /archiveId/u);
    await assert.rejects(() => runIdleWake({ archiveId, dataDir, now, sensation, changes, candidates }), /runtimeDir/u);
    await assert.rejects(() => runIdleWake({ archiveId, runtimeDir, now, sensation, changes, candidates }), /dataDir/u);
    await assert.rejects(() => runIdleWake({ archiveId, runtimeDir, dataDir, now: NaN, sensation, changes, candidates }), /now/u);
    await assert.rejects(() => runIdleWake({ archiveId, runtimeDir, dataDir, now, sensation: null, changes, candidates }), /sensation/u);
    await assert.rejects(() => runIdleWake({ archiveId, runtimeDir, dataDir, now, sensation, changes: null, candidates }), /changes/u);
    await assert.rejects(() => runIdleWake({ archiveId, runtimeDir, dataDir, now, sensation, changes, candidates: null }), /candidates/u);
    assert.equal(existsSync(join(process.cwd(), 'xinyun')), false);
  } finally {
    fx.cleanup();
  }
});
