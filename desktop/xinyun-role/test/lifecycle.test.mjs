/**
 * test/lifecycle.test.mjs —— 生命周期 / 资源归属 / 隐藏 bug 回归
 *
 * 覆盖：
 *  - 多轮 apply/dispose（含宿主 ctx.effect 卸载）不累积监听、effect、preset、agent hooks、定时器；
 *  - agent created/disposed 与 agent 作用域单独销毁都释放 hooks/Map/绑定/AbortController/强引用；
 *  - 卸载取消在飞首轮 speech（LLM_ABORTED、无 unhandled rejection、超时定时器清理、单飞表清空）；
 *  - agent disposed 取消在飞提交（signal 传播、错误被处理、无绑定/锁残留）；
 *  - 事件监听抛错不打断宿主且写入诊断；agent/created 未被 await 也不产生 unhandledRejection；
 *  - 陈旧 disposed / 旧实例回调不干扰新状态；
 *  - 负控制：正常卸载无清理错误、重复 dispose 幂等、未卸载时资源确实生效；
 *  - 锁异常/损坏释放不残留。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { apply } from '../index.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { firstTurnInflightSize } from '../lib/first-turn.js';
import { tempRoot, dataDir, runThrough, makeStore, makeMachine, firstTurnInput, readJson } from './_fixtures.mjs';

async function nextTick() {
  await new Promise((resolve) => setImmediate(resolve));
}

async function waitFor(predicate, label = 'condition', tries = 100) {
  for (let index = 0; index < tries; index += 1) {
    if (predicate()) return;
    await nextTick();
  }
  throw new Error(`waitFor 超时：${label}`);
}

/** 假 DSH 宿主：完整追踪 ctx.on / ctx.effect / preset / agent 作用域资源。 */
function makeLifecycleHost(options = {}) {
  const listeners = new Map();
  const effects = new Set();
  const presets = new Set();
  const services = new Map();
  if (options.stream !== undefined) {
    services.set('llm', { stream: options.stream, listProviders: () => ['fake-p'] });
  }

  const addListener = (name, listener) => {
    const set = listeners.get(name) ?? new Set();
    set.add(listener);
    listeners.set(name, set);
    return () => {
      const current = listeners.get(name);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) listeners.delete(name);
    };
  };

  const effect = (fn, label) => {
    const entry = { label, disposed: false, cleanup: null };
    const cleanup = fn();
    if (typeof cleanup === 'function') entry.cleanup = cleanup;
    effects.add(entry);
    let active = true;
    const disposer = () => {
      if (!active) return;
      active = false;
      effects.delete(entry);
      if (!entry.disposed) {
        entry.disposed = true;
        if (typeof entry.cleanup === 'function') entry.cleanup();
      }
    };
    entry.disposer = disposer;
    return disposer;
  };

  const serviceLlm = services.get('llm');
  const ctx = {
    ...(serviceLlm === undefined ? {} : { llm: serviceLlm }),
    get: (name) => services.get(name) ?? null,
    inject: (names, callback) => (typeof callback === 'function' ? callback(ctx) : undefined),
    on: addListener,
    effect,
    agentDefaultModel: { currentSelection: () => ({ provider: 'fake-p', model: 'fake-m' }) },
    agentPresets: {
      register(definition) {
        const entry = { definition };
        presets.add(entry);
        return () => { presets.delete(entry); };
      },
    },
  };
  services.set('agentPresets', ctx.agentPresets);
  services.set('agentDefaultModel', ctx.agentDefaultModel);

  const listenerSnapshot = (name) => [...(listeners.get(name) ?? [])];
  const listenerCount = () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0);

  async function emitSerial(name, payload) {
    for (const listener of listenerSnapshot(name)) {
      await listener(payload);
    }
  }

  function emitNoAwait(name, payload) {
    for (const listener of listenerSnapshot(name)) {
      void listener(payload);
    }
  }

  function emitSessionEvent(session, event) {
    for (const listener of listenerSnapshot('session/event')) {
      listener(session, event);
    }
  }

  function unloadEffects() {
    for (const entry of [...effects]) entry.disposer();
  }

  function makeSession(id, cwd, preset) {
    return {
      id,
      header: { id, cwd, agentPreset: preset },
      seq: 0,
      events: [],
      append(type, data) {
        const event = { type, seq: this.seq++, data };
        this.events.push(event);
        emitSessionEvent(this, event);
        return event;
      },
      deriveMessages() { return []; },
    };
  }

  async function createAgent({ sessionId, cwd, preset = 'xinyun-role', failBeforeHooks = false }) {
    const session = makeSession(sessionId, cwd, preset);
    const sections = new Map();
    const contexts = new Map();
    const preSteps = [];
    const agentEffects = new Set();
    const agentCtx = {
      systemPrompt: {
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
      effect(fn, label) {
        const entry = { label, disposed: false, cleanup: null };
        const cleanup = fn();
        if (typeof cleanup === 'function') entry.cleanup = cleanup;
        agentEffects.add(entry);
        let active = true;
        return () => {
          if (!active) return;
          active = false;
          agentEffects.delete(entry);
          if (!entry.disposed) {
            entry.disposed = true;
            if (typeof entry.cleanup === 'function') entry.cleanup();
          }
        };
      },
    };
    const agent = { id: sessionId, session, options: { model: 'fake-m', agentPreset: preset }, ctx: agentCtx };
    if (!failBeforeHooks) await emitSerial('agent/created', { agent, source: 'startup' });
    return {
      agent,
      session,
      ctx: agentCtx,
      hooks: { sections, contexts, preSteps },
      /** 模拟宿主仅销毁 agent.ctx 作用域（未发 agent/disposed）。 */
      disposeScope() {
        for (const entry of [...agentEffects]) {
          if (typeof entry.cleanup === 'function') {
            // 直接调用 effect cleanup 模拟宿主 scope teardown（不经过 disposer 包装）。
            entry.disposed = true;
            entry.cleanup();
          }
        }
        agentEffects.clear();
      },
      agentEffectCount: () => agentEffects.size,
    };
  }

  async function disposeAgent(created) {
    await emitSerial('agent/disposed', { agent: created.agent });
  }

  async function emitDisposed(agent) {
    await emitSerial('agent/disposed', { agent });
  }

  return {
    ctx,
    listeners,
    effects,
    presets,
    listenerCount,
    effectCount: () => effects.size,
    presetCount: () => presets.size,
    listenerSnapshot,
    emitSerial,
    emitNoAwait,
    emitSessionEvent,
    unloadEffects,
    createAgent,
    disposeAgent,
    emitDisposed,
  };
}

