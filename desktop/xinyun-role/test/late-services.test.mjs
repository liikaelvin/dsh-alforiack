/**
 * test/late-services.test.mjs —— Cordis inject 晚到服务回归（真实冷启动竞态）
 *
 * 真实 DSH 冷启动：插件 apply 时 webServer / workspaceRegistry / sessionController /
 * sessions / sessionTitle / llm 尚未就绪，旧实现只在 apply/构造时读一次导致 404 与依赖 null。
 * 本文件用「延迟 inject」假宿主模拟 Cordis 语义：
 *  - apply 时服务缺席：不抛、可降级加载；
 *  - 服务 apply 后才 provide：inject 回调触发，路由自动注册、onboarding/admin 依赖实时可用、
 *    llm 端口/runner 接线、tools 自动注册并刷新提示词、会话标题同步可用；
 *  - 服务移除后 child effect 清理，再提供自动重注册且不重复注册；
 *  - 服务永久缺失不崩，卸载/HMR 清理全部 child scope/effect。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { apply } from '../index.js';
import { ROLE_TOOL_NAMES } from '../lib/role-tools.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { ARCHIVE_ADMIN_ROUTE_PREFIX } from '../lib/archive-admin-http.js';
import { tempRoot, dataDir, makeMachine, runThrough, sampleArchiveInput } from './_fixtures.mjs';

function makeFakeWebServer() {
  const table = new Map();
  const calls = [];
  return {
    calls,
    table,
    register(route) {
      calls.push(route);
      const key = `${route.kind}:${route.path}`;
      if (table.has(key)) throw new Error(`duplicate route ${key}`);
      table.set(key, route);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        if (table.get(key) === route) table.delete(key);
      };
    },
  };
}

function makeFakeLlm() {
  return {
    stream() {
      return (async function* () {
        yield { type: 'text-delta', text: '我在' };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
    listProviders: () => ['fake-provider'],
  };
}

function makeLateProvisioning() {
  let workspaceSeq = 0;
  let sessionSeq = 0;
  const workspaces = new Map();
  const sessions = new Map();
  const calls = { workspaceCreate: [], sessionCreate: [], archived: [], deleted: [] };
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
      for (const item of workspaces.values()) if (String(item.path).toLowerCase() === target) return item;
      return null;
    },
    archiveSession(sessionId) {
      calls.archived.push(sessionId);
      return { archived: true, sessionId };
    },
    delete(workspaceId) {
      calls.deleted.push(workspaceId);
      workspaces.delete(workspaceId);
      return { deleted: true, workspaceId };
    },
  };
  const sessionController = {
    create(input = {}) {
      if (input.workspaceId && input.cwd) {
        throw new Error('session.create accepts workspaceId or cwd, not both');
      }
      calls.sessionCreate.push({ ...input });
      const id = input.sessionId ?? `sess-${++sessionSeq}`;
      const workspace = input.workspaceId ? workspaces.get(input.workspaceId) : null;
      const record = {
        id,
        sessionId: id,
        header: { id, cwd: input.cwd ?? workspace?.path ?? null, agentPreset: input.agentPreset ?? null },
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
  return { workspaceRegistry, sessionController, workspaces, sessions, calls };
}

function makeDeferredHost(options = {}) {
  const services = new Map(Object.entries(options.services ?? {}));
  const listeners = new Map();
  const globalEffects = new Set();
  const injections = [];

  const disposeAll = (set) => {
    for (const entry of [...set]) entry.dispose();
  };

  function makeContext(effectsSet) {
    const core = {
      get(name) { return services.has(name) ? services.get(name) : undefined; },
      on(name, listener) {
        const set = listeners.get(name) ?? new Set();
        set.add(listener);
        listeners.set(name, set);
        return () => {
          const current = listeners.get(name);
          if (!current) return;
          current.delete(listener);
          if (current.size === 0) listeners.delete(name);
        };
      },
      effect(execute, label) {
        const cleanup = execute();
        const entry = { label, cleanup: typeof cleanup === 'function' ? cleanup : null, disposed: false };
        entry.dispose = () => {
          if (entry.disposed) return;
          entry.disposed = true;
          effectsSet.delete(entry);
          if (typeof entry.cleanup === 'function') entry.cleanup();
        };
        effectsSet.add(entry);
        return entry.dispose;
      },
      inject(deps, callback) {
        const record = {
          deps: [...deps],
          callback,
          active: true,
          running: false,
          effects: new Set(),
          context: null,
          error: null,
        };
        injections.push(record);
        record.attempt = () => {
          if (!record.active || record.running) return;
          if (!record.deps.every((name) => services.has(name))) return;
          record.running = true;
          const child = makeContext(record.effects);
          record.context = child.ctx;
          try {
            callback(child.ctx);
          } catch (error) {
            record.error = error;
          }
        };
        record.attempt();
        const disposeScope = () => {
          record.active = false;
          record.running = false;
          disposeAll(record.effects);
        };
        return disposeScope;
      },
    };
    const proxy = new Proxy(core, {
      get(target, prop, receiver) {
        if (typeof prop === 'symbol') return Reflect.get(target, prop, receiver);
        if (Reflect.has(target, prop)) return Reflect.get(target, prop, receiver);
        if (prop === 'then') return undefined;
        throw new Error(`cannot get property "${prop}" without inject`);
      },
    });
    return { ctx: proxy, effects: effectsSet };
  }

  const root = makeContext(globalEffects);

  function maybeRun(record) {
    if (record.active && !record.running) record.attempt();
  }

  function provide(name, value) {
    services.set(name, value);
    for (const record of injections) maybeRun(record);
  }

  function withdraw(name) {
    services.delete(name);
    for (const record of injections) {
      if (!record.active || !record.running) continue;
      if (!record.deps.includes(name)) continue;
      record.running = false;
      record.context = null;
      disposeAll(record.effects);
    }
  }

  /** 模拟宿主重复触发 inject 回调（不先清理旧 effect）：验证插件不重复注册。 */
  function retrigger(name) {
    for (const record of [...injections]) {
      if (!record.active || !record.deps.includes(name)) continue;
      if (!record.deps.every((dep) => services.has(dep))) continue;
      const child = makeContext(record.effects);
      record.context = child.ctx;
      record.callback(child.ctx);
    }
  }

  async function emitSerial(name, payload) {
    for (const listener of [...(listeners.get(name) ?? [])]) await listener(payload);
  }

  function unload() {
    disposeAll(globalEffects);
    for (const record of injections) {
      if (record.active) {
        record.active = false;
        record.running = false;
        disposeAll(record.effects);
      }
    }
  }

  return {
    ctx: root.ctx,
    services,
    injections,
    listeners,
    globalEffects,
    makeContext: () => makeContext(new Set()).ctx,
    provide,
    withdraw,
    retrigger,
    emitSerial,
    unload,
  };
}

