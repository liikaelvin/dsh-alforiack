import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SELF_EDIT_TOOL,
  EDIT_COGNITION_TYPES,
  ALLOWED_ACTIONS,
  COGNITION_EDIT_SLOTS,
  SELF_EDIT_GAPS,
  applySelfEdit,
  isSelfEditAllowed,
} from '../lib/self-edit.js';
import { executeArchiveSelfEdit } from '../lib/self-edit-store.js';
import { createArchiveAdmin } from '../lib/archive-admin.js';
import { createArchiveAdminHttp, dispatchArchiveAdminRequest } from '../lib/archive-admin-http.js';
import { buildSpeechPrompt } from '../lib/speech-prompt.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { HUMAN_AXIS_IDS, USER_NAME_COGNITION_ID } from '../lib/human-init.js';
import { tempRoot, makeStore, makeMachine, dataDir } from './_fixtures.mjs';

const testDir = dirname(fileURLToPath(import.meta.url));

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function makeFakeHost() {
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
      return record;
    },
    get(id) { return sessions.get(id) ?? null; },
    list() { return [...sessions.values()]; },
  };
  return { workspaceRegistry, sessionController };
}

function setup(prefix) {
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
  return { t, store, machine, admin };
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
    memory: '她记得雨天\n她记得那盏灯\n她记得雨天',
    ...overrides,
  };
}

function listFiles(root, current = root, acc = []) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) listFiles(root, full, acc);
    else acc.push(relative(root, full).split(sep).join('/'));
  }
  return acc.sort();
}

function snapshotTree(root) {
  const map = new Map();
  for (const rel of listFiles(root)) map.set(rel, readFileSync(join(root, rel), 'utf8'));
  return map;
}

function assertSameTree(before, after, message) {
  assert.deepEqual([...after.keys()], [...before.keys()], `${message}：文件清单不应变化`);
  for (const [rel, content] of before) {
    assert.equal(after.get(rel), content, `${message}：${rel} 不应被改写`);
  }
}

function callOf(args, tool = SELF_EDIT_TOOL) {
  return { tool, args };
}

