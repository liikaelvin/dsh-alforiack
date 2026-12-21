/**
 * test/reload-adoption.test.mjs —— 插件重载后既有 live agent 自动补挂 + 诊断回归
 *
 * 现场：插件重载后既有会话不再触发 agent/created，loop-bridge 未注册四件角色工具，
 * 模型回复 edit_cognition 不在 function list 并输出旧式 [[tool]] 文本块。
 * 覆盖：
 *  - 安装前已有 live agent（ctx.get('agents').list()）→ 自动接管并注册七件工具 / toolsEnabled:true；
 *  - session/event 无 state → agents.get(sessionId) 异步补挂；与 agent/created 竞态不重复注册；
 *  - agents 服务缺席 / list/get 抛错不崩；
 *  - GET /xinyun/admin/diagnostics 只读摘要（sessionId/archiveId/toolsRegistered/toolNames/toolGaps/gaps）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';

import { apply } from '../index.js';
import { ROLE_TOOL_NAMES } from '../lib/role-tools.js';
import { tempRoot, makeStore, makeMachine, runThrough, dataDir } from './_fixtures.mjs';

async function setupSealed(prefix) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ id: 'arc-reload', name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, machine, archive };
}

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
      return () => { if (table.get(key) === route) table.delete(key); };
    },
  };
}

/** 假宿主：agents.list/get + 每 agent 作用域 tools/sessions/sessionTitle/systemPrompt。 */
function makeReloadHost({ withAgents = true, agentsOverride = null, withWebServer = false } = {}) {
  const listeners = new Map();
  const liveAgents = new Map();
  const liveSessions = new Map();
  const titles = new Map();
  const toolScopes = new Map();
  const registerCalls = [];
  const disposeCalls = [];
  const services = new Map();

  const agentsService = agentsOverride ?? {
    list() { return [...liveAgents.values()]; },
    get(id) { return liveAgents.get(id) ?? null; },
  };
  if (withAgents) services.set('agents', agentsService);

  const sessions = {
    get(id) { return liveSessions.get(id) ?? null; },
  };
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

  const webServer = withWebServer ? makeFakeWebServer() : null;
  if (webServer !== null) services.set('webServer', webServer);

  const ctx = {
    get(name) { return services.has(name) ? services.get(name) : null; },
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
    inject(names, callback) {
      if (names.every((name) => services.has(name)) && typeof callback === 'function') {
        return callback(ctx);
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
  };

  function createAgent({ sessionId, cwd, preset = 'xinyun-role', withTools = true, live = true }) {
    const session = {
      id: sessionId,
      header: { id: sessionId, cwd, agentPreset: preset },
      seq: 0,
      events: [],
      append() {},
      deriveMessages() { return []; },
    };
    if (live) {
      liveSessions.set(sessionId, session);
      liveAgents.set(sessionId, null); // 占位，下面写回 agent
    }
    const sections = new Map();
    const contexts = new Map();
    const preSteps = [];
    const scopeTools = new Map();
    toolScopes.set(sessionId, scopeTools);

    const toolsService = {
      register(definition) {
        if (scopeTools.has(definition.name)) throw new Error(`duplicate tool ${definition.name}`);
        scopeTools.set(definition.name, definition);
        registerCalls.push({ sessionId, name: definition.name });
        let active = true;
        return () => {
          if (!active) return;
          active = false;
          if (scopeTools.get(definition.name) === definition) scopeTools.delete(definition.name);
          disposeCalls.push({ sessionId, name: definition.name });
        };
      },
      get(name, scope) {
        return scopeTools.get(name);
      },
      schemas(scope) {
        return [...scopeTools.values()].map((definition) => ({ name: definition.name }));
      },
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
        if (name === 'tools') return withTools ? toolsService : null;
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
    };
    const agent = {
      id: sessionId,
      session,
      options: { provider: 'fake-provider', model: 'fake-model', agentPreset: preset },
      ctx: agentCtx,
    };
    if (live) liveAgents.set(sessionId, agent);
    return { agent, session, hooks: { sections, contexts, preSteps }, tools: scopeTools };
  }

  async function emitSerial(name, payload) {
    for (const listener of [...(listeners.get(name) ?? [])]) await listener(payload);
  }
  function emit(name, ...args) {
    for (const listener of [...(listeners.get(name) ?? [])]) listener(...args);
  }
  async function disposeAgent(created) {
    await emitSerial('agent/disposed', { agent: created.agent });
  }

  return {
    ctx, services, webServer, liveAgents, liveSessions, titles, toolScopes,
    registerCalls, disposeCalls, createAgent, emitSerial, emit, disposeAgent,
  };
}

async function waitFor(predicate, label = 'condition', tries = 200) {
  for (let index = 0; index < tries; index += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`waitFor 超时：${label}`);
}

function listFiles(root, current = root, acc = []) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) listFiles(root, full, acc);
    else acc.push(relative(root, full).split(sep).join('/'));
  }
  return acc.sort();
}

