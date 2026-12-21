/**
 * test/idle-usher.test.mjs —— 回合间隙「替身」生命周期 v1（仅运行态，不是记忆）
 *
 * 全程 fake runtime/timers/agent/LLM（临时档案+临时数据目录）：
 *  - 不调真实模型/网络，不写真实档案/真实 DSH，不新增 timer；
 *  - 只验证 lib/idle-usher.js 运行态、LoopBridge 生命周期接线、BackgroundService 唯一脉冲门控。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { apply, bindSession, LoopBridge } from '../index.js';
import { makeMachine, makeIo, makeStore, readJson, runThrough, tempRoot, dataDir as realDataDir } from './_fixtures.mjs';
import { xinyunPaths } from '../lib/archive-store.js';
import {
  armUsher,
  disarmUsher,
  markUsherBaseline,
  loadUsher,
  usherGateOf,
  IDLE_USHER_SCHEMA,
  IDLE_USHER_VERSION,
  IDLE_USHER_FILE,
} from '../lib/idle-usher.js';
import { createBackgroundService } from '../lib/background-service.js';
import { markDrowsy, recordWorldSleep, recordWorldWake, settleWaking } from '../lib/sleep-wake.js';
import { APPRAISAL_DELTA_SYSTEM } from '../../../app/dist/core/appraisal-delta.js';

const BASE_NOW = Math.floor(Date.now() / 1000);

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
    world: { nature: '山地', civ: '孤居', sync: false, seed: 'usher-seed', section: '用户的天气：阴；现在：夜晚', weather: '阴', daypart: '夜晚', mode: 'offline', ...world },
  };
}

function makeDataDir(root, { enabled = true } = {}) {
  const dir = join(root, 'data');
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(realDataDir, 'preset-axis.json'), join(dir, 'preset-axis.json'));
  copyFileSync(join(realDataDir, 'self-act-config.json'), join(dir, 'self-act-config.json'));
  copyFileSync(join(realDataDir, 'vad-loads.json'), join(dir, 'vad-loads.json'));
  writeJson(join(dir, 'refresh-config.json'), { schema: 'refresh-config/1', dayCut: { offsetHours: 0, splitHour: 0 } });
  writeJson(join(dir, 'calendar-config.json'), { schema: 'calendar-config/v1', weekStartDay: 1, birthdays: [], festivals: [] });
  writeJson(join(dir, 'proactive-config.json'), { schema: 'proactive-config/1', enabled });
  return dir;
}

function writeSensorInputs(runtimeDir, now) {
  mkdirSync(join(runtimeDir, 'turns'), { recursive: true });
  mkdirSync(join(runtimeDir, 'cache'), { recursive: true });
  // 只补齐感受器读数所需字段（保留封存断面的其余字段，不破坏 LoopBridge 提交前置条件）。
  const snapshotFile = join(runtimeDir, 'snapshot.json');
  const current = readJson(snapshotFile);
  const sample = snapshotOf();
  writeJson(snapshotFile, {
    ...current,
    initParams: { ...sample.initParams, ...current.initParams },
    character: {
      ...current.character,
      emotion: { ...sample.character.emotion, ...current.character?.emotion },
      affection: { ...sample.character.affection, ...current.character?.affection },
      derived: { ...sample.character.derived, ...current.character?.derived },
    },
    world: { ...sample.world, ...current.world },
  });
  writeJson(join(runtimeDir, 'turns', '0001.json'), {
    schema: 'xinyun-turn/v1', turn: 1, at: now - 600, user: '我回来了。', her: ['好啊。'],
  });
  writeJson(join(runtimeDir, 'expectations.json'), {
    kind: 'expectation-store',
    records: [{ id: 'e1', what: '一起去看海', state: 'pending', dueAt: (now + 3600) * 1000, kind: 'explicit', weight: 0.5 }],
  });
  writeJson(join(runtimeDir, 'expectation-chains.json'), {
    kind: 'expectation-chain-store', version: 'expectation-chain/v1',
    chains: [{ id: 'exp:a', topic: '一起去看海', status: 'open', points: [{ at: now - 100 }], lastAt: now - 100, expiresAt: now + 100000 }],
  });
  writeJson(join(runtimeDir, 'cache', 'hibernate.json'), {
    schema: 'cache-partition/v1', owner: 'hibernate',
    entries: [{
      trace: { trigger: 'turn.commit', at: now - 600, seq: 0 }, owner: 'hibernate', created: now - 600,
      data: { hibernating: false, lastSeenAt: now - 600, fallAsleepAt: null, wokeAt: null, asleepSeconds: 0, offlineDays: null },
    }],
  });
}

function changeSnapshot(runtimeDir, options = {}) {
  const file = join(runtimeDir, 'snapshot.json');
  const current = readJson(file);
  const next = snapshotOf({
    emotion: options.emotion ?? { emo_joy: 0.4 },
    world: options.world ?? { weather: '晴', daypart: '清晨' },
  });
  writeJson(file, {
    ...current,
    character: {
      ...current.character,
      emotion: { ...current.character.emotion, ...next.character.emotion },
      derived: { ...current.character.derived, ...next.character.derived },
    },
    world: { ...current.world, weather: next.world.weather, daypart: next.world.daypart, mode: next.world.mode },
  });
}

/* ────────────────────────── 最小假 DSH loop 宿主 ────────────────────────── */

