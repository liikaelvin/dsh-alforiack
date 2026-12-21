import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { resolve } from 'node:path';

import { apply } from '../index.js';
import { createArchiveAdminRouteHandler, ARCHIVE_ADMIN_ROUTE_PREFIX, toArchiveAdminPath } from '../lib/archive-admin-http.js';
import { tempRoot, makeStore, makeMachine, dataDir, PROFILE_AXES } from './_fixtures.mjs';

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
      return () => { table.delete(key); };
    },
  };
}

function makeFakeHostDeps() {
  let seq = 0;
  const workspaces = new Map();
  const sessions = new Map();
  const workspaceRegistry = {
    create(path, title) {
      const id = `ws-${++seq}`;
      const record = { id, path, title };
      workspaces.set(id, record);
      return record;
    },
    get(id) { return workspaces.get(id) ?? null; },
    list() { return [...workspaces.values()]; },
    findByPath(path) {
      const target = resolve(path).toLowerCase();
      for (const item of workspaces.values()) {
        if (resolve(item.path).toLowerCase() === target) return item;
      }
      return null;
    },
    archiveSession(sessionId) { return { archived: true, sessionId }; },
    delete(workspaceId) {
      workspaces.delete(workspaceId);
      return { deleted: true, workspaceId };
    },
  };
  const sessionController = {
    create(options = {}) {
      if (options.workspaceId && options.cwd) {
        throw new Error('session.create accepts workspaceId or cwd, not both');
      }
      const id = options.sessionId ?? `sess-${sessions.size + 1}`;
      if (sessions.has(id)) throw new Error(`session exists ${id}`);
      const workspace = options.workspaceId ? workspaces.get(options.workspaceId) : null;
      const record = {
        id,
        sessionId: id,
        workspaceId: options.workspaceId ?? null,
        cwd: options.cwd ?? workspace?.path ?? null,
        agentPreset: options.agentPreset ?? null,
      };
      sessions.set(id, record);
      return { sessionId: id, agentPreset: record.agentPreset };
    },
    get(id) { return sessions.get(id) ?? null; },
    list() { return [...sessions.values()]; },
  };
  return { workspaceRegistry, sessionController, workspaces, sessions };
}

function makeFakeLifecycleCtx(webServer, extra = {}) {
  const effects = [];
  const ctx = {
    ...extra,
    ...(webServer === null ? {} : { webServer }),
    effect(fn) {
      const entry = { cleanup: null, disposed: false };
      const cleanup = fn();
      if (typeof cleanup === 'function') entry.cleanup = cleanup;
      effects.push(entry);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        entry.disposed = true;
        if (typeof entry.cleanup === 'function') entry.cleanup();
      };
    },
  };
  return {
    ctx,
    effects,
    unload() {
      for (const entry of effects.splice(0)) {
        if (!entry.disposed && typeof entry.cleanup === 'function') entry.cleanup();
      }
    },
  };
}

function makeReq(method, url, body) {
  const chunks = body === undefined
    ? []
    : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8')];
  const req = Readable.from(chunks);
  req.method = method;
  req.url = url;
  return req;
}

function makeRes() {
  const state = { status: null, headers: null, body: '', ended: false };
  const res = {
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) {
      state.status = status;
      state.headers = headers;
    },
    end(chunk) {
      if (chunk !== undefined) state.body += String(chunk);
      res.writableEnded = true;
      state.ended = true;
    },
    json() { return JSON.parse(state.body); },
  };
  return { res, state };
}

async function callHandler(handler, method, url, body) {
  const req = makeReq(method, url, body);
  const { res, state } = makeRes();
  await handler(req, res);
  assert.equal(state.ended, true);
  assert.match(state.headers['content-type'], /application\/json/u);
  return { status: state.status, body: JSON.parse(state.body) };
}