test('权限封存权限表：与原软件 model-tools 逐项一致，memory/objective/identity 一律拒绝', () => {
  assert.deepEqual([...EDIT_COGNITION_TYPES], [
    'note', 'diary', 'self', 'user', 'relation',
    'self_preference', 'self_habit', 'user_preference', 'user_habit',
    'appearance', 'name', 'user_name', 'user_gender', 'user_birth_month',
  ]);
  assert.deepEqual(Object.fromEntries(Object.entries(ALLOWED_ACTIONS).map(([k, v]) => [k, [...v]])), {
    note: ['list', 'write', 'edit', 'delete', 'pin'],
    diary: ['write'],
    self: ['list', 'write', 'edit', 'delete'],
    user: ['list', 'write', 'edit', 'delete'],
    relation: ['list', 'write', 'edit', 'delete'],
    self_preference: ['list', 'write', 'edit', 'delete'],
    self_habit: ['list', 'write', 'edit', 'delete'],
    user_preference: ['list', 'write', 'edit', 'delete'],
    user_habit: ['list', 'write', 'edit', 'delete'],
    appearance: ['list', 'write', 'edit', 'delete'],
    name: ['write', 'delete'],
    user_name: ['write', 'delete'],
    user_gender: ['write', 'delete'],
    user_birth_month: ['write', 'delete'],
  });
  assert.equal(isSelfEditAllowed('note', 'pin'), true);
  assert.equal(isSelfEditAllowed('relation', 'pin'), false);
  assert.equal(isSelfEditAllowed('memory', 'write'), false);

  for (const [type, pattern] of [['memory', /记忆/u], ['objective', /客观/u], ['identity', /稳定身份/u]]) {
    const out = applySelfEdit(callOf({ type, action: 'write', text: '不该写进去' }), { at: 1790000000, cognition: null, side: null });
    assert.equal(out.ok, false, `${type} 必须拒绝`);
    assert.match(out.reason, pattern);
    assert.equal(out.changed.cognition, false);
    assert.equal(out.changed.side, false);
  }
  const unknown = applySelfEdit(callOf({ type: 'world', action: 'write', text: 'x' }), { at: 1 });
  assert.equal(unknown.ok, false);
  assert.match(unknown.reason, /不在可改范围/u);
  // 越权动作（relation 没有 pin / diary 没有 delete）
  assert.equal(applySelfEdit(callOf({ type: 'relation', action: 'pin', id: 'x' }), { at: 1 }).ok, false);
  assert.equal(applySelfEdit(callOf({ type: 'diary', action: 'delete', id: 'x' }), { at: 1 }).ok, false);

  // objective 行不可改/删；belief 慢改需 basisVersion 严格递增
  const doc = {
    schema: 'cognition-store/v1',
    slots: {
      self: [{ id: 'obj-1', text: '客观档案来源', mutability: 'objective', basis: [] }],
      user: [{ id: 'bel-1', text: '信念旧值', mutability: 'belief', basis: [], basisVersion: 2 }],
    },
  };
  const objEdit = applySelfEdit(callOf({ type: 'self', action: 'edit', id: 'obj-1', text: '改客观' }), { cognition: doc, at: 1790000000 });
  assert.equal(objEdit.ok, false);
  assert.match(objEdit.reason, /COG-REFUSE-OBJECTIVE-WRITE/u);
  assert.deepEqual(objEdit.cognition, doc);
  assert.equal(applySelfEdit(callOf({ type: 'self', action: 'delete', id: 'obj-1' }), { cognition: doc, at: 1 }).ok, false);

  const noVersion = applySelfEdit(callOf({ type: 'user', action: 'edit', id: 'bel-1', text: '信念新值' }), { cognition: doc, at: 1790000000 });
  assert.equal(noVersion.ok, false);
  assert.match(noVersion.reason, /COG-REFUSE-BELIEF-SLOW-CHANGE/u);
  const staleVersion = applySelfEdit(callOf({ type: 'user', action: 'edit', id: 'bel-1', text: '信念新值', basisVersion: 2 }), { cognition: doc, at: 1790000000 });
  assert.equal(staleVersion.ok, false);
  const slowOk = applySelfEdit(callOf({ type: 'user', action: 'edit', id: 'bel-1', text: '信念新值', basisVersion: 3 }), { cognition: doc, at: 1790000000 });
  assert.equal(slowOk.ok, true, slowOk.reason);
  assert.equal(slowOk.cognition.slots.user[0].text, '信念新值');
  assert.equal(slowOk.cognition.slots.user[0].basisVersion, 3);
  assert.equal(doc.slots.user[0].text, '信念旧值', '纯函数不得改入参');
});

