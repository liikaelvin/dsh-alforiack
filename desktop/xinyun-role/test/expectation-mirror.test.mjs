import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { TurnCommitter } from '../index.js';
import { makeMachine, makeStore, runThrough, tempRoot, dataDir } from './_fixtures.mjs';
import { runExpectationMirror, EXPECTATION_MIRROR_SCHEMA } from '../lib/expectation-mirror.js';
import { expectationChainOf, closeChainOf, expireChainsOf } from '../../../app/dist/core/memory/expectation-chain.js';
import { writeExpectationChainStore } from '../../../app/dist/adapters/expectation-chain-wire.js';
import { loadBeliefParams } from '../../../app/dist/adapters/belief-wire.js';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const params = loadBeliefParams(join(dataDir, 'belief-params.json'));

async function sealed(prefix = 'xinyun-expectation-mirror-') {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const archive = store.create({ name: '小云' });
  await runThrough(makeMachine(store).machine, archive.archiveId, 'confirm');
  const snapshot = readJson(join(archive.runtimeDir, 'snapshot.json'));
  return { t, store, archive, snapshot };
}

function writeChains(runtimeDir, chains, at) {
  writeExpectationChainStore(join(runtimeDir, 'expectation-chains.json'),
    { kind: 'expectation-chain-store', version: 'expectation-chain/v1', chains }, at, params);
}

function chainOf(topic, at, event = `${topic}的第一段进展`) {
  return expectationChainOf({
    topic,
    points: [{ at, event, judgedBy: '整理者', entryRefs: [`raw#test#${at}`] }],
  }, params);
}

const mirror = (fx, atMs) => runExpectationMirror({
  snapshot: fx.snapshot, atMs, dataDir, runtimeDir: fx.archive.runtimeDir,
});

test('镜像：open→pending、closed→fulfilled、abandoned→missed；三次状态翻译不读台词', async () => {
  const fx = await sealed();
  try {
    const at = fx.snapshot.at;
    let result = mirror(fx, at * 1000);
    assert.equal(result.status, 'ok', JSON.stringify(result));
    assert.deepEqual(readJson(join(fx.archive.runtimeDir, 'expectations.json')).records, []);
    assert.equal(result.driverValues, null, '没有链就没有渴望输入（不按 0 顶）');

    const open = chainOf('等他的答复', at);
    writeChains(fx.archive.runtimeDir, [open], at);
    result = mirror(fx, (at + 1) * 1000);
    let records = readJson(join(fx.archive.runtimeDir, 'expectations.json')).records;
    assert.equal(records.length, 1);
    assert.equal(records[0].id, open.id);
    assert.equal(records[0].state, 'pending');
    assert.equal(records[0].chainStatus, 'open');
    assert.equal(records[0].dueAt, open.expiresAt * 1000);
    assert.equal(result.trustDelta, null, '新悬着不进信任结算');
    assert.equal(typeof result.driverValues.aff_longing, 'number');
    assert.equal(result.readings.pending, 1);

    const closed = closeChainOf(open, at + 10, params);
    writeChains(fx.archive.runtimeDir, [closed], at + 10);
    result = mirror(fx, (at + 11) * 1000);
    records = readJson(join(fx.archive.runtimeDir, 'expectations.json')).records;
    assert.equal(records[0].state, 'fulfilled');
    assert.equal(records[0].fulfilledAt, (at + 10) * 1000);
    assert.equal(result.trustDelta.aff_trust > 0, true, '达成产生一次正向信任产出');
    assert.equal(result.memory.written, 1);
    const memory = readJson(join(fx.archive.runtimeDir, 'memory.json')).entries;
    assert.ok(memory.some((entry) => entry.id.startsWith('exp-settle-') && entry.text.includes('他兑现了：等他的答复')));

    const second = chainOf('另一件没等到的事', at + 20);
    writeChains(fx.archive.runtimeDir, [closed, second], at + 20);
    result = mirror(fx, (at + 21) * 1000);
    assert.equal(result.trustDelta, null);
    assert.equal(readJson(join(fx.archive.runtimeDir, 'expectations.json')).records.find((r) => r.id === second.id).state, 'pending');
    const missedChain = expireChainsOf([second], second.expiresAt + 1, params).chains[0];
    assert.equal(missedChain.status, 'abandoned');
    writeChains(fx.archive.runtimeDir, [closed, missedChain], at + 30);
    result = mirror(fx, (at + 31) * 1000);
    records = readJson(join(fx.archive.runtimeDir, 'expectations.json')).records;
    assert.equal(records.find((r) => r.id === second.id).state, 'missed');
    assert.equal(result.trustDelta.aff_trust < 0, true, '链废弃在窗口里是失约，产出负信任');
    const memory2 = readJson(join(fx.archive.runtimeDir, 'memory.json')).entries;
    assert.ok(memory2.some((entry) => entry.text.includes('他失约了：另一件没等到的事')));
  } finally { fx.t.cleanup(); }
});

test('窗口变动只产出一次：同一链状态重读、重复镜像不再结算信任', async () => {
  const fx = await sealed();
  try {
    const at = fx.snapshot.at;
    const chain = closeChainOf(chainOf('一次兑现', at), at + 10, params);
    writeChains(fx.archive.runtimeDir, [chain], at + 10);
    let result = mirror(fx, (at + 11) * 1000);
    assert.equal(result.mirror.baseline, true, '第一次读到窗口（无镜像基线）先建立基线');
    assert.equal(result.trustDelta, null, '基线不追溯结算旧链');
    assert.equal(readJson(join(fx.archive.runtimeDir, 'expectations.json')).mirror.schema, EXPECTATION_MIRROR_SCHEMA);
    result = mirror(fx, (at + 12) * 1000);
    assert.equal(result.trustDelta, null, '同一状态不再产出');
    assert.equal(result.memory, null);
  } finally { fx.t.cleanup(); }
});

