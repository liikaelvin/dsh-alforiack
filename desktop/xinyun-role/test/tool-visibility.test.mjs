/**
 * test/tool-visibility.test.mjs —— DSH tools 真实作用域语义回归
 *
 * 现场：/xinyun/admin/diagnostics 报 toolsRegistered:true（tools.register 没抛错），
 * 但模型函数列表看不到 edit_cognition。根因：tools.register 的作用域由调用 context 决定
 * （DSH ToolRuntime.register 用 this.layers.effect(this.ctx, ...)），旧代码经
 * agent.ctx.get('tools') 拿到的是未绑定 agent scope 的服务（或错误作用域），注册进
 * 了 agent 不可见的层。
 *
 * 本文件用更真实的假 tools：
 *  - register 按调用 facade 绑定的 scope 入层，只有 agent 自己层的工具进入 agent visible view；
 *  - get(name, scope) / schemas(scope) 只读该 scope 的可见层；
 *  - ctx.get('tools') 返回错误作用域（plugin）的 facade，模拟旧实现的坑；
 *  - agent.ctx.tools 直接属性绑定 agent scope；未 inject 时抛 Cordis 同款错误；
 *  - agent.ctx.inject(['tools'], childCtx => ...) 的 childCtx.tools 绑定 agent scope。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { createLoopBridge } from '../index.js';
import { ROLE_TOOL_NAMES } from '../lib/role-tools.js';
import { tempRoot, makeStore, makeMachine, runThrough, dataDir } from './_fixtures.mjs';

async function setupSealed(prefix) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ id: 'arc-vis', name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, archive };
}

function makeToolsRuntime({ omitSchemas = false } = {}) {
  const layers = new Map();
  const registerCalls = [];
  const disposeCalls = [];
  const layerOf = (scope) => {
    const key = scope ?? 'global';
    if (!layers.has(key)) layers.set(key, new Map());
    return layers.get(key);
  };
  const makeFacade = (callScope) => ({
    register(definition) {
      const layer = layerOf(callScope);
      if (layer.has(definition.name)) throw new Error(`tool "${definition.name}" is already registered in this scope`);
      layer.set(definition.name, definition);
      registerCalls.push({ scope: callScope, name: definition.name });
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        if (layer.get(definition.name) === definition) layer.delete(definition.name);
        disposeCalls.push({ scope: callScope, name: definition.name });
      };
    },
    get(name, viewScope) {
      return layerOf(viewScope).get(name);
    },
    getAll(viewScope) {
      return [...layerOf(viewScope).values()];
    },
    ...(omitSchemas ? {} : {
      schemas(viewScope) {
        return [...layerOf(viewScope).values()].map((definition) => ({ name: definition.name }));
      },
    }),
  });
  return {
    layers,
    layerOf,
    makeFacade,
    registerCalls,
    disposeCalls,
    visibleNames: (scope) => [...layerOf(scope).keys()],
  };
}

/**
 * mode:
 *  - 'direct'      : agent.ctx.tools 直接属性绑定 agent scope；
 *  - 'inject-only' : 直接属性抛 "without inject"，get('tools') 是 plugin 错误作用域，
 *                    只有 agent.ctx.inject(['tools'], childCtx => childCtx.tools) 绑定 agent scope；
 *  - 'invisible'   : 直接属性与 inject 子 context 的 tools 都落在 plugin 错误作用域
 *                    （register 返回 disposer 但 agent visible view 看不到）。
 */
