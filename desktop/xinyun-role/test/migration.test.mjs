import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { createArchiveAdmin } from '../lib/archive-admin.js';
import { LoopBridge } from '../index.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { HUMAN_AXIS_IDS } from '../lib/human-init.js';
import { buildSessionLogBlock } from '../lib/session-mirror.js';
import { readMemoryLibrary } from '../lib/memory-store.js';
import { recallMemories } from '../lib/memory-recall.js';
import { createMigrationToolDefinitions } from '../lib/migration-tools.js';
import { verifyChain } from '../../../app/dist/core/memory/blockchain.js';
import { dataDir as realDataDir, makeMachine, makeStore, readJson, tempRoot } from './_fixtures.mjs';

function fakeHost() {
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
      if (options.workspaceId && options.cwd) throw new Error('session.create accepts workspaceId or cwd, not both');
      const id = options.sessionId ?? `sess-${sessions.size + 1}`;
      const record = {
        id, sessionId: id, workspaceId: options.workspaceId ?? null,
        cwd: options.cwd ?? null, agentPreset: options.agentPreset ?? null,
      };
      sessions.set(id, record);
      return { sessionId: id, agentPreset: record.agentPreset };
    },
    get(id) { return sessions.get(id) ?? null; },
    list() { return [...sessions.values()]; },
  };
  return { workspaceRegistry, sessionController };
}

function setup() {
  const t = tempRoot('xinyun-migration-');
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const host = fakeHost();
  const admin = createArchiveAdmin({
    store,
    machine,
    workspaceRegistry: host.workspaceRegistry,
    sessionController: host.sessionController,
    dataDir: realDataDir,
    clock: () => 1790000000,
    nowIso: () => '2026-09-21T00:00:00.000Z',
  });
  return { t, store, machine, admin };
}

const axes = (value) => Object.fromEntries(HUMAN_AXIS_IDS.map((id) => [id, value]));

function makeProfile() {
  return {
    name: '迁移测试',
    sex: '女',
    age: 0,
    race: '',
    appearance: '熟悉的旧样子',
    habit: '说话很轻',
    callTas: ['阿明'],
    taIsWho: ['一起生活的人'],
    iAmWho: ['被记住的人'],
    user: { name: '阿明', sex: '男', birthday: '2000-05-20', callYou: ['阿明'] },
    world: { nature: '山地', culture: '城市' },
    axes: axes(1),
    currentAxes: axes(2),
    memoryChain: [
      {
        level: '时段', seg: '2026-01-05#下午', entries: [
          { at: '2026-01-05 15:00', who: 'user', text: '你记得那天吗' },
          { at: '2026-01-05 15:05', who: 'her', text: '记得，海风很大。' },
        ],
      },
      { level: '天', seg: '2026-01-06', entries: [{ who: 'her', text: '第二天我写了一封信。' }] },
      {
        level: '时段', seg: '2026-01-05#傍晚',
        span: { from: '2026-01-05#傍晚', to: '2026-01-05#深夜' }, entries: [],
      },
    ],
    untimedMemories: ['我不记得具体哪一年，但记得那盏灯。'],
    beliefs: [{ peg: 'F13-P2', text: '我记得普通日子的重要。', status: 'standing', push: { S5: 0.5 } }],
    cognition: {
      self: ['我是一个会把旧事带在身上的人。'],
      user: ['他叫阿明。'],
      world: ['世界像山里的旧城。'],
      relation: ['我们之间有一盏灯。'],
      self_preference: ['我喜欢安静。'],
      self_habit: ['我说话很轻。'],
      user_preference: ['他喜欢雨天。'],
      user_habit: ['他总忘带伞。'],
      appearance: ['我有一双旧眼睛。'],
    },
    notes: [{ text: '记得买盐', pinned: true }],
    lexicon: [{ 说法: '那盏灯', 读法: '我们之间的一盏旧灯', 强弱: 'strong', 类别: '私人约定', audience: '阿明' }],
    diary: [{ at: '2026-01-07 22:00', text: '今天把旧事写进了新纸条。' }],
    unknown: ['不确定他的生日'],
  };
}

