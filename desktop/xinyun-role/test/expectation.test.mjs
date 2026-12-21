/**
 * test/expectation.test.mjs —— 期待窗口（承诺／兑现／渴望／信任）薄适配与回合接入测试
 *
 * 覆盖：
 *  1) 显式路径（dataDir/expectation.json ＋ 档案 runtimeDir 的 expectations.json / readings/expectations.jsonl / memory.json）
 *     与原 `/turn` 次序：recordPromises（回合开始）→ advanceExpectations（兑现/失约→信任/渴望）→ recordExpectations（回合结束）；
 *  2) 期待记录/重复/过期策略按原函数（habitCount 升格 implicit、到期未兑现 missed、同 at 幂等 skip）；
 *  3) 产出与读数：driverValues / trustDelta / readings 进 snapshot.stateAdvance.expectation 单一源，
 *     driverValues(aff_longing) / trustDelta(aff_trust) 按原口径写入 character.affection 并留读数；结账记忆写入档案 memory.json；
 *  4) TurnCommitter：prepared/committed 账本缓存幂等（重放 + 崩溃重试不重复记录/结账/追加读数）；
 *  5) 失败 fail-visible 不阻断对话：缺 axes / 缺 expectation.json / 坏台账都只记 gap，回合照常提交；
 *  6) 不调模型（纯本地词表/纯函数）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { TurnCommitter } from '../index.js';
import {
  runExpectationTurn,
  expectationAxesOfSnapshot,
  expectationPathsOf,
  longingOfStore,
  EXPECTATION_TURN_SCHEMA,
} from '../lib/expectation.js';
import { tempRoot, dataDir, makeIo, makeMachine, makeStore, runThrough } from './_fixtures.mjs';
import { xinyunPaths } from '../lib/archive-store.js';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const readLines = (file) => readFileSync(file, 'utf8').trim().split(/\r?\n/u).filter(Boolean);

const EMOTION_BASE = {
  emo_joy: 0.5,
  emo_sadness: 0.2,
  emo_acceptance: 0.3,
  emo_disgust: 0.1,
  emo_fear: 0.3,
  emo_anger: 0.1,
  emo_surprise: 0,
  emo_relief: 0.4,
  emo_approach: 0.5,
  emo_distance: 0.1,
};
const REST_BASE = {
  emo_joy: 0.2,
  emo_sadness: 0.25,
  emo_acceptance: 0.3,
  emo_disgust: 0.15,
  emo_fear: 0.2,
  emo_anger: 0.12,
  emo_surprise: 0.2,
  emo_relief: 0.3,
  emo_approach: 0.4,
  emo_distance: 0.2,
};
/** 八根期待链人格轴取中点：i=c=t=0.5、anx=avo=v=r=k=0.5（19 个派生量回到 data 锚值）。 */
const MID_AFFECTION = {
  aff_intimacy: 0,
  aff_commitment: 0,
  aff_trust: 0,
  aff_attach_anx: 0.5,
  aff_attach_avo: 0.5,
};
const MID_PERSONA = { P1: 0.5, P2: 0.5, P3: 0.5, P4: 0.5, P5: 0.5 };

function close(actual, expected, eps = 1e-9) {
  assert.equal(Number.isFinite(actual), true, `actual 非有限数：${String(actual)}`);
  assert.ok(Math.abs(actual - expected) <= eps, `期望 ${expected}，实际 ${actual}`);
}

async function sealedArchive(prefix = 'xinyun-expectation-') {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, archive };
}

function baseSnapshotOf(archive) {
  return readJson(xinyunPaths(archive.runtimeDir).snapshotPath);
}

function makeSnapshot(base, mutator) {
  const snapshot = {
    ...structuredClone(base),
    at: 1000,
    turn: 0,
    gaps: [],
    character: {
      ...structuredClone(base.character),
      emotion: { ...EMOTION_BASE },
      restingDrift: { dims: 10, drift: {}, rest: { ...REST_BASE }, gaps: [], clamped: [] },
      affection: { ...MID_AFFECTION },
    },
    initParams: {
      ...structuredClone(base.initParams),
      personaAxes: { ...MID_PERSONA },
    },
  };
  if (typeof mutator === 'function') mutator(snapshot);
  return snapshot;
}