test('旧词表窗口不作为镜像基线：升级时不被旧 pending 台账触发失约/达成', async () => {
  const fx = await sealed();
  try {
    const at = fx.snapshot.at;
    writeFileSync(join(fx.archive.runtimeDir, 'expectations.json'), JSON.stringify({
      kind: 'expectation-window', version: 'expectation-window/v1', updatedAt: at * 1000,
      records: [{ id: 'old-1', what: '旧词表期待', at: at * 1000, dueAt: (at + 3600) * 1000,
        state: 'pending', fulfilledAt: null, matchedBy: null, source: '原话', kind: 'explicit',
        weight: 0.5, family: '旧词表期待', hits: 1 }],
    }));
    const chain = chainOf('新的链', at);
    writeChains(fx.archive.runtimeDir, [chain], at);
    const result = mirror(fx, (at + 1) * 1000);
    assert.equal(result.status, 'ok');
    assert.equal(result.trustDelta, null);
    assert.equal(result.mirror.baseline, true);
    const records = readJson(join(fx.archive.runtimeDir, 'expectations.json')).records;
    assert.deepEqual(records.map((r) => r.id), [chain.id]);
    assert.equal(records[0].state, 'pending');
  } finally { fx.t.cleanup(); }
});

test('坏期待链：镜像失败可见、不覆盖旧窗口、不产出信任或记忆；正常窗口不受其他路径影响', async () => {
  const fx = await sealed();
  try {
    const at = fx.snapshot.at;
    const first = mirror(fx, at * 1000);
    assert.equal(first.status, 'ok');
    const before = readFileSync(join(fx.archive.runtimeDir, 'expectations.json'), 'utf8');
    writeFileSync(join(fx.archive.runtimeDir, 'expectation-chains.json'), '{bad json');
    const broken = mirror(fx, (at + 10) * 1000);
    assert.equal(broken.status, 'failed');
    assert.ok(broken.gaps.length > 0);
    assert.equal(broken.trustDelta, null);
    assert.equal(broken.driverValues, null);
    assert.equal(readFileSync(join(fx.archive.runtimeDir, 'expectations.json'), 'utf8'), before);
  } finally { fx.t.cleanup(); }
});

test('正常聊天经 TurnCommitter 不再用词表建期待：含记得/下次/我会的台词窗口仍为空', async () => {
  const fx = await sealed();
  try {
    const snapshotAt = fx.snapshot.at;
    const committer = new TurnCommitter({ store: fx.store, dataDir, clock: () => snapshotAt + 1 });
    const receipt = await committer.commitTurn({
      archiveId: fx.archive.archiveId, sessionId: 'sess-mirror', messageId: 'msg-mirror-1',
      userMessage: '我答应你明天一定回来，记得告诉我。', speech: '我会告诉你，下次我陪你，记得等我回来。',
      maxReplyChars: 150,
    });
    assert.equal(receipt.turn, 1);
    assert.equal(receipt.stateAdvance.expectation.status, 'ok');
    assert.equal(receipt.stateAdvance.expectation.readings.fulfilled, 0);
    assert.equal(receipt.stateAdvance.expectation.readings.missed, 0);
    assert.equal(receipt.stateAdvance.expectation.readings.pending, 0);
    assert.equal(receipt.expectation.trustDelta, null);
    assert.equal(receipt.expectation.driverValues, null);
    assert.deepEqual(readJson(join(fx.archive.runtimeDir, 'expectations.json')).records, []);
    const memory = readJson(join(fx.archive.runtimeDir, 'memory.json')).entries ?? [];
    assert.equal(memory.some((entry) => String(entry.id).startsWith('exp-settle-')), false);
  } finally { fx.t.cleanup(); }
});

test('TurnCommitter 接回窗口：链闭合后一轮结算信任，重复轮次不再重复产出', async () => {
  const fx = await sealed();
  try {
    const at = fx.snapshot.at;
    let committer = new TurnCommitter({ store: fx.store, dataDir, clock: () => at + 1 });
    await committer.commitTurn({
      archiveId: fx.archive.archiveId, sessionId: 'sess-mirror2', messageId: 'msg-mirror2-1',
      userMessage: '今天随便聊聊。', speech: '好。', maxReplyChars: 150,
    });
    // 整理准备期的基线已建立，之后链闭合。
    const chain = closeChainOf(chainOf('把结果告诉我的约定', at), at + 2, params);
    writeChains(fx.archive.runtimeDir, [chain], at + 2);
    committer = new TurnCommitter({ store: fx.store, dataDir, clock: () => at + 3 });
    const receipt = await committer.commitTurn({
      archiveId: fx.archive.archiveId, sessionId: 'sess-mirror2', messageId: 'msg-mirror2-2',
      userMessage: '我回来了。', speech: '嗯。', maxReplyChars: 150,
    });
    assert.ok(receipt.stateAdvance.expectation.trustDelta.aff_trust > 0);
    const snapshot = readJson(join(fx.archive.runtimeDir, 'snapshot.json'));
    assert.ok(snapshot.stateAdvance.expectation.readings.fulfilled === 1);
    // 同一段内容再次提交（新 messageId）没有新的窗口状态变动：不重复结算。
    const receipt2 = await committer.commitTurn({
      archiveId: fx.archive.archiveId, sessionId: 'sess-mirror2', messageId: 'msg-mirror2-3',
      userMessage: '还有一件事。', speech: '你说。', maxReplyChars: 150,
    });
    assert.equal(receipt2.stateAdvance.expectation.trustDelta, null);
    assert.equal(receipt2.stateAdvance.expectation.readings.fulfilled, 0);
  } finally { fx.t.cleanup(); }
});
