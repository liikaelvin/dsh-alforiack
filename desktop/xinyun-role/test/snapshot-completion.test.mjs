import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import {
  completeSnapshotAtConfirm,
  ensureArchiveSnapshotComplete,
  ensureSnapshotCompleteLocked,
  diagnoseSnapshotCompletion,
  snapshotCompletionOf,
  readSnapshotInitParams,
} from '../lib/init-snapshot.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { preflight } from '../lib/preflight.js';
import { createBackgroundService } from '../lib/background-service.js';
import { advanceSnapshotState } from '../lib/state-advance.js';
import {
  tempRoot,
  dataDir,
  makeStore,
  makeMachine,
  runThrough,
  sampleArchiveInput,
  firstTurnInput,
  readJson,
  PROFILE_AXES,
} from './_fixtures.mjs';

const readText = (file) => readFileSync(file, 'utf8');
const writeJsonFile = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
const close = (actual, expected, eps = 1e-12) => assert.ok(Math.abs(actual - expected) <= eps, `${actual} ≠ ${expected}`);

async function sealedArchive(prefix = 'xinyun-snapshot-', options = {}) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store, options.machineOptions ?? {});
  const archive = store.create({ name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, machine, archive };
}

function oldSnapshotOf(base) {
  return {
    schema: 'snapshot/1',
    at: 1790005000,
    turn: 2,
    classId: 'RRRRRRRL',
    preset: { version: 'preset-gen/v8', pending: ['appr_asem_weight', 'appr_bias'] },
    character: { archive: structuredClone(base.character.archive) },
    world: { nature: '内陆平原', civ: '乡镇', sync: false },
    gates: {},
    gaps: [
      '状态推进：快照缺 character.emotion ⇒ 情绪不回落，保留原值',
      '感情未推进：快照缺 character.affection ⇒ 保留',
      '派生量未重算：快照缺 character.derived（保留现场）',
      '表达 expression 未重算：快照缺 character.expression ⇒ 保留',
    ],
  };
}

function makeBackgroundDataDir(root) {
  const dir = join(root, 'bg-data');
  mkdirSync(dir, { recursive: true });
  writeJsonFile(join(dir, 'refresh-config.json'), { schema: 'refresh-config/1', dayCut: { offsetHours: 0, splitHour: 0 } });
  writeJsonFile(join(dir, 'calendar-config.json'), { schema: 'calendar-config/v1', weekStartDay: 1, birthdays: [], festivals: [] });
  writeFileSync(join(dir, 'vad-loads.json'), readFileSync(join(dataDir, 'vad-loads.json')));
  return dir;
}

test('新档案 confirm 断面完整：十维情绪、感情基线、memory.count、world.seed/seedSource，保留身份与封存面', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const snapshot = readJson(paths.snapshotPath);
    const emotionMod = await import('../../../app/dist/core/init/snapshot-emotion.js');
    const bits = [...snapshot.classId];
    const rest = emotionMod.emotionInitOfBits(bits).base;
    const affectionBase = emotionMod.affectionBaseSeedOf(bits);
    const memoryEntries = readJson(paths.memoryPath).entries;

    assert.equal(snapshot.schema, 'snapshot/1');
    assert.equal(snapshot.turn, 0);
    assert.equal(snapshot.at, 1790000100);
    assert.equal(snapshot.classId, 'RLRLRLRL');
    assert.equal(snapshot.preset.version, 'test/v1', '保留建档 draft preset 版本');
    assert.deepEqual(snapshot.character.archive, readJson(paths.deadArchivePath).fields);
    assert.deepEqual(Object.keys(snapshot.character.emotion).sort(), Object.keys(rest).sort());
    assert.equal(Object.keys(snapshot.character.emotion).length, 10);
    for (const [dim, value] of Object.entries(rest)) {
      assert.equal(typeof snapshot.character.emotion[dim], 'number');
      close(snapshot.character.emotion[dim], value);
    }
    assert.equal(Object.keys(snapshot.character.affection).length, 5, '原 affectionBaseSeedOf 产出 5 个有值维（aff_longing 无 main，不给值）');
    for (const [dim, value] of Object.entries(affectionBase)) close(snapshot.character.affection[dim], value);
    assert.equal(snapshot.character.memory.count, memoryEntries.length);
    assert.equal(typeof snapshot.world.seed, 'string');
    assert.ok(snapshot.world.seed.length > 0);
    assert.ok(['user-entered', 'random'].includes(snapshot.world.seedSource));
    assert.equal(snapshot.world.nature, '内陆平原');
    assert.equal(snapshot.world.civ, '乡镇');

    const presetGen = await import('../../../app/dist/core/init/preset-gen.js');
    const expectedResting = emotionMod.emotionInitOfBits(bits).base;
    const expectedRestingNine = presetGen.restingOf(bits).resting;
    const expectedAffectionBase = presetGen.affectionBaseOf(bits).base;
    const initParams = snapshot.initParams;
    assert.equal(initParams.version, 'init-params/v1');
    assert.equal(initParams.at, 1790000100);
    assert.equal(initParams.classId, snapshot.classId);
    assert.deepEqual(Object.keys(initParams.axes), ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);
    assert.deepEqual(initParams.axes, PROFILE_AXES);
    assert.deepEqual(initParams.axisValues, initParams.axes);
    assert.equal(initParams.axisValues.P6, PROFILE_AXES.P6, 'axisValues 含 P6');
    assert.equal(initParams.axisValues.P7, PROFILE_AXES.P7, 'axisValues 含 P7');
    assert.deepEqual(Object.keys(initParams.personaAxes), ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);
    for (const id of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']) {
      close(initParams.personaAxes[id], (PROFILE_AXES[id] + 100) / 200);
    }
    assert.equal(Object.keys(initParams.resting).length, 10);
    for (const [dim, value] of Object.entries(expectedResting)) close(initParams.resting[dim], value);
    for (const [dim, value] of Object.entries(expectedRestingNine)) close(initParams.resting[dim], value);
    assert.equal(Object.keys(initParams.affectionBase).length, 5);
    assert.equal(initParams.affectionBase.aff_longing, undefined, '不造 aff_longing 第 6 维');
    assert.deepEqual(Object.keys(initParams.affectionBase).sort(), Object.keys(expectedAffectionBase).sort());
    for (const [dim, value] of Object.entries(expectedAffectionBase)) close(initParams.affectionBase[dim], value);
    assert.match(initParams.source, /confirm/u);
    const initRead = readSnapshotInitParams(snapshot);
    assert.equal(initRead.reason, null);
    assert.equal(initRead.params.version, 'init-params/v1');
    assert.equal(initRead.params.classId, snapshot.classId);
    assert.deepEqual(initRead.params.axes, initParams.axes);
    assert.deepEqual(initRead.params.personaAxes, initParams.personaAxes);
    assert.deepEqual(initRead.params.resting, initParams.resting);
    assert.deepEqual(initRead.params.affectionBase, initParams.affectionBase);

    const diag = diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(diag.ok, true);
    assert.equal(diag.complete, true);
    assert.deepEqual(diag.missing, []);
    assert.equal(diag.emotionDims, 10);
    assert.equal(diag.affectionDims, 5);
    assert.deepEqual(diag.affectionMissing, ['aff_longing']);
    assert.equal(diag.initParams.version, 'init-params/v1');
    assert.equal(diag.initParams.axesDims, 15);
    assert.equal(diag.initParams.personaAxesDims, 7);
    assert.equal(diag.initParams.restingDims, 10);
    assert.equal(diag.initParams.affectionBaseDims, 5);
    assert.equal(diag.backfill, null, '新档案不是回填');
    assert.equal(snapshotCompletionOf(snapshot).complete, true);

    const birth = readJson(paths.birthTurnPath);
    assert.equal(birth.turn, 0);
    assert.equal(birth.at, 1790000100);
    assert.equal(birth.worldStatic.seed, snapshot.world.seed);
    assert.equal(Object.keys(birth.emotionResting).length, 10);
    assert.equal(Object.keys(birth.affectionBase).length, 5);
  } finally {
    t.cleanup();
  }
});

