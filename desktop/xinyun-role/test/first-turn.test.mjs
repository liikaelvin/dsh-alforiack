import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { tempRoot, makeStore, makeMachine, runThrough, makeIo, makeRunner, firstTurnInput, readJson } from './_fixtures.mjs';
import { xinyunPaths, turnFilePath } from '../lib/archive-store.js';

async function sealed() {
  const t = tempRoot('xinyun-first-turn-');
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name: 'x' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, archive };
}

test('happy path：首轮单模型调用 + 快照/轮档/聊天记录/账本一次提交', async () => {
  const { t, store, archive } = await sealed();
  try {
    const { runner, calls } = makeRunner(store);
    const receipt = await runner.run(firstTurnInput(archive));

    assert.equal(receipt.duplicate, false);
    assert.equal(receipt.turn, 1);
    assert.equal(receipt.snapshotTurn, 1);
    assert.equal(calls.speech, 1, '首轮只调一次 speech');
    assert.match(receipt.stableHash, /^[0-9a-f]{64}$/);

    const paths = xinyunPaths(archive.runtimeDir);
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.turn, 1);
    assert.equal(snapshot.at, 1790000000);
    const chat = readJson(paths.chatLogPath);
    assert.equal(chat.lines.length, 2);
    assert.deepEqual(chat.lines.map((line) => line.who), ['user', 'her']);
    assert.equal(existsSync(turnFilePath(archive.runtimeDir, 1)), true);
    assert.equal(store.readManifest(archive.archiveId, archive.runtimeDir).state.snapshotTurn, 1);
    assert.equal(runner.inspectCommit(archive.archiveId).committed.length, 1);
    assert.equal(receipt.speech, '我在这里陪着你');
  } finally { t.cleanup(); }
});

test('重复 messageId 幂等：回放原回执，不二次调模型、不重复落盘', async () => {
  const { t, store, archive } = await sealed();
  try {
    const { runner, calls } = makeRunner(store);
    const input = firstTurnInput(archive);
    const first = await runner.run(input);
    const again = await runner.run(input);

    assert.equal(again.duplicate, true);
    assert.equal(again.replayed, true);
    assert.equal(again.messageId, first.messageId);
    assert.equal(calls.speech, 1, '重发不得二次调模型');
    assert.equal(readJson(xinyunPaths(archive.runtimeDir).snapshotPath).turn, 1);
    assert.equal(readJson(xinyunPaths(archive.runtimeDir).chatLogPath).lines.length, 2);
  } finally { t.cleanup(); }
});

test('预检失败不进模型：cwd 不匹配 → 可见错误、零模型调用、零写盘', async () => {
  const { t, store, archive } = await sealed();
  try {
    const { runner, calls } = makeRunner(store);
    await assert.rejects(
      () => runner.run(firstTurnInput(archive, { cwd: t.dir })),
      (e) => e.code === 'SESSION_CWD_MISMATCH' && e.stage === 'preflight',
    );
    assert.equal(calls.speech, 0, '预检失败绝不进模型');
    const paths = xinyunPaths(archive.runtimeDir);
    assert.equal(existsSync(paths.turnCommitPath), false, '失败不得留下提交账本');
    assert.equal(existsSync(paths.chatLogPath), false);
    assert.equal(readJson(paths.snapshotPath).turn, 0, '轮次不得推进');
  } finally { t.cleanup(); }
});

test('台词不合规：SPEECH_INVALID 可见失败，不提交快照、不推进轮次', async () => {
  const { t, store, archive } = await sealed();
  try {
    const { runner, calls } = makeRunner(store, { speech: async () => { calls.speech += 1; return ''; } });
    await assert.rejects(
      () => runner.run(firstTurnInput(archive)),
      (e) => e.code === 'SPEECH_INVALID' && e.stage === 'speech',
    );
    assert.equal(calls.speech, 1);
    const paths = xinyunPaths(archive.runtimeDir);
    assert.equal(existsSync(paths.turnCommitPath), false, '校验失败不得写 prepared 账本');
    assert.equal(existsSync(paths.chatLogPath), false);
    assert.equal(readJson(paths.snapshotPath).turn, 0);
  } finally { t.cleanup(); }
});

