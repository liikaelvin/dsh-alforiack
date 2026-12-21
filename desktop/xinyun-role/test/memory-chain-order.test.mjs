import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { appendBlock, verifyChain } from '../../../app/dist/core/memory/blockchain.js';
import { readableBlocksOf } from '../../../app/dist/core/memory/merge.js';
import { mergePreviousPeriods } from '../../../app/dist/adapters/merge-wire.js';
import { daypartKeyOf } from '../../../app/dist/core/subconscious/daypart.js';
import { mirrorSessionBlocks } from '../lib/session-mirror.js';
import { appendMirrorDaypartBlocks } from '../lib/mirror-chain.js';

test('记忆链：同一自然日的时段按时间顺序追加（凌晨→清晨→上午），空块也可入链', () => {
  let chain = [];
  for (const seg of ['2026-12-20#凌晨', '2026-12-20#清晨', '2026-12-20#上午']) {
    chain = appendBlock(chain, { seg, level: '时段', entries: [] }).chain;
  }
  assert.deepEqual(chain.map((block) => block.seg), [
    '2026-12-20#凌晨', '2026-12-20#清晨', '2026-12-20#上午',
  ]);
  assert.equal(chain.every((block) => block.entries.length === 0), true);
  const verified = verifyChain(chain);
  assert.equal(verified.ok, true, verified.red.join('；'));
});

test('记忆链：同一自然日逆时间追加必须拒绝（不能靠字符串字典序放行）', () => {
  const chain = appendBlock([], {
    seg: '2026-12-20#上午', level: '时段', entries: [],
  }).chain;
  assert.throws(
    () => appendBlock(chain, { seg: '2026-12-20#清晨', level: '时段', entries: [] }),
    /严格晚于/,
  );
});

test('空白任意跨度块：span 进哈希、覆盖区间不可再插新块、必须 entries:[]', () => {
  const span = { from: '2026-12-18#中午', to: '2026-12-20#清晨' };
  const appended = appendBlock([], {
    seg: span.from, level: '时段', span, entries: [],
  });
  assert.equal(appended.block.span.to, span.to);
  assert.equal(verifyChain(appended.chain).ok, true);
  assert.throws(
    () => appendBlock(appended.chain, { seg: '2026-12-19#上午', level: '时段', entries: [] }),
    /严格晚于/,
    '跨度覆盖区间内不能再追加时段块',
  );
  const tampered = { ...appended.block, span: { ...span, to: '2026-12-20#上午' } };
  assert.equal(verifyChain([tampered]).ok, false, '改 span 不重算 hash ⇒ 链红');
  assert.throws(
    () => appendBlock([], {
      seg: span.from, level: '时段', span,
      entries: [{ ref: 'x', at: 1, text: '有内容', tokens: [], level: '时段' }],
    }),
    /span 只允许空白块/,
  );
});

test('周期合并：只合已经结束的日/周/月/年；任意跨度空白块不参与合并', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xinyun-merge-gate-'));
  try {
    const at = (day, hour) => Date.UTC(2026, 11, day, hour, 0, 0) / 1000;
    const rows = [
      { seq: 1, who: 'you', text: '第一天', at: at(18, 2), turn: 1 },
      { seq: 2, who: 'her', text: '第一天答', at: at(18, 2) + 1, turn: 1 },
      { seq: 3, who: 'you', text: '第三天', at: at(20, 2), turn: 2 },
      { seq: 4, who: 'her', text: '第三天答', at: at(20, 2) + 1, turn: 2 },
    ];
    const closingSeg = daypartKeyOf(at(20, 2)).key;
    assert.equal(appendMirrorDaypartBlocks({ runtimeDir: dir, closingSeg, mirrorRows: rows }).ok, true);
    const storeFile = join(dir, 'topic-store.json');
    const merged = mergePreviousPeriods({ now: at(20, 14), storeFile });
    assert.ok(merged.merged >= 1, JSON.stringify(merged));
    const store = JSON.parse(readFileSync(storeFile, 'utf8'));
    const readable = readableBlocksOf(store.blocks);
    assert.equal(readable.some((block) => block.level === '天' && block.seg === '2026-12-18'), true);
    assert.equal(readable.some((block) => block.level === '天' && block.seg === '2026-12-19'), false, '12-19 是空白，已在任意跨度占位块里');
    assert.equal(readable.some((block) => block.span !== undefined
      && block.span.from === '2026-12-18#中午' && block.span.to === '2026-12-20#清晨'), true, '空白段只留一个跨度块');
    assert.equal(readable.some((block) => block.level === '天' && block.seg === '2026-12-20'), false, '当前日 12-20 不能被合并掉');
    assert.equal(readable.some((block) => block.level === '周' && block.seg === '2026-12-14'), false, '当前周不能被合并掉');
    assert.equal(verifyChain(store.blocks).ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('镜像块与镜像链 ref 同号：链的条目来自 DSH 镜像行，而不是 records', () => {
  const dir = mkdtempSync(join(tmpdir(), 'xinyun-mirror-chain-'));
  try {
    const at = Date.UTC(2026, 11, 18, 2, 0, 0) / 1000;
    const rows = [
      { seq: 1, who: 'you', text: '第一句', at, turn: 1 },
      { seq: 2, who: 'her', text: '第一答', at: at + 1, turn: 1 },
      { seq: 3, who: 'you', text: '第二句', at: at + 2, turn: 2 },
      { seq: 4, who: 'her', text: '第二答', at: at + 3, turn: 2 },
    ];
    const seg = daypartKeyOf(at).key;
    const mirror = mirrorSessionBlocks(rows, at + 3600);
    const mirrorBlock = mirror.blocks.find((block) => block.seg === seg);
    assert.ok(mirrorBlock);
    const result = appendMirrorDaypartBlocks({
      runtimeDir: dir, closingSeg: seg, mirrorRows: rows,
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    const store = JSON.parse(readFileSync(join(dir, 'topic-store.json'), 'utf8'));
    const chainBlock = store.blocks.find((block) => block.seg === seg);
    assert.ok(chainBlock);
    assert.deepEqual(
      chainBlock.entries.map((entry) => entry.ref),
      mirrorBlock.entries.map((entry) => entry.ref),
    );
    assert.equal(chainBlock.entries.length, 4);
    assert.equal(verifyChain(store.blocks).ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