test('重载启动扫描：安装前已有 live agent 自动接管并注册七件工具/toolsEnabled:true，重复事件幂等，disposed 清理', async () => {
  const { t, archive } = await setupSealed('xinyun-reload-scan-');
  const host = makeReloadHost();
  const live = host.createAgent({ sessionId: 'sess-live', cwd: archive.workspacePath });
  let handle = null;
  try {
    // 不触发 agent/created：模拟插件重载前已存在的 live agent。
    handle = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir });
    await waitFor(() => handle.loopBridge.inspect('sess-live')?.tools?.registered === true, 'live agent tools registered');

    const inspected = handle.loopBridge.inspect('sess-live');
    assert.equal(inspected.bound, true);
    assert.equal(inspected.archiveId, archive.archiveId);
    assert.equal(inspected.tools.registered, true);
    assert.deepEqual(inspected.tools.names, [...ROLE_TOOL_NAMES]);
    assert.deepEqual([...live.tools.keys()], [...ROLE_TOOL_NAMES]);
    assert.equal(host.registerCalls.length, 7);
    assert.equal(inspected.stableText.includes('七件工具'), true, '工具注册成功后重装 toolsEnabled:true 材料');
    for (const name of ROLE_TOOL_NAMES) assert.equal(inspected.stableText.includes(name), true);
    assert.equal(host.titles.get('sess-live'), '小云', '接管后同步标题');

    // 重复 agent/created + 重复 session/event + 再次扫描：不重复接管/不重复注册。
    await host.emitSerial('agent/created', { agent: live.agent });
    host.emit('session/event', live.session, {
      type: 'user/message', seq: 1, data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '你好' }] },
    });
    await handle.loopBridge.adoptLiveAgents(host.ctx, 'startup-scan');
    assert.equal(host.registerCalls.length, 7);
    assert.equal(live.tools.size, 7);
    assert.equal(handle.loopBridge.sessions.size, 1);

    // agent disposed：七件工具全部清理、桥 sessions 摘除。
    await host.disposeAgent(live);
    assert.equal(live.tools.size, 0);
    assert.equal(host.disposeCalls.length, 7);
    assert.equal(handle.loopBridge.inspect('sess-live'), null);
    assert.equal(handle.loopBridge.sessions.size, 0);
    assert.deepEqual(handle.dispose().errors, []);
  } finally {
    if (handle !== null) handle.dispose();
    t.cleanup();
  }
});

test('session/event 无 state 补挂：经 agents.get 取 live agent 异步接管注册工具，与 agent/created 竞态不重复', async () => {
  const { t, archive } = await setupSealed('xinyun-reload-event-');
  const host = makeReloadHost();
  let handle = null;
  try {
    handle = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir });
    assert.equal(handle.loopRegistered, true);

    // apply 之后才出现 live agent（且不发 agent/created）。
    const live = host.createAgent({ sessionId: 'sess-event', cwd: archive.workspacePath });
    assert.equal(handle.loopBridge.inspect('sess-event'), null);

    // 第一条 session/event 触发异步补挂；同一时刻 agent/created 也到达，验证 in-flight 去重。
    host.emit('session/event', live.session, {
      type: 'user/message', seq: 1, data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '在吗' }] },
    });
    await host.emitSerial('agent/created', { agent: live.agent });
    await waitFor(() => handle.loopBridge.inspect('sess-event')?.tools?.registered === true, 'backfill tools registered');

    const inspected = handle.loopBridge.inspect('sess-event');
    assert.equal(inspected.bound, true);
    assert.deepEqual(inspected.tools.names, [...ROLE_TOOL_NAMES]);
    assert.deepEqual([...live.tools.keys()], [...ROLE_TOOL_NAMES]);
    assert.equal(host.registerCalls.length, 7, '补挂与 agent/created 竞态只注册一次');
    assert.equal(inspected.stableText.includes('七件工具'), true);

    // 重复事件继续幂等。
    host.emit('session/event', live.session, {
      type: 'user/message', seq: 2, data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '还在吗' }] },
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(host.registerCalls.length, 7);
    assert.deepEqual(handle.dispose().errors, []);
  } finally {
    if (handle !== null) handle.dispose();
    t.cleanup();
  }
});