test('提交失败恢复：snapshot 写失败留 prepared，重试复用台词且文件幂等', async () => {
  const { t, store, archive } = await sealed();
  try {
    const baseIo = makeIo();
    let snapshotTmpWrites = 0;
    const io = {
      ...baseIo.io,
      writeFileSync: (path, text) => {
        if (path.endsWith('snapshot.json.tmp')) {
          snapshotTmpWrites += 1;
          // 第 1 次是提示词前世界行刷新落盘；第 2 次是提交点 snapshot 原子写 ⇒ 让提交失败。
          if (snapshotTmpWrites === 2) throw new Error(`injected write failure: ${path}`);
        }
        return baseIo.io.writeFileSync(path, text);
      },
    };
    const { runner, calls } = makeRunner(store, { io });

    await assert.rejects(
      () => runner.run(firstTurnInput(archive)),
      (e) => e.code === 'TURN_COMMIT_FAILED' && e.retryable === true,
    );
    assert.equal(calls.speech, 1);
    const paths = xinyunPaths(archive.runtimeDir);
    assert.equal(readJson(paths.snapshotPath).turn, 0, 'snapshot 保持上一 committed 版本');
    assert.equal(runner.inspectCommit(archive.archiveId).prepared.length, 1, '留下 prepared 供恢复');

    const retried = await runner.run(firstTurnInput(archive));
    assert.equal(calls.speech, 1, '恢复时复用 prepared 台词，不重新调模型');
    assert.equal(retried.reusedSpeech, true);
    assert.equal(retried.turn, 1);
    assert.equal(readJson(paths.snapshotPath).turn, 1);
    assert.equal(readJson(paths.chatLogPath).lines.length, 2, '聊天记录不重复追加');
    assert.equal(existsSync(turnFilePath(archive.runtimeDir, 1)), true);
    assert.equal(runner.inspectCommit(archive.archiveId).committed.length, 1);
  } finally { t.cleanup(); }
});

test('H-2：manifest 已写、committed 未写窗口崩溃后重跑 revision 只 +1 且复用台词、index 同步', async () => {
  const { t, store, archive } = await sealed();
  try {
    const sealedRev = store.readManifest(archive.archiveId, archive.runtimeDir).state.revision;
    const base = makeIo();
    let ledgerTmpWrites = 0;
    const io = {
      ...base.io,
      writeFileSync: (path, text) => {
        if (path.endsWith('turn-commit.json.tmp')) {
          ledgerTmpWrites += 1;
          // 第 1 次是 step1 prepared；第 2 次是 step6 committed（此时 manifest 已写成功）
          if (ledgerTmpWrites === 2) throw new Error('injected crash between manifest and committed');
        }
        base.io.writeFileSync(path, text);
      },
    };
    const { runner, calls } = makeRunner(store, { io });
    await assert.rejects(
      () => runner.run(firstTurnInput(archive)),
      (e) => e.code === 'TURN_COMMIT_FAILED' && e.stage === 'commit',
    );
    assert.equal(calls.speech, 1);
    const afterCrash = store.readManifest(archive.archiveId, archive.runtimeDir);
    assert.equal(afterCrash.state.snapshotTurn, 1);
    assert.equal(afterCrash.state.revision, sealedRev + 1, 'manifest 已推进一次');
    assert.equal(runner.inspectCommit(archive.archiveId).prepared.length, 1);
    assert.equal(runner.inspectCommit(archive.archiveId).committed.length, 0);

    const retried = await runner.run(firstTurnInput(archive));
    assert.equal(calls.speech, 1, '恢复不得二次调模型');
    assert.equal(retried.reusedSpeech, true);
    assert.equal(retried.turn, 1);
    const afterRetry = store.readManifest(archive.archiveId, archive.runtimeDir);
    assert.equal(afterRetry.state.revision, sealedRev + 1, 'revision 不得双跳');
    assert.equal(afterRetry.state.snapshotTurn, 1);
    assert.equal(runner.inspectCommit(archive.archiveId).committed.length, 1);
    const entry = store.readIndex().list.find((item) => item.id === archive.archiveId);
    assert.equal(entry.revision, afterRetry.state.revision, 'index revision 与 manifest 同步');
  } finally { t.cleanup(); }
});