function makeFakeDshLoopHost(options = {}) {
  const listeners = new Map();
  const services = new Map();
  const replies = Array.isArray(options.replies) && options.replies.length > 0 ? [...options.replies] : ['我记住了'];
  const modelCalls = [];
  let replyIndex = 0;

  const plugins = {
    agentPresets: { register() { return { ok: true }; } },
    agentDefaultModel: { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) },
    llm: {
      stream(callOptions) {
        if (callOptions?.system === APPRAISAL_DELTA_SYSTEM) {
          return (async function* stream() {
            yield { type: 'text-delta', text: JSON.stringify({ d_joy: 0, d_sadness: 0, d_disgust: 0, d_fear: 0, d_anger: 0, surprise: 0 }) };
            yield { type: 'finish', reason: { kind: 'completed' } };
          })();
        }
        throw new Error('loop 路径不应直接调用 ctx.llm.stream');
      },
      listProviders: () => ['fake-provider'],
    },
    get(name) { return services.get(name) ?? null; },
    inject(names, callback) { return typeof callback === 'function' ? callback(ctx) : undefined; },
  };
  const ctx = {
    ...plugins,
    sessionProjections: {
      stateOf(session, key) {
        if (key === 'agentPreset') return session.header.agentPreset ?? null;
        return undefined;
      },
    },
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
  };
  services.set('agentPresets', plugins.agentPresets);
  services.set('agentDefaultModel', plugins.agentDefaultModel);
  services.set('llm', plugins.llm);

  function dispatchSessionEvent(session, event) {
    for (const listener of [...(listeners.get('session/event') ?? [])]) {
      try { listener(session, event); } catch { /* 宿主包含监听错误 */ }
    }
  }
  async function emitSerial(name, payload) {
    for (const listener of [...(listeners.get(name) ?? [])]) await listener(payload);
  }

  class FakeSession {
    constructor(id, cwd, preset) {
      this.id = id;
      this.header = { id, cwd, agentPreset: preset };
      this.seq = 0;
      this.events = [];
      this.messageEvents = [];
    }

    append(type, data) {
      const event = { type, seq: this.seq++, data };
      this.events.push(event);
      if (type === 'system/message' || type === 'user/message' || type === 'assistant/message') {
        this.messageEvents.push(event);
      }
      dispatchSessionEvent(this, event);
      return event;
    }

    deriveMessages() {
      return this.messageEvents.map((event) => (event.type === 'user/message' ? event.data : event.data.message));
    }
  }

  async function createAgent({ sessionId, cwd, preset = 'xinyun-role', model = 'fake-model' }) {
    const session = new FakeSession(sessionId, cwd, preset);
    const sections = new Map();
    const contexts = new Map();
    const preSteps = [];
    const agentCtx = {
      systemPrompt: {
        section(definition) { sections.set(definition.name, definition); return () => sections.delete(definition.name); },
        context(definition) { contexts.set(definition.name, definition); return () => contexts.delete(definition.name); },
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
      effect(fn) {
        const dispose = fn();
        return () => { if (typeof dispose === 'function') dispose(); };
      },
    };
    const followups = [];
    const agent = {
      id: sessionId,
      session,
      options: { provider: 'fake-provider', model, agentPreset: preset },
      ctx: agentCtx,
      status: 'idle',
      followup(message) { followups.push(message); },
    };

    async function runPreStep(messages, turn) {
      const payload = { agent, messages, turn, step: 1, signal: new AbortController().signal };
      let index = 0;
      const next = async () => {
        if (index >= preSteps.length) return { kind: 'enter', messages };
        const listener = preSteps[index++];
        return listener(payload, next);
      };
      return next();
    }

    async function runTurn(userText, { message } = {}) {
      const turn = session.events.filter((event) => event.type === 'turn/start').length + 1;
      session.append('turn/start', { turn });
      const userMessage = message ?? {
        id: `user-${turn}`,
        role: 'user',
        content: [{ type: 'text', text: userText }],
        source: { kind: 'user' },
      };
      await runPreStep([userMessage], turn);
      session.append('user/message', userMessage);
      const reply = replies[replyIndex++ % replies.length];
      modelCalls.push({ turn, userText, reply });
      session.append('assistant/message', {
        turn,
        step: 1,
        message: {
          id: `assistant-${turn}`,
          role: 'assistant',
          content: [{ type: 'text', text: reply }],
          source: { kind: 'model', provider: 'fake-provider', model: 'fake-model' },
        },
        stream: [],
      });
      session.append('step/end', { turn, step: 1 });
      session.append('turn/end', { turn, reason: { kind: 'completed' } });
      return { turn, reply };
    }

    await emitSerial('agent/created', { agent, source: 'startup' });
    return { agent, session, ctx: agentCtx, hooks: { preSteps }, followups, runPreStep, runTurn };
  }

  async function disposeAgent(created) {
    await emitSerial('agent/disposed', { agent: created.agent });
  }

  return { ctx, createAgent, disposeAgent, modelCalls };
}

/* ────────────────────────── 1) idle-usher 运行态单元测试 ────────────────────────── */

test('idle-usher：arm/disarm/load/gate；schema/version；generation 单调；原子写无 tmp；无路径泄漏；显式 runtimeDir', () => {
  const t = tempRoot('xinyun-usher-unit-');
  const runtimeDir = join(t.dir, 'runtime');
  const usherPath = xinyunPaths(runtimeDir).idleUsherPath;
  try {
    // 缺文件：load missing；gate 按 armed 兼容放行
    const missing = loadUsher({ runtimeDir });
    assert.equal(missing.status, 'missing');
    assert.equal(missing.file, 'xinyun/idle-usher.json');
    const missingGate = usherGateOf({ runtimeDir });
    assert.equal(missingGate.allowed, true);
    assert.equal(missingGate.compatible, true);
    assert.equal(missingGate.status, 'missing');

    // 显式 runtimeDir：空/缺省 fail-visible（不依赖 cwd）
    assert.throws(() => armUsher({ at: BASE_NOW, sessionId: 's1' }), (error) => error.code === 'ARCHIVE_PATH_INVALID');
    assert.throws(() => loadUsher({}), (error) => error.code === 'ARCHIVE_PATH_INVALID');
    assert.throws(() => armUsher({ runtimeDir, at: BASE_NOW }), (error) => error.code === 'INVALID_INPUT');
    assert.throws(() => armUsher({ runtimeDir, sessionId: 's1' }), (error) => error.code === 'INVALID_INPUT');

    const armed = armUsher({ runtimeDir, at: BASE_NOW, sessionId: 'sess-a', reason: 'turn-end', lastTurn: 2 });
    assert.equal(armed.ok, true);
    assert.equal(armed.generation, 1);
    assert.equal(armed.state.schema, IDLE_USHER_SCHEMA);
    assert.equal(armed.state.version, IDLE_USHER_VERSION);
    assert.equal(armed.state.armed, true);
    assert.equal(armed.state.sessionId, 'sess-a');
    assert.equal(armed.state.armedAt, BASE_NOW);
    assert.equal(armed.state.disarmedAt, null);
    assert.equal(armed.state.reason, 'turn-end');
    assert.equal(armed.state.baselinePending, true, '每次 arm 都置 baselinePending=true');
    assert.equal(armed.state.lastTurn, 2);
    assert.equal(existsSync(usherPath), true);
    assert.equal(readFileSync(usherPath, 'utf8').includes(t.dir), false, '运行态文件不得含绝对路径');
    assert.equal(existsSync(`${usherPath}.tmp`), false, '原子写后无 tmp 残留');
    let loaded = loadUsher({ runtimeDir });
    assert.equal(loaded.status, 'ok');
    assert.deepEqual(loaded.state, armed.state);
    assert.equal(usherGateOf({ runtimeDir }).allowed, true);
    assert.equal(usherGateOf({ runtimeDir }).armed, true);

    // disarm：generation 单调递增；armed=false；gate 拒绝
    const disarmed = disarmUsher({ runtimeDir, at: BASE_NOW + 5, sessionId: 'sess-a', reason: 'user-turn' });
    assert.equal(disarmed.state.armed, false);
    assert.equal(disarmed.state.generation, 2);
    assert.ok(disarmed.generation > armed.generation);
    assert.equal(disarmed.state.disarmedAt, BASE_NOW + 5);
    assert.equal(disarmed.state.armedAt, BASE_NOW);
    assert.equal(disarmed.state.reason, 'user-turn');
    assert.equal(disarmed.state.baselinePending, true, 'disarm 保持既有 baselinePending');
    assert.equal(disarmed.state.lastTurn, 2, '未提供时保留既有 lastTurn');
    const disarmedGate = usherGateOf({ runtimeDir });
    assert.equal(disarmedGate.allowed, false);
    assert.equal(disarmedGate.armed, false);
    assert.equal(disarmedGate.generation, 2);

    // 显式 generation 必须严格递增
    assert.throws(
      () => armUsher({ runtimeDir, at: BASE_NOW + 6, sessionId: 'sess-a', generation: 2 }),
      (error) => error.code === 'INVALID_INPUT',
    );
    assert.throws(
      () => armUsher({ runtimeDir, at: BASE_NOW + 6, sessionId: 'sess-a', generation: 1 }),
      (error) => error.code === 'INVALID_INPUT',
    );
    const again = armUsher({ runtimeDir, at: BASE_NOW + 10, sessionId: 'sess-b', generation: 5, reason: 'agent-created' });
    assert.equal(again.state.generation, 5);
    assert.equal(again.state.sessionId, 'sess-b');
    assert.equal(again.state.armed, true);
    assert.equal(again.state.baselinePending, true);
    const after = disarmUsher({ runtimeDir, at: BASE_NOW + 12 });
    assert.equal(after.state.generation, 6);
    assert.equal(after.state.sessionId, 'sess-b', '未传 sessionId 时沿用既有');
  } finally {
    t.cleanup();
  }
});

