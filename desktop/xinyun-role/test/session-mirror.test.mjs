import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildSessionLogBlock, mirrorSessionBlocks, mirrorSessionRows, projectMirrorForgetting } from '../lib/session-mirror.js';
import { appendMirrorDaypartBlocks } from '../lib/mirror-chain.js';
import { mergePreviousPeriods } from '../../../app/dist/adapters/merge-wire.js';
import { tidyEventFromMirrorRows } from '../lib/memory-v2.js';
import { daypartKeyOf } from '../../../app/dist/core/subconscious/daypart.js';
import { daypartLabelOfKey } from '../../../app/dist/core/prompt/log-block.js';
import { dataDir as realDataDir } from './_fixtures.mjs';

const text = (value) => [{ type: 'text', text: value }];

test('DSH session 镜像只取真实 user/assistant 文本，排除协议与工具中间轮', () => {
  const now = 100000;
  const events = [
    { seq: 1, type: 'user/message', at: now - 7200, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('旧话') } },
    { seq: 2, type: 'assistant/message', at: now - 7100, data: { turn: 1, message: { role: 'assistant', content: text('旧回') } } },
    { seq: 3, type: 'assistant/message', at: now - 7000, data: { turn: 1, message: { role: 'assistant', content: [{ type: 'tool-call', name: 'memory_recall' }, ...text('中间话')] } } },
    { seq: 4, type: 'user/message', at: now - 600, data: { turn: 2, role: 'user', source: { kind: 'runtime-context' }, content: text('协议') } },
    { seq: 5, type: 'user/message', at: now - 500, data: { turn: 2, role: 'user', source: { kind: 'user' }, content: text('当前句') } },
    { seq: 6, type: 'assistant/message', at: now - 400, data: { turn: 2, message: { role: 'assistant', content: text('当前回') } } },
  ];

  const mirrored = mirrorSessionRows(events, { beforeTurn: 2 });
  assert.deepEqual(mirrored.rows.map((row) => [row.who, row.text]), [['you', '旧话'], ['her', '旧回']]);
  assert.equal(mirrored.undated, 0);
  assert.equal(mirrored.skipped, 4, 'runtime-context、tool-call 中间轮与当前轮均跳过');
});

test('DSH 真实事件用 time 与 turn/start 推断轮次', () => {
  const now = 100000;
  const events = [
    { seq: 1, type: 'turn/start', data: { turn: 1 } },
    { seq: 2, type: 'user/message', time: now * 1000 - 5000, data: { role: 'user', source: { kind: 'user' }, content: text('真实用户') } },
    { seq: 3, type: 'assistant/message', time: now * 1000 - 4000, data: { message: { role: 'assistant', content: text('真实回复') } } },
    { seq: 4, type: 'turn/start', data: { turn: 2 } },
    { seq: 5, type: 'user/message', time: now * 1000 - 1000, data: { role: 'user', source: { kind: 'user' }, content: text('当前轮') } },
  ];
  const mirrored = mirrorSessionRows(events, { beforeTurn: 2 });
  assert.deepEqual(mirrored.rows.map((row) => [row.who, row.text, row.turn]), [['you', '真实用户', 1], ['her', '真实回复', 1]]);
  assert.equal(mirrored.undated, 0);
});

test('未来时间的残留行不参与折叠渲染', () => {
  const rows = [
    { seq: 1, who: 'you', text: '过去', at: 90000 },
    { seq: 2, who: 'her', text: '未来', at: 110000 },
  ];
  const built = mirrorSessionBlocks(rows, 100000);
  assert.equal(built.blocks.some((block) => block.sourceEventSeqs.includes(2)), false);
  assert.equal(built.visibleRows.some((row) => row.seq === 2), false);
});

test('DSH session 镜像缺时间不猜，返回 null 让调用方走兼容路径', () => {
  const events = [
    { seq: 1, type: 'user/message', data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('没有时间') } },
  ];
  assert.equal(mirrorSessionRows(events).rows.length, 0);
  assert.equal(mirrorSessionRows(events).undated, 1);
  const mirrored = mirrorSessionRows(events);
  assert.equal(mirrored.rows.length, 0);
});