test('新档案 confirm 失败可见且不写半截：缺/坏 classId、缺数据件原函数失败', async () => {
  const baseRaw = {
    schema: 'snapshot/1', at: 1790000100, turn: 0, classId: 'RLRLRLRL',
    preset: { version: 'test/v1', pending: [] },
    character: { archive: { name: '小云', self_claim: '我', birthday: '2006-03-04', user_name: '', user_gender: '', user_birth_month: '' } },
    world: { nature: '内陆平原', civ: '乡镇' },
    gates: {}, gaps: [],
  };
  const fields = baseRaw.character.archive;
  const profileResult = { classId: 'RLRLRLRL', axes: { ...PROFILE_AXES } };
  assert.throws(() => completeSnapshotAtConfirm({
    rawSnapshot: { ...baseRaw, classId: undefined }, atEpochSeconds: 1790000100, world: baseRaw.world,
    deadArchiveFields: fields, memoryCount: 0, dataDir, profileResult,
  }), /classId/u);
  assert.throws(() => completeSnapshotAtConfirm({
    rawSnapshot: { ...baseRaw, classId: 'RR' }, atEpochSeconds: 1790000100, world: baseRaw.world,
    deadArchiveFields: fields, memoryCount: 0, dataDir, profileResult,
  }), /emotionInitOfBits|静态|位数|极性|长度|数组/u);
  assert.throws(() => completeSnapshotAtConfirm({
    rawSnapshot: baseRaw, atEpochSeconds: 1790000100, world: baseRaw.world,
    deadArchiveFields: fields, memoryCount: 0, dataDir,
  }), /15 轴|profile\.result\.axes|axes/u, '缺 axes 必须 fail-visible，不拿 classId 反推');
  assert.throws(() => completeSnapshotAtConfirm({
    rawSnapshot: baseRaw, atEpochSeconds: 1790000100, world: baseRaw.world,
    deadArchiveFields: fields, memoryCount: 0, dataDir,
    profileResult: { classId: 'RLRLRLRL', axes: { S1: 1 } },
  }), /15 轴|axes/u, 'axes 不齐必须 fail-visible');

  const t = tempRoot('xinyun-snapshot-fail-');
  try {
    const store = makeStore(t.archivesRoot);
    const missingData = join(t.dir, 'missing-data');
    mkdirSync(missingData, { recursive: true });
    const { machine } = makeMachine(store, { dataDir: missingData });
    const archive = store.create({ id: 'a-bad-data', name: '坏数据' });
    await runThrough(machine, archive.archiveId, 'compile', sampleArchiveInput());
    const paths = xinyunPaths(archive.runtimeDir);
    await assert.rejects(
      () => machine.step(archive.archiveId, 'confirm', { atEpochSeconds: 1790000100 }),
      (error) => error.code === 'INIT_SNAPSHOT_FAILED' && /vad-loads|数据件/u.test(error.message),
    );
    assert.equal(existsSync(paths.snapshotPath), false, '补全失败不得留骨架/半截断面');
    assert.equal(existsSync(paths.deadArchivePath), false, '补全失败不得封存死档案');
    assert.equal(store.readManifest(archive.archiveId, archive.runtimeDir).state.sealed, false);
  } finally {
    t.cleanup();
  }
});