function installTimerSpy() {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const active = new Set();
  let created = 0;
  globalThis.setTimeout = (fn, ms, ...args) => {
    created += 1;
    const handle = originalSetTimeout(() => {
      active.delete(handle);
      fn(...args);
    }, ms);
    active.add(handle);
    return handle;
  };
  globalThis.clearTimeout = (handle) => {
    active.delete(handle);
    return originalClearTimeout(handle);
  };
  return {
    active,
    createdCount: () => created,
    restore() {
      globalThis.setTimeout = originalSetTimeout;
      globalThis.clearTimeout = originalClearTimeout;
    },
  };
}

async function sealedArchive(t) {
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { store, archive };
}

// ── 1) 多轮 apply/dispose 不累积资源 ─────────────────────────────────────────

test('生命周期：12 轮 apply/dispose（含 createAgent）不累积监听/effect/preset/agent hooks/定时器', async () => {
  const t = tempRoot('xinyun-lifecycle-rounds-');
  const timerSpy = installTimerSpy();
  try {
    const host = makeLifecycleHost();
    const { store, archive } = await sealedArchive(t);
    for (let round = 0; round < 12; round += 1) {
      const applied = apply(host.ctx, {
        archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150,
        nowIso: () => '2026-12-15T00:00:00.000Z',
      });
      assert.equal(applied.configured, true);
      assert.equal(host.listenerCount(), 4, `第 ${round} 轮 apply 后应有 4 个插件监听（含 restart marker）`);
      assert.equal(host.effectCount(), 2, 'plugin effect + bridge effect（preset 已改为声明式，不再有运行时 preset effect）');
      assert.equal(host.presetCount(), 0, 'apply 不再运行时注册 preset');
      assert.equal(applied.preset.registered, false);
      assert.equal(applied.preset.mode, 'declarative');
      assert.equal(applied.isDisposed(), false);

      const created = await host.createAgent({ sessionId: 'sess-round', cwd: archive.workspacePath });
      assert.equal(created.hooks.preSteps.length, 1);
      assert.equal(created.hooks.sections.size, 1);
      assert.equal(created.hooks.contexts.size, 1);
      assert.equal(applied.loopBridge.sessions.size, 1);
      assert.equal(readJson(xinyunPaths(archive.runtimeDir).sessionBindingPath).activeSessionId, 'sess-round');

      const result = applied.dispose();
      assert.equal(result.alreadyDisposed, false);
      assert.deepEqual(result.errors, []);
      assert.equal(applied.isDisposed(), true);
      assert.equal(applied.dispose().alreadyDisposed, true, '重复 dispose 幂等');
      assert.equal(host.listenerCount(), 0, '卸载后插件监听清零');
      assert.equal(host.effectCount(), 0, '卸载后 ctx.effect 清零');
      assert.equal(host.presetCount(), 0, '卸载后预设保持无运行时注册残留');
      assert.equal(applied.loopBridge.sessions.size, 0);
      assert.equal(created.hooks.preSteps.length, 0, 'agent/pre-step 监听已清理');
      assert.equal(created.hooks.sections.size, 0, 'systemPrompt section 已清理');
      assert.equal(created.hooks.contexts.size, 0, 'systemPrompt context 已清理');
      assert.equal(created.agentEffectCount(), 0, 'agent.ctx.effect 已清理');
      assert.equal(readJson(xinyunPaths(archive.runtimeDir).sessionBindingPath).activeSessionId, null);
    }
    assert.equal(timerSpy.active.size, 0, '多轮 apply/dispose 不累积定时器');
    assert.equal(timerSpy.createdCount(), 0, 'apply/agent 创建/释放阶段不应创建定时器');
    assert.equal(readJson(xinyunPaths(archive.runtimeDir).sessionBindingPath).boundSessionIds.length, 1);
    assert.equal(store.list().length, 1);
  } finally {
    timerSpy.restore();
    t.cleanup();
  }
});