test('权限封存权限表：认知八槽 list/write/edit/delete 可用且先读后写、便签可用、日记只允许 write（空/缺 at 拒）', () => {
  for (const slot of COGNITION_EDIT_SLOTS) {
    const at = 1790000000;
    const w = applySelfEdit(callOf({ type: slot, action: 'write', text: `关于${slot}` }), { at, cognition: null, side: null });
    assert.equal(w.ok, true, `${slot} write 应允许：${w.reason}`);
    const id = w.result.id;
    const l = applySelfEdit(callOf({ type: slot, action: 'list' }), { at, cognition: w.cognition, side: null });
    assert.equal(l.ok, true);
    assert.equal(l.result.rows.some((row) => row.id === id && row.text === `关于${slot}`), true);
    const e = applySelfEdit(callOf({ type: slot, action: 'edit', id, text: `改后${slot}` }), { at, cognition: w.cognition, side: null });
    assert.equal(e.ok, true, `${slot} edit 应允许：${e.reason}`);
    assert.equal(e.cognition.slots[slot][0].text, `改后${slot}`);
    const d = applySelfEdit(callOf({ type: slot, action: 'delete', id }), { at, cognition: e.cognition, side: null });
    assert.equal(d.ok, true, `${slot} delete 应允许：${d.reason}`);
    assert.equal(d.cognition.slots[slot].length, 0);
  }

  // 先读后写：不存在的 id 直接改/删 ⇒ 拒绝且文档原样
  const baseDoc = { schema: 'cognition-store/v1', slots: { self: [{ id: 's-1', text: '原值', mutability: 'stance', basis: [] }] } };
  const missingEdit = applySelfEdit(callOf({ type: 'self', action: 'edit', id: 'nope', text: '猜一个' }), { at: 1790000000, cognition: baseDoc });
  assert.equal(missingEdit.ok, false);
  assert.match(missingEdit.reason, /先读再写/u);
  assert.deepEqual(missingEdit.cognition, baseDoc);
  const missingDelete = applySelfEdit(callOf({ type: 'self', action: 'delete', id: 'nope' }), { at: 1790000000, cognition: baseDoc });
  assert.equal(missingDelete.ok, false);
  assert.match(missingDelete.reason, /先读再写/u);
  assert.deepEqual(missingDelete.cognition, baseDoc);
  const readFirstOk = applySelfEdit(callOf({ type: 'self', action: 'edit', id: 's-1', text: '改已有' }), { at: 1790000000, cognition: baseDoc });
  assert.equal(readFirstOk.ok, true);
  assert.equal(readFirstOk.cognition.slots.self[0].text, '改已有');

  // name：只留一个名字；去「我叫」前缀；delete 清空
  const n1 = applySelfEdit(callOf({ type: 'name', action: 'write', text: '我叫蓝安安' }), { at: 1, cognition: null });
  assert.equal(n1.ok, true, n1.reason);
  assert.deepEqual(n1.cognition.slots.self.filter((row) => row.id.startsWith('name:')), [
    { id: 'name:蓝安安', text: '我叫蓝安安', mutability: 'stance', basis: [] },
  ]);
  const n2 = applySelfEdit(callOf({ type: 'name', action: 'write', text: '安安' }), { at: 1, cognition: n1.cognition });
  assert.equal(n2.ok, true);
  const names = n2.cognition.slots.self.filter((row) => row.id.startsWith('name:'));
  assert.equal(names.length, 1);
  assert.equal(names[0].id, 'name:安安');
  const cleared = applySelfEdit(callOf({ type: 'name', action: 'delete' }), { at: 1, cognition: n2.cognition });
  assert.equal(cleared.ok, true);
  assert.equal(cleared.cognition.slots.self.some((row) => row.id.startsWith('name:')), false);
  assert.equal(applySelfEdit(callOf({ type: 'name', action: 'write', text: '   ' }), { at: 1 }).ok, false);

  // 便签：写/列/改/置顶/删 + 先读后写 + 上限/字数
  const noteAt = 1790000000;
  const blankSide = { version: 'cognition-side/v3', notes: [] };
  const nw = applySelfEdit(callOf({ type: 'note', action: 'write', text: '他说喜欢下雨。', about: 'user' }), { at: noteAt, side: blankSide });
  assert.equal(nw.ok, true, nw.reason);
  assert.equal(nw.changed.side, true);
  const noteId = nw.result.id;
  const nl = applySelfEdit(callOf({ type: 'note', action: 'list' }), { at: noteAt, side: nw.side });
  assert.equal(nl.ok, true);
  assert.equal(nl.result.notes.length, 1);
  assert.equal(nl.result.notes[0].text, '他说喜欢下雨。');
  assert.equal(nl.changed.side, false);
  const ne = applySelfEdit(callOf({ type: 'note', action: 'edit', id: noteId, text: '他说喜欢雨夜。', pinned: true }), { at: noteAt, side: nw.side });
  assert.equal(ne.ok, true, ne.reason);
  assert.equal(ne.side.notes[0].text, '他说喜欢雨夜。');
  assert.equal(ne.side.notes[0].pinned, true);
  const np = applySelfEdit(callOf({ type: 'note', action: 'pin', id: noteId, pinned: false }), { at: noteAt, side: ne.side });
  assert.equal(np.ok, true);
  assert.equal(np.side.notes[0].pinned, false);
  const missingPin = applySelfEdit(callOf({ type: 'note', action: 'pin', id: 'missing', pinned: true }), { at: noteAt, side: np.side });
  assert.equal(missingPin.ok, false);
  assert.match(missingPin.reason, /先读再写/u);
  const nd = applySelfEdit(callOf({ type: 'note', action: 'delete', id: noteId }), { at: noteAt, side: np.side });
  assert.equal(nd.ok, true);
  assert.equal(nd.side.notes.length, 0);
  const tooLong = applySelfEdit(callOf({ type: 'note', action: 'write', text: '字'.repeat(201) }), { at: noteAt, side: blankSide });
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.reason, /超过上限/u);

  // 日记：权限表只允许 write（无 edit/delete/pin）；纯层放行，落盘由 self-edit-store 调 diary-store 追加
  const diary = applySelfEdit(callOf({ type: 'diary', action: 'write', text: '今天下雨' }), { at: 1 });
  assert.equal(diary.ok, true, diary.reason);
  assert.equal(diary.changed.diary, true);
  assert.equal(diary.changed.cognition, false);
  assert.equal(diary.changed.side, false);
  assert.equal(applySelfEdit(callOf({ type: 'diary', action: 'write', text: '   ' }), { at: 1 }).ok, false);
  assert.equal(applySelfEdit(callOf({ type: 'diary', action: 'write', text: '今天下雨' }), {}).ok, false);
  for (const action of ['list', 'edit', 'delete', 'pin']) {
    assert.equal(applySelfEdit(callOf({ type: 'diary', action, id: '2020-01-01', text: '改过去' }), { at: 1 }).ok, false);
  }
  assert.equal(SELF_EDIT_GAPS.some((gap) => gap.includes('diary')), false);
});