test('新档案 confirm 缺 profile.result.axes：INIT_SNAPSHOT_FAILED 不写半截', async () => {
  const t = tempRoot('xinyun-snapshot-no-axes-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const archive = store.create({ id: 'a-no-axes', name: '缺轴' });
    await machine.step(archive.archiveId, 'profile', { axes: { S1: 20 }, result: { classId: 'RLRLRLRL' } });
    await machine.step(archive.archiveId, 'render', { freeText: '她喜欢下雨天', model: 'fake', promptVersion: 'test/v1' });
    await machine.step(archive.archiveId, 'render/confirm', {});
    await machine.step(archive.archiveId, 'archive', sampleArchiveInput());
    await machine.step(archive.archiveId, 'compile', {});
    const paths = xinyunPaths(archive.runtimeDir);
    await assert.rejects(
      () => machine.step(archive.archiveId, 'confirm', { atEpochSeconds: 1790000100 }),
      (error) => error.code === 'INIT_SNAPSHOT_FAILED' && /axes|15 轴/u.test(error.message),
    );
    assert.equal(existsSync(paths.snapshotPath), false, '缺 axes 不得留半截 snapshot');
    assert.equal(existsSync(paths.deadArchivePath), false, '缺 axes 不得封存死档案');
    assert.equal(store.readManifest(archive.archiveId, archive.runtimeDir).state.sealed, false);
  } finally {
    t.cleanup();
  }
});

test('旧档案自动回填：补齐基线并保留 turn/at/archive/world/历史；幂等、第二次零写入', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const base = readJson(paths.snapshotPath);
    const old = oldSnapshotOf(base);
    writeJsonFile(paths.snapshotPath, old);
    writeJsonFile(paths.memoryPath, {
      schema: 'memory-library/v1',
      entries: [
        { id: 'm1', text: '第一句', memoryType: '情景', at: 1790005000, lastAt: 1790005000, source: 'xinyun:turn' },
        { id: 'm2', text: '第二句', memoryType: '情景', at: 1790005010, lastAt: 1790005010, source: 'xinyun:turn' },
      ],
      atoms: [],
    });
    const history = { schema: 'chat-log/v1', lines: [{ at: 1790005000, who: 'user', text: '原话', messageId: 'm1', txid: 't1', turn: 2 }] };
    writeJsonFile(paths.chatLogPath, history);
    writeJsonFile(join(paths.turnsDir, '0002.json'), { schema: 'xinyun-turn/v1', turn: 2, preserved: true });
    const preserved = {
      chat: readText(paths.chatLogPath),
      turn2: readText(join(paths.turnsDir, '0002.json')),
      memory: readText(paths.memoryPath),
      dead: readText(paths.deadArchivePath),
      manifest: readText(paths.manifestPath),
      birth: readText(paths.birthTurnPath),
    };

    const first = await ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790009000 });
    assert.equal(first.ok, true);
    assert.equal(first.changed, true);
    assert.equal(first.complete, true);
    assert.deepEqual(first.filled.sort(), [
      'character.affection', 'character.emotion', 'character.memory.count', 'initParams', 'world.seed', 'world.seedSource',
    ].sort());

    const after = readJson(paths.snapshotPath);
    const emotionMod = await import('../../../app/dist/core/init/snapshot-emotion.js');
    const bits = [...old.classId];
    const rest = emotionMod.emotionInitOfBits(bits).base;
    const affectionBase = emotionMod.affectionBaseSeedOf(bits);
    assert.equal(after.turn, old.turn, '保留 turn');
    assert.equal(after.at, old.at, '保留 at');
    assert.equal(after.classId, old.classId);
    assert.deepEqual(after.preset, old.preset);
    assert.deepEqual(after.character.archive, old.character.archive);
    assert.equal(after.world.nature, '内陆平原');
    assert.equal(after.world.civ, '乡镇');
    assert.equal(after.world.sync, false);
    assert.equal(Object.keys(after.character.emotion).length, 10);
    for (const [dim, value] of Object.entries(rest)) close(after.character.emotion[dim], value);
    assert.equal(Object.keys(after.character.affection).length, 5);
    for (const [dim, value] of Object.entries(affectionBase)) close(after.character.affection[dim], value);
    assert.equal(after.character.memory.count, 2);
    assert.match(after.world.seed, /^[0-9a-f-]{36}$/iu);
    assert.equal(after.world.seedSource, 'random');
    const presetGen = await import('../../../app/dist/core/init/preset-gen.js');
    const expectedResting = emotionMod.emotionInitOfBits(bits).base;
    const expectedAffectionBase = presetGen.affectionBaseOf(bits).base;
    const initParams = after.initParams;
    assert.equal(initParams.version, 'init-params/v1');
    assert.equal(initParams.at, 1790000100, '取原确认时刻');
    assert.equal(initParams.classId, old.classId);
    assert.deepEqual(initParams.axes, PROFILE_AXES);
    assert.deepEqual(initParams.axisValues, PROFILE_AXES);
    for (const id of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']) close(initParams.personaAxes[id], (PROFILE_AXES[id] + 100) / 200);
    assert.equal(Object.keys(initParams.resting).length, 10);
    for (const [dim, value] of Object.entries(expectedResting)) close(initParams.resting[dim], value);
    assert.equal(Object.keys(initParams.affectionBase).length, 5);
    assert.equal(initParams.affectionBase.aff_longing, undefined, '不造 aff_longing 第 6 维');
    for (const [dim, value] of Object.entries(expectedAffectionBase)) close(initParams.affectionBase[dim], value);
    assert.match(initParams.source, /backfill/u);
    const initRead = readSnapshotInitParams(after);
    assert.equal(initRead.params.classId, old.classId);
    assert.deepEqual(initRead.params.axes, PROFILE_AXES);
    assert.equal(after.initBackfill.schema, 'xinyun-snapshot-backfill/v1');
    assert.equal(after.initBackfill.synthetic, true);
    assert.equal(after.initBackfill.atEpochSeconds, 1790009000);
    assert.equal(after.initBackfill.fields.includes('character.emotion'), true);
    assert.equal(after.initBackfill.fields.includes('initParams'), true);
    assert.ok(after.gaps.some((gap) => gap.includes('断面回填（非原始状态）') && gap.includes('initParams')));
    assert.ok(after.gaps.some((gap) => gap.includes('aff_longing')));
    assert.deepEqual(after.gaps.slice(0, old.gaps.length), old.gaps, '旧 gaps 保留在前面');

    assert.equal(readText(paths.chatLogPath), preserved.chat, '聊天历史原样保留');
    assert.equal(readText(join(paths.turnsDir, '0002.json')), preserved.turn2, '轮档原样保留');
    assert.equal(readText(paths.memoryPath), preserved.memory, '记忆库原样保留');
    assert.equal(readText(paths.deadArchivePath), preserved.dead, '死档案原样保留');
    assert.equal(readText(paths.manifestPath), preserved.manifest, 'manifest 原样保留');
    assert.equal(readText(paths.birthTurnPath), preserved.birth, '出生基线原样保留');

    const bytesAfter = readText(paths.snapshotPath);
    const second = await ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790009999 });
    assert.equal(second.ok, true);
    assert.equal(second.changed, false, '完整断面再次调用零写入');
    assert.equal(readText(paths.snapshotPath), bytesAfter);
    const diag = diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(diag.complete, true);
    assert.equal(diag.backfill.schema, 'xinyun-snapshot-backfill/v1');
  } finally {
    t.cleanup();
  }
});

