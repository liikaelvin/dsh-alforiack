import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempRoot, dataDir as realDataDir } from './_fixtures.mjs';
import {
  memoryV2Paths,
  loadMemoryV2Data,
  runMemoryV2Tidy as runMemoryV2TidyRaw,
} from '../lib/memory-v2.js';
import { mirrorRowsOfTurns } from './_mirror-fixtures.mjs';
import {
  MEMORY_V2_EXPECTATION_CHAIN_FILE,
  memoryV2ExpectationPaths,
  readMemoryV2ExpectationChains,
  createExpectationChainLlmOfPort,
  runMemoryV2ExpectationStage,
  runMemoryV2ExpectationSettleStage,
} from '../lib/expectation-chain.js';
import { expectationEmergenceOf } from '../lib/prompt-layer-extra.js';
import { writeTopicStore, readTopicStore } from '../../../app/dist/adapters/topic-store-file.js';
import { writeExpectationChainStore } from '../../../app/dist/adapters/expectation-chain-wire.js';
import { loadBeliefParams } from '../../../app/dist/adapters/belief-wire.js';
import { chainIdOfTopic } from '../../../app/dist/core/memory/expectation-chain.js';
import { daypartKeyOf } from '../../../app/dist/core/subconscious/daypart.js';

const runMemoryV2Tidy = (input = {}) => {
  const mirrorRows = Array.isArray(input.mirrorRows)
    ? input.mirrorRows
    : (typeof input.runtimeDir === 'string' && input.runtimeDir !== '' ? mirrorRowsOfTurns(input.runtimeDir) : undefined);
  return runMemoryV2TidyRaw({ ...input, ...(mirrorRows === undefined ? {} : { mirrorRows }) });
};

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
const SEC = (y, m, d, h, min = 0) => Date.UTC(y, m - 1, d, h, min, 0) / 1000;

const NO_EVENT_REPLY = JSON.stringify({ points: [], closes: false, why: '这一段没有事件' });
const TIDY_REPLY = JSON.stringify({
  summaries: [{
    summary: '', sentences: [1, 2], face: 'F01', peg: 'F01-P1', ties: 0, also: '', why: '落在该桩定义范围',
  }],
});
const beliefCreateReply = (ref) => JSON.stringify({
  action: 'create', text: '我是会记住别人名字的人', refs: [ref], why: '条目里读到稳定结论',
});
const reflectionReply = (request, ref) => request.system.includes('第一次阅读')
  ? JSON.stringify({
    enough: true, notes: '看见稳定的自我结论', patterns: ['会记住别人名字'],
    candidates: [{ text: '我是会记住别人名字的人', refs: [ref], why: '跨条目稳定出现' }],
  })
  : JSON.stringify({
    abstain: false, why: '两条独立阅读都指向同一结论',
    add: [{ text: '我是会记住别人名字的人', refs: [ref], counters: [], why: '跨条目稳定出现' }],
    revise: [], ascend: [], tension: [], resolve: [],
  });

/** fixture：显式 topic-store.json ＋ memory-index.json ＋ 真实 dataDir（belief-params/motifs）。 */
function makeChainFixture(t, name, topic = '看海约定', options = {}) {
  const runtimeDir = join(t.dir, name, 'app', 'runtime');
  mkdirSync(join(runtimeDir, 'records'), { recursive: true });
  const at = options.at ?? SEC(2026, 12, 18, 6, 10);
  const seg = options.seg ?? daypartKeyOf(at).key;
  const ref = `raw#${seg}#1`;
  const storeFile = join(runtimeDir, 'topic-store.json');
  writeTopicStore(storeFile, {
    pegs: [{
      peg: 'F01-P1',
      topic,
      entries: [{ segmentId: seg, summary: '', sentences: [1], at, ties: 0 }],
    }],
    unpegged: { items: [], expireAt: at },
    tooGenericPool: { items: [] },
    rawRecords: [],
    blocks: [],
  });
  const indexFile = join(runtimeDir, 'memory-index.json');
  writeJson(indexFile, {
    kind: 'memory-index',
    version: 'memory-index/v1',
    entries: [{
      ref, pegs: [], emotion: 0, marks: [], recallCount: 1, chainRefs: [],
    }],
  });
  const table = loadMemoryV2Data({ dataDir: realDataDir }).pegs;
  const pegs = readTopicStore(storeFile, table).store.pegs;
  const block = {
    id: 'blk-expectation',
    hash: 'hash-expectation',
    entries: [{ ref, at: at * 1000, text: '用户：他答应周末带她去看海' }],
  };
  const paths = memoryV2ExpectationPaths(runtimeDir, realDataDir);
  return {
    runtimeDir, dataDir: realDataDir, at, seg, ref, topic, pegs, block,
    storeFile, indexFile, paths, chainFile: paths.chainFile,
  };
}

