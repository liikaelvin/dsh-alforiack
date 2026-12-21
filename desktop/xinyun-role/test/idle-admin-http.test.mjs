/**
 * test/idle-admin-http.test.mjs —— 空闲唤醒 admin 消费端（只读状态 + 用户显式同意/拒绝 + outbox ack）
 *
 * 只使用临时档案与假 HTTP req/res；不调用真实模型/网络，不写真实档案或真实 DSH。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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
import { grantIdleConsent, idleConsentGate, idleConsentPath, loadIdleConsent, requestIdleConsent } from '../lib/idle-consent.js';
import { IDLE_ADMIN_VIEW_SCHEMA } from '../lib/idle-admin.js';
import { armUsher, disarmUsher, markUsherBaseline } from '../lib/idle-usher.js';
import { idleOutboxPath, IDLE_OUTBOX_SCHEMA, IDLE_OUTBOX_VERSION } from '../lib/idle-wake-wire.js';
import { tempRoot, makeStore, makeMachine, dataDir } from './_fixtures.mjs';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(testDir, '..');
const clientSource = readFileSync(join(packageDir, 'client.js'), 'utf8');

function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function setup(prefix = 'xinyun-idle-admin-') {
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
  const archive = store.create({ id: 'arc-idle', name: '小云' });
  const runtimeDir = archive.runtimeDir;
  mkdirSync(join(runtimeDir, 'xinyun'), { recursive: true });
  const http = createArchiveAdminHttp(admin);
  const dispatch = (method, path, body) => dispatchArchiveAdminRequest(http.handlers, { method, path, body });
  const base = `/xinyun/archives/${encodeURIComponent(archive.archiveId)}`;
  return {
    t, store, admin, archive, runtimeDir, now, dispatch, base,
    outboxPath: idleOutboxPath(runtimeDir),
    consentPath: idleConsentPath(runtimeDir),
    sensorPath: join(runtimeDir, 'xinyun', 'idle-sensor-state.json'),
    cleanup: () => t.cleanup(),
  };
}

function appendOutbox(rt, entry) {
  writeJson(rt.outboxPath, {
    schema: IDLE_OUTBOX_SCHEMA,
    version: IDLE_OUTBOX_VERSION,
    entries: [entry],
  });
}

function rawOutbox(entries) {
  return { schema: IDLE_OUTBOX_SCHEMA, version: IDLE_OUTBOX_VERSION, entries };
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

test('路由表注册空闲只读/同意/ack 路由', () => {
  for (const [method, path] of [
    ['GET', '/xinyun/archives/:id/idle'],
    ['POST', '/xinyun/archives/:id/idle-consent'],
    ['POST', '/xinyun/archives/:id/idle-outbox/ack'],
  ]) {
    assert.equal(ARCHIVE_ADMIN_ROUTES.some((route) => route.method === method && route.path === path), true, `${method} ${path}`);
  }
});

test('GET idle：脱敏只读视图（outbox/consent/idle 摘要），无路径/archiveId/密钥；坏文件不覆盖', async () => {
  const rt = setup();
  try {
    // 两条 outbox（其中一条含路径/密钥样式）
    writeJson(rt.outboxPath, rawOutbox([
      {
        kind: 'message',
        messages: ['我回来了，带你去看海。', '密钥 api_key=supersecret；路径 C:\\Users\\secret\\file.txt'],
        tool: null,
        at: rt.now - 10,
        status: 'pending',
      },
      {
        kind: 'ask-consent',
        messages: ['想打开 B 站首页'],
        tool: 'bilibili.browse',
        at: rt.now - 5,
        status: 'pending',
      },
    ]));
    requestIdleConsent({
      runtimeDir: rt.runtimeDir,
      tool: 'bilibili.browse',
      now: rt.now - 20,
      reason: '想看看 B 站 C:\\secret\\a token=hidden',
    });
    grantIdleConsent({
      runtimeDir: rt.runtimeDir,
      tool: 'weather.lookup',
      grantedBy: 'user',
      scope: '空闲时看天气',
      expiresAt: rt.now + 3600,
      now: rt.now - 100,
    });

    const res = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.ok, true);
    const idle = res.body.idle;
    assert.equal(idle.schema, IDLE_ADMIN_VIEW_SCHEMA);
    assert.equal(idle.readOnly, true);
    assert.equal(idle.checkedAt, rt.now);

    assert.equal(idle.outbox.status, 'ok');
    assert.equal(idle.outbox.total, 2);
    assert.equal(idle.outbox.pending, 2);
    assert.equal(idle.outbox.read, 0);
    assert.equal(idle.outbox.entries.length, 2);
    assert.equal(idle.outbox.entries[0].index, 0);
    assert.equal(idle.outbox.entries[0].kind, 'message');
    assert.equal(idle.outbox.entries[0].status, 'pending');
    assert.equal(idle.outbox.entries[0].tool, null);
    assert.equal(idle.outbox.entries[0].at, rt.now - 10);
    assert.equal(idle.outbox.entries[0].messages[0], '我回来了，带你去看海。');
    assert.equal(idle.outbox.entries[0].messages[1].includes('supersecret'), false);
    assert.equal(idle.outbox.entries[0].messages[1].includes('secret'), false);
    assert.equal(idle.outbox.entries[1].tool, 'bilibili.browse');

    assert.equal(idle.consent.status, 'ok');
    assert.equal(idle.consent.pendingCount, 1);
    assert.equal(idle.consent.grantedCount, 1);
    assert.equal(idle.consent.pending[0].tool, 'bilibili.browse');
    assert.equal(idle.consent.pending[0].requestedAt, rt.now - 20);
    assert.equal(idle.consent.pending[0].requestedBy, 'role');
    assert.equal(idle.consent.pending[0].reason.includes('hidden'), false);
    assert.equal(idle.consent.pending[0].reason.includes('secret'), false);
    assert.equal(idle.consent.granted[0].tool, 'weather.lookup');
    assert.equal(idle.consent.granted[0].grantedAt, rt.now - 100);
    assert.equal(idle.consent.granted[0].scope, '空闲时看天气');
    assert.equal(idle.consent.granted[0].expiresAt, rt.now + 3600);
    assert.equal(idle.consent.granted[0].expired, false);

    assert.equal(idle.idleState.status, 'missing');
    assert.equal(idle.idleState.lastSampledAt, null);

    const serialized = JSON.stringify(res.body);
    assert.equal(serialized.includes(rt.t.dir), false, '不得泄漏临时根/绝对路径');
    assert.equal(serialized.includes(rt.runtimeDir), false);
    assert.equal(serialized.includes(rt.archive.archiveId), false, '不得泄漏 archiveId');
    assert.equal(serialized.includes('supersecret'), false, '不得泄漏密钥');
    assert.equal(serialized.includes('hidden'), false);
    assert.equal(/"id"\s*:/u.test(serialized), false, '不得出现内部 id 字段');

    // 合法 idle-sensor-state 摘要可读且不暴露 fingerprint
    writeJson(rt.sensorPath, {
      schema: 'xinyun-idle-sensor-state/v1',
      version: 1,
      lastSampledAt: rt.now - 30,
      lastFingerprint: { hash: 'internal-fingerprint-value' },
      lastWakeAt: rt.now - 25,
      lastResult: 'message C:\\secret\\x',
      nextReason: '等待下一次变化',
    });
    const withSensor = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(withSensor.status, 200);
    assert.equal(withSensor.body.idle.idleState.status, 'ok');
    assert.equal(withSensor.body.idle.idleState.lastSampledAt, rt.now - 30);
    assert.equal(withSensor.body.idle.idleState.lastWakeAt, rt.now - 25);
    assert.equal(withSensor.body.idle.idleState.lastResult.includes('secret'), false);
    assert.equal(JSON.stringify(withSensor.body).includes('internal-fingerprint-value'), false);
  } finally {
    rt.cleanup();
  }
});

test('GET idle：outbox 最多 50 条（最近），坏 outbox/consent 按块可见且不影响其它块、不覆盖', async () => {
  const rt = setup('xinyun-idle-admin-limit-');
  try {
    const entries = [];
    for (let i = 0; i < 55; i += 1) {
      entries.push({ kind: 'message', messages: [`第${i}条`], tool: null, at: rt.now + i, status: i < 3 ? 'read' : 'pending' });
    }
    writeJson(rt.outboxPath, rawOutbox(entries));
    const res = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(res.status, 200);
    assert.equal(res.body.idle.outbox.total, 55);
    assert.equal(res.body.idle.outbox.truncated, true);
    assert.equal(res.body.idle.outbox.entries.length, 50);
    assert.equal(res.body.idle.outbox.entries[0].index, 5);
    assert.equal(res.body.idle.outbox.entries[0].messages[0], '第5条');
    assert.equal(res.body.idle.outbox.entries[49].index, 54);
    assert.equal(res.body.idle.outbox.pending, 52);

    // 坏 outbox + 合法 consent：outbox corrupt，consent 仍可读；坏文件原样保留
    const brokenOutbox = '{broken outbox';
    writeFileSync(rt.outboxPath, brokenOutbox, 'utf8');
    requestIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now, reason: '看首页' });
    const mixed = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(mixed.status, 200);
    assert.equal(mixed.body.idle.outbox.status, 'corrupt');
    assert.equal(mixed.body.idle.outbox.entries.length, 0);
    assert.equal(mixed.body.idle.outbox.error.code, 'FILE_CORRUPT');
    assert.equal(mixed.body.idle.consent.status, 'ok');
    assert.equal(mixed.body.idle.consent.pendingCount, 1);
    assert.equal(readFileSync(rt.outboxPath, 'utf8'), brokenOutbox, '坏 outbox 不得被覆盖');
    assert.equal(JSON.stringify(mixed.body).includes(rt.t.dir), false);

    // 合法 outbox + 坏 consent + 坏 sensor：各块独立
    writeJson(rt.outboxPath, rawOutbox([{ kind: 'message', messages: ['还在'], tool: null, at: rt.now, status: 'pending' }]));
    const brokenConsent = '{broken consent';
    writeFileSync(rt.consentPath, brokenConsent, 'utf8');
    writeFileSync(rt.sensorPath, '{broken sensor', 'utf8');
    const mixed2 = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(mixed2.status, 200);
    assert.equal(mixed2.body.idle.outbox.status, 'ok');
    assert.equal(mixed2.body.idle.outbox.entries.length, 1);
    assert.equal(mixed2.body.idle.consent.status, 'corrupt');
    assert.equal(mixed2.body.idle.consent.pending.length, 0);
    assert.equal(mixed2.body.idle.idleState.status, 'corrupt');
    assert.equal(readFileSync(rt.consentPath, 'utf8'), brokenConsent, '坏 consent 不得被覆盖');
    assert.equal(JSON.stringify(mixed2.body).includes(rt.t.dir), false);
  } finally {
    rt.cleanup();
  }
});

test('GET idle：回合间隙替身 usher 只读展示（无文件/armed/disarmed/坏文件隔离、不写盘、无路径）', async () => {
  const rt = setup('xinyun-idle-admin-usher-');
  const usherPath = join(rt.runtimeDir, 'xinyun', 'idle-usher.json');
  try {
    // 1) 无文件：missing，不新建文件；兼容语义不拖垮其它块
    writeJson(rt.outboxPath, rawOutbox([
      { kind: 'message', messages: ['还在'], tool: null, at: rt.now, status: 'pending' },
    ]));
    const filesBefore = readdirSync(join(rt.runtimeDir, 'xinyun')).sort();
    const missing = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(missing.status, 200, JSON.stringify(missing.body));
    const missingUsher = missing.body.idle.usher;
    assert.equal(missingUsher.status, 'missing');
    assert.equal(missingUsher.armed, null);
    assert.equal(missingUsher.generation, null);
    assert.equal(missingUsher.reason, null);
    assert.equal(missingUsher.armedAt, null);
    assert.equal(missingUsher.disarmedAt, null);
    assert.equal(missingUsher.baselinePending, false);
    assert.equal(missingUsher.lastTurn, null);
    assert.equal(missingUsher.error, null);
    assert.equal(existsSync(usherPath), false, 'GET 不创建 idle-usher.json');
    assert.deepEqual(readdirSync(join(rt.runtimeDir, 'xinyun')).sort(), filesBefore, 'GET 不新增文件');
    assert.equal(missing.body.idle.outbox.status, 'ok');
    assert.equal(missing.body.idle.outbox.pending, 1);

    // 2) armed 运行态：脱敏摘要（不含 sessionId/路径/密钥），GET 不改文件
    armUsher({
      runtimeDir: rt.runtimeDir,
      at: rt.now - 10,
      sessionId: 'sess-secret-123',
      reason: `turn-end C:\\secret\\a api_key=topsecret ${rt.t.dir}`,
      lastTurn: 7,
    });
    const armedBytes = readFileSync(usherPath, 'utf8');
    const armed = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(armed.status, 200, JSON.stringify(armed.body));
    const armedUsher = armed.body.idle.usher;
    assert.equal(armedUsher.status, 'ok');
    assert.equal(armedUsher.error, null);
    assert.equal(armedUsher.armed, true);
    assert.equal(armedUsher.generation, 1);
    assert.equal(armedUsher.reason.includes('topsecret'), false);
    assert.equal(armedUsher.reason.includes('secret'), false);
    assert.equal(armedUsher.reason.includes(rt.t.dir), false);
    assert.equal(armedUsher.armedAt, rt.now - 10);
    assert.equal(armedUsher.disarmedAt, null);
    assert.equal(armedUsher.baselinePending, true);
    assert.equal(armedUsher.lastTurn, 7);
    assert.equal('sessionId' in armedUsher, false, '不暴露 sessionId');
    const armedSerialized = JSON.stringify(armed.body);
    assert.equal(armedSerialized.includes('sess-secret-123'), false);
    assert.equal(armedSerialized.includes(rt.t.dir), false);
    assert.equal(armedSerialized.includes(rt.archive.archiveId), false);
    assert.equal(readFileSync(usherPath, 'utf8'), armedBytes, 'GET 只读不改 usher 文件');

    // 3) disarmed：armed=false、reason=user-turn、armedAt/disarmedAt 可见
    disarmUsher({ runtimeDir: rt.runtimeDir, at: rt.now + 5, sessionId: 'sess-secret-123', reason: 'user-turn' });
    const disarmed = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(disarmed.status, 200);
    assert.equal(disarmed.body.idle.usher.armed, false);
    assert.equal(disarmed.body.idle.usher.generation, 2);
    assert.equal(disarmed.body.idle.usher.reason, 'user-turn');
    assert.equal(disarmed.body.idle.usher.armedAt, rt.now - 10);
    assert.equal(disarmed.body.idle.usher.disarmedAt, rt.now + 5);
    assert.equal(disarmed.body.idle.usher.baselinePending, true, 'disarm 保持既有 baselinePending');
    assert.equal(disarmed.body.idle.usher.lastTurn, 7);

    // mark baseline 后只读视图 baselinePending=false
    markUsherBaseline({ runtimeDir: rt.runtimeDir, at: rt.now + 6 });
    const marked = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(marked.status, 200);
    assert.equal(marked.body.idle.usher.baselinePending, false);
    assert.equal(marked.body.idle.usher.armed, false, 'mark 不改 armed');
    assert.equal(marked.body.idle.usher.generation, 2, 'mark 不增 generation');

    // 4) 坏 usher + 合法 outbox/consent：坏块独立 corrupt、提示可读、文件不被覆盖、不拖垮其它块
    requestIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now - 3, reason: '看首页' });
    const badUsher = '{broken usher json';
    writeFileSync(usherPath, badUsher, 'utf8');
    const mixed = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(mixed.status, 200, JSON.stringify(mixed.body));
    assert.equal(mixed.body.idle.usher.status, 'corrupt');
    assert.equal(mixed.body.idle.usher.armed, null);
    assert.equal(mixed.body.idle.usher.generation, null);
    assert.equal(mixed.body.idle.usher.error.code, 'FILE_CORRUPT');
    assert.equal(mixed.body.idle.usher.error.message.includes('idle-usher.json'), true);
    assert.equal(mixed.body.idle.usher.error.message.includes(rt.t.dir), false);
    assert.equal(mixed.body.idle.outbox.status, 'ok');
    assert.equal(mixed.body.idle.outbox.pending, 1);
    assert.equal(mixed.body.idle.consent.status, 'ok');
    assert.equal(mixed.body.idle.consent.pendingCount, 1);
    assert.equal(JSON.stringify(mixed.body).includes(rt.t.dir), false);
    assert.equal(readFileSync(usherPath, 'utf8'), badUsher, '坏 usher 不得被覆盖');

    // 坏形状（未知 schema）同样 corrupt 且不覆盖
    const wrongSchema = `${JSON.stringify({ schema: 'unknown/v9', version: 9 })}\n`;
    writeFileSync(usherPath, wrongSchema, 'utf8');
    const wrong = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(wrong.status, 200);
    assert.equal(wrong.body.idle.usher.status, 'corrupt');
    assert.equal(wrong.body.idle.outbox.status, 'ok');
    assert.equal(wrong.body.idle.consent.status, 'ok');
    assert.equal(readFileSync(usherPath, 'utf8'), wrongSchema);
  } finally {
    rt.cleanup();
  }
});

test('POST idle-consent：用户 grant 后 gate 放行；revoke/拒绝生效；模型自授与非法 body 拒绝', async () => {
  const rt = setup('xinyun-idle-admin-consent-');
  try {
    requestIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now - 5, reason: '想打开首页' });
    assert.equal(idleConsentGate({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now }).canExecute, false);

    const granted = await rt.dispatch('POST', `${rt.base}/idle-consent`, {
      tool: 'bilibili.browse',
      decision: 'grant',
      scope: '空闲时看首页',
    });
    assert.equal(granted.status, 200, JSON.stringify(granted.body));
    assert.equal(granted.body.ok, true);
    assert.equal(granted.body.decision, 'grant');
    assert.equal(granted.body.status, 'granted');
    assert.equal(granted.body.tool, 'bilibili.browse');
    assert.equal(granted.body.grantedBy, 'user');
    assert.equal(granted.body.scope, '空闲时看首页');
    assert.equal(granted.body.idle.consent.pendingCount, 0);
    assert.equal(granted.body.idle.consent.grantedCount, 1);
    assert.equal(granted.body.idle.consent.granted[0].tool, 'bilibili.browse');
    const gateAfterGrant = idleConsentGate({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now });
    assert.equal(gateAfterGrant.allowed, true);
    assert.equal(gateAfterGrant.canExecute, true);
    const persisted = loadIdleConsent({ runtimeDir: rt.runtimeDir });
    assert.equal(persisted.state.tools['bilibili.browse'].grantedBy, 'user');
    assert.equal(persisted.state.pending.length, 0);
    const grantedSerialized = JSON.stringify(granted.body);
    assert.equal(grantedSerialized.includes(rt.t.dir), false);
    assert.equal(grantedSerialized.includes(rt.archive.archiveId), false);

    // 撤销授权 → gate 立即关闭
    const revoked = await rt.dispatch('POST', `${rt.base}/idle-consent`, {
      tool: 'bilibili.browse',
      decision: 'revoke',
    });
    assert.equal(revoked.status, 200, JSON.stringify(revoked.body));
    assert.equal(revoked.body.ok, true);
    assert.equal(revoked.body.decision, 'revoke');
    assert.equal(revoked.body.status, 'revoked');
    assert.equal(revoked.body.removed, true);
    assert.equal(idleConsentGate({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now }).allowed, false);
    assert.equal(loadIdleConsent({ runtimeDir: rt.runtimeDir }).state.tools['bilibili.browse'], undefined);

    // 拒绝 pending 请求（decision:'revoke' 也会清掉同名 pending；未授权过也能拒绝）
    requestIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'other.tool', now: rt.now - 2, reason: '请求能力' });
    const rejected = await rt.dispatch('POST', `${rt.base}/idle-consent`, {
      tool: 'other.tool',
      decision: 'revoke',
    });
    assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
    assert.equal(rejected.body.removed, false);
    assert.equal(rejected.body.pendingRemoved, 1);
    assert.equal(rejected.body.idle.consent.pendingCount, 0);
    assert.equal(rejected.body.idle.consent.grantedCount, 0);
    assert.equal(loadIdleConsent({ runtimeDir: rt.runtimeDir }).state.pending.length, 0);

    const beforeBytes = existsSync(rt.consentPath) ? readFileSync(rt.consentPath, 'utf8') : null;
    const cases = [
      [{}, 400, 'INVALID_INPUT'],
      [{ tool: '', decision: 'grant' }, 400, 'INVALID_INPUT'],
      [{ tool: 'bad name', decision: 'grant' }, 400, 'INVALID_INPUT'],
      [{ tool: 'x.y', decision: 'allow' }, 400, 'INVALID_INPUT'],
      [{ tool: 'x.y', decision: 'grant', scope: '' }, 400, 'INVALID_INPUT'],
      [{ tool: 'x.y', decision: 'grant', grantedBy: 'model' }, 403, 'CONSENT_DENIED'],
      [{ tool: 'x.y', decision: 'grant', grantedBy: 123 }, 403, 'CONSENT_DENIED'],
      [[], 400, 'INVALID_INPUT'],
      ['nope', 400, 'INVALID_INPUT'],
    ];
    for (const [body, status, code] of cases) {
      const res = await rt.dispatch('POST', `${rt.base}/idle-consent`, body);
      assert.equal(res.status, status, `${JSON.stringify(body)} → ${JSON.stringify(res.body)}`);
      assert.equal(res.body.ok, false);
      assert.equal(res.body.code, code);
      assert.equal(JSON.stringify(res.body).includes(rt.t.dir), false);
    }
    // 模型自授与非法请求均未写入授权
    const after = loadIdleConsent({ runtimeDir: rt.runtimeDir });
    assert.deepEqual(Object.keys(after.state.tools), []);
    assert.equal(after.state.pending.length, 0);
    if (beforeBytes !== null) assert.equal(readFileSync(rt.consentPath, 'utf8'), beforeBytes);

    // 坏 consent 文件：POST 拒绝且不覆盖；GET 仍 200 标 corrupt
    writeFileSync(rt.consentPath, '{broken consent', 'utf8');
    const denied = await rt.dispatch('POST', `${rt.base}/idle-consent`, { tool: 'x.y', decision: 'grant' });
    assert.equal(denied.status, 500);
    assert.equal(denied.body.ok, false);
    assert.equal(denied.body.code, 'FILE_CORRUPT');
    assert.equal(readFileSync(rt.consentPath, 'utf8'), '{broken consent');
    const statusRes = await rt.dispatch('GET', `${rt.base}/idle`);
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.idle.consent.status, 'corrupt');

    // 不存在的档案：404 且不泄漏 id
    const missing = await rt.dispatch('GET', '/xinyun/archives/no-such-id/idle');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'ARCHIVE_NOT_FOUND');
    assert.equal(JSON.stringify(missing.body).includes('no-such-id'), false);
    const wrongMethod = await rt.dispatch('GET', `${rt.base}/idle-consent`);
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.body.code, 'METHOD_NOT_ALLOWED');
  } finally {
    rt.cleanup();
  }
});

test('POST idle-outbox/ack：只把指定 pending 标 read、消息原文不变、不写第二存储；非法/坏文件拒绝', async () => {
  const rt = setup('xinyun-idle-admin-ack-');
  try {
    writeJson(rt.outboxPath, rawOutbox([
      { kind: 'message', messages: [' 第一句 '], tool: null, at: rt.now, status: 'pending' },
      { kind: 'message', messages: ['第二句'], tool: null, at: rt.now + 1, status: 'pending' },
      { kind: 'ask-consent', messages: ['第三句'], tool: 'bilibili.browse', at: rt.now + 2, status: 'pending' },
    ]));
    const beforeFiles = readdirSync(join(rt.runtimeDir, 'xinyun')).sort();

    const first = await rt.dispatch('POST', `${rt.base}/idle-outbox/ack`, { indices: [1] });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.ok, true);
    assert.equal(first.body.status, 'acknowledged');
    assert.equal(first.body.acked, 1);
    assert.equal(first.body.pending, 2);
    assert.equal(first.body.total, 3);
    let stored = JSON.parse(readFileSync(rt.outboxPath, 'utf8'));
    assert.equal(stored.entries.length, 3);
    assert.equal(stored.entries[0].status, 'pending');
    assert.equal(stored.entries[1].status, 'read');
    assert.equal(stored.entries[2].status, 'pending');
    assert.deepEqual(stored.entries[0].messages, [' 第一句 '], '消息内容不得被改写');
    assert.deepEqual(stored.entries[1].messages, ['第二句']);
    assert.equal(stored.entries[2].tool, 'bilibili.browse');
    assert.deepEqual(readdirSync(join(rt.runtimeDir, 'xinyun')).sort(), beforeFiles, '不得新增第二存储文件');
    assert.equal(JSON.stringify(first.body).includes(rt.t.dir), false);
    assert.equal(JSON.stringify(first.body).includes(rt.archive.archiveId), false);

    // 按 at 标记对应 pending
    const second = await rt.dispatch('POST', `${rt.base}/idle-outbox/ack`, { at: rt.now + 2 });
    assert.equal(second.status, 200);
    assert.equal(second.body.acked, 1);
    assert.equal(second.body.pending, 1);
    stored = JSON.parse(readFileSync(rt.outboxPath, 'utf8'));
    assert.equal(stored.entries[2].status, 'read');
    assert.equal(stored.entries[0].status, 'pending');

    // 重复 ack 已读条目：幂等不写坏
    const repeat = await rt.dispatch('POST', `${rt.base}/idle-outbox/ack`, { indices: [2] });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.body.status, 'unchanged');
    assert.equal(repeat.body.acked, 0);
    assert.equal(repeat.body.pending, 1);

    // 非法 body 不影响文件
    const beforeBad = readFileSync(rt.outboxPath, 'utf8');
    for (const [body, code] of [
      [{}, 'INVALID_INPUT'],
      [{ indices: [] }, 'INVALID_INPUT'],
      [{ indices: [-1] }, 'INVALID_INPUT'],
      [{ indices: [99] }, 'INVALID_INPUT'],
      [{ indices: '0' }, 'INVALID_INPUT'],
      [{ at: 'now' }, 'INVALID_INPUT'],
      [[], 'INVALID_INPUT'],
    ]) {
      const res = await rt.dispatch('POST', `${rt.base}/idle-outbox/ack`, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.body.ok, false);
      assert.equal(res.body.code, code);
    }
    assert.equal(readFileSync(rt.outboxPath, 'utf8'), beforeBad, '非法 ack 不改 outbox');

    // 坏 outbox：ack 500 FILE_CORRUPT 且不覆盖；GET 仍 200 标 corrupt
    writeFileSync(rt.outboxPath, '{broken outbox', 'utf8');
    const corruptAck = await rt.dispatch('POST', `${rt.base}/idle-outbox/ack`, { at: rt.now });
    assert.equal(corruptAck.status, 500);
    assert.equal(corruptAck.body.ok, false);
    assert.equal(corruptAck.body.code, 'FILE_CORRUPT');
    assert.equal(JSON.stringify(corruptAck.body).includes(rt.t.dir), false);
    assert.equal(readFileSync(rt.outboxPath, 'utf8'), '{broken outbox');

    // 缺 outbox：ack 幂等成功但不创建文件
    const fresh = setup('xinyun-idle-admin-ack-missing-');
    try {
      const missing = await fresh.dispatch('POST', `${fresh.base}/idle-outbox/ack`, { indices: [0] });
      assert.equal(missing.status, 200);
      assert.equal(missing.body.status, 'missing');
      assert.equal(missing.body.acked, 0);
      assert.equal(existsSync(fresh.outboxPath), false, '缺 outbox 时 ack 不新建文件');
    } finally {
      fresh.cleanup();
    }
  } finally {
    rt.cleanup();
  }
});

test('HTTP 适配器：/xinyun/admin/prefix 下 GET idle 与 POST consent 走既有 JSON 信封', async () => {
  const rt = setup('xinyun-idle-admin-http-');
  try {
    requestIdleConsent({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now - 5, reason: '想打开首页' });
    appendOutbox(rt, { kind: 'message', messages: ['你好'], tool: null, at: rt.now, status: 'pending' });
    const handler = createArchiveAdminRouteHandler(rt.admin);

    const got = await callHandler(handler, 'GET', `/xinyun/admin/archives/${encodeURIComponent(rt.archive.archiveId)}/idle`);
    assert.equal(got.status, 200, JSON.stringify(got.body));
    assert.equal(got.body.ok, true);
    assert.equal(got.body.idle.outbox.entries.length, 1);
    assert.equal(got.body.idle.consent.pendingCount, 1);

    const granted = await callHandler(
      handler,
      'POST',
      `/xinyun/admin/archives/${encodeURIComponent(rt.archive.archiveId)}/idle-consent`,
      { tool: 'bilibili.browse', decision: 'grant' },
    );
    assert.equal(granted.status, 200, JSON.stringify(granted.body));
    assert.equal(granted.body.ok, true);
    assert.equal(granted.body.grantedBy, 'user');
    assert.equal(idleConsentGate({ runtimeDir: rt.runtimeDir, tool: 'bilibili.browse', now: rt.now }).allowed, true);

    const ack = await callHandler(
      handler,
      'POST',
      `/xinyun/admin/archives/${encodeURIComponent(rt.archive.archiveId)}/idle-outbox/ack`,
      { indices: [0] },
    );
    assert.equal(ack.status, 200, JSON.stringify(ack.body));
    assert.equal(ack.body.acked, 1);
    assert.equal(ack.body.pending, 0);

    const badJson = await callHandler(
      handler,
      'POST',
      `/xinyun/admin/archives/${encodeURIComponent(rt.archive.archiveId)}/idle-consent`,
      '{not-json',
    );
    assert.equal(badJson.status, 400);
    assert.equal(badJson.body.ok, false);
    assert.equal(badJson.body.code, 'INVALID_INPUT');
  } finally {
    rt.cleanup();
  }
});

test('client.js 状态面板新增「自主行动」块：显示待说/待同意/已授权并提供用户动作按钮', () => {
  for (const keyword of [
    '自主行动',
    '/idle',
    '/idle-consent',
    '/idle-outbox/ack',
    '只读消费端',
    '待说的话',
    '待同意的能力请求',
    '已授权能力',
    '同意',
    '拒绝',
    '知道了（标为已读）',
    '撤销授权',
    'actIdleConsent',
    'ackIdleEntry',
    'renderIdlePanel()',
    'sleep',
    'idle-sleep',
    '回合间隙替身',
    '等待重建基线',
    '已武装',
    '暂停',
    '未初始化',
    'generation',
    'idle-usher',
  ]) {
    assert.ok(clientSource.includes(keyword), `client.js 应包含自主行动关键字：${keyword}`);
  }
  assert.ok(clientSource.includes("actIdleConsent(row, 'grant')"), 'panel 同意按钮应只传 grant 到显式同意路由');
  assert.ok(clientSource.includes("actIdleConsent(row, 'revoke')"), '拒绝/撤销按钮应走 revoke');
  assert.equal(clientSource.includes('keyHex'), false);
  assert.equal(/setInterval\s*\(/u.test(clientSource), true, '全局浮层允许在组件挂载期轮询 global 路由');
  assert.ok(clientSource.includes('clearInterval(timer)'), '浮层卸载时必须清理轮询 timer');
});

test('GET idle 增加 sleep 只读块：phase/sleeping/text 可见；缺 missing；坏文件 corrupt 不覆盖不泄路径', async () => {
  const rt = setup('xinyun-idle-admin-sleep-');
  try {
    const handler = createArchiveAdminRouteHandler(rt.admin);
    const url = `/xinyun/admin/archives/${encodeURIComponent(rt.archive.archiveId)}/idle`;
    const missing = await callHandler(handler, 'GET', url);
    assert.equal(missing.status, 200);
    assert.equal(missing.body.idle.sleep.status, 'missing');
    assert.equal(missing.body.idle.sleep.phase, null);

    const sleepFile = join(rt.runtimeDir, 'xinyun', 'sleep-wake.json');
    writeJson(sleepFile, {
      schema: 'xinyun-sleep-wake/v1', version: 1, phase: 'asleep', sleeping: true,
      since: rt.now - 100, lastSleepAt: rt.now - 100, lastWakeAt: null,
      events: [{ type: 'sleep', at: rt.now - 100, recordedAt: rt.now - 99 }],
    });
    const asleep = await callHandler(handler, 'GET', url);
    assert.equal(asleep.body.idle.sleep.status, 'ok');
    assert.equal(asleep.body.idle.sleep.phase, 'asleep');
    assert.equal(asleep.body.idle.sleep.sleeping, true);
    assert.match(asleep.body.idle.sleep.text, /睡着/u);
    assert.equal(JSON.stringify(asleep.body.idle.sleep).includes(rt.t.dir), false);

    // 旧文件缺 phase 兼容（sleeping false → awake）
    writeJson(sleepFile, {
      schema: 'xinyun-sleep-wake/v1', version: 1, sleeping: false,
      since: rt.now - 50, lastSleepAt: rt.now - 100, lastWakeAt: rt.now - 50,
      events: [{ type: 'sleep', at: rt.now - 100, recordedAt: rt.now - 99 }, { type: 'wake', at: rt.now - 50, recordedAt: rt.now - 49 }],
    });
    const awake = await callHandler(handler, 'GET', url);
    assert.equal(awake.body.idle.sleep.phase, 'awake');
    assert.equal(awake.body.idle.sleep.sleeping, false);
    assert.match(awake.body.idle.sleep.text, /醒着/u);

    // drowsy / waking 可见
    for (const [phase, label] of [['drowsy', /困了/u], ['waking', /刚醒/u]]) {
      writeJson(sleepFile, {
        schema: 'xinyun-sleep-wake/v1', version: 1, phase, sleeping: false,
        since: rt.now - 20, lastSleepAt: rt.now - 100, lastWakeAt: rt.now - 20, events: [],
      });
      const got = await callHandler(handler, 'GET', url);
      assert.equal(got.body.idle.sleep.phase, phase);
      assert.equal(got.body.idle.sleep.sleeping, false);
      assert.match(got.body.idle.sleep.text, label);
    }

    const badRaw = '{broken sleep state';
    writeFileSync(sleepFile, badRaw, 'utf8');
    const corrupt = await callHandler(handler, 'GET', url);
    assert.equal(corrupt.status, 200);
    assert.equal(corrupt.body.idle.sleep.status, 'corrupt');
    assert.equal(corrupt.body.idle.sleep.error.message.includes(rt.t.dir), false);
    assert.equal(readFileSync(sleepFile, 'utf8'), badRaw, '坏睡眠文件不得被覆盖');
  } finally {
    rt.cleanup();
  }
});
