import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createArchiveAdmin } from '../lib/archive-admin.js';
import { createArchiveAdminHttp, dispatchArchiveAdminRequest, ARCHIVE_ADMIN_ROUTES } from '../lib/archive-admin-http.js';
import { syncArchiveCognition, deriveArchiveCognitions, parseUserNameFromText, resolveEffectiveUserName, resolveEffectiveAddressTerms } from '../lib/archive-view.js';
import { executeArchiveSelfEdit } from '../lib/self-edit-store.js';
import { HUMAN_AXIS_IDS, USER_NAME_COGNITION_ID, RACE_APPEARANCE_COGNITION_ID } from '../lib/human-init.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { buildSpeechPrompt } from '../lib/speech-prompt.js';
import { tempRoot, makeStore, makeMachine, readJson, dataDir } from './_fixtures.mjs';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(testDir, '..');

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
  return { workspaceRegistry, sessionController, workspaces, sessions };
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
  return { t, store, machine, host, admin };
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

test('M3-SOT 用户名字填/空两种行为：填了写档案+认知，空名显示「未命名」且不编造认知', async () => {
  const { t, store, admin } = setup('xinyun-sot-name-');
  try {
    const filled = await admin.createHumanArchive(makeHuman());
    assert.equal(filled.ok, true, JSON.stringify(filled));
    const id = filled.archiveId;
    const paths = xinyunPaths(store.runtimeDirOf(id));

    const dead = readJson(paths.deadArchivePath);
    assert.equal(dead.fields.user_name, '阿明');
    const draft = readJson(paths.draftPath);
    assert.equal(draft.archive.user_name, '阿明');
    const archiveDraft = readJson(paths.archiveDraftPath);
    assert.match(archiveDraft.archive.blocks.user, /名字：阿明/u);
    const cognition = readJson(paths.cognitionPath);
    const userEntry = cognition.slots.user.find((row) => row.id === USER_NAME_COGNITION_ID);
    assert.deepEqual(userEntry, {
      id: USER_NAME_COGNITION_ID,
      text: '他的名字：阿明',
      mutability: 'stance',
      basis: [],
    });

    const view = await admin.getArchiveView(id);
    assert.equal(view.readOnly, true);
    assert.equal(view.sealed, true);
    assert.equal(view.basic.name, '小云');
    assert.equal(view.basic.sex, '女');
    assert.equal(view.basic.race, '明日方舟-菲林');
    assert.equal(view.basic.age, '17 岁');
    assert.match(view.basic.appearance, /银发金瞳/u);
    assert.equal(view.basic.habit, '说话很轻');
    assert.equal(view.axes.length, 15);
    assert.equal(view.axes.some((axis) => axis.pole !== '未设置'), true);
    assert.equal(view.world.nature, '山地');
    assert.equal(view.world.culture, '城市');
    assert.equal(view.user.name, '阿明');
    assert.deepEqual(view.relation.sheTreatsYouAs, ['主人', '朋友']);
    assert.deepEqual(view.relation.youTreatHerAs, ['女仆']);
    assert.deepEqual(view.initialMemories, ['她记得雨天', '她记得那盏灯']);
    assert.equal(view.cognition.userName.initialText, '他的名字：阿明');
    assert.equal(view.cognition.userName.currentText, '他的名字：阿明');
    assert.equal(view.cognition.userName.changed, false);
    assert.equal(view.cognition.entries.some((entry) => entry.initialText === '他的名字：阿明' && entry.changed === false), true);

    // 绝不显示内部 JSON/ID（archiveId、workspaceId、sessionId、条目 id 等）
    const serialized = JSON.stringify(view);
    assert.equal(serialized.includes(id), false);
    assert.equal(/"id"\s*:/u.test(serialized), false);
    assert.equal(serialized.includes('cog-'), false);
    assert.equal(serialized.includes('workspaceId'), false);
    assert.equal(serialized.includes('sessionId'), false);

    // 只读查看不改盘（host 方法 + HTTP 路由）
    const before = snapshotTree(store.workspacePathOf(id));
    const viaHttp = await dispatchArchiveAdminRequest(createArchiveAdminHttp(admin).handlers, {
      method: 'GET', path: `/xinyun/archives/${encodeURIComponent(id)}/view`,
    });
    assert.equal(viaHttp.status, 200, JSON.stringify(viaHttp.body));
    assert.equal(viaHttp.body.ok, true);
    assert.equal(viaHttp.body.view.user.name, '阿明');
    const after = snapshotTree(store.workspacePathOf(id));
    assertSameTree(before, after, '只读查看');
    assert.equal(ARCHIVE_ADMIN_ROUTES.some((route) => route.method === 'GET' && route.path === '/xinyun/archives/:id/view'), true);

    // 空用户名字 + 空角色名：显示「未命名」，且不编造用户名认知条目
    const blank = await admin.createHumanArchive(makeHuman({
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
    const blankId = blank.archiveId;
    const blankPaths = xinyunPaths(store.runtimeDirOf(blankId));
    const blankCognition = existsSync(blankPaths.cognitionPath) ? readJson(blankPaths.cognitionPath) : { slots: {} };
    const blankRows = Object.values(blankCognition.slots).flat();
    assert.equal(blankRows.some((row) => row.id === USER_NAME_COGNITION_ID || String(row.text).includes('他的名字')), false);
    const blankView = await admin.getArchiveView(blankId);
    assert.equal(blankView.basic.name, '未命名');
    assert.equal(blankView.user.name, '未命名');
    assert.equal(blankView.cognition.userName.displayName, '未命名');
    assert.equal(blankView.cognition.userName.hasArchiveName, false);
    assert.equal(blankView.cognition.userName.initialText, null);
    assert.equal(blankView.cognition.userName.currentText, null);
    assert.equal(blankView.cognition.userName.changed, false);
    assert.equal(blankView.cognition.entries.some((entry) => entry.initialText && entry.initialText.includes('他的名字')), false);
  } finally {
    t.cleanup();
  }
});

test('M3-SOT 编辑同步：改用户名/角色名/种族重派生认知（幂等、保留角色自写条目、运行数据不变）', async () => {
  const { t, store, admin } = setup('xinyun-sot-edit-');
  try {
    const created = await admin.createHumanArchive(makeHuman());
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    const paths = xinyunPaths(store.runtimeDirOf(id));

    // 模拟角色自写认知条目（不在档案来源 id 内，必须原样保留）
    const cognition = readJson(paths.cognitionPath);
    const roleRow = { id: 'cog-character-self-written-1', text: '她自己写下的一条认知', mutability: 'stance', basis: [] };
    cognition.slots.user.push(roleRow);
    writeFileSync(paths.cognitionPath, `${JSON.stringify(cognition, null, 2)}\n`, 'utf8');

    const runtimeFiles = [paths.snapshotPath, paths.memoryPath, paths.birthTurnPath, paths.sessionBindingPath];
    const runtimeBefore = runtimeFiles.map((file) => readFileSync(file, 'utf8'));
    const deadBefore = readJson(paths.deadArchivePath);

    const edited = await admin.applyEdit(id, {
      deadArchive: {
        persona: '名字：小晴\n自称：我\n她的生日：2026-12-15',
        fields: {
          ...deadBefore.fields,
          name: '小晴',
          user_name: '阿强',
        },
      },
      identity: { fields: { race: '明日方舟-萨卡兹' } },
    });
    assert.equal(edited.ok, true, JSON.stringify(edited));
    assert.equal(edited.cognition.changed, true);

    const afterCog = readJson(paths.cognitionPath);
    const userNameRows = afterCog.slots.user.filter((row) => row.id === USER_NAME_COGNITION_ID);
    assert.equal(userNameRows.length, 1);
    assert.equal(userNameRows[0].text, '他的名字：阿强');
    assert.equal(userNameRows[0].mutability, 'stance');
    assert.equal(afterCog.slots.user.some((row) => row.text === '他的名字：阿明'), false);
    assert.deepEqual(afterCog.slots.user.find((row) => row.id === roleRow.id), roleRow);
    const raceRow = afterCog.slots.self.find((row) => row.id === RACE_APPEARANCE_COGNITION_ID);
    assert.equal(raceRow.text, '生理外貌：人形，长着尖耳与形状奇特的角。');
    assert.equal(afterCog.slots.user.some((row) => row.text === '他认为我是女仆'), true);

    assert.equal(readJson(paths.deadArchivePath).fields.user_name, '阿强');
    assert.equal(readJson(paths.deadArchivePath).fields.name, '小晴');
    assert.equal(readJson(paths.draftPath).archive.user_name, '阿强');
    assert.equal(readJson(paths.draftPath).archive.name, '小晴');
    assert.match(readJson(paths.archiveDraftPath).archive.blocks.user, /名字：阿强/u);
    assert.match(readJson(paths.archiveDraftPath).archive.blocks.identity, /名字：小晴/u);
    runtimeFiles.forEach((file, index) => {
      assert.equal(readFileSync(file, 'utf8'), runtimeBefore[index], `${file} 运行时数据必须原样保留`);
    });

    // 幂等：只改 prose 的第二次编辑不重写 cognition.json、不产生重复条目
    const cognitionBytes = readFileSync(paths.cognitionPath, 'utf8');
    const begun2 = await admin.beginEdit(id);
    assert.equal(begun2.ok, true, JSON.stringify(begun2));
    const second = await admin.applyEdit(id, { draft: { prose: '只改来历，不改档案来源字段' } }, { editId: begun2.editId });
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(second.cognition.changed, false);
    assert.equal(readFileSync(paths.cognitionPath, 'utf8'), cognitionBytes);
    assert.equal(readJson(paths.cognitionPath).slots.user.filter((row) => row.id === USER_NAME_COGNITION_ID).length, 1);
    assert.deepEqual(readJson(paths.cognitionPath).slots.user.find((row) => row.id === roleRow.id), roleRow);

    // 纯函数幂等验证
    const desired = deriveArchiveCognitions({
      deadArchive: readJson(paths.deadArchivePath),
      draft: readJson(paths.draftPath),
      identity: readJson(paths.identityPath),
      archive: readJson(paths.archiveDraftPath).archive,
      initState: readJson(paths.initStatePath),
    });
    const docNow = readJson(paths.cognitionPath);
    const syncAgain = syncArchiveCognition(docNow, desired, []);
    assert.equal(syncAgain.changed, false);

    // 编辑清空用户名：删除档案来源用户名认知，保留角色自写条目，查看页显示「未命名」
    const begun3 = await admin.beginEdit(id);
    assert.equal(begun3.ok, true, JSON.stringify(begun3));
    const cleared = await admin.applyEdit(id, {
      deadArchive: {
        persona: '名字：小晴\n自称：我\n她的生日：2026-12-15',
        fields: { ...readJson(paths.deadArchivePath).fields, user_name: '' },
      },
    }, { editId: begun3.editId });
    assert.equal(cleared.ok, true, JSON.stringify(cleared));
    assert.equal(cleared.cognition.changed, true);
    const clearedCog = readJson(paths.cognitionPath);
    assert.equal(clearedCog.slots.user.some((row) => row.id === USER_NAME_COGNITION_ID), false);
    assert.deepEqual(clearedCog.slots.user.find((row) => row.id === roleRow.id), roleRow);
    const clearedView = await admin.getArchiveView(id);
    assert.equal(clearedView.user.name, '未命名');
    assert.equal(clearedView.cognition.userName.hasArchiveName, false);
    assert.equal(clearedView.cognition.userName.initialText, null);
  } finally {
    t.cleanup();
  }
});

test('M3-SOT 认知 stance 与档案初始值不一致：查看页双显并标注，封存档案不被覆盖', async () => {
  const { t, store, admin } = setup('xinyun-sot-drift-');
  try {
    const created = await admin.createHumanArchive(makeHuman());
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    const paths = xinyunPaths(store.runtimeDirOf(id));

    // 模拟角色改认知 stance（保留 id，改 text）
    const cognition = readJson(paths.cognitionPath);
    const row = cognition.slots.user.find((item) => item.id === USER_NAME_COGNITION_ID);
    row.text = '他的名字：阿明（她私下叫他明明）';
    writeFileSync(paths.cognitionPath, `${JSON.stringify(cognition, null, 2)}\n`, 'utf8');

    const deadBytes = readFileSync(paths.deadArchivePath, 'utf8');
    const snapshotBytes = readFileSync(paths.snapshotPath, 'utf8');
    const view = await admin.getArchiveView(id);
    assert.equal(view.user.name, '阿明', '查看页用户名仍以封存档案为准');
    assert.equal(view.cognition.userName.initialText, '他的名字：阿明');
    assert.equal(view.cognition.userName.currentText, '他的名字：阿明（她私下叫他明明）');
    assert.equal(view.cognition.userName.effectiveText, '他的名字：阿明（她私下叫他明明）');
    assert.equal(view.cognition.userName.changed, true);
    assert.equal(view.cognition.userName.removed, false);
    assert.match(view.cognition.userName.note, /封存档案未被改写/u);
    const driftEntry = view.cognition.entries.find((entry) => entry.initialText === '他的名字：阿明');
    assert.ok(driftEntry);
    assert.equal(driftEntry.changed, true);
    assert.equal(driftEntry.currentText, '他的名字：阿明（她私下叫他明明）');
    assert.equal(driftEntry.sourceLabel, '档案来源');

    assert.equal(readFileSync(paths.deadArchivePath, 'utf8'), deadBytes, '查看不得偷偷覆盖封存档案');
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBytes);
  } finally {
    t.cleanup();
  }
});

test('用户名字安全解析与有效名优先级：cog-user-name > cog-archive-user-name > 文本解析 > 档案；不猜无名字文本', () => {
  assert.equal(parseUserNameFromText('他叫 Kaelvin，我习惯喊他老大，以前就是这么叫的。'), 'Kaelvin');
  assert.equal(parseUserNameFromText('名字：X'), 'X');
  assert.equal(parseUserNameFromText('他的名字：阿明（她私下叫他明明）'), '阿明');
  assert.equal(parseUserNameFromText('他的名字：Kaelvin'), 'Kaelvin');
  assert.equal(parseUserNameFromText('他认为我是女仆'), '');
  assert.equal(parseUserNameFromText('他喜欢下雨'), '');
  assert.equal(parseUserNameFromText('名字：'), '');
  assert.equal(parseUserNameFromText('他叫，没有名字'), '');
  assert.equal(parseUserNameFromText(''), '');

  const genericRow = { id: 'cog-1797509229-0', text: '他叫 Kaelvin，我习惯喊他老大，以前就是这么叫的。', mutability: 'stance', basis: [] };
  const archiveRow = { id: USER_NAME_COGNITION_ID, text: '他的名字：阿明', mutability: 'stance', basis: [] };
  const selfRow = { id: 'cog-user-name', text: '他的名字：凯文', mutability: 'stance', basis: [] };

  // 只有 generic 文本 + 档案空 ⇒ 解析出 Kaelvin，初始显示未命名、nameChanged。
  const generic = resolveEffectiveUserName({
    deadArchive: { fields: { user_name: '' } },
    cognition: { slots: { user: [genericRow] } },
  });
  assert.equal(generic.effectiveName, 'Kaelvin');
  assert.equal(generic.displayName, 'Kaelvin');
  assert.equal(generic.initialName, '');
  assert.equal(generic.initialDisplayName, '未命名');
  assert.equal(generic.nameChanged, true);
  assert.equal(generic.fromCognition, true);
  assert.equal(generic.currentText, genericRow.text);
  assert.equal(generic.initialText, null);

  // cog-archive-user-name 优先于 generic 文本。
  const archiveCog = resolveEffectiveUserName({
    deadArchive: { fields: { user_name: '' } },
    cognition: { slots: { user: [genericRow, archiveRow] } },
  });
  assert.equal(archiveCog.effectiveName, '阿明');
  assert.equal(archiveCog.currentText, '他的名字：阿明');

  // cog-user-name 优先于 cog-archive-user-name。
  const selfCog = resolveEffectiveUserName({
    deadArchive: { fields: { user_name: '' } },
    cognition: { slots: { user: [genericRow, archiveRow, selfRow] } },
  });
  assert.equal(selfCog.effectiveName, '凯文');
  assert.equal(selfCog.currentText, '他的名字：凯文');

  // 档案有名字但角色文本记了别的名字 ⇒ 当前有效名用认知，初始值保留。
  const overridden = resolveEffectiveUserName({
    deadArchive: { fields: { user_name: '阿明' } },
    cognition: { slots: { user: [genericRow] } },
  });
  assert.equal(overridden.effectiveName, 'Kaelvin');
  assert.equal(overridden.initialName, '阿明');
  assert.equal(overridden.nameChanged, true);

  // 无认知 ⇒ 回退档案；无名字标记的文本不猜。
  const archiveOnly = resolveEffectiveUserName({ deadArchive: { fields: { user_name: '阿明' } }, cognition: { slots: { user: [{ id: 'x', text: '他喜欢下雨' }] } } });
  assert.equal(archiveOnly.effectiveName, '阿明');
  assert.equal(archiveOnly.fromCognition, false);
  assert.equal(archiveOnly.nameChanged, false);
  const none = resolveEffectiveUserName({ deadArchive: { fields: { user_name: '' } }, cognition: null });
  assert.equal(none.displayName, '未命名');
  assert.equal(none.initialDisplayName, '未命名');
  assert.equal(none.nameChanged, false);
});

test('用户名字兜底（真机数据形状）：空档案 + 旧 generic user 文本「他叫 Kaelvin…」⇒ 查看/提示词显示 Kaelvin、保留初始值', async () => {
  const { t, store, admin } = setup('xinyun-sot-generic-name-');
  try {
    const created = await admin.createHumanArchive(makeHuman({
      user: { name: '', sex: '男', birthday: '2000-05-20', callYou: [] },
    }));
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    const paths = xinyunPaths(store.runtimeDirOf(id));
    const deadBefore = readFileSync(paths.deadArchivePath, 'utf8');

    const cognition = existsSync(paths.cognitionPath) ? readJson(paths.cognitionPath) : { schema: 'cognition-store/v1', slots: {} };
    cognition.slots = cognition.slots || {};
    cognition.slots.user = Array.isArray(cognition.slots.user) ? cognition.slots.user : [];
    cognition.slots.user.push({
      id: 'cog-1797509229-0',
      text: '他叫 Kaelvin，我习惯喊他老大，以前就是这么叫的。',
      mutability: 'stance',
      basis: [],
    });
    writeFileSync(paths.cognitionPath, `${JSON.stringify(cognition, null, 2)}\n`, 'utf8');

    const view = await admin.getArchiveView(id);
    assert.equal(view.user.name, 'Kaelvin');
    assert.equal(view.user.initialName, '未命名');
    assert.equal(view.user.nameChanged, true);
    assert.equal(view.cognition.userName.displayName, 'Kaelvin');
    assert.equal(view.cognition.userName.currentText, '他叫 Kaelvin，我习惯喊他老大，以前就是这么叫的。');
    assert.equal(view.cognition.userName.effectiveText, '他叫 Kaelvin，我习惯喊他老大，以前就是这么叫的。');
    assert.equal(view.cognition.userName.initialText, null);
    assert.equal(view.cognition.userName.changed, true);
    assert.equal(view.cognition.userName.hasArchiveName, false);
    assert.equal(JSON.stringify(view).includes('cog-1797509229-0'), false, '查看页不得暴露内部条目 id');
    assert.equal(readFileSync(paths.deadArchivePath, 'utf8'), deadBefore, '查看不得改写封存档案');

    const prompt = await buildSpeechPrompt({ runtimeDir: store.runtimeDirOf(id), dataDir });
    const stateUser = prompt.blocks.find((block) => block.id === 'state-user');
    assert.ok(stateUser, '提示词应有对方档案块');
    assert.match(stateUser.text, /^名字：Kaelvin$/mu);
  } finally {
    t.cleanup();
  }
});

test('M3-SOT 单一事实源文档存在且与实现一致；客户端只读查看静态结构', () => {
  const docPath = join(packageDir, 'docs', 'SOURCE-OF-TRUTH.md');
  assert.equal(existsSync(docPath), true);
  const doc = readFileSync(docPath, 'utf8');
  for (const keyword of [
    '权限封存', '不是冻结', 'spec-poststage', 'spec-cognition', 'spec-address-frame',
    '档案身份', '人设', '世界', '13 轴', '初始记忆', '用户名字', '认知', '快照情绪状态', '记忆', '对话历史', '便签', '日记',
    'dead-archive.json', 'draft.json', 'identity.json', 'persona-blocks.json', 'archive-draft.json',
    'cognition.json', 'cognition-side.json', 'memory.json', 'snapshot.json', 'render-draft.json',
    '未命名', '他的名字：', 'stance', 'objective', 'belief', 'name:',
    '可写者', '只读方', 'self-edit.js', 'SELF_EDIT_GAPS',
    'getArchiveView', 'syncArchiveCognition', 'buildArchiveView',
  ]) {
    assert.ok(doc.includes(keyword), `SOURCE-OF-TRUTH.md 应包含：${keyword}`);
  }
  // 旧“冻结/不写回”错误表述必须删除
  assert.equal(doc.includes('封存后一律不可改'), false);
  assert.equal(doc.includes('认知不写回'), false);

  const adminSource = readFileSync(join(packageDir, 'lib', 'archive-admin.js'), 'utf8');
  const viewSource = readFileSync(join(packageDir, 'lib', 'archive-view.js'), 'utf8');
  const selfEditSource = readFileSync(join(packageDir, 'lib', 'self-edit.js'), 'utf8');
  assert.match(selfEditSource, /USER_NAME_SELF_COGNITION_ID = 'cog-user-name'/u);
  assert.match(viewSource, /export function resolveEffectiveUserName/u);
  assert.match(viewSource, /export function parseUserNameFromText/u);
  const httpSource = readFileSync(join(packageDir, 'lib', 'archive-admin-http.js'), 'utf8');
  const humanSource = readFileSync(join(packageDir, 'lib', 'human-init.js'), 'utf8');
  const clientSource = readFileSync(join(packageDir, 'client.js'), 'utf8');
  assert.match(adminSource, /async getArchiveView\(archiveId\)/u);
  assert.match(viewSource, /export function syncArchiveCognition/u);
  assert.match(viewSource, /export function deriveArchiveCognitions/u);
  assert.match(viewSource, /export function buildArchiveView/u);
  assert.match(httpSource, /\/xinyun\/archives\/:id\/view/u);
  assert.ok(httpSource.includes('handlers.view(decodeSegment(m[1]))'));
  assert.ok(httpSource.includes('/view'));
  assert.match(humanSource, /USER_NAME_COGNITION_ID = 'cog-archive-user-name'/u);
  assert.match(humanSource, /他的名字：\$\{user\.name\}/u);
  for (const keyword of ['查看档案', '/view', 'renderViewPanel', '只读查看', '返回列表', '档案初始值', '当前有效认知', '未命名']) {
    assert.ok(clientSource.includes(keyword), `client.js 应包含只读查看关键字：${keyword}`);
  }
});

test('M3-SOT 可改事实单源：改名/用户名/外貌/关系/习惯后，查看页、称呼词表与提示词同步生效', async () => {
  const { t, store, admin } = setup('xinyun-sot-effective-');
  try {
    const created = await admin.createHumanArchive(makeHuman({
      callTas: [],
      user: { name: '', sex: '男', birthday: '2000-05-20', callYou: [] },
    }));
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    const at = 1790000100;
    for (const [type, text] of [
      ['name', '小雪'],
      ['user_name', '阿亮'],
      ['appearance', '短发，穿深色外套'],
      ['relation', '挚友'],
      ['self_habit', '睡前看一会儿书'],
      ['user_gender', '男性'],
      ['user_birth_month', '2001-06'],
      ['user_preference', '喜欢喝咖啡'],
      ['user_habit', '常熬夜'],
    ]) {
      const result = await executeArchiveSelfEdit(store, id, { tool: 'edit_cognition', args: { type, action: 'write', text } }, { at });
      assert.equal(result.ok, true, `${type}: ${result.reason}`);
    }
    const view = await admin.getArchiveView(id);
    assert.equal(view.basic.name, '小雪');
    assert.match(view.basic.appearance, /短发/u);
    assert.match(view.basic.habit, /睡前看一会儿书/u);
    assert.deepEqual(view.relation.sheTreatsYouAs, ['挚友']);
    assert.equal(view.user.name, '阿亮');
    assert.equal(view.user.gender, '男性');
    assert.equal(view.user.birthdayMonth, '2001-06');
    assert.equal(view.user.genderChanged, true);
    assert.equal(view.user.birthdayMonthChanged, true);
    assert.deepEqual(view.user.desiredAddresses, ['阿亮']);

    const prompt = await buildSpeechPrompt({ runtimeDir: store.runtimeDirOf(id), dataDir });
    const persona = prompt.blocks.find((block) => block.id === 'stable-persona');
    assert.ok(persona);
    assert.match(persona.text, /他叫你「小雪」；你叫他「阿亮」；你自称「小雪」/u);
    const stateUser = prompt.blocks.find((block) => block.id === 'state-user');
    assert.ok(stateUser);
    assert.match(stateUser.text, /名字：阿亮/u);
    assert.match(stateUser.text, /性别：男性/u);
    assert.match(stateUser.text, /生日月份：2001-06/u);
    assert.ok(prompt.blocks.find((block) => block.id === 'stable-appearance'), '可改外貌应进提示词');
    assert.match(prompt.blocks.find((block) => block.id === 'stable-appearance').text, /短发/u);
    const existence = prompt.blocks.find((block) => block.id === 'state-existence');
    assert.ok(existence);
    assert.match(existence.text, /你对他的喜好／习惯：1／1 条.*cognition_read 查 user-preference／user-habit/u);
    const currentSelf = prompt.blocks.find((block) => block.id === 'state-self');
    assert.ok(currentSelf);
    assert.match(currentSelf.text, /名字：小雪/u);
    assert.equal(currentSelf.text.includes('未命名'), false, '自称占位应随改名更新，不再念出未命名');

    const terms = resolveEffectiveAddressTerms({
      deadArchive: readJson(xinyunPaths(store.runtimeDirOf(id)).deadArchivePath),
      draft: readJson(xinyunPaths(store.runtimeDirOf(id)).draftPath),
      cognition: readJson(xinyunPaths(store.runtimeDirOf(id)).cognitionPath),
      personaBlocks: readJson(xinyunPaths(store.runtimeDirOf(id)).personaBlocksPath),
    });
    assert.deepEqual(terms.terms, ['小雪', '阿亮', '小雪']);
  } finally {
    t.cleanup();
  }
});