test('idle-usher：markUsherBaseline 清基线（原子写、gen 不变、不改 armed；旧文件缺省 false；坏文件/写失败不覆盖）', () => {
  const t = tempRoot('xinyun-usher-mark-');
  try {
    const runtimeDir = join(t.dir, 'runtime');
    const usherPath = xinyunPaths(runtimeDir).idleUsherPath;
    // 缺文件：no-op，不新建
    const missing = markUsherBaseline({ runtimeDir, at: BASE_NOW });
    assert.equal(missing.ok, true);
    assert.equal(missing.skipped, 'missing');
    assert.equal(missing.state, null);
    assert.equal(existsSync(usherPath), false, 'mark 缺文件不新建');

    // 旧文件缺 baselinePending ⇒ 缺省 false
    mkdirSync(dirname(usherPath), { recursive: true });
    writeJson(usherPath, {
      schema: IDLE_USHER_SCHEMA, version: IDLE_USHER_VERSION, armed: true, generation: 3,
      sessionId: 'sess-old', armedAt: BASE_NOW - 20, disarmedAt: null, reason: 'turn-end',
    });
    const oldLoaded = loadUsher({ runtimeDir });
    assert.equal(oldLoaded.status, 'ok');
    assert.equal(oldLoaded.state.baselinePending, false);
    assert.equal(oldLoaded.state.generation, 3);
    assert.equal(usherGateOf({ runtimeDir }).baselinePending, false);

    // 新 arm：baselinePending=true；mark 清除；generation 不变、armed 不变、原子写无 tmp
    rmSync(usherPath, { force: true });
    const armed = armUsher({ runtimeDir, at: BASE_NOW, sessionId: 'sess-mark' });
    assert.equal(armed.state.baselinePending, true);
    assert.equal(armed.state.generation, 1);
    const marked = markUsherBaseline({ runtimeDir, at: BASE_NOW + 1 });
    assert.equal(marked.ok, true);
    assert.equal(marked.state.baselinePending, false);
    assert.equal(marked.state.armed, true, 'mark 不改 armed');
    assert.equal(marked.state.generation, 1, 'mark 不增 generation');
    assert.equal(marked.generation, 1);
    assert.equal(marked.state.sessionId, 'sess-mark');
    assert.equal(marked.state.armedAt, BASE_NOW);
    assert.equal(existsSync(`${usherPath}.tmp`), false, 'mark 原子写后无 tmp 残留');
    assert.equal(readFileSync(usherPath, 'utf8').includes(t.dir), false);
    const after = loadUsher({ runtimeDir });
    assert.equal(after.state.baselinePending, false);
    assert.equal(after.state.generation, 1);
    assert.equal(usherGateOf({ runtimeDir }).baselinePending, false);
    assert.equal(usherGateOf({ runtimeDir }).allowed, true);
    // 幂等：再次 mark 无变化
    const beforeBytes = readFileSync(usherPath, 'utf8');
    const again = markUsherBaseline({ runtimeDir, at: BASE_NOW + 2 });
    assert.equal(again.state.generation, 1);
    assert.equal(again.unchanged, true);
    assert.equal(readFileSync(usherPath, 'utf8'), beforeBytes);

    // 坏文件：fail-visible 抛 FILE_CORRUPT，不覆盖；坏 at 拒绝
    assert.throws(() => markUsherBaseline({ runtimeDir, at: 'bad' }), (error) => error.code === 'INVALID_INPUT');
    const bad = '{broken usher mark';
    writeFileSync(usherPath, bad, 'utf8');
    assert.throws(() => markUsherBaseline({ runtimeDir }), (error) => error.code === 'FILE_CORRUPT');
    assert.equal(readFileSync(usherPath, 'utf8'), bad, '坏文件不得被 mark 覆盖');

    // 原子写失败：原文件保持、无 tmp、错误脱敏、generation 不变
    rmSync(usherPath, { force: true });
    armUsher({ runtimeDir, at: BASE_NOW + 10, sessionId: 'sess-mark' });
    const goodBefore = readFileSync(usherPath, 'utf8');
    const fx = makeIo();
    fx.failOnceEnding(`${IDLE_USHER_FILE}.tmp`);
    let caught = null;
    try {
      markUsherBaseline({ runtimeDir, io: fx.io, at: BASE_NOW + 11 });
    } catch (error) {
      caught = error;
    }
    assert.ok(caught);
    assert.equal(caught.code, 'USHER_WRITE_FAILED');
    assert.equal(caught.message.includes(t.dir), false);
    assert.equal(readFileSync(usherPath, 'utf8'), goodBefore);
    assert.equal(existsSync(`${usherPath}.tmp`), false);
    assert.equal(loadUsher({ runtimeDir }).state.baselinePending, true, '写失败保留 pending');
  } finally {
    t.cleanup();
  }
});