// ── 1) 薄适配：承诺句→记录/兑现→渴望/信任读数 + 显式落盘 ────────────────────

test('expectation 适配：承诺句记录→兑现→渴望/信任读数；显式 runtimeDir 台账/读数/结账记忆', async () => {
  const { t, archive } = await sealedArchive('xinyun-expectation-wire-');
  try {
    const snapshot = makeSnapshot(baseSnapshotOf(archive));
    const runtimeDir = join(t.dir, 'runtime-explicit');
    mkdirSync(runtimeDir, { recursive: true });
    const paths = expectationPathsOf({ dataDir, runtimeDir });
    assert.equal(paths.configFile, join(dataDir, 'expectation.json'));
    assert.equal(paths.storeFile, join(runtimeDir, 'expectations.json'));
    assert.equal(paths.readingsFile, join(runtimeDir, 'readings', 'expectations.jsonl'));
    assert.equal(paths.memoryFile, join(runtimeDir, 'memory.json'));

    const axes = expectationAxesOfSnapshot(snapshot);
    assert.equal(axes.intimacy, 0);
    assert.equal(axes.volatility, 0.5);

    // 回合 1（开始）：他承诺「一会儿」；按原函数先记明示期待、再拿同一句判兑现（overlap=1 ⇒ fulfilled）。
    const turn1 = runExpectationTurn({
      snapshot,
      userMessage: '我答应一会儿陪你',
      speech: '我想让你陪我',
      atMs: 1_000_000,
      dataDir,
      runtimeDir,
    });
    assert.equal(turn1.schema, EXPECTATION_TURN_SCHEMA);
    assert.equal(turn1.status, 'ok');
    assert.deepEqual(turn1.gaps, []);
    assert.equal(turn1.promise.created.length, 1);
    assert.equal(turn1.promise.skipped, 0);
    assert.equal(turn1.promise.created[0].kind, 'explicit');
    assert.ok(turn1.promise.created[0].family.startsWith('承诺:'));
    assert.equal(turn1.promise.created[0].dueAt, 1_000_000 + 1800 * 1000);
    assert.equal(turn1.advance.fulfilled, 1);
    assert.equal(turn1.advance.missed, 0);
    assert.equal(turn1.advance.pending, 0);
    assert.equal(turn1.advance.longing.status, 'resolved');
    assert.equal(turn1.advance.longing.phase, 'satisfied');
    // 中点人：base .3 + gainSatisfied .45 × (half .5 × satRamp 1/3 + (1−half) .5 × ratio 1) = .3 + .3 = .6
    close(turn1.advance.driverValues.aff_longing, 0.6, 1e-12);
    close(turn1.driverValues.aff_longing, 0.6, 1e-12);
    assert.equal(turn1.advance.trust.applied, true);
    close(turn1.advance.trust.delta, 0.6 * 0.006, 1e-12);
    close(turn1.trustDelta.aff_trust, 0.6 * 0.006, 1e-12);
    assert.equal(turn1.advance.memory.written, 1);
    assert.equal(turn1.memory.entryIds[0], 'exp-settle-1000000-p1');
    // 回合结束：她这句话识别为期待（原话），落台账待下一轮判。
    assert.equal(turn1.record.created.length, 1);
    assert.equal(turn1.record.created[0].source, '原话');
    assert.equal(turn1.record.created[0].what, '我想让你陪我');
    assert.equal(turn1.record.created[0].kind, 'explicit');
    assert.equal(turn1.record.created[0].hits, 1);

    // 台账/读数落显式路径；结账记忆写入显式 memory.json（memory-library/v1 原形状）。
    const store1 = readJson(paths.storeFile);
    assert.equal(store1.kind, 'expectation-window');
    assert.equal(store1.version, 'expectation-window/v1');
    assert.equal(store1.records.length, 2, '承诺 + 她的期待两条');
    const [oldPromise, herWant] = store1.records;
    assert.equal(oldPromise.state, 'fulfilled');
    assert.equal(oldPromise.fulfilledAt, 1_000_000);
    assert.equal(oldPromise.matchedBy, '我答应一会儿陪你');
    assert.equal(herWant.state, 'pending');
    assert.equal(readLines(paths.readingsFile).length, 3, 'promise + advance + record 各一条读数');
    const memory1 = readJson(paths.memoryFile);
    assert.equal(memory1.schema, 'memory-library/v1');
    const settlement1 = memory1.entries.find((entry) => entry.id === 'exp-settle-1000000-p1');
    assert.ok(settlement1, '结账记忆写入 memory.json');
    assert.match(settlement1.text, /他兑现了：我答应一会儿陪你/);
    assert.equal(existsSync(join(t.dir, 'app')), false, '不写 cwd 默认相对路径');

    // 回合 2（开始）：旧承诺已兑现不动、她的期待仍悬着 ⇒ 渴望升（抗议段）、信任不动；她这句无新期待。
    const turn2 = runExpectationTurn({
      snapshot,
      userMessage: '嗯',
      speech: '嗯',
      atMs: 1_001_000,
      dataDir,
      runtimeDir,
    });
    assert.equal(turn2.status, 'ok');
    assert.equal(turn2.promise.created.length, 0);
    assert.equal(turn2.advance.fulfilled, 0);
    assert.equal(turn2.advance.missed, 0);
    assert.equal(turn2.advance.pending, 1);
    assert.equal(turn2.advance.trust.applied, false);
    assert.equal(turn2.advance.trust.delta, 0);
    assert.equal(turn2.trustDelta, null);
    assert.equal(turn2.advance.longing.phase, 'protest');
    // 1 兑现 + 1 悬着：base .3 + satTerm(.45*(.5*(1/3)+.5*1)=.3) + protest(.35*max(0,.5)=.175) = .775
    close(turn2.advance.driverValues.aff_longing, 0.775, 1e-9);
    close(turn2.driverValues.aff_longing, 0.775, 1e-9);
    assert.equal(turn2.record.created.length, 0);

    const store2 = readJson(paths.storeFile);
    assert.equal(store2.records.length, 2);
    assert.equal(store2.records[0].state, 'fulfilled');
    assert.equal(store2.records[1].state, 'pending');
    assert.equal(readLines(paths.readingsFile).length, 6);
    assert.equal(readJson(paths.memoryFile).entries.length, memory1.entries.length, '无新定论不重复写结账记忆');
    assert.deepEqual(
      { status: longingOfStore({ dataDir, runtimeDir, axes }).status, value: longingOfStore({ dataDir, runtimeDir, axes }).value },
      { status: 'resolved', value: turn2.advance.longing.value },
      '只读渴望与台账落地值一致',
    );
  } finally {
    t.cleanup();
  }
});

