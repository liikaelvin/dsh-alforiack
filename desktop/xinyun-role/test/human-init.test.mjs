import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { createArchiveAdmin } from '../lib/archive-admin.js';
import { createArchiveAdminHttp } from '../lib/archive-admin-http.js';
import { buildHumanArchiveInputs, HUMAN_AXIS_IDS } from '../lib/human-init.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { tempRoot, makeStore, makeMachine, readJson } from './_fixtures.mjs';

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

function setup(adminOptions = {}) {
  const t = tempRoot('xinyun-human-init-');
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
    ...adminOptions,
  });
  return { t, store, machine, host, admin };
}

function makeAxes(fill) {
  return Object.fromEntries(HUMAN_AXIS_IDS.map((id, index) => [id, fill ?? (index % 2 === 0 ? 3 : -3)]));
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

test('人类建档适配：人类字段映射为合规内部输入（blocks/deadArchive/draft/identity/personaBlocks/render 最小策略）', async () => {
  const inputs = await buildHumanArchiveInputs(makeHuman(), {
    nowIso: () => '2026-12-15T00:00:00.000Z',
  });
  assert.equal(inputs.name, '小云');
  assert.equal(inputs.bornAt, '2026-12-15');
  assert.match(inputs.blocks.identity, /名字：小云/u);
  assert.match(inputs.blocks.identity, /生理性别：女/u);
  assert.match(inputs.blocks.identity, /种族：明日方舟-菲林/u);
  assert.match(inputs.blocks.identity, /创生年龄：17 岁/u);
  assert.match(inputs.blocks.identity, /生理外貌：人形，头顶长着猫科的耳朵。；银发金瞳/u);
  assert.match(inputs.blocks.identity, /你怎么称呼TA：小云、云云/u);
  assert.match(inputs.blocks.identity, /她怎么称呼你：阿明/u);
  assert.match(inputs.blocks.trait, /^S1：很怕被丢下/mu);
  assert.match(inputs.blocks.trait, /P5：很爱吃醋：多看你一眼都要问到底\nP6：很容易累，需要多休息\nP7：很容易被环境带动\n说话很轻$/u);
  assert.deepEqual(inputs.blocks.notice_whitelist, ['日常起居', '情绪起伏', '关系变化']);
  assert.deepEqual(inputs.blocks.address_terms, ['小云', '阿明', '小云']);
  assert.equal(inputs.blocks.user, '名字：阿明\n生理性别：男\n生日：2000-05-20\nTA怎么称呼你：阿明');
  assert.deepEqual(inputs.blocks.relation_anchor, ['主人', '朋友']);

  assert.deepEqual(inputs.deadArchive, {
    name: '小云',
    self_claim: '小云',
    birthday: '2026-12-15',
    user_name: '阿明',
    user_gender: '男',
    user_birth_month: '2000-05',
  });
  assert.match(inputs.draft.classId, /^[LR]{8}$/u);
  assert.equal(inputs.draft.classId, 'RLRLRLRL');
  assert.match(inputs.draft.preset.version, /^preset-gen\//u);
  assert.equal(Object.keys(inputs.draft.preset.values).length, 22);
  assert.deepEqual(inputs.draft.preset.pending, ['appr_asem_weight', 'appr_bias']);
  assert.equal(inputs.draft.prose, '她记得雨天\n她记得那盏灯\n她记得雨天');
  assert.equal(inputs.identity.fields.sex, '女');
  assert.equal(inputs.identity.fields.race, '明日方舟-菲林');
  assert.equal(inputs.identity.fields.bornAt, '2026-12-15');
  assert.equal(inputs.identity.fields.ageAtBirth, '17 岁');
  assert.match(inputs.identity.fields.appearance, /银发金瞳/u);
  assert.equal(inputs.personaBlocks.blocks.trait, inputs.blocks.trait);
  assert.deepEqual(inputs.personaBlocks.blocks.notice_whitelist, inputs.blocks.notice_whitelist);
  assert.deepEqual(inputs.personaBlocks.blocks.address_terms, inputs.blocks.address_terms);
  assert.deepEqual(inputs.personaBlocks.blocks.relation_anchor, ['主人', '朋友']);
  assert.deepEqual(inputs.personaBlocks.blocks.desired_addresses, ['阿明']);

  // render 最小策略：初始记忆按行（去重）生成 memory；种族外貌与「你把她当成什么人」各生成 cognition。
  const memoryItems = inputs.render.items.filter((item) => item.kind === 'memory');
  assert.deepEqual(memoryItems.map((item) => item.text), ['她记得雨天', '她记得那盏灯']);
  const cognitionItems = inputs.render.items.filter((item) => item.kind === 'cognition');
  assert.equal(cognitionItems.some((item) => item.about === 'self' && item.text.startsWith('生理外貌：')), true);
  assert.equal(cognitionItems.some((item) => item.about === 'user' && item.text === '他认为我是女仆'), true);
  assert.equal(cognitionItems.some((item) => item.about === 'user' && item.id === 'cog-archive-user-name' && item.text === '他的名字：阿明'), true);
  assert.equal(inputs.plan.renderStrategy, 'memory-lines');
  assert.equal(inputs.plan.memoryLineCount, 2);

  const { validateArchive } = await import('../../../app/dist/core/compile/chain.js');
  const check = validateArchive(inputs.archive.archive);
  assert.equal(check.status, 'pass', check.findings.join('；'));

  // 名字留空允许：内部显示名为「未命名」；空记忆/空外貌/空种族仍能生成合规档案。
  const unnamed = await buildHumanArchiveInputs(makeHuman({
    name: '',
    callTas: [],
    race: { mode: '', system: '', name: '', custom: '' },
    appearance: '',
    habit: '',
    memory: '',
    taIsWho: [],
    iAmWho: [],
    user: { name: '', sex: '', birthday: '', callYou: [] },
  }), { nowIso: () => '2026-12-15T00:00:00.000Z' });
  assert.equal(unnamed.name, '未命名');
  assert.equal(unnamed.render.items.length, 0);
  assert.equal(unnamed.render.items.some((item) => item.kind === 'cognition' && item.text.includes('他的名字')), false);
  assert.equal(unnamed.deadArchive.user_name, '');
  assert.equal(unnamed.blocks.address_terms.length, 3);
  assert.equal(unnamed.blocks.address_terms.every((item) => item === '未命名'), true);
  assert.equal(validateArchive(unnamed.archive.archive).status, 'pass');
});

test('人类建档全链路：HTTP 入口 → 六步状态机 → confirm 自动 provision/导航 → 封存产物落盘', async () => {
  const { t, store, host, admin } = setup();
  try {
    const http = createArchiveAdminHttp(admin);
    const res = await http.dispatch({ method: 'POST', path: '/xinyun/archives/human', body: makeHuman() });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.ok, true);
    assert.equal(res.body.step, 'human');
    assert.equal(res.body.name, '小云');
    assert.equal(res.body.status, 'ready');
    assert.equal(res.body.ready, true);
    assert.equal(res.body.frozen, false);
    assert.equal(host.workspaces.size, 1);
    assert.equal(host.sessions.size, 1);
    const archiveId = res.body.archiveId;
    assert.equal(typeof archiveId, 'string');
    assert.equal(res.body.navigation.archiveId, archiveId);
    assert.equal(typeof res.body.navigation.sessionId, 'string');
    assert.equal(typeof res.body.navigation.workspaceId, 'string');
    assert.equal(res.body.sessionId, res.body.navigation.sessionId);
    assert.equal(res.body.workspaceId, res.body.navigation.workspaceId);

    const list = await admin.listArchives();
    assert.equal(list.length, 1);
    assert.equal(list[0].status, 'ready');
    assert.equal(list[0].binding.bound, true);

    const runtimeDir = store.runtimeDirOf(archiveId);
    const paths = xinyunPaths(runtimeDir);
    const snapshot = readJson(paths.snapshotPath);
    assert.match(snapshot.classId, /^[LR]{8}$/u);
    assert.match(snapshot.preset.version, /^preset-gen\//u);
    const dead = readJson(paths.deadArchivePath);
    assert.equal(dead.fields.name, '小云');
    assert.equal(dead.fields.self_claim, '小云');
    assert.equal(dead.fields.birthday, '2026-12-15');
    assert.equal(dead.fields.user_name, '阿明');
    assert.equal(dead.fields.user_gender, '男');
    assert.equal(dead.fields.user_birth_month, '2000-05');
    const identity = readJson(paths.identityPath);
    assert.equal(identity.fields.sex, '女');
    assert.equal(identity.fields.race, '明日方舟-菲林');
    assert.match(identity.fields.appearance, /银发金瞳/u);
    const persona = readJson(paths.personaBlocksPath);
    assert.deepEqual(persona.blocks.relation_anchor, ['主人', '朋友']);
    assert.match(persona.blocks.trait, /^S1：很怕被丢下/mu);
    const archiveDraft = readJson(paths.archiveDraftPath);
    assert.equal(archiveDraft.archive.blocks.identity.includes('名字：小云'), true);
    assert.equal(archiveDraft.world.nature, '山地');
    assert.equal(archiveDraft.world.civ, '城市');
    const memory = readJson(paths.memoryPath);
    assert.deepEqual(memory.entries.map((item) => item.text), ['她记得雨天', '她记得那盏灯']);
    const cognition = readJson(paths.cognitionPath);
    assert.equal(cognition.slots.self.some((item) => item.text.startsWith('生理外貌：')), true);
    assert.equal(cognition.slots.user.some((item) => item.text === '他认为我是女仆'), true);
    const userNameEntry = cognition.slots.user.find((item) => item.id === 'cog-archive-user-name');
    assert.equal(userNameEntry.text, '他的名字：阿明');
    assert.equal(userNameEntry.mutability, 'stance');
    assert.deepEqual(userNameEntry.basis, []);

    // HTTP 拒绝路径同样走 400 错误信封且不建空档案
    const bad = await http.dispatch({ method: 'POST', path: '/xinyun/archives/human', body: makeHuman({ sex: '' }) });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.ok, false);
    assert.equal(bad.body.code, 'INVALID_INPUT');
    assert.equal((await admin.listArchives()).length, 1);
  } finally {
    t.cleanup();
  }
});

test('人类建档编辑：人话字段可读编辑并保留会话/绑定/快照/记忆等运行数据，档案来源认知同步重派生', async () => {
  const { t, store, host, admin } = setup();
  try {
    const created = await admin.createHumanArchive(makeHuman());
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    const runtimeDir = store.runtimeDirOf(id);
    const paths = xinyunPaths(runtimeDir);

    const before = {
      snapshot: readFileSync(paths.snapshotPath, 'utf8'),
      memory: readFileSync(paths.memoryPath, 'utf8'),
      cognition: readFileSync(paths.cognitionPath, 'utf8'),
      binding: readFileSync(paths.sessionBindingPath, 'utf8'),
      birth: readFileSync(paths.birthTurnPath, 'utf8'),
    };
    const editable = await admin.getEditable(id);
    assert.equal(editable.editSupported, false);
    assert.equal(editable.blocked.code, 'ARCHIVE_SEALED_IMMUTABLE');
    assert.equal(editable.current.identity.fields.sex, '女');
    assert.equal(editable.current.personaBlocks.blocks.relation_anchor[0], '主人');
    assert.equal(editable.current.deadArchive.fields.user_name, '阿明');
    assert.equal(editable.draft === null || editable.draft === undefined || editable.draft.status !== 'committed', true);


    const patched = await admin.applyEdit(id, {
      identity: { fields: { sex: '男', race: '精灵', appearance: '黑发红瞳' } },
      personaBlocks: { blocks: { drive: '新的驱动', address_terms: ['你', '我', '她'] } },
      deadArchive: {
        persona: '新的死档案散文',
        fields: {
          name: '小晴',
          self_claim: '我',
          birthday: '2006-03-04',
          user_name: '阿明',
          user_gender: '男',
          user_birth_month: '2000-05',
        },
      },
      draft: { prose: '新的来历与设定' },
      archive: { blocks: { trait: '新的性格文字' } },
    });
    assert.equal(patched.ok, true, JSON.stringify(patched));
    assert.equal(readJson(paths.identityPath).fields.sex, '男');
    assert.equal(readJson(paths.identityPath).fields.race, '精灵');
    assert.equal(readJson(paths.personaBlocksPath).blocks.drive, '新的驱动');
    assert.deepEqual(readJson(paths.personaBlocksPath).blocks.address_terms, ['你', '我', '她']);
    assert.equal(readJson(paths.deadArchivePath).fields.name, '小晴');
    assert.equal(readJson(paths.deadArchivePath).persona, '新的死档案散文');
    assert.equal(readJson(paths.draftPath).prose, '新的来历与设定');
    assert.equal(readJson(paths.archiveDraftPath).archive.blocks.trait, '新的性格文字');

    // 运行数据与会话/绑定原样保留（档案来源认知条目按档案字段重派生：种族改为精灵 ⇒ 种族外貌条目移除）
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), before.snapshot);
    assert.equal(readFileSync(paths.memoryPath, 'utf8'), before.memory);
    assert.equal(readFileSync(paths.sessionBindingPath, 'utf8'), before.binding);
    assert.equal(readFileSync(paths.birthTurnPath, 'utf8'), before.birth);
    const syncedCognition = readJson(paths.cognitionPath);
    assert.equal(syncedCognition.slots.self.some((item) => item.id === 'cog-archive-race-appearance'), false);
    assert.equal(syncedCognition.slots.user.some((item) => item.id === 'cog-archive-user-name' && item.text === '他的名字：阿明'), true);
    assert.equal(syncedCognition.slots.user.some((item) => item.text === '他认为我是女仆'), true);
    assert.equal(host.workspaces.size, 1);
    assert.equal(host.sessions.size, 1);
    const list = await admin.listArchives();
    assert.equal(list[0].status, 'ready');
    assert.equal(list[0].workspaceId, created.workspaceId);
    assert.equal(list[0].primarySessionId, created.sessionId);
  } finally {
    t.cleanup();
  }
});