test('idle-usher：坏文件 fail-visible 不覆盖；原子写失败原文件不变；错误脱敏无路径/密钥', () => {
  const t = tempRoot('xinyun-usher-corrupt-');
  const runtimeDir = join(t.dir, 'runtime');
  const usherPath = xinyunPaths(runtimeDir).idleUsherPath;
  try {
    mkdirSync(dirname(usherPath), { recursive: true });
    const bad = '{broken usher json';
    writeFileSync(usherPath, bad, 'utf8');
    const loaded = loadUsher({ runtimeDir });
    assert.equal(loaded.status, 'corrupt');
    assert.equal(loaded.state, null);
    assert.equal(loaded.error.message.includes(t.dir), false);
    const gate = usherGateOf({ runtimeDir });
    assert.equal(gate.allowed, false, '坏文件按 false 不 wake');
    assert.equal(gate.status, 'corrupt');
    assert.equal(gate.gaps.length, 1);
    assert.equal(gate.gaps[0].includes(t.dir), false);
    assert.throws(() => armUsher({ runtimeDir, at: BASE_NOW, sessionId: 's1' }), (error) => error.code === 'FILE_CORRUPT');
    assert.throws(() => disarmUsher({ runtimeDir, at: BASE_NOW }), (error) => error.code === 'FILE_CORRUPT');
    assert.equal(readFileSync(usherPath, 'utf8'), bad, '坏文件不得被覆盖');

    // 未知 schema 同样 fail-visible 不覆盖
    const wrong = `${JSON.stringify({ schema: 'unknown/v9', version: 9 })}\n`;
    writeFileSync(usherPath, wrong, 'utf8');
    assert.equal(loadUsher({ runtimeDir }).status, 'corrupt');
    assert.equal(usherGateOf({ runtimeDir }).allowed, false);
    assert.throws(() => armUsher({ runtimeDir, at: BASE_NOW, sessionId: 's1' }), (error) => error.code === 'FILE_CORRUPT');
    assert.equal(readFileSync(usherPath, 'utf8'), wrong);

    // 原子写失败：原文件保持原样、无 .tmp 残留、错误脱敏
    rmSync(usherPath, { force: true });
    armUsher({ runtimeDir, at: BASE_NOW, sessionId: 'sess-a' });
    const goodBefore = readFileSync(usherPath, 'utf8');
    const fx = makeIo();
    fx.failOnceEnding(`${IDLE_USHER_FILE}.tmp`);
    let caught = null;
    try {
      armUsher({ runtimeDir, at: BASE_NOW + 30, sessionId: 'sess-a', io: fx.io });
    } catch (error) {
      caught = error;
    }
    assert.ok(caught);
    assert.equal(caught.code, 'USHER_WRITE_FAILED');
    assert.equal(caught.message.includes(t.dir), false, '错误消息不得泄路径');
    assert.equal(readFileSync(usherPath, 'utf8'), goodBefore, '写失败不得破坏原文件');
    assert.equal(existsSync(`${usherPath}.tmp`), false, '无 tmp 残留');

    // reason 脱敏（密钥/路径样式）
    const sanitized = armUsher({ runtimeDir, at: BASE_NOW + 31, sessionId: 'sess-a', reason: `C:\\Users\\me\\secret.json api_key=topsecret ${t.dir}` });
    assert.equal(sanitized.state.reason.includes('topsecret'), false);
    assert.equal(sanitized.state.reason.includes(t.dir), false);
    assert.equal(readFileSync(usherPath, 'utf8').includes(t.dir), false);
  } finally {
    t.cleanup();
  }
});

/* ────────────────────────── 2) LoopBridge + 唯一脉冲门控生命周期 ────────────────────────── */

async function sealedFixture(prefix) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, archive };
}