test('DSH 镜像行可直接喂 memory-v2 tidy 的 TidyEvent', () => {
  const at = 100000;
  const key = daypartKeyOf(at).key;
  const event = tidyEventFromMirrorRows([
    { who: 'you', text: '用户线', at, turn: 1 },
    { who: 'her', text: '角色线', at: at + 1, turn: 1 },
    { who: 'you', text: '另一时段', at: at + 6 * 3600, turn: 2 },
  ], key);
  assert.equal(event.eventId, key);
  assert.deepEqual(event.sentences.map((s) => [s.speaker, s.text]), [['user', '用户线'], ['her', '角色线']]);
});

test('空时段占位：mirrorSessionBlocks 生成 entries:[]，提示词读侧显示「空白（没有对话）」', () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0) / 1000;
  const day = 86400;
  const events = [
    { seq: 1, type: 'user/message', at: now - 2 * day, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('两天前那句') } },
    { seq: 2, type: 'assistant/message', at: now - 2 * day + 1, data: { turn: 1, message: { role: 'assistant', content: text('两天前那答') } } },
    { seq: 3, type: 'user/message', at: now - 600, data: { turn: 2, role: 'user', source: { kind: 'user' }, content: text('当前这句') } },
  ];
  const rows = mirrorSessionRows(events, { beforeTurn: 2 }).rows;
  const built = mirrorSessionBlocks(rows, now);
  const empty = built.blocks.filter((block) => block.entries.length === 0);
  assert.ok(empty.length > 0, '缺失的完整时段应生成占位块');
  assert.ok(empty.some((block) => block.span !== undefined), '连续空白应合成一个任意跨度块');
  assert.equal(empty.every((block) => block.sourceEventSeqs.length === 0), true);
  const block = buildSessionLogBlock({ events, beforeTurn: 2, nowSeconds: now, recordsDir: join(tmpdir(), 'no-records') });
  assert.equal(typeof block, 'string');
  assert.match(block, /空白（没有对话）/u);
});

test('提示词读侧优先链 readableBlocksOf：显示合并后的全天块与 span 空白，而不是逐时段镜像', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xinyun-chain-prompt-'));
  try {
    const now = Date.UTC(2026, 11, 20, 12, 0, 0) / 1000;
    const day = 86400;
    const events = [
      { seq: 1, type: 'user/message', at: now - 3 * day, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('三天前那句') } },
      { seq: 2, type: 'assistant/message', at: now - 3 * day + 1, data: { turn: 1, message: { role: 'assistant', content: text('三天前那答') } } },
      { seq: 3, type: 'user/message', at: now - 1 * day, data: { turn: 2, role: 'user', source: { kind: 'user' }, content: text('昨天那句') } },
      { seq: 4, type: 'assistant/message', at: now - 1 * day + 1, data: { turn: 2, message: { role: 'assistant', content: text('昨天那答') } } },
      { seq: 5, type: 'user/message', at: now - 600, data: { turn: 3, role: 'user', source: { kind: 'user' }, content: text('当前这句') } },
    ];
    const rows = mirrorSessionRows(events, { beforeTurn: 3 }).rows;
    const closingSeg = daypartKeyOf(rows[rows.length - 1].at).key;
    const appended = appendMirrorDaypartBlocks({ runtimeDir: dir, closingSeg, mirrorRows: rows });
    assert.equal(appended.ok, true, JSON.stringify(appended));
    mergePreviousPeriods({ now, storeFile: join(dir, 'topic-store.json') });
    const block = buildSessionLogBlock({
      events, beforeTurn: 3, nowSeconds: now, topicStoreFile: join(dir, 'topic-store.json'),
      recordsDir: join(dir, 'no-records'),
    });
    assert.equal(typeof block, 'string');
    assert.match(block, /·全天 ｜ 聊天/u);
    assert.match(block, /→ .* ｜ 空白（没有对话）/u);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildSessionLogBlock 从 DSH session 事件构造折叠日志材料', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xinyun-session-mirror-'));
  try {
    const now = 100000;
    const events = [
      { seq: 1, type: 'user/message', at: now - 7200, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('第一句') } },
      { seq: 2, type: 'assistant/message', at: now - 7100, data: { turn: 1, message: { role: 'assistant', content: text('第一回') } } },
      { seq: 3, type: 'user/message', at: now - 500, data: { turn: 2, role: 'user', source: { kind: 'user' }, content: text('当前句') } },
    ];
    const block = buildSessionLogBlock({
      events, beforeTurn: 2, nowSeconds: now,
      topicStoreFile: join(dir, 'missing-topic-store.json'),
      recordsDir: join(dir, 'records'),
    });
    assert.equal(typeof block, 'string');
    assert.match(block, /聊天/);
    assert.equal(block.includes('第一句'), false, '已完成的时段折叠成块头，原文不再直接出现');
    assert.equal(block.includes('当前句'), false, '当前轮不镜像，避免与 DSH 当前 user 重复');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});


