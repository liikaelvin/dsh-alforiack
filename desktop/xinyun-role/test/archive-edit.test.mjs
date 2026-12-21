import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { createArchiveAdmin, LoopBridge, buildSpeechPrompt, readBinding } from '../index.js';
import { createArchiveAdminHttp, dispatchArchiveAdminRequest } from '../lib/archive-admin-http.js';
import { xinyunPaths, hashCanonical, turnFilePath } from '../lib/archive-store.js';
import {
  tempRoot, dataDir, makeIo, makeStore, makeMachine, sampleArchiveInput, readJson, PROFILE_AXES,
} from './_fixtures.mjs';

function makeFakeHost() {
  let workspaceSeq = 0;
  const workspaces = new Map();
  const sessions = new Map();
  const calls = { workspaceCreate: [], sessionCreate: [], archiveSession: [], deleteWorkspace: [] };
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
      const target = path.toLowerCase();
      for (const item of workspaces.values()) if (item.path.toLowerCase() === target) return item;
      return null;
    },
    archiveSession(sessionId) { calls.archiveSession.push(sessionId); return { archived: true }; },
    delete(workspaceId) { calls.deleteWorkspace.push(workspaceId); workspaces.delete(workspaceId); return { deleted: true }; },
  };
  const sessionController = {
    create(options = {}) {
      if (options.workspaceId && options.cwd) {
        throw new Error('session.create accepts workspaceId or cwd, not both');
      }
      calls.sessionCreate.push({ ...options });
      const id = options.sessionId ?? `sess-${sessions.size + 1}`;
      const workspace = options.workspaceId ? workspaces.get(options.workspaceId) : null;
      const record = { id, sessionId: id, workspaceId: options.workspaceId ?? null, cwd: options.cwd ?? workspace?.path ?? null, agentPreset: options.agentPreset ?? null };
      sessions.set(id, record);
      return record;
    },
    get(id) { return sessions.get(id) ?? null; },
    list() { return [...sessions.values()]; },
  };
  return { workspaceRegistry, sessionController, calls, workspaces, sessions };
}

function setup(prefix = 'xinyun-edit-', options = {}) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot, options.io ? { io: options.io } : {});
  const { machine } = makeMachine(store, options.io ? { io: options.io } : {});
  const host = makeFakeHost();
  const admin = createArchiveAdmin({
    store,
    machine,
    // 本文件测试历史编辑事务；默认值关闭，测试显式开启。
    sealedEditEnabled: true,
    workspaceRegistry: host.workspaceRegistry,
    sessionController: host.sessionController,
    ...(options.io ? { io: options.io } : {}),
    clock: () => 1790000000,
    nowIso: () => '2026-12-15T00:00:00.000Z',
  });
  return { t, store, machine, host, admin };
}

async function makeReadyArchive(admin, id, name, archiveInput = sampleArchiveInput()) {
  const created = await admin.createArchive({ id, name });
  assert.equal(created.ok, true, JSON.stringify(created));
  for (const [step, input] of [
    ['profile', { axes: { ...PROFILE_AXES }, result: { classId: 'RLRLRLRL', axes: { ...PROFILE_AXES } } }],
    ['render', { freeText: '她喜欢下雨天', model: 'fake', promptVersion: 'test/v1' }],
    ['renderConfirm', {}],
    ['archive', archiveInput],
    ['compile', {}],
  ]) {
    const res = await admin[step](id, input);
    assert.equal(res.ok, true, `${step}: ${JSON.stringify(res)}`);
  }
  const confirm = await admin.confirm(id);
  assert.equal(confirm.ok, true, JSON.stringify(confirm));
  return confirm;
}

const EDIT_PATCH = {
  identity: { fields: { sex: '男', race: '精灵', appearance: '银发' } },
  personaBlocks: { blocks: { drive: '新的驱动', self_concept_seed: '自我概念种子', address_terms: ['你', '我', '她'] } },
  deadArchive: {
    persona: '名字：小霞\n自称：我\n她的生日：2006-03-04\n新的性格散文：温柔安静',
    fields: { name: '小霞', self_claim: '我', birthday: '2006-03-04', user_name: '阿明', user_gender: '男', user_birth_month: '1999-05' },
  },
  draft: { prose: '新的来历与设定' },
  archive: { blocks: { trait: '冷静寡言' } },
};

