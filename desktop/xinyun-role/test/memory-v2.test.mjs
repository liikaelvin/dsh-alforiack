import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempRoot, dataDir as realDataDir, makeStore, makeMachine, sampleArchiveInput, runThrough } from './_fixtures.mjs';
import { TurnCommitter } from '../index.js';
import { xinyunPaths } from '../lib/archive-store.js';
import {
  memoryV2Paths,
  loadMemoryV2Data,
  runMemoryV2Tidy as runMemoryV2TidyRaw,
} from '../lib/memory-v2.js';
import { mirrorRowsOfTurns } from './_mirror-fixtures.mjs';
import { daypartKeyOf } from '../../../app/dist/core/subconscious/daypart.js';

const runMemoryV2Tidy = (input = {}) => {
  const mirrorRows = Array.isArray(input.mirrorRows)
    ? input.mirrorRows
    : (typeof input.runtimeDir === 'string' && input.runtimeDir !== '' ? mirrorRowsOfTurns(input.runtimeDir) : undefined);
  return runMemoryV2TidyRaw({ ...input, ...(mirrorRows === undefined ? {} : { mirrorRows }) });
};

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
const bom = String.fromCharCode(0xfeff);

function makeRuntime(t, prefix) {
  const runtimeDir = join(t.dir, 'archive', 'app', 'runtime');
  mkdirSync(join(runtimeDir, 'turns'), { recursive: true });
  const paths = memoryV2Paths(runtimeDir);
  const snapshot = {
    schema: 'snapshot/1',
    at: 1790000000,
    turn: 3,
    character: { emotion: { emo_joy: 0.5 }, customField: { keep: true } },
    world: { nature: '内陆平原', seed: 'seed-keep' },
    gates: { wall: { state: 'open' } },
    gaps: ['keep-gap'],
    unknownTop: { keep: 'yes' },
  };
  writeJson(paths.snapshotPath, snapshot);
  // 现有对话记忆库：绝不能被动到。
  const memory = {
    schema: 'memory-library/v1',
    entries: [{ id: 'mem-1', text: '她喜欢下雨天', at: 1790000000, lastAt: 1790000000 }],
    atoms: [{ id: 'atom-1', what: '旧小抄' }],
    extra: 'keep',
  };
  writeJson(join(runtimeDir, 'memory.json'), memory);
  return { runtimeDir, paths, snapshot, memory };
}

function writeTurn(paths, turn, at, user, her) {
  writeJson(join(paths.turnsDir, `${String(turn).padStart(4, '0')}.json`), {
    schema: 'xinyun-turn/v1',
    archiveId: 'arc-memory-v2',
    sessionId: 'sess-1',
    messageId: `msg-${turn}`,
    txid: `tx-${turn}`,
    turn,
    at,
    user,
    her,
    stableHash: null,
    gaps: [],
  });
}

const SEC = (y, m, d, h, min = 0) => Date.UTC(y, m - 1, d, h, min, 0) / 1000;

function seedClosingMorning(paths, day = 18) {
  // UTC+8 2026-12-<day> 上午（08–11）三轮；随后 14:10 下午的一轮已提交在本轮 turns 里。
  const t1 = SEC(2026, 12, day, 2, 0); // 10:00 +08
  const t2 = SEC(2026, 12, day, 2, 5);
  const t3 = SEC(2026, 12, day, 2, 10);
  const t4 = SEC(2026, 12, day, 6, 10); // 14:10 +08
  writeTurn(paths, 1, t1, '我叫小明', ['我记住了']);
  writeTurn(paths, 2, t2, '今天去海边', ['海风很轻']);
  writeTurn(paths, 3, t3, '你还记得吗', ['我记得']);
  writeTurn(paths, 4, t4, '下午好', ['下午好呀']);
  return { t1, t2, t3, t4, closingKey: daypartKeyOf(t3).key, nowMs: t4 * 1000 };
}

const GOOD_REPLY = JSON.stringify({
  summaries: [{
    summary: '',
    sentences: [1, 2],
    face: 'F01',
    peg: 'F01-P1',
    ties: 0,
    also: '',
    why: '这句话落在该桩的定义范围里',
  }],
});

const EXPECTATION_REPLY = JSON.stringify({
  points: [{ event: '他记住了一件重要的事', refs: [] }],
  closes: false,
  why: '这一段发生了一件事件',
});