test('DSH 镜像日志按遗忘投影渲染三档：仍记得 / 模糊只剩词元 / 完全想不起来，且原文事实源不动', () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0) / 1000;
  const DAY = 86400;
  const keptAt = now - 1 * DAY;
  const fuzzyAt = now - 6 * DAY;
  const forgottenAt = now - 31 * DAY;
  const events = [
    { seq: 1, type: 'user/message', at: keptAt, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('今天去海边看日落') } },
    { seq: 2, type: 'user/message', at: fuzzyAt, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('下雨天散步') } },
    { seq: 3, type: 'user/message', at: forgottenAt, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('这句完整的旧秘密约定不该再出现') } },
  ];
  const beforeEvents = JSON.stringify(events);
  const block = buildSessionLogBlock({ events, beforeTurn: 2, nowSeconds: now });
  assert.equal(typeof block, 'string');
  assert.equal(JSON.stringify(events), beforeEvents, '镜像/投影不得改写 DSH 原文事件');

  const keptLabel = daypartLabelOfKey(daypartKeyOf(keptAt).key).label;
  const fuzzyLabel = daypartLabelOfKey(daypartKeyOf(fuzzyAt).key).label;
  const forgottenLabel = daypartLabelOfKey(daypartKeyOf(forgottenAt).key).label;
  const lines = block.split('\n');

  const keptLine = lines.find((line) => line.startsWith(`${keptLabel} ｜ `));
  assert.equal(keptLine, `${keptLabel} ｜ 聊天`, '仍记得的已完成时段保持原块头，不附加退化标记');
  assert.equal(block.includes('今天去海边看日落'), false, '已折叠时段不直接贴回原文（保持原输出兼容）');

  const fuzzyLine = lines.find((line) => line.startsWith(`${fuzzyLabel} ｜ `));
  assert.ok(fuzzyLine, '只剩词元的时段仍保留块头');
  assert.match(fuzzyLine, /模糊了，只记得几个词/u);
  assert.match(fuzzyLine, /下雨/u);
  assert.match(fuzzyLine, /散步/u);
  assert.equal(block.includes('下雨天散步'), false, '只剩词元时不还原原文');

  const forgottenLine = lines.find((line) => line.startsWith(`${forgottenLabel} ｜ `));
  assert.ok(forgottenLine, '完全想不起来的时段仍保留块头（遗忘不是失忆）');
  assert.match(forgottenLine, /聊天/u);
  assert.match(forgottenLine, /想不起来了/u);
  assert.equal(block.includes('这句完整的旧秘密约定不该再出现'), false, '完全遗忘不显示原文');
  assert.ok(block.includes('更早的那些，我记不得了。'), '旧时段折叠提示仍在');
});