test('生命周期：真实异步 registry 语义下，声明式 preset 重复启用/禁用/重启无 Duplicate，插件 apply/dispose 不触碰 register', async () => {
  const t = tempRoot('xinyun-lifecycle-duplicate-');
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  try {
    // 假 registry 复刻真实 @deepseek-ai/dsh-agent-preset-registry：async register + Duplicate 检查 + async unregister。
    const definitions = new Map();
    let registerCalls = 0;
    let unregisterCalls = 0;
    const agentPresets = {
      async register(definition) {
        registerCalls += 1;
        await nextTick();
        if (definitions.has(definition.id)) throw new Error(`Duplicate agent preset: ${definition.id}`);
        await nextTick();
        definitions.set(definition.id, definition);
        let disposed = false;
        return async () => {
          if (disposed) return;
          disposed = true;
          unregisterCalls += 1;
          await nextTick();
          if (definitions.get(definition.id) === definition) definitions.delete(definition.id);
        };
      },
    };
    const makeHost = () => {
      const listeners = new Map();
      const effects = new Set();
      const ctx = {
        get(name) { return name === 'agentPresets' ? agentPresets : undefined; },
        on(name, listener) {
          const set = listeners.get(name) ?? new Set();
          set.add(listener);
          listeners.set(name, set);
          return () => set.delete(listener);
        },
        effect(fn) {
          const cleanup = fn();
          const entry = { cleanup };
          effects.add(entry);
          let active = true;
          return () => {
            if (!active) return;
            active = false;
            effects.delete(entry);
            if (typeof cleanup === 'function') cleanup();
          };
        },
      };
      const unload = () => {
        for (const entry of [...effects]) {
          effects.delete(entry);
          if (typeof entry.cleanup === 'function') entry.cleanup();
        }
      };
      return { ctx, unload };
    };
    const declarativeDefinition = {
      id: 'xinyun-role',
      name: '方寸心云 · 角色',
      description: 'declarative',
      plugins: [],
    };

    // 启用 bundle：声明式行经 dsh-agent-preset 注册一次。
    let unregisterPreset = await agentPresets.register(declarativeDefinition);
    assert.equal(definitions.has('xinyun-role'), true);
    assert.equal(registerCalls, 1);

    for (let cycle = 0; cycle < 4; cycle += 1) {
      // 插件启用 + 多个会话/Agent 创建期间：apply 多次都不调用 register，故不触发 Duplicate。
      const host = makeHost();
      const handles = [];
      for (let round = 0; round < 3; round += 1) {
        handles.push(apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 }));
      }
      assert.equal(registerCalls, cycle + 1, 'apply 不触碰 agentPresets.register');
      assert.equal(definitions.size, 1);
      assert.equal(handles.every((handle) => handle.preset.registered === false), true);
      for (const handle of handles) assert.deepEqual(handle.dispose().errors, []);

      // 禁用插件/bundle：声明式行 async unregister 完成；插件卸载不误删声明式注册。
      await unregisterPreset();
      assert.equal(definitions.has('xinyun-role'), false);
      assert.equal(unregisterCalls, cycle + 1);
      host.unload();

      // 重新启用：async register 成功，不出现 Duplicate / unhandled rejection。
      unregisterPreset = await agentPresets.register(declarativeDefinition);
      assert.equal(definitions.has('xinyun-role'), true);
      assert.equal(registerCalls, cycle + 2);
    }
    assert.equal(unhandled.length, 0, '反复启用/禁用不得产生 unhandled rejection');

    // 负控制：重复 register 确实抛出 Duplicate（证明上面的无 Duplicate 不是假 registry 太宽松）。
    await assert.rejects(
      () => agentPresets.register(declarativeDefinition),
      /Duplicate agent preset: xinyun-role/,
    );
    // 清理模拟残留，避免 unhandled。
    await unregisterPreset();
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
    t.cleanup();
  }
});

