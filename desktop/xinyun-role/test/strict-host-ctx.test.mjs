/**
 * test/strict-host-ctx.test.mjs —— Cordis inject 纪律回归
 *
 * 真实 DSH 宿主报错：
 *   alforiack: Error: cannot get property "llm" without inject
 * 未声明 inject 的插件 context 直接读服务属性（ctx.llm / ctx.webServer /
 * ctx.agentPresets / ctx.workspaceRegistry / ctx.sessionController /
 * ctx.agentDefaultModel / ctx.sessionProjections / agent.ctx.systemPrompt）都会抛错。
 *
 * 本文件的假宿主是严格 Cordis 代理：直接读服务属性抛同款错误文本，只有 ctx.get('name')
 * 可取服务（并按调用方 context 返回 traceable 作用域绑定）。验证 apply / loop-bridge /
 * onboarding / preset / archive-admin 全部只经 get 接线并实际工作，且 agent.ctx.get('systemPrompt')
 * 的 section/context 注册仍归属该 agent 作用域。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import {
  apply,
  createOnboardingProvisioner,
  createArchiveAdmin,
  createLoopBridge,
  registerXinyunRolePreset,
} from '../index.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { tempRoot, dataDir, makeStore, makeMachine, runThrough, readJson } from './_fixtures.mjs';

const DIRECT_ERROR = (name) => new Error(`cannot get property "${name}" without inject`);

/**
 * 严格 Cordis 风格宿主 context。
 *  - 只有 get/on/effect/inject 作为 context API 可直接访问；
 *  - 任何服务名直接读属性抛 `cannot get property "<name>" without inject`；
 *  - get('systemPrompt') 返回按调用方 scope 绑定的 traceable 风格服务，登记可观测作用域。
 */
function makeStrictHost(options = {}) {
  const services = new Map(Object.entries(options.services ?? {}));
  const listeners = new Map();
  const effects = [];
  const registrations = options.registrations ?? { sections: [], contexts: [], preSteps: [] };

  const makeScopedSystemPrompt = (scope) => ({
    section(definition) {
      const entry = { name: definition.name, definition, scope };
      registrations.sections.push(entry);
      return () => {
        const index = registrations.sections.indexOf(entry);
        if (index >= 0) registrations.sections.splice(index, 1);
      };
    },
    context(definition) {
      const entry = { name: definition.name, definition, scope };
      registrations.contexts.push(entry);
      return () => {
        const index = registrations.contexts.indexOf(entry);
        if (index >= 0) registrations.contexts.splice(index, 1);
      };
    },
  });

  const addListener = (name, listener) => {
    const list = listeners.get(name) ?? [];
    list.push(listener);
    listeners.set(name, list);
    return () => {
      const current = listeners.get(name) ?? [];
      const index = current.indexOf(listener);
      if (index >= 0) current.splice(index, 1);
    };
  };

  let proxy;
  const core = {
    get(name) {
      if (name === 'systemPrompt') return makeScopedSystemPrompt(options.scope ?? 'host');
      return services.has(name) ? services.get(name) : undefined;
    },
    on(name, listener) {
      if (name === 'agent/pre-step' && options.recordPreStep !== false) {
        const entry = { listener, scope: options.scope ?? 'host' };
        registrations.preSteps.push(entry);
        const remove = addListener(name, listener);
        return () => {
          remove();
          const index = registrations.preSteps.indexOf(entry);
          if (index >= 0) registrations.preSteps.splice(index, 1);
        };
      }
      return addListener(name, listener);
    },
    effect(execute, label) {
      const cleanup = execute();
      const entry = { label, cleanup: typeof cleanup === 'function' ? cleanup : null, disposed: false };
      effects.push(entry);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        const index = effects.indexOf(entry);
        if (index >= 0) effects.splice(index, 1);
        if (!entry.disposed && entry.cleanup !== null) {
          entry.disposed = true;
          entry.cleanup();
        }
      };
    },
    inject(names, callback) {
      return typeof callback === 'function' ? callback(proxy) : undefined;
    },
  };

  proxy = new Proxy(core, {
    get(target, prop, receiver) {
      if (typeof prop === 'symbol') return Reflect.get(target, prop, receiver);
      if (Reflect.has(target, prop)) return Reflect.get(target, prop, receiver);
      if (prop === 'then') return undefined;
      throw DIRECT_ERROR(prop);
    },
  });

  async function emitSerial(name, payload) {
    for (const listener of [...(listeners.get(name) ?? [])]) {
      await listener(payload);
    }
  }

  return { ctx: proxy, services, listeners, effects, registrations, emitSerial };
}