test('memory-v2 可由 DSH 镜像行直接整理：不写 turns 也能产出同一 topic-store', async () => {
  const t = tempRoot('xinyun-memv2-mirror-');
  try {
    const { runtimeDir, paths } = makeRuntime(t, 'mirror');
    const t1 = SEC(2026, 12, 18, 2, 0);
    const t2 = SEC(2026, 12, 18, 2, 5);
    const t3 = SEC(2026, 12, 18, 2, 10);
    const t4 = SEC(2026, 12, 18, 6, 10);
    const mirrorRows = [
      { seq: 1, who: 'you', text: '我叫小明', at: t1, turn: 1 },
      { seq: 2, who: 'her', text: '我记住了', at: t1 + 1, turn: 1 },
      { seq: 3, who: 'you', text: '今天去海边', at: t2, turn: 2 },
      { seq: 4, who: 'her', text: '海风很轻', at: t2 + 1, turn: 2 },
      { seq: 5, who: 'you', text: '你还记得吗', at: t3, turn: 3 },
      { seq: 6, who: 'her', text: '我记得', at: t3 + 1, turn: 3 },
      { seq: 7, who: 'you', text: '下午好', at: t4, turn: 4 },
      { seq: 8, who: 'her', text: '下午好呀', at: t4 + 1, turn: 4 },
    ];
    const reading = await runMemoryV2Tidy({
      runtimeDir, dataDir: realDataDir, nowMs: t4 * 1000, mirrorRows,
      askModel: async () => GOOD_REPLY,
    });
    assert.equal(reading.source, 'dsh-session');
    assert.equal(reading.tidied, true, JSON.stringify(reading));
    assert.equal(reading.daypartTurns, 3);
    assert.equal(existsSync(paths.turnsDir) ? readdirSync(paths.turnsDir).length : 0, 0, 'turns 不参与、也不被写');
    const store = readJson(paths.topicStoreFile);
    const entry = store.pegs.find((peg) => peg.peg === 'F01-P1').entries.find((item) => item.segmentId === reading.closingDaypartKey);
    assert.ok(entry);
    assert.deepEqual(entry.sentences, [1, 2]);
  } finally {
    t.cleanup();
  }
});

test('memory-v2 DSH 镜像链：缺失时段落空块，内容块 ref 与镜像行同号（不读 records）', async () => {
  const t = tempRoot('xinyun-memv2-mirror-gaps-');
  try {
    const { runtimeDir, paths } = makeRuntime(t, 'mirror-gaps');
    const a1 = SEC(2026, 12, 18, 2, 0);
    const a2 = SEC(2026, 12, 18, 2, 5);
    const a3 = SEC(2026, 12, 18, 2, 10);
    const b1 = SEC(2026, 12, 20, 2, 0);
    const b2 = SEC(2026, 12, 20, 2, 5);
    const b3 = SEC(2026, 12, 20, 2, 10);
    const mirrorRows = [
      { seq: 1, who: 'you', text: '第一天上午一', at: a1, turn: 1 },
      { seq: 2, who: 'her', text: '第一天上午答一', at: a1 + 1, turn: 1 },
      { seq: 3, who: 'you', text: '第一天上午二', at: a2, turn: 2 },
      { seq: 4, who: 'her', text: '第一天上午答二', at: a2 + 1, turn: 2 },
      { seq: 5, who: 'you', text: '第一天上午三', at: a3, turn: 3 },
      { seq: 6, who: 'her', text: '第一天上午答三', at: a3 + 1, turn: 3 },
      { seq: 7, who: 'you', text: '第三天上上午一', at: b1, turn: 4 },
      { seq: 8, who: 'her', text: '第三天上午答一', at: b1 + 1, turn: 4 },
      { seq: 9, who: 'you', text: '第三天上午二', at: b2, turn: 5 },
      { seq: 10, who: 'her', text: '第三天上午答二', at: b2 + 1, turn: 5 },
      { seq: 11, who: 'you', text: '第三天上午三', at: b3, turn: 6 },
      { seq: 12, who: 'her', text: '第三天上午答三', at: b3 + 1, turn: 6 },
    ];
    const now = SEC(2026, 12, 20, 6, 10);
    const reading = await runMemoryV2Tidy({
      runtimeDir, dataDir: realDataDir, nowMs: now * 1000, mirrorRows,
      askModel: async () => GOOD_REPLY,
    });
    assert.equal(reading.source, 'dsh-session');
    assert.equal(reading.tidied, true, JSON.stringify(reading));
    const store = readJson(paths.topicStoreFile);
    const blocks = store.blocks ?? [];
    const first = blocks.find((block) => block.seg === '2026-12-18#上午');
    assert.ok(first, '第一天上午内容块存在');
    assert.equal(first.entries.length, 6, '只收真实 user/assistant，不含分析缺口行');
    assert.equal(first.entries[0].ref, 'raw#2026-12-18#上午#1');
    assert.equal(first.entries[5].ref, 'raw#2026-12-18#上午#6');
    const blankBlocks = blocks.filter((block) => block.span !== undefined);
    assert.equal(blankBlocks.length, 1, '整段空白只落一个 span 块，不逐时段铺空块');
    const empty = blankBlocks[0];
    assert.equal(empty.seg, '2026-12-18#中午');
    assert.equal(empty.entries.length, 0);
    assert.equal(empty.span.from, '2026-12-18#中午');
    assert.equal(empty.span.to, '2026-12-20#清晨');
    assert.equal(typeof empty.hash, 'string');
    const closing = blocks.find((block) => block.seg === '2026-12-20#上午');
    assert.ok(closing, '收尾时段内容块存在');
    assert.equal(closing.entries.length, 6);
    assert.equal(blocks.some((block) => block.seg === '2026-12-19#上午'), false, '中间整天被包含在跨度块里，不再单独成块');
    assert.equal(existsSync(join(runtimeDir, 'records', '2026-12-18.md')), false, '这条路径不创建 records');
  } finally {
    t.cleanup();
  }
});