test('旧档案回填：已有 initParams 原样保留；缺 init-state/axes fail-visible 且不写半截', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const base = readJson(paths.snapshotPath);
    const old = oldSnapshotOf(base);
    const existingInitParams = {
      ...structuredClone(base.initParams),
      classId: old.classId,
      at: 1788888888,
      source: 'preserved-existing-block',
    };
    writeJsonFile(paths.snapshotPath, { ...old, initParams: existingInitParams });
    const preserved = await ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790009000 });
    assert.equal(preserved.ok, true);
    assert.equal(preserved.changed, true);
    assert.equal(preserved.filled.includes('initParams'), false, '已有 initParams 不覆盖');
    const after = readJson(paths.snapshotPath);
    assert.deepEqual(after.initParams, existingInitParams, '已有 initParams 原样保留');
    assert.equal(after.turn, old.turn);
    assert.equal(after.at, old.at);

    writeJsonFile(paths.snapshotPath, old);
    const oldBytes = readText(paths.snapshotPath);
    const stateRaw = readJson(paths.initStatePath);
    stateRaw.steps.profile.result = { classId: stateRaw.steps.profile.result.classId };
    writeJsonFile(paths.initStatePath, stateRaw);
    await assert.rejects(
      () => ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790009000 }),
      /profile\.result\.axes|15 轴|axes/u,
    );
    assert.equal(readText(paths.snapshotPath), oldBytes, '缺 axes 失败不改 snapshot');
    const diag = diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(diag.complete, false);
    assert.equal(diag.missing.includes('initParams'), true, '只读诊断可见 initParams 缺失（axis 源缺失由回填抛错）');

    writeJsonFile(paths.snapshotPath, old);
    rmSync(paths.initStatePath, { force: true });
    const oldBytes2 = readText(paths.snapshotPath);
    await assert.rejects(
      () => ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790009000 }),
      /init-state\.json/u,
    );
    assert.equal(readText(paths.snapshotPath), oldBytes2, '缺 init-state 失败不改 snapshot');
  } finally {
    t.cleanup();
  }
});