function writeSeededChains(chainFile, at, chains) {
  const params = loadBeliefParams(join(realDataDir, 'belief-params.json'));
  writeExpectationChainStore(chainFile, {
    kind: 'expectation-chain-store',
    version: 'expectation-chain/v1',
    chains,
  }, at, params);
}

test('R6 期待段点：fixture topic-store/memory-index + fake LLM 建链，prompt 期待浮现命中触发', async () => {
  const t = tempRoot('xinyun-chain-r6-build-');
  try {
    const fx = makeChainFixture(t, 'build');
    const event = '他答应周末带她去看海';
    const calls = [];
    const llm = {
      async complete(request) {
        calls.push(request);
        return JSON.stringify({
          points: [{ event, at: fx.at, refs: [fx.ref] }],
          closes: false,
          why: '一件事件',
        });
      },
    };
    const reading = await runMemoryV2ExpectationStage({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, seg: fx.seg,
      pegs: fx.pegs, block: fx.block, expectationLlm: llm,
    });
    assert.equal(reading.stage, 'R6');
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.deepEqual(reading.topics, [fx.topic]);
    assert.equal(reading.points, 1);
    assert.equal(reading.written, true);
    assert.equal(reading.calls, 1);
    assert.deepEqual(reading.gaps, []);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].messages[0].content.includes(`主题：${fx.topic}`), true);
    assert.equal(calls[0].messages[0].content.includes('他答应周末带她去看海'), true);

    const chains = readJson(fx.chainFile);
    assert.equal(chains.kind, 'expectation-chain-store');
    assert.equal(chains.version, 'expectation-chain/v1');
    assert.equal(chains.chains.length, 1);
    const chain = chains.chains[0];
    assert.equal(chain.id, chainIdOfTopic(fx.topic));
    assert.equal(chain.topic, fx.topic);
    assert.equal(chain.status, 'open');
    assert.equal(chain.lastAt, fx.at);
    assert.equal(chain.expiresAt, fx.at + 30 * 86400, 'R8 窗口＝30 天无活动');
    assert.equal(chain.closedAt, null);
    assert.equal(chain.settledAt, null);
    assert.equal(chain.points.length, 1);
    assert.equal(chain.points[0].event, event);
    assert.equal(chain.points[0].judgedBy, '整理者');
    assert.deepEqual(chain.points[0].entryRefs, [fx.ref]);

    // 读回：显式路径、缺文件按原口径空 store（这里已建链）。
    const read = readMemoryV2ExpectationChains({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir });
    assert.equal(read.chainFile, fx.chainFile);
    assert.equal(read.store.chains.length, 1);

    // prompt 期待浮现：同一文件、命中单轮触发（无关句不触发）。
    const gaps = [];
    const hit = expectationEmergenceOf(fx.runtimeDir, '周末带她去看海你记得吗', gaps);
    assert.ok(hit, JSON.stringify(gaps));
    assert.equal(hit.id, 'emergent-expectation');
    assert.equal(hit.title, '期待浮现');
    assert.match(hit.text, /期待：看海约定/u);
    assert.match(hit.text, /他答应周末带她去看海/u);
    assert.deepEqual(gaps, []);
    assert.equal(expectationEmergenceOf(fx.runtimeDir, '今天午饭吃什么', []), null);

    // 缺链文件：按原口径空 store。
    const emptyDir = join(t.dir, 'empty-runtime', 'app', 'runtime');
    mkdirSync(emptyDir, { recursive: true });
    const empty = readMemoryV2ExpectationChains({ runtimeDir: emptyDir, dataDir: fx.dataDir });
    assert.equal(empty.store.kind, 'expectation-chain-store');
    assert.equal(empty.store.chains.length, 0);

    // 适配器纯映射：createDshLlmPort 风格 speech → Llm.complete。
    const mapped = createExpectationChainLlmOfPort({
      async speech(args) {
        assert.equal(args.stableSystem, 'sys');
        assert.equal(args.userMessage, 'a\n\nb');
        return 'ok-text';
      },
    });
    assert.equal(await mapped.complete({
      system: 'sys',
      messages: [{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }],
    }), 'ok-text');
  } finally { t.cleanup(); }
});

