import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  memoryPathOf,
  readMemoryLibrary,
  readMemoryEntries,
  recordTurnMemory,
  turnMemoryIdOf,
  recallMemories,
  memoryMaterialText,
  MEMORY_LIBRARY_SCHEMA,
  MEMORY_RECALL_SOURCE,
} from '../index.js';
import { tempRoot, dataDir } from './_fixtures.mjs';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function makeRuntime(t) {
  const runtimeDir = join(t.dir, 'app', 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  return runtimeDir;
}

// ── 1) 记忆库读写与幂等 ──────────────────────────────────────────────────────

test('M2-B1 memory-store：缺文件返回 null；按轮写入保留既有字段；同键幂等不写盘；同键不同正文可见冲突', () => {
  const t = tempRoot('xinyun-mem-store-');
  try {
    const runtimeDir = makeRuntime(t);
    const path = memoryPathOf(runtimeDir);
    assert.equal(path, join(runtimeDir, 'memory.json'));
    assert.equal(readMemoryLibrary(runtimeDir), null);
    assert.deepEqual(readMemoryEntries(runtimeDir), []);

    // 既有库：未知顶层键/未知条目光段/atoms 均须保留。
    writeFileSync(path, `${JSON.stringify({
      schema: MEMORY_LIBRARY_SCHEMA,
      entries: [{ id: 'seed-1', text: '她喜欢下雨天', custom: { keep: true } }],
      atoms: [{ id: 'atom-1', what: '旧小抄' }],
      extraTop: 'keep-me',
    }, null, 2)}\n`, 'utf8');

    const input = {
      runtimeDir,
      archiveId: 'arc-1',
      sessionId: 'sess-1',
      messageId: 'msg-1',
      userMessage: '我叫小明',
      at: 1790000000,
      turn: 1,
    };
    const first = recordTurnMemory(input);
    assert.equal(first.duplicate, false);
    assert.equal(first.added, true);
    assert.equal(first.changed, true);
    assert.equal(first.memoryId, turnMemoryIdOf({ archiveId: 'arc-1', sessionId: 'sess-1', messageId: 'msg-1' }));
    const lib1 = readJson(path);
    assert.equal(lib1.schema, MEMORY_LIBRARY_SCHEMA);
    assert.equal(lib1.extraTop, 'keep-me');
    assert.deepEqual(lib1.atoms, [{ id: 'atom-1', what: '旧小抄' }]);
    assert.equal(lib1.entries.length, 2);
    assert.deepEqual(lib1.entries[0], { id: 'seed-1', text: '她喜欢下雨天', custom: { keep: true } });
    assert.equal(lib1.entries[1].id, first.memoryId);
    assert.equal(lib1.entries[1].text, '我叫小明');
    assert.equal(lib1.entries[1].provenance.archiveId, 'arc-1');
    assert.equal(lib1.entries[1].provenance.sessionId, 'sess-1');
    assert.equal(lib1.entries[1].provenance.messageId, 'msg-1');
    assert.equal(lib1.entries[1].source, 'xinyun:turn');

    const bytes1 = readFileSync(path, 'utf8');
    const replay = recordTurnMemory(input);
    assert.equal(replay.duplicate, true);
    assert.equal(replay.added, false);
    assert.equal(replay.changed, false);
    assert.equal(replay.memoryId, first.memoryId);
    assert.equal(readFileSync(path, 'utf8'), bytes1, '幂等重放不改写记忆库字节');

    assert.throws(
      () => recordTurnMemory({ ...input, userMessage: '换了一个事实' }),
      (error) => error.code === 'MEMORY_ENTRY_CONFLICT' && error.stage === 'memory',
    );
    assert.equal(readFileSync(path, 'utf8'), bytes1, '冲突不得改写记忆库');

    // 不同 session/message 写不同条目（id 不同）。
    const second = recordTurnMemory({ ...input, sessionId: 'sess-2', messageId: 'msg-1', userMessage: '我喜欢晴天' });
    assert.equal(second.duplicate, false);
    assert.notEqual(second.memoryId, first.memoryId);
    assert.equal(readJson(path).entries.length, 3);
  } finally { t.cleanup(); }
});

test('M2-B1 memory-store：缺少 memory.json 时首次写入建立 memory-library/v1 三键形状', () => {
  const t = tempRoot('xinyun-mem-store-new-');
  try {
    const runtimeDir = makeRuntime(t);
    const result = recordTurnMemory({
      runtimeDir, archiveId: 'arc-new', sessionId: 's', messageId: 'm', userMessage: '你好呀', at: 1790000000,
    });
    assert.equal(result.duplicate, false);
    const path = memoryPathOf(runtimeDir);
    assert.equal(existsSync(path), true);
    const lib = readJson(path);
    assert.equal(lib.schema, MEMORY_LIBRARY_SCHEMA);
    assert.equal(Array.isArray(lib.entries), true);
    assert.equal(Array.isArray(lib.atoms), true);
    assert.equal(lib.entries.length, 1);
    assert.equal(lib.entries[0].text, '你好呀');
  } finally { t.cleanup(); }
});

test('M2-B1 memory-store：损坏 memory.json / schema 不符 / entries 非数组可见报错，不静默清空或覆盖', () => {
  const t = tempRoot('xinyun-mem-store-corrupt-');
  try {
    const runtimeDir = makeRuntime(t);
    const path = memoryPathOf(runtimeDir);

    writeFileSync(path, '{bad json', 'utf8');
    assert.throws(
      () => readMemoryLibrary(runtimeDir),
      (error) => error.code === 'FILE_CORRUPT' && error.stage === 'memory',
    );
    const bytesBad = readFileSync(path, 'utf8');
    assert.throws(
      () => recordTurnMemory({ runtimeDir, archiveId: 'a', sessionId: 's', messageId: 'm', userMessage: '我叫小明', at: 1 }),
      (error) => error.code === 'FILE_CORRUPT',
    );
    assert.equal(readFileSync(path, 'utf8'), bytesBad, '坏文件不得被静默覆盖');
    assert.throws(() => recallMemories({ runtimeDir, dataDir, query: '我叫什么' }), (error) => error.code === 'FILE_CORRUPT');

    writeFileSync(path, `${JSON.stringify({ schema: 'memory-library/v0', entries: [] })}\n`, 'utf8');
    assert.throws(
      () => readMemoryLibrary(runtimeDir),
      (error) => error.code === 'UNSUPPORTED_SCHEMA_VERSION',
    );

    writeFileSync(path, `${JSON.stringify({ schema: MEMORY_LIBRARY_SCHEMA, entries: {} })}\n`, 'utf8');
    assert.throws(
      () => readMemoryLibrary(runtimeDir),
      (error) => error.code === 'FILE_CORRUPT',
    );
  } finally { t.cleanup(); }
});

// ── 2) 检索：命中 / 空命中 / 0 命中不编造 ─────────────────────────────────────

test('M2-B1 memory-recall：复用核心分词口径命中原文；空库/无关句 0 命中如实空；不依赖 cwd', () => {
  const t = tempRoot('xinyun-mem-recall-');
  try {
    const entries = [
      { id: 'm1', text: '我叫小明' },
      { id: 'm2', text: '她记得她喜欢下雨天' },
      { id: 'm3', text: '旧信条', tier: 'creed' },
      { id: 'm4', text: '已归档的事', archived: true },
    ];
    const hit = recallMemories({ query: '我叫什么', entries, dataDir, now: 1790000000 });
    assert.equal(hit.hits.length, 1);
    assert.equal(hit.hits[0].memoryId, 'm1');
    assert.equal(hit.hits[0].event, '我叫小明');
    assert.equal(hit.hits[0].text, '我叫小明');
    assert.equal(hit.hits[0].rank, 1);
    assert.equal(hit.trail.candidates, 2, '信条与已归档条目不进候选池');
    assert.equal(hit.trail.hits, 1);
    assert.equal(hit.trail.emptyReason, null);

    const miss = recallMemories({ query: '你喜欢什么颜色', entries, dataDir, now: 1790000000 });
    assert.deepEqual(miss.hits, []);
    assert.equal(miss.trail.hits, 0);
    assert.equal(typeof miss.trail.emptyReason, 'string');
    assert.equal(miss.trail.emptyReason.includes('0 条命中'), true);

    const empty = recallMemories({ query: '我叫什么', entries: [], dataDir });
    assert.deepEqual(empty.hits, []);
    assert.equal(empty.trail.candidates, 0);
    assert.equal(typeof empty.trail.emptyReason, 'string');

    const blankQuery = recallMemories({ query: '   ', entries, dataDir });
    assert.deepEqual(blankQuery.hits, []);
    assert.equal(typeof blankQuery.trail.emptyReason, 'string');
  } finally { t.cleanup(); }
});

test('M2 修复 L-2：recordTurnMemory 缺 at 时优先用注入 clock，而非 Date.now()', () => {
  const t = tempRoot('xinyun-mem-clock-');
  try {
    const runtimeDir = makeRuntime(t);
    const result = recordTurnMemory({
      runtimeDir, archiveId: 'arc-clock', sessionId: 's', messageId: 'm-clock',
      userMessage: '我住在海边', clock: () => 1790000123,
    });
    assert.equal(result.entry.at, 1790000123);
    assert.equal(result.entry.lastAt, 1790000123);
    assert.equal(readJson(memoryPathOf(runtimeDir)).entries[0].at, 1790000123);
  } finally { t.cleanup(); }
});

test('M2 修复 M-3：memory-recall 词表缓存按数据件 mtime/size 失效，更新 synonyms 立即生效', () => {
  const t = tempRoot('xinyun-mem-cache-');
  try {
    const tmpData = join(t.dir, 'data');
    mkdirSync(tmpData, { recursive: true });
    const synonymsSrc = readFileSync(join(dataDir, 'synonyms.json'), 'utf8');
    writeFileSync(join(tmpData, 'synonyms.json'), synonymsSrc, 'utf8');
    writeFileSync(join(tmpData, 'word-class.json'), readFileSync(join(dataDir, 'word-class.json'), 'utf8'), 'utf8');
    const entries = [{ id: 'm1', text: '她喜欢晴天' }];

    const before = recallMemories({ query: '爱好', entries, dataDir: tmpData });
    assert.deepEqual(before.hits, [], '加入词根表前无命中');

    const table = JSON.parse(synonymsSrc);
    table.groups = [...table.groups, { id: 'test-weather-hobby', lang: 'zh', roots: ['晴天', '爱好'] }];
    writeFileSync(join(tmpData, 'synonyms.json'), JSON.stringify(table, null, 2), 'utf8');

    const after = recallMemories({ query: '爱好', entries, dataDir: tmpData });
    assert.equal(after.hits.length, 1, '词表更新后缓存按 mtime/size 失效并命中');
    assert.equal(after.hits[0].memoryId, 'm1');
  } finally { t.cleanup(); }
});

test('M2-B1 memory-recall：从 memory.json 写入后检索命中（含原文），材料正文带 source 标记与原文', () => {
  const t = tempRoot('xinyun-mem-recall-store-');
  try {
    const runtimeDir = makeRuntime(t);
    recordTurnMemory({
      runtimeDir, archiveId: 'arc', sessionId: 'sess-a', messageId: 'msg-a', userMessage: '我叫小明', at: 1790000000,
    });
    const result = recallMemories({ runtimeDir, dataDir, query: '我叫什么', now: 1790000000 });
    assert.equal(result.hits.length, 1);
    assert.equal(result.hits[0].event, '我叫小明');
    assert.match(memoryMaterialText(result.hits), /xinyun:memory/);
    assert.match(memoryMaterialText(result.hits), /我叫小明/);
    assert.equal(MEMORY_RECALL_SOURCE, 'xinyun:memory');

    const miss = recallMemories({ runtimeDir, dataDir, query: '你喜欢什么颜色', now: 1790000000 });
    assert.deepEqual(miss.hits, []);
  } finally { t.cleanup(); }
});
