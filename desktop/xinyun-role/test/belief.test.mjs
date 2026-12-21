import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempRoot, dataDir as realDataDir } from './_fixtures.mjs';
import { memoryV2BeliefPaths, runBeliefRound, createBeliefLlmOfPort } from '../lib/belief.js';
import { memoryV2Paths, runMemoryV2Tidy as runMemoryV2TidyRaw } from '../lib/memory-v2.js';
import { mirrorRowsOfTurns } from './_mirror-fixtures.mjs';
import { buildChainOf } from '../../../app/dist/core/memory/blockchain.js';
import { writeTopicStore } from '../../../app/dist/adapters/topic-store-file.js';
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

function makeDataDir(t, name = 'data', { motifs = true, params = true } = {}) {
  const dir = join(t.dir, name);
  mkdirSync(dir, { recursive: true });
  if (params) copyFileSync(join(realDataDir, 'belief-params.json'), join(dir, 'belief-params.json'));
  if (motifs) copyFileSync(join(realDataDir, 'motifs.json'), join(dir, 'motifs.json'));
  return dir;
}

/** 构造一份最小合法 fixture：块链（一条 ref 在 F01 桩上）＋ memory-index（挂桩＋回忆跨档信号）。 */
function makeBeliefFixture(t, name, options = {}) {
  const runtimeDir = join(t.dir, name, 'app', 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  const dataDir = options.dataDir ?? makeDataDir(t, `${name}-data`);
  const at = SEC(2026, 12, 18, 2, 0);
  const seg = daypartKeyOf(at).key;
  const ref = `raw#${seg}#1`;
  const chain = buildChainOf([{
    seg,
    entries: [{
      ref,
      at,
      text: '用户：我叫小明',
      tokens: ['小明'],
    }],
  }]);
  const storeFile = join(runtimeDir, 'topic-store.json');
  writeTopicStore(storeFile, {
    pegs: [],
    unpegged: { items: [], expireAt: at },
    tooGenericPool: { items: [] },
    rawRecords: [],
    blocks: chain,
  });
  const indexFile = join(runtimeDir, 'memory-index.json');
  writeJson(indexFile, {
    kind: 'memory-index',
    version: 'memory-index/v1',
    entries: [{
      ref,
      pegs: options.pegs ?? ['F01-P1'],
      emotion: options.emotion ?? 0,
      marks: options.marks ?? [],
      recallCount: options.recallCount ?? 1,
      chainRefs: [],
    }],
  });
  const paths = memoryV2BeliefPaths(runtimeDir, dataDir);
  return { runtimeDir, dataDir, at, seg, ref, storeFile, indexFile, paths };
}

function createReplyFor(ref) {
  return JSON.stringify({
    action: 'create',
    text: '我是会记住别人名字的人',
    refs: [ref],
    why: '条目里读到稳定结论',
  });
}

function reflectionReply(request, ref) {
  return request.system.includes('第一次阅读')
    ? JSON.stringify({
      enough: true, notes: '看见稳定的自我结论', patterns: ['会记住别人名字'],
      candidates: [{ text: '我是会记住别人名字的人', refs: [ref], why: '跨条目稳定出现' }],
    })
    : JSON.stringify({
      abstain: false, why: '两条独立阅读都指向同一结论',
      add: [{ text: '我是会记住别人名字的人', refs: [ref], counters: [], why: '跨条目稳定出现' }],
      revise: [], ascend: [], tension: [], resolve: [],
    });
}

function replaceReplyFor(ref) {
  return JSON.stringify({
    action: 'replace',
    text: '我记住了他的名字',
    refs: [ref],
    why: '新条目与旧结论矛盾',
  });
}

test('belief 薄适配：显式路径、真实 gate 过门 ⇒ 原 runBeliefRound 写 beliefs.json 与读数；再次跨档 ⇒ 替换留痕', async () => {
  const t = tempRoot('xinyun-belief-create-');
  try {
    const fx = makeBeliefFixture(t, 'create');
    const calls = [];
    const llm = {
      async complete(request) {
        calls.push(request);
        return createReplyFor(fx.ref);
      },
    };

    const first = await runBeliefRound({
      runtimeDir: fx.runtimeDir,
      dataDir: fx.dataDir,
      at: fx.at,
      llm,
    });
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(first.pegs, 1);
    assert.equal(first.possible.length, 1);
    assert.equal(first.possible[0].peg, 'F01-P1');
    assert.equal(first.possible[0].reasons.includes('recall-tier-crossed'), true);
    assert.equal(first.calls, 1);
    assert.deepEqual(first.created, ['F01-P1']);
    assert.deepEqual(first.replaced, []);
    assert.deepEqual(first.kept, []);
    assert.deepEqual(first.errors, []);
    assert.equal(first.written, true);
    assert.equal(calls.length, 1);
    assert.equal(first.storeFile, join(fx.runtimeDir, 'beliefs.json'));
    assert.equal(first.readingsFile, join(fx.runtimeDir, 'readings', 'beliefs.jsonl'));
    assert.equal(existsSync(first.storeFile), true);

    const store = readJson(first.storeFile);
    assert.equal(store.kind, 'belief-store');
    assert.equal(store.version, 'belief-store/v1');
    assert.equal(store.beliefs.length, 1);
    assert.equal(store.beliefs[0].peg, 'F01-P1');
    assert.equal(store.beliefs[0].face, 'F01', '面由显式 <dataDir>/motifs.json 桩表反查');
    assert.equal(store.beliefs[0].text, '我是会记住别人名字的人');
    assert.equal(store.beliefs[0].replacedBy, null);
    assert.deepEqual(store.beliefs[0].supports, [fx.ref]);
    assert.equal(store.memos.length, 1);
    assert.equal(store.memos[0].pegId, 'F01-P1');

    const readings = readFileSync(first.readingsFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    assert.equal(readings.length, 1);
    assert.equal(readings[0].step, 'belief-round');
    assert.equal(readings[0].calls, 1);
    assert.equal(readings[0].written, true);
    assert.equal(readings[0].beliefs, 1);

    // 第二次：回忆次数 1 → 3（跨档）⇒ 再过门 ⇒ 模型给 replace ⇒ 旧信念留痕不删。
    const index = readJson(fx.indexFile);
    index.entries[0].recallCount = 3;
    writeJson(fx.indexFile, index);
    const calls2 = [];
    const llm2 = {
      async complete(request) {
        calls2.push(request);
        return replaceReplyFor(fx.ref);
      },
    };
    const second = await runBeliefRound({
      runtimeDir: fx.runtimeDir,
      dataDir: fx.dataDir,
      at: fx.at + 3600,
      llm: llm2,
    });
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(second.calls, 1);
    assert.deepEqual(second.created, []);
    assert.equal(second.replaced.length, 1);
    assert.equal(second.replaced[0].peg, 'F01-P1');
    assert.equal(second.replaced[0].replacedId, store.beliefs[0].id);
    assert.equal(calls2.length, 1);

    const after = readJson(first.storeFile);
    assert.equal(after.beliefs.length, 2, '替换留痕：新旧两条都在，历史不删');
    const oldBelief = after.beliefs.find((item) => item.id === store.beliefs[0].id);
    const newBelief = after.beliefs.find((item) => item.id !== store.beliefs[0].id);
    assert.equal(oldBelief.replacedBy, newBelief.id);
    assert.equal(newBelief.replacedBy, null);
    assert.equal(newBelief.text, '我记住了他的名字');
    assert.deepEqual(after.beliefs.filter((item) => item.replacedBy === null).map((item) => item.id), [newBelief.id]);

    const lines = readFileSync(first.readingsFile, 'utf8').trim().split('\n');
    assert.equal(lines.length, 2, '每次回合追加一行读数');
  } finally { t.cleanup(); }
});

test('belief 无信号 calls=0：不调模型、不写 beliefs.json（读数仍按原口径 append written:false）', async () => {
  const t = tempRoot('xinyun-belief-nosignal-');
  try {
    const fx = makeBeliefFixture(t, 'nosignal', { recallCount: 0 });
    let calls = 0;
    const llm = { async complete() { calls += 1; throw new Error('不应调用模型'); } };
    const reading = await runBeliefRound({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, llm });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.pegs, 1);
    assert.equal(reading.possible.length, 0);
    assert.equal(reading.calls, 0);
    assert.deepEqual(reading.created, []);
    assert.deepEqual(reading.replaced, []);
    assert.deepEqual(reading.kept, []);
    assert.deepEqual(reading.errors, []);
    assert.equal(reading.written, false);
    assert.equal(calls, 0);
    assert.equal(existsSync(join(fx.runtimeDir, 'beliefs.json')), false, '无信号不写 beliefs.json');
    const lines = readFileSync(reading.readingsFile, 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    assert.equal(JSON.parse(lines[0]).calls, 0);
    assert.equal(JSON.parse(lines[0]).written, false);
  } finally { t.cleanup(); }
});

test('belief 同档案串行：并发两次只过门一次，后一次等前一次落库后读新备忘（不再调模型）', async () => {
  const t = tempRoot('xinyun-belief-serial-');
  try {
    const fx = makeBeliefFixture(t, 'serial');
    let calls = 0;
    const llm = {
      async complete() {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 30));
        return createReplyFor(fx.ref);
      },
    };
    const [first, second] = await Promise.all([
      runBeliefRound({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, llm }),
      runBeliefRound({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, llm }),
    ]);
    assert.equal(calls, 1, '串行后第二次读到第一次写的备忘 ⇒ 无信号不再调模型');
    assert.equal(first.calls, 1);
    assert.deepEqual(first.created, ['F01-P1']);
    assert.equal(second.calls, 0);
    assert.equal(second.possible.length, 0);
    assert.equal(readJson(join(fx.runtimeDir, 'beliefs.json')).beliefs.length, 1);
  } finally { t.cleanup(); }
});