async function waitFor(predicate, label = 'condition', tries = 100) {
  for (let index = 0; index < tries; index += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`waitFor 超时：${label}`);
}

test('Cordis inject 晚到：webServer/llm/workspaceRegistry/sessionController apply 后才出现也自动可用，卸载清理', async () => {
  const t = tempRoot('xinyun-late-core-');
  const host = makeDeferredHost();
  try {
    const handle = apply(host.ctx, { archivesRoot: t.archivesRoot, homedir: t.dir, dataDir });
    assert.equal(handle.configured, true);
    assert.equal(handle.archiveRoute.registered, false);
    assert.match(handle.routeNote, /webServer/);
    assert.equal(handle.llmPort, null);
    assert.equal(handle.runner, null);
    assert.match(handle.note, /ctx\.llm/);
    assert.equal(host.injections.length >= 2, true, 'llm 与 webServer 均通过 ctx.inject 等待服务');

    // 1) webServer 晚到 → 路由在 child effect 中注册。
    const webServer = makeFakeWebServer();
    host.provide('webServer', webServer);
    assert.equal(handle.archiveRoute.registered, true);
    assert.equal(webServer.calls.length, 1);
    assert.equal(webServer.calls[0].path, ARCHIVE_ADMIN_ROUTE_PREFIX);
    assert.equal(webServer.table.has(`prefix:${ARCHIVE_ADMIN_ROUTE_PREFIX}`), true);

    // 重复触发 inject 回调不重复注册（webServer.register 本身对 duplicate 会 throw）。
    host.retrigger('webServer');
    assert.equal(webServer.calls.length, 1);
    assert.equal(webServer.table.size, 1);

    // 2) 服务移除 → child effect 清理路由；重新出现 → 自动重新注册。
    host.withdraw('webServer');
    assert.equal(webServer.table.size, 0);
    assert.equal(handle.archiveRoute.registered, false);
    const webServer2 = makeFakeWebServer();
    host.provide('webServer', webServer2);
    assert.equal(handle.archiveRoute.registered, true);
    assert.equal(webServer2.table.size, 1);

    // 3) llm 晚到 → llmPort / runner 自动接线并可真实发起 speech。
    assert.equal(handle.llmPort, null);
    host.provide('llm', makeFakeLlm());
    host.provide('agentDefaultModel', { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) });
    assert.ok(handle.llmPort);
    assert.ok(handle.runner);
    assert.equal(handle.note, undefined);
    assert.equal(await handle.llmPort.speech({ stableSystem: 's', userMessage: '你好' }), '我在');

    // 4) workspaceRegistry / sessionController 晚到 → onboarding/admin 调用时实时读取并完成 confirm。
    const prov = makeLateProvisioning();
    host.provide('workspaceRegistry', prov.workspaceRegistry);
    host.provide('sessionController', prov.sessionController);
    assert.equal(handle.onboarding.workspaceRegistry, prov.workspaceRegistry);
    assert.equal(handle.onboarding.sessionController, prov.sessionController);
    assert.equal(handle.archiveAdmin.workspaceRegistry, prov.workspaceRegistry);
    assert.equal(handle.archiveAdmin.sessionController, prov.sessionController);

    const created = await handle.archiveAdmin.createArchive({ id: 'late-a', name: '小云' });
    assert.equal(created.ok, true, JSON.stringify(created));
    const { machine: sealing } = makeMachine(handle.store);
    await runThrough(sealing, 'late-a', 'compile', sampleArchiveInput());
    const confirmed = await handle.archiveAdmin.confirm('late-a');
    assert.equal(confirmed.ok, true, JSON.stringify(confirmed));
    assert.equal(confirmed.status, 'ready');
    assert.equal(prov.calls.workspaceCreate.length, 1);
    assert.equal(prov.calls.sessionCreate.length, 1);
    const archive = handle.store.get('late-a');
    assert.equal(existsSync(xinyunPaths(archive.runtimeDir).sessionBindingPath), true);

    // 5) 卸载清理：路由移除、inject scope 释放，无错误。
    const disposed = handle.dispose();
    assert.deepEqual(disposed.errors, []);
    assert.equal(webServer2.table.size, 0);
    assert.equal(handle.archiveRoute.registered, false);
    assert.equal(host.injections.every((record) => record.active === false), true, '所有 inject child scope 随卸载释放');
  } finally {
    host.unload();
    t.cleanup();
  }
});