test('生命周期：绑定初始 arm → 首拍重建基线不 wake → 用户轮 disarm 后不 wake → turn/end arm 首拍重建基线 → 再变化才 wake', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我记住了', '你叫小明呀'] });
  const { t, archive } = await sealedFixture('xinyun-usher-lifecycle-');
  const clock = { now: BASE_NOW };
  const dataDir = realDataDir;
  const runtimeDir = archive.runtimeDir;
  const paths = xinyunPaths(runtimeDir);
  const wakeCalls = [];
  let handle = null;
  try {
    handle = apply(host.ctx, {
      archivesRoot: t.archivesRoot,
      homedir: t.dir,
      dataDir,
      clock: () => clock.now,
      idleEnabled: true,
      onIdleWake: async (payload) => { wakeCalls.push(payload); },
      backgroundIntervalMs: 60000,
    });
    writeSensorInputs(runtimeDir, BASE_NOW);
    const turn0 = readJson(paths.snapshotPath).turn;

    // 1) 绑定/初始 arm：agent/created 后 idle-usher.json 自动 armed（非忙碌回合）
    const created = await host.createAgent({ sessionId: 'sess-usher-1', cwd: archive.workspacePath });
    let usher = loadUsher({ runtimeDir });
    assert.equal(usher.status, 'ok');
    assert.equal(usher.state.armed, true);
    assert.equal(usher.state.sessionId, 'sess-usher-1');
    assert.equal(usher.state.reason, 'agent-created');
    assert.equal(usher.state.baselinePending, true, '初始绑定 arm 置 baselinePending=true');
    const genInitial = usher.state.generation;
    assert.equal(handle.loopBridge.inspect('sess-usher-1').usher.action, 'arm');

    // 基线 tick：初始 arm 后第一拍只重建基线、不 wake、清除 baselinePending、generation 不变
    const initialBaseline = await handle.background.tickArchive(archive.archiveId, { now: BASE_NOW });
    assert.equal(initialBaseline.ok, true, JSON.stringify(initialBaseline));
    assert.equal(initialBaseline.idle.lastOutcome, 'usher-baseline', JSON.stringify(initialBaseline.idle));
    assert.equal(initialBaseline.idle.lastWakeAt, null);
    assert.equal(initialBaseline.idle.usher.baselinePending, true);
    assert.equal(wakeCalls.length, 0, '初始 arm 后第一拍不 wake');
    usher = loadUsher({ runtimeDir });
    assert.equal(usher.state.baselinePending, false, '首拍后清除 baselinePending');
    assert.equal(usher.state.generation, genInitial, 'markUsherBaseline 不增 generation');
    assert.equal(usher.state.armed, true, 'markUsherBaseline 不改 armed');

    // 2) pre-step 用户轮开始 → disarm；即使 sensor 变化也不 wake
    const preUser = {
      id: 'pre-user-1', role: 'user', content: [{ type: 'text', text: '在吗' }], source: { kind: 'user' },
    };
    await created.runPreStep([preUser], 1);
    usher = loadUsher({ runtimeDir });
    assert.equal(usher.state.armed, false);
    assert.ok(usher.state.generation > genInitial);
    assert.equal(usher.state.reason, 'user-turn');
    const genDisarmed = usher.state.generation;

    clock.now = BASE_NOW + 60;
    changeSnapshot(runtimeDir);
    const disarmedTick = await handle.background.tickArchive(archive.archiveId, { now: clock.now });
    assert.equal(disarmedTick.ok, true, JSON.stringify(disarmedTick));
    assert.equal(wakeCalls.length, 0, '用户回合已 disarm：sensor 变化也不 wake');
    assert.equal(disarmedTick.idle.lastOutcome, 'usher-disarmed');
    assert.equal(disarmedTick.idle.usher.allowed, false);
    assert.equal(readJson(paths.idleSensorStatePath).lastResult, 'usher-disarmed');

    // 3) 完整用户轮：pre-step disarm → turn/end 提交成功后 arm
    await created.runTurn('我叫小明');
    await handle.loopBridge.flush('sess-usher-1');
    assert.equal(handle.loopBridge.inspect('sess-usher-1').lastCommitError, null);
    assert.equal(readJson(paths.snapshotPath).turn, turn0 + 1);
    usher = loadUsher({ runtimeDir });
    assert.equal(usher.state.armed, true);
    assert.equal(usher.state.reason, 'turn-end');
    assert.equal(usher.state.baselinePending, true, 'turn/end arm 置 baselinePending=true');
    assert.ok(usher.state.generation > genDisarmed);
    const genAfterTurnArm = usher.state.generation;
    assert.equal(handle.loopBridge.inspect('sess-usher-1').usher.action, 'arm');
    assert.equal(handle.loopBridge.inspect('sess-usher-1').usher.ok, true);

    // 刚结束回合自身造成的变化（turns/情绪/最后活动）在 arm 后首拍只重建基线，不 wake
    writeSensorInputs(runtimeDir, clock.now);
    clock.now = BASE_NOW + 120;
    changeSnapshot(runtimeDir, { emotion: { emo_joy: 0.2 }, world: { weather: '雨', daypart: '夜晚' } });
    const baselineAfterArm = await handle.background.tickArchive(archive.archiveId, { now: clock.now });
    assert.equal(baselineAfterArm.ok, true, JSON.stringify(baselineAfterArm));
    assert.equal(baselineAfterArm.idle.lastOutcome, 'usher-baseline', JSON.stringify(baselineAfterArm.idle.gaps));
    assert.equal(baselineAfterArm.idle.usher.baselinePending, true);
    assert.equal(wakeCalls.length, 0, 'turn/end arm 后第一拍不 wake');
    usher = loadUsher({ runtimeDir });
    assert.equal(usher.state.baselinePending, false);
    assert.equal(usher.state.generation, genAfterTurnArm, '首拍清标记不增 generation');
    assert.equal(usher.state.armed, true);

    // 基线之后真正的新变化：唯一脉冲只 wake 一次
    clock.now = BASE_NOW + 180;
    changeSnapshot(runtimeDir, { emotion: { emo_joy: 0.15 }, world: { weather: '雪', daypart: '清晨' } });
    const woke = await handle.background.tickArchive(archive.archiveId, { now: clock.now });
    assert.equal(woke.ok, true, JSON.stringify(woke));
    assert.equal(woke.idle.lastOutcome, 'wake-called', JSON.stringify(woke.idle.gaps));
    assert.equal(wakeCalls.length, 1, 'arm 后基线已重建，再变化才 wake 一次');
    assert.equal(wakeCalls[0].archiveId, archive.archiveId);

    // 4) agent 释放/销毁 → disarm
    const genBeforeDispose = usher.state.generation;
    await host.disposeAgent(created);
    usher = loadUsher({ runtimeDir });
    assert.equal(usher.state.armed, false);
    assert.equal(usher.state.reason, 'agent-disposed');
    assert.ok(usher.state.generation > genBeforeDispose);
    changeSnapshot(runtimeDir, { emotion: { emo_joy: 0.05 }, world: { weather: '风', daypart: '夜晚' } });
    const afterDispose = await handle.background.tickArchive(archive.archiveId, { now: clock.now + 5 });
    assert.equal(afterDispose.idle.lastOutcome, 'usher-disarmed');
    assert.equal(wakeCalls.length, 1);
  } finally {
    if (handle !== null && !handle.isDisposed()) handle.dispose();
    t.cleanup();
  }
});