test('memory-v2 成功：跨时段＋空闲＋轮数满足 ⇒ 原链生成合法 topic-store.json，边界落 snapshot，其他文件不动', async () => {
  const t = tempRoot('xinyun-memv2-ok-');
  try {
    const { runtimeDir, paths, snapshot } = makeRuntime(t, 'ok');
    const seed = seedClosingMorning(paths);
    const memoryBefore = readFileSync(join(runtimeDir, 'memory.json'), 'utf8');
    const snapshotBefore = readJson(paths.snapshotPath);
    const turn1Before = readFileSync(join(paths.turnsDir, '0001.json'), 'utf8');
    const calls = [];

    const reading = await runMemoryV2Tidy({
      runtimeDir,
      dataDir: realDataDir,
      nowMs: seed.nowMs,
      askModel: async (request) => {
        calls.push(request);
        return GOOD_REPLY;
      },
    });

    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.tidied, true, JSON.stringify(reading));
    assert.equal(reading.closingDaypartKey, seed.closingKey);
    assert.equal(reading.daypartTurns, 3);
    assert.equal(reading.gate.tidy, true);
    assert.equal(calls.length, 1, '一次整理只调一次模型（单跑直采）');
    assert.equal(reading.modelCalls, 1);
    assert.equal(reading.markerAt, seed.nowMs);

    const store = readJson(paths.topicStoreFile);
    assert.equal(store.kind, 'topic-store');
    assert.equal(store.version, 'topic-store/v8');
    assert.equal(Array.isArray(store.pegs), true);
    const node = store.pegs.find((peg) => peg.peg === 'F01-P1');
    assert.ok(node, 'F01-P1 结点存在');
    const entry = node.entries.find((item) => item.segmentId === seed.closingKey);
    assert.ok(entry, '落在该时段的条目存在');
    assert.deepEqual(entry.sentences, [1, 2]);
    assert.equal(entry.summary, '');
    assert.equal(entry.at, seed.nowMs);
    assert.equal(entry.ties, 0);
    assert.equal(Array.isArray(store.unpegged.items), true);
    assert.equal(Array.isArray(store.rawRecords), true);
    assert.equal(store.rawRecords.some((record) => record.segmentId === seed.closingKey), true);

    const snapshotAfter = readJson(paths.snapshotPath);
    assert.deepEqual(snapshotAfter.character.lastTidyAt, {
      at: seed.nowMs,
      atEpochSeconds: Math.floor(seed.nowMs / 1000),
      daypartKey: seed.closingKey,
    });
    assert.equal(snapshotAfter.character.lastTidyGap, null);
    // 其他字段一律保留
    assert.deepEqual(snapshotAfter.character.emotion, snapshotBefore.character.emotion);
    assert.deepEqual(snapshotAfter.character.customField, snapshotBefore.character.customField);
    assert.deepEqual(snapshotAfter.world, snapshotBefore.world);
    assert.deepEqual(snapshotAfter.gates, snapshotBefore.gates);
    assert.deepEqual(snapshotAfter.gaps, snapshotBefore.gaps);
    assert.deepEqual(snapshotAfter.unknownTop, snapshotBefore.unknownTop);
    assert.equal(snapshotAfter.at, snapshotBefore.at);
    assert.equal(snapshotAfter.turn, snapshotBefore.turn);

    assert.equal(readFileSync(join(runtimeDir, 'memory.json'), 'utf8'), memoryBefore, '现有 memory.json 不得改动');
    assert.equal(readFileSync(join(paths.turnsDir, '0001.json'), 'utf8'), turn1Before, 'turns 不得改动');
    assert.equal(snapshotBefore.character.lastTidyAt, undefined);
  } finally { t.cleanup(); }
});

