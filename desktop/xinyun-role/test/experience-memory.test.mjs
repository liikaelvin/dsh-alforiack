/**
 * test/experience-memory.test.mjs —— 〔经历采集〕日记摘要/动作留痕进入既有长期记忆库
 *
 * 验证：既有事实源（日记文件 / sleep-wake 台账）的摘要落进既有 memory.json；
 * 不建第二事实源、不伪造事件、坏源不覆盖、幂等重放字节不变；提交/空闲路径自动采集。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  collectExperienceMemories,
  recordActionMemory,
  actionMemoryTextOf,
  EXPERIENCE_MEMORY_SCHEMA,
  MEMORY_LIBRARY_SCHEMA,
} from '../lib/memory-store.js';
import { recallMemories } from '../lib/memory-recall.js';
import { TurnCommitter } from '../lib/turn-committer.js';
import { LoopBridge } from '../lib/loop-bridge.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { tempRoot, dataDir as realDataDir, makeMachine, makeStore, runThrough } from './_fixtures.mjs';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');

function makeRuntime(t) {
  const runtimeDir = join(t.dir, 'archive', 'app', 'runtime');
  mkdirSync(join(runtimeDir, 'diary'), { recursive: true });
  mkdirSync(join(runtimeDir, 'xinyun'), { recursive: true });
  return runtimeDir;
}

function writeDiary(runtimeDir, date, body, time) {
  writeFileSync(
    join(runtimeDir, 'diary', `${date}.md`),
    `# ${date}\n\n## ${time}\n${body}\n`,
    'utf8',
  );
}

function writeSleepWake(runtimeDir, events) {
  writeJson(join(runtimeDir, 'xinyun', 'sleep-wake.json'), {
    schema: 'xinyun-sleep-wake/v1',
    version: 1,
    phase: 'awake',
    sleeping: false,
    since: 1797752974,
    lastSleepAt: 1797752645,
    lastWakeAt: 1797752974,
    sleepOnset: 'request',
    wakeKind: 'woken',
    events,
  });
}

const SHANGHAI = (y, m, d, h, min) => Date.UTC(y, m - 1, d, h, min, 0) / 1000 - 8 * 3600;

test('经历采集：日记只落“写了日记。”动作，正文不进记忆；作息动作仍进 memory.json', () => {
  const t = tempRoot('xinyun-experience-memory-');
  try {
    const runtimeDir = makeRuntime(t);
    const memoryFile = join(runtimeDir, 'memory.json');
    writeJson(memoryFile, {
      schema: MEMORY_LIBRARY_SCHEMA,
      entries: [{ id: 'seed-1', text: '她记得雨天', custom: { keep: true } }],
      atoms: [{ id: 'atom-1', what: '旧小抄' }],
      extraTop: 'keep-me',
    });
    writeDiary(runtimeDir, '2026-12-19', '他说，明天带我去看海。我记下了。', '15:28');
    writeDiary(runtimeDir, '2026-12-20', '雨下了一夜。我没再发消息。', '19:21');
    const sleepAt = 1797752645;
    const wakeAt = 1797752974;
    writeSleepWake(runtimeDir, [
      { type: 'sleep', at: sleepAt, recordedAt: sleepAt, requestedBy: 'character', reason: '夜深了，想睡下' },
      { type: 'wake', at: wakeAt, recordedAt: wakeAt },
      { type: 'ignored-protocol', at: wakeAt + 1 },
    ]);

    const first = collectExperienceMemories({ runtimeDir, archiveId: 'arc-exp', dataDir: realDataDir });
    assert.equal(first.schema, EXPERIENCE_MEMORY_SCHEMA);
    assert.equal(first.ok, true, JSON.stringify(first.gaps));
    assert.equal(first.changed, true);
    assert.equal(first.added, 4, '2 条写了日记动作 + 入睡 + 醒来（日记正文不进记忆）');
    assert.equal(first.diary.checked, 2);
    assert.equal(first.diary.candidates, 0, '不再生成 diary-<day> 内容条目');
    assert.equal(first.actions.checked, 3);

    const lib = readJson(memoryFile);
    assert.equal(lib.schema, MEMORY_LIBRARY_SCHEMA);
    assert.equal(lib.extraTop, 'keep-me');
    assert.deepEqual(lib.atoms, [{ id: 'atom-1', what: '旧小抄' }]);
    assert.deepEqual(lib.entries[0], { id: 'seed-1', text: '她记得雨天', custom: { keep: true } });

    const byId = new Map(lib.entries.map((entry) => [entry.id, entry]));
    assert.equal(byId.has('diary-2026-12-19'), false, '日记正文/摘要不落 memory.json');
    assert.equal(byId.has('diary-2026-12-20'), false, '日记正文/摘要不落 memory.json');

    const diaryAction = byId.get(`act-diary-${SHANGHAI(2026, 12, 19, 15, 28)}`);
    assert.ok(diaryAction);
    assert.equal(diaryAction.kind, 'action');
    assert.equal(diaryAction.text, '写了日记。');
    assert.equal(diaryAction.when, SHANGHAI(2026, 12, 19, 15, 28));

    const sleepEntry = byId.get(`act-sleep-${sleepAt}`);
    assert.equal(sleepEntry.text, '去睡觉了。');
    assert.equal(sleepEntry.when, sleepAt);
    assert.equal(sleepEntry.origin, 'idle');
    const wakeEntry = byId.get(`act-wake-${wakeAt}`);
    assert.equal(wakeEntry.text, '醒了。');
    assert.equal(wakeEntry.when, wakeAt);
    assert.equal(wakeEntry.origin, 'world');
    assert.equal(lib.entries.some((entry) => String(entry.id).includes('ignored-protocol')), false, '不认识的源事件不造动作');

    // 日记正文不参与记忆检索；动作留痕可以。
    const hit = recallMemories({ runtimeDir, query: '看海', dataDir: realDataDir, now: 1797753000 });
    assert.equal(hit.hits.some((row) => row.memoryId === 'diary-2026-12-19'), false, '日记正文不进入记忆检索');
    const actionHit = recallMemories({ runtimeDir, query: '写了日记', dataDir: realDataDir, now: 1797753000 });
    assert.equal(actionHit.hits.some((row) => String(row.text).includes('写了日记。')), true);

    // 幂等：再采不改写文件字节。
    const bytes = readFileSync(memoryFile, 'utf8');
    const replay = collectExperienceMemories({ runtimeDir, archiveId: 'arc-exp', dataDir: realDataDir });
    assert.equal(replay.ok, true);
    assert.equal(replay.changed, false);
    assert.equal(replay.added, 0);
    assert.equal(readFileSync(memoryFile, 'utf8'), bytes, '重复采集不改写记忆库字节');
  } finally {
    t.cleanup();
  }
});

test('经历采集：旧 diary 内容条目不被改写，只按日记文件补“写了日记。”动作；动作记录幂等且不猜时刻', () => {
  const t = tempRoot('xinyun-experience-existing-');
  try {
    const runtimeDir = makeRuntime(t);
    const memoryFile = join(runtimeDir, 'memory.json');
    const when = SHANGHAI(2026, 12, 18, 23, 59);
    writeJson(memoryFile, {
      schema: MEMORY_LIBRARY_SCHEMA,
      entries: [{
        id: 'diary-2026-12-18', kind: 'diary', tier: 'long', when,
        what: '已有自动日记摘要', source: 'diary:2026-12-18', tokens: ['已有'],
      }],
      atoms: [],
    });
    writeDiary(runtimeDir, '2026-12-18', '手动追加的正文不应改写已有摘要。', '20:00');

    const reading = collectExperienceMemories({ runtimeDir, archiveId: 'arc-existing', dataDir: realDataDir });
    assert.equal(reading.ok, true, JSON.stringify(reading.gaps));
    assert.equal(reading.added, 1, '只补 act-diary 动作留痕');
    const lib = readJson(memoryFile);
    const diary = lib.entries.find((entry) => entry.id === 'diary-2026-12-18');
    assert.equal(diary.what, '已有自动日记摘要', '既有日记条目原样保留');
    const actionWhen = SHANGHAI(2026, 12, 18, 20, 0);
    const action = lib.entries.find((entry) => entry.id === `act-diary-${actionWhen}`);
    assert.equal(action.kind, 'action');
    assert.equal(action.text, '写了日记。');

    // recordActionMemory：只认 compiled 既有动作句，幂等、缺时刻不猜。
    const first = recordActionMemory({ runtimeDir, archiveId: 'arc-existing', action: 'wake', at: 1797752974 });
    assert.equal(first.added, true);
    assert.equal(first.entry.text, '醒了。');
    const bytes = readFileSync(memoryFile, 'utf8');
    const replay = recordActionMemory({ runtimeDir, archiveId: 'arc-existing', action: 'wake', at: 1797752974 });
    assert.equal(replay.duplicate, true);
    assert.equal(replay.added, false);
    assert.equal(readFileSync(memoryFile, 'utf8'), bytes);
    assert.equal(actionMemoryTextOf('sleep'), '去睡觉了。');
    assert.throws(
      () => recordActionMemory({ runtimeDir, action: 'unknown-tool-action', at: 1 }),
      (error) => error instanceof Error,
    );
    assert.throws(
      () => recordActionMemory({ runtimeDir, action: 'wake' }),
      (error) => error.code === 'INVALID_INPUT',
    );
  } finally {
    t.cleanup();
  }
});

test('经历采集：坏 sleep-wake/坏 diary/缺 events 不猜动作、不覆盖坏文件；坏记忆库可见 gap 且不改字节', () => {
  const t = tempRoot('xinyun-experience-bad-');
  try {
    const runtimeDir = makeRuntime(t);
    const sleepFile = join(runtimeDir, 'xinyun', 'sleep-wake.json');
    writeFileSync(sleepFile, '{broken sleep wake', 'utf8');
    const badBytes = readFileSync(sleepFile, 'utf8');

    const noMemory = collectExperienceMemories({ runtimeDir, archiveId: 'arc-bad', dataDir: realDataDir });
    assert.equal(noMemory.ok, false);
    assert.equal(noMemory.added, 0);
    assert.equal(noMemory.gaps.some((gap) => gap.includes('睡眠/醒来动作采集失败')), true);
    assert.equal(noMemory.gaps.some((gap) => gap.includes(t.dir)), false, 'gap 不吐绝对路径');
    assert.equal(readFileSync(sleepFile, 'utf8'), badBytes, '坏台账不被覆盖');
    assert.equal(existsSync(join(runtimeDir, 'memory.json')), false, '没有可采的真实经历不造 memory.json');

    writeFileSync(sleepFile, JSON.stringify({ schema: 'xinyun-sleep-wake/v1', phase: 'awake' }), 'utf8');
    const noEvents = collectExperienceMemories({ runtimeDir, archiveId: 'arc-bad', dataDir: realDataDir });
    assert.equal(noEvents.ok, false);
    assert.equal(noEvents.added, 0);
    assert.equal(noEvents.gaps.some((gap) => gap.includes('缺 events 数组')), true);

    const memoryFile = join(runtimeDir, 'memory.json');
    writeFileSync(memoryFile, '{broken memory', 'utf8');
    const corruptMemory = collectExperienceMemories({ runtimeDir, archiveId: 'arc-bad', dataDir: realDataDir });
    assert.equal(corruptMemory.ok, false);
    assert.equal(corruptMemory.added, 0);
    assert.equal(corruptMemory.gaps.some((gap) => gap.includes('读取记忆库失败')), true);
    assert.equal(readFileSync(memoryFile, 'utf8'), '{broken memory', '坏记忆库不被覆盖');
  } finally {
    t.cleanup();
  }
});

test('经历采集接入：TurnCommitter 提交后自动把日记/动作摘要落进长期记忆（重放字节不变），LoopBridge 空闲轮也采', async () => {
  const t = tempRoot('xinyun-experience-wire-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const archive = store.create({ name: '小云' });
    await runThrough(machine, archive.archiveId, 'confirm');
    const runtimeDir = archive.runtimeDir;
    mkdirSync(join(runtimeDir, 'diary'), { recursive: true });
    mkdirSync(join(runtimeDir, 'xinyun'), { recursive: true });
    writeDiary(runtimeDir, '2026-12-20', '晚上他回来带我去看海。我很开心。', '19:21');
    writeSleepWake(runtimeDir, [
      { type: 'sleep', at: 1797752645, recordedAt: 1797752645, requestedBy: 'character' },
      { type: 'wake', at: 1797752974, recordedAt: 1797752974 },
    ]);

    const now = 1797753000;
    const committer = new TurnCommitter({ store, dataDir: realDataDir, clock: () => now, maxReplyChars: 150 });
    const input = {
      archiveId: archive.archiveId,
      sessionId: 'sess-exp-wire',
      messageId: 'msg-exp-1',
      userMessage: '晚安',
      speech: '晚安，我记下了今天。',
      maxReplyChars: 150,
    };
    const first = await committer.commitTurn(input);
    assert.equal(first.duplicate, false);
    const reading = committer.experienceMemoryLastOf(archive.archiveId);
    assert.equal(reading.ok, true, JSON.stringify(reading.gaps));
    assert.equal(reading.added, 3, '写了日记 + 去睡觉了 + 醒了（日记正文不进记忆）');
    const lib = readJson(xinyunPaths(runtimeDir).memoryPath);
    const ids = new Set(lib.entries.map((entry) => entry.id));
    for (const id of ['act-diary-1797765660', 'act-sleep-1797752645', 'act-wake-1797752974']) {
      assert.equal(ids.has(id), true, `缺少 ${id}：${[...ids].join(',')}`);
    }
    assert.equal(ids.has('diary-2026-12-20'), false, '日记正文/摘要不落 memory.json');
    const bytes = readFileSync(xinyunPaths(runtimeDir).memoryPath, 'utf8');
    const replay = await committer.commitTurn(input);
    assert.equal(replay.duplicate, true);
    assert.equal(readFileSync(xinyunPaths(runtimeDir).memoryPath, 'utf8'), bytes, '提交重放不改记忆字节');
    assert.equal(committer.experienceMemoryLastOf(archive.archiveId).added, 0);

    // 空闲轮路径：LoopBridge._recordIdleSpeechMemory 也会采集（不提交档案但对真实经历落记忆）。
    const idleRuntime = join(t.dir, 'idle-archive', 'app', 'runtime');
    mkdirSync(join(idleRuntime, 'diary'), { recursive: true });
    writeDiary(idleRuntime, '2026-12-21', '我今天自己写了一段日记。挺好的。', '14:00');
    const bridge = {
      dataDir: realDataDir,
      store: {},
      io: undefined,
      clock: () => now,
      _nowSeconds: () => now,
      nowIso: () => '2026-12-21T06:00:00.000Z',
      recordSpeechMemory: () => ({ path: join(idleRuntime, 'memory.json'), memoryId: 'mem-speech-idle', duplicate: false, added: true }),
      _recordExperienceMemories: LoopBridge.prototype._recordExperienceMemories,
    };
    const state = {
      sessionId: 'sess-idle-exp', archiveId: 'arc-idle', runtimeDir: idleRuntime,
      speechMemoryWrites: 0, speechMemoryDuplicates: 0, experienceMemoryWrites: 0, experienceMemoryDuplicates: 0,
      gaps: [], lastSpeechMemoryWrite: null, lastExperienceMemory: null,
    };
    const wrote = LoopBridge.prototype._recordIdleSpeechMemory.call(bridge, state, {
      idle: true, turn: 3, assistant: { messageId: 'assist-idle', speech: '我写好了。', hasToolCalls: false, seq: 5 },
    }, { turn: 3 });
    assert.ok(wrote);
    assert.equal(state.experienceMemoryWrites, 1, '只写“写了日记”动作');
    assert.equal(readJson(join(idleRuntime, 'memory.json')).entries.some((entry) => entry.id === 'diary-2026-12-21'), false, '日记正文不进记忆');
  } finally {
    t.cleanup();
  }
});