test('遗忘投影复用 memory-index 挂桩/Like 与闭合期待链，并保持只读不写盘', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xinyun-session-mirror-forget-'));
  try {
    const now = Date.UTC(2026, 11, 20, 12, 0, 0) / 1000;
    const DAY = 86400;
    const peggedAt = now - 10 * DAY;
    const likeAt = now - 31 * DAY;
    const fullPegAt = now - 20 * DAY;
    const refOf = (at) => `raw#${daypartKeyOf(at).key}#1`;
    const peggedRef = refOf(peggedAt);
    const likeRef = refOf(likeAt);
    const fullPegRef = refOf(fullPegAt);
    const indexEntry = (ref, pegs = [], marks = []) => ({ ref, pegs, emotion: 0, marks, recallCount: 0, chainRefs: [] });
    const indexPath = join(dir, 'memory-index.json');
    const chainPath = join(dir, 'expectation-chains.json');
    writeFileSync(indexPath, `${JSON.stringify({
      kind: 'memory-index', version: 'memory-index/v1',
      entries: [
        indexEntry(peggedRef, ['F01-P1']),
        indexEntry(likeRef, [], ['like']),
        indexEntry(fullPegRef),
      ],
    }, null, 2)}\n`, 'utf8');
    writeFileSync(chainPath, `${JSON.stringify({
      kind: 'expectation-chain-store', version: 'expectation-chain/v1',
      chains: [{
        id: 'chain-fullpeg', topic: '看海约定', status: 'closed',
        closedAt: now - 2 * DAY, settledAt: null, abandonedAt: null,
        points: [{ at: fullPegAt, event: '约定一起散步', judgedBy: '整理者', entryRefs: [fullPegRef] }],
      }],
    }, null, 2)}\n`, 'utf8');
    const indexBefore = readFileSync(indexPath, 'utf8');
    const chainBefore = readFileSync(chainPath, 'utf8');

    const rows = [
      { seq: 1, who: 'you', text: '下雨天散步', at: peggedAt, turn: 1 },
      { seq: 2, who: 'you', text: '下雨天散步', at: likeAt, turn: 1 },
      { seq: 3, who: 'you', text: '看电影吃晚饭', at: fullPegAt, turn: 1 },
    ];
    const projected = projectMirrorForgetting(rows, { nowSeconds: now, runtimeDir: dir, dataDir: realDataDir });
    const byRef = new Map(projected.rows.map((row) => [row.ref, row]));
    assert.equal(byRef.get(peggedRef).stage, 'kept', '挂桩条目 10 天仍记得（30 天档）');
    assert.equal(byRef.get(likeRef).stage, 'tokens-only', 'Like 未挂桩按挂桩档：31 天只剩词元，不是完全遗忘');
    assert.equal(byRef.get(fullPegRef).stage, 'kept', 'R7 闭合期待链涉及条目按完整挂桩保留');
    assert.equal(byRef.get(fullPegRef).text, '看电影吃晚饭');
    assert.deepEqual(rows.map((row) => row.text), ['下雨天散步', '下雨天散步', '看电影吃晚饭'], '投影不修改入参行');

    // 日志块只读使用同一依据：均不写回索引/期待链，也不新建任何文件。
    const block = buildSessionLogBlock({
      events: [
        { seq: 1, type: 'user/message', at: peggedAt, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('下雨天散步') } },
        { seq: 2, type: 'user/message', at: likeAt, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('下雨天散步') } },
        { seq: 3, type: 'user/message', at: fullPegAt, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('看电影吃晚饭') } },
      ],
      beforeTurn: 2, nowSeconds: now, runtimeDir: dir, dataDir: realDataDir,
    });
    assert.equal(readFileSync(indexPath, 'utf8'), indexBefore, 'memory-index 不得被改写');
    assert.equal(readFileSync(chainPath, 'utf8'), chainBefore, 'expectation-chains 不得被改写');
    const lines = block.split('\n');
    const peggedLine = lines.find((line) => line.startsWith(`${daypartLabelOfKey(daypartKeyOf(peggedAt).key).label} ｜ `));
    const likeLine = lines.find((line) => line.startsWith(`${daypartLabelOfKey(daypartKeyOf(likeAt).key).label} ｜ `));
    const fullPegLine = lines.find((line) => line.startsWith(`${daypartLabelOfKey(daypartKeyOf(fullPegAt).key).label} ｜ `));
    assert.equal(peggedLine, `${daypartLabelOfKey(daypartKeyOf(peggedAt).key).label} ｜ 聊天`, '挂桩旧时段仍记得，不标退化');
    assert.equal(fullPegLine, `${daypartLabelOfKey(daypartKeyOf(fullPegAt).key).label} ｜ 聊天`, '闭合期待链旧时段仍记得');
    assert.match(likeLine, /模糊了，只记得几个词/u);
    assert.match(likeLine, /下雨/u);
    assert.equal(block.includes('下雨天散步'), false, '只剩词元不还原原文');
    assert.equal(block.includes('看电影吃晚饭'), false, '折叠旧时段不直接贴原文');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('读侧链尾：旧对话后隔几天回来，第一轮就读到链尾空白；不写链', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xinyun-chain-tail-gap-'));
  try {
    const now = Date.UTC(2026, 11, 20, 4, 0, 0) / 1000; // 上海 12-20 中午
    const oldAt = Date.UTC(2026, 11, 17, 13, 0, 0) / 1000; // 上海 12-17 夜晚
    const events = [
      { seq: 1, type: 'user/message', at: oldAt, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('三天前那句') } },
      { seq: 2, type: 'assistant/message', at: oldAt + 1, data: { turn: 1, message: { role: 'assistant', content: text('三天前那答') } } },
      { seq: 3, type: 'user/message', at: now - 60, data: { turn: 2, role: 'user', source: { kind: 'user' }, content: text('我回来了') } },
    ];
    const rows = mirrorSessionRows(events, { beforeTurn: 2 }).rows;
    const closingSeg = daypartKeyOf(rows[rows.length - 1].at).key;
    assert.equal(appendMirrorDaypartBlocks({ runtimeDir: dir, closingSeg, mirrorRows: rows }).ok, true);
    const storeFile = join(dir, 'topic-store.json');
    const before = readFileSync(storeFile, 'utf8');
    const block = buildSessionLogBlock({ events, beforeTurn: 2, nowSeconds: now, runtimeDir: dir, dataDir: realDataDir });
    assert.equal(typeof block, 'string');
    assert.match(block, /空白（没有对话）/u, '链尾到当前时段之间补出空白');
    assert.match(block, /→ .* ｜ 空白（没有对话）/u);
    assert.equal(readFileSync(storeFile, 'utf8'), before, '读侧补空白不得改写链');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('时间轴动作标签从 memory 动作条目读取（写日记/写便签），不再依赖 records', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xinyun-actions-from-memory-'));
  try {
    const now = Date.UTC(2026, 11, 20, 4, 0, 0) / 1000;
    const oldAt = Date.UTC(2026, 11, 19, 12, 0, 0) / 1000;
    const events = [
      { seq: 1, type: 'user/message', at: oldAt, data: { turn: 1, role: 'user', source: { kind: 'user' }, content: text('昨天那句') } },
      { seq: 2, type: 'assistant/message', at: oldAt + 1, data: { turn: 1, message: { role: 'assistant', content: text('昨天那答') } } },
      { seq: 3, type: 'user/message', at: now - 60, data: { turn: 2, role: 'user', source: { kind: 'user' }, content: text('今天这句') } },
    ];
    const rows = mirrorSessionRows(events, { beforeTurn: 2 }).rows;
    const closingSeg = daypartKeyOf(rows[rows.length - 1].at).key;
    assert.equal(appendMirrorDaypartBlocks({ runtimeDir: dir, closingSeg, mirrorRows: rows }).ok, true);
    writeFileSync(join(dir, 'memory.json'), `${JSON.stringify({
      schema: 'memory-library/v1',
      entries: [
        { id: `act-diary-${String(oldAt + 10)}`, kind: 'action', text: '写了日记。', when: oldAt + 10, origin: 'world' },
        { id: `act-note-${String(oldAt + 11)}`, kind: 'action', text: '写了便签。', when: oldAt + 11, origin: 'idle' },
      ],
      atoms: [],
    }, null, 2)}\n`, 'utf8');
    const block = buildSessionLogBlock({ events, beforeTurn: 2, nowSeconds: now, runtimeDir: dir, dataDir: realDataDir });
    assert.equal(typeof block, 'string');
    const label = daypartLabelOfKey(daypartKeyOf(oldAt).key).label;
    const line = block.split('\n').find((item) => item.startsWith(`${label} ｜ `));
    assert.ok(line, '旧时段仍有块头');
    assert.match(line, /聊天/u);
    assert.match(line, /写日记/u);
    assert.match(line, /写便签/u);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