test('memory-v2 跳过：同段/未跨时段 ⇒ skipped，不调模型、不写话题库、不改 snapshot', async () => {
  const t = tempRoot('xinyun-memv2-skip-');
  try {
    const { runtimeDir, paths } = makeRuntime(t, 'skip');
    // 只有当前时段的轮次（10:30 +08 仍是上午 +08）⇒ 不能整理当前段。
    const t1 = SEC(2026, 12, 18, 2, 30);
    const t2 = SEC(2026, 12, 18, 2, 40);
    writeTurn(paths, 1, t1, '你好呀', ['我在这里']);
    writeTurn(paths, 2, t2, '还在吗', ['还在']);
    const snapshotBytes = readFileSync(paths.snapshotPath, 'utf8');
    const memoryBytes = readFileSync(join(runtimeDir, 'memory.json'), 'utf8');
    let calls = 0;

    const reading = await runMemoryV2Tidy({
      runtimeDir, dataDir: realDataDir, nowMs: t2 * 1000,
      askModel: async () => { calls += 1; return GOOD_REPLY; },
    });
    assert.equal(reading.ok, true);
    assert.equal(reading.skipped !== null, true);
    assert.equal(reading.tidied, false);
    assert.equal(reading.called, false);
    assert.equal(reading.modelCalls, 0);
    assert.equal(calls, 0);
    assert.equal(existsSync(paths.topicStoreFile), false, '跳过不得写话题库');
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBytes, '跳过不得改 snapshot');
    assert.equal(readFileSync(join(runtimeDir, 'memory.json'), 'utf8'), memoryBytes);
  } finally { t.cleanup(); }
});

test('memory-v2 跳过：跨时段但轮数<minTurns 或空闲<idleMs（取 dataDir/daypart-close.json）⇒ skipped 不调模型不写库', async () => {
  const t = tempRoot('xinyun-memv2-thresholds-');
  try {
    // 轮数不足：上一时段只有 2 轮（< minTurns 3），空闲 4 小时充足。
    const a = makeRuntime(t, 'turns');
    const runtimeA = join(t.dir, 'a', 'app', 'runtime');
    mkdirSync(join(runtimeA, 'turns'), { recursive: true });
    const pathsA = memoryV2Paths(runtimeA);
    writeJson(pathsA.snapshotPath, { schema: 'snapshot/1', at: 1790000000, turn: 2, character: {}, world: {}, gates: {}, gaps: [] });
    writeJson(join(runtimeA, 'memory.json'), { schema: 'memory-library/v1', entries: [], atoms: [] });
    const day = 18;
    writeTurn(pathsA, 1, SEC(2026, 12, day, 2, 0), '你好', ['我在']);
    writeTurn(pathsA, 2, SEC(2026, 12, day, 2, 5), '再见', ['一会见']);
    writeTurn(pathsA, 3, SEC(2026, 12, day, 6, 10), '下午好', ['下午好呀']);
    const snapA = readFileSync(pathsA.snapshotPath, 'utf8');
    let calls = 0;
    const few = await runMemoryV2Tidy({
      runtimeDir: runtimeA, dataDir: realDataDir, nowMs: SEC(2026, 12, day, 6, 10) * 1000,
      askModel: async () => { calls += 1; return GOOD_REPLY; },
    });
    assert.equal(few.ok, true);
    assert.match(few.skipped ?? '', /minTurns/u);
    assert.equal(few.tidied, false);
    assert.equal(few.called, false);
    assert.equal(calls, 0);
    assert.equal(existsSync(pathsA.topicStoreFile), false);
    assert.equal(readFileSync(pathsA.snapshotPath, 'utf8'), snapA);
    void a;

    // 空闲不足：3 轮都对，但刚跨 11:00（距最后一轮 3 分钟 < idleMs 15 分钟）。
    const runtimeB = join(t.dir, 'b', 'app', 'runtime');
    mkdirSync(join(runtimeB, 'turns'), { recursive: true });
    const pathsB = memoryV2Paths(runtimeB);
    writeJson(pathsB.snapshotPath, { schema: 'snapshot/1', at: 1790000000, turn: 4, character: {}, world: {}, gates: {}, gaps: [] });
    writeJson(join(runtimeB, 'memory.json'), { schema: 'memory-library/v1', entries: [], atoms: [] });
    writeTurn(pathsB, 1, SEC(2026, 12, day, 2, 50), '一', ['一']);
    writeTurn(pathsB, 2, SEC(2026, 12, day, 2, 54), '二', ['二']);
    writeTurn(pathsB, 3, SEC(2026, 12, day, 2, 58), '三', ['三']);
    writeTurn(pathsB, 4, SEC(2026, 12, day, 3, 1), '四', ['四']);
    const snapB = readFileSync(pathsB.snapshotPath, 'utf8');
    const short = await runMemoryV2Tidy({
      runtimeDir: runtimeB, dataDir: realDataDir, nowMs: SEC(2026, 12, day, 3, 1) * 1000,
      askModel: async () => { calls += 1; return GOOD_REPLY; },
    });
    assert.equal(short.ok, true);
    assert.match(short.skipped ?? '', /idleMs/u);
    assert.equal(short.tidied, false);
    assert.equal(short.called, false);
    assert.equal(calls, 0);
    assert.equal(existsSync(pathsB.topicStoreFile), false);
    assert.equal(readFileSync(pathsB.snapshotPath, 'utf8'), snapB);
  } finally { t.cleanup(); }
});