test('Cordis inject 晚到：tools/sessions/sessionTitle apply 后才出现 → 标题同步、角色工具与全局重启工具最终可用并清理', async () => {
  const t = tempRoot('xinyun-late-title-tools-');
  const systemPrompt = {
    sections: new Map(),
    contexts: new Map(),
    section(definition) {
      this.sections.set(definition.name, definition);
      return () => this.sections.delete(definition.name);
    },
    context(definition) {
      this.contexts.set(definition.name, definition);
      return () => this.contexts.delete(definition.name);
    },
  };
  const host = makeDeferredHost({ services: { systemPrompt } });
  try {
    const prov = makeLateProvisioning();
    host.provide('workspaceRegistry', prov.workspaceRegistry);
    host.provide('sessionController', prov.sessionController);

    const handle = apply(host.ctx, { archivesRoot: t.archivesRoot, homedir: t.dir, dataDir });
    assert.equal(handle.configured, true);
    assert.equal(handle.loopRegistered, true);

    // 标题服务缺席时同步只记 gap 不抛。
    const created = await handle.archiveAdmin.createArchive({ id: 'late-title', name: '小云' });
    assert.equal(created.ok, true, JSON.stringify(created));
    const { machine: sealing } = makeMachine(handle.store);
    await runThrough(sealing, 'late-title', 'compile', sampleArchiveInput());
    const confirmed = await handle.archiveAdmin.confirm('late-title');
    assert.equal(confirmed.ok, true, JSON.stringify(confirmed));
    const archive = handle.store.get('late-title');
    const sessionId = confirmed.sessionId;
    assert.equal(typeof sessionId, 'string');

    const early = await handle.onboarding.syncSessionTitle('late-title', sessionId, 'late-check');
    assert.equal(early.failed, true);
    assert.equal(early.reason, 'sessions-service-missing');

    // sessions / sessionTitle apply 后才出现：调用时实时读取即可同步标题。
    const titles = new Map();
    const sessionsService = {
      get(id) { return prov.sessions.get(id) ?? null; },
    };
    const sessionTitle = {
      get(session) {
        if (!prov.sessions.has(session.id)) return undefined;
        return { title: titles.get(session.id) ?? '', source: titles.has(session.id) ? 'user' : 'auto', pinned: titles.has(session.id) };
      },
      rename(session, title) {
        if (!prov.sessions.has(session.id)) throw new Error('session is not live');
        titles.set(session.id, title);
        return { title, source: 'user', pinned: true };
      },
    };
    host.provide('sessions', sessionsService);
    host.provide('sessionTitle', sessionTitle);
    const synced = await handle.onboarding.syncSessionTitle('late-title', sessionId, 'late-check');
    assert.equal(synced.synced, true, JSON.stringify(synced));
    assert.equal(titles.get(sessionId), '小云');

    // tools 仍缺席时 agent/created 不阻断绑定，仅记 gap 并等待 agent.ctx.inject(['tools'])。
    const agentCtx = host.makeContext();
    const session = prov.sessions.get(sessionId);
    const agent = {
      id: sessionId,
      session,
      options: { model: 'fake-model', agentPreset: 'xinyun-role' },
      ctx: agentCtx,
    };
    await host.emitSerial('agent/created', { agent });
    const bound = handle.loopBridge.inspect(sessionId);
    assert.equal(bound.bound, true, 'tools 缺席不阻断 agent/created 绑定');
    assert.equal(bound.tools.registered, false);
    assert.equal(bound.tools.gaps.some((gap) => gap.includes('tools 服务缺席')), true);
    assert.equal(systemPrompt.sections.has('xinyun:stable'), true);
    assert.equal(systemPrompt.contexts.has('xinyun:state'), true);

    // tools apply 后才出现 → 自动注册七件角色工具并刷新带工具提示词。
    const toolDefs = new Map();
    const toolsService = {
      register(definition) {
        if (toolDefs.has(definition.name)) throw new Error(`duplicate tool ${definition.name}`);
        toolDefs.set(definition.name, definition);
        return () => { if (toolDefs.get(definition.name) === definition) toolDefs.delete(definition.name); };
      },
      get(name, scope) {
        return toolDefs.get(name);
      },
      schemas(scope) {
        return [...toolDefs.values()].map((definition) => ({ name: definition.name }));
      },
    };
    host.provide('tools', toolsService);
    await waitFor(() => handle.loopBridge.inspect(sessionId).tools.registered === true, 'late tools registered');
    const withTools = handle.loopBridge.inspect(sessionId);
    assert.deepEqual(withTools.tools.names, [...ROLE_TOOL_NAMES]);
    assert.equal(withTools.tools.gaps.some((gap) => gap.includes('tools 服务缺席')), false, '注册成功后清除缺席 gap');
    await waitFor(() => handle.loopBridge.inspect(sessionId).stableText.includes('七件工具'), 'prompt toolsEnabled refreshed');
    assert.equal(toolDefs.size, 8, '七件角色工具 + 全局 restart_dsh 均已注册');
    assert.equal(toolDefs.has('restart_dsh'), true, '通用重启 API 对任意 agent 可见');

    // 卸载/销毁清理：工具与注入 scope 全部释放，不残留。
    await host.emitSerial('agent/disposed', { agent });
    assert.equal(toolDefs.size, 1, 'agent disposed 清理七件角色工具，保留全局 restart_dsh');
    assert.equal(toolDefs.has('restart_dsh'), true);
    assert.equal(handle.loopBridge.sessions.size, 0);
    assert.deepEqual(handle.dispose().errors, []);
  } finally {
    host.unload();
    t.cleanup();
  }
});