const SAMPLE_ARCHIVE_BODY = {
  archive: {
    blocks: {
      trait: '温柔而坚定',
      identity: '名字：小云\n生理性别：女',
      notice_whitelist: ['日常起居', '情绪起伏', '关系变化'],
      address_terms: ['你', '我', '她'],
    },
  },
  draft: {
    classId: 'RLRLRLRL',
    preset: { version: 'test/v1', values: {}, pending: [] },
    prose: '她喜欢下雨天',
  },
  deadArchive: {
    persona: '名字：小云\n自称：我\n她的生日：2006-03-04',
    fields: {
      name: '小云',
      self_claim: '我',
      birthday: '2006-03-04',
      user_name: '',
      user_gender: '',
      user_birth_month: '',
    },
  },
  world: { nature: '内陆平原', civ: '乡镇', description: '', sync: false },
};

test('M3-UI2 host 路由：apply 通过已核实 ctx.webServer.register 挂载 /xinyun/admin，卸载清理，无 webServer 跳过不抛', () => {
  const t = tempRoot('xinyun-route-wire-');
  try {
    const webServer = makeFakeWebServer();
    const deps = makeFakeHostDeps();
    const lifecycle = makeFakeLifecycleCtx(webServer, deps);
    const handle = apply(lifecycle.ctx, { archivesRoot: t.archivesRoot, dataDir });
    assert.equal(handle.archiveRoute.registered, true);
    assert.equal(webServer.calls.length, 1);
    assert.equal(webServer.calls[0].kind, 'prefix');
    assert.equal(webServer.calls[0].path, ARCHIVE_ADMIN_ROUTE_PREFIX);
    assert.equal(typeof webServer.calls[0].handler, 'function');
    assert.equal(webServer.table.has('prefix:/xinyun/admin'), true);
    assert.equal(handle.archiveRoute.prefix, '/xinyun/admin');

    // 显式 dispose 清理路由（disposer 从 route 表移除）
    const disposed = handle.dispose();
    assert.equal(disposed.alreadyDisposed, false);
    assert.equal(webServer.table.size, 0);
    assert.equal(handle.isDisposed(), true);

    // 宿主 ctx.effect 卸载路径也清理路由
    const webServer2 = makeFakeWebServer();
    const deps2 = makeFakeHostDeps();
    const lifecycle2 = makeFakeLifecycleCtx(webServer2, deps2);
    const handle2 = apply(lifecycle2.ctx, { archivesRoot: t.archivesRoot, dataDir });
    assert.equal(webServer2.table.size, 1);
    lifecycle2.unload();
    assert.equal(webServer2.table.size, 0);
    assert.equal(handle2.isDisposed(), true);

    // 无 webServer 服务：跳过不抛
    const lifecycle3 = makeFakeLifecycleCtx(null, makeFakeHostDeps());
    const handle3 = apply(lifecycle3.ctx, { archivesRoot: t.archivesRoot, dataDir });
    assert.equal(handle3.configured, true);
    assert.equal(handle3.archiveRoute.registered, false);
    assert.match(handle3.routeNote, /webServer/);
    handle3.dispose();
  } finally {
    t.cleanup();
  }
});