test('memory-v2 幂等：同一时段整理成功后重复调用 ⇒ 原边界标记跳过，不调模型、不重写库', async () => {
  const t = tempRoot('xinyun-memv2-idem-');
  try {
    const { runtimeDir, paths } = makeRuntime(t, 'idem');
    const seed = seedClosingMorning(paths);
    const first = await runMemoryV2Tidy({
      runtimeDir, dataDir: realDataDir, nowMs: seed.nowMs,
      askModel: async () => GOOD_REPLY,
    });
    assert.equal(first.tidied, true);
    const storeBytes = readFileSync(paths.topicStoreFile, 'utf8');
    const snapshotBytes = readFileSync(paths.snapshotPath, 'utf8');
    let calls = 0;
    const second = await runMemoryV2Tidy({
      runtimeDir, dataDir: realDataDir, nowMs: seed.nowMs + 60_000,
      askModel: async () => { calls += 1; return GOOD_REPLY; },
    });
    assert.equal(second.ok, true);
    assert.equal(second.tidied, false);
    assert.equal(second.called, false);
    assert.match(second.skipped ?? '', /同一时段已整理/u);
    assert.equal(calls, 0, '幂等跳过不调模型');
    assert.equal(second.modelCalls, 0);
    assert.equal(readFileSync(paths.topicStoreFile, 'utf8'), storeBytes, '幂等不得重写话题库');
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBytes, '幂等不得改 snapshot');
  } finally { t.cleanup(); }
});

test('memory-v2 坏库 fail-visible：不覆盖旧字节，落 snapshot.lastTidyGap 且不动原标记', async () => {
  const t = tempRoot('xinyun-memv2-badstore-');
  try {
    const { runtimeDir, paths } = makeRuntime(t, 'bad');
    const seed = seedClosingMorning(paths);
    writeFileSync(paths.topicStoreFile, '{"kind":"topic-store","version":"topic-store/v7","pegs":[]}\n', 'utf8');
    const badBytes = readFileSync(paths.topicStoreFile, 'utf8');
    let calls = 0;
    const reading = await runMemoryV2Tidy({
      runtimeDir, dataDir: realDataDir, nowMs: seed.nowMs,
      askModel: async () => { calls += 1; return GOOD_REPLY; },
    });
    assert.equal(reading.ok, false);
    assert.equal(reading.tidied, false);
    assert.equal(reading.gap !== null, true);
    assert.match(reading.gap, /时段收尾失败/u);
    assert.equal(calls, 0, '坏库在读盘即抛，不应调模型');
    assert.equal(readFileSync(paths.topicStoreFile, 'utf8'), badBytes, '坏库原文件不得被覆盖/清空');
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.character.lastTidyAt, undefined, '失败不落整理标记');
    assert.equal(snapshot.character.lastTidyGap.at, seed.nowMs);
    assert.match(snapshot.character.lastTidyGap.gap, /时段收尾失败/u);
  } finally { t.cleanup(); }
});

