/**
 * test/idle-global-overlay.test.mjs —— 全局浮层消费端：GET /xinyun/admin/idle/global 聚合 + client shell.overlay
 *
 * 只使用临时档案与假 HTTP req/res；不调用真实模型/网络，不写真实档案或真实 DSH。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { createArchiveAdmin } from '../lib/archive-admin.js';
import {
  ARCHIVE_ADMIN_ROUTES,
  createArchiveAdminHttp,
  createArchiveAdminRouteHandler,
  dispatchArchiveAdminRequest,
} from '../lib/archive-admin-http.js';
import { grantIdleConsent, idleConsentPath, requestIdleConsent } from '../lib/idle-consent.js';
import { IDLE_GLOBAL_LIMIT, IDLE_GLOBAL_VIEW_SCHEMA } from '../lib/idle-admin.js';
import { idleOutboxPath, IDLE_OUTBOX_SCHEMA, IDLE_OUTBOX_VERSION } from '../lib/idle-wake-wire.js';
import { tempRoot, makeStore, makeMachine, dataDir } from './_fixtures.mjs';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(testDir, '..');
const clientSource = readFileSync(join(packageDir, 'client.js'), 'utf8');

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function rawOutbox(entries) {
  return { schema: IDLE_OUTBOX_SCHEMA, version: IDLE_OUTBOX_VERSION, entries };
}

function setup(prefix = 'xinyun-idle-global-') {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const now = 1797676813;
  const admin = createArchiveAdmin({
    store,
    machine,
    dataDir,
    clock: () => now,
    nowIso: () => new Date(now * 1000).toISOString(),
  });
  const http = createArchiveAdminHttp(admin);
  const dispatch = (method, path, body) => dispatchArchiveAdminRequest(http.handlers, { method, path, body });
  return { t, store, admin, now, dispatch, cleanup: () => t.cleanup() };
}

function makeArchive(rt, id, name) {
  const archive = rt.store.create({ id, name });
  mkdirSync(join(archive.runtimeDir, 'xinyun'), { recursive: true });
  return {
    archive,
    archiveId: archive.archiveId,
    runtimeDir: archive.runtimeDir,
    outboxPath: idleOutboxPath(archive.runtimeDir),
    consentPath: idleConsentPath(archive.runtimeDir),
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
  };
  return { res, state };
}

async function callHandler(handler, method, url, body) {
  const req = makeReq(method, url, body);
  const { res, state } = makeRes();
  await handler(req, res);
  assert.equal(state.ended, true);
  return { status: state.status, body: JSON.parse(state.body) };
}

test('GET idle/global 路由登记 + HTTP 适配器：无待办返回空数组', async () => {
  assert.equal(ARCHIVE_ADMIN_ROUTES.some((route) => route.method === 'GET' && route.path === '/xinyun/idle/global'), true);
  const rt = setup('xinyun-idle-global-empty-');
  try {
    const a = makeArchive(rt, 'arc-global-a', '小云');
    const empty = await rt.dispatch('GET', '/xinyun/idle/global');
    assert.equal(empty.status, 200, JSON.stringify(empty.body));
    assert.equal(empty.body.ok, true);
    const global = empty.body.global;
    assert.equal(global.schema, IDLE_GLOBAL_VIEW_SCHEMA);
    assert.equal(global.readOnly, true);
    assert.equal(global.checkedAt, rt.now);
    assert.equal(global.limit, IDLE_GLOBAL_LIMIT);
    assert.deepEqual(global.outbox, []);
    assert.deepEqual(global.consent, []);
    assert.deepEqual(global.corrupt, []);
    assert.equal(global.counts.outboxPending, 0);
    assert.equal(global.counts.consentPending, 0);

    const handler = createArchiveAdminRouteHandler(rt.admin);
    const viaHttp = await callHandler(handler, 'GET', '/xinyun/admin/idle/global');
    assert.equal(viaHttp.status, 200);
    assert.equal(viaHttp.body.ok, true);
    assert.deepEqual(viaHttp.body.global.outbox, []);
    assert.deepEqual(viaHttp.body.global.consent, []);
    assert.equal(JSON.stringify(viaHttp.body).includes(rt.t.dir), false);
    assert.equal(JSON.stringify(viaHttp.body).includes(a.runtimeDir), false);

    const wrongMethod = await rt.dispatch('POST', '/xinyun/idle/global', {});
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.body.ok, false);
    assert.equal(wrongMethod.body.code, 'METHOD_NOT_ALLOWED');
  } finally {
    rt.cleanup();
  }
});

test('GET idle/global：跨档案聚合 outbox/consent pending，脱敏且不含路径/密钥', async () => {
  const rt = setup('xinyun-idle-global-aggregate-');
  try {
    const a = makeArchive(rt, 'arc-global-one', '小云');
    const b = makeArchive(rt, 'arc-global-two', '阿岚');
    writeJson(a.outboxPath, rawOutbox([
      { kind: 'message', messages: ['我回来了。', '路径 C:\\Users\\secret\\a.txt 密钥 api_key=supersecret'], tool: null, at: rt.now - 10, status: 'pending' },
      { kind: 'message', messages: ['已读的不显示'], tool: null, at: rt.now - 9, status: 'read' },
    ]));
    writeJson(b.outboxPath, rawOutbox([
      { kind: 'ask-consent', messages: ['想打开 B 站首页'], tool: 'bilibili.browse', at: rt.now - 5, status: 'pending' },
    ]));
    requestIdleConsent({
      runtimeDir: a.runtimeDir,
      tool: 'bilibili.browse',
      now: rt.now - 20,
      reason: '想看看 B 站 C:\\secret\\b token=hidden',
    });
    requestIdleConsent({
      runtimeDir: b.runtimeDir,
      tool: 'weather.lookup',
      now: rt.now - 15,
      reason: '看天气',
    });
    grantIdleConsent({
      runtimeDir: a.runtimeDir,
      tool: 'other.tool',
      grantedBy: 'user',
      now: rt.now - 100,
    });

    const res = await rt.dispatch('GET', '/xinyun/idle/global');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const global = res.body.global;
    assert.equal(global.schema, IDLE_GLOBAL_VIEW_SCHEMA);
    assert.equal(global.outbox.length, 2);
    assert.equal(global.consent.length, 2);
    assert.equal(global.counts.outboxPending, 2);
    assert.equal(global.counts.consentPending, 2);
    assert.equal(global.truncated.outbox, false);
    assert.equal(global.truncated.consent, false);

    // 最新在前
    assert.equal(global.outbox[0].archiveId, b.archiveId);
    assert.equal(global.outbox[0].archiveName, '阿岚');
    assert.equal(global.outbox[0].kind, 'ask-consent');
    assert.equal(global.outbox[0].tool, 'bilibili.browse');
    assert.equal(global.outbox[0].at, rt.now - 5);
    assert.deepEqual(global.outbox[0].messages, ['想打开 B 站首页']);
    assert.equal(Number.isInteger(global.outbox[0].index), true);

    assert.equal(global.outbox[1].archiveId, a.archiveId);
    assert.equal(global.outbox[1].archiveName, '小云');
    assert.equal(global.outbox[1].kind, 'message');
    assert.equal(global.outbox[1].tool, null);
    assert.equal(global.outbox[1].index, 0);
    assert.equal(global.outbox[1].messages[1].includes('supersecret'), false);
    assert.equal(global.outbox[1].messages[1].includes('secret'), false);
    assert.equal(global.outbox[1].messages[1].includes('C:\\'), false);

    assert.equal(global.consent[0].archiveId, b.archiveId);
    assert.equal(global.consent[0].archiveName, '阿岚');
    assert.equal(global.consent[0].kind, 'consent');
    assert.equal(global.consent[0].tool, 'weather.lookup');
    assert.equal(global.consent[0].at, rt.now - 15);
    assert.equal(global.consent[0].reason, '看天气');
    assert.equal(global.consent[1].archiveId, a.archiveId);
    assert.equal(global.consent[1].tool, 'bilibili.browse');
    assert.equal(global.consent[1].reason.includes('secret'), false);
    assert.equal(global.consent[1].reason.includes('hidden'), false);

    const serialized = JSON.stringify(res.body);
    for (const forbidden of [rt.t.dir, rt.t.archivesRoot, a.runtimeDir, b.runtimeDir, 'supersecret', 'hidden', 'runtimeDir']) {
      assert.equal(serialized.includes(forbidden), false, `不得泄漏 ${forbidden}`);
    }
    assert.equal(/"id"\s*:/u.test(serialized), false, '不得出现内部 id 字段');
    assert.equal(serialized.includes('other.tool'), false, '已授权能力不应进入全局待办');
    assert.deepEqual(global.corrupt, []);

    // 浮层按钮走既有 POST 路由：ack 后 global 立刻少一条；同意后 consent 清空
    const ack = await rt.dispatch('POST', `/xinyun/archives/${encodeURIComponent(a.archiveId)}/idle-outbox/ack`, { indices: [0] });
    assert.equal(ack.status, 200, JSON.stringify(ack.body));
    assert.equal(ack.body.acked, 1);
    const grant = await rt.dispatch('POST', `/xinyun/archives/${encodeURIComponent(a.archiveId)}/idle-consent`, { tool: 'bilibili.browse', decision: 'grant' });
    assert.equal(grant.status, 200, JSON.stringify(grant.body));
    assert.equal(grant.body.grantedBy, 'user');
    const after = await rt.dispatch('GET', '/xinyun/idle/global');
    assert.equal(after.body.global.outbox.length, 1);
    assert.equal(after.body.global.consent.length, 1);
    assert.equal(after.body.global.consent[0].tool, 'weather.lookup');

    const rejectRes = await rt.dispatch('POST', `/xinyun/archives/${encodeURIComponent(b.archiveId)}/idle-consent`, { tool: 'weather.lookup', decision: 'revoke' });
    assert.equal(rejectRes.status, 200, JSON.stringify(rejectRes.body));
    const afterReject = await rt.dispatch('GET', '/xinyun/idle/global');
    assert.equal(afterReject.body.global.consent.length, 0);
  } finally {
    rt.cleanup();
  }
});

test('GET idle/global：每类最多 20 条并标 truncated；空 outbox 不新建文件', async () => {
  const rt = setup('xinyun-idle-global-limit-');
  try {
    const a = makeArchive(rt, 'arc-global-limit', '小云');
    const entries = [];
    for (let i = 0; i < 24; i += 1) {
      entries.push({ kind: 'message', messages: [`第${i}条`], tool: null, at: rt.now + i, status: 'pending' });
    }
    writeJson(a.outboxPath, rawOutbox(entries));
    for (let i = 0; i < 23; i += 1) {
      requestIdleConsent({ runtimeDir: a.runtimeDir, tool: `tool.${i}`, now: rt.now + i, reason: `原因${i}` });
    }
    const before = readdirSync(join(a.runtimeDir, 'xinyun')).sort();
    const res = await rt.dispatch('GET', '/xinyun/idle/global');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const global = res.body.global;
    assert.equal(global.outbox.length, 20);
    assert.equal(global.consent.length, 20);
    assert.equal(global.counts.outboxPending, 24);
    assert.equal(global.counts.consentPending, 23);
    assert.equal(global.truncated.outbox, true);
    assert.equal(global.truncated.consent, true);
    assert.equal(global.outbox[0].messages[0], '第23条');
    assert.equal(global.outbox[19].messages[0], '第4条');
    assert.equal(global.consent[0].tool, 'tool.22');
    assert.equal(global.consent[19].tool, 'tool.3');
    assert.deepEqual(readdirSync(join(a.runtimeDir, 'xinyun')).sort(), before, 'GET 不得写盘/新建文件');
    assert.equal(existsSync(idleConsentPath(a.runtimeDir)), true);
  } finally {
    rt.cleanup();
  }
});

test('GET idle/global：坏档案块独立 corrupt 不拖垮其他档案，不改坏文件且无路径泄漏', async () => {
  const rt = setup('xinyun-idle-global-corrupt-');
  try {
    const good = makeArchive(rt, 'arc-global-good', '小云');
    const badOutbox = makeArchive(rt, 'arc-global-bad-outbox', '坏消息档案');
    const badConsent = makeArchive(rt, 'arc-global-bad-consent', '坏同意档案');
    const badArchive = makeArchive(rt, 'arc-global-bad-archive', '坏档案');

    writeJson(good.outboxPath, rawOutbox([
      { kind: 'message', messages: ['我还在'], tool: null, at: rt.now, status: 'pending' },
    ]));
    requestIdleConsent({ runtimeDir: good.runtimeDir, tool: 'bilibili.browse', now: rt.now - 3, reason: '看首页' });

    const brokenOutbox = '{broken outbox';
    writeFileSync(badOutbox.outboxPath, brokenOutbox, 'utf8');
    const brokenConsent = '{broken consent';
    writeFileSync(badConsent.consentPath, brokenConsent, 'utf8');
    // 让 store.get 读 manifest 失败：档案块独立 corrupt
    rmSync(join(badArchive.runtimeDir, 'xinyun', 'archive-manifest.json'));

    const res = await rt.dispatch('GET', '/xinyun/idle/global');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const global = res.body.global;
    assert.equal(global.outbox.length, 1);
    assert.equal(global.outbox[0].archiveId, good.archiveId);
    assert.equal(global.outbox[0].messages[0], '我还在');
    assert.equal(global.consent.length, 1);
    assert.equal(global.consent[0].archiveId, good.archiveId);
    assert.equal(global.consent[0].tool, 'bilibili.browse');

    const corruptBlocks = global.corrupt.map((row) => `${row.archiveId}:${row.block}`).sort();
    assert.deepEqual(corruptBlocks, [
      `${badArchive.archiveId}:archive`,
      `${badConsent.archiveId}:consent`,
      `${badOutbox.archiveId}:outbox`,
    ].sort());
    for (const row of global.corrupt) {
      assert.equal(typeof row.error.code, 'string');
      assert.equal(typeof row.error.message, 'string');
    }
    assert.equal(readFileSync(badOutbox.outboxPath, 'utf8'), brokenOutbox, '坏 outbox 不得被覆盖');
    assert.equal(readFileSync(badConsent.consentPath, 'utf8'), brokenConsent, '坏 consent 不得被覆盖');

    const serialized = JSON.stringify(res.body);
    for (const forbidden of [rt.t.dir, rt.t.archivesRoot, good.runtimeDir, badOutbox.runtimeDir, badConsent.runtimeDir, badArchive.runtimeDir, 'runtimeDir', 'C:\\']) {
      assert.equal(serialized.includes(forbidden), false, `不得泄漏 ${forbidden}`);
    }
  } finally {
    rt.cleanup();
  }
});

test('client.js 全局浮层：shell.overlay/xinyun-idle 注册、待办关键字、卸载清理 timer；host 不新增 setInterval', () => {
  for (const keyword of [
    "inject('shell.overlay'",
    "name: 'shell.overlay'",
    "id: 'xinyun-idle'",
    '/idle/global',
    '同意',
    '拒绝',
    '知道了',
    'clearInterval(timer)',
    'XinyunIdleOverlay',
    'setInterval',
    'outbox.length === 0 && consent.length === 0',
  ]) {
    assert.ok(clientSource.includes(keyword), `client.js 应包含全局浮层关键字：${keyword}`);
  }
  assert.ok(clientSource.includes("actConsent(group.archiveId, row, 'grant')"), '同意按钮应传 grant');
  assert.ok(clientSource.includes("actConsent(group.archiveId, row, 'revoke')"), '拒绝按钮应走 revoke');
  assert.ok(clientSource.includes("ackOutbox(group.archiveId, firstOutbox.index)"), '知道了按钮应走既有 idle-outbox/ack');
  assert.ok(clientSource.includes('name: \'settings.section\''), '既有 settings.section 注册必须保留');

  // host 侧不新增 setInterval 调用（既有 background-service 只经注入 timers/引用既有唯一 pulse timer）
  const libDir = join(packageDir, 'lib');
  const hostFiles = ['index.js', ...readdirSync(libDir).filter((name) => name.endsWith('.js')).map((name) => `lib/${name}`)];
  const withIntervalCall = hostFiles.filter((rel) => /\bsetInterval\s*\(/u.test(readFileSync(join(packageDir, rel), 'utf8')));
  assert.deepEqual(withIntervalCall, [], 'host 侧不得新增 setInterval 调用');
  assert.equal(/\bsetInterval\s*\(/u.test(readFileSync(join(packageDir, 'index.js'), 'utf8')), false);
});