test('生命周期：宿主 ctx.effect 卸载路径（不手动调 dispose）也清理监听/preset/绑定', async () => {
  const t = tempRoot('xinyun-lifecycle-host-unload-');
  try {
    const host = makeLifecycleHost();
    const { archive } = await sealedArchive(t);
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const created = await host.createAgent({ sessionId: 'sess-unload', cwd: archive.workspacePath });
    assert.equal(applied.isDisposed(), false);
    assert.equal(host.listenerCount(), 4);

    host.unloadEffects(); // 模拟宿主插件卸载：只触发 ctx.effect cleanup
    assert.equal(applied.isDisposed(), true);
    assert.equal(host.listenerCount(), 0);
    assert.equal(host.effectCount(), 0);
    assert.equal(host.presetCount(), 0);
    await nextTick();
    assert.equal(host.presetCount(), 0);
    assert.equal(applied.loopBridge.sessions.size, 0);
    assert.equal(created.hooks.preSteps.length, 0);
    assert.equal(created.hooks.sections.size, 0);
    assert.equal(readJson(xinyunPaths(archive.runtimeDir).sessionBindingPath).activeSessionId, null);
  } finally { t.cleanup(); }
});

// ── 2) agent created/disposed 资源释放 ───────────────────────────────────────

test('生命周期：agent 作用域单独销毁与 agent/disposed 均释放 hooks/Map/绑定/AbortController/强引用', async () => {
  const t = tempRoot('xinyun-lifecycle-agent-');
  try {
    const host = makeLifecycleHost();
    const { archive } = await sealedArchive(t);
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const bindingPath = xinyunPaths(archive.runtimeDir).sessionBindingPath;

    // A) 仅 agent.ctx 作用域销毁（未发 agent/disposed）：effect cleanup 负责摘除 sessions 并释放绑定。
    const first = await host.createAgent({ sessionId: 'sess-agent', cwd: archive.workspacePath });
    const firstState = applied.loopBridge.sessions.get('sess-agent');
    assert.ok(firstState);
    assert.equal(firstState.aborted, false);
    first.disposeScope();
    assert.equal(firstState.aborted, true);
    assert.equal(firstState.released, true);
    assert.equal(firstState.agent, null, '释放后不保留已 disposed agent 强引用');
    assert.equal(firstState.session, null);
    assert.equal(applied.loopBridge.sessions.size, 0);
    assert.equal(applied.loopBridge.inspect('sess-agent'), null);
    assert.equal(first.hooks.preSteps.length, 0);
    assert.equal(first.hooks.sections.size, 0);
    assert.equal(first.hooks.contexts.size, 0);
    assert.equal(readJson(bindingPath).activeSessionId, null);
    assert.equal(existsSync(xinyunPaths(archive.runtimeDir).archiveLockPath), false, '释放后不留锁文件');

    // B) 同一会话恢复（新 agent 实例）：陈旧 disposed（旧 agent）不得打掉新状态。
    const second = await host.createAgent({ sessionId: 'sess-agent', cwd: archive.workspacePath });
    const secondState = applied.loopBridge.sessions.get('sess-agent');
    assert.ok(secondState);
    assert.equal(applied.loopBridge.inspect('sess-agent').bound, true);
    await host.emitDisposed(first.agent); // 陈旧 disposed 回调
    assert.equal(applied.loopBridge.sessions.get('sess-agent'), secondState, '陈旧 disposed 不得释放新 agent');
    assert.equal(applied.loopBridge.inspect('sess-agent').bound, true);

    // C) 正常 agent/disposed 释放（新 agent 自己）。
    await host.disposeAgent(second);
    assert.equal(secondState.aborted, true);
    assert.equal(secondState.released, true);
    assert.equal(secondState.agent, null);
    assert.equal(secondState.session, null);
    assert.equal(applied.loopBridge.sessions.size, 0);
    assert.equal(applied.loopBridge.inspect('sess-agent'), null);
    assert.equal(second.hooks.preSteps.length, 0);
    assert.equal(second.hooks.sections.size, 0);
    assert.equal(second.hooks.contexts.size, 0);
    assert.equal(readJson(bindingPath).activeSessionId, null);
    assert.deepEqual(applied.loopBridge.errors, []);

    const disposed = applied.dispose();
    assert.deepEqual(disposed.errors, []);
  } finally { t.cleanup(); }
});