test('belief 失败不覆盖旧 beliefs.json：缺参数件/缺桩表/坏 beliefs/模型失败都 fail-visible 记 gap', async () => {
  const t = tempRoot('xinyun-belief-fail-');
  try {
    const oldBeliefs = `${JSON.stringify({
      kind: 'belief-store',
      version: 'belief-store/v1',
      beliefs: [],
      memos: [],
    }, null, 2)}\n`;
    const seedOld = (runtimeDir) => {
      const file = join(runtimeDir, 'beliefs.json');
      writeFileSync(file, oldBeliefs, 'utf8');
      return file;
    };

    // ① 缺参数件：记 gap、不调模型、旧 beliefs.json 原字节保留。
    const missingParams = makeBeliefFixture(t, 'missing-params', {
      dataDir: makeDataDir(t, 'data-missing-params', { params: false, motifs: true }),
    });
    const oldFile1 = seedOld(missingParams.runtimeDir);
    let calls = 0;
    const failLlm = { async complete() { calls += 1; throw new Error('不应调用模型'); } };
    const noParams = await runBeliefRound({
      runtimeDir: missingParams.runtimeDir, dataDir: missingParams.dataDir, at: missingParams.at, llm: failLlm,
    });
    assert.equal(noParams.ok, false);
    assert.equal(noParams.calls, 0);
    assert.equal(noParams.gaps.some((gap) => /读取信念参数件失败/u.test(gap)), true);
    assert.equal(readFileSync(oldFile1, 'utf8'), oldBeliefs);
    assert.equal(calls, 0);

    // ② 缺桩表（显式 dataDir；cwd 有真 motifs.json 也不得偷偷回退）。
    const missingMotifs = makeBeliefFixture(t, 'missing-motifs', {
      dataDir: makeDataDir(t, 'data-missing-motifs', { params: true, motifs: false }),
    });
    const oldFile2 = seedOld(missingMotifs.runtimeDir);
    const noMotifs = await runBeliefRound({
      runtimeDir: missingMotifs.runtimeDir, dataDir: missingMotifs.dataDir, at: missingMotifs.at, llm: failLlm,
    });
    assert.equal(noMotifs.ok, false);
    assert.equal(noMotifs.calls, 0);
    assert.equal(noMotifs.gaps.some((gap) => /读取桩表失败/u.test(gap)), true);
    assert.equal(readFileSync(oldFile2, 'utf8'), oldBeliefs);
    assert.equal(calls, 0);

    // ③ 坏 beliefs.json：读库抛、不进回合、不覆盖旧文件。
    const badBeliefs = makeBeliefFixture(t, 'bad-store');
    const badFile = join(badBeliefs.runtimeDir, 'beliefs.json');
    writeFileSync(badFile, '{"kind":"not-belief-store"}\n', 'utf8');
    const badBytes = readFileSync(badFile, 'utf8');
    const broken = await runBeliefRound({
      runtimeDir: badBeliefs.runtimeDir, dataDir: badBeliefs.dataDir, at: badBeliefs.at, llm: failLlm,
    });
    assert.equal(broken.ok, false);
    assert.equal(broken.calls, 0);
    assert.equal(broken.gaps.some((gap) => /读取信念库失败/u.test(gap)), true);
    assert.equal(readFileSync(badFile, 'utf8'), badBytes);
    assert.equal(calls, 0);

    // ④ 模型失败：过门 ⇒ 调一次（失败即返回，不重试），errors/gaps 可见，旧 beliefs.json 不覆盖。
    const modelFail = makeBeliefFixture(t, 'model-fail');
    const oldFile4 = seedOld(modelFail.runtimeDir);
    const errLlm = { async complete() { calls += 1; throw new Error('模型超时'); } };
    const failed = await runBeliefRound({
      runtimeDir: modelFail.runtimeDir, dataDir: modelFail.dataDir, at: modelFail.at, llm: errLlm,
    });
    assert.equal(failed.ok, false);
    assert.equal(failed.calls, 1);
    assert.equal(calls, 1);
    assert.equal(failed.errors.length, 1);
    assert.match(failed.errors[0], /模型超时/u);
    assert.equal(failed.gaps.length, 1);
    assert.equal(failed.written, false);
    assert.equal(readFileSync(oldFile4, 'utf8'), oldBeliefs, '模型失败不得覆盖旧 beliefs.json');
  } finally { t.cleanup(); }
});

