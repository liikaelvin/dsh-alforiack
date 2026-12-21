/**
 * test/idle-tool-discovery.test.mjs —— 自动发现所有已装工具 → 唯一脉冲 idleToolsProvider
 *
 * 验证（不调模型、不写真实档案/真实 DSH 配置）：
 *  - loop-bridge 校验 agent 可见工具时保存全部可见工具的脱敏描述（name/description/hasParameters）；
 *  - LoopBridge.idleToolSchemasOf(archiveId) 按绑定 session 读取；未绑定/释放/校验失败返回 []；
 *  - index.js 把 loop-bridge 实时读取的 idleToolsProvider 注入 BackgroundService；
 *  - 真实 idle tick 触发 onIdleWake 时候选自动含第三方工具且 needsConsent:true、不自动执行；
 *  - provider 抛错只记 gap，不影响 pulse；清单不含内部路径/密钥/parameters 大对象。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { apply, createLoopBridge, ROLE_TOOL_NAMES } from '../index.js';
import { createBackgroundService } from '../lib/background-service.js';
import { bindSession } from '../lib/session-binding.js';
import { armUsher, loadUsher } from '../lib/idle-usher.js';
import { dataDir as realDataDir, tempRoot, makeStore, makeMachine, runThrough, readJson } from './_fixtures.mjs';

const BASE_NOW = 1797676813;

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

/** 最小假 DSH 作用域宿主：tools.register 按调用 scope 入层，schemas/get 只看该 scope 的可见层。 */
function createScopedHost(options = {}) {
  const layers = new Map();
  const listeners = new Map();
  const layerOf = (scope) => {
    const key = scope ?? 'global';
    if (!layers.has(key)) layers.set(key, new Map());
    return layers.get(key);
  };
  const makeFacade = (callScope) => ({
    register(definition) {
      const layer = layerOf(callScope);
      if (layer.has(definition.name)) throw new Error(`tool "${definition.name}" already registered`);
      layer.set(definition.name, definition);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        if (layer.get(definition.name) === definition) layer.delete(definition.name);
      };
    },
    get(name, viewScope) {
      if (options.getThrows === true) throw new Error('get boom');
      return layerOf(viewScope).get(name);
    },
    schemas(viewScope) {
      if (options.schemasThrows === true) throw new Error('schemas boom');
      return [...layerOf(viewScope).values()].map((definition) => ({
        name: definition.name,
        ...(typeof definition.description === 'string' ? { description: definition.description } : {}),
        ...(definition.parameters !== undefined ? { parameters: definition.parameters } : {}),
      }));
    },
  });

  const ctx = {
    get() { return null; },
    on(name, listener) {
      const list = listeners.get(name) ?? [];
      list.push(listener);
      listeners.set(name, list);
      return () => {
        const current = listeners.get(name) ?? [];
        const index = current.indexOf(listener);
        if (index >= 0) current.splice(index, 1);
      };
    },
    effect(execute) {
      const cleanup = execute();
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        if (typeof cleanup === 'function') cleanup();
      };
    },
  };

  function createAgent({ sessionId, cwd, preset = 'xinyun-role', initialTools = [] }) {
    const session = {
      id: sessionId,
      header: { id: sessionId, cwd, agentPreset: preset },
      seq: 0,
      events: [],
      append() {},
      deriveMessages() { return []; },
    };
    const sections = new Map();
    const contexts = new Map();
    const preSteps = [];
    const sys = {
      section(definition) {
        if (sections.has(definition.name)) throw new Error(`duplicate section ${definition.name}`);
        sections.set(definition.name, definition);
        return () => { if (sections.get(definition.name) === definition) sections.delete(definition.name); };
      },
      context(definition) {
        if (contexts.has(definition.name)) throw new Error(`duplicate context ${definition.name}`);
        contexts.set(definition.name, definition);
        return () => { if (contexts.get(definition.name) === definition) contexts.delete(definition.name); };
      },
    };
    const agentCtx = {
      get(name) {
        if (name === 'systemPrompt') return sys;
        return null;
      },
      on(name, listener) {
        if (name === 'agent/pre-step') {
          preSteps.push(listener);
          return () => {
            const index = preSteps.indexOf(listener);
            if (index >= 0) preSteps.splice(index, 1);
          };
        }
        return () => {};
      },
      effect(execute) {
        const cleanup = execute();
        let active = true;
        return () => {
          if (!active) return;
          active = false;
          if (typeof cleanup === 'function') cleanup();
        };
      },
      // 失败路径重试 inject 时不回调，保证走完 fail-visible 分支。
      inject() { return () => {}; },
    };
    const agent = {
      id: sessionId,
      session,
      options: { provider: 'fake-provider', model: 'fake-model', agentPreset: preset },
      ctx: agentCtx,
    };
    agentCtx.tools = makeFacade(agent);
    for (const definition of initialTools) layerOf(agent).set(definition.name, definition);
    return { agent, session, hooks: { sections, contexts, preSteps } };
  }

  async function emitSerial(name, payload) {
    for (const listener of [...(listeners.get(name) ?? [])]) await listener(payload);
  }

  return { ctx, layerOf, makeFacade, createAgent, emitSerial };
}