test('人类建档校验拒绝路径：性别/年龄/名字长度/轴未拖/轴越界/世界缺失/现实同步', async () => {
  const { t, store, admin } = setup();
  try {
    const beforeCount = store.list().length;
    const expectReject = async (input, pattern, label) => {
      const result = await admin.createHumanArchive(input);
      assert.equal(result.ok, false, `${label} 应被拒绝`);
      assert.equal(result.code, 'INVALID_INPUT', `${label} code`);
      assert.match(result.message, pattern, `${label} message: ${result.message}`);
      assert.equal(store.list().length, beforeCount, `${label} 不应创建空档案`);
    };

    await expectReject(makeHuman({ sex: '' }), /生理性别/u, '缺性别');
    await expectReject(makeHuman({ age: '' }), /创生年龄/u, '缺年龄');
    await expectReject(makeHuman({ age: -1 }), /创生年龄/u, '负年龄');
    await expectReject(makeHuman({ age: 'abc' }), /创生年龄/u, '年龄非数字');
    await expectReject(makeHuman({ name: '小' }), /2–12 字/u, '名字过短');
    await expectReject(makeHuman({ name: '一二三四五六七八九十十一十二' }), /2–12 字/u, '名字过长');

    const missingAxis = makeAxes();
    delete missingAxis.S1;
    await expectReject(makeHuman({ axes: missingAxis }), /根轴没有拖/u, '轴未拖');

    const missingP6 = makeAxes();
    delete missingP6.P6;
    await expectReject(makeHuman({ axes: missingP6 }), /根轴没有拖/u, '缺 P6 不补造');
    const missingP7 = makeAxes();
    delete missingP7.P7;
    await expectReject(makeHuman({ axes: missingP7 }), /根轴没有拖/u, '缺 P7 不补造');

    const outOfRange = makeAxes();
    outOfRange.P1 = 4;
    await expectReject(makeHuman({ axes: outOfRange }), /-3 到 3/u, '轴越界');

    const decimalOutOfRange = makeAxes();
    decimalOutOfRange.S1 = -3.01;
    await expectReject(makeHuman({ axes: decimalOutOfRange }), /-3 到 3/u, '小数轴越界');

    await expectReject(makeHuman({ axesTouched: HUMAN_AXIS_IDS.map((_, index) => index !== 0) }), /根轴没有拖/u, 'touched 缺失');

    await expectReject(makeHuman({ world: { sync: false, mode: 'manual', nature: '', culture: '城市' } }), /自然与人文/u, '世界自然缺失');
    await expectReject(makeHuman({ world: { sync: false, mode: 'manual', nature: '山地', culture: '' } }), /自然与人文/u, '世界人文缺失');
    await expectReject(makeHuman({ world: { sync: true, mode: 'sync', nature: '', culture: '城市' } }), /自然与人文/u, '现实同步仍需自然');
    await expectReject(makeHuman({ world: { sync: true, mode: 'sync', nature: '山地', culture: '' } }), /自然与人文/u, '现实同步仍需人文');

    // 现实同步被接受：world.sync=true 保留；seed/seedSource 显式给了就不丢。
    const synced = await buildHumanArchiveInputs(makeHuman({
      world: { sync: true, mode: 'sync', nature: '山地', culture: '城市', seed: 'my-sync-seed', seedSource: 'user-entered' },
    }), { nowIso: () => '2026-12-15T00:00:00.000Z' });
    assert.equal(synced.world.sync, true);
    assert.equal(synced.world.nature, '山地');
    assert.equal(synced.world.civ, '城市');
    assert.equal(synced.world.seed, 'my-sync-seed');
    assert.equal(synced.world.seedSource, 'user-entered');
    assert.equal(synced.archive.world.sync, true);
    assert.equal(synced.profile.world.sync, true);
    const topLevelSync = await buildHumanArchiveInputs(makeHuman({
      world: { sync: false, mode: 'manual', nature: '山地', culture: '城市' },
      worldSync: true,
    }), { nowIso: () => '2026-12-15T00:00:00.000Z' });
    assert.equal(topLevelSync.world.sync, true);

    assert.equal(store.list().length, beforeCount);
    assert.equal(beforeCount, 0);
  } finally {
    t.cleanup();
  }
});