test('Cordis inject 永久缺失：apply 与调用不抛、无 webServer/llm 仍可安全 dispose', async () => {
  const t = tempRoot('xinyun-late-missing-');
  const host = makeDeferredHost();
  try {
    const handle = apply(host.ctx, { archivesRoot: t.archivesRoot, homedir: t.dir, dataDir });
    assert.equal(handle.configured, true);
    assert.equal(handle.archiveRoute.registered, false);
    assert.equal(handle.llmPort, null);
    assert.equal(handle.runner, null);
    assert.match(handle.routeNote, /webServer/);
    assert.match(handle.note, /ctx\.llm/);

    // 服务一直不出现：只读管理接口仍可用，需要宿主依赖的操作返回可见失败而不是抛崩。
    const listed = await handle.archiveAdmin.listArchives();
    assert.equal(Array.isArray(listed), true);
    const failed = await handle.archiveAdmin.createArchive({ id: 'no-host', name: '缺宿主' });
    assert.equal(failed.ok, true, '建档本身不依赖宿主服务');
    const { machine: sealing } = makeMachine(handle.store);
    await runThrough(sealing, 'no-host', 'compile', sampleArchiveInput());
    const confirmed = await handle.archiveAdmin.confirm('no-host');
    assert.equal(confirmed.ok, false);
    assert.equal(confirmed.code, 'ONBOARDING_DEPS_MISSING');
    assert.equal(existsSync(xinyunPaths(handle.store.get('no-host').runtimeDir).sessionBindingPath), false);

    const disposed = handle.dispose();
    assert.deepEqual(disposed.errors, []);
    assert.equal(host.injections.every((record) => record.active === false), true, '缺失服务的 inject scope 也随卸载释放');
    assert.equal(handle.dispose().alreadyDisposed, true);
  } finally {
    host.unload();
    t.cleanup();
  }
});