test('已 complete 旧快照（有 emotion/affection/initBackfill）仅缺 initParams：ensure/background 回填、幂等、缺来源不破坏', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const old = oldSnapshotOf(readJson(paths.snapshotPath));
    writeJsonFile(paths.snapshotPath, old);
    const seeded = await ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790009000 });
    assert.equal(seeded.changed, true);

    // 模拟真实档案：旧快照已补齐 emotion/affection/seed/initBackfill（complete），但缺 initParams
    const completeOld = readJson(paths.snapshotPath);
    delete completeOld.initParams;
    writeJsonFile(paths.snapshotPath, completeOld);
    writeJsonFile(paths.chatLogPath, { schema: 'chat-log/v1', lines: [{ at: 1790005000, who: 'user', text: '原话', messageId: 'm1', txid: 't1', turn: 2 }] });
    writeJsonFile(join(paths.turnsDir, '0002.json'), { schema: 'xinyun-turn/v1', turn: 2, preserved: true });
    const history = {
      chat: readText(paths.chatLogPath),
      turn2: readText(join(paths.turnsDir, '0002.json')),
      memory: readText(paths.memoryPath),
      dead: readText(paths.deadArchivePath),
      manifest: readText(paths.manifestPath),
    };

    const beforeDiag = diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(beforeDiag.ok, true);
    assert.equal(beforeDiag.complete, false, '缺 initParams 时 complete 不得撒谎');
    assert.deepEqual(beforeDiag.missing, ['initParams']);
    assert.equal(beforeDiag.initParams, null);

    const first = await ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790015000 });
    assert.equal(first.ok, true);
    assert.equal(first.changed, true);
    assert.deepEqual(first.filled, ['initParams']);
    const after = readJson(paths.snapshotPath);
    assert.equal(after.turn, completeOld.turn, 'turn 不变');
    assert.equal(after.at, completeOld.at, 'at 不变');
    assert.deepEqual(after.character.emotion, completeOld.character.emotion, '既有情绪不变');
    assert.deepEqual(after.character.affection, completeOld.character.affection, '既有感情不变');
    assert.equal(after.world.seed, completeOld.world.seed, '既有 seed 不变');
    assert.deepEqual(after.character.archive, completeOld.character.archive);
    assert.equal(after.initParams.version, 'init-params/v1');
    assert.equal(after.initParams.at, 1790000100, '取原确认时刻');
    assert.equal(after.initParams.classId, completeOld.classId);
    assert.deepEqual(after.initParams.axes, PROFILE_AXES);
    assert.deepEqual(after.initParams.axisValues, PROFILE_AXES);
    assert.equal(Object.keys(after.initParams.resting).length, 10);
    assert.equal(Object.keys(after.initParams.affectionBase).length, 5);
    assert.equal(after.initParams.affectionBase.aff_longing, undefined);
    assert.match(after.initParams.source, /backfill/u);
    assert.equal(readSnapshotInitParams(after).params.classId, completeOld.classId);
    assert.equal(after.initBackfill.schema, 'xinyun-snapshot-backfill/v1');
    assert.equal(after.initBackfill.runs, 2, '已有 initBackfill 也继续累加');
    assert.equal(after.initBackfill.firstAtEpochSeconds, 1790009000, '保留首次回填时间');
    assert.equal(after.initBackfill.atEpochSeconds, 1790015000);
    assert.equal(after.initBackfill.fields.includes('character.emotion'), true, '旧 fields 保留');
    assert.equal(after.initBackfill.fields.includes('initParams'), true);
    assert.deepEqual(after.initBackfill.filledNow, ['initParams']);
    assert.ok(after.gaps.some((gap) => gap.includes('initParams')));
    assert.equal(readText(paths.chatLogPath), history.chat, '聊天历史原样保留');
    assert.equal(readText(join(paths.turnsDir, '0002.json')), history.turn2, '轮档原样保留');
    assert.equal(readText(paths.memoryPath), history.memory, '记忆库原样保留');
    assert.equal(readText(paths.deadArchivePath), history.dead, '死档案原样保留');
    assert.equal(readText(paths.manifestPath), history.manifest, 'manifest 原样保留');

    const afterDiag = diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(afterDiag.ok, true);
    assert.equal(afterDiag.complete, true);
    assert.deepEqual(afterDiag.missing, []);
    assert.equal(afterDiag.initParams.version, 'init-params/v1');
    assert.equal(afterDiag.initParams.axesDims, 15);

    const bytesAfter = readText(paths.snapshotPath);
    const second = await ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790015999 });
    assert.equal(second.ok, true);
    assert.equal(second.changed, false, '再次运行零写入');
    assert.equal(readText(paths.snapshotPath), bytesAfter);

    // background tick 路径同样对「已 complete 仅缺 initParams」触发回填
    writeJsonFile(paths.snapshotPath, completeOld);
    const bgDataDir = makeBackgroundDataDir(t.dir);
    const service = createBackgroundService({ store, dataDir: bgDataDir, clock: () => 1790017000 });
    try {
      const tick1 = await service.tickArchive(archive.archiveId, { now: 1790017000 });
      assert.equal(tick1.ok, true, JSON.stringify(tick1));
      assert.equal(tick1.snapshotCompletion.changed, true);
      assert.deepEqual(tick1.snapshotCompletion.filled, ['initParams']);
      const bgAfter = readJson(paths.snapshotPath);
      assert.equal(bgAfter.turn, completeOld.turn);
      assert.equal(bgAfter.at, completeOld.at);
      assert.equal(bgAfter.initParams.classId, completeOld.classId);
      const tick2 = await service.tickArchive(archive.archiveId, { now: 1790017060 });
      assert.equal(tick2.ok, true);
      assert.equal(tick2.snapshotCompletion.changed, false);
      const entry = service.diagnostics().archives.find((item) => item.archiveId === archive.archiveId);
      assert.equal(entry.snapshot.complete, true);
      assert.equal(entry.snapshot.initParams.version, 'init-params/v1');
    } finally {
      service.dispose();
    }

    // 缺来源（init-state/axes）fail-visible，且不破坏 snapshot
    writeJsonFile(paths.snapshotPath, completeOld);
    const oldBytes = readText(paths.snapshotPath);
    const stateRaw = readJson(paths.initStatePath);
    stateRaw.steps.profile.result = { classId: stateRaw.steps.profile.result.classId };
    writeJsonFile(paths.initStatePath, stateRaw);
    await assert.rejects(
      () => ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790018000 }),
      /profile\.result\.axes|15 轴|axes/u,
    );
    assert.equal(readText(paths.snapshotPath), oldBytes, '缺 axes 失败不改 snapshot');
    const missingDiag = diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(missingDiag.complete, false);
    assert.deepEqual(missingDiag.missing, ['initParams']);
  } finally {
    t.cleanup();
  }
});