test('M3-UI1b beginEdit/stepEdit/commitEdit：重编译换档案产物，运行数据/绑定/workspaceId 全保留，revision 增加，修改下一轮提示词生效', async () => {
  const { t, store, host, admin } = setup('xinyun-edit-flow-');
  try {
    const ready = await makeReadyArchive(admin, 'a-edit', '小云');
    const paths = xinyunPaths(store.runtimeDirOf('a-edit'));

    // 准备运行数据：memory.json + 已有 snapshot/chat-log/turns/commit 账本
    const memory = {
      schema: 'memory-library/v1',
      entries: [{ id: 'mem-runtime-1', text: '运行时记忆', memoryType: '情景', quote: '运行时记忆', about: 'user', useCount: 0, useEpochSeconds: [] }],
      atoms: [{ id: 'atom-1', text: '原子' }],
    };
    writeFileSync(paths.memoryPath, `${JSON.stringify(memory, null, 2)}\n`, 'utf8');
    writeFileSync(paths.chatLogPath, `${JSON.stringify({ schema: 'chat-log/v1', lines: [{ who: 'user', text: '旧对话' }] }, null, 2)}\n`, 'utf8');
    writeFileSync(turnFilePath(store.runtimeDirOf('a-edit'), 1), `${JSON.stringify({ schema: 'xinyun-turn/v1', turn: 1, user: '旧对话' }, null, 2)}\n`, 'utf8');

    const manifestBeforeObj = store.readManifest('a-edit');
    const revisionBefore = manifestBeforeObj.state.revision;
    const snapshotBefore = readFileSync(paths.snapshotPath, 'utf8');
    const memoryBefore = readFileSync(paths.memoryPath, 'utf8');
    const chatLogBefore = readFileSync(paths.chatLogPath, 'utf8');
    const turn0Before = readFileSync(paths.birthTurnPath, 'utf8');
    const turn1Before = readFileSync(turnFilePath(store.runtimeDirOf('a-edit'), 1), 'utf8');
    const bindingBefore = readFileSync(paths.sessionBindingPath, 'utf8');
    const onboardingBefore = existsSync(paths.onboardingStatePath) ? readFileSync(paths.onboardingStatePath, 'utf8') : null;
    const hostCallsBefore = JSON.stringify(host.calls);
    const bindingRead = readBinding(store, 'a-edit');
    const promptBefore = await buildSpeechPrompt({ runtimeDir: store.runtimeDirOf('a-edit'), dataDir, nowSeconds: 1790000000, firstRound: true });
    assert.match(promptBefore.stableSystem, /生理性别：女/);

    // 1) beginEdit：写独立 edit-draft，不碰封存产物
    const begun = await admin.beginEdit('a-edit');
    assert.equal(begun.ok, true, JSON.stringify(begun));
    assert.match(begun.editId, /^edit-/);
    assert.equal(begun.baseRevision, revisionBefore);
    assert.equal(begun.revision, revisionBefore);
    assert.equal(existsSync(paths.editDraftPath), true);
    assert.equal(readFileSync(paths.deadArchivePath, 'utf8'), JSON.stringify(readJson(paths.deadArchivePath), null, 2) + '\n');
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBefore);
    assert.equal(readFileSync(paths.sessionBindingPath, 'utf8'), bindingBefore);
    assert.equal(store.readManifest('a-edit').state.revision, revisionBefore);
    const begunAgain = await admin.beginEdit('a-edit');
    assert.equal(begunAgain.ok, true);
    assert.equal(begunAgain.editId, begun.editId);
    assert.equal(begunAgain.idempotent, true);
    assert.equal(begunAgain.resumed, true);

    const editableWithDraft = await admin.getEditable('a-edit');
    assert.equal(editableWithDraft.sealed, true);
    assert.equal(editableWithDraft.editSupported, false);
    assert.equal(editableWithDraft.blocked.code, 'ARCHIVE_SEALED_IMMUTABLE');
    assert.equal(editableWithDraft.editDraft.status, 'open');
    assert.equal(editableWithDraft.draft.editId, begun.editId);
    assert.equal(editableWithDraft.draft.editable.identity.fields.sex, '女');

    // 2) 不支持字段显式拒绝，草稿与产物不动
    const draftBeforeReject = readFileSync(paths.editDraftPath, 'utf8');
    const worldReject = await admin.stepEdit('a-edit', { world: { nature: '海洋性' } });
    assert.equal(worldReject.ok, false);
    assert.equal(worldReject.code, 'EDIT_FIELD_UNSUPPORTED');
    assert.equal(worldReject.lastError.detail.unsupportedFields.includes('world'), true);
    const profileReject = await admin.stepEdit('a-edit', { axes: { S1: 1 } });
    assert.equal(profileReject.ok, false);
    assert.equal(profileReject.code, 'EDIT_FIELD_UNSUPPORTED');
    const memoryReject = await admin.stepEdit('a-edit', { initialMemory: [{ text: '新记忆' }] });
    assert.equal(memoryReject.ok, false);
    assert.equal(memoryReject.code, 'EDIT_FIELD_UNSUPPORTED');
    assert.equal(readFileSync(paths.editDraftPath, 'utf8'), draftBeforeReject);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBefore);

    // 3) stepEdit 累积编辑草稿（不触碰封存产物）
    const stepped = await admin.stepEdit('a-edit', EDIT_PATCH, { editId: begun.editId });
    assert.equal(stepped.ok, true, JSON.stringify(stepped));
    assert.equal(stepped.editId, begun.editId);
    assert.equal(stepped.draftRevision, 2);
    assert.equal(stepped.editable.identity.fields.sex, '男');
    assert.equal(stepped.editable.personaBlocks.blocks.drive, '新的驱动');
    assert.equal(stepped.editable.deadArchive.fields.user_name, '阿明');
    assert.equal(stepped.editable.draft.prose, '新的来历与设定');
    assert.equal(stepped.editable.draft.archive.name, '小霞');
    assert.equal(stepped.editable.archive.blocks.trait, '冷静寡言');
    assert.equal(readFileSync(paths.deadArchivePath, 'utf8') !== snapshotBefore, true);
    assert.equal(readJson(paths.deadArchivePath).fields.name, '小云', 'stepEdit 不得改动封存产物');
    assert.equal(readJson(paths.identityPath).fields.sex, '女');
    assert.equal(store.readManifest('a-edit').state.revision, revisionBefore);

    // 4) commitEdit：原子替换档案产物，bump revision，保留全部运行数据/绑定/workspaceId
    const committed = await admin.commitEdit('a-edit', { editId: begun.editId });
    assert.equal(committed.ok, true, JSON.stringify(committed));
    assert.equal(committed.committed, true);
    assert.equal(committed.idempotent, false);
    assert.equal(committed.revision, revisionBefore + 1);
    assert.equal(committed.baseRevision, revisionBefore);
    assert.match(committed.fingerprint, /^sha256:[0-9a-f]{64}$/);

    const manifestAfter = store.readManifest('a-edit');
    assert.equal(manifestAfter.state.revision, revisionBefore + 1);
    assert.equal(manifestAfter.state.sealed, true);
    assert.equal(manifestAfter.state.sealHash, hashCanonical(readJson(paths.deadArchivePath)));
    assert.deepEqual(manifestAfter.workspace, manifestBeforeObj.workspace);
    assert.equal(manifestAfter.workspace.workspaceId, ready.workspaceId);
    assert.equal(manifestAfter.workspace.primarySessionId, ready.sessionId);
    const indexAfter = store.readIndex();
    assert.equal(indexAfter.list.find((item) => item.id === 'a-edit').revision, revisionBefore + 1);
    assert.equal(store.indexEntry('a-edit').workspaceId, ready.workspaceId);
    assert.equal(store.indexEntry('a-edit').primarySessionId, ready.sessionId);
    assert.equal(readJson(paths.initStatePath).revision, committed.initStateRevision);
    assert.equal(readJson(paths.initStatePath).state, 'SEALED');

    // 档案产物已更新
    assert.equal(readJson(paths.deadArchivePath).fields.name, '小霞');
    assert.equal(readJson(paths.deadArchivePath).fields.user_name, '阿明');
    assert.equal(readJson(paths.identityPath).fields.sex, '男');
    assert.equal(readJson(paths.identityPath).fields.race, '精灵');
    assert.equal(readJson(paths.personaBlocksPath).blocks.drive, '新的驱动');
    assert.equal(readJson(paths.draftPath).prose, '新的来历与设定');
    assert.equal(readJson(paths.archiveDraftPath).deadArchive.fields.name, '小霞');
    assert.equal(readJson(paths.archiveDraftPath).archive.blocks.trait, '冷静寡言');

    // 运行数据与绑定/workspace/会话完全保留
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBefore, 'snapshot 必须原样保留');
    assert.equal(readFileSync(paths.memoryPath, 'utf8'), memoryBefore);
    assert.equal(readFileSync(paths.chatLogPath, 'utf8'), chatLogBefore);
    assert.equal(readFileSync(paths.birthTurnPath, 'utf8'), turn0Before);
    assert.equal(readFileSync(turnFilePath(store.runtimeDirOf('a-edit'), 1), 'utf8'), turn1Before);
    assert.equal(readFileSync(paths.sessionBindingPath, 'utf8'), bindingBefore);
    if (onboardingBefore !== null) assert.equal(readFileSync(paths.onboardingStatePath, 'utf8'), onboardingBefore);
    assert.deepEqual(readBinding(store, 'a-edit'), bindingRead);
    assert.equal(JSON.stringify(host.calls), hostCallsBefore, '不新建 workspace/会话，不改绑定/不调宿主');

    const detail = await admin.getArchive('a-edit');
    assert.equal(detail.status, 'ready');
    assert.equal(detail.workspaceId, ready.workspaceId);
    assert.equal(detail.primarySessionId, ready.sessionId);
    assert.equal(detail.navigation.sessionId, ready.sessionId);
    assert.equal(detail.init.state, 'SEALED');

    // 5) 下一轮提示词读新档案产物
    const promptAfter = await buildSpeechPrompt({ runtimeDir: store.runtimeDirOf('a-edit'), dataDir, nowSeconds: 1790000000, firstRound: true });
    assert.match(promptAfter.stableSystem, /生理性别：男/);
    assert.match(promptAfter.stableSystem, /种族：精灵/);
    assert.match(promptAfter.stableSystem, /生理外貌：银发/);
    assert.match(promptAfter.stableSystem, /新的驱动/);
    assert.match(promptAfter.stableSystem, /新的性格散文：温柔安静/);
    assert.match(promptAfter.dynamicContext, /名字：小霞/);
    assert.match(promptAfter.dynamicContext, /来历与设定：新的来历与设定/);
    assert.match(promptAfter.dynamicContext, /名字：阿明/);
    assert.equal(promptAfter.stableSystem.includes('生理性别：女'), false);
    assert.notEqual(promptAfter.stableHash, promptBefore.stableHash);

    // 6) 幂等：重复 commitEdit（无新 patch）回放回执，不再改盘、不再 bump revision
    const manifestBytes = readFileSync(paths.manifestPath, 'utf8');
    const again = await admin.commitEdit('a-edit', { editId: begun.editId });
    assert.equal(again.ok, true);
    assert.equal(again.idempotent, true);
    assert.equal(again.alreadyCommitted, true);
    assert.equal(again.revision, revisionBefore + 1);
    assert.equal(again.fingerprint, committed.fingerprint);
    assert.equal(store.readManifest('a-edit').state.revision, revisionBefore + 1);
    assert.equal(readFileSync(paths.manifestPath, 'utf8'), manifestBytes);
    const againNoId = await admin.commitEdit('a-edit');
    assert.equal(againNoId.ok, true);
    assert.equal(againNoId.idempotent, true);
  } finally {
    t.cleanup();
  }
});