test('memory-v2 缺数据件 fail-visible：不编造 prompt/pegs/pos、不调模型、不写话题库', async () => {
  const t = tempRoot('xinyun-memv2-missing-data-');
  try {
    const { runtimeDir, paths } = makeRuntime(t, 'missing');
    const seed = seedClosingMorning(paths);
    const emptyDataDir = join(t.dir, 'empty-data');
    mkdirSync(emptyDataDir, { recursive: true });
    let calls = 0;
    const beforeMemory = readFileSync(join(runtimeDir, 'memory.json'), 'utf8');
    const reading = await runMemoryV2Tidy({
      runtimeDir, dataDir: emptyDataDir, nowMs: seed.nowMs,
      askModel: async () => { calls += 1; return GOOD_REPLY; },
    });
    assert.equal(reading.ok, false);
    assert.equal(reading.tidied, false);
    assert.match(reading.gap, /时段收尾失败/u);
    assert.equal(calls, 0, '缺数据件不得调模型');
    assert.equal(existsSync(paths.topicStoreFile), false, '缺数据件不得写话题库');
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.character.lastTidyAt, undefined);
    assert.match(snapshot.character.lastTidyGap.gap, /时段收尾失败/u);
    assert.equal(readFileSync(join(runtimeDir, 'memory.json'), 'utf8'), beforeMemory);

    assert.throws(() => loadMemoryV2Data({ dataDir: emptyDataDir }), /读不到|解析不了/u);
  } finally { t.cleanup(); }
});

test('memory-v2 模型失败 fail-visible：旧 topic-store 字节原样恢复，落 gap、不动标记，不阻断', async () => {
  const t = tempRoot('xinyun-memv2-modelfail-');
  try {
    // 先用成功一次拿到一份合法旧库（v8 形状）。
    const okRun = makeRuntime(t, 'ok-seed');
    // 两个 runtime 不能同名：复用 t.dir 下不同目录。
    const okRuntime = join(t.dir, 'ok-runtime', 'app', 'runtime');
    mkdirSync(join(okRuntime, 'turns'), { recursive: true });
    const okPaths = memoryV2Paths(okRuntime);
    writeJson(okPaths.snapshotPath, { schema: 'snapshot/1', at: 1790000000, turn: 3, character: {}, world: {}, gates: {}, gaps: [] });
    writeJson(join(okRuntime, 'memory.json'), { schema: 'memory-library/v1', entries: [], atoms: [] });
    const okSeed = seedClosingMorning(okPaths, 17);
    const seeded = await runMemoryV2Tidy({
      runtimeDir: okRuntime, dataDir: realDataDir, nowMs: okSeed.nowMs,
      askModel: async () => GOOD_REPLY,
    });
    assert.equal(seeded.tidied, true, JSON.stringify(seeded));
    const oldStoreBytes = readFileSync(okPaths.topicStoreFile, 'utf8');
    void okRun;

    // 全新 runtime，放入旧合法库；模型调用抛错。
    const { runtimeDir, paths } = makeRuntime(t, 'fail');
    const seed = seedClosingMorning(paths);
    writeFileSync(paths.topicStoreFile, oldStoreBytes, 'utf8');
    const snapshotBefore = readJson(paths.snapshotPath);
    const memoryBefore = readFileSync(join(runtimeDir, 'memory.json'), 'utf8');
    let calls = 0;
    const reading = await runMemoryV2Tidy({
      runtimeDir, dataDir: realDataDir, nowMs: seed.nowMs,
      askModel: async () => { calls += 1; throw new Error('fake model down'); },
    });
    assert.equal(reading.ok, false);
    assert.equal(reading.tidied, false);
    assert.equal(calls > 0, true);
    assert.match(reading.gap, /时段收尾失败：模型调用失败/u);
    assert.equal(reading.storeRestored, true);
    assert.equal(readFileSync(paths.topicStoreFile, 'utf8'), oldStoreBytes, '模型失败不得破坏旧库');
    const snapshotAfter = readJson(paths.snapshotPath);
    assert.equal(snapshotAfter.character.lastTidyAt, undefined, '失败不得落边界标记');
    assert.match(snapshotAfter.character.lastTidyGap.gap, /模型调用失败/u);
    assert.deepEqual(snapshotAfter.character.emotion, snapshotBefore.character.emotion);
    assert.equal(snapshotAfter.unknownTop.keep, 'yes');
    assert.equal(readFileSync(join(runtimeDir, 'memory.json'), 'utf8'), memoryBefore);
  } finally { t.cleanup(); }
});

test('memory-v2 模型失败且原库不存在：不留下半截 topic-store.json，缺口可见', async () => {
  const t = tempRoot('xinyun-memv2-modelfail-nostore-');
  try {
    const { runtimeDir, paths } = makeRuntime(t, 'fail2');
    const seed = seedClosingMorning(paths);
    const reading = await runMemoryV2Tidy({
      runtimeDir, dataDir: realDataDir, nowMs: seed.nowMs,
      askModel: async () => { throw new Error('no model'); },
    });
    assert.equal(reading.ok, false);
    assert.equal(reading.gap !== null, true);
    assert.equal(reading.storeRestored, true);
    assert.equal(existsSync(paths.topicStoreFile), false, '失败不得留下半截话题库');
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.character.lastTidyAt, undefined);
    assert.match(snapshot.character.lastTidyGap.gap, /时段收尾失败/u);
  } finally { t.cleanup(); }
});