// ── 2) 期待记录/重复/过期策略按原函数 ───────────────────────────────────────

test('expectation 适配：同类重复至 habitCount 升 implicit；到期未兑现判 missed；同 at 重跑按 id 幂等', async () => {
  const { t, archive } = await sealedArchive('xinyun-expectation-policy-');
  try {
    const snapshot = makeSnapshot(baseSnapshotOf(archive));
    const runtimeDir = join(t.dir, 'runtime-policy');
    mkdirSync(runtimeDir, { recursive: true });
    const paths = expectationPathsOf({ dataDir, runtimeDir });

    // 她同一句话连说三次（mid 轴 habitCount=3）：hits 1/2 明示（weight 0.6/0.65），第 3 次升 implicit（0.725）。
    for (const atMs of [2_000_000, 2_100_000, 2_200_000]) {
      const result = runExpectationTurn({ snapshot, userMessage: '嗯', speech: '我想让你陪我', atMs, dataDir, runtimeDir });
      assert.equal(result.status, 'ok');
    }
    const records = readJson(paths.storeFile).records;
    assert.equal(records.length, 3);
    assert.deepEqual(records.map((row) => row.hits), [1, 2, 3]);
    assert.deepEqual(records.map((row) => row.kind), ['explicit', 'explicit', 'implicit']);
    close(records[0].weight, 0.6, 1e-12);
    close(records[1].weight, 0.65, 1e-12);
    close(records[2].weight, 0.5 + 0.45 * 0.5, 1e-12);
    assert.equal(records.every((row) => row.family === '我想让你陪我'), true);

    // 同一 at 同一句再跑一次：recordPromises/recordExpectations 按 id 跳过（created 0、skipped 1）。
    const repeated = runExpectationTurn({ snapshot, userMessage: '嗯', speech: '我想让你陪我', atMs: 2_200_000, dataDir, runtimeDir });
    assert.equal(repeated.status, 'ok');
    assert.equal(repeated.record.created.length, 0);
    assert.equal(repeated.record.skipped, 1);
    assert.equal(readJson(paths.storeFile).records.length, 3, '同 at 幂等不重复记');

    // 过期策略（独立台账）：她带「一会儿」的期待到期未兑现 ⇒ missed → 负信任位移 + 失约记忆。
    const expireRuntimeDir = join(t.dir, 'runtime-expire');
    mkdirSync(expireRuntimeDir, { recursive: true });
    const recorded = runExpectationTurn({
      snapshot,
      userMessage: '嗯',
      speech: '希望一会儿陪我',
      atMs: 3_000_000,
      dataDir,
      runtimeDir: expireRuntimeDir,
    });
    assert.equal(recorded.record.created.length, 1);
    const recordedRow = readJson(expectationPathsOf({ dataDir, runtimeDir: expireRuntimeDir }).storeFile).records[0];
    assert.equal(recordedRow.state, 'pending');
    assert.equal(recordedRow.dueAt, 3_000_000 + 1800 * 1000);
    const expired = runExpectationTurn({
      snapshot,
      userMessage: '嗯',
      speech: '嗯',
      atMs: 3_000_000 + 1800 * 1000 + 1000,
      dataDir,
      runtimeDir: expireRuntimeDir,
    });
    assert.equal(expired.advance.missed, 1);
    assert.equal(expired.advance.fulfilled, 0);
    assert.equal(expired.advance.trust.applied, true);
    assert.ok(expired.trustDelta.aff_trust < 0, '失约 ⇒ 负信任位移');
    close(expired.trustDelta.aff_trust, -0.6 * 0.03, 1e-12);
    assert.equal(expired.advance.longing.phase, 'protest');
    const missedRow = readJson(expectationPathsOf({ dataDir, runtimeDir: expireRuntimeDir }).storeFile)
      .records.find((row) => row.id === recordedRow.id);
    assert.equal(missedRow.state, 'missed');
    assert.equal(missedRow.fulfilledAt, null);
    const memory = readJson(join(expireRuntimeDir, 'memory.json'));
    assert.ok(memory.entries.some((entry) => entry.id === `exp-settle-${missedRow.id}` && /他失约了/.test(entry.text)));
  } finally {
    t.cleanup();
  }
});