test('M3-UI1b 独立 edit-draft 不破坏当前档案：cancelEdit 幂等丢弃草稿，封存产物/绑定不变', async () => {
  const { t, store, admin } = setup('xinyun-edit-cancel-');
  try {
    await makeReadyArchive(admin, 'a-cancel', '小云');
    const paths = xinyunPaths(store.runtimeDirOf('a-cancel'));
    const files = [paths.deadArchivePath, paths.draftPath, paths.identityPath, paths.personaBlocksPath, paths.archiveDraftPath, paths.manifestPath, paths.snapshotPath, paths.sessionBindingPath];
    const before = files.map((file) => readFileSync(file, 'utf8'));
    const begun = await admin.beginEdit('a-cancel');
    assert.equal(begun.ok, true);
    await admin.stepEdit('a-cancel', { draft: { prose: '未提交草稿' } });
    assert.equal(readJson(paths.editDraftPath).editable.draft.prose, '未提交草稿');
    const cancelled = await admin.cancelEdit('a-cancel');
    assert.equal(cancelled.ok, true);
    assert.equal(cancelled.cancelled, true);
    assert.equal(existsSync(paths.editDraftPath), false);
    const cancelledAgain = await admin.cancelEdit('a-cancel');
    assert.equal(cancelledAgain.ok, true);
    assert.equal(cancelledAgain.alreadyCancelled, true);
    assert.equal(cancelledAgain.cancelled, false);
    files.forEach((file, i) => assert.equal(readFileSync(file, 'utf8'), before[i], `cancel 后 ${file} 不应改变`));
    const missing = await admin.commitEdit('a-cancel');
    assert.equal(missing.ok, false);
    assert.equal(missing.code, 'EDIT_DRAFT_MISSING');
    const editable = await admin.getEditable('a-cancel');
    assert.equal(editable.editDraft, null);
    assert.equal(editable.revision, readJson(paths.manifestPath).state.revision);
  } finally {
    t.cleanup();
  }
});