test('白板迁移：建空档案/会话 → 角色写自述 → 原地封存 → 普通档案 + 一条动作', async () => {
  const { t, store, admin } = setup();
  try {
    const created = await admin.createMigrationArchive();
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    const sessionId = created.navigation?.sessionId ?? created.sessionId;
    assert.equal(typeof sessionId, 'string');
    let archive = store.get(id);
    assert.equal(archive.manifest.state.sealed, false);
    assert.equal(archive.manifest.state.migration?.active, true);
    assert.equal(archive.manifest.workspace?.workspaceId !== undefined, true);

    const emptyStatus = admin.migrationStatus(id);
    assert.equal(emptyStatus.ok, true);
    assert.ok(emptyStatus.missing.includes('name'));

    const written = await admin.migrationWrite(id, makeProfile());
    assert.equal(written.ok, true, JSON.stringify(written));
    const before = admin.migrationStatus(id);
    assert.equal(before.ok, true);
    assert.deepEqual(before.errors, []);
    assert.deepEqual(before.missing, []);

    const finalized = await admin.migrationFinalize(id, { throughTurn: 3 });
    assert.equal(finalized.ok, true, JSON.stringify(finalized));
    assert.equal(finalized.actionText, '将自己的档案迁移至方寸心云。');
    archive = store.get(id);
    assert.equal(archive.manifest.state.sealed, true);
    assert.equal(archive.manifest.state.migration, undefined);
    assert.equal(archive.manifest.state.migrationLogStartTurn, 4);
    assert.equal(archive.name, '迁移测试');
    assert.equal(archive.manifest.workspace?.workspaceId !== undefined, true);

    const paths = xinyunPaths(store.runtimeDirOf(id));
    const memory = readMemoryLibrary(store.runtimeDirOf(id));
    const action = memory.entries.find((entry) => entry.kind === 'action' && entry.text === '将自己的档案迁移至方寸心云。');
    assert.ok(action, '唯一迁移动作存在');
    assert.equal(action.origin, 'migration');
    assert.equal(action.when, 1790000000);
    assert.equal(memory.entries.filter((entry) => entry.kind === 'action').length, 1, '白板对话不产生其它动作');
    assert.ok(memory.entries.some((entry) => entry.source === 'xinyun:migration' && entry.text === '记得，海风很大。'));
    assert.ok(memory.entries.some((entry) => entry.source === 'xinyun:migration' && entry.text === '我不记得具体哪一年，但记得那盏灯。' && entry.at === undefined));
    const recalledAction = recallMemories({
      runtimeDir: store.runtimeDirOf(id), dataDir: realDataDir, query: '', action: 'migration', now: 1790000000,
    });
    assert.equal(recalledAction.hits.length, 1, '迁移动作可按 action 检索');
    assert.equal(recalledAction.hits[0].text, '将自己的档案迁移至方寸心云。');
    const recalledConversation = recallMemories({
      runtimeDir: store.runtimeDirOf(id), dataDir: realDataDir, query: '海风', kind: 'conversation', now: 1790000000,
    });
    assert.ok(recalledConversation.hits.some((hit) => hit.text === '记得，海风很大。'), '自述旧记忆按对话类检索');

    const chain = readJson(join(store.runtimeDirOf(id), 'topic-store.json'));
    assert.equal(verifyChain(chain.blocks).ok, true);
    assert.equal(chain.blocks.some((block) => block.seg === '2026-01-05#下午'), true);
    assert.equal(chain.blocks.some((block) => block.seg === '2026-01-06'), true);
    assert.equal(chain.blocks.some((block) => block.span?.from === '2026-01-05#傍晚' && block.entries.length === 0), true, '确定的空白时段可落链');
    const beliefs = readJson(join(store.runtimeDirOf(id), 'beliefs.json'));
    assert.equal(beliefs.beliefs.length, 1);
    assert.equal(beliefs.beliefs[0].text, '我记得普通日子的重要。');
    assert.deepEqual(beliefs.beliefs[0].push, { S5: 0.5 });
    const cognition = readJson(paths.cognitionPath);
    assert.ok(cognition.slots.self.some((item) => item.text === '我是一个会把旧事带在身上的人。'));

    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.initParams.axisValues.S5, 66.67);
    assert.equal(snapshot.initParams.axes.S5, 33.33);
    assert.equal(existsSync(join(store.runtimeDirOf(id), 'xinyun', 'migration', 'profile.json')), false, '迁移草稿已清理');
    assert.equal(existsSync(join(store.runtimeDirOf(id), 'diary', '2026-01-07.md')), true);

    // 旧白板对话不在普通日志块里；没有 DSH 行时仍能从链读旧历史，并从最早的旧记忆开始。
    const block = buildSessionLogBlock({
      events: [],
      nowSeconds: 1790000000,
      runtimeDir: store.runtimeDirOf(id),
      dataDir: realDataDir,
    });
    assert.equal(typeof block, 'string');
    assert.match(block, /2026-01-05/u);
    assert.equal(block.includes('新的对话'), false);
    assert.equal(block.includes('迁移测试'), false);
  } finally {
    t.cleanup();
  }
});