async function setupSealed(prefix) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ id: 'arc-idle-tools', name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, archive };
}

function makeBridge(host, store) {
  const { bridge } = createLoopBridge({
    ctx: host.ctx,
    store,
    dataDir: realDataDir,
    clock: () => BASE_NOW,
    nowIso: () => '2026-12-19T00:00:00.000Z',
  });
  return bridge;
}

const THIRD_PARTY_TOOL = {
  name: 'bilibili.browse',
  description: '打开 B 站看首页 C:\\Users\\me\\secret.json api_key=sk-secret12345678',
  parameters: { type: 'object', properties: { keyword: { type: 'string', default: 'secret-default' } } },
};

test('loop-bridge：校验可见工具时保存全部可见工具脱敏描述，idleToolSchemasOf 按绑定 session 读取，释放/未绑定为空', async () => {
  const { t, store, archive } = await setupSealed('xinyun-idle-tools-save-');
  const host = createScopedHost();
  const bridge = makeBridge(host, store);
  try {
    // 未绑定/无 session ⇒ []
    assert.deepEqual(bridge.idleToolSchemasOf(archive.archiveId), []);
    assert.deepEqual(bridge.idleToolSchemasOf('other-archive'), []);

    const created = host.createAgent({
      sessionId: 'sess-idle-save',
      cwd: archive.workspacePath,
      initialTools: [THIRD_PARTY_TOOL],
    });
    await host.emitSerial('agent/created', { agent: created.agent });

    const schemas = bridge.idleToolSchemasOf(archive.archiveId);
    const names = schemas.map((item) => item.name);
    for (const name of ROLE_TOOL_NAMES) assert.ok(names.includes(name), `应保存角色工具 ${name}`);
    assert.ok(names.includes('bilibili.browse'), '应保存第三方可见工具，不只存角色工具');
    assert.equal(names.length, ROLE_TOOL_NAMES.length + 1);
    assert.equal(new Set(names).size, names.length);

    const bili = schemas.find((item) => item.name === 'bilibili.browse');
    assert.equal(bili.hasParameters, true);
    assert.equal(bili.needsConsent, undefined, 'bridge 只保存描述事实，不代行同意模型');
    assert.equal('parameters' in bili, false, '不得暴露 parameters 大对象/默认值');
    assert.equal(bili.description.includes('C:\\\\Users'), false);
    assert.equal(bili.description.includes('secret.json'), false);
    assert.equal(bili.description.includes('sk-secret'), false);
    assert.equal(bili.description.includes('secret-default'), false);
    assert.equal(bili.description.includes('api_key='), true, '密钥赋值样式应被脱敏保留标记');

    const serialized = JSON.stringify(schemas);
    assert.equal(serialized.includes('C:\\\\Users'), false);
    assert.equal(serialized.includes('secret.json'), false);
    assert.equal(serialized.includes('sk-secret'), false);
    assert.equal(serialized.includes('secret-default'), false);
    assert.equal(serialized.includes('properties'), false, '不含 schema 结构大对象');
    assert.equal(serialized.includes(t.dir), false);

    // state 与 inspect/diagnostics 同步保存脱敏清单
    const inspected = bridge.inspect('sess-idle-save');
    assert.deepEqual(inspected.tools.availableToolSchemas, schemas);
    const diag = bridge.diagnostics().find((entry) => entry.sessionId === 'sess-idle-save');
    assert.deepEqual(diag.availableToolSchemas, schemas);

    // 修改返回值不污染内部 state
    schemas[0].name = 'tampered';
    assert.notEqual(bridge.idleToolSchemasOf(archive.archiveId)[0].name, 'tampered');

    // 释放后为空
    await host.emitSerial('agent/disposed', { agent: created.agent });
    assert.deepEqual(bridge.idleToolSchemasOf(archive.archiveId), []);
    assert.equal(bridge.inspect('sess-idle-save'), null);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('loop-bridge：tools.schemas 失败/不可见时 availableToolSchemas 为空并保留既有 gap 语义', async () => {
  const { t, store, archive } = await setupSealed('xinyun-idle-tools-fail-');
  const host = createScopedHost({ schemasThrows: true });
  const bridge = makeBridge(host, store);
  try {
    const created = host.createAgent({
      sessionId: 'sess-idle-fail',
      cwd: archive.workspacePath,
      initialTools: [THIRD_PARTY_TOOL],
    });
    await host.emitSerial('agent/created', { agent: created.agent });

    const inspected = bridge.inspect('sess-idle-fail');
    assert.equal(inspected.tools.registered, false, '校验失败不得谎报 toolsRegistered');
    assert.deepEqual(inspected.tools.availableToolSchemas, []);
    assert.deepEqual(bridge.idleToolSchemasOf(archive.archiveId), []);
    assert.equal(
      inspected.tools.gaps.some((gap) => gap.includes('tools.schemas(agent) 校验失败')),
      true,
      '既有 gap 语义保持可见',
    );
    assert.equal(inspected.stableText.includes('七件工具'), false, '不可见时提示词保持 toolsEnabled:false');

    await host.emitSerial('agent/disposed', { agent: created.agent });
    assert.deepEqual(bridge.idleToolSchemasOf(archive.archiveId), []);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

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

function writeRuntime(runtimeDir, now, { writeSnapshot = true } = {}) {
  mkdirSync(join(runtimeDir, 'turns'), { recursive: true });
  mkdirSync(join(runtimeDir, 'cache'), { recursive: true });
  if (writeSnapshot) writeJson(join(runtimeDir, 'snapshot.json'), snapshotOf());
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

/** 复制真实编译数据目录到临时目录，仅把临时 proactive-config.enabled 打开（真实文件保持 false）。 */
function makeTempIdleDataDir(root) {
  const dir = join(root, 'data');
  cpSync(realDataDir, dir, { recursive: true });
  const proactive = readJson(join(dir, 'proactive-config.json'));
  writeJson(join(dir, 'proactive-config.json'), { ...proactive, enabled: true });
  return dir;
}

test('index.js + 唯一脉冲：idleToolsProvider 实时读取 loop-bridge，onIdleWake 候选自动含第三方且 needsConsent:true，释放后消失', async () => {
  const t = tempRoot('xinyun-idle-tools-pulse-');
  const state = { now: BASE_NOW };
  const clock = () => state.now;
  const dataDir = makeTempIdleDataDir(t.dir);
  const host = createScopedHost();
  const calls = [];
  let applied;
  try {
    applied = apply(host.ctx, {
      archivesRoot: t.archivesRoot,
      homedir: t.dir,
      dataDir,
      clock,
      nowIso: () => '2026-12-19T00:00:00.000Z',
      onIdleWake: async (payload) => { calls.push(payload); },
      // 测试不跑 outbox 作业；只验证空闲感受器脉冲。
      backgroundJobRunner: () => ({ blocked: true, reason: 'test-stub' }),
    });
    assert.equal(applied.configured, true);
    assert.equal(applied.loopBridge !== null, true);

    const archive = applied.store.create({ id: 'pulse-idle-tools', name: '小云' });
    const { machine } = makeMachine(applied.store);
    await runThrough(machine, archive.archiveId, 'confirm');
    // 保留 runThrough confirm 的完整封存断面（补齐感受器要读的十维情绪／六维感情／派生维）；只补运行态读数文件。
    const snapshotFile = join(archive.runtimeDir, 'snapshot.json');
    const sealedSnapshot = readJson(snapshotFile);
    const baseSnapshot = snapshotOf();
    sealedSnapshot.character = {
      ...(sealedSnapshot.character ?? {}),
      emotion: { ...baseSnapshot.character.emotion, ...(sealedSnapshot.character?.emotion ?? {}) },
      affection: { ...baseSnapshot.character.affection, ...(sealedSnapshot.character?.affection ?? {}) },
      derived: { ...baseSnapshot.character.derived, ...(sealedSnapshot.character?.derived ?? {}) },
    };
    sealedSnapshot.world = { ...baseSnapshot.world, ...(sealedSnapshot.world ?? {}) };
    writeJson(snapshotFile, sealedSnapshot);
    writeRuntime(archive.runtimeDir, state.now, { writeSnapshot: false });

    // 接管前未绑定会话：provider 读取返回 []
    assert.deepEqual(applied.loopBridge.idleToolSchemasOf(archive.archiveId), []);

    // 接管会话并注册可见工具（含 bilibili.browse）
    const created = host.createAgent({
      sessionId: 'sess-pulse-idle',
      cwd: archive.workspacePath,
      initialTools: [THIRD_PARTY_TOOL],
    });
    await host.emitSerial('agent/created', { agent: created.agent });
    const providerSchemas = applied.loopBridge.idleToolSchemasOf(archive.archiveId);
    assert.ok(providerSchemas.some((item) => item.name === 'bilibili.browse'));
    assert.equal(applied.background.idleToolsProvider !== null, true, 'apply 默认注入 loop-bridge idleToolsProvider');

    // 已绑定（agent/created arm 置 baselinePending）后首次 tick 只重建基线
    assert.equal(loadUsher({ runtimeDir: archive.runtimeDir }).state.baselinePending, true);
    const baseline = await applied.background.tickArchive(archive.archiveId, { now: state.now });
    assert.equal(baseline.ok, true, JSON.stringify(baseline));
    assert.equal(baseline.idle.lastOutcome, 'usher-baseline', JSON.stringify(baseline.idle.gaps));
    assert.equal(baseline.idle.usher.baselinePending, true);
    assert.equal(loadUsher({ runtimeDir: archive.runtimeDir }).state.baselinePending, false);
    assert.equal(calls.length, 0, '首次只建基线不 wake');

    // 阻塞/冬眠/无材料之外：改断面产生变化，下一次 tick 过门调用 onIdleWake
    const mutateSnapshot = (emotion, world) => {
      const file = join(archive.runtimeDir, 'snapshot.json');
      const snapshot = readJson(file);
      snapshot.character = { ...(snapshot.character ?? {}) };
      snapshot.character.emotion = { ...(snapshot.character.emotion ?? {}), ...emotion };
      snapshot.world = {
        ...(snapshot.world ?? {}),
        ...world,
        section: `用户的天气：${world.weather}；现在：${world.daypart}`,
      };
      writeJson(file, snapshot);
    };
    const t1 = state.now + 60;
    state.now = t1;
    mutateSnapshot({ emo_joy: 0.4 }, { weather: '晴', daypart: '清晨' });
    const woke = await applied.background.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(woke.ok, true, JSON.stringify(woke));
    assert.equal(calls.length, 1, `有变化且过门只调一次 onIdleWake：${JSON.stringify(woke)}`);
    const payload = calls[0];
    assert.equal(payload.archiveId, archive.archiveId);
    const biliCandidate = payload.candidates.candidates.find((item) => item.id === 'bilibili.browse');
    assert.ok(biliCandidate, 'onIdleWake 候选应自动含 bilibili.browse');
    assert.equal(biliCandidate.needsConsent, true, '第三方能力仍需同意');
    assert.equal(biliCandidate.execution, 'consent-required', '不得自动执行');
    assert.equal('parameters' in biliCandidate, false);
    assert.equal(JSON.stringify(payload.candidates).includes('C:\\\\Users'), false);
    assert.equal(JSON.stringify(payload.candidates).includes('sk-secret'), false);
    assert.equal(payload.candidates.available.includes('bilibili.browse'), true);

    // 释放会话后同档案 provider 实时变回 []（未在 apply 期缓存旧列表）；随释放 disarm 替身
    await host.emitSerial('agent/disposed', { agent: created.agent });
    assert.deepEqual(applied.loopBridge.idleToolSchemasOf(archive.archiveId), []);
    assert.equal(loadUsher({ runtimeDir: archive.runtimeDir }).state.armed, false, 'agent 释放后替身 disarm');
    // 为验证“释放后候选不再含工具”的脉冲路径，显式重新武装（新生命周期下由 turn/end 等再 arm）。
    // 重新 arm 后第一拍只重建基线（不 wake），之后真正新变化再 wake。
    armUsher({ runtimeDir: archive.runtimeDir, at: t1, sessionId: 'sess-pulse-idle', reason: 'test-rearm' });
    const t2 = t1 + 60;
    state.now = t2;
    mutateSnapshot({ emo_joy: 0.2 }, { weather: '雨', daypart: '夜晚' });
    const rearmBaseline = await applied.background.tickArchive(archive.archiveId, { now: t2 });
    assert.equal(rearmBaseline.ok, true, JSON.stringify(rearmBaseline));
    assert.equal(rearmBaseline.idle.lastOutcome, 'usher-baseline', JSON.stringify(rearmBaseline.idle.gaps));
    assert.equal(calls.length, 1, 're-arm 首拍不 wake');
    assert.equal(loadUsher({ runtimeDir: archive.runtimeDir }).state.baselinePending, false);
    const t3 = t2 + 60;
    state.now = t3;
    mutateSnapshot({ emo_joy: 0.1 }, { weather: '雪', daypart: '清晨' });
    const afterRelease = await applied.background.tickArchive(archive.archiveId, { now: t3 });
    assert.equal(afterRelease.ok, true, JSON.stringify(afterRelease));
    assert.equal(calls.length, 2);
    assert.equal(afterRelease.idle.lastOutcome, 'wake-called', JSON.stringify(afterRelease.idle.gaps));
    assert.equal(
      calls[1].candidates.candidates.some((item) => item.id === 'bilibili.browse'),
      false,
      '释放后候选不再含已卸载会话的工具',
    );

    // 真实 proactive-config.enabled 仍为 false（未被本轮修改）
    assert.equal(readJson(join(realDataDir, 'proactive-config.json')).enabled, false);
  } finally {
    if (applied !== undefined) applied.dispose();
    t.cleanup();
  }
});

test('BackgroundService：idleToolsProvider 抛错只记 gap，不影响 pulse/onIdleWake', async () => {
  const t = tempRoot('xinyun-idle-tools-provider-fail-');
  const dataDir = join(t.dir, 'data');
  cpSync(realDataDir, dataDir, { recursive: true });
  const proactive = readJson(join(dataDir, 'proactive-config.json'));
  writeJson(join(dataDir, 'proactive-config.json'), { ...proactive, enabled: true });
  const state = { now: BASE_NOW };
  const clock = () => state.now;
  const store = makeStore(t.archivesRoot, { clock });
  const archive = store.create({ id: 'pulse-provider-fail', name: '小云' });
  writeRuntime(archive.runtimeDir, state.now);
  bindSession({ store, archiveId: archive.archiveId, sessionId: 'sess-provider-fail' });
  const calls = [];
  const service = createBackgroundService({
    store,
    dataDir,
    clock,
    onIdleWake: async (payload) => { calls.push(payload); },
    idleToolsProvider: () => { throw new Error('provider boom C:\\secret\\a.json api_key=supersecret'); },
  });
  try {
    await service.tickArchive(archive.archiveId, { now: state.now });
    const t1 = state.now + 60;
    state.now = t1;
    writeJson(join(archive.runtimeDir, 'snapshot.json'), snapshotOf({
      emotion: { emo_joy: 0.4 },
      world: { weather: '晴', daypart: '清晨' },
    }));
    const result = await service.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(result.ok, true, 'provider 抛错不得让 pulse 失败');
    assert.equal(calls.length, 1, `仍应触发 onIdleWake：${JSON.stringify(result)}`);
    assert.equal(result.idle.lastOutcome, 'wake-called');
    assert.equal(result.idle.gaps.some((gap) => gap.includes('空闲工具清单 provider 失败')), true);
    assert.equal(JSON.stringify(result.idle).includes('supersecret'), false);
    assert.equal(JSON.stringify(result.idle).includes(t.dir), false);
    assert.ok(calls[0].candidates.candidates.some((item) => item.id === 'message'));
  } finally {
    service.dispose();
    t.cleanup();
  }
});