function makeFakeProvisioningServices() {
  let workspaceSeq = 0;
  let sessionSeq = 0;
  const workspaces = new Map();
  const sessions = new Map();
  const calls = { workspaceCreate: [], sessionCreate: [] };

  const workspaceRegistry = {
    create(path, title) {
      calls.workspaceCreate.push({ path, title });
      const id = `ws-${++workspaceSeq}`;
      const record = { id, path, title };
      workspaces.set(id, record);
      return record;
    },
    get(id) { return workspaces.get(id) ?? null; },
    list() { return [...workspaces.values()]; },
    findByPath(path) {
      const target = String(path).toLowerCase();
      for (const item of workspaces.values()) {
        if (String(item.path).toLowerCase() === target) return item;
      }
      return null;
    },
  };
  const sessionController = {
    create(input = {}) {
      if (input.workspaceId && input.cwd) {
        throw new Error('session.create accepts workspaceId or cwd, not both');
      }
      calls.sessionCreate.push({ ...input });
      const id = input.sessionId ?? `sess-${++sessionSeq}`;
      if (sessions.has(id)) throw new Error(`session already exists: ${id}`);
      const workspace = input.workspaceId ? workspaces.get(input.workspaceId) : null;
      const record = {
        id,
        sessionId: id,
        workspaceId: input.workspaceId ?? null,
        cwd: input.cwd ?? workspace?.path ?? null,
        agentPreset: input.agentPreset ?? null,
      };
      sessions.set(id, record);
      return { sessionId: id, agentPreset: record.agentPreset };
    },
    get(id) { return sessions.get(id) ?? null; },
    list() { return [...sessions.values()]; },
  };
  return { workspaceRegistry, sessionController, calls, workspaces, sessions };
}

