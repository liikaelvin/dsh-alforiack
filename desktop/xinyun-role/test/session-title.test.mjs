import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { createArchiveAdmin } from '../lib/archive-admin.js';
import { createLoopBridge } from '../lib/loop-bridge.js';
import { createOnboardingProvisioner } from '../lib/onboarding.js';
import { executeArchiveSelfEdit } from '../lib/self-edit-store.js';
import { SessionTitleSync, normalizeSessionTitle, SESSION_TITLE_MAX_CHARS } from '../lib/session-title.js';
import { resolveEffectiveRoleName } from '../lib/archive-view.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { readBinding } from '../lib/session-binding.js';
import { HUMAN_AXIS_IDS } from '../lib/human-init.js';
import { tempRoot, makeStore, makeMachine, runThrough, dataDir, readJson } from './_fixtures.mjs';

const EDGE_TITLE_HOST = 'rename boom';

function makeTitleHost(options = {}) {
  const live = new Map();
  const titles = new Map();
  const calls = { get: 0, rename: [] };
  let failRename = options.failRename === true;
  const host = {
    live,
    titles,
    calls,
    sessions: {
      get(id) { return live.get(id) ?? null; },
      has(id) { return live.has(id); },
    },
    sessionTitle: {
      get(session) {
        calls.get += 1;
        const id = session?.id;
        if (!live.has(id)) return undefined;
        return {
          title: titles.has(id) ? titles.get(id) : (typeof session.title === 'string' ? session.title : ''),
          source: titles.has(id) ? 'user' : 'auto',
          pinned: titles.has(id),
        };
      },
      rename(session, title) {
        const id = session?.id;
        if (failRename) {
          calls.rename.push({ sessionId: id, title, failed: true });
          throw new Error(EDGE_TITLE_HOST);
        }
        if (!live.has(id)) throw new Error('session is not live');
        calls.rename.push({ sessionId: id, title });
        titles.set(id, title);
        const snapshot = { title, source: 'user', pinned: true };
        if (typeof options.onRename === 'function') options.onRename(id, snapshot);
        return snapshot;
      },
      refresh() { return null; },
    },
    makeLive(id, { title = null } = {}) {
      const session = { id, title, header: { id } };
      live.set(id, session);
      if (title !== null) titles.set(id, title);
      return session;
    },
    setExternalTitle(id, title) { titles.set(id, title); },
    setFailRename(value) { failRename = value === true; },
  };
  return host;
}

function makeCtx(services = {}, hooks = null) {
  const map = new Map(Object.entries(services).filter(([, value]) => value !== null && value !== undefined));
  const listeners = new Map();
  const ctx = {
    get(name) { return map.has(name) ? map.get(name) : null; },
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
      const dispose = execute();
      return () => { if (typeof dispose === 'function') dispose(); };
    },
  };
  if (hooks !== null) {
    hooks.listeners = listeners;
    hooks.ctx = ctx;
    hooks.dispatch = (name, ...args) => {
      for (const listener of [...(listeners.get(name) ?? [])]) listener(...args);
    };
    hooks.emitSerial = async (name, ...args) => {
      for (const listener of [...(listeners.get(name) ?? [])]) await listener(...args);
    };
  }
  return ctx;
}

function makeFakeProvisioningHost(titleHost) {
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
    delete(workspaceId) { workspaces.delete(workspaceId); return { deleted: true, workspaceId }; },
  };
  const sessionController = {
    create(options = {}) {
      if (options.workspaceId && options.cwd) {
        throw new Error('session.create accepts workspaceId or cwd, not both');
      }
      const id = options.sessionId ?? `sess-${sessions.size + 1}`;
      const workspace = options.workspaceId ? workspaces.get(options.workspaceId) : null;
      const record = { id, sessionId: id, workspaceId: options.workspaceId ?? null, cwd: options.cwd ?? workspace?.path ?? null, agentPreset: options.agentPreset ?? null };
      sessions.set(id, record);
      if (titleHost) titleHost.makeLive(id);
      return record;
    },
    get(id) { return sessions.get(id) ?? null; },
    list() { return [...sessions.values()]; },
  };
  return { workspaceRegistry, sessionController, workspaces, sessions };
}

function makeAxes() {
  return Object.fromEntries(HUMAN_AXIS_IDS.map((id, index) => [id, index % 2 === 0 ? 3 : -3]));
}