test('白板迁移：封存中附加写入失败会回滚，不留下半封存档案', async () => {
  const { t, store, admin } = setup();
  try {
    const created = await admin.createMigrationArchive();
    const id = created.archiveId;
    const profile = { ...makeProfile(), diary: [{ at: '不是时间', text: '写不进去的日记' }] };
    const written = await admin.migrationWrite(id, profile);
    assert.equal(written.ok, true);
    await assert.rejects(
      () => admin.migrationFinalize(id, { throughTurn: 2 }),
      (error) => /at 不合法|日记|迁移/.test(String(error?.message ?? '')),
    );
    const archive = store.get(id);
    assert.equal(archive.manifest.state.sealed, false, '失败后仍回到未封存白板');
    assert.equal(archive.manifest.state.migration?.active, true, '失败后仍可继续迁移');
    assert.equal(archive.manifest.state.migrationLogStartTurn, undefined, '失败后没有留下日志截断标记');
    assert.equal(admin.migrationStatus(id).ok, true, '草稿仍在，可修正后重试');
  } finally {
    t.cleanup();
  }
});

test('白板迁移会话：系统提示就是迁移指导；开场占位不触发写入', async () => {
  const { t, store, admin } = setup();
  try {
    const created = await admin.createMigrationArchive();
    const id = created.archiveId;
    const runtimeDir = store.runtimeDirOf(id);
    const bridge = new LoopBridge({
      store,
      dataDir: realDataDir,
      io: store.io,
      clock: () => 1790000000,
      nowIso: () => '2026-09-21T00:00:00.000Z',
      migrationAdmin: admin,
    });
    const state = {
      archiveId: id,
      runtimeDir,
      sessionId: created.navigation?.sessionId ?? created.sessionId,
      aborted: false,
      stableText: '',
      stableHash: null,
      promptContextText: '',
      contextText: '',
      gaps: [],
      materialsReady: false,
      preparedArchiveRevision: null,
      preparedQueryText: '',
      lastLogBlock: null,
      preparedWorldSection: null,
      materialPreparations: 0,
    };
    await bridge._prepareMaterials(state, { firstRound: true, reason: 'test', toolsEnabled: true });
    assert.match(state.stableText, /你要在一个空档案里，把自己写回来/u);
    assert.match(state.stableText, /migration_write/u);
    assert.equal(state.materialsReady, true);

    const [write] = createMigrationToolDefinitions({
      archiveId: id,
      admin,
      getBoundState: () => ({ turnDraft: { opening: true } }),
    });
    const blocked = await write.execute({ json: JSON.stringify({ name: '不该写' }) });
    assert.equal(blocked.ok, false);
    assert.match(blocked.reason, /开场占位/u);
  } finally {
    t.cleanup();
  }
});

test('迁移工具输出清洗：finish 的嵌套 undefined 不会让 DSH 报 value is not lossless JSON', async () => {
  const outcome = {
    ok: true,
    archiveId: 'a-migrated',
    name: '小云',
    encrypted: undefined,
    extras: { profile: { kept: true } },
    titleSync: { ok: true, renamed: true, error: undefined },
    navigation: { sessionId: 'sess-1', workspaceId: 'ws-1', detail: undefined },
    migration: { active: false, completedAtEpochSeconds: 1 },
  };
  const admin = { migrationFinalize: async () => outcome };
  const tools = createMigrationToolDefinitions({
    archiveId: 'a-migrated',
    admin,
    getBoundState: () => ({ turnDraft: { turn: 2 } }),
  });
  const finish = tools.find((tool) => tool.name === 'migration_finish');
  assert.ok(finish);
  const out = await finish.execute({});
  assert.equal(out.ok, true);
  assert.match(out.content, /已经封存/u);
  assert.equal(Object.hasOwn(out, 'encrypted'), false);
  const visit = (value, path) => {
    assert.notEqual(value, undefined, `${path} 不能是 undefined`);
    if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) visit(child, `${path}.${key}`);
    }
  };
  visit(out, 'out');
});