// ── 3) TurnCommitter：写入 stateAdvance.expectation 单源、driver/trust 写回 affection、重放幂等 ──

test('TurnCommitter expectation：读数进 stateAdvance.expectation 单一源；driver/trust 真实写入 affection；重放不重复落盘', async () => {
  const { t, store, archive } = await sealedArchive('xinyun-expectation-commit-');
  try {
    const snapshot = makeSnapshot(baseSnapshotOf(archive));
    const paths = xinyunPaths(archive.runtimeDir);
    writeFileSync(paths.snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
    const affectionBefore = structuredClone(snapshot.character.affection);
    const committer = new TurnCommitter({ store, dataDir, clock: () => 1600, maxReplyChars: 150 });
    const input = {
      archiveId: archive.archiveId,
      sessionId: 'sess-expectation',
      messageId: 'msg-exp-1',
      userMessage: '我答应一会儿陪你',
      speech: '我想让你陪我',
      maxReplyChars: 150,
    };
    const receipt = await committer.commitTurn(input);
    assert.equal(receipt.turn, 1);
    assert.equal(receipt.expectation.schema, EXPECTATION_TURN_SCHEMA);
    assert.equal(receipt.expectation.status, 'ok');
    assert.equal(receipt.expectation.promise.created.length, 1);
    assert.equal(receipt.expectation.record.created.length, 1);
    assert.equal(receipt.expectation.advance.fulfilled, 1);
    assert.equal(receipt.expectation.advance.pending, 0);
    assert.equal(receipt.expectation.advance.trust.applied, true);
    assert.ok(receipt.expectation.trustDelta.aff_trust > 0);

    const onDisk = readJson(paths.snapshotPath);
    const exp = onDisk.stateAdvance.expectation;
    assert.equal(exp.schema, EXPECTATION_TURN_SCHEMA);
    assert.equal(exp.status, 'ok');
    assert.equal(Number.isFinite(exp.driverValues.aff_longing), true);
    assert.ok(exp.driverValues.aff_longing > 0 && exp.driverValues.aff_longing < 1);
    close(exp.trustDelta.aff_trust, exp.advance.trust.delta, 1e-12);
    assert.equal(exp.readings.file, join(archive.runtimeDir, 'readings', 'expectations.jsonl'));
    assert.equal(exp.readings.fulfilled, 1);
    assert.equal(exp.readings.pending, 0);
    assert.equal(exp.readings.longing.phase, 'satisfied');
    assert.equal(exp.readings.recordCreated, 1);
    assert.equal(exp.readings.promiseCreated, 1);
    assert.equal(onDisk.stateAdvance.expectation.driverValues.aff_longing, exp.driverValues.aff_longing);
    assert.equal(onDisk.stateAdvance.affection.applied, true, 'affection 推进读数入 snapshot.stateAdvance.affection');
    assert.equal(onDisk.stateAdvance.affection.status, 'applied');
    assert.equal(onDisk.character.affection.aff_longing, exp.driverValues.aff_longing, '期待 driver 值写入 aff_longing');
    assert.equal(onDisk.stateAdvance.affection.dims.aff_longing.to, exp.driverValues.aff_longing);
    close(onDisk.stateAdvance.affection.step.expectation.deltas.aff_trust, exp.trustDelta.aff_trust, 1e-12);
    assert.notDeepEqual(onDisk.character.affection, affectionBefore, 'driver/trust 真实改变 affection（不再保留旧值）');
    assert.ok(onDisk.stateAdvance.affection.dims.aff_trust.delta > 0, '信任位移方向为正');
    assert.equal(onDisk.stateAdvance.gaps.some((gap) => gap.includes('期待链驱动值/信任位移')), false, '驱动/信任已写入，不得再记未写入 gap');
    assert.equal(onDisk.gaps.some((gap) => gap.includes('期待链驱动值/信任位移')), false);

    // 台账/读数/结账记忆（承诺兑现 ⇒ memory.json 写入一条 exp-settle-<id>）。
    const expPaths = expectationPathsOf({ dataDir, runtimeDir: archive.runtimeDir });
    assert.equal(readJson(expPaths.storeFile).records.length, 2, '承诺 + 她的期待两条');
    const readingsAfter = readLines(expPaths.readingsFile).length;
    assert.equal(readingsAfter, 3);
    const memory = readJson(expPaths.memoryFile);
    assert.equal(memory.entries.filter((entry) => String(entry.id).startsWith('exp-settle-')).length, 1);
    const ledgerEntry = readJson(paths.turnCommitPath).entries[`${archive.archiveId}:sess-expectation:msg-exp-1`];
    assert.equal(ledgerEntry.phase, 'committed');
    assert.equal(ledgerEntry.expectation.driverValues.aff_longing, exp.driverValues.aff_longing);

    const snapshotBytes = readFileSync(paths.snapshotPath, 'utf8');
    const storeBytes = readFileSync(expPaths.storeFile, 'utf8');
    const readingsBytes = readFileSync(expPaths.readingsFile, 'utf8');
    const replay = await committer.commitTurn(input);
    assert.equal(replay.duplicate, true);
    assert.equal(replay.replayed, true);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBytes, '重放不改快照');
    assert.equal(readFileSync(expPaths.storeFile, 'utf8'), storeBytes, '重放不改台账');
    assert.equal(readFileSync(expPaths.readingsFile, 'utf8'), readingsBytes, '重放不追加读数');
  } finally {
    t.cleanup();
  }
});