function makeScopedHost({ mode = 'direct', runtimeOptions = {} } = {}) {
  const runtime = makeToolsRuntime(runtimeOptions);
  const listeners = new Map();
  const liveSessions = new Map();
  const titles = new Map();
  const services = new Map();

  const sessions = { get(id) { return liveSessions.get(id) ?? null; } };
  const sessionTitle = {
    get(session) {
      const id = session?.id;
      if (!liveSessions.has(id)) return undefined;
      return { title: titles.get(id) ?? '', source: titles.has(id) ? 'user' : 'auto', pinned: titles.has(id) };
    },
    rename(session, title) {
      titles.set(session.id, title);
      return { title, source: 'user', pinned: true };
    },
  };
  services.set('sessions', sessions);
  services.set('sessionTitle', sessionTitle);

  const ctx = {
    get(name) {
      // 模拟旧坑：ctx.get('tools') 返回未绑定 agent scope 的服务 facade（plugin 作用域）。
      if (name === 'tools') return runtime.makeFacade('plugin');
      return services.has(name) ? services.get(name) : null;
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

  async function emitSerial(name, payload) {
    for (const listener of [...(listeners.get(name) ?? [])]) await listener(payload);
  }

  function createAgent({ sessionId, cwd, preset = 'xinyun-role' }) {
    const session = {
      id: sessionId,
      header: { id: sessionId, cwd, agentPreset: preset },
      seq: 0,
      events: [],
      append() {},
      deriveMessages() { return []; },
    };
    liveSessions.set(sessionId, session);
    const sections = new Map();
    const contexts = new Map();
    const preSteps = [];

    const makeEffect = (effects) => (execute) => {
      const cleanup = execute();
      let active = true;
      const disposer = () => {
        if (!active) return;
        active = false;
        if (typeof cleanup === 'function') cleanup();
      };
      if (Array.isArray(effects)) effects.push(disposer);
      return disposer;
    };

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
        // get('tools') 故意返回错误作用域 facade；systemPrompt 保持可用。
        if (name === 'tools') return runtime.makeFacade('plugin');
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
      effect: makeEffect(null),
      inject(deps, callback) {
        if (!Array.isArray(deps) || !deps.includes('tools') || typeof callback !== 'function') return () => {};
        const childEffects = [];
        const childCtx = {
          get(name) {
            if (name === 'tools') return runtime.makeFacade('plugin');
            if (name === 'systemPrompt') return sys;
            return null;
          },
          on: agentCtx.on,
          effect: makeEffect(childEffects),
        };
        // 正确注入子 context 的 tools 绑定 agent scope；invisible 模式故意仍错绑 plugin。
        childCtx.tools = runtime.makeFacade(mode === 'invisible' ? 'plugin' : agent);
        callback(childCtx);
        return () => {
          for (const disposer of childEffects.splice(0).reverse()) {
            try { disposer(); } catch { /* 清理测试假宿主 */ }
          }
        };
      },
    };

    const agent = {
      id: sessionId,
      session,
      options: { provider: 'fake-provider', model: 'fake-model', agentPreset: preset },
      ctx: agentCtx,
    };

    if (mode === 'inject-only') {
      Object.defineProperty(agentCtx, 'tools', {
        configurable: true,
        get() { throw new Error('cannot get property "tools" without inject'); },
      });
    } else {
      agentCtx.tools = runtime.makeFacade(mode === 'invisible' ? 'plugin' : agent);
    }

    return { agent, session, hooks: { sections, contexts, preSteps } };
  }

  return { ctx, runtime, createAgent, emitSerial };
}

function makeBridge(host, store) {
  const { bridge } = createLoopBridge({
    ctx: host.ctx,
    store,
    dataDir,
    clock: () => 1790000000,
    nowIso: () => '2026-12-15T00:00:00.000Z',
  });
  return bridge;
}

async function waitFor(predicate, label = 'condition', tries = 200) {
  for (let index = 0; index < tries; index += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`waitFor 超时：${label}`);
}

test('tools 可见性：agent.ctx.tools 直接属性注册进 agent 层，diagnostics visibleToolNames 含七件，卸载清理', async () => {
  const { t, store, archive } = await setupSealed('xinyun-tool-vis-direct-');
  const host = makeScopedHost({ mode: 'direct' });
  const bridge = makeBridge(host, store);
  try {
    const created = host.createAgent({ sessionId: 'sess-vis-direct', cwd: archive.workspacePath });
    await host.emitSerial('agent/created', { agent: created.agent });

    assert.deepEqual(host.runtime.visibleNames(created.agent).sort(), [...ROLE_TOOL_NAMES].sort());
    assert.deepEqual(host.runtime.visibleNames('plugin'), [], '不得注册到错误作用域（plugin）');
    for (const name of ROLE_TOOL_NAMES) {
      assert.ok(host.runtime.makeFacade(created.agent).get(name, created.agent), `tools.get(${name}, agent) 应可见`);
    }
    assert.deepEqual(
      host.runtime.makeFacade(created.agent).schemas(created.agent).map((schema) => schema.name).sort(),
      [...ROLE_TOOL_NAMES].sort(),
      'tools.schemas(agent) 应返回七件角色工具',
    );

    const inspected = bridge.inspect('sess-vis-direct');
    assert.equal(inspected.tools.registered, true);
    assert.equal(inspected.tools.toolRegisteredCall, true);
    assert.equal(inspected.tools.toolVisibleInScope, true);
    assert.deepEqual(inspected.tools.names, [...ROLE_TOOL_NAMES]);
    for (const name of ROLE_TOOL_NAMES) assert.ok(inspected.tools.visibleToolNames.includes(name));
    assert.deepEqual(inspected.tools.gaps, []);
    assert.equal(inspected.stableText.includes('七件工具'), true);

    const diag = bridge.diagnostics().find((entry) => entry.sessionId === 'sess-vis-direct');
    assert.ok(diag);
    assert.equal(diag.toolsRegistered, true);
    assert.equal(diag.toolRegisteredCall, true);
    assert.equal(diag.toolVisibleInScope, true);
    for (const name of ROLE_TOOL_NAMES) assert.ok(diag.visibleToolNames.includes(name));
    assert.deepEqual(diag.toolGaps, []);

    // agent/disposed：清理 agent 作用域工具，visible view 不再含七件。
    await host.emitSerial('agent/disposed', { agent: created.agent });
    assert.deepEqual(host.runtime.visibleNames(created.agent), []);
    assert.equal(host.runtime.disposeCalls.length, 7);
    assert.equal(bridge.inspect('sess-vis-direct'), null);
    assert.deepEqual(bridge.diagnostics(), []);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('tools 可见性：直接属性未 inject 抛错且 get 是错误作用域 → 经 inject childCtx.tools 注册可见', async () => {
  const { t, store, archive } = await setupSealed('xinyun-tool-vis-inject-');
  const host = makeScopedHost({ mode: 'inject-only' });
  const bridge = makeBridge(host, store);
  try {
    const created = host.createAgent({ sessionId: 'sess-vis-inject', cwd: archive.workspacePath });
    await host.emitSerial('agent/created', { agent: created.agent });
    await waitFor(() => bridge.inspect('sess-vis-inject')?.stableText?.includes('七件工具') === true, 'toolsEnabled 刷新');

    assert.deepEqual(host.runtime.visibleNames(created.agent).sort(), [...ROLE_TOOL_NAMES].sort());
    assert.deepEqual(host.runtime.visibleNames('plugin'), [], '不得落到 ctx.get 的错误作用域');
    const inspected = bridge.inspect('sess-vis-inject');
    assert.equal(inspected.tools.registered, true);
    assert.equal(inspected.tools.toolRegisteredCall, true);
    assert.equal(inspected.tools.toolVisibleInScope, true);
    for (const name of ROLE_TOOL_NAMES) assert.ok(inspected.tools.visibleToolNames.includes(name));
    assert.equal(inspected.tools.gaps.some((gap) => gap.includes('tools 服务缺席')), false, '注入成功后清除缺席 gap');
    assert.equal(inspected.stableText.includes('七件工具'), true);

    // 卸载桥：agent 层工具清理。
    const disposed = bridge.dispose();
    assert.deepEqual(disposed.errors, []);
    assert.deepEqual(host.runtime.visibleNames(created.agent), []);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('tools 可见性：register 返回 disposer 但 agent 不可见 → gap 可见、toolsEnabled:false、不谎报 registered', async () => {
  const { t, store, archive } = await setupSealed('xinyun-tool-vis-invisible-');
  const host = makeScopedHost({ mode: 'invisible' });
  const bridge = makeBridge(host, store);
  try {
    const created = host.createAgent({ sessionId: 'sess-vis-invisible', cwd: archive.workspacePath });
    // agent 自己层预置一个宿主工具，验证 visibleToolNames 返回的是实际 schema 列表而非空想。
    host.runtime.layerOf(created.agent).set('bash', { name: 'bash' });
    await host.emitSerial('agent/created', { agent: created.agent });

    assert.deepEqual(host.runtime.visibleNames(created.agent), ['bash'], 'agent 可见层只有原有 bash');
    assert.deepEqual(host.runtime.visibleNames('plugin'), [], '错误作用域的注册已被回滚清理');

    const inspected = bridge.inspect('sess-vis-invisible');
    assert.equal(inspected.tools.registered, false, '不可见不得报 toolsRegistered:true');
    assert.equal(inspected.tools.toolRegisteredCall, true, 'register 调用本身成功并返回 disposer');
    assert.equal(inspected.tools.toolVisibleInScope, false);
    assert.deepEqual(inspected.tools.visibleToolNames, ['bash'], 'diagnostics 返回实际 schema 工具名列表');
    assert.deepEqual(inspected.tools.names, []);
    assert.equal(inspected.tools.gaps.some((gap) => gap.includes('角色工具注册后不在 agent 可见工具集')), true);
    assert.equal(inspected.gaps.some((gap) => gap.includes('角色工具注册后不在 agent 可见工具集')), true);
    assert.equal(inspected.stableText.includes('七件工具'), false, '不可见时提示词不得承诺七件工具（toolsEnabled:false）');
    assert.equal(inspected.stableText.includes('memory_recall'), false);

    const diag = bridge.diagnostics().find((entry) => entry.sessionId === 'sess-vis-invisible');
    assert.ok(diag);
    assert.equal(diag.toolsRegistered, false);
    assert.equal(diag.toolRegisteredCall, true);
    assert.equal(diag.toolVisibleInScope, false);
    assert.deepEqual(diag.visibleToolNames, ['bash']);
    assert.equal(diag.toolGaps.some((gap) => gap.includes('角色工具注册后不在 agent 可见工具集')), true);

    await host.emitSerial('agent/disposed', { agent: created.agent });
    assert.deepEqual(bridge.diagnostics(), []);
    assert.deepEqual(host.runtime.visibleNames('plugin'), []);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});

test('tools 可见性：DSH 0.3.0-rc.4 只有 getAll(agent)、没有 schemas → 仍注册成功且不进入回滚', async () => {
  const { t, store, archive } = await setupSealed('xinyun-tool-vis-getall-');
  const host = makeScopedHost({ mode: 'direct', runtimeOptions: { omitSchemas: true } });
  const bridge = makeBridge(host, store);
  try {
    const created = host.createAgent({ sessionId: 'sess-vis-getall', cwd: archive.workspacePath });
    await host.emitSerial('agent/created', { agent: created.agent });

    assert.equal(typeof host.runtime.makeFacade(created.agent).schemas, 'undefined', '模拟 rc.4：没有 tools.schemas');
    assert.equal(typeof host.runtime.makeFacade(created.agent).getAll, 'function');
    assert.deepEqual(host.runtime.visibleNames(created.agent).sort(), [...ROLE_TOOL_NAMES].sort());

    const inspected = bridge.inspect('sess-vis-getall');
    assert.equal(inspected.tools.registered, true, '不能因缺少旧 schemas API 就回滚工具');
    assert.equal(inspected.tools.toolVisibleInScope, true);
    assert.deepEqual(inspected.tools.gaps, []);
    for (const name of ROLE_TOOL_NAMES) assert.ok(inspected.tools.visibleToolNames.includes(name));
    assert.equal(inspected.stableText.includes('七件工具'), true);

    await host.emitSerial('agent/disposed', { agent: created.agent });
    assert.deepEqual(host.runtime.visibleNames(created.agent), []);
  } finally {
    bridge.dispose();
    t.cleanup();
  }
});