test('循环：用户轮→arm→变化 wake→idle 上下文 pre-step→disarm→idle turn end→arm（sayIdle 不改 message shape）', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我记住了', '我也想你'] });
  const { t, archive } = await sealedFixture('xinyun-usher-loop-');
  const clock = { now: BASE_NOW };
  const dataDir = realDataDir;
  const runtimeDir = archive.runtimeDir;
  const paths = xinyunPaths(runtimeDir);
  const wakeCalls = [];
  let handle = null;
  try {
    handle = apply(host.ctx, {
      archivesRoot: t.archivesRoot,
      homedir: t.dir,
      dataDir,
      clock: () => clock.now,
      idleEnabled: true,
      onIdleWake: async (payload) => { wakeCalls.push(payload); },
      backgroundIntervalMs: 60000,
    });
    writeSensorInputs(runtimeDir, BASE_NOW);
    const turn0 = readJson(paths.snapshotPath).turn;
    const created = await host.createAgent({ sessionId: 'sess-usher-loop', cwd: archive.workspacePath });
    bindSession({ store: handle.store, archiveId: archive.archiveId, sessionId: 'sess-usher-loop' });

    // 用户轮 → 提交成功 turn/end → arm（baselinePending=true）
    await created.runTurn('你好');
    await handle.loopBridge.flush('sess-usher-loop');
    assert.equal(readJson(paths.snapshotPath).turn, turn0 + 1);
    assert.equal(loadUsher({ runtimeDir }).state.armed, true);
    assert.equal(loadUsher({ runtimeDir }).state.baselinePending, true);
    const chatBefore = readJson(paths.chatLogPath).lines.length;
    writeSensorInputs(runtimeDir, clock.now);

    // arm 后首拍只重建基线（含刚结束用户轮带来的变化），不 wake
    const userArmBaseline = await handle.background.tickArchive(archive.archiveId, { now: BASE_NOW });
    assert.equal(userArmBaseline.idle.lastOutcome, 'usher-baseline', JSON.stringify(userArmBaseline.idle.gaps));
    assert.equal(wakeCalls.length, 0, 'turn/end arm 后首拍不 wake');
    assert.equal(loadUsher({ runtimeDir }).state.baselinePending, false);
    // 基线之后变化 → wake
    clock.now = BASE_NOW + 60;
    changeSnapshot(runtimeDir);
    const woke = await handle.background.tickArchive(archive.archiveId, { now: clock.now });
    assert.equal(woke.idle.lastOutcome, 'wake-called', JSON.stringify(woke.idle.gaps));
    assert.equal(wakeCalls.length, 1);

    // idle 上下文经 sayIdle（LoopBridge.sayIdle 行为/形状不变：source.kind='xinyun-idle'）
    assert.equal(created.agent.status, 'idle');
    const said = handle.loopBridge.sayIdle(archive.archiveId, '我自己在这里。');
    assert.equal(said.ok, true, JSON.stringify(said));
    assert.equal(created.followups.length, 1);
    const idleMessage = created.followups[0];
    assert.equal(idleMessage.role, 'user');
    assert.equal(idleMessage.source.kind, 'xinyun-idle');
    assert.equal(idleMessage.source.form, 'notice');

    // 模拟真实 DSH loop：idle 上下文进入 user/message（source.kind='xinyun-idle'）并触发 pre-step → disarm
    const genBeforeIdleTurn = loadUsher({ runtimeDir }).state.generation;
    await created.runTurn('', { message: idleMessage });
    // pre-step 已 disarm（但 idle turn 的 turn/end completed 无用户原话 → 直接再 arm）
    await handle.loopBridge.flush('sess-usher-loop');
    const usherAfterIdle = loadUsher({ runtimeDir });
    assert.equal(usherAfterIdle.state.armed, true, 'idle turn end 后再武装');
    assert.equal(usherAfterIdle.state.reason, 'turn-end');
    assert.equal(usherAfterIdle.state.baselinePending, true, 'idle turn end arm 同样置 baselinePending=true');
    const genAfterIdleArm = usherAfterIdle.state.generation;
    assert.ok(usherAfterIdle.state.generation >= genBeforeIdleTurn + 2, 'disarm/arm 各推进 generation');
    assert.equal(readJson(paths.snapshotPath).turn, turn0 + 1, 'idle 上下文回合不提交档案状态');
    assert.equal(readJson(paths.chatLogPath).lines.length, chatBefore, 'idle 上下文回合不写聊天记录');
    assert.equal(created.session.events.some((event) => event.type === 'user/message' && event.data?.source?.kind === 'xinyun-idle'), true);

    // idle 上下文 turn-end 后首拍只重建基线、不自循环 wake
    writeSensorInputs(runtimeDir, clock.now);
    clock.now = BASE_NOW + 120;
    changeSnapshot(runtimeDir, { emotion: { emo_joy: 0.1 }, world: { weather: '雪', daypart: '清晨' } });
    const idleArmBaseline = await handle.background.tickArchive(archive.archiveId, { now: clock.now });
    assert.equal(idleArmBaseline.ok, true, JSON.stringify(idleArmBaseline));
    assert.equal(idleArmBaseline.idle.lastOutcome, 'usher-baseline', JSON.stringify(idleArmBaseline.idle.gaps));
    assert.equal(wakeCalls.length, 1, 'idle 上下文回合结束后第一拍不循环 wake');
    const usherAfterIdleBaseline = loadUsher({ runtimeDir });
    assert.equal(usherAfterIdleBaseline.state.armed, true);
    assert.equal(usherAfterIdleBaseline.state.baselinePending, false, 'idle arm 首拍同样清标记');
    assert.equal(usherAfterIdleBaseline.state.generation, genAfterIdleArm, '重建基线不增 generation');

    // 基线之后真正的新变化：唯一脉冲可再 wake
    clock.now = BASE_NOW + 180;
    changeSnapshot(runtimeDir, { emotion: { emo_joy: 0.05 }, world: { weather: '雾', daypart: '清晨' } });
    const wokeAgain = await handle.background.tickArchive(archive.archiveId, { now: clock.now });
    assert.equal(wokeAgain.idle.lastOutcome, 'wake-called', JSON.stringify(wokeAgain.idle.gaps));
    assert.equal(wakeCalls.length, 2);
  } finally {
    if (handle !== null && !handle.isDisposed()) handle.dispose();
    t.cleanup();
  }
});

/* ────────────────────────── 3) 坏文件/失败可见；不阻断普通回合；无 onIdleWake 不调 ────────────────────────── */