test('权限封存 user_name：写 user 槽 cog-user-name（单名/stance/空名拒）、delete 先读后写、不碰其它槽与 memory/objective/identity', () => {
  const baseDoc = {
    schema: 'cognition-store/v1',
    slots: {
      self: [{ id: 'self-1', text: '她喜欢雨天', mutability: 'stance', basis: [] }],
      relation: [{ id: 'rel-1', text: '朋友', mutability: 'stance', basis: [] }],
      user: [{ id: 'cog-archive-user-name', text: '他的名字：阿明', mutability: 'stance', basis: [] }],
    },
  };
  const at = 1790000000;

  // write：确定性 id cog-user-name；text=他的名字：X；stance；只留一条；旧档案来源条目不删。
  const w1 = applySelfEdit(callOf({ type: 'user_name', action: 'write', text: 'Kaelvin' }), { at, cognition: baseDoc });
  assert.equal(w1.ok, true, w1.reason);
  assert.equal(w1.changed.cognition, true);
  assert.equal(w1.changed.side, false);
  assert.equal(w1.result.name, 'Kaelvin');
  const rows1 = w1.cognition.slots.user.filter((row) => row.id === 'cog-user-name');
  assert.deepEqual(rows1, [{ id: 'cog-user-name', text: '他的名字：Kaelvin', mutability: 'stance', basis: [] }]);
  assert.equal(w1.cognition.slots.user.some((row) => row.id === 'cog-archive-user-name' && row.text === '他的名字：阿明'), true);
  assert.deepEqual(w1.cognition.slots.self, baseDoc.slots.self);
  assert.deepEqual(w1.cognition.slots.relation, baseDoc.slots.relation);
  assert.equal(baseDoc.slots.user.some((row) => row.id === 'cog-user-name'), false, '纯函数不得改入参');

  // 单名：再次 write 抽取裸名字/带前缀句子，替换旧 cog-user-name，只留一条。
  const w2 = applySelfEdit(callOf({ type: 'user_name', action: 'write', text: '他叫 Kaelvin，我习惯喊他老大' }), { at: at + 1, cognition: w1.cognition });
  assert.equal(w2.ok, true, w2.reason);
  const rows2 = w2.cognition.slots.user.filter((row) => row.id === 'cog-user-name');
  assert.equal(rows2.length, 1);
  assert.equal(rows2[0].text, '他的名字：Kaelvin');
  const w3 = applySelfEdit(callOf({ type: 'user_name', action: 'write', text: '名字：凯文' }), { at: at + 2, cognition: w2.cognition });
  assert.equal(w3.ok, true, w3.reason);
  assert.equal(w3.cognition.slots.user.filter((row) => row.id === 'cog-user-name').length, 1);
  assert.equal(w3.cognition.slots.user.find((row) => row.id === 'cog-user-name').text, '他的名字：凯文');

  // 拒绝：空名/纯前缀/整句/不允许的 action。
  for (const text of ['', '   ', '名字：', '他叫', '今天天气不错，没有名字', '他喜欢下雨。']) {
    const denied = applySelfEdit(callOf({ type: 'user_name', action: 'write', text }), { at, cognition: w3.cognition });
    assert.equal(denied.ok, false, `text=${JSON.stringify(text)} 应拒绝`);
    assert.deepEqual(denied.cognition, w3.cognition);
  }
  for (const action of ['list', 'edit', 'pin']) {
    assert.equal(applySelfEdit(callOf({ type: 'user_name', action }), { at, cognition: w3.cognition }).ok, false);
  }

  // delete：先读后写（有条目才删除）；删的是 cog-user-name，其它条目保留；再删拒绝。
  const d1 = applySelfEdit(callOf({ type: 'user_name', action: 'delete' }), { at, cognition: w3.cognition });
  assert.equal(d1.ok, true, d1.reason);
  assert.equal(d1.cognition.slots.user.some((row) => row.id === 'cog-user-name'), false);
  assert.equal(d1.cognition.slots.user.some((row) => row.id === 'cog-archive-user-name'), true);
  const d2 = applySelfEdit(callOf({ type: 'user_name', action: 'delete' }), { at, cognition: d1.cognition });
  assert.equal(d2.ok, false);
  assert.match(d2.reason, /先读再写/u);
  assert.deepEqual(d2.cognition, d1.cognition);

  // 仍不写 memory/objective/identity。
  for (const type of ['memory', 'objective', 'identity']) {
    const out = applySelfEdit(callOf({ type, action: 'write', text: '不该写' }), { at, cognition: w3.cognition });
    assert.equal(out.ok, false);
  }
});