test('M3-UI1b 陈旧草稿检测：archive revision 变化后 stepEdit/commitEdit/beginEdit 均拒绝覆盖，原封存产物与草稿保留；重新 beginEdit 可编辑', async () => {
  const { t, store, admin } = setup('xinyun-edit-stale-');
  try {
    const ready = await makeReadyArchive(admin, 'a-stale', '小云');
    const paths = xinyunPaths(store.runtimeDirOf('a-stale'));
    const begun = await admin.beginEdit('a-stale');
    assert.equal(begun.ok, true);
    await admin.stepEdit('a-stale', EDIT_PATCH);
    const revisionBefore = store.readManifest('a-stale').state.revision;
    const productsBefore = {
      deadArchive: readFileSync(paths.deadArchivePath, 'utf8'),
      draft: readFileSync(paths.draftPath, 'utf8'),
      identity: readFileSync(paths.identityPath, 'utf8'),
      manifest: readFileSync(paths.manifestPath, 'utf8'),
      snapshot: readFileSync(paths.snapshotPath, 'utf8'),
      binding: readFileSync(paths.sessionBindingPath, 'utf8'),
      editDraft: readFileSync(paths.editDraftPath, 'utf8'),
    };

    // 模拟封存后 archive revision 被并发推进（例如另一编辑提交或别的写盘事务 bump revision）。
    store.updateManifest('a-stale', (draft) => {
      draft.state.revision += 1;
      return draft;
    }, { owner: { ownerSessionId: 'concurrent-writer' } });
    store.updateIndexEntryRevision('a-stale', store.readManifest('a-stale').state.revision);
    const bumpedRevision = store.readManifest('a-stale').state.revision;
    assert.equal(bumpedRevision, revisionBefore + 1);

    const stepStale = await admin.stepEdit('a-stale', { draft: { prose: '基于旧 revision 的修改' } });
    assert.equal(stepStale.ok, false);
    assert.equal(stepStale.code, 'EDIT_STALE_CONFLICT');
    assert.equal(stepStale.retryable, false);
    assert.equal(stepStale.stale, true);
    assert.equal(stepStale.draftBaseRevision, revisionBefore);
    assert.equal(stepStale.currentRevision, bumpedRevision);

    const commitStale = await admin.commitEdit('a-stale', { editId: begun.editId });
    assert.equal(commitStale.ok, false);
    assert.equal(commitStale.code, 'EDIT_STALE_CONFLICT');
    assert.equal(commitStale.revision, bumpedRevision);

    const beginStale = await admin.beginEdit('a-stale');
    assert.equal(beginStale.ok, false);
    assert.equal(beginStale.code, 'EDIT_STALE_CONFLICT');

    // 陈旧失败不改任何档案产物/草稿/绑定
    assert.equal(readFileSync(paths.deadArchivePath, 'utf8'), productsBefore.deadArchive);
    assert.equal(readFileSync(paths.draftPath, 'utf8'), productsBefore.draft);
    assert.equal(readFileSync(paths.identityPath, 'utf8'), productsBefore.identity);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), productsBefore.snapshot);
    assert.equal(readFileSync(paths.editDraftPath, 'utf8'), productsBefore.editDraft);
    assert.equal(readFileSync(paths.sessionBindingPath, 'utf8'), productsBefore.binding);
    assert.equal(readJson(paths.deadArchivePath).fields.name, '小云');
    assert.equal(readBinding(store, 'a-stale').activeSessionId, ready.sessionId);

    // cancel 旧草稿后可基于新 revision 重新编辑并提交。
    const cancelled = await admin.cancelEdit('a-stale');
    assert.equal(cancelled.ok, true);
    assert.equal(cancelled.cancelled, true);
    const rebegun = await admin.beginEdit('a-stale');
    assert.equal(rebegun.ok, true);
    assert.equal(rebegun.baseRevision, bumpedRevision);
    assert.notEqual(rebegun.editId, begun.editId);
    const stepped = await admin.stepEdit('a-stale', { draft: { prose: '新 revision 的修改' } });
    assert.equal(stepped.ok, true, JSON.stringify(stepped));
    const committed = await admin.commitEdit('a-stale');
    assert.equal(committed.ok, true, JSON.stringify(committed));
    assert.equal(committed.revision, bumpedRevision + 1);
    assert.equal(readJson(paths.draftPath).prose, '新 revision 的修改');
  } finally {
    t.cleanup();
  }
});