function makeHuman(overrides = {}) {
  return {
    name: '小云',
    sex: '女',
    age: 17,
    race: { mode: 'system', system: 'arknights', name: '菲林' },
    callTas: ['小云', '云云'],
    user: { name: '阿明', sex: '男', birthday: '2000-05-20', callYou: ['阿明'] },
    taIsWho: ['主人', '朋友'],
    iAmWho: ['女仆'],
    world: { sync: false, mode: 'manual', nature: '山地', culture: '城市' },
    axes: makeAxes(),
    appearance: '银发金瞳',
    habit: '说话很轻',
    memory: '她记得雨天',
    ...overrides,
  };
}

function sampleArchiveInputWithName(name) {
  return {
    archive: {
      blocks: {
        trait: '温柔而坚定',
        identity: `名字：${name}\n生理性别：女`,
        notice_whitelist: ['日常起居', '情绪起伏', '关系变化'],
        address_terms: ['你', '我', '她'],
      },
    },
    draft: {
      classId: 'RLRLRLRL',
      preset: { version: 'test/v1', values: { a: 1 }, pending: [] },
      deadArchive: {
        schema: 'dead-archive/v1',
        persona: `名字：${name}\n自称：我\n她的生日：2006-03-04`,
        fields: {
          name,
          self_claim: '我',
          birthday: '2006-03-04',
          user_name: '',
          user_gender: '',
          user_birth_month: '',
        },
      },
      prose: '她喜欢下雨天',
    },
    deadArchive: {
      schema: 'dead-archive/v1',
      persona: `名字：${name}\n自称：我\n她的生日：2006-03-04`,
      fields: {
        name,
        self_claim: '我',
        birthday: '2006-03-04',
        user_name: '',
        user_gender: '',
        user_birth_month: '',
      },
    },
    identity: { source: 'init/archive blocks.identity', fields: { sex: '女', race: '人类' } },
    personaBlocks: { blocks: { trait: '温柔而坚定' } },
    world: { nature: '内陆平原', civ: '乡镇', description: '', sync: true },
  };
}

async function sealedInTemp(prefix, { name = '小云' } = {}) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name });
  await runThrough(machine, archive.archiveId, 'confirm', sampleArchiveInputWithName(name));
  return { t, store, machine, archive };
}

function makeFakeAgent(session, archivePath) {
  session.header = { id: session.id, cwd: archivePath, agentPreset: 'xinyun-role' };
  const agentCtx = {
    systemPrompt: {
      section() { return () => {}; },
      context() { return () => {}; },
    },
    on() { return () => {}; },
    effect(execute) {
      const dispose = execute();
      return () => { if (typeof dispose === 'function') dispose(); };
    },
  };
  return {
    id: session.id,
    session,
    options: { provider: 'fake-provider', model: 'fake-model', agentPreset: 'xinyun-role' },
    ctx: agentCtx,
  };
}

function callOf(args, tool = 'edit_cognition') {
  return { tool, args };
}

// ── 1) 首次创建绑定会话（onboarding confirm）即设标题；空名「未命名」；幂等不重复写 ──