test('TurnCommitter expectation：崩溃重试（snapshot 已写/committed 未写）复用 prepared 缓存，不重复记录/结账/读数', async () => {
  const { t, store, archive } = await sealedArchive('xinyun-expectation-crash-');
  try {
    const snapshot = makeSnapshot(baseSnapshotOf(archive));
    const paths = xinyunPaths(archive.runtimeDir);
    writeFileSync(paths.snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
    const base = makeIo();
    let ledgerTmpWrites = 0;
    const io = {
      ...base.io,
      writeFileSync: (path, text) => {
        if (path.endsWith('turn-commit.json.tmp')) {
          ledgerTmpWrites += 1;
          if (ledgerTmpWrites === 2) throw new Error('injected crash between snapshot and committed');
        }
        base.io.writeFileSync(path, text);
      },
    };
    let now = 1000;
    const committer = new TurnCommitter({ store, dataDir, io, clock: () => now, maxReplyChars: 150 });
    const input = {
      archiveId: archive.archiveId,
      sessionId: 'sess-exp-crash',
      messageId: 'msg-exp-crash-1',
      userMessage: '我答应一会儿陪你',
      speech: '嗯',
      maxReplyChars: 150,
    };
    await assert.rejects(() => committer.commitTurn(input), (error) => error.code === 'TURN_COMMIT_FAILED');
    const prepared = readJson(paths.turnCommitPath).entries[`${archive.archiveId}:sess-exp-crash:msg-exp-crash-1`];
    assert.equal(prepared.phase, 'prepared');
    assert.equal(prepared.expectation.status, 'ok');
    assert.equal(prepared.expectation.promise.created.length, 1);
    assert.equal(prepared.expectation.advance.fulfilled, 1);
    assert.equal(prepared.expectation.advance.pending, 0);

    const expPaths = expectationPathsOf({ dataDir, runtimeDir: archive.runtimeDir });
    const storeBytes = readFileSync(expPaths.storeFile, 'utf8');
    const readingsBytes = readFileSync(expPaths.readingsFile, 'utf8');
    const snapshotBytes = readFileSync(paths.snapshotPath, 'utf8');

    now = 9999;
    const retried = await committer.commitTurn(input);
    assert.equal(retried.turn, 1);
    assert.equal(retried.stateAdvance.expectation.status, 'ok');
    assert.equal(readFileSync(expPaths.storeFile, 'utf8'), storeBytes, '崩溃重试不重跑期待链（台账字节不变）');
    assert.equal(readFileSync(expPaths.readingsFile, 'utf8'), readingsBytes, '崩溃重试不追加读数');
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBytes, '快照字节不变');
  } finally {
    t.cleanup();
  }
});