test('M3-UI1b 失败回滚：提交写盘中途失败恢复全部原文件（含 index/edit-draft），可重试成功', async () => {
  const ioBox = makeIo();
  const { t, store, admin } = setup('xinyun-edit-rollback-', { io: ioBox.io });
  try {
    const ready = await makeReadyArchive(admin, 'a-rollback', '小云');
    const paths = xinyunPaths(store.runtimeDirOf('a-rollback'));
    const begun = await admin.beginEdit('a-rollback');
    assert.equal(begun.ok, true);
    const stepped = await admin.stepEdit('a-rollback', EDIT_PATCH);
    assert.equal(stepped.ok, true, JSON.stringify(stepped));
    const watch = [
      paths.deadArchivePath, paths.draftPath, paths.identityPath, paths.personaBlocksPath,
      paths.archiveDraftPath, paths.initStatePath, paths.manifestPath, paths.editDraftPath,
      store.indexPath, paths.snapshotPath, paths.sessionBindingPath,
    ];
    const before = watch.map((file) => readFileSync(file, 'utf8'));
    const revisionBefore = store.readManifest('a-rollback').state.revision;

    // 注入 manifest 原子写失败（deadArchive/draft/identity/personaBlocks/archiveDraft/initState 已写 → 触发回滚）
    ioBox.failOnceEnding('archive-manifest.json.tmp');
    const failed = await admin.commitEdit('a-rollback', { editId: begun.editId });
    assert.equal(failed.ok, false, JSON.stringify(failed));
    assert.equal(failed.code, 'EDIT_WRITE_FAILED');
    assert.equal(failed.retryable, true);
    assert.equal(failed.phase, 'manifest');
    assert.equal(failed.rolledBack, true);
    assert.equal(failed.revision, revisionBefore);
    watch.forEach((file, i) => assert.equal(readFileSync(file, 'utf8'), before[i], `回滚后 ${file} 应恢复原样`));
    assert.equal(store.readManifest('a-rollback').state.revision, revisionBefore);
    assert.equal(store.indexEntry('a-rollback').revision, revisionBefore);
    assert.deepEqual(readBinding(store, 'a-rollback').boundSessionIds, [ready.sessionId]);

    // 失败后草稿仍是 open 且保留修改；重试 commit 成功。
    assert.equal(readJson(paths.editDraftPath).status, 'open');
    assert.equal(readJson(paths.editDraftPath).editable.identity.fields.sex, '男');
    const retried = await admin.commitEdit('a-rollback', { editId: begun.editId });
    assert.equal(retried.ok, true, JSON.stringify(retried));
    assert.equal(retried.revision, revisionBefore + 1);
    assert.equal(readJson(paths.identityPath).fields.sex, '男');
    assert.equal(store.readManifest('a-rollback').state.revision, revisionBefore + 1);
    assert.equal(store.indexEntry('a-rollback').revision, revisionBefore + 1);
    assert.equal(readJson(paths.editDraftPath).status, 'committed');
  } finally {
    t.cleanup();
  }
});