test('坏 idle-usher.json：唯一脉冲按 false 不 wake、gap 可见不覆盖；普通回合仍提交，usher 失败只记诊断', async () => {
  const host = makeFakeDshLoopHost({ replies: ['好的'] });
  const { t, archive } = await sealedFixture('xinyun-usher-corrupt-live-');
  const clock = { now: BASE_NOW };
  const dataDir = realDataDir;
  const runtimeDir = archive.runtimeDir;
  const paths = xinyunPaths(runtimeDir);
  const wakeCalls = [];
  let handle = null;
  try {
    handle = apply(host.ctx, {
      archivesRoot: t.archivesRoot,
      homedir: t.dir,
      dataDir,
      clock: () => clock.now,
      idleEnabled: true,
      onIdleWake: async (payload) => { wakeCalls.push(payload); },
      backgroundIntervalMs: 60000,
    });
    writeSensorInputs(runtimeDir, BASE_NOW);
    const created = await host.createAgent({ sessionId: 'sess-usher-bad', cwd: archive.workspacePath });

    // 基线 tick（初始 arm 后首拍只重建基线）
    const initBaseline = await handle.background.tickArchive(archive.archiveId, { now: BASE_NOW });
    assert.equal(initBaseline.idle.lastOutcome, 'usher-baseline');
    assert.equal(loadUsher({ runtimeDir }).state.baselinePending, false);

    // 写坏 usher 文件
    const bad = '{broken usher live';
    writeFileSync(paths.idleUsherPath, bad, 'utf8');
    clock.now = BASE_NOW + 60;
    changeSnapshot(runtimeDir);
    const ticked = await handle.background.tickArchive(archive.archiveId, { now: clock.now });
    assert.equal(ticked.ok, true, '坏 usher 不阻断调度 tick');
    assert.equal(wakeCalls.length, 0, '坏 usher 按 false 不 wake');
    assert.equal(ticked.idle.lastOutcome, 'usher-state-corrupt');
    assert.equal(ticked.idle.ok, true, JSON.stringify(ticked.idle.gaps));
    assert.equal(ticked.idle.usher.status, 'corrupt');
    assert.equal(ticked.idle.gaps.some((gap) => gap.includes('idle-usher.json')), true);
    assert.equal(JSON.stringify(ticked.idle).includes(t.dir), false, '诊断不泄漏路径');
    assert.equal(readFileSync(paths.idleUsherPath, 'utf8'), bad, '坏文件不被覆盖');
    const diag = handle.background.diagnostics();
    const entry = diag.archives.find((item) => item.archiveId === archive.archiveId);
    assert.equal(entry.usher.status, 'corrupt');
    assert.equal(entry.usher.allowed, false);
    assert.equal(entry.idle.gaps.some((gap) => gap.includes('idle-usher.json')), true);

    // 普通回合仍可提交：disarm/arm 失败只进诊断（脱敏），坏文件仍不被覆盖
    const turnsBefore = readJson(paths.snapshotPath).turn;
    await created.runTurn('还能说话吗');
    await handle.loopBridge.flush('sess-usher-bad');
    assert.equal(readJson(paths.snapshotPath).turn, turnsBefore + 1, 'usher 失败不阻断已成功的 turn');
    const state = handle.loopBridge.inspect('sess-usher-bad');
    assert.equal(state.lastCommitError, null);
    assert.equal(state.usher.ok, false);
    assert.equal(state.usher.error.message.includes(t.dir), false);
    assert.equal(handle.loopBridge.errors.some((item) => item.where === 'usher.disarm' || item.where === 'usher.arm'), true);
    assert.equal(readFileSync(paths.idleUsherPath, 'utf8'), bad, '坏 usher 文件仍未被覆盖');
  } finally {
    if (handle !== null && !handle.isDisposed()) handle.dispose();
    t.cleanup();
  }
});

