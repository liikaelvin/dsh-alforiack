import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import {
  createArchiveAdmin,
  ArchiveAdmin,
  ARCHIVE_EDIT_UNSUPPORTED,
  ARCHIVE_TRASH_SCHEMA,
  ARCHIVE_TRASH_INDEX_FILE,
} from '../lib/archive-admin.js';
import {
  createArchiveAdminHttp,
  dispatchArchiveAdminRequest,
  ARCHIVE_ADMIN_ROUTES,
} from '../lib/archive-admin-http.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { apply } from '../index.js';
import { tempRoot, makeStore, makeMachine, runThrough, sampleArchiveInput, readJson, PROFILE_AXES } from './_fixtures.mjs';

function listFiles(root, current = root, acc = []) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) listFiles(root, full, acc);
    else acc.push(relative(root, full).split(sep).join('/'));
  }
  return acc.sort();
}

/** 假 DSH 宿主：workspaceRegistry 提供 create/get/list/findByPath + archiveSession/delete；sessionController 提供 create/get/list。 */
function makeFakeHost() {
  let workspaceSeq = 0;
  const workspaces = new Map();
  const sessions = new Map();
  const archivedSessionIds = new Set();
  const calls = { workspaceCreate: [], sessionCreate: [], archiveSession: [], deleteWorkspace: [] };
  const fail = { workspaceCreate: false, sessionCreateBefore: false, sessionCreateAfter: false, archiveSessionOnce: false, deleteWorkspaceOnce: false };

  const workspaceRegistry = {
    create(path, title) {
      calls.workspaceCreate.push({ path, title });
      if (fail.workspaceCreate) {
        fail.workspaceCreate = false;
        throw new Error('injected workspace create failure');
      }
      const id = `ws-${++workspaceSeq}`;
      const record = { id, path, title };
      workspaces.set(id, record);
      return record;
    },
    get(id) {
      return workspaces.get(id) ?? null;
    },
    list() {
      return [...workspaces.values()];
    },
    findByPath(path) {
      const target = resolve(path).toLowerCase();
      for (const item of workspaces.values()) {
        if (resolve(item.path).toLowerCase() === target) return item;
      }
      return null;
    },
    archiveSession(sessionId) {
      calls.archiveSession.push(sessionId);
      if (fail.archiveSessionOnce) {
        fail.archiveSessionOnce = false;
        throw new Error('injected archiveSession failure');
      }
      archivedSessionIds.add(sessionId);
      return { archived: true, sessionId };
    },
    delete(workspaceId) {
      calls.deleteWorkspace.push(workspaceId);
      if (fail.deleteWorkspaceOnce) {
        fail.deleteWorkspaceOnce = false;
        throw new Error('injected workspace delete failure');
      }
      if (!workspaces.has(workspaceId)) throw new Error(`workspace not found: ${workspaceId}`);
      workspaces.delete(workspaceId);
      return { deleted: true, workspaceId };
    },
  };

  const sessionController = {
    create(options = {}) {
      if (options.workspaceId && options.cwd) {
        throw new Error('session.create accepts workspaceId or cwd, not both');
      }
      calls.sessionCreate.push({ ...options });
      if (fail.sessionCreateBefore) {
        fail.sessionCreateBefore = false;
        throw new Error('injected session create failure');
      }
      const id = options.sessionId ?? `sess-${sessions.size + 1}`;
      if (sessions.has(id)) throw new Error(`session already exists: ${id}`);
      const workspace = options.workspaceId ? workspaces.get(options.workspaceId) : null;
      const record = {
        id,
        sessionId: id,
        workspaceId: options.workspaceId ?? null,
        cwd: options.cwd ?? workspace?.path ?? null,
        agentPreset: options.agentPreset ?? null,
      };
      sessions.set(id, record);
      if (fail.sessionCreateAfter) {
        fail.sessionCreateAfter = false;
        throw new Error('injected failure after session created');
      }
      return { sessionId: id, agentPreset: record.agentPreset };
    },
    get(id) {
      return sessions.get(id) ?? null;
    },
    list() {
      return [...sessions.values()];
    },
  };

  return {
    workspaceRegistry,
    sessionController,
    calls,
    fail,
    workspaces,
    sessions,
    archivedSessionIds,
    removeSession(id) {
      sessions.delete(id);
    },
  };
}

function setup(prefix = 'xinyun-admin-') {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const host = makeFakeHost();
  const admin = createArchiveAdmin({
    store,
    machine,
    // 历史编辑事务测试显式打开 opt-in；生产路径/默认值已关闭。
    sealedEditEnabled: true,
    workspaceRegistry: host.workspaceRegistry,
    sessionController: host.sessionController,
    clock: () => 1790000000,
    nowIso: () => '2026-12-15T00:00:00.000Z',
  });
  return { t, store, machine, host, admin };
}

async function adminRunThrough(admin, archiveId, stopAfter = 'compile', archiveInput = sampleArchiveInput()) {
  const p = await admin.profile(archiveId, { axes: { ...PROFILE_AXES }, result: { classId: 'RLRLRLRL', axes: { ...PROFILE_AXES } } });
  assert.equal(p.ok, true, JSON.stringify(p));
  if (stopAfter === 'profile') return { profile: p };
  const r = await admin.render(archiveId, { freeText: '她喜欢下雨天', model: 'fake', promptVersion: 'test/v1' });
  assert.equal(r.ok, true, JSON.stringify(r));
  if (stopAfter === 'render') return { profile: p, render: r };
  const rc = await admin.renderConfirm(archiveId, {});
  assert.equal(rc.ok, true, JSON.stringify(rc));
  if (stopAfter === 'renderConfirm') return { profile: p, render: r, renderConfirm: rc };
  const a = await admin.archive(archiveId, archiveInput);
  assert.equal(a.ok, true, JSON.stringify(a));
  if (stopAfter === 'archive') return { profile: p, render: r, renderConfirm: rc, archive: a };
  const c = await admin.compile(archiveId, {});
  assert.equal(c.ok, true, JSON.stringify(c));
  if (stopAfter === 'compile') return { profile: p, render: r, renderConfirm: rc, archive: a, compile: c };
  const confirm = await admin.confirm(archiveId);
  return { profile: p, render: r, renderConfirm: rc, archive: a, compile: c, confirm };
}

async function makeReadyArchive(admin, archiveId, name, archiveInput) {
  const created = await admin.createArchive({ id: archiveId, name });
  assert.equal(created.ok, true);
  const flow = await adminRunThrough(admin, archiveId, 'confirm', archiveInput);
  assert.equal(flow.confirm.ok, true, JSON.stringify(flow.confirm));
  return flow.confirm;
}