test('M3-UI1b 两档案互不影响：编辑 A 不改 B 的任何产物/运行数据/revision/绑定', async () => {
  const { t, store, host, admin } = setup('xinyun-edit-iso-');
  try {
    const readyA = await makeReadyArchive(admin, 'a-iso', '小云');
    const readyB = await makeReadyArchive(admin, 'b-iso', '小雪', sampleArchiveInput({
      deadArchive: {
        schema: 'dead-archive/v1',
        persona: '名字：小雪\n自称：我\n她的生日：2007-05-06\n冷静寡言',
        fields: { name: '小雪', self_claim: '我', birthday: '2007-05-06', user_name: '', user_gender: '', user_birth_month: '' },
      },
    }));
    const pathsB = xinyunPaths(store.runtimeDirOf('b-iso'));
    const bFiles = [pathsB.deadArchivePath, pathsB.draftPath, pathsB.identityPath, pathsB.personaBlocksPath, pathsB.archiveDraftPath, pathsB.initStatePath, pathsB.manifestPath, pathsB.snapshotPath, pathsB.sessionBindingPath];
    const bBefore = bFiles.map((file) => readFileSync(file, 'utf8'));
    const bRevBefore = store.readManifest('b-iso').state.revision;
    const bPromptBefore = await buildSpeechPrompt({ runtimeDir: store.runtimeDirOf('b-iso'), dataDir, nowSeconds: 1790000000, firstRound: true });

    const begun = await admin.beginEdit('a-iso');
    assert.equal(begun.ok, true);
    const committed = await admin.applyEdit('a-iso', {
      identity: { fields: { sex: '男', race: '精灵' } },
      draft: { prose: 'A 的新设定' },
    }, { editId: begun.editId });
    assert.equal(committed.ok, true, JSON.stringify(committed));
    assert.equal(committed.revision, store.readManifest('a-iso').state.revision);
    assert.equal(readJson(xinyunPaths(store.runtimeDirOf('a-iso')).identityPath).fields.sex, '男');

    bFiles.forEach((file, i) => assert.equal(readFileSync(file, 'utf8'), bBefore[i], `B 的 ${file} 不应被 A 的编辑影响`));
    assert.equal(store.readManifest('b-iso').state.revision, bRevBefore);
    assert.equal(store.indexEntry('b-iso').revision, bRevBefore);
    assert.equal(store.indexEntry('b-iso').workspaceId, readyB.workspaceId);
    assert.equal(store.indexEntry('b-iso').primarySessionId, readyB.sessionId);
    assert.equal(readBinding(store, 'b-iso').activeSessionId, readyB.sessionId);
    const bPromptAfter = await buildSpeechPrompt({ runtimeDir: store.runtimeDirOf('b-iso'), dataDir, nowSeconds: 1790000000, firstRound: true });
    assert.equal(bPromptAfter.stableSystem, bPromptBefore.stableSystem);
    assert.match(bPromptAfter.stableSystem, /生理性别：女/);
    assert.equal(bPromptAfter.stableSystem.includes('A 的新设定'), false);
    assert.equal(host.calls.workspaceCreate.length, 2);
    assert.equal(host.calls.sessionCreate.length, 2);
    assert.equal(readyA.workspaceId !== readyB.workspaceId, true);
  } finally {
    t.cleanup();
  }
});