test('人类建档轴连续值与中点 0：接受 1.37/0、preset 随 |t| 插值不翻极性、P1–P7 仍进 profile', async () => {
  const axes = makeAxes(0);
  axes.S1 = 1.37;
  axes.S2 = 0;
  axes.S3 = -1.37;
  axes.P1 = 1.5;
  axes.P2 = 0;
  axes.P6 = -1.5;
  axes.P7 = 3;
  const inputs = await buildHumanArchiveInputs(makeHuman({ axes }), { nowIso: () => '2026-12-15T00:00:00.000Z' });
  assert.equal(inputs.human.axes.S1, 1.37);
  assert.equal(inputs.human.axes.S2, 0);
  assert.equal(inputs.human.axes.S3, -1.37);
  assert.equal(inputs.profile.axes.S1, Math.round(((1.37 * 100) / 3) * 100) / 100);
  assert.equal(inputs.profile.axes.S2, 0);
  assert.equal(inputs.profile.axes.S3, Math.round(((-1.37 * 100) / 3) * 100) / 100);
  assert.equal(inputs.profile.axes.P1, 50);
  assert.equal(inputs.profile.axes.P2, 0);
  assert.equal(inputs.profile.axes.P6, -50);
  assert.equal(inputs.profile.axes.P7, 100);
  assert.equal(inputs.draft.classId.length, 8, 'classId 仍 8 位：P6/P7 不进极性位');
  assert.equal(inputs.draft.preset.values.per_energy, undefined, 'P6/P7 不进 preset 生成值');
  assert.equal(inputs.draft.preset.values.per_env_sensitivity, undefined, 'P6/P7 不进 preset 生成值');
  assert.equal(inputs.draft.classId[0], 'R');
  assert.equal(inputs.draft.classId[1], 'R', '0 约定取 R');
  assert.equal(inputs.draft.classId[2], 'L');
  assert.match(inputs.blocks.trait, /^S2：不偏（两端之间）$/mu);
  assert.match(inputs.blocks.trait, /^P2：不偏（两端之间）$/mu);
  assert.equal(inputs.draft.preset.pending.includes('P1'), false);
  const check = (await import('../../../app/dist/core/compile/chain.js')).validateArchive(inputs.archive.archive);
  assert.equal(check.status, 'pass', check.findings.join('；'));

  // P6/P7 只进 profile/backendAxes：只变 P6/P7 时 classId（8 位）与 preset 生成值不变。
  const flipA = makeAxes(0);
  flipA.P6 = -3;
  flipA.P7 = 3;
  const flipB = makeAxes(0);
  flipB.P6 = 3;
  flipB.P7 = -3;
  const builtA = await buildHumanArchiveInputs(makeHuman({ axes: flipA }), { nowIso: () => '2026-12-15T00:00:00.000Z' });
  const builtB = await buildHumanArchiveInputs(makeHuman({ axes: flipB }), { nowIso: () => '2026-12-15T00:00:00.000Z' });
  assert.equal(builtA.draft.classId, builtB.draft.classId, 'P6/P7 不参与 classId 极性位');
  assert.equal(builtA.draft.classId.length, 8);
  assert.deepEqual(builtA.draft.preset.values, builtB.draft.preset.values, 'P6/P7 不参与 preset 生成');
  assert.equal(builtA.profile.axes.P6, -100);
  assert.equal(builtA.profile.axes.P7, 100);
  assert.equal(builtB.profile.axes.P6, 100);
  assert.equal(builtB.profile.axes.P7, -100);
  assert.match(builtA.blocks.trait, /^P6：很容易累，需要多休息$/mu);
  assert.match(builtA.blocks.trait, /^P7：很容易被环境带动$/mu);

  const valueOf = async (s1, key) => {
    const a = makeAxes(0);
    a.S1 = s1;
    const built = await buildHumanArchiveInputs(makeHuman({ axes: a }), { nowIso: () => '2026-12-15T00:00:00.000Z' });
    return built.draft.preset.values[key];
  };
  for (const key of ['aff_attach_anx', 'emo_fear']) {
    const hi = await valueOf(3, key);
    const hiMid = await valueOf(1.5, key);
    const mid = await valueOf(0, key);
    const loMid = await valueOf(-1.5, key);
    const lo = await valueOf(-3, key);
    assert.ok(hi > hiMid, `${key}：+1.5 应严格在端点与中点之间`);
    assert.ok(hiMid > mid, `${key}：正侧应高于中点`);
    assert.ok(mid > loMid, `${key}：负侧应低于中点`);
    assert.ok(loMid > lo, `${key}：-1.5 应严格在端点与中点之间`);
    assert.ok(Math.abs(mid - (hi + lo) / 2) < 1e-9, `${key}：0 应退到区间中点`);
    assert.ok(hiMid >= mid && loMid <= mid, `${key}：不越零翻极性`);
  }

  // 全链路（profile → archive → compile → confirm）接受小数与 0。
  const { t, store, admin } = setup();
  try {
    const created = await admin.createHumanArchive(makeHuman({ axes }));
    assert.equal(created.ok, true, JSON.stringify(created));
    assert.equal(created.status, 'ready');
    const paths = xinyunPaths(store.runtimeDirOf(created.archiveId));
    const initState = readJson(paths.initStatePath);
    assert.equal(initState.steps.profile.result.axes.S1, Math.round(((1.37 * 100) / 3) * 100) / 100);
    assert.equal(initState.steps.profile.result.axes.S2, 0);
    assert.equal(initState.steps.profile.result.axes.P2, 0);
  } finally {
    t.cleanup();
  }
});

