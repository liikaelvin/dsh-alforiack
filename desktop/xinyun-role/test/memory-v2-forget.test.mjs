import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { tempRoot, dataDir as realDataDir } from './_fixtures.mjs';
import { projectMemoryV2ForRead, memoryV2ForgetPaths } from '../lib/memory-v2-forget.js';
import { buildPromptBlocksFromRuntime } from '../lib/speech-prompt-core.js';

const DAY = 24 * 60 * 60;
const NOW = Date.UTC(2026, 12 - 1, 19, 12, 0, 0) / 1000;
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');

function snapshotTree(root) {
  const out = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out[relative(root, full).split(sep).join('/')] = createHash('sha256').update(readFileSync(full)).digest('hex');
    }
  };
  if (existsSync(root)) walk(root);
  return out;
}

function indexEntry(ref, pegs = []) {
  return { ref, pegs, emotion: 0, marks: [], recallCount: 0, chainRefs: [] };
}

/** 真实 readMemoryIndex / readExpectationChainStore 磁盘形状 fixture（含保留/只剩词元/完全遗忘/R7）。 */
function makeForgetFixture(t, name = 'forget') {
  const runtimeDir = join(t.dir, name, 'app', 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  const blocks = [
    {
      id: 'blk-keep', hash: 'h-keep', seg: '2026-12-18#下午',
      entries: [{ ref: 'ref-keep', at: NOW - 1 * DAY, text: '我们周末一起去海边看日落吧', tokens: ['海边', '日落'] }],
    },
    {
      id: 'blk-forgotten', hash: 'h-forgotten', seg: '2026-11-18#上午',
      entries: [{ ref: 'ref-forgotten', at: NOW - 31 * DAY, text: '这句完整的旧秘密约定不该再浮现', tokens: ['秘密'] }],
    },
    {
      id: 'blk-tokens', hash: 'h-tokens', seg: '2026-12-13#晚上',
      entries: [{ ref: 'ref-tokens', at: NOW - 6 * DAY, text: '我们曾经在雨天的街角慢慢散步', tokens: ['雨天', '街角', '散步'] }],
    },
    {
      id: 'blk-empty', hash: 'h-empty', seg: '2026-11-18#下午',
      entries: [{ ref: 'ref-empty', at: NOW - 31 * DAY, text: '挂桩但词元已空的旧原文', tokens: [] }],
    },
    {
      id: 'blk-fullpeg', hash: 'h-fullpeg', seg: '2026-12-09#上午',
      entries: [{ ref: 'ref-fullpeg', at: NOW - 10 * DAY, text: '他说过会带她去看海的那次约定', tokens: ['看海', '约定'] }],
    },
  ];
  writeJson(join(runtimeDir, 'topic-store.json'), {
    kind: 'topic-store', version: 'topic-store/v8',
    pegs: [{ peg: 'F01-P1', entries: [] }],
    blocks,
  });
  writeJson(join(runtimeDir, 'memory-index.json'), {
    kind: 'memory-index', version: 'memory-index/v1',
    entries: [
      indexEntry('ref-keep'),
      indexEntry('ref-forgotten'),
      indexEntry('ref-tokens'),
      indexEntry('ref-empty', ['F01-P1']),
      indexEntry('ref-fullpeg'),
    ],
  });
  writeJson(join(runtimeDir, 'expectation-chains.json'), {
    kind: 'expectation-chain-store', version: 'expectation-chain/v1',
    chains: [{
      id: 'chain-fullpeg', topic: '看海约定', status: 'closed',
      closedAt: NOW - 2 * DAY, settledAt: null, abandonedAt: null,
      points: [{ at: NOW - 10 * DAY, event: '他答应带她去看海', judgedBy: '整理者', entryRefs: ['ref-fullpeg'] }],
    }],
  });
  return { runtimeDir, dataDir: realDataDir, blocks };
}

function emergentOf(runtimeDir, queryText, nowSeconds = NOW) {
  return buildPromptBlocksFromRuntime({ runtimeDir, dataDir: realDataDir, nowSeconds, queryText });
}

test('遗忘投影薄适配：完全遗忘不出现、只剩词元只留 tokens、闭合链按完整挂桩、只读不写盘', () => {
  const t = tempRoot('xinyun-forget-adapter-');
  try {
    const fx = makeForgetFixture(t);
    const paths = memoryV2ForgetPaths(fx.runtimeDir, fx.dataDir);
    assert.equal(paths.topicStoreFile, join(fx.runtimeDir, 'topic-store.json'));
    assert.equal(paths.memoryIndexFile, join(fx.runtimeDir, 'memory-index.json'));
    assert.equal(paths.chainFile, join(fx.runtimeDir, 'expectation-chains.json'));

    const beforeTree = snapshotTree(t.dir);
    const beforeStore = readFileSync(paths.topicStoreFile, 'utf8');
    const reading = projectMemoryV2ForRead({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, nowSeconds: NOW, queryText: '海边日落',
    });
    assert.equal(reading.schema, 'xinyun-memory-v2-forget/v1');
    assert.equal(reading.ok, true);
    assert.equal(reading.hasTopicStore, true);
    assert.deepEqual(reading.gaps, []);
    assert.equal(reading.kept, 2);
    assert.equal(reading.tokensOnly, 2);
    assert.equal(reading.forgotten, 1);
    assert.deepEqual([...reading.forgottenRefs], ['ref-forgotten']);
    assert.deepEqual([...reading.tokensOnlyRefs].sort(), ['ref-empty', 'ref-tokens']);

    const entries = reading.blocks.flatMap((block) => block.entries);
    const byRef = new Map(entries.map((entry) => [entry.ref, entry]));
    assert.equal(byRef.has('ref-forgotten'), false, '完全遗忘的条目不在投影链里');
    assert.equal(byRef.get('ref-keep').text, '我们周末一起去海边看日落吧');
    assert.equal(byRef.get('ref-tokens').text, '雨天 街角 散步', '只剩词元只给 tokens.join，不还原原文');
    assert.equal(byRef.get('ref-empty').text, '', '空词元的挂桩条目保留但无文本');
    assert.equal(byRef.get('ref-fullpeg').text, '他说过会带她去看海的那次约定', '闭合期待链涉及条目按完整挂桩保留原文');

    // 只读边界：任何文件字节/目录集合不变，且不写 memory-index/recall-links/再记忆块。
    assert.equal(readFileSync(paths.topicStoreFile, 'utf8'), beforeStore);
    assert.deepEqual(snapshotTree(t.dir), beforeTree, '适配器不得写任何文件');
    assert.equal(existsSync(join(fx.runtimeDir, 'recall-links.json')), false);
  } finally { t.cleanup(); }
});

test('提示词涌现接入：保留块仍浮现、完全遗忘不命中不显示原文、只剩词元不把原文写回', () => {
  const t = tempRoot('xinyun-forget-prompt-');
  try {
    const fx = makeForgetFixture(t);

    const keep = emergentOf(fx.runtimeDir, '我们周末一起去海边看日落吧');
    const keepBlock = keep.blocks.find((block) => block.id === 'emergent-memory');
    assert.ok(keepBlock, JSON.stringify(keep.gaps));
    assert.match(keepBlock.text, /我们周末一起去海边看日落吧/u);

    const forgotten = emergentOf(fx.runtimeDir, '这句完整的旧秘密约定不该再浮现');
    assert.equal(forgotten.blocks.some((block) => block.id === 'emergent-memory'), false, '完全遗忘的块不命中');
    assert.equal(JSON.stringify(forgotten.blocks).includes('这句完整的旧秘密约定不该再浮现'), false);

    // 只剩词元：查询原句不命中；即使命中查询也只见词元，不见清空前的原文/摘要。
    const tokensOriginal = emergentOf(fx.runtimeDir, '我们曾经在雨天的街角慢慢散步');
    assert.equal(tokensOriginal.blocks.some((block) => block.id === 'emergent-memory'), false);
    assert.equal(JSON.stringify(tokensOriginal.blocks).includes('我们曾经在雨天的街角慢慢散步'), false);
    const tokensHit = emergentOf(fx.runtimeDir, '雨天 街角 散步');
    const tokensBlock = tokensHit.blocks.find((block) => block.id === 'emergent-memory');
    assert.ok(tokensBlock, JSON.stringify(tokensHit.gaps));
    assert.equal(tokensBlock.text, '雨天 街角 散步');
    assert.equal(tokensBlock.text.includes('曾经'), false);
    assert.equal(tokensBlock.text.includes('慢慢'), false);

    // 空文本的 tokens-only 条目（挂桩但词元已空）不算命中。
    const emptyTokens = emergentOf(fx.runtimeDir, '挂桩但词元已空的旧原文');
    assert.equal(emptyTokens.blocks.some((block) => block.id === 'emergent-memory'), false);

    // R7 闭合期待链涉及的条目按完整挂桩（仍可见原文）。
    const fullPeg = emergentOf(fx.runtimeDir, '他说过会带她去看海的那次约定');
    assert.ok(fullPeg.blocks.some((block) => block.id === 'emergent-memory' && block.text.includes('看海的那次约定')));

    // 输出不泄漏 ref id / 内部路径。
    const promptText = JSON.stringify({ blocks: keep.blocks, gaps: keep.gaps });
    assert.equal(promptText.includes('ref-keep'), false);
    assert.equal(keep.gaps.filter((gap) => /记忆涌现/u.test(gap)).join('\n').includes(fx.runtimeDir), false);
  } finally { t.cleanup(); }
});

test('缺 v2 文件保持原行为：无 topic-store 无涌现且不新增 gap；缺 index/chains 按原口径空/跳过', () => {
  const t = tempRoot('xinyun-forget-missing-');
  try {
    const emptyRuntime = join(t.dir, 'empty', 'app', 'runtime');
    mkdirSync(emptyRuntime, { recursive: true });
    const none = emergentOf(emptyRuntime, '随便问一句');
    assert.equal(none.blocks.some((block) => block.id === 'emergent-memory'), false);
    assert.equal(none.gaps.some((gap) => /记忆涌现|遗忘投影|话题库|记忆索引|期待链/u.test(gap)), false, '无 v2 文件不新增 gap 噪音');

    // 只有 topic-store（新鲜块）＋缺 memory-index/expectation-chains：按原口径空索引/空链，正常涌现且无 gap。
    const partialRuntime = join(t.dir, 'partial', 'app', 'runtime');
    mkdirSync(partialRuntime, { recursive: true });
    writeJson(join(partialRuntime, 'topic-store.json'), {
      kind: 'topic-store', version: 'topic-store/v8', pegs: [],
      blocks: [{
        id: 'blk-fresh', hash: 'h-fresh', seg: '2026-12-19#上午',
        entries: [{ ref: 'ref-fresh', at: NOW - 1 * DAY, text: '今天傍晚我们约好一起做饭', tokens: ['傍晚', '做饭'] }],
      }],
    });
    const partial = emergentOf(partialRuntime, '今天傍晚我们约好一起做饭');
    const block = partial.blocks.find((item) => item.id === 'emergent-memory');
    assert.ok(block, JSON.stringify(partial.gaps));
    assert.match(block.text, /今天傍晚我们约好一起做饭/u);
    assert.equal(partial.gaps.some((gap) => /记忆涌现|遗忘投影/u.test(gap)), false, '缺索引/链文件不算缺口');
    assert.equal(existsSync(join(partialRuntime, 'memory-index.json')), false);
    assert.equal(existsSync(join(partialRuntime, 'expectation-chains.json')), false);
  } finally { t.cleanup(); }
});

test('坏 JSON fail-visible：坏 topic-store / memory-index / expectation-chains 记 gap、不阻断整轮、不当空掩盖、不写盘', () => {
  const t = tempRoot('xinyun-forget-corrupt-');
  try {
    const cases = [
      { file: 'topic-store.json', label: /话题库/u },
      { file: 'memory-index.json', label: /记忆索引/u },
      { file: 'expectation-chains.json', label: /期待链/u },
    ];
    for (const item of cases) {
      const fx = makeForgetFixture(t, `bad-${item.file.replace('.json', '')}`);
      writeFileSync(join(fx.runtimeDir, item.file), '{bad-json', 'utf8');
      const before = snapshotTree(fx.runtimeDir);
      const prompt = emergentOf(fx.runtimeDir, '我们周末一起去海边看日落吧');
      assert.equal(prompt.blocks.some((block) => block.id === 'emergent-memory'), false, `${item.file} 坏时不拿未投影原文顶上`);
      assert.ok(prompt.blocks.some((block) => block.id === 'stable-rules'), '坏文件不阻断整轮提示词生成');
      assert.ok(prompt.gaps.some((gap) => item.label.test(gap) && /记忆涌现/u.test(gap)), JSON.stringify(prompt.gaps));
      const publicGaps = prompt.gaps.filter((gap) => /记忆涌现/u.test(gap)).join('\n');
      assert.equal(publicGaps.includes(fx.runtimeDir), false, '涌现有别于既有缺件 gap，不得带内部路径');
      assert.deepEqual(snapshotTree(fx.runtimeDir), before, `${item.file} 坏时不得被改写`);
      const direct = projectMemoryV2ForRead({
        runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, nowSeconds: NOW, queryText: '海边日落',
      });
      assert.equal(direct.ok, false);
      assert.deepEqual([...direct.blocks], []);
      assert.ok(direct.gaps.length > 0);
      assert.equal(direct.gaps.join('\n').includes(fx.runtimeDir), false);
      assert.deepEqual(snapshotTree(fx.runtimeDir), before);
    }
  } finally { t.cleanup(); }
});

test('显式路径不落 cwd：chdir 空目录调用仍只读显式 runtimeDir/dataDir', () => {
  const t = tempRoot('xinyun-forget-cwd-');
  const originalCwd = process.cwd();
  try {
    const fx = makeForgetFixture(t, 'explicit');
    const emptyCwd = join(t.dir, 'empty-cwd');
    mkdirSync(emptyCwd, { recursive: true });
    const beforeRuntime = snapshotTree(fx.runtimeDir);
    process.chdir(emptyCwd);
    const reading = projectMemoryV2ForRead({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, nowSeconds: NOW, queryText: '海边日落',
    });
    assert.equal(reading.ok, true);
    assert.equal(reading.blocks.length > 0, true);
    assert.deepEqual(readdirSync(emptyCwd), [], 'cwd 下不得落下任何文件/目录');
    assert.deepEqual(snapshotTree(fx.runtimeDir), beforeRuntime);
  } finally {
    process.chdir(originalCwd);
    t.cleanup();
  }
});

test('显式参数缺失即抛（不猜 cwd / 不隐式读钟）', () => {
  assert.throws(
    () => projectMemoryV2ForRead({ runtimeDir: '', dataDir: realDataDir, nowSeconds: NOW, queryText: 'x' }),
    (error) => error?.code === 'INVALID_INPUT',
  );
  assert.throws(
    () => projectMemoryV2ForRead({ runtimeDir: realDataDir, dataDir: '', nowSeconds: NOW, queryText: 'x' }),
    (error) => error?.code === 'INVALID_INPUT',
  );
  assert.throws(
    () => projectMemoryV2ForRead({ runtimeDir: realDataDir, dataDir: realDataDir, queryText: 'x' }),
    (error) => error?.code === 'INVALID_INPUT',
  );
  assert.throws(
    () => projectMemoryV2ForRead({ runtimeDir: realDataDir, dataDir: realDataDir, nowSeconds: NOW }),
    (error) => error?.code === 'INVALID_INPUT',
  );
});