test('M-1：同 messageId 并发投递只调一次模型，另一路回放已提交回执', async () => {
  const { t, store, archive } = await sealed();
  try {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let started = 0;
    const { runner } = makeRunner(store, {
      speech: async () => {
        started += 1;
        await gate;
        return '我在这里陪着你';
      },
    });
    const input = firstTurnInput(archive);
    const p1 = runner.run(input);
    const p2 = runner.run(input);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(started, 1, '并发第二个请求不得再次进入模型');
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(started, 1, '全程只调一次模型');
    assert.deepEqual([r1.duplicate, r2.duplicate].sort(), [false, true]);
    assert.equal(readJson(xinyunPaths(archive.runtimeDir).snapshotPath).turn, 1);
    assert.equal(readJson(xinyunPaths(archive.runtimeDir).chatLogPath).lines.length, 2);
    assert.equal(runner.inspectCommit(archive.archiveId).committed.length, 1);
  } finally { t.cleanup(); }
});

test('M-2：同秒不同 messageId 的相同文本保留合法重复行；行内带 messageId/txid/turn', async () => {
  const { t, store, archive } = await sealed();
  try {
    const { runner, calls } = makeRunner(store);
    await runner.run(firstTurnInput(archive, { messageId: 'msg-a', userMessage: '在吗' }));
    const second = await runner.run(firstTurnInput(archive, { messageId: 'msg-b', userMessage: '在吗' }));
    assert.equal(second.turn, 2);
    assert.equal(calls.speech, 2);
    const chat = readJson(xinyunPaths(archive.runtimeDir).chatLogPath);
    assert.equal(chat.lines.length, 4, '同秒不同 messageId 的合法重复消息不得被去重误删');
    assert.deepEqual(chat.lines.map((line) => line.messageId), ['msg-a', 'msg-a', 'msg-b', 'msg-b']);
    assert.deepEqual(chat.lines.map((line) => line.who), ['user', 'her', 'user', 'her']);
    assert.equal(chat.lines[0].at, chat.lines[2].at, '两轮在同一秒');
    assert.ok(chat.lines.every((line) => typeof line.txid === 'string' && line.txid.length > 0));
    assert.deepEqual(chat.lines.map((line) => line.turn), [1, 1, 2, 2]);
  } finally { t.cleanup(); }
});

test('M-4：每轮提交后 archives/index.json 条目 revision 与 manifest.revision 同步', async () => {
  const { t, store, archive } = await sealed();
  try {
    const { runner } = makeRunner(store);
    const sealedRev = store.readManifest(archive.archiveId, archive.runtimeDir).state.revision;
    await runner.run(firstTurnInput(archive));
    const rev1 = store.readManifest(archive.archiveId, archive.runtimeDir).state.revision;
    assert.equal(rev1, sealedRev + 1);
    assert.equal(store.readIndex().list.find((item) => item.id === archive.archiveId).revision, rev1);
    await runner.run(firstTurnInput(archive, { messageId: 'msg-2', userMessage: '第二句' }));
    const rev2 = store.readManifest(archive.archiveId, archive.runtimeDir).state.revision;
    assert.equal(rev2, rev1 + 1);
    assert.equal(store.readIndex().list.find((item) => item.id === archive.archiveId).revision, rev2);
  } finally { t.cleanup(); }
});

test('L-1：首轮错误 stage 归入 commit 枚举（不再出现 turn）', async () => {
  const { t, store, archive } = await sealed();
  try {
    const { runner } = makeRunner(store);
    await assert.rejects(
      () => runner.run(firstTurnInput(archive, { messageId: '' })),
      (e) => e.code === 'INVALID_INPUT' && e.stage === 'commit',
    );
    const input = firstTurnInput(archive);
    await runner.run(input);
    await assert.rejects(
      () => runner.run({ ...input, userMessage: '换一句' }),
      (e) => e.code === 'MESSAGE_ID_CONFLICT' && e.stage === 'commit',
    );
  } finally { t.cleanup(); }
});