test('权限封存角色自改：user_name 写/删同步查看页当前有效名与提示词用户事实、保留档案初始值', async () => {
  const { t, store, admin } = setup('xinyun-self-edit-uname-');
  try {
    const created = await admin.createHumanArchive(makeHuman({
      user: { name: '', sex: '男', birthday: '2000-05-20', callYou: [] },
    }));
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    const runtimeDir = store.runtimeDirOf(id);
    const paths = xinyunPaths(runtimeDir);
    const deadBefore = readFileSync(paths.deadArchivePath, 'utf8');

    const initialView = await admin.getArchiveView(id);
    assert.equal(initialView.user.name, '未命名');
    assert.equal(initialView.user.initialName, '未命名');
    assert.equal(initialView.user.nameChanged, false);

    const written = await executeArchiveSelfEdit(store, id, callOf({ type: 'user_name', action: 'write', text: 'Kaelvin' }), { at: 1790000120 });
    assert.equal(written.ok, true, written.reason);
    assert.deepEqual(written.changedFiles, ['cognition.json']);
    assert.equal(readJson(paths.cognitionPath).slots.user.some((row) => row.id === 'cog-user-name' && row.text === '他的名字：Kaelvin' && row.mutability === 'stance'), true);
    assert.equal(readFileSync(paths.deadArchivePath, 'utf8'), deadBefore, '角色不得改写封存档案');

    const view = await admin.getArchiveView(id);
    assert.equal(view.user.name, 'Kaelvin');
    assert.equal(view.user.initialName, '未命名');
    assert.equal(view.user.nameChanged, true);
    assert.equal(view.cognition.userName.displayName, 'Kaelvin');
    assert.equal(view.cognition.userName.currentText, '他的名字：Kaelvin');
    assert.equal(view.cognition.userName.effectiveText, '他的名字：Kaelvin');
    assert.equal(view.cognition.userName.initialText, null);
    assert.equal(view.cognition.userName.hasArchiveName, false);
    assert.equal(view.cognition.userName.changed, true);
    assert.match(view.cognition.userName.note, /封存档案未被改写/u);
    assert.equal(JSON.stringify(view).includes('cog-user-name'), false, '查看页不得暴露内部条目 id');

    const prompt = await buildSpeechPrompt({ runtimeDir, dataDir });
    const stateUser = prompt.blocks.find((block) => block.id === 'state-user');
    assert.ok(stateUser, '提示词应有对方档案块');
    assert.match(stateUser.text, /^名字：Kaelvin$/mu);
    assert.equal(stateUser.text.includes('未命名'), false);

    const deleted = await executeArchiveSelfEdit(store, id, callOf({ type: 'user_name', action: 'delete' }), { at: 1790000121 });
    assert.equal(deleted.ok, true, deleted.reason);
    const viewAfterDelete = await admin.getArchiveView(id);
    assert.equal(viewAfterDelete.user.name, '未命名');
    assert.equal(viewAfterDelete.cognition.userName.currentText, null);
    assert.equal(viewAfterDelete.cognition.userName.changed, false);
  } finally {
    t.cleanup();
  }
});