test('belief 缺索引/话题库/链文件按原口径空库/空数组；无 ctx 记 gap 不调用', async () => {
  const t = tempRoot('xinyun-belief-empty-');
  try {
    const runtimeDir = join(t.dir, 'empty', 'app', 'runtime');
    mkdirSync(runtimeDir, { recursive: true });
    const dataDir = makeDataDir(t, 'empty-data');
    const at = SEC(2026, 12, 18, 2, 0);
    // 三个输入文件都不存在 ⇒ 空索引/空块链/空链 ⇒ 无桩 ⇒ calls 0，不报错。
    const empty = await runBeliefRound({ runtimeDir, dataDir, at, llm: { async complete() { throw new Error('不应调用'); } } });
    assert.equal(empty.ok, true, JSON.stringify(empty));
    assert.equal(empty.pegs, 0);
    assert.equal(empty.calls, 0);
    assert.equal(existsSync(join(runtimeDir, 'beliefs.json')), false);
    assert.equal(existsSync(join(runtimeDir, 'expectation-chains.json')), false, '只读链，不建链文件');

    // 有桩有信号但无 ctx ⇒ 记 gap、calls 0、不写 beliefs.json。
    const fx = makeBeliefFixture(t, 'noctx');
    const noCtx = await runBeliefRound({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, ctx: null });
    assert.equal(noCtx.ok, false);
    assert.equal(noCtx.calls, 0);
    assert.match(noCtx.gaps[0], /无宿主 ctx/u);
    assert.equal(existsSync(join(fx.runtimeDir, 'beliefs.json')), false);

    // ctx 在但模型不可用（无 selection）⇒ 记 gap、不调用 speech、不写 beliefs.json。
    const ctxNoModel = { get() { return null; } };
    const unavailable = await runBeliefRound({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, ctx: ctxNoModel,
    });
    assert.equal(unavailable.ok, false);
    assert.equal(unavailable.calls, 0);
    assert.match(unavailable.gaps[0], /模型不可用/u);
    assert.equal(existsSync(join(fx.runtimeDir, 'beliefs.json')), false);
  } finally { t.cleanup(); }
});