test('agents 服务缺席 / list/get 抛错不崩：不阻断 apply，错误只记诊断', async () => {
  const { t, archive } = await setupSealed('xinyun-reload-missing-');
  let handle = null;
  try {
    // 1) 完全缺席 agents 服务。
    const hostNoAgents = makeReloadHost({ withAgents: false });
    handle = apply(hostNoAgents.ctx, { archivesRoot: t.archivesRoot, dataDir });
    assert.equal(handle.configured, true);
    assert.equal(handle.loopRegistered, true);
    const summary = await handle.loopBridge.adoptLiveAgents(hostNoAgents.ctx, 'startup-scan');
    assert.equal(summary.unavailable, true);
    assert.equal(summary.scanned, 0);
    // 无 agents 服务时 session/event 补挂直接跳过不抛。
    const live = hostNoAgents.createAgent({ sessionId: 'sess-no-agents', cwd: archive.workspacePath });
    hostNoAgents.emit('session/event', live.session, { type: 'user/message', seq: 1, data: {} });
    assert.deepEqual(handle.dispose().errors, []);
    handle = null;

    // 2) agents.list/get 抛错：apply 不崩，事件/扫描记录诊断不抛。
    const hostThrow = makeReloadHost({
      agentsOverride: {
        list() { throw new Error('agents list boom'); },
        get() { throw new Error('agents get boom'); },
      },
    });
    handle = apply(hostThrow.ctx, { archivesRoot: t.archivesRoot, dataDir });
    assert.equal(handle.configured, true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(handle.loopBridge.errors.some((entry) => entry.where === 'agents.list'), true);
    const liveThrow = hostThrow.createAgent({ sessionId: 'sess-throw', cwd: archive.workspacePath });
    hostThrow.emit('session/event', liveThrow.session, { type: 'user/message', seq: 1, data: {} });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(handle.loopBridge.errors.some((entry) => entry.where === 'backfill.agents.get'), true);
    assert.equal(handle.loopBridge.sessions.size, 0);
    assert.deepEqual(handle.dispose().errors, []);
    handle = null;
  } finally {
    if (handle !== null) handle.dispose();
    t.cleanup();
  }
});

test('诊断路由 GET /xinyun/admin/diagnostics：只读返回 live bridge sessions 摘要且不写盘', async () => {
  const { t, archive } = await setupSealed('xinyun-reload-diag-');
  const host = makeReloadHost({ withWebServer: true });
  const live = host.createAgent({ sessionId: 'sess-diag', cwd: archive.workspacePath });
  let handle = null;
  try {
    handle = apply(host.ctx, { archivesRoot: t.archivesRoot, dataDir });
    await waitFor(() => handle.loopBridge.inspect('sess-diag')?.tools?.registered === true, 'diag agent adopted');
    assert.equal(handle.archiveRoute.registered, true);
    const handler = host.webServer.calls[0].handler;

    const filesBefore = listFiles(t.dir);
    const bindingFile = join(archive.runtimeDir, 'xinyun', 'session-binding.json');
    const bindingBefore = readFileSync(bindingFile, 'utf8');

    const req = Readable.from([]);
    req.method = 'GET';
    req.url = '/xinyun/admin/diagnostics';
    let status = null;
    let body = '';
    const res = {
      writableEnded: false,
      destroyed: false,
      writeHead(code) { status = code; },
      end(chunk) { if (chunk !== undefined) body += String(chunk); res.writableEnded = true; },
    };
    await handler(req, res);
    assert.equal(status, 200);
    const parsed = JSON.parse(body);
    assert.equal(parsed.ok, true);
    assert.equal(Array.isArray(parsed.sessions), true);
    assert.equal(parsed.sessions.length, 1);
    const entry = parsed.sessions[0];
    assert.equal(entry.sessionId, 'sess-diag');
    assert.equal(entry.archiveId, archive.archiveId);
    assert.equal(entry.toolsRegistered, true);
    assert.deepEqual(entry.toolNames, [...ROLE_TOOL_NAMES]);
    assert.deepEqual(entry.toolGaps, []);
    assert.equal(Array.isArray(entry.gaps), true);
    assert.equal(live.tools.size, 7);

    // 诊断只读：文件列表与绑定内容不变；未知方法返回 405。
    assert.deepEqual(listFiles(t.dir), filesBefore);
    assert.equal(readFileSync(bindingFile, 'utf8'), bindingBefore);
    const postReq = Readable.from([Buffer.from('{}', 'utf8')]);
    postReq.method = 'POST';
    postReq.url = '/xinyun/admin/diagnostics';
    let postStatus = null;
    const postRes = {
      writableEnded: false,
      destroyed: false,
      writeHead(code) { postStatus = code; },
      end() { postRes.writableEnded = true; },
    };
    await handler(postReq, postRes);
    assert.equal(postStatus, 405);

    // agents 缺席 / 未接桥的纯函数 handler 也返回空 sessions 不抛。
    const pure = await import('../lib/archive-admin-http.js');
    const http = pure.createArchiveAdminHttp(handle.archiveAdmin);
    const empty = await http.dispatch({ method: 'GET', path: '/xinyun/diagnostics' });
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body, { ok: true, sessions: [] });
    assert.equal(existsSync(bindingFile), true);
    assert.deepEqual(handle.dispose().errors, []);
  } finally {
    if (handle !== null) handle.dispose();
    t.cleanup();
  }
});