test('memory-v2 TurnCommitter 提交点：下午新轮触发整理后台落库，不阻断提交；memory.json/turns 原样', async () => {
  const t = tempRoot('xinyun-memv2-commit-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const archive = store.create({ name: '小云' });
    await runThrough(machine, archive.archiveId, 'confirm', sampleArchiveInput());
    const runtimeDir = store.runtimeDirOf(archive.archiveId);
    const paths = xinyunPaths(runtimeDir);
    const memoryFile = join(runtimeDir, 'memory.json');
    const memoryText = `${JSON.stringify({
      schema: 'memory-library/v1',
      entries: [{ id: 'mem-old', text: '旧对话记忆', at: 1790000000, lastAt: 1790000000 }],
      atoms: [],
    }, null, 2)}\n`;
    writeFileSync(memoryFile, memoryText, 'utf8');

    const llmCalls = [];
    const ctx = {
      get(name) {
        if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'fake-p', model: 'fake-m' }) };
        if (name === 'llm') {
          return {
            stream(options) {
              llmCalls.push(options);
              const reply = typeof options.system === 'string' && options.system.includes('整理者')
                ? EXPECTATION_REPLY
                : GOOD_REPLY;
              return (async function* () {
                yield { type: 'text-delta', text: reply };
                yield { type: 'finish', reason: { kind: 'stop' } };
              })();
            },
          };
        }
        return null;
      },
    };
    let now = SEC(2026, 12, 18, 2, 0);
    const committer = new TurnCommitter({
      store, dataDir: realDataDir, ctx, clock: () => now, maxReplyChars: 150,
    });

    for (const [index, at] of [SEC(2026, 12, 18, 2, 0), SEC(2026, 12, 18, 2, 5), SEC(2026, 12, 18, 2, 10)].entries()) {
      now = at;
      const receipt = await committer.commitTurn({
        archiveId: archive.archiveId, sessionId: 'sess-1', messageId: `m-${index + 1}`,
        userMessage: ['我叫小明', '今天去海边', '你还记得吗'][index], speech: '我记住了',
        mirrorRows: mirrorRowsOfTurns(runtimeDir),
      });
      assert.equal(receipt.duplicate, false);
      await committer.drainMemoryV2();
    }
    assert.equal(existsSync(join(runtimeDir, 'topic-store.json')), false, '同段不整理、不落库');
    assert.equal(llmCalls.length, 0, '同段不调模型');

    now = SEC(2026, 12, 18, 6, 10); // 下午 14:10
    const receipt4 = await committer.commitTurn({
      archiveId: archive.archiveId, sessionId: 'sess-1', messageId: 'm-4',
      userMessage: '下午好', speech: '我记住了',
      mirrorRows: mirrorRowsOfTurns(runtimeDir),
    });
    assert.equal(receipt4.duplicate, false);
    assert.equal(receipt4.turn, 4, '整理异步、不阻断提交');
    await committer.drainMemoryV2();

    const tidy = committer.memoryV2LastOf(archive.archiveId);
    assert.equal(tidy.ok, true, JSON.stringify(tidy));
    assert.equal(tidy.tidied, true, JSON.stringify(tidy));
    assert.equal(tidy.modelCalls, 1);
    assert.equal(llmCalls.length, 2, '整理 + R6 期待段点各一次一次性模型调用（不建会话）');
    assert.equal(llmCalls.every((call) => typeof call.sessionId === 'undefined'), true);
    assert.equal(llmCalls[0].messages[0].content[0].text.includes('本次对话段'), true);
    assert.equal(llmCalls[1].system.includes('整理者'), true);
    assert.equal(llmCalls[1].messages[0].content[0].text.includes('主题：'), true);
    assert.equal(tidy.expectation.stage, 'R6');
    assert.equal(tidy.expectation.ok, true, JSON.stringify(tidy.expectation));
    assert.equal(tidy.expectation.points, 1);
    assert.equal(tidy.expectation.written, true);
    const chains = readJson(join(runtimeDir, 'expectation-chains.json'));
    assert.equal(chains.kind, 'expectation-chain-store');
    assert.equal(chains.version, 'expectation-chain/v1');
    assert.equal(chains.chains.length, 1);
    assert.equal(chains.chains[0].status, 'open');
    assert.equal(chains.chains[0].points[0].event, '他记住了一件重要的事');
    assert.equal(existsSync(join(runtimeDir, 'topic-store.json')), true);
    const storeJson = readJson(join(runtimeDir, 'topic-store.json'));
    assert.equal(storeJson.kind, 'topic-store');
    assert.equal(storeJson.version, 'topic-store/v8');
    assert.equal(existsSync(join(runtimeDir, 'records', '2026-12-18.md')), false, '不再写 records 第二份');
    assert.equal(tidy.mirrorChain.ok, true, JSON.stringify(tidy.mirrorChain));
    const block = (storeJson.blocks ?? []).find((item) => item.seg === daypartKeyOf(SEC(2026, 12, 18, 2, 10)).key);
    assert.ok(block, 'topic-store.blocks 应有上午段块');
    assert.equal(block.entries.length, 6, '上午三轮 × user/assistant 两条');
    const indexJson = readJson(join(runtimeDir, 'memory-index.json'));
    assert.equal(indexJson.kind, 'memory-index');
    assert.equal(indexJson.entries.length, 6);
    assert.equal(indexJson.entries.every((entry) => entry.chainRefs.some((ref) => ref.blockId === block.id)), true);
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.character.lastTidyAt.daypartKey, daypartKeyOf(SEC(2026, 12, 18, 2, 10)).key);
    assert.equal(snapshot.turn, 4);
    assert.equal(readFileSync(memoryFile, 'utf8'), memoryText, 'memory.json 不被整理改写');
    assert.equal(readFileSync(join(paths.turnsDir, '0001.json'), 'utf8').includes('我叫小明'), true);

    // 重复提交同 messageId：幂等回放不再触发整理/模型调用。
    const callsBeforeReplay = llmCalls.length;
    const replay = await committer.commitTurn({
      archiveId: archive.archiveId, sessionId: 'sess-1', messageId: 'm-4',
      userMessage: '下午好', speech: '我记住了',
      mirrorRows: mirrorRowsOfTurns(runtimeDir),
    });
    assert.equal(replay.duplicate, true);
    await committer.drainMemoryV2();
    assert.equal(llmCalls.length, callsBeforeReplay);
    assert.equal(existsSync(join(runtimeDir, 'records', '2026-12-18.md')), false, '重放也不产生 records');
  } finally { t.cleanup(); }
});