// ── 4) 失败 fail-visible 不阻断对话：缺 axes / 缺配置 / 坏台账 ────────────────

test('expectation 适配：缺 axes 抛并点名（不按 0.5 顶）；缺配置件/坏台账 fail-visible 且不改盘', async () => {
  const { t, archive } = await sealedArchive('xinyun-expectation-fail-');
  try {
    const snapshot = makeSnapshot(baseSnapshotOf(archive));
    const missingAxes = structuredClone(snapshot);
    missingAxes.initParams.personaAxes = { P2: 0.5 };
    assert.throws(
      () => expectationAxesOfSnapshot(missingAxes),
      (error) => /P1|volatility/.test(error.message) && /P4|conscientiousness/.test(error.message) && /不按 0\.5 顶/.test(error.message),
    );
    const missingAffection = structuredClone(snapshot);
    delete missingAffection.character.affection.aff_intimacy;
    assert.throws(() => expectationAxesOfSnapshot(missingAffection), /intimacy|aff_intimacy/);

    // 缺参数件：回合仍返回 failed 结果 + gap，不写任何期待文件。
    const noConfigData = join(t.dir, 'data-no-expectation');
    mkdirSync(noConfigData, { recursive: true });
    const rtNoConfig = join(t.dir, 'runtime-no-config');
    mkdirSync(rtNoConfig, { recursive: true });
    const missingConfig = runExpectationTurn({
      snapshot, userMessage: '我答应一会儿陪你', speech: '嗯', atMs: 5_000_000, dataDir: noConfigData, runtimeDir: rtNoConfig,
    });
    assert.equal(missingConfig.status, 'failed');
    assert.ok(missingConfig.gaps.some((gap) => gap.includes('期待链（回合开始）失败') && gap.includes('expectation.json')));
    assert.ok(missingConfig.gaps.some((gap) => gap.includes('期待链（回合结束）失败') && gap.includes('expectation.json')));
    assert.equal(existsSync(join(rtNoConfig, 'expectations.json')), false);
    assert.equal(existsSync(join(rtNoConfig, 'readings', 'expectations.jsonl')), false);

    // 坏台账（非法 JSON）：fail-visible，原文点出解析失败；坏文件字节不被覆盖。
    const rtBad = join(t.dir, 'runtime-bad-ledger');
    mkdirSync(rtBad, { recursive: true });
    const badFile = join(rtBad, 'expectations.json');
    writeFileSync(badFile, '{not json', 'utf8');
    const badLedger = runExpectationTurn({
      snapshot, userMessage: '我答应一会儿陪你', speech: '我想让你陪我', atMs: 5_000_000, dataDir, runtimeDir: rtBad,
    });
    assert.equal(badLedger.status, 'failed');
    assert.ok(badLedger.gaps.some((gap) => gap.includes('expectations.json') && gap.includes('解析失败')));
    assert.equal(readFileSync(badFile, 'utf8'), '{not json', '坏台账不被静默覆盖');
    assert.equal(existsSync(join(rtBad, 'readings', 'expectations.jsonl')), false);

    // 形状坏台账（kind 不对）同样 fail-visible。
    const rtWrongKind = join(t.dir, 'runtime-wrong-kind');
    mkdirSync(rtWrongKind, { recursive: true });
    writeFileSync(join(rtWrongKind, 'expectations.json'), JSON.stringify({ kind: 'nope', records: [] }), 'utf8');
    const wrongKind = runExpectationTurn({
      snapshot, userMessage: '嗯', speech: '嗯', atMs: 5_000_000, dataDir, runtimeDir: rtWrongKind,
    });
    assert.equal(wrongKind.status, 'failed');
    assert.ok(wrongKind.gaps.some((gap) => gap.includes("kind") && gap.includes('expectation-window')));
  } finally {
    t.cleanup();
  }
});