test('已有 initParams 不完整/坏：诊断 complete:false 且可推导时自动重算替换', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const valid = readJson(paths.snapshotPath);
    const incomplete = {
      ...valid,
      initParams: {
        version: 'init-params/v1',
        at: valid.initParams.at,
        classId: valid.classId,
        axes: { S1: valid.initParams.axes.S1 },
        personaAxes: { P1: valid.initParams.personaAxes.P1 },
        resting: { emo_joy: valid.initParams.resting.emo_joy },
        affectionBase: { aff_intimacy: valid.initParams.affectionBase.aff_intimacy },
        source: 'incomplete-block',
      },
    };
    writeJsonFile(paths.snapshotPath, incomplete);
    const diagIncomplete = diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(diagIncomplete.complete, false, '不完整 initParams 不得判 complete');
    assert.deepEqual(diagIncomplete.missing, ['initParams']);
    assert.match(diagIncomplete.initParamsIssue, /不完整/u);

    const repaired = await ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790020000 });
    assert.equal(repaired.ok, true);
    assert.equal(repaired.changed, true);
    assert.deepEqual(repaired.filled, ['initParams']);
    const afterRepair = readJson(paths.snapshotPath);
    assert.equal(afterRepair.turn, valid.turn);
    assert.equal(afterRepair.at, valid.at);
    assert.deepEqual(afterRepair.character.emotion, valid.character.emotion);
    assert.deepEqual(afterRepair.initParams.axes, PROFILE_AXES);
    assert.equal(Object.keys(afterRepair.initParams.personaAxes).length, 7);
    assert.equal(Object.keys(afterRepair.initParams.resting).length, 10);
    assert.equal(Object.keys(afterRepair.initParams.affectionBase).length, 5);
    assert.equal(diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir }).complete, true);

    // 坏块（readInitParams 会抛）同样不误判 complete，且能重算
    const malformed = { ...valid, initParams: { version: 'init-params/v1', axes: 'broken' } };
    writeJsonFile(paths.snapshotPath, malformed);
    const diagBad = diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(diagBad.complete, false);
    assert.deepEqual(diagBad.missing, ['initParams']);
    assert.equal(diagBad.ok, true, '坏 initParams 由重算修复，不作为不可恢复错误阻断诊断');
    const repairedBad = await ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790020100 });
    assert.equal(repairedBad.changed, true);
    assert.deepEqual(repairedBad.filled, ['initParams']);
    assert.equal(diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir }).complete, true);
  } finally {
    t.cleanup();
  }
});

test('旧档案回填失败不破坏 snapshot：坏 classId / 缺数据件均抛出且 diagnostics 可见', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const old = oldSnapshotOf(readJson(paths.snapshotPath));
    const bad = { ...old, classId: 'BAD' };
    writeJsonFile(paths.snapshotPath, bad);
    const bytesBad = readText(paths.snapshotPath);
    await assert.rejects(
      () => ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790009000 }),
      /classId|极性/u,
    );
    assert.equal(readText(paths.snapshotPath), bytesBad, '坏 classId 失败不改 snapshot');
    const diagBad = diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(diagBad.ok, false);
    assert.equal(diagBad.complete, false);
    assert.match(diagBad.error.message, /classId|极性/u);

    writeJsonFile(paths.snapshotPath, old);
    const bytesOld = readText(paths.snapshotPath);
    const missingData = join(t.dir, 'missing-data');
    mkdirSync(missingData, { recursive: true });
    await assert.rejects(
      () => ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir: missingData, nowSeconds: 1790009000 }),
      /vad-loads|数据件/u,
    );
    assert.equal(readText(paths.snapshotPath), bytesOld, '缺数据件失败不改 snapshot');
    assert.throws(
      () => ensureSnapshotCompleteLocked({ runtimeDir: archive.runtimeDir, dataDir: missingData }),
      /vad-loads|数据件/u,
    );
    assert.equal(readText(paths.snapshotPath), bytesOld, '锁内入口失败也不改 snapshot');
  } finally {
    t.cleanup();
  }
});