test('Cordis inject 晚到：onboarding/admin 未显式注入时构造期不缓存 null（ctx 服务晚到后同一实例实时生效）', async () => {
  const t = tempRoot('xinyun-late-construct-');
  const host = makeDeferredHost();
  try {
    const handle = apply(host.ctx, { archivesRoot: t.archivesRoot, homedir: t.dir, dataDir });
    // apply 时无服务：构造出的实例属性为 null，但未把 null 缓存死。
    assert.equal(handle.onboarding.workspaceRegistry, null);
    assert.equal(handle.onboarding.sessionController, null);
    assert.equal(handle.archiveAdmin.workspaceRegistry, null);
    assert.equal(handle.archiveAdmin.sessionController, null);

    const prov = makeLateProvisioning();
    host.provide('workspaceRegistry', prov.workspaceRegistry);
    host.provide('sessionController', prov.sessionController);
    assert.equal(handle.onboarding.workspaceRegistry, prov.workspaceRegistry);
    assert.equal(handle.onboarding.sessionController, prov.sessionController);
    assert.equal(handle.archiveAdmin.workspaceRegistry, prov.workspaceRegistry);
    assert.equal(handle.archiveAdmin.sessionController, prov.sessionController);

    assert.deepEqual(handle.dispose().errors, []);
  } finally {
    host.unload();
    t.cleanup();
  }
});