test('人类建档 world.sync=true：建档后自动刷新现实同步（fake fetch）写 wx-reality 并出城市/天气；失败不阻断建档', async () => {
  const endpointGeo = 'http://fake-geo.invalid/geo';
  const endpointWx = 'http://fake-wx.invalid/wx';
  const calls = { geo: 0, wx: 0 };
  const okFetch = async (url) => {
    const isGeo = url.startsWith(endpointGeo);
    const payload = isGeo
      ? { status: 'success', country: 'CN', regionName: '上海', city: '测试城', lat: 31.2, lon: 121.4, timezone: 'Asia/Shanghai' }
      : { current: { weather_code: 0, temperature_2m: 20 } };
    if (isGeo) calls.geo += 1;
    else calls.wx += 1;
    return { status: 200, text: async () => JSON.stringify(payload) };
  };

  const okCtx = setup({ weatherSync: { fetchText: okFetch, timeoutMs: 100, endpointGeo, endpointWx } });
  try {
    const created = await okCtx.admin.createHumanArchive(makeHuman({
      name: '同步云',
      world: { sync: true, mode: 'sync', nature: '山地', culture: '城市' },
    }));
    assert.equal(created.ok, true, JSON.stringify(created));
    assert.equal(created.status, 'ready');
    assert.equal(calls.geo, 1, '建档只触发一次定位');
    assert.equal(calls.wx, 1, '建档只触发一次天气抓取');
    assert.equal(created.weatherSync?.ok, true, JSON.stringify(created.weatherSync));
    assert.equal(created.weatherSync.city, '测试城');
    assert.equal(created.weatherSync.weather, '晴');
    const runtimeDir = okCtx.store.runtimeDirOf(created.archiveId);
    const paths = xinyunPaths(runtimeDir);
    const record = readJson(join(runtimeDir, 'cache', 'wx-reality.json'));
    assert.equal(record.source, '现实');
    assert.equal(record.weather, '晴');
    assert.equal(record.location.city, '测试城');
    assert.equal(record.observedAt, 1790000000);
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.world.sync, true);
    assert.equal(snapshot.world.weatherSource, 'reality');
    assert.equal(snapshot.world.weather, '晴');
    assert.match(snapshot.world.section, /用户的位置：测试城/u);
    assert.match(snapshot.world.section, /用户的天气：晴/u);
  } finally {
    okCtx.t.cleanup();
  }

  const badFetch = async () => { throw new Error('network down'); };
  const badCtx = setup({ weatherSync: { fetchText: badFetch, timeoutMs: 100, endpointGeo, endpointWx } });
  try {
    const created = await badCtx.admin.createHumanArchive(makeHuman({
      name: '离线云',
      world: { sync: true, mode: 'sync', nature: '山地', culture: '城市' },
    }));
    assert.equal(created.ok, true, '现实同步失败不得阻断建档');
    assert.equal(created.ready, true);
    assert.equal(created.weatherSync?.ok, false);
    assert.match(created.weatherSync.gap, /现实同步|定位|推算/u);
    const runtimeDir = badCtx.store.runtimeDirOf(created.archiveId);
    const snapshot = readJson(xinyunPaths(runtimeDir).snapshotPath);
    assert.equal(snapshot.world.sync, true, '不丢 world.sync');
    assert.equal(typeof snapshot.world.seed, 'string');
    assert.notEqual(snapshot.world.seed, '');
    assert.equal(typeof snapshot.world.seedSource, 'string');
  } finally {
    badCtx.t.cleanup();
  }
});