test('安全闸：master 关闭仍可重建基线不 wake；坏 usher / 坏 sensor state 不覆盖且可见，修复后重建基线', async () => {
  const { t, store, archive } = await sealedFixture('xinyun-usher-baseline-guard-');
  const clock = { now: BASE_NOW };
  const dataDir = makeDataDir(t.dir, { enabled: false });
  const runtimeDir = archive.runtimeDir;
  const paths = xinyunPaths(runtimeDir);
  const wakeCalls = [];
  const service = createBackgroundService({
    store,
    dataDir,
    clock: () => clock.now,
    onIdleWake: async (payload) => { wakeCalls.push(payload); },
  });
  try {
    writeSensorInputs(runtimeDir, BASE_NOW);
    writeJson(join(runtimeDir, 'snapshot.json'), snapshotOf());
    bindSession({ store, archiveId: archive.archiveId, sessionId: 'sess-guard' });
    armUsher({ runtimeDir, at: BASE_NOW, sessionId: 'sess-guard', reason: 'test' });
    const genArmed = loadUsher({ runtimeDir }).state.generation;

    // 1) master 关闭：仍可重建基线、清标记、不 wake
    const first = await service.tickArchive(archive.archiveId, { now: BASE_NOW });
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(first.idle.enabled, false, 'master 关闭');
    assert.equal(first.idle.lastOutcome, 'usher-baseline', JSON.stringify(first.idle.gaps));
    assert.equal(wakeCalls.length, 0);
    assert.equal(readJson(paths.idleSensorStatePath).lastResult, 'usher-baseline');
    let usher = loadUsher({ runtimeDir });
    assert.equal(usher.state.baselinePending, false);
    assert.equal(usher.state.generation, genArmed, 'markUsherBaseline 不增 generation');
    assert.equal(usher.state.armed, true, 'markUsherBaseline 不改 armed');

    // 2) 坏 sensor state + baselinePending：不覆盖、不 wake、不清标记；修复后下一拍重建基线
    armUsher({ runtimeDir, at: BASE_NOW + 1, sessionId: 'sess-guard', reason: 'test-arm' });
    const genPending = loadUsher({ runtimeDir }).state.generation;
    const badSensor = '{broken sensor state';
    writeFileSync(paths.idleSensorStatePath, badSensor, 'utf8');
    clock.now = BASE_NOW + 60;
    changeSnapshot(runtimeDir);
    const badSensorTick = await service.tickArchive(archive.archiveId, { now: clock.now });
    assert.equal(badSensorTick.ok, true, '坏 sensor state 不阻断调度 tick');
    assert.equal(badSensorTick.idle.lastOutcome, 'sensor-state-corrupt');
    assert.equal(wakeCalls.length, 0, '坏 sensor state 不 wake');
    assert.equal(readFileSync(paths.idleSensorStatePath, 'utf8'), badSensor, '坏 sensor state 不得被覆盖');
    assert.equal(badSensorTick.idle.gaps.some((gap) => gap.includes('idle-sensor-state.json')), true);
    usher = loadUsher({ runtimeDir });
    assert.equal(usher.state.baselinePending, true, '未重建基线前不清 pending');
    assert.equal(usher.state.generation, genPending);
    // 移除坏文件（模拟修复）：下一拍重建基线并清标记，仍不 wake
    rmSync(paths.idleSensorStatePath, { force: true });
    clock.now = BASE_NOW + 120;
    changeSnapshot(runtimeDir, { emotion: { emo_joy: 0.2 }, world: { weather: '雨', daypart: '夜晚' } });
    const recovered = await service.tickArchive(archive.archiveId, { now: clock.now });
    assert.equal(recovered.idle.lastOutcome, 'usher-baseline', JSON.stringify(recovered.idle.gaps));
    assert.equal(wakeCalls.length, 0);
    usher = loadUsher({ runtimeDir });
    assert.equal(usher.state.baselinePending, false);
    assert.equal(usher.state.generation, genPending, '重建基线不增 generation');

    // 3) 坏 usher 文件（打开 master 以验证坏 usher 自身 fail-visible）：不 wake、不覆盖、不调用 markUsherBaseline
    writeJson(join(dataDir, 'proactive-config.json'), { schema: 'proactive-config/1', enabled: true });
    armUsher({ runtimeDir, at: BASE_NOW + 121, sessionId: 'sess-guard', reason: 'test-arm-2' });
    const badUsher = '{broken usher guard';
    writeFileSync(paths.idleUsherPath, badUsher, 'utf8');
    clock.now = BASE_NOW + 180;
    changeSnapshot(runtimeDir, { emotion: { emo_joy: 0.1 }, world: { weather: '雪', daypart: '清晨' } });
    const badUsherTick = await service.tickArchive(archive.archiveId, { now: clock.now });
    assert.equal(badUsherTick.ok, true, '坏 usher 不阻断调度 tick');
    assert.equal(badUsherTick.idle.lastOutcome, 'usher-state-corrupt');
    assert.equal(badUsherTick.idle.usher.status, 'corrupt');
    assert.equal(badUsherTick.idle.usher.baselinePending, false, '坏 usher 不推断 pending');
    assert.equal(badUsherTick.idle.gaps.some((gap) => gap.includes('idle-usher.json')), true);
    assert.equal(wakeCalls.length, 0);
    assert.equal(readFileSync(paths.idleUsherPath, 'utf8'), badUsher, '坏 usher 不得被覆盖');
    assert.equal(JSON.stringify(badUsherTick.idle).includes(t.dir), false, '诊断不泄漏路径');
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('无 onIdleWake 不调回调：armed 且有变化只记 wake-no-callback；不新增 timer', async () => {
  const { t, store, archive } = await sealedFixture('xinyun-usher-nocb-');
  const clock = { now: BASE_NOW };
  const dataDir = makeDataDir(t.dir, { enabled: true });
  const runtimeDir = archive.runtimeDir;
  const paths = xinyunPaths(runtimeDir);
  const service = createBackgroundService({ store, dataDir, clock: () => clock.now });
  try {
    writeSensorInputs(runtimeDir, BASE_NOW);
    writeJson(join(runtimeDir, 'snapshot.json'), snapshotOf());
    bindSession({ store, archiveId: archive.archiveId, sessionId: 'sess-nocb' });
    armUsher({ runtimeDir, at: BASE_NOW, sessionId: 'sess-nocb', reason: 'test' });
    const nocbBaseline = await service.tickArchive(archive.archiveId, { now: BASE_NOW });
    assert.equal(nocbBaseline.idle.lastOutcome, 'usher-baseline', '首拍只重建基线不 wake');
    assert.equal(loadUsher({ runtimeDir }).state.baselinePending, false);
    clock.now = BASE_NOW + 60;
    changeSnapshot(runtimeDir);
    const ticked = await service.tickArchive(archive.archiveId, { now: clock.now });
    assert.equal(ticked.idle.lastOutcome, 'wake-no-callback');
    assert.equal(readJson(paths.idleSensorStatePath).lastResult, 'wake-no-callback');

    // 仍只有原有单个 setInterval
    const intervals = [];
    const timed = createBackgroundService({
      store, dataDir, clock: () => clock.now,
      timers: {
        setInterval(fn, ms) { const h = { fn, ms, unref() {} }; intervals.push(h); return h; },
        clearInterval() {},
        setImmediate(fn) { return { fn, unref() {} }; },
        clearImmediate() {},
      },
    });
    try {
      timed.start({ runStartup: false });
      assert.equal(intervals.length, 1, '不新增 timer');
    } finally {
      timed.dispose();
    }
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('LoopBridge 静态纪律：idle-usher 运行态不读 cwd/不碰全局/不放记忆或人格内容', () => {
  const source = readFileSync(new URL('../lib/idle-usher.js', import.meta.url), 'utf8');
  assert.equal(/process\.chdir\s*\(/.test(source), false);
  assert.equal(source.includes('homedir'), false);
  assert.equal(source.includes('DSH_PROFILE'), false);
  assert.equal(source.includes('memory.json'), false);
  assert.equal(source.includes('persona'), false);
  assert.equal(source.includes('session.append'), false);
});

test('普通用户回合不被睡眠相位阻止：asleep/waking/drowsy 下 pre-step 不 reject、回合照常提交与 usher 生命周期', async () => {
  const host = makeFakeDshLoopHost({ replies: ['我在。', '刚醒，还有点困。', '嗯，听着呢。'] });
  const { t, archive } = await sealedFixture('xinyun-sleep-turn-');
  const clock = { now: BASE_NOW };
  const dataDir = realDataDir;
  const runtimeDir = archive.runtimeDir;
  const paths = xinyunPaths(runtimeDir);
  let handle = null;
  try {
    handle = apply(host.ctx, {
      archivesRoot: t.archivesRoot,
      homedir: t.dir,
      dataDir,
      clock: () => clock.now,
      idleEnabled: true,
      onIdleWake: async () => {},
      backgroundIntervalMs: 60000,
    });
    writeSensorInputs(runtimeDir, BASE_NOW);
    const turn0 = readJson(paths.snapshotPath).turn;
    const created = await host.createAgent({ sessionId: 'sess-sleep-turn', cwd: archive.workspacePath });
    bindSession({ store: handle.store, archiveId: archive.archiveId, sessionId: 'sess-sleep-turn' });

    // asleep：普通回合不被阻止（无 DSH pre-step 睡眠 gate；本轮未接）
    recordWorldSleep({ runtimeDir, at: BASE_NOW, now: BASE_NOW });
    await created.runTurn('你睡着了吗');
    await handle.loopBridge.flush('sess-sleep-turn');
    assert.equal(readJson(paths.snapshotPath).turn, turn0 + 1, 'asleep 时普通用户回合仍提交');
    assert.equal(handle.loopBridge.inspect('sess-sleep-turn').lastCommitError, null);
    assert.equal(host.modelCalls.length, 1);
    assert.equal(loadUsher({ runtimeDir }).state.armed, true, '回合结束仍按既有 usher arm');

    // waking：用户可正常回应（带睡眠惯性），回合照常提交
    recordWorldWake({ runtimeDir, at: clock.now + 1, now: clock.now + 1 });
    await created.runTurn('醒了吗');
    await handle.loopBridge.flush('sess-sleep-turn');
    assert.equal(readJson(paths.snapshotPath).turn, turn0 + 2, 'waking 时普通用户回合仍提交');
    assert.equal(host.modelCalls.length, 2);
    assert.equal(loadUsher({ runtimeDir }).state.baselinePending, true);

    // waking→awake→drowsy：仍可回应
    settleWaking({ runtimeDir, at: clock.now + 2, now: clock.now + 2 });
    markDrowsy({ runtimeDir, at: clock.now + 3, now: clock.now + 3 });
    await created.runTurn('困了吗');
    await handle.loopBridge.flush('sess-sleep-turn');
    assert.equal(readJson(paths.snapshotPath).turn, turn0 + 3);
    assert.equal(host.modelCalls.length, 3);
  } finally {
    if (handle !== null && !handle.isDisposed()) handle.dispose();
    t.cleanup();
  }
});