test('封存编辑默认关闭：不传 sealedEditEnabled 的 ArchiveAdmin 拒绝 beginEdit / applyEdit', async () => {
  const { t, store, machine, host } = setup('xinyun-admin-sealed-default-');
  try {
    const defaultAdmin = createArchiveAdmin({
      store,
      machine,
      workspaceRegistry: host.workspaceRegistry,
      sessionController: host.sessionController,
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    await makeReadyArchive(defaultAdmin, 'a-default-sealed', '小云');

    const begun = await defaultAdmin.beginEdit('a-default-sealed');
    assert.equal(begun.ok, false);
    assert.equal(begun.code, 'ARCHIVE_SEALED_IMMUTABLE');

    const applied = await defaultAdmin.applyEdit('a-default-sealed', { draft: { prose: '不允许写入' } });
    assert.equal(applied.ok, false);
    assert.equal(applied.code, 'ARCHIVE_SEALED_IMMUTABLE');

    const editable = await defaultAdmin.getEditable('a-default-sealed');
    assert.equal(editable.editSupported, false);
  } finally {
    t.cleanup();
  }
});

test('M3-UI1 listArchives/getArchive：多档案 + 状态（未封存/待建/ready/frozen/error），不含敏感信息', async () => {
  const { t, store, machine, host, admin } = setup('xinyun-admin-list-');
  try {
    await admin.createArchive({ id: 'a-new', name: '新建档案' });
    const pending = store.create({ id: 'a-pending', name: '待建档' });
    await runThrough(machine, pending.archiveId, 'confirm');

    const sensitiveInput = sampleArchiveInput({
      deadArchive: {
        schema: 'dead-archive/v1',
        persona: '敏感人设内容-列表不应出现',
        fields: {
          name: '小云', self_claim: '我', birthday: '2006-03-04', user_name: '', user_gender: '', user_birth_month: '',
        },
      },
    });
    const ready = await makeReadyArchive(admin, 'a-ready', '小云', sensitiveInput);

    const frozen = await makeReadyArchive(admin, 'a-frozen', '小雪', sampleArchiveInput());
    host.removeSession(frozen.sessionId);

    const corrupt = store.create({ id: 'a-corrupt', name: '坏状态' });
    writeFileSync(xinyunPaths(corrupt.runtimeDir).initStatePath, '{bad-json', 'utf8');

    const list = await admin.listArchives();
    assert.equal(Array.isArray(list), true);
    assert.equal(list.length, 5);
    const byId = new Map(list.map((item) => [item.id, item]));

    const itemNew = byId.get('a-new');
    assert.equal(itemNew.name, '新建档案');
    assert.equal(itemNew.path, store.workspacePathOf('a-new'));
    assert.equal(itemNew.status, 'not_sealed');
    assert.equal(itemNew.initState, 'NEW');
    assert.equal(itemNew.sealed, false);
    assert.equal(itemNew.ready, false);
    assert.equal(itemNew.frozen, false);
    assert.equal(itemNew.workspaceId, null);
    assert.equal(itemNew.primarySessionId, null);
    assert.equal(itemNew.binding.exists, false);

    const itemPending = byId.get('a-pending');
    assert.equal(itemPending.status, 'pending');
    assert.equal(itemPending.initState, 'SEALED');
    assert.equal(itemPending.sealed, true);
    assert.equal(itemPending.ready, false);
    assert.equal(itemPending.navigation, null);

    const itemReady = byId.get('a-ready');
    assert.equal(itemReady.status, 'ready');
    assert.equal(itemReady.ready, true);
    assert.equal(itemReady.frozen, false);
    assert.equal(itemReady.initState, 'SEALED');
    assert.equal(itemReady.workspaceId, ready.workspaceId);
    assert.equal(itemReady.primarySessionId, ready.sessionId);
    assert.equal(itemReady.binding.exists, true);
    assert.equal(itemReady.binding.bound, true);
    assert.equal(itemReady.binding.activeSessionId, ready.sessionId);
    assert.deepEqual(itemReady.binding.boundSessionIds, [ready.sessionId]);
    assert.equal(itemReady.navigation.sessionId, ready.sessionId);
    assert.equal(itemReady.navigation.workspaceId, ready.workspaceId);
    assert.equal(itemReady.error, null);

    const itemFrozen = byId.get('a-frozen');
    assert.equal(itemFrozen.status, 'frozen');
    assert.equal(itemFrozen.frozen, true);
    assert.equal(itemFrozen.ready, false);
    assert.equal(itemFrozen.error.code, 'ARCHIVE_FROZEN');
    assert.equal(itemFrozen.error.retryable, false);
    assert.equal(itemFrozen.primarySessionId, frozen.sessionId);

    const itemError = byId.get('a-corrupt');
    assert.equal(itemError.status, 'error');
    assert.equal(itemError.ready, false);
    assert.equal(itemError.error.code, 'FILE_CORRUPT');

    // 列表/详情不泄露人设正文、草稿文案、密钥等敏感信息。
    const listJson = JSON.stringify(list);
    assert.equal(listJson.includes('敏感人设内容-列表不应出现'), false);
    assert.equal(listJson.includes('她喜欢下雨天'), false);
    assert.equal(/apiKey|api_key|token|secret/iu.test(listJson), false);

    const detail = await admin.getArchive('a-ready');
    assert.equal(detail.id, 'a-ready');
    assert.equal(detail.name, '小云');
    assert.equal(detail.status, 'ready');
    assert.equal(detail.navigation.sessionId, ready.sessionId);
    assert.equal(detail.navigation.workspaceId, ready.workspaceId);
    assert.equal(detail.workspaceId, ready.workspaceId);
    assert.equal(detail.primarySessionId, ready.sessionId);
    assert.equal(detail.init.state, 'SEALED');
    assert.equal(detail.steps.confirm.status, 'done');
    // 所有者最终口径：封存后不可编辑（连续性不允许被直接改档案打断）。
    assert.equal(detail.editable.supported, false);
    assert.equal(detail.editable.editSupported, false);
    assert.equal(detail.editable.blocked.code, 'ARCHIVE_SEALED_IMMUTABLE');
    assert.equal(detail.edit.supported, false);
    assert.equal(detail.edit.editSupported, false);
    assert.equal(detail.edit.unsupportedFields.includes('world'), true);
    assert.equal(JSON.stringify(detail).includes('敏感人设内容-列表不应出现'), false);
    assert.equal(JSON.stringify(detail).includes('她喜欢下雨天'), false);

    await assert.rejects(() => admin.getArchive('no-such'), (error) => error.code === 'ARCHIVE_NOT_FOUND');

    // apply 暴露 archiveAdmin 句柄；未配置 archivesRoot 时为 null。
    const ctx = {
      workspaceRegistry: host.workspaceRegistry,
      sessionController: host.sessionController,
      agentPresets: { register: () => ({ ok: true }) },
      on: () => () => {},
    };
    const applied = apply(ctx, {
      archivesRoot: t.archivesRoot,
      nowIso: () => '2026-12-15T00:00:00.000Z',
      workspaceSettingsPath: join(t.dir, 'no-settings.json'),
    });
    assert.ok(applied.archiveAdmin instanceof ArchiveAdmin);
    assert.equal(applied.archiveAdmin.onboarding, applied.onboarding);
    const auto = apply({}, { workspaceSettingsPath: join(t.dir, 'no-settings-2.json') });
    assert.ok(auto.archiveAdmin instanceof ArchiveAdmin, '未配 archivesRoot 时自动用默认档案根');
    assert.equal(resolve(auto.store.archivesRoot), resolve(t.dir, 'archives-meta'));
    assert.equal(auto.dispose().errors.length, 0);
  } finally {
    t.cleanup();
  }
});

test('设置文件兜底：config.archivesRoot 为空时从 homedir/.dsh/xinyun-role/settings.json 恢复档案服务', async () => {
  const t = tempRoot('xinyun-apply-settings-');
  try {
    const home = join(t.dir, 'home');
    const settingsFile = join(home, '.dsh', 'xinyun-role', 'settings.json');
    mkdirSync(join(home, '.dsh', 'xinyun-role'), { recursive: true });
    writeFileSync(settingsFile, JSON.stringify({
      schema: 'xinyun-workspace-settings/v1',
      workspaceRoot: join(t.dir, 'shared-workspace'),
      workspaceTitle: '兜底工作区',
      archivesRoot: t.archivesRoot,
      rollbackRoot: join(t.dir, 'rollbacks'),
      updatedAt: '2026-12-15T00:00:00.000Z',
    }, null, 2), 'utf8');
    const ctx = {
      agentPresets: { register: () => ({ ok: true }) },
      on: () => () => {},
    };
    const applied = apply(ctx, { homedir: home, nowIso: () => '2026-12-15T00:00:00.000Z' });
    assert.equal(applied.configured, true, '空 config.archivesRoot 应读设置文件兜底');
    assert.ok(applied.archiveAdmin instanceof ArchiveAdmin);
    assert.equal(resolve(applied.store.archivesRoot), resolve(t.archivesRoot));
    await applied.dispose();
  } finally {
    t.cleanup();
  }
});

test('M3-UI1 六步封装：profile→render→renderConfirm→archive→compile→confirm 自动 provision+导航+幂等', async () => {
  const { t, store, host, admin } = setup('xinyun-admin-flow-');
  try {
    const created = await admin.createArchive({ id: 'a-flow', name: '小云' });
    assert.equal(created.ok, true);
    assert.equal(created.archiveId, 'a-flow');

    const profileInput = { axes: { ...PROFILE_AXES }, result: { classId: 'RLRLRLRL', axes: { ...PROFILE_AXES } } };
    const p1 = await admin.profile('a-flow', profileInput);
    assert.equal(p1.ok, true);
    assert.equal(p1.state, 'PROFILED');
    assert.equal(p1.idempotent, false);
    assert.equal(p1.nextStep, 'render');
    const p2 = await admin.profile('a-flow', profileInput);
    assert.equal(p2.ok, true);
    assert.equal(p2.idempotent, true);
    assert.equal(p2.state, 'PROFILED');

    const renderInput = { freeText: '她喜欢下雨天', model: 'fake', promptVersion: 'test/v1' };
    const r1 = await admin.render('a-flow', renderInput);
    assert.equal(r1.ok, true);
    assert.equal(r1.state, 'RENDERED');
    assert.equal(r1.items.length, 2);
    assert.equal(r1.cached, false);
    const r2 = await admin.render('a-flow', renderInput);
    assert.equal(r2.ok, true);
    assert.equal(r2.idempotent, true);
    assert.equal(r2.cached, true);
    assert.equal(r2.items.length, 2);

    const rc = await admin.renderConfirm('a-flow', {});
    assert.equal(rc.ok, true);
    assert.equal(rc.state, 'RENDER_CONFIRMED');
    assert.equal(rc.writtenIds.length, 2);
    const rc2 = await admin.renderConfirm('a-flow', {});
    assert.equal(rc2.ok, true);
    assert.equal(rc2.idempotent, true);

    const archiveInput = sampleArchiveInput();
    const a1 = await admin.archive('a-flow', archiveInput);
    assert.equal(a1.ok, true);
    assert.equal(a1.state, 'ARCHIVED');
    const a2 = await admin.archive('a-flow', archiveInput);
    assert.equal(a2.ok, true);
    assert.equal(a2.idempotent, true);

    const c1 = await admin.compile('a-flow', {});
    assert.equal(c1.ok, true);
    assert.equal(c1.state, 'COMPILED');
    assert.match(c1.fingerprint, /^sha256:[0-9a-f]{64}$/);
    const c2 = await admin.compile('a-flow', {});
    assert.equal(c2.ok, true);
    assert.equal(c2.idempotent, true);
    assert.equal(c2.fingerprint, c1.fingerprint);

    const confirm = await admin.confirm('a-flow');
    assert.equal(confirm.ok, true, JSON.stringify(confirm));
    assert.equal(confirm.step, 'confirm');
    assert.equal(confirm.status, 'ready');
    assert.equal(confirm.ready, true);
    assert.equal(confirm.frozen, false);
    assert.equal(confirm.workspaceCreated, true);
    assert.equal(confirm.sessionCreated, true);
    assert.equal(confirm.bindingCreated, true);
    assert.ok(confirm.workspaceId);
    assert.ok(confirm.sessionId);
    assert.equal(confirm.navigation.archiveId, 'a-flow');
    assert.equal(confirm.navigation.workspaceId, confirm.workspaceId);
    assert.equal(confirm.navigation.sessionId, confirm.sessionId);
    assert.equal(confirm.navigation.cwd, store.workspacePathOf('a-flow'));
    assert.equal(confirm.navigation.preset, 'xinyun-role');
    assert.equal(confirm.confirm.state, 'SEALED');

    assert.equal(host.calls.workspaceCreate.length, 1);
    assert.equal(host.calls.sessionCreate.length, 1);
    assert.equal(host.calls.sessionCreate[0].workspaceId, confirm.workspaceId);
    assert.equal('cwd' in host.calls.sessionCreate[0], false, '已有 workspaceId 时不得同时传 cwd');
    assert.equal(host.calls.sessionCreate[0].agentPreset, 'xinyun-role');
    const bindingPath = xinyunPaths(store.runtimeDirOf('a-flow')).sessionBindingPath;
    const bindingBytes = readFileSync(bindingPath, 'utf8');

    // 重复 confirm：幂等，不重复建 workspace/会话，绑定文件字节不变。
    const again = await admin.confirm('a-flow');
    assert.equal(again.ok, true);
    assert.equal(again.status, 'ready');
    assert.equal(again.sessionId, confirm.sessionId);
    assert.equal(again.workspaceId, confirm.workspaceId);
    assert.equal(again.workspaceCreated, false);
    assert.equal(again.sessionCreated, false);
    assert.equal(again.reusedExistingBinding, true);
    assert.equal(again.confirm.alreadyConfirmed, true);
    assert.equal(host.calls.workspaceCreate.length, 1);
    assert.equal(host.calls.sessionCreate.length, 1);
    assert.equal(readFileSync(bindingPath, 'utf8'), bindingBytes);

    // step 通用入口也能走 confirm。
    const viaStep = await admin.step('a-flow', 'confirm', {});
    assert.equal(viaStep.ok, true);
    assert.equal(viaStep.sessionId, confirm.sessionId);

    // 未封存档案调用 confirm 走自动确认+provision 也可工作。
    const created2 = await admin.createArchive({ id: 'a-direct', name: '直接确认' });
    assert.equal(created2.ok, true);
    const directFlow = await adminRunThrough(admin, 'a-direct', 'compile');
    assert.equal(directFlow.compile.ok, true);
    const direct = await admin.confirm('a-direct', { atEpochSeconds: 1790000500 });
    assert.equal(direct.ok, true);
    assert.equal(direct.status, 'ready');
    assert.ok(direct.navigation.sessionId);
  } finally {
    t.cleanup();
  }
});

test('M3-UI1 失败可见可重试：会话/workspace 失败重试不重复建，非法步骤失败不改坏状态', async () => {
  const { t, store, host, admin } = setup('xinyun-admin-retry-');
  try {
    // 1) 会话创建失败：pending 已预占，重试复用同 sessionId，workspace 不重复建。
    await admin.createArchive({ id: 'a-retry-session', name: '会话失败' });
    await adminRunThrough(admin, 'a-retry-session', 'compile');
    host.fail.sessionCreateBefore = true;

    const failed = await admin.confirm('a-retry-session');
    assert.equal(failed.ok, false);
    assert.equal(failed.step, 'confirm');
    assert.equal(failed.status, 'failed');
    assert.equal(failed.code, 'SESSION_CREATE_FAILED');
    assert.equal(failed.retryable, true);
    assert.equal(failed.phase, 'session');
    assert.equal(failed.navigation, null);
    assert.equal(failed.lastError.code, 'SESSION_CREATE_FAILED');
    assert.equal(host.calls.workspaceCreate.length, 1);
    assert.equal(host.calls.sessionCreate.length, 1);
    assert.equal(host.sessions.size, 0);
    const manifestMid = store.readManifest('a-retry-session');
    const pendingId = manifestMid.workspace.pendingSessionId;
    assert.match(pendingId, /^session-xinyun-/);
    assert.equal(manifestMid.workspace.primarySessionId, null);

    const retried = await admin.confirm('a-retry-session');
    assert.equal(retried.ok, true);
    assert.equal(retried.status, 'ready');
    assert.equal(retried.sessionId, pendingId);
    assert.equal(retried.sessionCreated, true);
    assert.equal(retried.attempts, 2);
    assert.equal(host.calls.workspaceCreate.length, 1, 'workspace 复用不重复建');
    assert.equal(host.calls.sessionCreate.length, 2);
    assert.equal(host.sessions.size, 1, '最终只有一个会话');
    assert.equal(store.readManifest('a-retry-session').workspace.pendingSessionId, null);
    assert.equal(readJson(xinyunPaths(store.runtimeDirOf('a-retry-session')).sessionBindingPath).activeSessionId, pendingId);

    // 2) workspace 创建失败：重试成功后也只创建一个 workspace/会话。
    await admin.createArchive({ id: 'a-retry-ws', name: '工作区失败' });
    await adminRunThrough(admin, 'a-retry-ws', 'compile');
    host.fail.workspaceCreate = true;
    const wsFailed = await admin.confirm('a-retry-ws');
    assert.equal(wsFailed.ok, false);
    assert.equal(wsFailed.code, 'WORKSPACE_CREATE_FAILED');
    assert.equal(wsFailed.retryable, true);
    assert.equal(wsFailed.phase, 'workspace');
    assert.equal(host.workspaces.size, 1, '此前只有 a-retry-session 的 workspace');

    const wsRetried = await admin.confirm('a-retry-ws');
    assert.equal(wsRetried.ok, true);
    assert.equal(wsRetried.status, 'ready');
    assert.equal(host.workspaces.size, 2);
    assert.equal(host.sessions.size, 2);

    // 3) 非法步骤输入失败可见、可重试，不留下错误 step 完成状态。
    await admin.createArchive({ id: 'a-bad-step', name: '步骤失败' });
    await adminRunThrough(admin, 'a-bad-step', 'renderConfirm');
    const bad = await admin.archive('a-bad-step', { archive: { blocks: {} }, draft: { classId: '', preset: {} } });
    assert.equal(bad.ok, false);
    assert.equal(bad.step, 'archive');
    assert.equal(bad.code, 'ARCHIVE_INVALID');
    assert.equal(bad.retryable, false);
    assert.equal(bad.lastError.code, 'ARCHIVE_INVALID');
    assert.equal(bad.state, 'RENDER_CONFIRMED');
    assert.equal(store.readManifest('a-bad-step').state.sealed, false);

    const good = await admin.archive('a-bad-step', sampleArchiveInput());
    assert.equal(good.ok, true);
    assert.equal(good.state, 'ARCHIVED');
  } finally {
    t.cleanup();
  }
});

test('M3-UI1b 编辑能力不再阻塞：getEditable 回填 + 不支持字段显式拒绝且不写盘；未封存走六步', async () => {
  const { t, store, host, admin } = setup('xinyun-admin-edit-');
  try {
    await admin.createArchive({ id: 'a-edit-new', name: '草稿档' });
    const editableDraft = await admin.getEditable('a-edit-new');
    assert.equal(editableDraft.ok, true);
    assert.equal(editableDraft.sealed, false);
    assert.equal(editableDraft.editSupported, false);
    assert.equal(editableDraft.editableViaSixStep, true);
    const beginUnsealed = await admin.beginEdit('a-edit-new');
    assert.equal(beginUnsealed.ok, false);
    assert.equal(beginUnsealed.code, 'EDIT_REQUIRES_SEALED');

    const ready = await makeReadyArchive(admin, 'a-edit', '小云');
    const paths = xinyunPaths(store.runtimeDirOf('a-edit'));
    const manifestBefore = readFileSync(paths.manifestPath, 'utf8');
    const bindingBefore = readFileSync(paths.sessionBindingPath, 'utf8');
    const snapshotBefore = readFileSync(paths.snapshotPath, 'utf8');
    const hostCallsBefore = {
      workspaceCreate: host.calls.workspaceCreate.length,
      sessionCreate: host.calls.sessionCreate.length,
      archiveSession: host.calls.archiveSession.length,
      deleteWorkspace: host.calls.deleteWorkspace.length,
    };

    const editable = await admin.getEditable('a-edit');
    assert.equal(editable.ok, true);
    assert.equal(editable.sealed, true);
    assert.equal(editable.editSupported, false);
    assert.equal(editable.supported, false);
    assert.equal(editable.blocked.code, 'ARCHIVE_SEALED_IMMUTABLE');
    assert.deepEqual(editable.supportedFields, []);
    assert.equal(editable.unsupportedFields.includes('world'), true);
    assert.equal(editable.draft, null);
    assert.deepEqual(editable.current.deadArchive.fields.name, '小云');
    assert.equal(editable.current.deadArchive.persona, '名字：小云\n自称：我\n她的生日：2006-03-04');
    assert.equal(editable.current.archive.blocks.trait, '温柔而坚定');
    assert.equal(editable.current.renderItems.length, 2);
    assert.equal(editable.workspaceId, ready.workspaceId);
    assert.equal(editable.primarySessionId, ready.sessionId);
    assert.equal(editable.binding.activeSessionId, ready.sessionId);

    // 不支持字段（name/world/初始记忆）显式拒绝且不改盘。
    const applied = await admin.applyEdit('a-edit', { name: '改名' });
    assert.equal(applied.ok, false);
    assert.equal(applied.code, 'EDIT_FIELD_UNSUPPORTED');
    assert.equal(applied.retryable, false);
    assert.equal(applied.lastError.detail.unsupportedFields.includes('name'), true);
    assert.equal(applied.preserved.workspaceId, ready.workspaceId);
    assert.equal(applied.preserved.primarySessionId, ready.sessionId);
    assert.equal(applied.preserved.binding.activeSessionId, ready.sessionId);

    // 已封存档案直接走六步也拒绝，印证编辑走独立草稿事务；所有文件/宿主状态不变。
    const sealedProfile = await admin.profile('a-edit', { axes: { S1: 10 } });
    assert.equal(sealedProfile.ok, false);
    assert.equal(sealedProfile.code, 'ARCHIVE_SEALED_CONFLICT');
    assert.equal(sealedProfile.retryable, false);

    assert.equal(readFileSync(paths.manifestPath, 'utf8'), manifestBefore);
    assert.equal(readFileSync(paths.sessionBindingPath, 'utf8'), bindingBefore);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBefore);
    assert.equal(host.calls.workspaceCreate.length, hostCallsBefore.workspaceCreate);
    assert.equal(host.calls.sessionCreate.length, hostCallsBefore.sessionCreate);
    assert.equal(host.calls.archiveSession.length, hostCallsBefore.archiveSession);
    assert.equal(host.calls.deleteWorkspace.length, hostCallsBefore.deleteWorkspace);

    const after = await admin.getArchive('a-edit');
    assert.equal(after.status, 'ready');
    assert.equal(after.navigation.sessionId, ready.sessionId);
    assert.equal(after.navigation.workspaceId, ready.workspaceId);
  } finally {
    t.cleanup();
  }
});

test('M3-UI1 删除安全：需显式确认；归档绑定会话/注销 workspace/移入 .trash/移除索引；不误删其它档案', async () => {
  const { t, store, host, admin } = setup('xinyun-admin-delete-');
  try {
    const readyA = await makeReadyArchive(admin, 'a-del', '小云');
    const readyB = await makeReadyArchive(admin, 'b-keep', '小雪');
    const pathsA = xinyunPaths(store.runtimeDirOf('a-del'));
    const pathsB = xinyunPaths(store.runtimeDirOf('b-keep'));
    const bindingBBefore = readFileSync(pathsB.sessionBindingPath, 'utf8');
    const snapshotBBefore = readFileSync(pathsB.snapshotPath, 'utf8');

    // 1) 无确认 / confirm:false / 确认名字不匹配：全部拒绝，不改任何文件，不调宿主。
    const noConfirm = await admin.deleteArchive('a-del');
    assert.equal(noConfirm.ok, false);
    assert.equal(noConfirm.deleted, false);
    assert.equal(noConfirm.code, 'DELETE_CONFIRMATION_REQUIRED');
    const falseConfirm = await admin.deleteArchive('a-del', { confirm: false });
    assert.equal(falseConfirm.ok, false);
    assert.equal(falseConfirm.code, 'DELETE_CONFIRMATION_REQUIRED');
    const wrongName = await admin.deleteArchive('a-del', { confirm: true, confirmName: '不是她' });
    assert.equal(wrongName.ok, false);
    assert.equal(wrongName.code, 'DELETE_CONFIRMATION_MISMATCH');
    assert.equal(existsSync(store.workspacePathOf('a-del')), true);
    assert.equal(store.indexEntry('a-del') !== null, true);
    assert.equal(host.calls.archiveSession.length, 0);
    assert.equal(host.calls.deleteWorkspace.length, 0);
    assert.equal(existsSync(join(t.archivesRoot, '.trash', 'index.json')), false);

    // 2) 显式确认后安全删除 A。
    const deleted = await admin.deleteArchive('a-del', { confirm: true, confirmName: '小云' });
    assert.equal(deleted.ok, true, JSON.stringify(deleted));
    assert.equal(deleted.deleted, true);
    assert.equal(deleted.alreadyDeleted, false);
    assert.equal(deleted.archiveId, 'a-del');
    assert.equal(deleted.workspaceId, readyA.workspaceId);
    assert.equal(deleted.primarySessionId, readyA.sessionId);
    assert.equal(deleted.sessionArchived, true);
    assert.equal(deleted.workspaceDeleted, true);
    assert.match(deleted.trashPath, /[\\/]\.trash[\\/]a-del$/u);
    assert.equal(existsSync(deleted.trashPath), true, '档案目录应保留在 .trash 中');
    assert.equal(existsSync(store.workspacePathOf('a-del')), false, '原档案目录已移走');
    assert.equal(host.archivedSessionIds.has(readyA.sessionId), true);
    assert.equal(host.calls.archiveSession.includes(readyA.sessionId), true);
    assert.equal(host.calls.deleteWorkspace.includes(readyA.workspaceId), true);
    assert.equal(host.workspaces.has(readyA.workspaceId), false, 'workspace 已注销');
    assert.equal(store.indexEntry('a-del'), null, '产品索引已移除');
    assert.equal(store.list().some((item) => item.id === 'a-del'), false);
    assert.equal(existsSync(pathsA.manifestPath), false);
    assert.equal(existsSync(join(deleted.trashPath, 'app', 'runtime', 'xinyun', 'archive-manifest.json')), true, '数据仍在回收站');

    // 回收站台账。
    const trashIndex = readJson(join(t.archivesRoot, '.trash', ARCHIVE_TRASH_INDEX_FILE));
    assert.equal(trashIndex.schema, ARCHIVE_TRASH_SCHEMA);
    const trashItem = trashIndex.items.find((item) => item.id === 'a-del');
    assert.equal(trashItem.cleanupDone, true);
    assert.equal(trashItem.sessionArchived, true);
    assert.equal(trashItem.workspaceDeleted, true);
    assert.equal(trashItem.trashPath, deleted.trashPath);
    const trashList = await admin.listTrash();
    assert.equal(trashList.length, 1);
    assert.equal(trashList[0].id, 'a-del');
    assert.equal(trashList[0].cleanupDone, true);

    // 档案 B 完全不受影响。
    assert.equal(existsSync(store.workspacePathOf('b-keep')), true);
    assert.equal(store.indexEntry('b-keep') !== null, true);
    assert.equal(readFileSync(pathsB.sessionBindingPath, 'utf8'), bindingBBefore);
    assert.equal(readFileSync(pathsB.snapshotPath, 'utf8'), snapshotBBefore);
    assert.equal(host.workspaces.has(readyB.workspaceId), true);
    assert.equal(host.sessions.has(readyB.sessionId), true);
    assert.equal(host.calls.archiveSession.length, 1);
    assert.equal(host.calls.deleteWorkspace.length, 1);

    const listAfter = await admin.listArchives();
    assert.deepEqual(listAfter.map((item) => item.id), ['b-keep']);
    await assert.rejects(() => admin.getArchive('a-del'), (error) => error.code === 'ARCHIVE_NOT_FOUND');

    // 3) 重复删除幂等：返回 alreadyDeleted，不再调宿主、不再改数据。
    const again = await admin.deleteArchive('a-del', { confirm: true });
    assert.equal(again.ok, true);
    assert.equal(again.alreadyDeleted, true);
    assert.equal(again.deleted, false);
    assert.equal(again.trashPath, deleted.trashPath);
    assert.equal(host.calls.archiveSession.length, 1);
    assert.equal(host.calls.deleteWorkspace.length, 1);
    assert.equal(existsSync(deleted.trashPath), true);

    // 写盘只落在 archivesRoot 内，无残留 .tmp。
    for (const rel of listFiles(t.dir)) {
      assert.ok(rel.startsWith('archives/'), `写盘越出 archivesRoot：${rel}`);
      assert.equal(rel.endsWith('.tmp'), false, `残留 .tmp：${rel}`);
    }
  } finally {
    t.cleanup();
  }
});

test('M3-UI1 删除失败回滚可重试：宿主 archiveSession/delete 失败时目录/索引保持原样；缺宿主依赖显式拒绝', async () => {
  const { t, store, machine, host, admin } = setup('xinyun-admin-delete-fail-');
  try {
    // 1) archiveSession 失败：搬移回滚、索引保留、可重试成功。
    const readyC = await makeReadyArchive(admin, 'c-fail-session', '小云');
    host.fail.archiveSessionOnce = true;
    const failedSession = await admin.deleteArchive('c-fail-session', { confirm: true });
    assert.equal(failedSession.ok, false);
    assert.equal(failedSession.deleted, false);
    assert.equal(failedSession.code, 'DELETE_HOST_CLEANUP_FAILED');
    assert.equal(failedSession.retryable, true);
    assert.equal(failedSession.phase, 'session');
    assert.equal(failedSession.rolledBack, true);
    assert.equal(existsSync(store.workspacePathOf('c-fail-session')), true, '失败后目录回到原位');
    assert.equal(store.indexEntry('c-fail-session') !== null, true);
    assert.equal(host.workspaces.has(readyC.workspaceId), true);
    assert.equal(host.calls.deleteWorkspace.length, 0, '会话归档失败不得继续删 workspace');
    assert.equal((await admin.listTrash()).some((item) => item.id === 'c-fail-session'), false, '回滚后清理 pending 台账');

    const retriedSession = await admin.deleteArchive('c-fail-session', { confirm: true });
    assert.equal(retriedSession.ok, true);
    assert.equal(retriedSession.deleted, true);
    assert.equal(retriedSession.sessionArchived, true);
    assert.equal(retriedSession.workspaceDeleted, true);
    assert.equal(store.indexEntry('c-fail-session'), null);
    assert.equal(host.workspaces.has(readyC.workspaceId), false);

    // 2) workspace delete 失败：同样回滚目录/索引；重试成功。
    const readyD = await makeReadyArchive(admin, 'd-fail-ws', '小雪');
    host.fail.deleteWorkspaceOnce = true;
    const failedWs = await admin.deleteArchive('d-fail-ws', { confirm: true });
    assert.equal(failedWs.ok, false);
    assert.equal(failedWs.deleted, false);
    assert.equal(failedWs.code, 'DELETE_HOST_CLEANUP_FAILED');
    assert.equal(failedWs.retryable, true);
    assert.equal(failedWs.phase, 'workspace');
    assert.equal(failedWs.rolledBack, true);
    assert.equal(existsSync(store.workspacePathOf('d-fail-ws')), true);
    assert.equal(store.indexEntry('d-fail-ws') !== null, true);
    assert.equal(host.workspaces.has(readyD.workspaceId), true);

    const retriedWs = await admin.deleteArchive('d-fail-ws', { confirm: true });
    assert.equal(retriedWs.ok, true);
    assert.equal(retriedWs.deleted, true);
    assert.equal(retriedWs.sessionArchived, true);
    assert.equal(retriedWs.workspaceDeleted, true);
    assert.equal(host.workspaces.has(readyD.workspaceId), false);
    assert.equal(host.archivedSessionIds.has(readyD.sessionId), true);
    assert.equal(store.indexEntry('d-fail-ws'), null);

    // 3) 已 provisioning 档案缺宿主依赖：显式拒绝，目录/索引/宿主均不动。
    const readyE = await makeReadyArchive(admin, 'e-no-deps', '无依赖');
    const adminNoHost = createArchiveAdmin({
      store,
      machine,
      onboarding: admin.onboarding,
      workspaceRegistry: null,
      sessionController: null,
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const callsBefore = {
      archiveSession: host.calls.archiveSession.length,
      deleteWorkspace: host.calls.deleteWorkspace.length,
    };
    const noDeps = await adminNoHost.deleteArchive('e-no-deps', { confirm: true });
    assert.equal(noDeps.ok, false);
    assert.equal(noDeps.code, 'DELETE_HOST_DEPS_MISSING');
    assert.equal(noDeps.retryable, false);
    assert.equal(noDeps.deleted, false);
    assert.equal(existsSync(store.workspacePathOf('e-no-deps')), true);
    assert.equal(store.indexEntry('e-no-deps') !== null, true);
    assert.equal(host.workspaces.has(readyE.workspaceId), true);
    assert.equal(host.calls.archiveSession.length, callsBefore.archiveSession);
    assert.equal(host.calls.deleteWorkspace.length, callsBefore.deleteWorkspace);

    // 4) 未 provisioning 的空档案无需宿主依赖即可安全删除（只搬 .trash + 移索引）。
    await adminNoHost.createArchive({ id: 'f-no-deps', name: '空档' });
    const delEmpty = await adminNoHost.deleteArchive('f-no-deps', { confirm: true });
    assert.equal(delEmpty.ok, true);
    assert.equal(delEmpty.deleted, true);
    assert.equal(delEmpty.sessionArchived, false);
    assert.equal(delEmpty.workspaceDeleted, false);
    assert.equal(existsSync(delEmpty.trashPath), true);
    assert.equal(store.indexEntry('f-no-deps'), null);
    assert.equal(existsSync(store.workspacePathOf('f-no-deps')), false);
    assert.equal(host.calls.archiveSession.length, callsBefore.archiveSession);
    assert.equal(host.calls.deleteWorkspace.length, callsBefore.deleteWorkspace);
  } finally {
    t.cleanup();
  }
});

function setupShared(prefix = 'xinyun-admin-shared-') {
  const t = tempRoot(prefix);
  const workspaceRoot = join(t.dir, 'shared-workspace');
  const store = makeStore(t.archivesRoot, { workspaceRoot });
  const { machine } = makeMachine(store);
  const host = makeFakeHost();
  const admin = createArchiveAdmin({
    store,
    machine,
    workspaceRegistry: host.workspaceRegistry,
    sessionController: host.sessionController,
    clock: () => 1790000000,
    nowIso: () => '2026-12-15T00:00:00.000Z',
  });
  return { t, workspaceRoot, store, machine, host, admin };
}

test('RULECHANGE 共享工作区删除：只归档该档案会话，绝不删共享 workspace；多档案/其它档案不受影响', async () => {
  const { t, workspaceRoot, store, host, admin } = setupShared('xinyun-admin-shared-del-');
  try {
    const readyA = await makeReadyArchive(admin, 'a-shared', '小云');
    const readyB = await makeReadyArchive(admin, 'b-shared', '小雪');
    assert.equal(readyA.workspaceId, readyB.workspaceId, '共享模式所有档案同一 workspaceId');
    const sharedWorkspaceId = readyA.workspaceId;
    assert.equal(host.workspaces.has(sharedWorkspaceId), true);

    // 删除 A：只归档 A 的会话，不调用 deleteWorkspace；共享 workspace 及其它档案完好。
    const delA = await admin.deleteArchive('a-shared', { confirm: true, confirmName: '小云' });
    assert.equal(delA.ok, true, JSON.stringify(delA));
    assert.equal(delA.deleted, true);
    assert.equal(delA.sessionArchived, true);
    assert.equal(delA.workspaceDeleted, false);
    assert.equal(delA.workspaceRetained, true);
    assert.equal(delA.workspaceShared, true);
    assert.equal(host.calls.archiveSession.includes(readyA.sessionId), true);
    assert.equal(host.calls.deleteWorkspace.length, 0, '共享模式绝不得调用 deleteWorkspace');
    assert.equal(host.workspaces.has(sharedWorkspaceId), true, '共享 workspace 仍在');
    assert.equal(host.sessions.has(readyB.sessionId), true, '其它档案会话不受影响');
    assert.equal(host.archivedSessionIds.has(readyB.sessionId), false);
    assert.equal(existsSync(store.workspacePathOf('b-shared')), true, '其它档案目录仍在');
    assert.equal(store.indexEntry('b-shared') !== null, true);
    assert.equal(existsSync(join(workspaceRoot, 'b-shared')), true);
    assert.equal(existsSync(join(workspaceRoot, 'a-shared')), false, '仅移走该档案子目录');
    assert.equal(existsSync(delA.trashPath), true);
    const trashItemA = (await admin.listTrash()).find((item) => item.id === 'a-shared');
    assert.equal(trashItemA.cleanupDone, true);
    assert.equal(trashItemA.workspaceDeleted, false);
    assert.equal(trashItemA.workspaceRetained, true);

    // 继续删除 B：共享 workspace 依然保留，deleteWorkspace 始终为 0。
    const delB = await admin.deleteArchive('b-shared', { confirm: true });
    assert.equal(delB.ok, true, JSON.stringify(delB));
    assert.equal(delB.sessionArchived, true);
    assert.equal(delB.workspaceDeleted, false);
    assert.equal(delB.workspaceRetained, true);
    assert.equal(host.calls.archiveSession.includes(readyB.sessionId), true);
    assert.equal(host.calls.deleteWorkspace.length, 0);
    assert.equal(host.calls.archiveSession.length, 2);
    assert.equal(host.workspaces.has(sharedWorkspaceId), true, '多档案删除后共享 workspace 仍在');
    assert.equal(existsSync(workspaceRoot), true);
    assert.deepEqual((await admin.listArchives()).map((item) => item.id), []);
  } finally {
    t.cleanup();
  }
});

test('RULECHANGE 共享工作区删除：缺 deleteWorkspace 依赖不失败；旧 pending 续跑跳过 workspace 删除', async () => {
  const { t, workspaceRoot, store, machine, host, admin } = setupShared('xinyun-admin-shared-resume-');
  try {
    const readyA = await makeReadyArchive(admin, 'a-pending', '小云');
    const sharedWorkspaceId = readyA.workspaceId;

    // 1) 缺 deleteWorkspace 依赖（workspaceRegistry 只有 archiveSession）：共享模式仍可安全删除。
    const adminNoDelete = createArchiveAdmin({
      store,
      machine,
      workspaceRegistry: { archiveSession: (sessionId) => host.workspaceRegistry.archiveSession(sessionId) },
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const delNoDelete = await adminNoDelete.deleteArchive('a-pending', { confirm: true });
    assert.equal(delNoDelete.ok, true, JSON.stringify(delNoDelete));
    assert.equal(delNoDelete.sessionArchived, true);
    assert.equal(delNoDelete.workspaceDeleted, false);
    assert.equal(delNoDelete.workspaceRetained, true);
    assert.equal(host.calls.deleteWorkspace.length, 0);
    assert.equal(host.workspaces.has(sharedWorkspaceId), true);

    // 2) 旧回收站 pending 条目（workspaceId=共享 workspaceId、无 retained 标记、cleanupDone:false）续跑。
    const readyB = await makeReadyArchive(admin, 'b-pending', '小雪');
    const originalPath = store.workspacePathOf('b-pending');
    const trashPath = join(t.archivesRoot, '.trash', 'b-pending');
    mkdirSync(join(t.archivesRoot, '.trash'), { recursive: true });
    renameSync(originalPath, trashPath);
    writeFileSync(join(t.archivesRoot, '.trash', ARCHIVE_TRASH_INDEX_FILE), `${JSON.stringify({
      schema: ARCHIVE_TRASH_SCHEMA,
      revision: 1,
      items: [{
        id: 'b-pending',
        archiveId: 'b-pending',
        name: '小雪',
        workspaceId: sharedWorkspaceId,
        primarySessionId: readyB.sessionId,
        workspacePath: originalPath,
        originalPath,
        trashPath,
        trashName: 'b-pending',
        deletedAtEpochSeconds: 1790000000,
        deletedAt: '2026-12-15T00:00:00.000Z',
        cleanupDone: false,
        sessionArchived: false,
        workspaceDeleted: false,
      }],
    }, null, 2)}\n`, 'utf8');

    const resumed = await admin.deleteArchive('b-pending', { confirm: true });
    assert.equal(resumed.ok, true, JSON.stringify(resumed));
    assert.equal(resumed.resumed, true);
    assert.equal(resumed.sessionArchived, true);
    assert.equal(resumed.workspaceDeleted, false);
    assert.equal(resumed.workspaceRetained, true);
    assert.equal(host.calls.archiveSession.includes(readyB.sessionId), true);
    assert.equal(host.calls.deleteWorkspace.length, 0, '续跑不得调用 deleteWorkspace');
    assert.equal(host.workspaces.has(sharedWorkspaceId), true, '共享 workspace 仍在');
    assert.equal(existsSync(workspaceRoot), true);
    assert.equal(store.indexEntry('b-pending'), null);
    const resumedItem = (await admin.listTrash()).find((item) => item.id === 'b-pending');
    assert.equal(resumedItem.cleanupDone, true);
    assert.equal(resumedItem.workspaceDeleted, false);
    assert.equal(resumedItem.workspaceRetained, true);
  } finally {
    t.cleanup();
  }
});

test('旧回收站台账 archive-trash/v1 兼容：读取/认领目录/保留额外字段/listTrash；删除新档案升级写回且保留旧条目', async () => {
  const { t, store, admin } = setup('xinyun-admin-trash-legacy-');
  try {
    const readyNew = await makeReadyArchive(admin, 'a-new-del', '新档案');
    const legacyIndexPath = join(t.archivesRoot, '.trash', ARCHIVE_TRASH_INDEX_FILE);
    const legacyDir = join(t.archivesRoot, '.trash', 'a-mxkaytk1mh19');
    mkdirSync(legacyDir, { recursive: true });
    writeFileSync(legacyIndexPath, `${JSON.stringify({
      schema: 'archive-trash/v1',
      items: [
        { id: 'a-mxkaytk1mh19', name: '', deletedAtEpochSeconds: 1797073174, legacyExtra: 'keep-me' },
        { id: 'a-missing-dir', name: '旧无目录', deletedAtEpochSeconds: 1797073000 },
      ],
    }, null, 2)}\n`, 'utf8');

    const listed = await admin.listTrash();
    assert.equal(listed.length, 2, '不得丢弃旧条目');
    assert.equal(listed[0].id, 'a-mxkaytk1mh19');
    assert.equal(listed[0].trashPath, legacyDir, '旧条目对应 .trash/<id> 存在则认领');
    assert.equal(listed[0].originalPath, null);
    assert.equal(listed[0].workspaceId, null);
    assert.equal(listed[0].cleanupDone, false);
    assert.equal(listed[0].deletedAtEpochSeconds, 1797073174);
    assert.equal(listed[1].id, 'a-missing-dir');
    assert.equal(listed[1].trashPath, null, '目录不存在不伪造路径');

    const deleted = await admin.deleteArchive('a-new-del', { confirm: true });
    assert.equal(deleted.ok, true, JSON.stringify(deleted));
    assert.equal(deleted.deleted, true);
    assert.equal(existsSync(deleted.trashPath), true);
    assert.equal(store.indexEntry('a-new-del'), null);

    const written = readJson(legacyIndexPath);
    assert.equal(written.schema, ARCHIVE_TRASH_SCHEMA, '写回升级为新 schema');
    assert.equal(written.revision, 2, 'pending + done 两次写回各 bump 一次');
    assert.equal(written.items.length, 3, '删除新档案后旧条目全部保留');
    const old = written.items.find((item) => item.id === 'a-mxkaytk1mh19');
    assert.equal(old.legacyExtra, 'keep-me', '旧条目额外字段保留');
    assert.equal(old.trashPath, legacyDir);
    assert.equal(old.deletedAtEpochSeconds, 1797073174);
    assert.equal(old.cleanupDone, false);
    assert.equal(written.items.some((item) => item.id === 'a-missing-dir'), true);
    const fresh = written.items.find((item) => item.id === 'a-new-del');
    assert.equal(fresh.cleanupDone, true);
    assert.equal(fresh.trashPath, deleted.trashPath);

    const after = await admin.listTrash();
    assert.equal(after.length, 3);
    assert.equal(after.some((item) => item.id === 'a-new-del' && item.cleanupDone === true), true);
    assert.equal(after.some((item) => item.id === 'a-mxkaytk1mh19'), true);
  } finally {
    t.cleanup();
  }
});

test('回收站台账坏文件/未知 schema/旧格式损坏条目仍 fail-closed', async () => {
  const { t, admin } = setup('xinyun-admin-trash-bad-');
  try {
    const legacyIndexPath = join(t.archivesRoot, '.trash', ARCHIVE_TRASH_INDEX_FILE);
    mkdirSync(join(t.archivesRoot, '.trash'), { recursive: true });

    writeFileSync(legacyIndexPath, '{bad-json', 'utf8');
    await assert.rejects(() => admin.listTrash(), (error) => error.code === 'FILE_CORRUPT');

    writeFileSync(legacyIndexPath, `${JSON.stringify({ schema: 'unknown-trash/v9', items: [] })}\n`, 'utf8');
    await assert.rejects(() => admin.listTrash(), (error) => error.code === 'FILE_CORRUPT');

    writeFileSync(legacyIndexPath, `${JSON.stringify({ schema: 'archive-trash/v1', items: 'not-array' })}\n`, 'utf8');
    await assert.rejects(() => admin.listTrash(), (error) => error.code === 'FILE_CORRUPT');

    writeFileSync(legacyIndexPath, `${JSON.stringify({ schema: 'archive-trash/v1', items: [{ name: '无 id' }] })}\n`, 'utf8');
    await assert.rejects(() => admin.listTrash(), (error) => error.code === 'FILE_CORRUPT');
  } finally {
    t.cleanup();
  }
});

test('M3-UI1 纯函数 HTTP handler 层：路由表与 dispatch 形状（不猜 webServer.register）', async () => {
  const { t, host, admin } = setup('xinyun-admin-http-');
  try {
    assert.equal(ARCHIVE_ADMIN_ROUTES.some((route) => route.method === 'GET' && route.path === '/xinyun/archives'), true);
    assert.equal(ARCHIVE_ADMIN_ROUTES.some((route) => route.method === 'DELETE' && route.path === '/xinyun/archives/:id'), true);
    const http = createArchiveAdminHttp(admin);
    const dispatch = (method, path, body) => dispatchArchiveAdminRequest(http.handlers, { method, path, body });

    const created = await dispatch('POST', '/xinyun/archives', { id: 'h-1', name: '接口档' });
    assert.equal(created.status, 201);
    assert.equal(created.body.ok, true);
    assert.equal(created.body.archiveId, 'h-1');

    const list = await dispatch('GET', '/xinyun/archives');
    assert.equal(list.status, 200);
    assert.equal(list.body.ok, true);
    assert.equal(list.body.archives.length, 1);

    const got = await dispatch('GET', '/xinyun/archives/h-1');
    assert.equal(got.status, 200);
    assert.equal(got.body.archive.id, 'h-1');

    const missing = await dispatch('GET', '/xinyun/archives/nope');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, 'ARCHIVE_NOT_FOUND');

    const editable = await dispatch('GET', '/xinyun/archives/h-1/editable');
    assert.equal(editable.status, 200);
    assert.equal(editable.body.editable.editSupported, false);

    const edit = await dispatch('POST', '/xinyun/archives/h-1/edit', { name: '改名' });
    assert.equal(edit.status, 403);
    assert.equal(edit.body.code, 'ARCHIVE_SEALED_IMMUTABLE');

    const profile = await dispatch('POST', '/xinyun/archives/h-1/steps/profile', {
      axes: { S1: 20, S2: -10 }, result: { classId: 'RLRLRLRL' },
    });
    assert.equal(profile.status, 200);
    assert.equal(profile.body.ok, true);
    assert.equal(profile.body.state, 'PROFILED');

    const deleteNoConfirm = await dispatch('DELETE', '/xinyun/archives/h-1', {});
    assert.equal(deleteNoConfirm.status, 400);
    assert.equal(deleteNoConfirm.body.code, 'DELETE_CONFIRMATION_REQUIRED');

    const deleted = await dispatch('DELETE', '/xinyun/archives/h-1', { confirm: true, confirmName: '接口档' });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.ok, true);
    assert.equal(deleted.body.deleted, true);

    const trash = await dispatch('GET', '/xinyun/trash');
    assert.equal(trash.status, 200);
    assert.equal(trash.body.items.length, 1);
    assert.equal(trash.body.items[0].id, 'h-1');

    const wrongMethod = await dispatch('POST', '/xinyun/archives/h-1/editable', {});
    assert.equal(wrongMethod.status, 405);

    const unknown = await dispatch('GET', '/nope');
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.code, 'ROUTE_NOT_FOUND');

    assert.equal(host.calls.workspaceCreate.length, 0);
    assert.equal(host.calls.sessionCreate.length, 0);
  } finally {
    t.cleanup();
  }
});

test('admin world-sleep/world-wake 默认自然并写 C 样本；显式 forced/woken 不写样本', async () => {
  const { t, store, machine, admin } = setup('xinyun-admin-world-sleep-');
  try {
    const archive = store.create({ name: '节气' });
    await runThrough(machine, archive.archiveId, 'confirm');
    const file = join(archive.runtimeDir, 'xinyun', 'sleep-wake.json');
    const sleep = await admin.recordWorldSleepEvent(archive.archiveId, { at: 1790000100 });
    assert.equal(sleep.ok, true);
    assert.equal(sleep.state.phase, 'asleep');
    assert.equal(sleep.state.sleepOnset, 'natural');
    assert.equal(sleep.state.circadian.sampleCount, 1);
    assert.equal(readJson(file).circadian.sampleCount, 1);

    const wake = await admin.recordWorldWakeEvent(archive.archiveId, { at: 1790000200 });
    assert.equal(wake.ok, true);
    assert.equal(wake.woke, true);
    assert.equal(wake.state.wakeKind, 'natural');
    assert.equal(wake.state.circadian.sampleCount, 2);

    const forced = await admin.recordWorldSleepEvent(archive.archiveId, { at: 1790000300, sleepOnset: 'forced' });
    assert.equal(forced.ok, true);
    assert.equal(forced.state.sleepOnset, 'forced');
    assert.equal(forced.state.circadian.sampleCount, 2);

    const woken = await admin.recordWorldWakeEvent(archive.archiveId, { at: 1790000400, wakeKind: 'woken' });
    assert.equal(woken.ok, true);
    assert.equal(woken.state.wakeKind, 'woken');
    assert.equal(woken.state.circadian.sampleCount, 2);
  } finally {
    t.cleanup();
  }
});