test('回填触发：preflight 自动补齐且幂等；background tick 自动补齐并暴露 diagnostics', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const old = oldSnapshotOf(readJson(paths.snapshotPath));
    writeJsonFile(paths.snapshotPath, old);

    const pf1 = await preflight(firstTurnInput(archive), { store, dataDir, modelAvailable: () => true, lockProbe: () => true });
    assert.equal(pf1.ok, true, JSON.stringify(pf1.errors));
    assert.equal(pf1.snapshotCompletion.changed, true);
    assert.equal(snapshotCompletionOf(readJson(paths.snapshotPath)).complete, true);
    assert.equal(readJson(paths.snapshotPath).turn, 2, 'preflight 回填不改 turn');
    const pf2 = await preflight(firstTurnInput(archive), { store, dataDir, modelAvailable: () => true, lockProbe: () => true });
    assert.equal(pf2.ok, true);
    assert.equal(pf2.snapshotCompletion.changed, false, 'preflight 再次运行幂等');

    // 重新置回旧断面，验证 background tick/startup 补跑路径
    writeJsonFile(paths.snapshotPath, old);
    const bgDataDir = makeBackgroundDataDir(t.dir);
    const service = createBackgroundService({ store, dataDir: bgDataDir, clock: () => 1790010000 });
    try {
      const tick1 = await service.tickArchive(archive.archiveId, { now: 1790010000 });
      assert.equal(tick1.ok, true, JSON.stringify(tick1));
      assert.equal(tick1.snapshotCompletion.changed, true);
      assert.equal(snapshotCompletionOf(readJson(paths.snapshotPath)).complete, true);
      const tick2 = await service.tickArchive(archive.archiveId, { now: 1790010060 });
      assert.equal(tick2.ok, true);
      assert.equal(tick2.snapshotCompletion.changed, false);
      const diag = service.diagnostics();
      const entry = diag.archives.find((item) => item.archiveId === archive.archiveId);
      assert.equal(entry.snapshot.complete, true);
      assert.equal(entry.snapshot.backfill.schema, 'xinyun-snapshot-backfill/v1');
      assert.equal(entry.snapshotBackfillError, null);
    } finally {
      service.dispose();
    }

    // 坏断面：tick 仍能继续，但诊断可见且 snapshot 不被破坏
    const bad = { ...old, classId: 'BAD' };
    writeJsonFile(paths.snapshotPath, bad);
    const badBytes = readText(paths.snapshotPath);
    const failing = createBackgroundService({ store, dataDir: bgDataDir, clock: () => 1790010100 });
    try {
      const tick = await failing.tickArchive(archive.archiveId, { now: 1790010100 });
      assert.equal(tick.ok, true, '回填失败只记诊断不阻断后台调度');
      assert.equal(tick.snapshotCompletion.ok, false);
      assert.equal(readText(paths.snapshotPath), badBytes, '失败不改损坏前的 snapshot');
      const diag = failing.diagnostics();
      const entry = diag.archives.find((item) => item.archiveId === archive.archiveId);
      assert.equal(entry.snapshot.ok, false);
      assert.ok(entry.snapshotBackfillError);
      assert.match(entry.snapshotBackfillError.message, /classId|极性/u);
    } finally {
      failing.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('回填后 state-advance 真正推进：情绪按 Δt 回落、派生与表达现算、gaps 减少', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const old = oldSnapshotOf(readJson(paths.snapshotPath));
    writeJsonFile(paths.snapshotPath, old);
    await ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790009000 });
    const backfilled = readJson(paths.snapshotPath);
    assert.equal(backfilled.character.derived, undefined);
    assert.equal(backfilled.character.expression, undefined);
    assert.equal(backfilled.character.restingDrift, undefined);
    assert.equal(backfilled.world.seedSource, 'random');

    // 模拟上一次交互后偏离静息：emo_joy 抬高；验证按真实 Δt 回落而非 skipped
    const snapshot = structuredClone(backfilled);
    snapshot.character.emotion.emo_joy = 0.9;
    const at = snapshot.at + 3600;
    const result = advanceSnapshotState({ snapshot, atEpochSeconds: at, dataDir });
    assert.equal(result.reading.status, 'applied');
    assert.equal(result.reading.applied, true);
    assert.equal(result.reading.emotion.applied, true);
    assert.equal(backfilled.initParams.personaAxes.P2, (PROFILE_AXES.P2 + 100) / 200);
    assert.equal(result.reading.emotion.recovery.status, 'given');
    assert.equal(result.reading.emotion.recovery.t, backfilled.initParams.personaAxes.P2);
    assert.equal(result.reading.derived.applied, true);
    assert.equal(result.reading.expression.applied, true);
    assert.equal(result.reading.affection.applied, true, 'affection 按真实 Δt 回归（当前=基线时数值不变但算式已执行）');
    assert.equal(result.reading.affection.status, 'applied');

    const emotionMod = await import('../../../app/dist/core/init/snapshot-emotion.js');
    const dynamics = await import('../../../app/dist/core/numeric/emotion-dynamics.js');
    const halfLife = readJson(join(dataDir, 'emotion-half-life.json'));
    const multiplier = dynamics.recoveryMultiplierOf(backfilled.initParams.personaAxes.P2, halfLife);
    assert.equal(result.reading.emotion.multiplier, multiplier);
    const resting = emotionMod.emotionInitOfBits([...snapshot.classId]).base;
    const factor = dynamics.decayFactorOf(halfLife.dims.emo_joy.tauMinutes * multiplier, 3600);
    const expectedJoy = Math.min(1, Math.max(0, resting.emo_joy + (0.9 - resting.emo_joy) * factor));
    close(result.snapshot.character.emotion.emo_joy, expectedJoy);
    assert.ok(result.snapshot.character.emotion.emo_joy < 0.9);
    assert.ok(result.snapshot.character.emotion.emo_joy > resting.emo_joy);
    assert.equal(Number.isFinite(result.snapshot.character.derived.valence), true);
    assert.equal(Number.isFinite(result.snapshot.character.derived.ambivalence), true);
    assert.equal(Number.isFinite(result.snapshot.character.derived.arousal), true);
    assert.equal(Number.isFinite(result.snapshot.character.expression.actionDensity), true);
    assert.deepEqual(result.snapshot.gaps, backfilled.gaps, '推进不改历史 gaps 字段');

    const gaps = result.reading.gaps;
    assert.ok(gaps.length < old.gaps.length, `gaps 应减少：旧 ${old.gaps.length} 条 → 新 ${gaps.length} 条`);
    assert.equal(gaps.some((gap) => /缺 character\.(emotion|derived|expression)/u.test(gap)), false);
    assert.equal(gaps.some((gap) => gap.includes('感情 affection 未推进')), false);
    assert.ok(gaps.some((gap) => gap.includes('aff_longing')), '无期待驱动值时 aff_longing 跳过 gap 可见');
  } finally {
    t.cleanup();
  }
});