test('belief 模型口：createDshLlmPort(ctx).speech 适配成 Llm.complete（system/messages 映射、不建会话）', async () => {
  const t = tempRoot('xinyun-belief-ctx-');
  try {
    const fx = makeBeliefFixture(t, 'ctx');
    const calls = [];
    const ctx = {
      get(name) {
        if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'fake-p', model: 'fake-m' }) };
        if (name === 'llm') {
          return {
            async resolveModelInfo(provider, model) {
              return { id: model, provider };
            },
            stream(options) {
              calls.push(options);
              return (async function* () {
                yield { type: 'text-delta', text: createReplyFor(fx.ref) };
                yield { type: 'finish', reason: { kind: 'stop' } };
              })();
            },
          };
        }
        return null;
      },
    };
    const reading = await runBeliefRound({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, ctx,
      deadline: { __kind: 'timestamp', epochSeconds: Math.floor(Date.now() / 1000) + 60 },
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.calls, 1);
    assert.deepEqual(reading.created, ['F01-P1']);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].provider, 'fake-p');
    assert.equal(calls[0].model, 'fake-m');
    assert.equal(calls[0].system.includes('信念提炼'), true);
    assert.equal(typeof calls[0].sessionId, 'undefined', '不建会话');
    assert.equal(readJson(join(fx.runtimeDir, 'beliefs.json')).beliefs.length, 1);

    // 适配器本身可直接复用（纯映射）。
    const mapped = createBeliefLlmOfPort({
      async speech(args) {
        assert.equal(args.stableSystem, 'sys');
        assert.equal(args.userMessage, 'a\n\nb');
        return 'ok-text';
      },
    });
    const text = await mapped.complete({
      system: 'sys',
      messages: [{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }],
      deadline: { __kind: 'timestamp', epochSeconds: fx.at + 60 },
    });
    assert.equal(text, 'ok-text');
  } finally { t.cleanup(); }
});