test('M3-UI2 host 路由：prefix 映射、JSON body 解析/大小限制、错误信封、完整六步 confirm 闭环', async () => {
  const t = tempRoot('xinyun-route-http-');
  try {
    assert.equal(toArchiveAdminPath('/xinyun/admin/archives?x=1'), '/xinyun/archives');
    assert.equal(toArchiveAdminPath('/xinyun/admin/archives/a%20b/editable'), '/xinyun/archives/a%20b/editable');
    assert.equal(toArchiveAdminPath('/xinyun/admin'), '/xinyun');
    assert.equal(toArchiveAdminPath('/other/path'), null);

    const webServer = makeFakeWebServer();
    const deps = makeFakeHostDeps();
    const lifecycle = makeFakeLifecycleCtx(webServer, deps);
    const handle = apply(lifecycle.ctx, { archivesRoot: t.archivesRoot, dataDir });
    try {
      const handler = webServer.calls[0].handler;

      const empty = await callHandler(handler, 'GET', '/xinyun/admin/archives');
      assert.equal(empty.status, 200);
      assert.equal(empty.body.ok, true);
      assert.deepEqual(empty.body.archives, []);

      const created = await callHandler(handler, 'POST', '/xinyun/admin/archives', { name: '路由接口档' });
      assert.equal(created.status, 201);
      assert.equal(created.body.ok, true);
      const id = created.body.archiveId;
      assert.equal(typeof id, 'string');
      const base = `/xinyun/admin/archives/${encodeURIComponent(id)}`;

      const got = await callHandler(handler, 'GET', base);
      assert.equal(got.status, 200);
      assert.equal(got.body.archive.id, id);

      const badJson = await callHandler(handler, 'POST', '/xinyun/admin/archives', '{not-json');
      assert.equal(badJson.status, 400);
      assert.equal(badJson.body.ok, false);
      assert.equal(badJson.body.code, 'INVALID_INPUT');
      assert.equal(badJson.body.retryable, false);

      const unknown = await callHandler(handler, 'GET', '/xinyun/admin/nope');
      assert.equal(unknown.status, 404);
      assert.equal(unknown.body.ok, false);
      assert.equal(unknown.body.code, 'ROUTE_NOT_FOUND');

      const wrongMethod = await callHandler(handler, 'POST', `${base}/editable`, {});
      assert.equal(wrongMethod.status, 405);
      assert.equal(wrongMethod.body.ok, false);
      assert.equal(wrongMethod.body.code, 'METHOD_NOT_ALLOWED');

      // 六步 + confirm（host 侧自动建 workspace/首会话/绑定）
      const profile = await callHandler(handler, 'POST', `${base}/steps/profile`, {
        axes: { ...PROFILE_AXES }, result: { classId: 'RLRLRLRL', axes: { ...PROFILE_AXES } },
      });
      assert.equal(profile.status, 200);
      assert.equal(profile.body.ok, true);

      const render = await callHandler(handler, 'POST', `${base}/steps/render`, {
        freeText: '她喜欢下雨天',
        model: 'settings-ui',
        promptVersion: 'test/v1',
        items: [{ kind: 'memory', about: 'self', text: '她记得下雨天', why: 'freeText' }],
      });
      assert.equal(render.status, 200);
      assert.equal(render.body.ok, true);

      const rc = await callHandler(handler, 'POST', `${base}/steps/renderConfirm`, {});
      assert.equal(rc.status, 200);
      assert.equal(rc.body.ok, true);

      const archive = await callHandler(handler, 'POST', `${base}/steps/archive`, SAMPLE_ARCHIVE_BODY);
      assert.equal(archive.status, 200);
      assert.equal(archive.body.ok, true);

      const compiled = await callHandler(handler, 'POST', `${base}/steps/compile`, {});
      assert.equal(compiled.status, 200);
      assert.equal(compiled.body.ok, true);

      const confirmed = await callHandler(handler, 'POST', `${base}/confirm`, {});
      assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
      assert.equal(confirmed.body.ok, true);
      assert.equal(typeof confirmed.body.navigation.sessionId, 'string');
      assert.equal(typeof confirmed.body.navigation.workspaceId, 'string');
      assert.equal(deps.workspaces.size, 1);
      assert.equal(deps.sessions.size, 1);

      // 真实 API 只读状态形状：身份称呼 + memory-v2 + 期待台账/日记等块齐全，不泄路径/内部 id
      const stateRes = await callHandler(handler, 'GET', `${base}/state`);
      assert.equal(stateRes.status, 200, JSON.stringify(stateRes.body));
      assert.equal(stateRes.body.ok, true);
      const stateView = stateRes.body.stateView;
      assert.equal(stateView.readOnly, true);
      assert.equal(typeof stateView.identity, 'object');
      assert.equal(typeof stateView.identity.name, 'object');
      assert.equal(typeof stateView.identity.addressTerms, 'object');
      assert.equal('status' in stateView.identity, true);
      assert.equal(typeof stateView.memoryV2, 'object');
      for (const key of ['topicStore', 'memoryIndex', 'beliefs', 'expectationChains', 'creed']) {
        assert.equal(typeof stateView.memoryV2[key], 'object');
        assert.equal('status' in stateView.memoryV2[key], true);
      }
      assert.equal('lastTidyAt' in stateView.memoryV2, true);
      assert.equal('lastTidyGap' in stateView.memoryV2, true);
      assert.equal('openCount' in stateView.expectations, true);
      assert.equal('closedCount' in stateView.expectations, true);
      assert.equal('recordsCount' in stateView.expectations, true);
      const stateJson = JSON.stringify(stateView);
      assert.equal(stateJson.includes(t.archivesRoot), false);
      assert.equal(stateJson.includes(t.dir), false);
      assert.equal(stateJson.includes(id), false);
      assert.equal(/"id"\s*:/u.test(stateJson), false);
      const viewRes = await callHandler(handler, 'GET', `${base}/view`);
      assert.equal(viewRes.status, 200, JSON.stringify(viewRes.body));
      assert.equal(viewRes.body.view.stateView.identity.status, stateView.identity.status);
      assert.equal(viewRes.body.view.stateView.memoryV2.status, stateView.memoryV2.status);

      const list = await callHandler(handler, 'GET', '/xinyun/admin/archives');
      assert.equal(list.body.archives.length, 1);
      assert.equal(list.body.archives[0].status, 'ready');
      assert.equal(list.body.archives[0].binding.bound, true);
      assert.equal(list.body.archives[0].navigation.sessionId, confirmed.body.navigation.sessionId);

      // 删除需确认：无 confirm 拒绝且不动数据
      const delNo = await callHandler(handler, 'DELETE', base, {});
      assert.equal(delNo.status, 400);
      assert.equal(delNo.body.code, 'DELETE_CONFIRMATION_REQUIRED');

      const deleted = await callHandler(handler, 'DELETE', base, { confirm: true, confirmName: '路由接口档' });
      assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
      assert.equal(deleted.body.ok, true);
      assert.equal(deleted.body.deleted, true);

      const trash = await callHandler(handler, 'GET', '/xinyun/admin/trash');
      assert.equal(trash.status, 200);
      assert.equal(trash.body.items.length, 1);

      // 直接适配器：小上限 body 返回 413 错误信封
      const small = createArchiveAdminRouteHandler(handle.archiveAdmin, { maxBodyBytes: 32 });
      const tooLarge = await callHandler(small, 'POST', '/xinyun/admin/archives', { name: 'x'.repeat(128) });
      assert.equal(tooLarge.status, 413);
      assert.equal(tooLarge.body.ok, false);
      assert.equal(tooLarge.body.code, 'PAYLOAD_TOO_LARGE');
    } finally {
      handle.dispose();
    }
    assert.equal(webServer.table.size, 0);
  } finally {
    t.cleanup();
  }
});

test('M3-UI2 host 路由：无 host 依赖的纯函数 admin 也可通过适配器走列表/创建/删除', async () => {
  const t = tempRoot('xinyun-route-pure-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const { createArchiveAdmin } = await import('../lib/archive-admin.js');
    const admin = createArchiveAdmin({ store, machine, clock: () => 1790000000, nowIso: () => '2026-12-15T00:00:00.000Z' });
    const handler = createArchiveAdminRouteHandler(admin);
    const created = await callHandler(handler, 'POST', '/xinyun/admin/archives', { name: '纯函数档' });
    assert.equal(created.status, 201);
    const id = created.body.archiveId;
    const deleted = await callHandler(handler, 'DELETE', `/xinyun/admin/archives/${encodeURIComponent(id)}`, {
      confirm: true, confirmName: '纯函数档',
    });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.ok, true);
  } finally {
    t.cleanup();
  }
});