test('TurnCommitter expectation 失败不阻断提交：缺 axes / 缺参数件 / 坏台账 → 回合仍提交、gap 可见', async () => {
  const { t, store, archive } = await sealedArchive('xinyun-expectation-commit-fail-');
  try {
    const paths = xinyunPaths(archive.runtimeDir);
    const base = baseSnapshotOf(archive);

    // (a) 缺 axes（personaAxes 只留 P2 ⇒ 缺 P1/P4）：回合照常提交，期待链 gap 进快照，台账不写。
    const snapshotNoAxes = makeSnapshot(base, (snapshot) => {
      snapshot.initParams.personaAxes = { P2: 0.5 };
    });
    writeFileSync(paths.snapshotPath, `${JSON.stringify(snapshotNoAxes, null, 2)}\n`, 'utf8');
    const committerA = new TurnCommitter({ store, dataDir, clock: () => 1000, maxReplyChars: 150 });
    const noAxesReceipt = await committerA.commitTurn({
      archiveId: archive.archiveId, sessionId: 'sess-exp-fail', messageId: 'msg-exp-fail-1',
      userMessage: '我答应一会儿陪你', speech: '我记住了', maxReplyChars: 150,
    });
    assert.equal(noAxesReceipt.turn, 1);
    assert.equal(noAxesReceipt.stateAdvance.expectation.status, 'failed');
    assert.ok(noAxesReceipt.gaps.some((gap) => gap.includes('期待链（回合开始）失败') && /P1|P4/.test(gap)));
    assert.ok(readJson(paths.snapshotPath).gaps.some((gap) => gap.includes('期待链（回合开始）失败')));
    assert.equal(existsSync(join(archive.runtimeDir, 'expectations.json')), false);

    // (b) 缺参数件：用只含 state-advance 所需两份数据的 dataDir（缺 expectation.json）。
    const noConfigData = join(t.dir, 'data-no-expectation');
    mkdirSync(noConfigData, { recursive: true });
    for (const name of ['emotion-half-life.json', 'vad-loads.json']) {
      writeFileSync(join(noConfigData, name), readFileSync(join(dataDir, name), 'utf8'), 'utf8');
    }
    const snapshotB = makeSnapshot(base, (snapshot) => {
      snapshot.at = 1600;
      snapshot.turn = 1;
      snapshot.stateAdvance = {};
    });
    writeFileSync(paths.snapshotPath, `${JSON.stringify(snapshotB, null, 2)}\n`, 'utf8');
    const committerB = new TurnCommitter({ store, dataDir: noConfigData, clock: () => 1600, maxReplyChars: 150 });
    const noConfigReceipt = await committerB.commitTurn({
      archiveId: archive.archiveId, sessionId: 'sess-exp-fail', messageId: 'msg-exp-fail-2',
      userMessage: '我答应一会儿陪你', speech: '我记住了', maxReplyChars: 150,
    });
    assert.equal(noConfigReceipt.turn, 2);
    assert.equal(noConfigReceipt.stateAdvance.expectation.status, 'failed');
    assert.ok(noConfigReceipt.gaps.some((gap) => gap.includes('expectation.json')));
    assert.equal(existsSync(join(archive.runtimeDir, 'expectations.json')), false);

    // (c) 坏台账：回合仍提交，坏文件原样保留。
    const snapshotC = makeSnapshot(base, (snapshot) => {
      snapshot.at = 2200;
      snapshot.turn = 2;
      snapshot.stateAdvance = {};
    });
    writeFileSync(paths.snapshotPath, `${JSON.stringify(snapshotC, null, 2)}\n`, 'utf8');
    const badLedgerFile = join(archive.runtimeDir, 'expectations.json');
    writeFileSync(badLedgerFile, '{bad', 'utf8');
    const committerC = new TurnCommitter({ store, dataDir, clock: () => 2200, maxReplyChars: 150 });
    const badReceipt = await committerC.commitTurn({
      archiveId: archive.archiveId, sessionId: 'sess-exp-fail', messageId: 'msg-exp-fail-3',
      userMessage: '我答应一会儿陪你', speech: '我记住了', maxReplyChars: 150,
    });
    assert.equal(badReceipt.turn, 3);
    assert.equal(badReceipt.stateAdvance.expectation.status, 'failed');
    assert.ok(badReceipt.gaps.some((gap) => gap.includes('expectations.json') && gap.includes('解析失败')));
    assert.equal(readFileSync(badLedgerFile, 'utf8'), '{bad');
    assert.equal(readJson(paths.chatLogPath).lines.length, 6, '聊天记录照常写');
  } finally {
    t.cleanup();
  }
});