test('memory-v2 TurnCommitter 提交点：模型失败不阻断提交，旧库不留半截、缺口可见', async () => {
  const t = tempRoot('xinyun-memv2-commit-fail-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const archive = store.create({ name: '小云' });
    await runThrough(machine, archive.archiveId, 'confirm', sampleArchiveInput());
    const runtimeDir = store.runtimeDirOf(archive.archiveId);
    const paths = xinyunPaths(runtimeDir);
    const ctx = {
      get(name) {
        if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'fake-p', model: 'fake-m' }) };
        if (name === 'llm') {
          return {
            stream() {
              return (async function* () {
                throw new Error('llm down');
              })();
            },
          };
        }
        return null;
      },
    };
    let now = SEC(2026, 12, 18, 2, 0);
    const committer = new TurnCommitter({ store, dataDir: realDataDir, ctx, clock: () => now, maxReplyChars: 150 });
    for (const [index, at, user] of [
      [1, SEC(2026, 12, 18, 2, 0), '我叫小明'],
      [2, SEC(2026, 12, 18, 2, 5), '今天去海边'],
      [3, SEC(2026, 12, 18, 2, 10), '你还记得吗'],
    ]) {
      now = at;
      await committer.commitTurn({
        archiveId: archive.archiveId, sessionId: 's', messageId: `t-${index}`, userMessage: user, speech: '我记住了',
        mirrorRows: mirrorRowsOfTurns(runtimeDir),
      });
      await committer.drainMemoryV2();
    }
    now = SEC(2026, 12, 18, 6, 10);
    const receipt = await committer.commitTurn({
      archiveId: archive.archiveId, sessionId: 's', messageId: 'm-4', userMessage: '下午好', speech: '我记住了',
      mirrorRows: mirrorRowsOfTurns(runtimeDir),
    });
    assert.equal(receipt.duplicate, false, '模型失败不阻断回合提交');
    await committer.drainMemoryV2();
    const tidy = committer.memoryV2LastOf(archive.archiveId);
    assert.equal(tidy.ok, false);
    assert.match(tidy.gap, /时段收尾失败/u);
    assert.equal(existsSync(join(runtimeDir, 'topic-store.json')), false, '失败不写半截话题库');
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.turn, receipt.turn);
    assert.equal(snapshot.character.lastTidyAt, undefined);
    assert.match(snapshot.character.lastTidyGap.gap, /时段收尾失败/u);
  } finally { t.cleanup(); }
});