function makeFakeLlm() {
  const calls = [];
  return {
    calls,
    stream(input) {
      calls.push(input);
      return (async function* () {
        yield { type: 'text-delta', text: '我在' };
        yield { type: 'text-delta', text: '这里' };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
    listProviders: () => ['fake-provider'],
  };
}

test('严格 ctx：preset 经 ctx.get("agentPresets") 异步注册/卸载；直接读属性会抛同款错误', async () => {
  const registered = [];
  const host = makeStrictHost({
    services: {
      agentPresets: {
        async register(definition) {
          await Promise.resolve();
          registered.push(definition);
          return async () => {
            await Promise.resolve();
            const index = registered.indexOf(definition);
            if (index >= 0) registered.splice(index, 1);
          };
        },
      },
    },
  });
  assert.throws(
    () => host.ctx.agentPresets,
    (error) => error.message === 'cannot get property "agentPresets" without inject',
  );
  const result = await registerXinyunRolePreset(host.ctx, { plugins: ['strict-test'] });
  assert.equal(result.registered, true);
  assert.equal(registered.length, 1);
  assert.equal(registered[0].id, 'xinyun-role');
  assert.deepEqual([...registered[0].plugins], ['strict-test']);
  assert.equal(host.effects.length, 1);
  assert.equal(await result.dispose(), true);
  assert.equal(registered.length, 0);

  const bare = makeStrictHost();
  const skipped = await registerXinyunRolePreset(bare.ctx);
  assert.equal(skipped.registered, false);
  assert.throws(
    () => bare.ctx.agentPresets,
    (error) => error.message === 'cannot get property "agentPresets" without inject',
  );
});

test('严格 ctx：apply 全链路只经 get 接线（llm/webServer/agentPresets/workspaceRegistry/sessionController）并工作', async () => {
  const t = tempRoot('xinyun-strict-apply-');
  try {
    const llm = makeFakeLlm();
    const provision = makeFakeProvisioningServices();
    const presetDefs = [];
    const registeredRoutes = [];
    const host = makeStrictHost({
      services: {
        llm,
        agentDefaultModel: { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) },
        agentPresets: {
          register() {
            throw new Error('apply 不应调用 agentPresets.register');
          },
        },
        workspaceRegistry: provision.workspaceRegistry,
        sessionController: provision.sessionController,
        webServer: {
          register(options) {
            registeredRoutes.push(options);
            return () => { registeredRoutes.pop(); };
          },
        },
      },
    });

    // 复现真实宿主错误：直接读服务属性确实会抛。
    assert.throws(
      () => host.ctx.llm,
      (error) => error.message === 'cannot get property "llm" without inject',
    );
    assert.throws(
      () => host.ctx.webServer,
      (error) => error.message === 'cannot get property "webServer" without inject',
    );

    const handle = apply(host.ctx, { archivesRoot: t.archivesRoot, homedir: t.dir, dataDir, maxReplyChars: 150 });
    assert.equal(handle.configured, true);
    assert.ok(handle.llmPort, 'llm 服务经 get 取得并构造端口');
    assert.ok(handle.runner, 'runner 已接线');
    assert.ok(handle.loopBridge, 'loop-bridge 已构造');
    assert.equal(handle.loopRegistered, true);
    assert.equal(handle.preset.registered, false, 'apply 不运行时注册 preset（由 patch 声明式注册）');
    assert.equal(handle.preset.mode, 'declarative');
    assert.equal(presetDefs.length, 0, 'apply 不得调用 agentPresets.register');
    assert.equal(handle.onboarding.workspaceRegistry, provision.workspaceRegistry);
    assert.equal(handle.onboarding.sessionController, provision.sessionController);
    assert.equal(handle.archiveAdmin.workspaceRegistry, provision.workspaceRegistry);
    assert.equal(handle.archiveAdmin.sessionController, provision.sessionController);
    assert.equal(handle.archiveRoute.registered, true);
    assert.equal(handle.archiveRoute.prefix, '/xinyun/admin');
    assert.equal(registeredRoutes.length, 1);
    assert.equal(typeof registeredRoutes[0].handler, 'function');

    assert.equal(handle.llmPort.selection().provider, 'fake-provider');
    assert.equal(await handle.llmPort.modelAvailable({ model: 'fake-model' }), true);
    assert.equal(await handle.llmPort.speech({ stableSystem: 's', userMessage: '你好' }), '我在这里');
    assert.equal(llm.calls.length, 1);

    // 确认封存 → onboarding 经严格 ctx 取得的宿主依赖自动建 workspace/会话/绑定。
    const archive = handle.store.create({ id: 'strict-a', name: '小云' });
    const { machine: sealingMachine } = makeMachine(handle.store);
    await runThrough(sealingMachine, archive.archiveId, 'compile');
    const confirmed = await handle.onboarding.confirmAndProvision(archive.archiveId);
    assert.equal(confirmed.ok, true);
    assert.equal(confirmed.status, 'ready');
    assert.equal(confirmed.ready, true);
    assert.equal(provision.calls.workspaceCreate.length, 1);
    assert.equal(provision.calls.sessionCreate.length, 1);
    const paths = xinyunPaths(archive.runtimeDir);
    assert.equal(existsSync(paths.sessionBindingPath), true);
    assert.equal(readJson(paths.sessionBindingPath).activeSessionId, confirmed.sessionId);

    // 卸载清理 route/loop 监听与 effect；preset 未在 apply 注册，故始终无残留。
    const disposed = handle.dispose();
    assert.equal(disposed.alreadyDisposed, false);
    assert.deepEqual(disposed.errors, []);
    assert.equal(registeredRoutes.length, 0);
    assert.equal(presetDefs.length, 0);
    assert.equal(handle.isDisposed(), true);
  } finally {
    t.cleanup();
  }
});

test('严格 ctx：无服务时 apply 降级不抛（不再读 ctx.llm / ctx.webServer 等直接属性）', () => {
  const t = tempRoot('xinyun-strict-bare-');
  try {
    const host = makeStrictHost();
    assert.throws(
      () => host.ctx.llm,
      (error) => error.message === 'cannot get property "llm" without inject',
    );
    const handle = apply(host.ctx, { archivesRoot: t.archivesRoot, homedir: t.dir, dataDir });
    assert.equal(handle.configured, true);
    assert.equal(handle.llmPort, null);
    assert.equal(handle.runner, null);
    assert.equal(handle.loopRegistered, true);
    assert.equal(handle.preset.registered, false);
    assert.equal(handle.archiveRoute.registered, false);
    assert.ok(handle.onboarding);
    assert.ok(handle.archiveAdmin);
    handle.dispose();
  } finally {
    t.cleanup();
  }
});

test('严格 ctx：onboarding/admin 构造时经 ctx.get 取 workspaceRegistry/sessionController 并完成 confirm', async () => {
  const t = tempRoot('xinyun-strict-admin-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const provision = makeFakeProvisioningServices();
    const host = makeStrictHost({
      services: {
        workspaceRegistry: provision.workspaceRegistry,
        sessionController: provision.sessionController,
      },
    });
    const onboarding = createOnboardingProvisioner({ store, machine, ctx: host.ctx });
    const admin = createArchiveAdmin({ store, machine, ctx: host.ctx });
    assert.equal(onboarding.workspaceRegistry, provision.workspaceRegistry);
    assert.equal(onboarding.sessionController, provision.sessionController);
    assert.equal(admin.workspaceRegistry, provision.workspaceRegistry);
    assert.equal(admin.sessionController, provision.sessionController);

    const first = await admin.createArchive({ id: 'strict-admin-1', name: '甲' });
    assert.equal(first.ok, true);
    const { machine: sealingMachine } = makeMachine(store);
    await runThrough(sealingMachine, 'strict-admin-1', 'compile');
    const confirmed = await admin.confirm('strict-admin-1');
    assert.equal(confirmed.ok, true, JSON.stringify(confirmed));
    assert.equal(confirmed.status, 'ready');
    assert.equal(provision.calls.workspaceCreate.length, 1);
    assert.equal(provision.calls.sessionCreate.length, 1);

    const list = await admin.listArchives();
    assert.equal(Array.isArray(list), true);
    const row = list.find((item) => item.archiveId === 'strict-admin-1');
    assert.equal(row.status, 'ready');
    assert.equal(row.binding.bound, true);
  } finally {
    t.cleanup();
  }
});

test('严格 ctx：loop-bridge 经 agent.ctx.get("systemPrompt") 在 agent 作用域注册 section/context 与 pre-step', async () => {
  const t = tempRoot('xinyun-strict-loop-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const archive = store.create({ id: 'strict-loop-1', name: '小云' });
    await runThrough(machine, archive.archiveId, 'confirm');

    const host = makeStrictHost({
      services: {
        llm: makeFakeLlm(),
        agentDefaultModel: { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) },
        agentPresets: { register: () => ({ ok: true }) },
        sessionProjections: {
          stateOf(session, key) {
            return key === 'agentPreset' ? (session.header?.agentPreset ?? null) : undefined;
          },
        },
      },
    });
    const { bridge, registered } = createLoopBridge({ ctx: host.ctx, store, dataDir, maxReplyChars: 150 });
    assert.equal(registered, true);
    assert.ok(bridge);

    const session = {
      id: 'strict-session-1',
      header: { id: 'strict-session-1', cwd: archive.workspacePath, agentPreset: 'xinyun-role' },
      seq: 0,
      events: [],
      append(type, data) { const event = { type, seq: this.seq++, data }; this.events.push(event); return event; },
      deriveMessages() { return []; },
    };
    const agentCtx = makeStrictHost({ scope: 'agent', registrations: host.registrations }).ctx;
    assert.throws(
      () => agentCtx.systemPrompt,
      (error) => error.message === 'cannot get property "systemPrompt" without inject',
    );
    const agent = {
      id: 'strict-session-1',
      session,
      options: { model: 'fake-model', agentPreset: 'xinyun-role' },
      ctx: agentCtx,
    };

    await host.emitSerial('agent/created', { agent, source: 'startup' });

    const stable = host.registrations.sections.find((item) => item.name === 'xinyun:stable');
    const state = host.registrations.contexts.find((item) => item.name === 'xinyun:state');
    assert.ok(stable, 'xinyun:stable section 已注册');
    assert.ok(state, 'xinyun:state context 已注册');
    assert.equal(stable.scope, 'agent', 'section 注册保持 agent 作用域（不是 host/全局作用域）');
    assert.equal(state.scope, 'agent', 'context 注册保持 agent 作用域（不是 host/全局作用域）');
    assert.equal(host.registrations.preSteps.length, 1);
    assert.equal(host.registrations.preSteps[0].scope, 'agent');
    assert.equal(existsSync(join(archive.workspacePath, 'app', 'runtime', 'xinyun', 'session-binding.json')), true);
    assert.equal(bridge.inspect('strict-session-1').archiveId, archive.archiveId);

    await host.emitSerial('agent/disposed', { agent });
    assert.equal(host.registrations.sections.some((item) => item.name === 'xinyun:stable'), false);
    assert.equal(host.registrations.contexts.some((item) => item.name === 'xinyun:state'), false);
    assert.equal(host.registrations.preSteps.length, 0);
    bridge.dispose();
  } finally {
    t.cleanup();
  }
});