test('M3-TITLE 首次创建绑定会话：confirm 后 live 会话标题设为角色当前有效名，空名「未命名」，不重复写', async () => {
  const t = tempRoot('xinyun-title-onboard-');
  try {
    const titleHost = makeTitleHost();
    const host = makeFakeProvisioningHost(titleHost);
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const ctx = makeCtx({ sessions: titleHost.sessions, sessionTitle: titleHost.sessionTitle });
    const admin = createArchiveAdmin({
      store,
      machine,
      ctx,
      workspaceRegistry: host.workspaceRegistry,
      sessionController: host.sessionController,
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const created = await admin.createHumanArchive(makeHuman());
    assert.equal(created.ok, true, JSON.stringify(created));
    const sessionId = created.sessionId;
    assert.equal(titleHost.titles.get(sessionId), '小云', '首次创建绑定会话标题=角色当前有效名');
    assert.equal(titleHost.calls.rename.length, 1, 'ensureFirstSession 与 provision 两次同步只写一次（第二次已同名跳过）');
    assert.equal(created.confirm.titleSync?.renamed, false, 'provision 末尾同步读到已等于有效名 ⇒ 跳过');
    assert.equal(created.confirm.titleSync?.reason, 'already-matches');

    // 空名角色：标题回落「未命名」
    const blankTitleHost = makeTitleHost();
    const blankProv = makeFakeProvisioningHost(blankTitleHost);
    const blankAdmin = createArchiveAdmin({
      store,
      machine,
      ctx: makeCtx({ sessions: blankTitleHost.sessions, sessionTitle: blankTitleHost.sessionTitle }),
      workspaceRegistry: blankProv.workspaceRegistry,
      sessionController: blankProv.sessionController,
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const blank = await blankAdmin.createHumanArchive(makeHuman({
      name: '',
      callTas: [],
      race: { mode: '', system: '', name: '', custom: '' },
      appearance: '',
      habit: '',
      memory: '',
      taIsWho: [],
      iAmWho: [],
      user: { name: '', sex: '', birthday: '', callYou: [] },
    }));
    assert.equal(blank.ok, true, JSON.stringify(blank));
    assert.equal(blankTitleHost.titles.get(blank.sessionId), '未命名');

    // 标题规范化：空 ⇒ 未命名；过长按码点截断。
    assert.equal(normalizeSessionTitle(''), '未命名');
    assert.equal(normalizeSessionTitle('  '), '未命名');
    const long = '云'.repeat(SESSION_TITLE_MAX_CHARS + 20);
    assert.equal([...normalizeSessionTitle(long)].length, SESSION_TITLE_MAX_CHARS);
  } finally {
    t.cleanup();
  }
});

// ── 2) agent/created 校正 + 改名跟随 + 删名回落 + 档案编辑改名跟随 ─────────────

test('M3-TITLE 改名跟随：agent/created 校正、权限层改名/删名、档案编辑改名同步 live 会话标题', async () => {
  const { t, store, machine, archive } = await sealedInTemp('xinyun-title-follow-');
  try {
    const id = archive.archiveId;
    const titleHost = makeTitleHost();
    const hooks = {};
    const session = titleHost.makeLive('sess-follow', { title: '旧标题' });
    const ctx = makeCtx({ sessions: titleHost.sessions, sessionTitle: titleHost.sessionTitle }, hooks);
    const { bridge } = createLoopBridge({ ctx, store, dataDir });

    // agent/created 打开已有会话：把标题校正为当前有效名（档案初始名 小云）。
    const agent = makeFakeAgent(session, archive.workspacePath);
    const inspected = await bridge.onAgentCreated({ agent });
    assert.equal(inspected.bound, true);
    assert.equal(titleHost.titles.get('sess-follow'), '小云');
    assert.equal(titleHost.calls.rename.length, 1);

    // 重复同步（外部触发同名）幂等：不重复写。
    await bridge.flushTitleSync('sess-follow');
    hooks.dispatch('session/event', session, { type: 'session/title', seq: 1, data: { title: '小云', source: 'user' } });
    await bridge.flushTitleSync('sess-follow');
    assert.equal(titleHost.calls.rename.length, 1, '标题已等于有效名时不重复写');

    // 角色通过权限层改名（edit_cognition name write）⇒ 立即同步 live 会话标题。
    const renamed = await executeArchiveSelfEdit(store, id, callOf({ type: 'name', action: 'write', text: '蓝安安' }), {
      at: 1790000100, ctx,
    });
    assert.equal(renamed.ok, true, renamed.reason);
    assert.equal(titleHost.titles.get('sess-follow'), '蓝安安');
    assert.equal(titleHost.calls.rename.length, 2);

    // 删除名字（name delete）⇒ 有效名回落档案初始名 小云。
    const cleared = await executeArchiveSelfEdit(store, id, callOf({ type: 'name', action: 'delete' }), {
      at: 1790000101, ctx,
    });
    assert.equal(cleared.ok, true, cleared.reason);
    assert.equal(titleHost.titles.get('sess-follow'), '小云');
    assert.equal(titleHost.calls.rename.length, 3);

    // 用户显式编辑档案改初始名（当前无角色名字覆盖）⇒ 有效名变化并同步标题。
    const admin = createArchiveAdmin({
      store, machine, ctx,
      // 历史编辑事务测试显式打开 opt-in；生产路径/默认值已关闭。
      sealedEditEnabled: true,
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const paths = xinyunPaths(store.runtimeDirOf(id));
    const dead = readJson(paths.deadArchivePath);
    const edited = await admin.applyEdit(id, {
      deadArchive: {
        persona: '名字：小晴\n自称：我\n她的生日：2006-12-15',
        fields: { ...dead.fields, name: '小晴' },
      },
    });
    assert.equal(edited.ok, true, JSON.stringify(edited));
    assert.equal(titleHost.titles.get('sess-follow'), '小晴');
    assert.equal(titleHost.calls.rename.length, 4);
    assert.equal(edited.titleSync?.renamed, true);

    // 有角色名字覆盖时：档案编辑改初始名不改变当前有效名 ⇒ 标题不跟随初始名。
    const renamedAgain = await executeArchiveSelfEdit(store, id, callOf({ type: 'name', action: 'write', text: '安安' }), {
      at: 1790000102, ctx,
    });
    assert.equal(renamedAgain.ok, true, renamedAgain.reason);
    assert.equal(titleHost.titles.get('sess-follow'), '安安');
    const renamesBefore = titleHost.calls.rename.length;
    const dead2 = readJson(paths.deadArchivePath);
    const begun = await admin.beginEdit(id);
    assert.equal(begun.ok, true, JSON.stringify(begun));
    const editedInitialOnly = await admin.applyEdit(id, {
      deadArchive: {
        persona: '名字：小晴二号\n自称：我\n她的生日：2006-12-15',
        fields: { ...dead2.fields, name: '小晴二号' },
      },
    }, { editId: begun.editId });
    assert.equal(editedInitialOnly.ok, true, JSON.stringify(editedInitialOnly));
    assert.equal(titleHost.titles.get('sess-follow'), '安安', '有 name:<新名> 覆盖时有效名不变，标题保持覆盖名');
    assert.equal(titleHost.calls.rename.length, renamesBefore, '有效名未变化时不触发 rename');
    assert.equal(editedInitialOnly.titleSync, undefined);

    // agent/created 重新打开已有绑定会话：标题被外部改成旧名时校正回当前有效名。
    bridge.onAgentDisposed({ agent });
    titleHost.setExternalTitle('sess-follow', '重新打开的旧标题');
    const reopened = await bridge.onAgentCreated({ agent: makeFakeAgent(session, archive.workspacePath) });
    assert.equal(reopened.bound, true);
    assert.equal(titleHost.titles.get('sess-follow'), '安安', '重新打开已有会话校正标题');
    assert.equal(titleHost.calls.rename.length, renamesBefore + 1);

    // 关闭桥清理。
    bridge.dispose();
  } finally {
    t.cleanup();
  }
});

// ── 3) 外部改标题被校正（session/title 事件）+ 防循环（自身 rename 触发事件不再写） ──

test('M3-TITLE 外部改标题被校正：监听 session/event 的 session/title，自身 rename 事件不循环写', async () => {
  const { t, store, archive } = await sealedInTemp('xinyun-title-event-');
  try {
    let bridgeRef = null;
    const hooks = {};
    const titleHost = makeTitleHost({
      onRename(id, snapshot) {
        if (bridgeRef === null) return;
        const st = bridgeRef.sessions.get(id);
        if (!st) return;
        // 模拟 DSH rename 写 session/title 事件（同步回调到 session/event 监听）。
        hooks.dispatch('session/event', st.session, { type: 'session/title', seq: 99, data: { title: snapshot.title, source: 'user' } });
      },
    });
    const session = titleHost.makeLive('sess-event', { title: '自动标题' });
    const ctx = makeCtx({ sessions: titleHost.sessions, sessionTitle: titleHost.sessionTitle }, hooks);
    const { bridge } = createLoopBridge({ ctx, store, dataDir });
    bridgeRef = bridge;

    await bridge.onAgentCreated({ agent: makeFakeAgent(session, archive.workspacePath) });
    // onAgentCreated 返回前已同步；onRename 同步回调把纠正事件排队，待 flush 后不应再有额外 rename。
    await bridge.flushTitleSync('sess-event');
    assert.equal(titleHost.titles.get('sess-event'), '小云');
    assert.equal(titleHost.calls.rename.length, 1, '自身 rename 触发的 session/title 事件读到同名即跳过（防循环）');
    const gapsBefore = bridge.inspect('sess-event').titleSync.gaps.length;

    // 外部把绑定会话标题改成与有效名不一致 ⇒ 事件触发校正回有效名。
    titleHost.setExternalTitle('sess-event', '被外部改成别的名字');
    hooks.dispatch('session/event', session, { type: 'session/title', seq: 100, data: { title: '被外部改成别的名字', source: 'user' } });
    await bridge.flushTitleSync('sess-event');
    assert.equal(titleHost.titles.get('sess-event'), '小云', '外部改标题被校正回当前有效名');
    assert.equal(titleHost.calls.rename.length, 2);
    assert.equal(bridge.inspect('sess-event').titleSync.last.reason, 'applied');
    assert.equal(bridge.inspect('sess-event').titleSync.gaps.length, gapsBefore);

    // 再发同名事件：跳过不写。
    hooks.dispatch('session/event', session, { type: 'session/title', seq: 101, data: { title: '小云', source: 'user' } });
    await bridge.flushTitleSync('sess-event');
    assert.equal(titleHost.calls.rename.length, 2);

    bridge.dispose();
  } finally {
    t.cleanup();
  }
});

// ── 4) 服务缺席不抛只记 gap；rename 失败可诊断；重复同步幂等 ─────────────────

test('M3-TITLE 服务缺席不抛只记 gap；rename 失败可诊断；重复同步幂等不重复写', async () => {
  const { t, store, machine, archive } = await sealedInTemp('xinyun-title-gap-');
  try {
    const id = archive.archiveId;

    // 4a) SessionTitleSync 直接同步：sessions 服务缺席 ⇒ 不抛、failed + gap。
    const syncNoCtx = new SessionTitleSync({ ctx: makeCtx({}), store });
    const noSvc = await syncNoCtx.syncArchiveTitle(id, { sessionId: 'sess-x' });
    assert.equal(noSvc.failed, true);
    assert.equal(noSvc.reason, 'sessions-service-missing');
    assert.equal(noSvc.gap.code, 'TITLE_SESSIONS_SERVICE_MISSING');
    assert.equal(syncNoCtx.inspect().gaps.length, 1);

    // 只有 sessions 没有 sessionTitle ⇒ gap TITLE_SERVICE_MISSING。
    const titleHostA = makeTitleHost();
    const sessionA = titleHostA.makeLive('sess-nosvc');
    const ctxNoTitle = makeCtx({ sessions: titleHostA.sessions });
    const syncNoTitle = new SessionTitleSync({ ctx: ctxNoTitle, store });
    // 无绑定会话时先显式传 sessionId。
    const noTitle = await syncNoTitle.syncArchiveTitle(id, { sessionId: sessionA.id });
    assert.equal(noTitle.failed, true);
    assert.equal(noTitle.reason, 'title-service-missing');
    assert.equal(noTitle.gap.code, 'TITLE_SERVICE_MISSING');
    assert.equal(titleHostA.calls.rename.length, 0);

    // 4b) 重复同步幂等：第一次写，第二次同名跳过。
    const titleHost = makeTitleHost();
    titleHost.makeLive('sess-idem', { title: '旧标题' });
    const ctx = makeCtx({ sessions: titleHost.sessions, sessionTitle: titleHost.sessionTitle });
    const sync = new SessionTitleSync({ ctx, store });
    const first = await sync.syncArchiveTitle(id, { sessionId: 'sess-idem' });
    assert.equal(first.renamed, true);
    assert.equal(first.title, '小云');
    const second = await sync.syncArchiveTitle(id, { sessionId: 'sess-idem' });
    assert.equal(second.renamed, false);
    assert.equal(second.skipped, true);
    assert.equal(second.reason, 'already-matches');
    assert.equal(titleHost.calls.rename.length, 1, '重复同步不重复写');

    // 4c) rename 失败可诊断：不抛、failed + gap TITLE_RENAME_FAILED，权限层编辑仍成功。
    const failHost = makeTitleHost({ failRename: true });
    failHost.makeLive('sess-fail', { title: '旧标题' });
    const failCtx = makeCtx({ sessions: failHost.sessions, sessionTitle: failHost.sessionTitle });
    // 需要绑定会话映射：用 LoopBridge agent/created 建立绑定并触发标题同步（失败也不阻断）。
    const hooks = {};
    const loopCtx = makeCtx({ sessions: failHost.sessions, sessionTitle: failHost.sessionTitle }, hooks);
    const { bridge } = createLoopBridge({ ctx: loopCtx, store, dataDir });
    const sessionFail = failHost.live.get('sess-fail');
    const inspected = await bridge.onAgentCreated({ agent: makeFakeAgent(sessionFail, archive.workspacePath) });
    assert.equal(inspected.bound, true, 'rename 失败不得阻断 agent/created 接管绑定');
    assert.equal(inspected.titleSync.last.failed, true);
    assert.equal(inspected.titleSync.last.reason, 'rename-failed');
    assert.equal(inspected.titleSync.last.gap.code, 'TITLE_RENAME_FAILED');
    assert.match(inspected.titleSync.last.gap.message, /rename boom/u);
    assert.equal(failHost.titles.get('sess-fail'), '旧标题');
    bridge.dispose();

    // 4d) 权限层改名时 rename 失败：权限层结果仍 ok，titleSync 返回可诊断失败。
    const failEdit = await executeArchiveSelfEdit(store, id, callOf({ type: 'name', action: 'write', text: '改个名' }), {
      at: 1790000103, ctx: failCtx, sessionId: 'sess-fail',
    });
    assert.equal(failEdit.ok, true, failEdit.reason);
    assert.equal(failEdit.changedFiles.includes('cognition.json'), true);
    assert.equal(failEdit.titleSync?.failed, true);
    assert.equal(failEdit.titleSync?.reason, 'rename-failed');
    assert.equal(failEdit.titleSync?.gap.code, 'TITLE_RENAME_FAILED');

    // 4e) onboarding 无 ctx 服务时 provision 仍成功，titleSync 只记 gap 不抛。
    const archive2 = store.create({ name: '小雪' });
    await runThrough(machine, archive2.archiveId, 'confirm', sampleArchiveInputWithName('小雪'));
    const provHost = makeFakeProvisioningHost(null);
    const onboard2 = createOnboardingProvisioner({
      store, machine,
      workspaceRegistry: provHost.workspaceRegistry,
      sessionController: provHost.sessionController,
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const provisioned = await onboard2.provision(archive2.archiveId);
    assert.equal(provisioned.ok, true, JSON.stringify(provisioned));
    assert.equal(provisioned.titleSync?.failed, true);
    assert.equal(provisioned.titleSync?.reason, 'sessions-service-missing');
    assert.equal(onboard2.titleSync.inspect().gaps.some((gap) => gap.code === 'TITLE_SESSIONS_SERVICE_MISSING'), true);
    // 绑定仍是唯一会话，不受标题同步影响。
    const bind2 = readBinding(store, archive2.archiveId, store.io);
    assert.equal(bind2.activeSessionId, provisioned.sessionId);
  } finally {
    t.cleanup();
  }
});

// ── 5) 有效名唯一口径：name:<新名> > 我叫… > 档案初始名 > 未命名 ──────────────

test('M3-TITLE 有效名唯一口径与查看页同源：name:<新名> > 「我叫…」 > 档案初始名 > 未命名', () => {
  const deadArchive = { fields: { name: '档案名' } };
  const draft = { archive: {} };
  const archiveDraft = { archive: { blocks: { identity: '名字：档案名' } } };
  assert.equal(resolveEffectiveRoleName({ deadArchive, draft, archiveDraft, cognition: { slots: {} } }).effectiveName, '档案名');
  assert.equal(resolveEffectiveRoleName({
    deadArchive, draft, archiveDraft,
    cognition: { slots: { self: [{ id: 'cog-1', text: '我叫认知名' }] } },
  }).effectiveName, '认知名');
  assert.equal(resolveEffectiveRoleName({
    deadArchive, draft, archiveDraft,
    cognition: { slots: { self: [{ id: 'name:结构化名', text: '我叫别的' }, { id: 'cog-1', text: '我叫认知名' }] } },
  }).effectiveName, '结构化名');
  assert.equal(resolveEffectiveRoleName({ deadArchive: { fields: { name: '' } }, draft: { archive: {} }, archiveDraft: { archive: { blocks: {} } }, cognition: null }).effectiveName, '未命名');
});

test('M3-TITLE 单一事实源文档包含「会话标题」行并与实现同源', () => {
  const doc = readFileSync(new URL('../docs/SOURCE-OF-TRUTH.md', import.meta.url), 'utf8');
  for (const keyword of ['会话标题', 'session/title', 'sessionTitle', '角色当前有效名', '宿主显示镜像', 'session-title.js']) {
    assert.ok(doc.includes(keyword), `SOURCE-OF-TRUTH.md 应包含：${keyword}`);
  }
});