test('belief 显式路径不落 cwd：chdir 到空目录后调用，只有 runtimeDir 下生成 beliefs/readings', async () => {
  const t = tempRoot('xinyun-belief-cwd-');
  const originalCwd = process.cwd();
  try {
    const fx = makeBeliefFixture(t, 'cwd');
    const emptyCwd = join(t.dir, 'cwd-empty');
    mkdirSync(emptyCwd, { recursive: true });
    process.chdir(emptyCwd);
    const reading = await runBeliefRound({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at,
      llm: { async complete() { return createReplyFor(fx.ref); } },
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.deepEqual(readdirSync(emptyCwd), [], 'cwd 不落任何文件');
    assert.equal(existsSync(join(fx.runtimeDir, 'beliefs.json')), true);
    assert.equal(existsSync(join(fx.runtimeDir, 'readings', 'beliefs.jsonl')), true);
  } finally {
    process.chdir(originalCwd);
    t.cleanup();
  }
});

function makeTidyFixture(t, name) {
  const runtimeDir = join(t.dir, name, 'app', 'runtime');
  mkdirSync(join(runtimeDir, 'turns'), { recursive: true });
  const paths = memoryV2Paths(runtimeDir);
  writeJson(paths.snapshotPath, {
    schema: 'snapshot/1', at: 1790000000, turn: 3,
    character: { emotion: { emo_joy: 0.5 } }, world: {}, gates: {}, gaps: [],
  });
  writeJson(join(runtimeDir, 'memory.json'), { schema: 'memory-library/v1', entries: [], atoms: [] });
  const t1 = SEC(2026, 12, 18, 2, 0);
  const t2 = SEC(2026, 12, 18, 2, 5);
  const t3 = SEC(2026, 12, 18, 2, 10);
  const t4 = SEC(2026, 12, 18, 6, 10);
  const turns = [
    [1, t1, '我叫小明', '我记住了'],
    [2, t2, '今天去海边', '海风很轻'],
    [3, t3, '你还记得吗', '我记得'],
    [4, t4, '下午好', '下午好呀'],
  ];
  for (const [turn, at, user, speech] of turns) {
    writeJson(join(paths.turnsDir, `${String(turn).padStart(4, '0')}.json`), {
      schema: 'xinyun-turn/v1', archiveId: 'arc-belief', sessionId: 'sess-1',
      messageId: `msg-${turn}`, txid: `tx-${turn}`, turn, at, user, her: [speech],
      stableHash: null, gaps: [],
    });
  }
  const closingKey = daypartKeyOf(t3).key;
  return { runtimeDir, paths, closingKey, nowMs: t4 * 1000, t1, t3, t4 };
}

const TIDY_REPLY = JSON.stringify({
  summaries: [{
    summary: '', sentences: [1, 2], face: 'F01', peg: 'F01-P1', ties: 0, also: '', why: '落在该桩定义范围',
  }],
});
const NO_EVENT_REPLY = JSON.stringify({ points: [], closes: false, why: '这一段没有事件' });

test('runMemoryV2Tidy 成功 tidied ⇒ 跑一次信念回合、reading.belief 可见、tidy 结果不受影响', async () => {
  const t = tempRoot('xinyun-belief-tidy-');
  try {
    const fx = makeTidyFixture(t, 'tidy-ok');
    // 预先在 memory-index 挂桩＋回忆跨档信号（pack 写入 chainRefs 时保留 pegs/recallCount）。
    const ref = `raw#${fx.closingKey}#1`;
    writeJson(fx.paths.memoryIndexFile, {
      kind: 'memory-index',
      version: 'memory-index/v1',
      entries: [{
        ref, pegs: ['F01-P1'], emotion: 0, marks: [], recallCount: 1, chainRefs: [],
      }],
    });
    const beliefCalls = [];
    const reading = await runMemoryV2Tidy({
      runtimeDir: fx.runtimeDir,
      dataDir: realDataDir,
      nowMs: fx.nowMs,
      askModel: async () => TIDY_REPLY,
      expectationLlm: { async complete() { return NO_EVENT_REPLY; } },
      beliefLlm: { async complete(request) { beliefCalls.push(request); return reflectionReply(request, ref); } },
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.tidied, true, JSON.stringify(reading));
    assert.equal(reading.modelCalls, 1, 'tidy 自身调用计数不受信念回合影响');
    assert.equal(reading.closingDaypartKey, fx.closingKey);
    assert.deepEqual(reading.gaps, []);
    assert.ok(reading.belief, 'reading.belief 应可见');
    assert.equal(reading.belief.ok, true, JSON.stringify(reading.belief));
    assert.equal(reading.belief.calls, 2);
    assert.deepEqual(reading.belief.created, ['F01-P1']);
    assert.equal(beliefCalls.length, 2);
    assert.equal(beliefCalls[0].system.includes('第一次阅读'), true);
    assert.equal(beliefCalls[1].system.includes('第二次阅读'), true);
    assert.equal(readJson(fx.paths.snapshotPath).character.lastTidyAt.daypartKey, fx.closingKey);
    const beliefs = readJson(join(fx.runtimeDir, 'beliefs.json'));
    assert.equal(beliefs.beliefs.length, 1);
    assert.equal(beliefs.beliefs[0].peg, 'F01-P1');
    assert.equal(existsSync(join(fx.runtimeDir, 'expectation-chains.json')), false, '不写期待链文件');
    assert.equal(readJson(join(fx.runtimeDir, 'memory.json')).schema, 'memory-library/v1');
  } finally { t.cleanup(); }
});

test('runMemoryV2Tidy 后信念失败不阻断 tidy/提交：reading.belief/gaps 可见，旧 beliefs.json 保留，tidy 结果照旧', async () => {
  const t = tempRoot('xinyun-belief-tidy-fail-');
  try {
    const fx = makeTidyFixture(t, 'tidy-fail');
    const ref = `raw#${fx.closingKey}#1`;
    writeJson(fx.paths.memoryIndexFile, {
      kind: 'memory-index',
      version: 'memory-index/v1',
      entries: [{
        ref, pegs: ['F01-P1'], emotion: 0, marks: [], recallCount: 1, chainRefs: [],
      }],
    });
    const oldBeliefs = `${JSON.stringify({
      kind: 'belief-store', version: 'belief-store/v1', beliefs: [], memos: [],
    }, null, 2)}\n`;
    const oldFile = join(fx.runtimeDir, 'beliefs.json');
    writeFileSync(oldFile, oldBeliefs, 'utf8');

    const reading = await runMemoryV2Tidy({
      runtimeDir: fx.runtimeDir,
      dataDir: realDataDir,
      nowMs: fx.nowMs,
      askModel: async () => TIDY_REPLY,
      expectationLlm: { async complete() { return NO_EVENT_REPLY; } },
      beliefLlm: { async complete() { throw new Error('信念模型挂了'); } },
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.tidied, true);
    assert.equal(reading.modelCalls, 1);
    assert.ok(reading.belief, 'reading.belief 应可见');
    assert.equal(reading.belief.ok, false);
    assert.equal(reading.belief.calls, 1);
    assert.equal(reading.belief.errors.some((item) => /信念模型挂了/u.test(item)), true);
    assert.equal(reading.gaps.some((gap) => /信念模型挂了/u.test(gap)), true);
    assert.equal(readFileSync(oldFile, 'utf8'), oldBeliefs, '旧 beliefs.json 不被覆盖');
    assert.equal(existsSync(fx.paths.topicStoreFile), true, 'tidy 照常落话题库');
    assert.equal(readJson(fx.paths.snapshotPath).character.lastTidyAt.daypartKey, fx.closingKey, '边界标记照常落');
    assert.equal(readJson(fx.paths.topicStoreFile).blocks.length > 0, true);

    // 无 ctx 时 tidy 仍成功，信念缺口进入 reading.belief/gaps（不阻断、不抛）。
    const fx2 = makeTidyFixture(t, 'tidy-noctx');
    const reading2 = await runMemoryV2Tidy({
      runtimeDir: fx2.runtimeDir,
      dataDir: realDataDir,
      nowMs: fx2.nowMs,
      askModel: async () => TIDY_REPLY,
      expectationLlm: { async complete() { return NO_EVENT_REPLY; } },
    });
    assert.equal(reading2.ok, true, JSON.stringify(reading2));
    assert.equal(reading2.tidied, true);
    assert.equal(reading2.belief.ok, true, '无挂桩信号 ⇒ 无信号 calls=0 不报错');
    assert.equal(reading2.belief.calls, 0);
    assert.deepEqual(reading2.gaps, []);
  } finally { t.cleanup(); }
});