// ── 3) 卸载取消在飞首轮 speech ───────────────────────────────────────────────

test('生命周期：卸载取消在飞首轮 speech（LLM_ABORTED、无 unhandled rejection、定时器清理、单飞表清空）', async () => {
  const t = tempRoot('xinyun-lifecycle-inflight-');
  const timerSpy = installTimerSpy();
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  try {
    const { archive } = await sealedArchive(t);
    let streamStarted;
    const startedPromise = new Promise((resolve) => { streamStarted = resolve; });
    const host = makeLifecycleHost({
      stream(options) {
        streamStarted(options);
        return (async function* () {
          // 永远挂起：依赖插件卸载时 AbortSignal 中止并清理 120s 超时定时器。
          await new Promise(() => {});
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    });
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    assert.ok(applied.runner);
    const runPromise = applied.runner.run(firstTurnInput(archive, { cwd: archive.workspacePath, model: 'fake-m' }));
    await startedPromise;
    await nextTick();
    assert.equal(timerSpy.active.size, 1, '在飞 speech 期间存在 1 个超时定时器');
    assert.equal(firstTurnInflightSize(), 1, '单飞表记录在飞首轮');

    const result = applied.dispose();
    assert.deepEqual(result.errors, []);
    await assert.rejects(
      () => runPromise,
      (error) => error.code === 'LLM_ABORTED' && error.stage === 'speech',
    );
    await nextTick();
    assert.equal(timerSpy.active.size, 0, '卸载后超时定时器已清理');
    assert.equal(firstTurnInflightSize(), 0, '单飞表已清空');
    assert.equal(unhandled.length, 0, '不得出现 unhandled rejection');

    await assert.rejects(
      () => applied.runner.run(firstTurnInput(archive)),
      (error) => error.code === 'RUNNER_DISPOSED',
    );
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
    timerSpy.restore();
    t.cleanup();
  }
});

// ── 4) agent disposed 取消在飞提交 ───────────────────────────────────────────

test('生命周期：agent disposed 取消在飞提交（signal 中止、错误被消化、无 unhandled rejection、无锁残留）', async () => {
  const t = tempRoot('xinyun-lifecycle-commit-');
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  try {
    const host = makeLifecycleHost();
    const { archive } = await sealedArchive(t);
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const created = await host.createAgent({ sessionId: 'sess-commit', cwd: archive.workspacePath });
    let commitCalls = 0;
    let observedSignal = null;
    applied.loopBridge.committer = {
      commitTurn(input) {
        commitCalls += 1;
        observedSignal = input.signal;
        return new Promise((resolve, reject) => {
          if (input.signal?.aborted) {
            reject(new Error('aborted-before-start'));
            return;
          }
          input.signal?.addEventListener('abort', () => reject(new Error('aborted-in-flight')), { once: true });
        });
      },
    };

    created.session.append('turn/start', { turn: 1 });
    created.session.append('user/message', {
      id: 'user-1', role: 'user', content: [{ type: 'text', text: '你好呀' }], source: { kind: 'user' },
    });
    created.session.append('assistant/message', {
      turn: 1, step: 1,
      message: { id: 'assistant-1', role: 'assistant', content: [{ type: 'text', text: '我在这里' }], source: { kind: 'model' } },
    });
    created.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } });
    await waitFor(() => commitCalls === 1, 'fake committer 被调用');
    assert.equal(observedSignal instanceof AbortSignal, true);
    assert.equal(observedSignal.aborted, false);

    await host.disposeAgent(created);
    await waitFor(() => observedSignal.aborted === true, '在飞提交 signal 被中止');
    await nextTick();
    await nextTick();
    assert.equal(applied.loopBridge.sessions.size, 0);
    assert.equal(applied.loopBridge.inspect('sess-commit'), null);
    assert.equal(readJson(xinyunPaths(archive.runtimeDir).sessionBindingPath).activeSessionId, null);
    assert.equal(existsSync(xinyunPaths(archive.runtimeDir).archiveLockPath), false, '取消后不残留档案锁');
    assert.equal(unhandled.length, 0, '取消在飞提交不得产生 unhandled rejection');
    assert.deepEqual(await applied.loopBridge.flush(), []);
    applied.dispose();
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
    t.cleanup();
  }
});