test('旧 13 轴不再兼容回填：拒绝补造 P6/P7，旧 snapshot 字节不动、文件保留', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const old = oldSnapshotOf(readJson(paths.snapshotPath));
    writeJsonFile(paths.snapshotPath, old);
    const stateRaw = readJson(paths.initStatePath);
    const legacyAxes = { ...stateRaw.steps.profile.result.axes };
    delete legacyAxes.P6;
    delete legacyAxes.P7;
    stateRaw.steps.profile.result.axes = legacyAxes;
    writeJsonFile(paths.initStatePath, stateRaw);
    const bytesBefore = readText(paths.snapshotPath);

    await assert.rejects(
      () => ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790009000 }),
      /旧 13 轴不再兼容/u,
      '存量 13 轴不得悄悄补 P6/P7 或回填',
    );
    assert.equal(readText(paths.snapshotPath), bytesBefore, '拒绝后旧 snapshot 字节原样保留，不删除');
    assert.equal(readJson(paths.initStatePath) !== null, true, '旧 init-state 文件保留');
  } finally {
    t.cleanup();
  }
});

test('轴集混合/其余数量 fail-visible：新 confirm 只收 15 轴、回填拒混合轴集、坏 initParams 诊断不撒谎', async () => {
  const baseRaw = {
    schema: 'snapshot/1', at: 1790000100, turn: 0, classId: 'RLRLRLRL',
    preset: { version: 'test/v1', pending: [] },
    character: { archive: { name: '小云', self_claim: '我', birthday: '2006-03-04', user_name: '', user_gender: '', user_birth_month: '' } },
    world: { nature: '内陆平原', civ: '乡镇' }, gates: {}, gaps: [],
  };
  const legacyAxes = { ...PROFILE_AXES };
  delete legacyAxes.P6;
  delete legacyAxes.P7;
  const missingP7 = { ...PROFILE_AXES };
  delete missingP7.P7;

  assert.throws(() => completeSnapshotAtConfirm({
    rawSnapshot: baseRaw, atEpochSeconds: 1790000100, world: baseRaw.world,
    deadArchiveFields: baseRaw.character.archive, memoryCount: 0, dataDir,
    profileResult: { classId: 'RLRLRLRL', axes: missingP7 },
  }), /轴集不合法/u, '14 轴混合形状必须拒收');
  assert.throws(() => completeSnapshotAtConfirm({
    rawSnapshot: baseRaw, atEpochSeconds: 1790000100, world: baseRaw.world,
    deadArchiveFields: baseRaw.character.archive, memoryCount: 0, dataDir,
    profileResult: { classId: 'RLRLRLRL', axes: legacyAxes },
  }), /旧 13 轴不再兼容/u, '新档案 confirm 不接受存量 13 轴');

  const { t, store, archive } = await sealedArchive();
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const valid = readJson(paths.snapshotPath);
    const mixedInit = structuredClone(valid);
    delete mixedInit.initParams.axes.P7;
    delete mixedInit.initParams.axisValues.P7;
    delete mixedInit.initParams.personaAxes.P7;
    writeJsonFile(paths.snapshotPath, mixedInit);
    const diagMixed = diagnoseSnapshotCompletion({ runtimeDir: archive.runtimeDir, dataDir });
    assert.equal(diagMixed.complete, false);
    assert.deepEqual(diagMixed.missing, ['initParams']);
    assert.match(diagMixed.initParamsIssue, /不得混合/u);

    const old = oldSnapshotOf(valid);
    writeJsonFile(paths.snapshotPath, old);
    const oldBytes = readText(paths.snapshotPath);
    const stateRaw = readJson(paths.initStatePath);
    stateRaw.steps.profile.result.axes = { ...legacyAxes, P6: -30 };
    writeJsonFile(paths.initStatePath, stateRaw);
    await assert.rejects(
      () => ensureArchiveSnapshotComplete({ store, archiveId: archive.archiveId, dataDir, nowSeconds: 1790009000 }),
      /轴集不合法/u,
      '回填拒收 13＋P6 混合轴集',
    );
    assert.equal(readText(paths.snapshotPath), oldBytes, '失败不改 snapshot');
  } finally {
    t.cleanup();
  }
});