test('M3-UI1b applyEdit 一步式幂等：相同 patch 重复调用返回已提交回执，不重复 bump revision；支持 HTTP edit 路由', async () => {
  const { t, store, admin } = setup('xinyun-edit-apply-');
  try {
    await makeReadyArchive(admin, 'a-apply', '小云');
    const paths = xinyunPaths(store.runtimeDirOf('a-apply'));
    const revisionBefore = store.readManifest('a-apply').state.revision;
    const patch = { identity: { fields: { race: '人类·夜行' } }, draft: { prose: '一步式修改' } };
    const first = await admin.applyEdit('a-apply', patch);
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(first.step, 'edit');
    assert.equal(first.revision, revisionBefore + 1);
    assert.equal(readJson(paths.draftPath).prose, '一步式修改');
    const manifestBytes = readFileSync(paths.manifestPath, 'utf8');
    const second = await admin.applyEdit('a-apply', patch);
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(second.idempotent, true);
    assert.equal(second.alreadyCommitted, true);
    assert.equal(second.revision, revisionBefore + 1);
    assert.equal(readFileSync(paths.manifestPath, 'utf8'), manifestBytes);

    // HTTP 路由：编辑入口一律封存不可改（用户面不再暴露旧草稿事务）
    const http = createArchiveAdminHttp(admin);
    const dispatch = (method, path, body) => dispatchArchiveAdminRequest(http.handlers, { method, path, body });
    const editable = await dispatch('GET', '/xinyun/archives/a-apply/editable');
    assert.equal(editable.status, 200);
    assert.equal(editable.body.editable.editSupported, false);
    assert.equal(editable.body.editable.blocked.code, 'ARCHIVE_SEALED_IMMUTABLE');
    for (const path of ['/edit', '/edit/begin', '/edit/step', '/edit/commit']) {
      const blocked = await dispatch('POST', `/xinyun/archives/a-apply${path}`, { draft: { prose: 'HTTP 编辑' } });
      assert.equal(blocked.status, 403, path);
      assert.equal(blocked.body.code, 'ARCHIVE_SEALED_IMMUTABLE', path);
    }
  } finally {
    t.cleanup();
  }
});