// ── 5) 事件处理器异常隔离 + 未 await 的 Promise ─────────────────────────────

test('生命周期：事件处理器抛错不打断宿主并可见记录；agent/created 未被 await 也无 unhandledRejection', async () => {
  const t = tempRoot('xinyun-lifecycle-listener-errors-');
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  try {
    const host = makeLifecycleHost();
    const { archive } = await sealedArchive(t);
    const applied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const bridge = applied.loopBridge;

    // session/event 处理器抛错：wrapper 捕获记录，不向宿主抛出。
    const originalSession = bridge.onSessionEvent.bind(bridge);
    bridge.onSessionEvent = () => { throw new Error('session-boom'); };
    assert.doesNotThrow(() => host.emitSessionEvent({ id: 'sess-x' }, { type: 'turn/start', data: {} }));
    assert.equal(bridge.errors.some((entry) => entry.where === 'session/event' && entry.message.includes('session-boom')), true);
    bridge.onSessionEvent = originalSession;

    // agent/disposed 处理器抛错：wrapper 捕获记录，不向宿主抛出。
    const originalDisposed = bridge.onAgentDisposed.bind(bridge);
    bridge.onAgentDisposed = () => { throw new Error('disposed-boom'); };
    await assert.doesNotReject(() => host.emitDisposed({ id: 'sess-x', session: { id: 'sess-x' } }));
    assert.equal(bridge.errors.some((entry) => entry.where === 'agent/disposed' && entry.message.includes('disposed-boom')), true);
    bridge.onAgentDisposed = originalDisposed;

    // agent/created 异步拒绝且宿主不 await：不允许 unhandledRejection，错误可见记录。
    const originalCreated = bridge.onAgentCreated.bind(bridge);
    bridge.onAgentCreated = async () => { throw new Error('created-async-boom'); };
    host.emitNoAwait('agent/created', {
      agent: { id: 'sess-noawait', session: { id: 'sess-noawait', header: { cwd: archive.workspacePath, agentPreset: 'xinyun-role' } } },
    });
    await waitFor(
      () => bridge.errors.some((entry) => entry.where === 'agent/created' && entry.message.includes('created-async-boom')),
      'agent/created 异步错误被记录',
    );
    await nextTick();
    assert.equal(unhandled.length, 0, '未被宿主 await 的监听拒绝不得变成 unhandledRejection');
    bridge.onAgentCreated = originalCreated;

    // 负控制：恢复原处理器后正常 session/event 不再新增错误。
    const beforeCount = bridge.errors.length;
    host.emitSessionEvent({ id: 'sess-none' }, { type: 'turn/start', data: {} });
    assert.equal(bridge.errors.length, beforeCount);
    applied.dispose();
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
    t.cleanup();
  }
});