test('权限封存角色自改：改名/改 user 认知同步查看页与提示词、查看不改盘、编辑档案保留权限', async () => {
  const { t, store, admin } = setup('xinyun-self-edit-');
  try {
    const created = await admin.createHumanArchive(makeHuman());
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    const runtimeDir = store.runtimeDirOf(id);
    const paths = xinyunPaths(runtimeDir);
    const deadBefore = readFileSync(paths.deadArchivePath, 'utf8');
    const manifestBefore = readJson(paths.manifestPath);

    // 1) 角色改名：写 self 槽 name:<新名>，只留一个名字
    const renamed = await executeArchiveSelfEdit(store, id, callOf({ type: 'name', action: 'write', text: '蓝安安' }), { at: 1790000100 });
    assert.equal(renamed.ok, true, renamed.reason);
    assert.deepEqual(renamed.changedFiles, ['cognition.json']);
    assert.equal(readJson(paths.deadArchivePath).fields.name, '小云', '角色改名不得改写封存档案字段');
    assert.equal(readFileSync(paths.deadArchivePath, 'utf8'), deadBefore);
    assert.equal(readJson(paths.manifestPath).state.sealHash, manifestBefore.state.sealHash);

    // 查看页：当前有效名=新名，初始名保留对照；提示词取名与查看页一致
    const viewAfterName = await admin.getArchiveView(id);
    assert.equal(viewAfterName.basic.name, '蓝安安');
    assert.equal(viewAfterName.basic.initialName, '小云');
    assert.equal(viewAfterName.basic.nameChanged, true);
    assert.equal(viewAfterName.name, '蓝安安');
    assert.equal(viewAfterName.cognition.name.initialName, '小云');
    assert.equal(viewAfterName.cognition.name.currentName, '蓝安安');
    assert.equal(viewAfterName.cognition.name.changed, true);
    const prompt = await buildSpeechPrompt({ runtimeDir, dataDir });
    const stateSelf = prompt.blocks.find((block) => block.id === 'state-self');
    assert.ok(stateSelf, '提示词应有当前身份块');
    assert.match(stateSelf.text, /^名字：蓝安安$/mu, '提示词取名应与查看页当前有效名一致');
    assert.equal(stateSelf.text.includes('名字：小云'), false);

    // 2) 角色改 user 认知：查看页当前有效值同步显示，初始值保留
    const userRow = readJson(paths.cognitionPath).slots.user.find((row) => row.id === USER_NAME_COGNITION_ID);
    assert.ok(userRow);
    const editedUser = await executeArchiveSelfEdit(store, id, callOf({
      type: 'user', action: 'edit', id: USER_NAME_COGNITION_ID, text: '他的名字：阿明（她私下叫他明明）',
    }), { at: 1790000101 });
    assert.equal(editedUser.ok, true, editedUser.reason);
    const viewAfterUser = await admin.getArchiveView(id);
    assert.equal(viewAfterUser.user.name, '阿明', '档案初始用户名保留');
    assert.equal(viewAfterUser.cognition.userName.initialText, '他的名字：阿明');
    assert.equal(viewAfterUser.cognition.userName.currentText, '他的名字：阿明（她私下叫他明明）');
    assert.equal(viewAfterUser.cognition.userName.effectiveText, '他的名字：阿明（她私下叫他明明）');
    assert.equal(viewAfterUser.cognition.userName.changed, true);
    const userEntry = viewAfterUser.cognition.entries.find((entry) => entry.initialText === '他的名字：阿明');
    assert.equal(userEntry.currentText, '他的名字：阿明（她私下叫他明明）');
    assert.equal(userEntry.changed, true);

    // 3) 角色写一条自写认知 + 一张便签
    const selfWrite = await executeArchiveSelfEdit(store, id, callOf({ type: 'self', action: 'write', text: '她喜欢雨天' }), { at: 1790000102 });
    assert.equal(selfWrite.ok, true, selfWrite.reason);
    const selfRowId = selfWrite.result.id;
    const noteWrite = await executeArchiveSelfEdit(store, id, callOf({ type: 'note', action: 'write', text: '他说喜欢下雨。', about: 'user' }), { at: 1790000103 });
    assert.equal(noteWrite.ok, true, noteWrite.reason);
    assert.deepEqual(noteWrite.changedFiles, ['cognition-side.json']);
    assert.equal(readJson(paths.cognitionSidePath).notes.length, 1);

    // 4) 查看页不改盘（host + HTTP 路由），封存档案字段仍未改写
    const beforeView = snapshotTree(store.workspacePathOf(id));
    const httpView = await dispatchArchiveAdminRequest(createArchiveAdminHttp(admin).handlers, {
      method: 'GET', path: `/xinyun/archives/${encodeURIComponent(id)}/view`,
    });
    assert.equal(httpView.status, 200, JSON.stringify(httpView.body));
    assert.equal(httpView.body.view.basic.name, '蓝安安');
    assert.equal(httpView.body.view.cognition.userName.effectiveText, '他的名字：阿明（她私下叫他明明）');
    const afterView = snapshotTree(store.workspacePathOf(id));
    assertSameTree(beforeView, afterView, '角色自改后查看');
    assert.equal(readFileSync(paths.deadArchivePath, 'utf8'), deadBefore);
    assert.equal(JSON.stringify(httpView.body.view).includes('name:蓝安安'), false, '查看页不暴露内部条目 id');
    assert.equal(/"id"\s*:/u.test(JSON.stringify(httpView.body.view)), false);

    // 5) 用户显式编辑档案（改名/用户名）仍保留权限边界与角色自写条目
    const deadNow = readJson(paths.deadArchivePath);
    const editedArchive = await admin.applyEdit(id, {
      deadArchive: {
        persona: '名字：小晴\n自称：我\n她的生日：2026-12-15',
        fields: { ...deadNow.fields, name: '小晴', user_name: '阿强' },
      },
    });
    assert.equal(editedArchive.ok, true, JSON.stringify(editedArchive));
    const afterEditCog = readJson(paths.cognitionPath);
    assert.equal(afterEditCog.slots.self.some((row) => row.id === 'name:蓝安安'), true, '编辑档案保留角色自写的名字');
    assert.equal(afterEditCog.slots.self.some((row) => row.id === selfRowId), true, '编辑档案保留角色自写认知');
    assert.equal(afterEditCog.slots.user.some((row) => row.id === USER_NAME_COGNITION_ID && row.text === '他的名字：阿强'), true);
    const viewAfterEdit = await admin.getArchiveView(id);
    assert.equal(viewAfterEdit.basic.initialName, '小晴', '档案初始名随显式编辑更新');
    assert.equal(viewAfterEdit.basic.name, '蓝安安', '角色自改名字作为当前有效名仍生效');
    assert.equal(viewAfterEdit.cognition.userName.currentText, '他的名字：阿强');

    // 编辑后权限表仍生效：可继续自改、仍拒绝越权
    const renamedAgain = await executeArchiveSelfEdit(store, id, callOf({ type: 'name', action: 'write', text: '安安' }), { at: 1790000104 });
    assert.equal(renamedAgain.ok, true, renamedAgain.reason);
    const afterSecondName = readJson(paths.cognitionPath);
    assert.equal(afterSecondName.slots.self.filter((row) => row.id.startsWith('name:')).length, 1);
    assert.equal(afterSecondName.slots.self.some((row) => row.id === 'name:安安'), true);
    const denied = await executeArchiveSelfEdit(store, id, callOf({ type: 'memory', action: 'write', text: '想改记忆' }), { at: 1790000105 });
    assert.equal(denied.ok, false);
    assert.match(denied.reason, /记忆/u);
    const deniedIdentity = await executeArchiveSelfEdit(store, id, callOf({ type: 'identity', action: 'write', text: '想改身份' }), { at: 1790000105 });
    assert.equal(deniedIdentity.ok, false);
    assert.match(deniedIdentity.reason, /稳定身份/u);
    const viewFinal = await admin.getArchiveView(id);
    assert.equal(viewFinal.basic.name, '安安');
    assert.equal(viewFinal.basic.initialName, '小晴');
    assert.equal(viewFinal.basic.nameChanged, true);

    // 静态常量/导出可被后续接线复用
    assert.equal(existsSync(join(testDir, '..', 'lib', 'self-edit-store.js')), true);
  } finally {
    t.cleanup();
  }
});