test('R6 先按 R8 废弃 30 天无活动链：旧 open 链 abandoned、fresh/closed 不动、文件原子写回', async () => {
  const t = tempRoot('xinyun-chain-r8-expire-');
  try {
    const fx = makeChainFixture(t, 'expire');
    const oldAt = fx.at - 31 * 86400;
    const freshAt = fx.at - 10 * 86400;
    writeSeededChains(fx.chainFile, fx.at, [
      {
        topic: '旧话题', status: 'open',
        points: [{ at: oldAt, event: '旧事件', judgedBy: '整理者', entryRefs: [] }],
      },
      {
        topic: '新话题', status: 'open',
        points: [{ at: freshAt, event: '新事件', judgedBy: '整理者', entryRefs: [] }],
      },
      {
        topic: '已闭合话题', status: 'closed', closedAt: freshAt,
        points: [{ at: freshAt, event: '已落定事件', judgedBy: '整理者', entryRefs: [] }],
      },
    ]);
    const before = readJson(fx.chainFile);
    const oldId = chainIdOfTopic('旧话题');
    const freshChain = before.chains.find((chain) => chain.topic === '新话题');

    const reading = await runMemoryV2ExpectationStage({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, seg: fx.seg,
      pegs: [], block: null,
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.deepEqual(reading.topics, []);
    assert.deepEqual(reading.expired, [oldId]);
    assert.equal(reading.expiredWritten, true);
    assert.equal(reading.written, true);
    assert.equal(reading.calls, 0);

    const after = readJson(fx.chainFile);
    assert.equal(after.kind, 'expectation-chain-store');
    assert.equal(after.version, 'expectation-chain/v1');
    const oldChain = after.chains.find((chain) => chain.id === oldId);
    assert.equal(oldChain.status, 'abandoned');
    assert.equal(oldChain.abandonedAt, fx.at);
    const freshAfter = after.chains.find((chain) => chain.id === freshChain.id);
    assert.equal(freshAfter.status, 'open', '10 天有活动不废弃');
    const closedAfter = after.chains.find((chain) => chain.topic === '已闭合话题');
    assert.equal(closedAfter.status, 'closed', '闭合是定论不再过期');
    assert.equal(closedAfter.settledAt, null);
  } finally { t.cleanup(); }
});

test('R6/R7 坏链文件 fail-visible：不覆盖旧字节、不调模型、不抛', async () => {
  const t = tempRoot('xinyun-chain-bad-');
  try {
    const fx = makeChainFixture(t, 'bad');
    const badBytes = '{"kind":"expectation-chain-store","version":"expectation-chain/v1","chains":{bad\n';
    writeFileSync(fx.chainFile, badBytes, 'utf8');
    let calls = 0;
    const r6 = await runMemoryV2ExpectationStage({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, seg: fx.seg,
      pegs: fx.pegs, block: fx.block,
      expectationLlm: { async complete() { calls += 1; return NO_EVENT_REPLY; } },
    });
    assert.equal(r6.ok, false);
    assert.equal(r6.written, false);
    assert.equal(r6.calls, 0);
    assert.equal(calls, 0, '坏链在读盘即失败，不调模型');
    assert.equal(r6.gaps.some((gap) => /坏链原样保留|不覆盖/u.test(gap)), true, JSON.stringify(r6.gaps));
    assert.equal(readFileSync(fx.chainFile, 'utf8'), badBytes, '坏链原样保留');

    const r7 = runMemoryV2ExpectationSettleStage({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, chainIds: ['exp:whatever'],
    });
    assert.equal(r7.ok, false);
    assert.equal(r7.written, false);
    assert.deepEqual(r7.settled, []);
    assert.equal(r7.gaps.some((gap) => /坏链原样保留|不覆盖/u.test(gap)), true, JSON.stringify(r7.gaps));
    assert.equal(readFileSync(fx.chainFile, 'utf8'), badBytes, 'R7 失败不覆盖旧链');

    // 集成：坏链不阻断 tidy（tidy 照常落库/落边界；R6 gap 可见；belief 读坏链记 gap 不抛）。
    const tfx = makeTidyFixture(t, 'bad-tidy');
    const badChainFile = join(tfx.runtimeDir, 'expectation-chains.json');
    writeFileSync(badChainFile, badBytes, 'utf8');
    const tidy = await runMemoryV2Tidy({
      runtimeDir: tfx.runtimeDir, dataDir: realDataDir, nowMs: tfx.nowMs,
      askModel: async () => TIDY_REPLY,
    });
    assert.equal(tidy.ok, true, JSON.stringify(tidy));
    assert.equal(tidy.tidied, true, JSON.stringify(tidy));
    assert.equal(tidy.expectation.ok, false);
    assert.equal(tidy.expectation.written, false);
    assert.equal(tidy.gaps.some((gap) => /坏链原样保留|不覆盖/u.test(gap)), true);
    assert.ok(tidy.belief, 'belief 照常运行并记 gap');
    assert.equal(tidy.belief.ok, false);
    assert.equal(readFileSync(badChainFile, 'utf8'), badBytes, '坏链原样保留、不被 tidy/R6/R7 覆盖');
  } finally { t.cleanup(); }
});

test('R6 无 ctx / 模型不可用：记 gap 不伪造段点、不建链；tidy/belief 不受影响', async () => {
  const t = tempRoot('xinyun-chain-nomodel-');
  try {
    const fx = makeChainFixture(t, 'nomodel');
    const noCtx = await runMemoryV2ExpectationStage({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, seg: fx.seg,
      pegs: fx.pegs, block: fx.block,
    });
    assert.equal(noCtx.ok, false);
    assert.equal(noCtx.points, 0);
    assert.equal(noCtx.written, false);
    assert.equal(noCtx.calls, 0);
    assert.match(noCtx.gaps[0], /无宿主 ctx/u);
    assert.equal(existsSync(fx.chainFile), false, '不伪造链文件');

    const ctxNoModel = { get() { return null; } };
    const unavailable = await runMemoryV2ExpectationStage({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, seg: fx.seg,
      pegs: fx.pegs, block: fx.block, ctx: ctxNoModel,
    });
    assert.equal(unavailable.ok, false);
    assert.equal(unavailable.written, false);
    assert.match(unavailable.gaps[0], /模型不可用/u);
    assert.equal(existsSync(fx.chainFile), false);

    // 集成：tidy 成功但无模型 ⇒ reading.expectation gap 可见；tidy 仍 ok/tidied，belief 照常运行。
    const runtimeDir = join(t.dir, 'tidy-noctx', 'app', 'runtime');
    const paths = memoryV2Paths(runtimeDir);
    mkdirSync(join(paths.turnsDir), { recursive: true });
    writeJson(paths.snapshotPath, {
      schema: 'snapshot/1', at: 1790000000, turn: 3,
      character: {}, world: {}, gates: {}, gaps: [],
    });
    writeJson(join(runtimeDir, 'memory.json'), { schema: 'memory-library/v1', entries: [], atoms: [] });
    const t1 = SEC(2026, 12, 18, 2, 0);
    const t2 = SEC(2026, 12, 18, 2, 5);
    const t3 = SEC(2026, 12, 18, 2, 10);
    const t4 = SEC(2026, 12, 18, 6, 10);
    for (const [turn, at, user, speech] of [
      [1, t1, '我叫小明', '我记住了'],
      [2, t2, '今天去海边', '海风很轻'],
      [3, t3, '你还记得吗', '我记得'],
      [4, t4, '下午好', '下午好呀'],
    ]) {
      writeJson(join(paths.turnsDir, `${String(turn).padStart(4, '0')}.json`), {
        schema: 'xinyun-turn/v1', archiveId: 'arc-chain', sessionId: 'sess-1',
        messageId: `msg-${turn}`, txid: `tx-${turn}`, turn, at, user, her: [speech],
        stableHash: null, gaps: [],
      });
    }
    const tidy = await runMemoryV2Tidy({
      runtimeDir, dataDir: realDataDir, nowMs: t4 * 1000,
      askModel: async () => TIDY_REPLY,
    });
    assert.equal(tidy.ok, true, JSON.stringify(tidy));
    assert.equal(tidy.tidied, true);
    assert.equal(tidy.expectation.stage, 'R6');
    assert.equal(tidy.expectation.ok, false);
    assert.match(tidy.expectation.gaps[0], /无宿主 ctx/u);
    assert.equal(tidy.gaps.some((gap) => /无宿主 ctx/u.test(gap)), true);
    assert.equal(existsSync(join(runtimeDir, MEMORY_V2_EXPECTATION_CHAIN_FILE)), false);
    assert.ok(tidy.belief, 'belief 仍照常运行');
    assert.equal(tidy.belief.ok, true, JSON.stringify(tidy.belief));
    assert.equal(tidy.settled.stage, 'R7');
    assert.equal(tidy.settled.ok, true);
    assert.equal(tidy.settled.written, false);
  } finally { t.cleanup(); }
});

function makeTidyFixture(t, name) {
  const runtimeDir = join(t.dir, name, 'app', 'runtime');
  mkdirSync(join(runtimeDir, 'turns'), { recursive: true });
  const paths = memoryV2Paths(runtimeDir);
  writeJson(paths.snapshotPath, {
    schema: 'snapshot/1', at: 1790000000, turn: 3,
    character: { emotion: { emo_joy: 0.5 } }, world: {}, gates: {}, gaps: [],
  });
  writeJson(join(runtimeDir, 'memory.json'), {
    schema: 'memory-library/v1',
    entries: [{ id: 'mem-keep', text: '旧记忆原样', at: 1790000000, lastAt: 1790000000 }],
    atoms: [],
  });
  const expectationsText = `${JSON.stringify({
    schema: 'expectation-window/v1', kind: 'expectation-window', version: 'expectation-window/v1',
    records: [], stats: { keep: true },
  }, null, 2)}\n`;
  writeFileSync(join(runtimeDir, 'expectations.json'), expectationsText, 'utf8');
  const t1 = SEC(2026, 12, 18, 2, 0);
  const t2 = SEC(2026, 12, 18, 2, 5);
  const t3 = SEC(2026, 12, 18, 2, 10);
  const t4 = SEC(2026, 12, 18, 6, 10);
  for (const [turn, at, user, speech] of [
    [1, t1, '我叫小明', '我记住了'],
    [2, t2, '今天去海边', '海风很轻'],
    [3, t3, '你还记得吗', '我记得'],
    [4, t4, '下午好', '下午好呀'],
  ]) {
    writeJson(join(paths.turnsDir, `${String(turn).padStart(4, '0')}.json`), {
      schema: 'xinyun-turn/v1', archiveId: 'arc-chain', sessionId: 'sess-1',
      messageId: `msg-${turn}`, txid: `tx-${turn}`, turn, at, user, her: [speech],
      stableHash: null, gaps: [],
    });
  }
  const closingKey = daypartKeyOf(t3).key;
  return { runtimeDir, paths, closingKey, nowMs: t4 * 1000, t4 };
}

test('R7 闭合链结账：tidy→R6→belief 产出 settleChainIds→回写 settledAt，不碰 expectations.json/memory.json', async () => {
  const t = tempRoot('xinyun-chain-r7-settle-');
  try {
    const fx = makeTidyFixture(t, 'settle');
    const ref = `raw#${fx.closingKey}#1`;
    // 预置索引信号（recallCount 1）＋挂桩：pack 保留信号，R3 补桩，信念门真实过门。
    writeJson(fx.paths.memoryIndexFile, {
      kind: 'memory-index',
      version: 'memory-index/v1',
      entries: [{
        ref, pegs: [], emotion: 0, marks: [], recallCount: 1, chainRefs: [],
      }],
    });
    const topic = '闭合的期待话题';
    const closedAt = fx.t4 - 3600;
    writeSeededChains(fx.paths.runtimeDir + '/expectation-chains.json', closedAt, [{
      topic,
      status: 'closed',
      closedAt,
      settledAt: null,
      points: [{ at: closedAt, event: '他兑现了那件事', judgedBy: '整理者', entryRefs: [ref] }],
    }]);
    const chainId = chainIdOfTopic(topic);
    const memoryBefore = readFileSync(join(fx.runtimeDir, 'memory.json'));
    const expectationsBefore = readFileSync(join(fx.runtimeDir, 'expectations.json'), 'utf8');

    const reading = await runMemoryV2Tidy({
      runtimeDir: fx.runtimeDir,
      dataDir: realDataDir,
      nowMs: fx.nowMs,
      askModel: async () => TIDY_REPLY,
      expectationLlm: { async complete() { return NO_EVENT_REPLY; } },
      beliefLlm: { async complete(request) { return reflectionReply(request, ref); } },
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.tidied, true, JSON.stringify(reading));
    assert.equal(reading.pegs.ok, true, JSON.stringify(reading.pegs));
    assert.equal(reading.expectation.ok, true, JSON.stringify(reading.expectation));
    assert.equal(reading.expectation.points, 0);
    assert.equal(reading.expectation.written, false);
    assert.equal(reading.belief.ok, true, JSON.stringify(reading.belief));
    assert.equal(reading.belief.calls, 2, '信念反思两次阅读：先观察、再决定');
    assert.deepEqual(reading.belief.settleChainIds, [chainId]);
    assert.equal(reading.settled.stage, 'R7');
    assert.equal(reading.settled.ok, true, JSON.stringify(reading.settled));
    assert.deepEqual(reading.settled.settled, [chainId]);
    assert.equal(reading.settled.written, true);
    assert.deepEqual(reading.settled.gaps, []);
    assert.deepEqual(reading.gaps, []);

    const chains = readJson(join(fx.runtimeDir, 'expectation-chains.json'));
    assert.equal(chains.chains.length, 1);
    const settledChain = chains.chains[0];
    assert.equal(settledChain.id, chainId);
    assert.equal(settledChain.status, 'closed');
    assert.equal(settledChain.closedAt, closedAt);
    assert.equal(settledChain.settledAt, fx.t4, '结账时刻＝本段 tidy at（epoch 秒）');
    assert.equal(settledChain.points[0].event, '他兑现了那件事');
    assert.equal(readFileSync(join(fx.runtimeDir, 'memory.json')).equals(memoryBefore), true, 'memory.json 不被触碰');
    assert.equal(readFileSync(join(fx.runtimeDir, 'expectations.json'), 'utf8'), expectationsBefore,
      'expectation-window 台账保持独立、不被改写');
    assert.equal(existsSync(join(fx.runtimeDir, 'beliefs.json')), true);
  } finally { t.cleanup(); }
});

test('R7 跳过/失败边界：open 链不结账不写盘；缺参数 fail-visible 且旧链保留', async () => {
  const t = tempRoot('xinyun-chain-r7-skip-');
  try {
    const fx = makeChainFixture(t, 'skip');
    const openAt = fx.at - 100;
    writeSeededChains(fx.chainFile, openAt, [{
      topic: '还没闭合', status: 'open',
      points: [{ at: openAt, event: '待定事件', judgedBy: '整理者', entryRefs: [] }],
    }]);
    const openId = chainIdOfTopic('还没闭合');
    const bytesBefore = readFileSync(fx.chainFile, 'utf8');
    const skipped = runMemoryV2ExpectationSettleStage({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, chainIds: [openId],
    });
    assert.equal(skipped.ok, true, JSON.stringify(skipped));
    assert.deepEqual(skipped.settled, []);
    assert.deepEqual(skipped.skipped, [openId]);
    assert.equal(skipped.written, false);
    assert.equal(readFileSync(fx.chainFile, 'utf8'), bytesBefore, '无结账不写盘');

    // 缺参数件：gap 可见、不抛、不覆盖旧链。
    const emptyDataDir = join(t.dir, 'no-params');
    mkdirSync(emptyDataDir, { recursive: true });
    const noParams = runMemoryV2ExpectationSettleStage({
      runtimeDir: fx.runtimeDir, dataDir: emptyDataDir, at: fx.at, chainIds: [openId],
    });
    assert.equal(noParams.ok, false);
    assert.equal(noParams.written, false);
    assert.equal(noParams.gaps.some((gap) => /参数件/u.test(gap)), true, JSON.stringify(noParams.gaps));
    assert.equal(readFileSync(fx.chainFile, 'utf8'), bytesBefore);
  } finally { t.cleanup(); }
});

test('显式 runtimeDir 路径不落 cwd：chdir 到空目录跑 R6，链只落显式 runtimeDir', async () => {
  const t = tempRoot('xinyun-chain-cwd-');
  const originalCwd = process.cwd();
  try {
    const fx = makeChainFixture(t, 'cwd');
    const emptyCwd = join(t.dir, 'cwd-empty');
    mkdirSync(emptyCwd, { recursive: true });
    process.chdir(emptyCwd);
    const reading = await runMemoryV2ExpectationStage({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, seg: fx.seg,
      pegs: fx.pegs, block: fx.block,
      expectationLlm: {
        async complete() {
          return JSON.stringify({
            points: [{ event: '显式路径下建链', refs: [fx.ref] }],
            closes: false,
            why: '一件事件',
          });
        },
      },
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.written, true);
    assert.deepEqual(readdirSync(emptyCwd), [], 'cwd 不落任何文件');
    assert.equal(existsSync(fx.chainFile), true, '链落显式 runtimeDir');
    assert.equal(readJson(fx.chainFile).chains[0].points[0].event, '显式路径下建链');
  } finally {
    process.chdir(originalCwd);
    t.cleanup();
  }
});