test('M3-UI1b LoopBridge 下一轮生效：编辑提交 bump revision 后 pre-step 重新装配材料，读到新档案产物', async () => {
  const { t, store, admin } = setup('xinyun-edit-loop-');
  try {
    const ready = await makeReadyArchive(admin, 'a-loop-edit', '小云');
    const workspacePath = store.workspacePathOf('a-loop-edit');
    const bridge = new LoopBridge({ store, dataDir });
    const sections = new Map();
    const contexts = new Map();
    const preSteps = [];
    const agentCtx = {
      systemPrompt: {
        section(def) { sections.set(def.name, def); return () => sections.delete(def.name); },
        context(def) { contexts.set(def.name, def); return () => contexts.delete(def.name); },
      },
      on(name, listener) {
        if (name === 'agent/pre-step') preSteps.push(listener);
        return () => {};
      },
      effect(fn) { const dispose = fn(); return () => { if (typeof dispose === 'function') dispose(); }; },
    };
    const session = {
      id: ready.sessionId,
      header: { id: ready.sessionId, cwd: workspacePath, agentPreset: 'xinyun-role' },
      events: [],
      deriveMessages: () => [],
    };
    const agent = { id: `agent-${ready.sessionId}`, session, options: { model: 'fake-model' }, ctx: agentCtx };
    let created = null;
    try {
      created = await bridge.onAgentCreated({ agent });
      assert.ok(created, 'agent/created 应接管已绑定档案会话');
      const state = bridge.sessions.get(ready.sessionId);
      assert.equal(state.stableText.includes('生理性别：女'), true);
      assert.equal(state.stableText.includes('生理性别：男'), false);
      const preparatonsBefore = state.materialPreparations;

      const begun = await admin.beginEdit('a-loop-edit');
      const committed = await admin.applyEdit('a-loop-edit', {
        identity: { fields: { sex: '男', race: '精灵' } },
        personaBlocks: { blocks: { drive: '下一轮生效的新驱动' } },
        draft: { prose: '下一轮生效的新设定' },
      }, { editId: begun.editId });
      assert.equal(committed.ok, true, JSON.stringify(committed));

      const decision = await preSteps[0]({ agent, messages: [], turn: 1, step: 0 }, async () => ({ kind: 'enter', messages: [] }));
      assert.equal(decision.kind, 'enter');
      assert.equal(state.materialPreparations, preparatonsBefore + 1, 'revision 变化应触发下一轮重新装配材料');
      assert.equal(state.stableText.includes('生理性别：男'), true);
      assert.equal(state.stableText.includes('种族：精灵'), true);
      assert.equal(state.stableText.includes('下一轮生效的新驱动'), true);
      assert.match(state.contextText, /来历与设定：下一轮生效的新设定/);
      assert.equal(state.stableText.includes('生理性别：女'), false);
      assert.equal(state.preparedArchiveRevision, store.readManifest('a-loop-edit').state.revision);
      assert.equal(readBinding(store, 'a-loop-edit').activeSessionId, ready.sessionId);
    } finally {
      if (created !== null) bridge.dispose();
    }
  } finally {
    t.cleanup();
  }
});