// ── 6) HMR 旧实例回调不干扰新实例 ────────────────────────────────────────────

test('生命周期：旧桥 dispose 后保留的旧监听回调不再接管/写盘/注册，新 apply 独立工作', async () => {
  const t = tempRoot('xinyun-lifecycle-hmr-');
  try {
    const host = makeLifecycleHost();
    const { archive } = await sealedArchive(t);
    const oldApplied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const oldListeners = {
      created: host.listenerSnapshot('agent/created'),
      disposed: host.listenerSnapshot('agent/disposed'),
      session: host.listenerSnapshot('session/event'),
    };
    assert.equal(oldListeners.created.length, 1);
    oldApplied.dispose();
    assert.equal(host.listenerCount(), 0);

    const bindingPath = xinyunPaths(archive.runtimeDir).sessionBindingPath;
    // 模拟宿主/旧引用在卸载后仍回调旧桥监听。
    const stalePayload = {
      agent: { id: 'sess-stale', session: { id: 'sess-stale', header: { cwd: archive.workspacePath, agentPreset: 'xinyun-role' } } },
    };
    await oldListeners.created[0](stalePayload);
    oldListeners.disposed[0]({ agent: stalePayload.agent });
    oldListeners.session[0](stalePayload.agent.session, { type: 'turn/start', data: { turn: 1 } });
    await nextTick();
    assert.equal(existsSync(bindingPath), false, '旧桥回调不得写绑定');
    assert.equal(oldApplied.loopBridge.sessions.size, 0);
    assert.deepEqual(oldApplied.loopBridge.errors, []);

    // 新实例正常接管。
    const newApplied = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    const created = await host.createAgent({ sessionId: 'sess-hmr-new', cwd: archive.workspacePath });
    assert.equal(newApplied.loopBridge.inspect('sess-hmr-new').bound, true);
    assert.equal(created.hooks.preSteps.length, 1);
    newApplied.dispose();
    assert.equal(host.listenerCount(), 0);
  } finally { t.cleanup(); }
});

// ── 7) 负控制：未配置句柄 / 资源确实存在 / 锁释放 ─────────────────────────────

test('生命周期负控制：裸 ctx apply 无资源、未配置 dispose 幂等；锁在异常/损坏文件下仍释放', async () => {
  const host = makeLifecycleHost();
  const t = tempRoot('xinyun-lifecycle-lock-');
  try {
    const bare = apply({}, { homedir: t.dir });
    assert.equal(bare.configured, false);
    assert.equal(bare.dispose().alreadyDisposed, false);
    assert.equal(bare.dispose().alreadyDisposed, true);
    assert.equal(host.listenerCount(), 0);

    const store = makeStore(t.archivesRoot);
    const archive = store.create({ name: '锁测试' });
    const lockPath = xinyunPaths(archive.runtimeDir).archiveLockPath;
    assert.equal(existsSync(lockPath), false);

    // 正控制：持锁期间锁文件确实存在；异常路径 finally 释放。
    assert.throws(() => store.withArchiveLockSync(archive.archiveId, { ownerSessionId: 't' }, () => {
      assert.equal(existsSync(lockPath), true, '持锁期间锁文件存在');
      throw new Error('boom');
    }), /boom/);
    assert.equal(existsSync(lockPath), false, '异常后不残留锁');

    await assert.rejects(
      () => store.withArchiveLock(archive.archiveId, { ownerSessionId: 't' }, async () => {
        assert.equal(existsSync(lockPath), true);
        throw new Error('async-boom');
      }),
      /async-boom/,
    );
    assert.equal(existsSync(lockPath), false, '异步异常后不残留锁');

    // 隐藏 bug 回归：锁文件损坏（无法解析）时 release 仍清理锁文件。
    const handle = store.acquireArchiveLock(archive.archiveId, { ownerSessionId: 't' });
    writeFileSync(lockPath, 'not-json', 'utf8');
    handle.release();
    assert.equal(existsSync(lockPath), false, '损坏锁文件在 release 时清理，不残留');
  } finally { t.cleanup(); }
});
