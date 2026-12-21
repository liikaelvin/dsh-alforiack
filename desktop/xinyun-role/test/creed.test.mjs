import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempRoot, dataDir as realDataDir, PROFILE_AXES, makeStore } from './_fixtures.mjs';
import { createBackgroundService } from '../lib/background-service.js';
import {
  CREED_PENDING_SCHEMA,
  creedPaths,
  readCreedPending,
  registerCreedPending,
  buildCreedPendingPlanFromSnapshot,
  runCreedTick,
} from '../lib/creed.js';
import { memoryV2Paths, runMemoryV2Tidy as runMemoryV2TidyRaw } from '../lib/memory-v2.js';
import { mirrorRowsOfTurns } from './_mirror-fixtures.mjs';
import { buildPromptBlocksFromRuntime } from '../lib/speech-prompt-core.js';
import { writeTopicStore, readTopicStore } from '../../../app/dist/adapters/topic-store-file.js';
import { entryIdOf } from '../../../app/dist/core/memory/topic-store.js';
import { daypartKeyOf } from '../../../app/dist/core/subconscious/daypart.js';
import { loadMemoryV2Data } from '../lib/memory-v2.js';

const runMemoryV2Tidy = (input = {}) => {
  const mirrorRows = Array.isArray(input.mirrorRows)
    ? input.mirrorRows
    : (typeof input.runtimeDir === 'string' && input.runtimeDir !== '' ? mirrorRowsOfTurns(input.runtimeDir) : undefined);
  return runMemoryV2TidyRaw({ ...input, ...(mirrorRows === undefined ? {} : { mirrorRows }) });
};

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const SEC = (y, m, d, h, min = 0) => Date.UTC(y, m - 1, d, h, min, 0) / 1000;

const PEG = 'F02-P1';
const CLAIM = '她答应过的事总会等到';
const NO_EVENT_REPLY = JSON.stringify({ points: [], closes: false, why: '这一段没有事件' });
const TIDY_REPLY = JSON.stringify({
  summaries: [{
    summary: '', sentences: [1, 2], face: 'F01', peg: 'F01-P1', ties: 0, also: '', why: '落在该桩定义范围',
  }],
});
const beliefCreateReply = (ref) => JSON.stringify({
  action: 'create', text: '我是会记住别人名字的人', refs: [ref], why: '条目里读到稳定结论',
});

const INIT_PARAMS = Object.freeze({
  version: 'init-params/v1',
  at: 1789999999,
  classId: 'RLRLRLRL',
  axes: Object.freeze({ ...PROFILE_AXES }),
  axisValues: Object.freeze({ ...PROFILE_AXES }),
  personaAxes: Object.freeze({ P1: 0.55, P2: 0.45, P3: 0.65, P4: 0.3, P5: 0.75, P6: 0.35, P7: 0.6 }),
  resting: Object.freeze({ emo_joy: 0.5 }),
  affectionBase: Object.freeze({
    aff_intimacy: 0.55, aff_commitment: 0.5, aff_trust: 0.6, aff_attach_anx: 0.4, aff_attach_avo: 0.35,
  }),
  source: 'test/fixture',
});

function makeTidyFixture(t, name) {
  const runtimeDir = join(t.dir, name, 'app', 'runtime');
  mkdirSync(join(runtimeDir, 'turns'), { recursive: true });
  const paths = memoryV2Paths(runtimeDir);
  writeJson(paths.snapshotPath, {
    schema: 'snapshot/1', at: 1790000000, turn: 3,
    classId: 'RLRLRLRL',
    character: {
      emotion: { emo_joy: 0.5 },
      affectionBase: { ...INIT_PARAMS.affectionBase },
    },
    initParams: { ...INIT_PARAMS, axes: { ...INIT_PARAMS.axes }, axisValues: { ...INIT_PARAMS.axisValues }, personaAxes: { ...INIT_PARAMS.personaAxes }, resting: { ...INIT_PARAMS.resting }, affectionBase: { ...INIT_PARAMS.affectionBase } },
    world: {}, gates: {}, gaps: [],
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
      schema: 'xinyun-turn/v1', archiveId: 'arc-creed', sessionId: 'sess-1',
      messageId: `msg-${turn}`, txid: `tx-${turn}`, turn, at, user, her: [speech],
      stableHash: null, gaps: [],
    });
  }
  return { runtimeDir, paths, closingKey: daypartKeyOf(t3).key, nowMs: t4 * 1000 };
}

/** 造一个 5 条同向经历（同桩 F02-P1）的合法 v8 topic-store + 对应 marker 文件。 */
function makeCreedRuntime(t, name, options = {}) {
  const runtimeDir = join(t.dir, name, 'app', 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  const now = options.at ?? SEC(2026, 12, 20, 10, 0);
  const nowMs = now * 1000;
  const oldMs = nowMs - 40 * 86400 * 1000;
  const count = options.count ?? 5;
  const entries = [];
  const rawRecords = [];
  for (let i = 1; i <= count; i += 1) {
    const seg = `seg-${String(i)}`;
    const entry = {
      segmentId: seg,
      summary: '她答应过的事一直记得',
      sentences: [1],
      at: oldMs + i * 1000,
      ties: 0,
    };
    entries.push(entry);
    rawRecords.push({
      segmentId: seg,
      sentences: [{
        idx: 1,
        speaker: '她',
        text: '我答应你，我会一直在。',
        t: Math.floor((oldMs + i * 1000) / 1000),
        at: oldMs + i * 1000,
        referencedBy: [`${seg}#1`],
      }],
    });
  }
  const storeFile = join(runtimeDir, 'topic-store.json');
  const store = {
    pegs: [{ peg: PEG, topic: '对方要不要我', entries }],
    unpegged: { items: [], expireAt: oldMs },
    tooGenericPool: { items: [] },
    rawRecords,
    blocks: [],
  };
  if (options.seedCreed === true) {
    // 原链正常生命周期：上几轮已有 standing 信念（supports=4），本轮再得一票达到升核心门槛。
    const supports = entries.slice(0, 4).map((entry) => entryIdOf(PEG, entry));
    store.creeds = {
      items: [{
        id: 'creed:F02-P1#1', peg: PEG, claim: CLAIM,
        supports, counters: [], status: 'standing', since: oldMs,
        omen: { kind: '表态', at: oldMs, segmentId: 'seg-1' },
        history: [],
      }],
      guesses: [],
      updatedAt: oldMs,
    };
    store.core = { creedIds: [], entryIds: [], pegIds: [], updatedAt: oldMs };
  }
  writeTopicStore(storeFile, store);
  const snapshotPath = join(runtimeDir, 'snapshot.json');
  writeJson(snapshotPath, {
    schema: 'snapshot/1', at: 1790000000, turn: 3,
    classId: 'RLRLRLRL',
    character: {
      emotion: { emo_joy: 0.5 },
      affectionBase: { ...INIT_PARAMS.affectionBase },
    },
    initParams: { ...INIT_PARAMS, axes: { ...INIT_PARAMS.axes }, axisValues: { ...INIT_PARAMS.axisValues }, personaAxes: { ...INIT_PARAMS.personaAxes }, resting: { ...INIT_PARAMS.resting }, affectionBase: { ...INIT_PARAMS.affectionBase } },
    world: {}, gates: {}, gaps: [],
  });
  return { runtimeDir, dataDir: realDataDir, at: now, nowMs, storeFile, snapshotPath, entries };
}

function seedSealedArchiveFiles(runtimeDir) {
  const files = {
    'identity.json': `${JSON.stringify({ schema: 'stable-identity/v1', source: 'test', fields: { sex: '女', race: '人类' } }, null, 2)}\n`,
    'dead-archive.json': `${JSON.stringify({ schema: 'dead-archive/v1', persona: '她喜欢雨天', fields: { name: '小云' } }, null, 2)}\n`,
    'persona-blocks.json': `${JSON.stringify({ schema: 'persona-blocks/v1', blocks: { trait: '温柔而坚定' } }, null, 2)}\n`,
    'cognition.json': `${JSON.stringify({ schema: 'cognition-store/v1', slots: { self: [] } }, null, 2)}\n`,
    'chat-log.json': `${JSON.stringify({ schema: 'chat-log/v1', lines: [{ role: 'user', text: '你好' }] }, null, 2)}\n`,
    'turns/0001.json': `${JSON.stringify({ schema: 'xinyun-turn/v1', turn: 1, at: 1790000000, user: '你好', her: ['你好呀'] }, null, 2)}\n`,
    'beliefs.json': `${JSON.stringify({
      kind: 'belief-store', version: 'belief-store/v1',
      beliefs: [{ id: 'belief-old', peg: 'F01-P1', face: 'F01', text: '旧信念', supports: [], counters: [], status: 'active', createdAt: 1, updatedAt: 1, replacedBy: null }],
      memos: [],
    }, null, 2)}\n`,
  };
  mkdirSync(join(runtimeDir, 'turns'), { recursive: true });
  const hashes = {};
  for (const [rel, text] of Object.entries(files)) {
    const file = join(runtimeDir, rel);
    writeFileSync(file, text, 'utf8');
    hashes[rel] = sha(file);
  }
  return hashes;
}

function resetPending(runtimeDir) {
  rmSync(join(runtimeDir, 'state', 'creed-pending.json'), { force: true });
}

function seedPending(runtimeDir, dataDir, at, options = {}) {
  const plan = buildCreedPendingPlanFromSnapshot({
    snapshotPath: join(runtimeDir, 'snapshot.json'),
    budgetSeconds: options.budgetSeconds ?? 60,
    pushes: options.pushes ?? { self: {} },
  });
  return registerCreedPending({
    runtimeDir, dataDir, at, pegs: options.pegs ?? [PEG], plan,
  });
}

/** fake ctx：经 createDshLlmPort 真实走 ctx.llm.stream（不是自造 Llm 端口）。 */
function makeFakeCtx(options = {}) {
  const calls = [];
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'fake-p', model: 'fake-m' }) };
      if (name === 'llm') {
        return {
          async resolveModelInfo(provider, model) { return { id: model, provider }; },
          stream(request) {
            calls.push(request);
            const system = String(request.system ?? '');
            let reply;
            if (options.reply !== undefined) {
              reply = typeof options.reply === 'function' ? options.reply(system, calls.length) : options.reply;
              if (reply instanceof Error) throw reply;
            } else if (system.includes('给每一条投一票')) {
              const labels = [...system.matchAll(/^f(\d+)｜/gmu)].map((m) => `f${m[1]}`);
              const votes = (labels.length > 0 ? labels : ['f1', 'f2', 'f3', 'f4', 'f5']).map((id) => ({ id, vote: '支持' }));
              reply = JSON.stringify({ generality: '规律', votes });
            } else if (system.includes('刚刚立成了核心')) {
              reply = JSON.stringify({ push: { aff_trust: 0.12, aff_commitment: 0.08, aff_longing: 0.05 }, why: '五条同向经历把这句话顶成了核心。' });
            } else {
              reply = JSON.stringify({ claim: CLAIM });
            }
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
  return { ctx, calls };
}

test('tidy 成功后登记 creed pending：只登记本段动到的桩，显式 state/creed-pending.json 原形状', async () => {
  const t = tempRoot('xinyun-creed-register-');
  try {
    const fx = makeTidyFixture(t, 'register');
    const ref = `raw#${fx.closingKey}#1`;
    writeJson(fx.paths.memoryIndexFile, {
      kind: 'memory-index', version: 'memory-index/v1',
      entries: [{ ref, pegs: ['F01-P1'], emotion: 0, marks: [], recallCount: 1, chainRefs: [] }],
    });
    const snapshotBefore = readJson(fx.paths.snapshotPath);
    const reading = await runMemoryV2Tidy({
      runtimeDir: fx.runtimeDir,
      dataDir: realDataDir,
      nowMs: fx.nowMs,
      askModel: async () => TIDY_REPLY,
      expectationLlm: { async complete() { return NO_EVENT_REPLY; } },
      beliefLlm: { async complete() { return beliefCreateReply(ref); } },
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.tidied, true, JSON.stringify(reading));
    assert.ok(reading.creedPending, 'reading.creedPending 应可见');
    assert.equal(reading.creedPending.ok, true, JSON.stringify(reading.creedPending));
    assert.deepEqual(reading.creedPending.registered, ['F01-P1']);
    assert.equal(reading.creedPending.pending, 1);
    assert.equal(reading.creedPending.written, true);
    assert.deepEqual(reading.creedPending.gaps, []);

    const expectedPending = join(fx.runtimeDir, 'state', 'creed-pending.json');
    assert.equal(reading.creedPending.pendingFile, expectedPending);
    assert.equal(existsSync(expectedPending), true);
    const record = readJson(expectedPending);
    assert.equal(record.schema, CREED_PENDING_SCHEMA);
    assert.equal(record.schema, 'creed-pending/1');
    assert.equal(record.at, fx.nowMs);
    assert.deepEqual(record.pegs, ['F01-P1']);
    assert.deepEqual(record.done, []);
    assert.equal(record.gap, null);
    assert.equal(record.pending.length, 1);
    assert.equal(record.pending[0].peg, 'F01-P1');
    assert.equal(record.pending[0].at, fx.nowMs);
    assert.equal(record.pending[0].budgetSeconds > 0, true);
    assert.deepEqual(record.pending[0].pushes, { self: {} });
    assert.deepEqual(record.pending[0].initParams.axes, INIT_PARAMS.axes);
    assert.deepEqual(record.pending[0].initParams.affectionBase, INIT_PARAMS.affectionBase);
    assert.deepEqual(record.pending[0].baseBefore.affectionBase, INIT_PARAMS.affectionBase);
    // compiled readCreedPending 能读回（同口径）。
    const back = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: realDataDir });
    assert.deepEqual(back.pegs, ['F01-P1']);
    // tidy 不改 initParams（登记只读断面）。
    assert.deepEqual(readJson(fx.paths.snapshotPath).initParams, snapshotBefore.initParams);

    // 重复登记同桩：覆盖同名旧项、不重复累计；登记新桩追加在后。
    const plan2 = buildCreedPendingPlanFromSnapshot({
      snapshotPath: fx.paths.snapshotPath,
      budgetSeconds: 90,
      pushes: { self: { emo_joy: 0.4 } },
    });
    registerCreedPending({
      runtimeDir: fx.runtimeDir, dataDir: realDataDir, at: fx.nowMs / 1000 + 5,
      pegs: ['F01-P1'], plan: plan2,
    });
    let again = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: realDataDir });
    assert.equal(again.pending.length, 1, '同名桩覆盖不重复');
    assert.equal(again.pending[0].budgetSeconds, 90);
    assert.deepEqual(again.pending[0].pushes, { self: { emo_joy: 0.4 } });
    assert.deepEqual(again.pegs, ['F01-P1']);
    registerCreedPending({
      runtimeDir: fx.runtimeDir, dataDir: realDataDir, at: fx.nowMs / 1000 + 6,
      pegs: ['F02-P1'], plan: plan2,
    });
    again = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: realDataDir });
    assert.deepEqual(again.pegs, ['F01-P1', 'F02-P1']);
    assert.deepEqual(again.pending.map((item) => item.peg), ['F01-P1', 'F02-P1']);
  } finally { t.cleanup(); }
});

test('creed 完整链：每拍最多 1 个桩，原 runCreedInduction 写回 topic-store core/creeds/成长，并回写 snapshot 成长基座/15轴，不碰封存/beliefs', async () => {
  const t = tempRoot('xinyun-creed-chain-');
  try {
    const fx = makeCreedRuntime(t, 'chain', { seedCreed: true });
    const sealedHashes = seedSealedArchiveFiles(fx.runtimeDir);
    const snapshotBefore = readJson(fx.snapshotPath);
    const snapshotHash = sha(fx.snapshotPath);
    const reg = seedPending(fx.runtimeDir, fx.dataDir, fx.at);
    assert.equal(reg.pending, 1);

    const { ctx, calls } = makeFakeCtx();
    const reading = await runCreedTick({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, ctx,
    });
    assert.equal(reading.ran, true, JSON.stringify(reading));
    assert.equal(reading.peg, PEG);
    assert.equal(reading.ok, true, JSON.stringify(reading.gaps));
    assert.equal(reading.modelCalls, 3, '推荐+选举+成长 各一次');
    assert.equal(calls.length, 3);
    assert.ok(reading.creed.wrote, '库应被写过');
    assert.equal(reading.creed.promotedNew.length, 1);
    assert.equal(reading.creed.growth.length, 1);
    assert.ok(reading.creed.affectionWrite, '成长应产出底色回写面');
    assert.ok(reading.creed.axesWrite, '成长应产出 15 轴回写面');
    assert.equal(reading.baseWriteback.written, true, JSON.stringify(reading.baseWriteback));
    assert.equal(reading.axesWriteback.written, true, JSON.stringify(reading.axesWriteback));
    assert.equal(reading.baseWriteback.verified, true);
    assert.equal(reading.axesWriteback.verified, true);
    assert.equal(reading.gaps.some((gap) => /未落盘|回写失败/u.test(gap)), false, JSON.stringify(reading.gaps));

    // topic-store：原链写回 core/creeds/成长（唯一信念本体落点）。
    const store = readTopicStore(fx.storeFile, loadMemoryV2Data({ dataDir: realDataDir }).pegs).store;
    assert.equal(store.core.creedIds.length, 1);
    assert.deepEqual(store.core.pegIds, [PEG]);
    const creed = store.creeds.items.find((item) => item.peg === PEG);
    assert.ok(creed, 'creeds.items 应有该桩信念');
    assert.equal(creed.status, 'standing');
    assert.equal(creed.claim, CLAIM);
    assert.equal(creed.supports.length, 5);
    assert.equal(creed.counters.length, 0);
    assert.ok(creed.affectionPush, '成长 push 应写回信念池');
    assert.equal(creed.affectionPush.aff_trust, 0.12);
    assert.match(creed.growthWhy, /五条同向经历/u);
    assert.ok(reading.readingsFile === join(fx.runtimeDir, 'readings', 'creed-induction.jsonl'));
    assert.equal(existsSync(reading.readingsFile), true);
    const lines = readFileSync(reading.readingsFile, 'utf8').trim().split('\n');
    assert.equal(lines.length > 3, true);

    // pending → done，gap null。
    const record = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: realDataDir });
    assert.deepEqual(record.done, [PEG]);
    assert.deepEqual(record.pending, []);
    assert.equal(record.gap, null);

    // 写回边界：原成长链只把成长写回 snapshot.initParams 的 affectionBase/axisValues；封存档案/聊天/轮档/beliefs 不动。
    const snapAfter = readJson(fx.snapshotPath);
    assert.notEqual(sha(fx.snapshotPath), snapshotHash, '成长应真实回写 snapshot，而非只记读数');
    assert.deepEqual(snapAfter.initParams.affectionBase, reading.creed.affectionWrite.after);
    assert.deepEqual(snapAfter.initParams.axisValues, reading.creed.axesWrite.after);
    assert.deepEqual(snapAfter.initParams.axes, snapshotBefore.initParams.axes, '15 轴初始值不得被成长改写');
    for (const [rel, hash] of Object.entries(sealedHashes)) {
      assert.equal(sha(join(fx.runtimeDir, rel)), hash, `${rel} 不得被改写`);
    }
    const beliefs = readJson(join(fx.runtimeDir, 'beliefs.json'));
    assert.equal(beliefs.beliefs.length, 1);
    assert.equal(beliefs.beliefs[0].text, '旧信念');
    assert.deepEqual(beliefs.beliefs[0].supports, []);
    // beliefs.json 未被写回任何 creed（不与 topic-store core/creeds 混成第二真相）。
    assert.equal(JSON.stringify(beliefs).includes(CLAIM), false);
    // 读侧：prompt 仍分别读 beliefs.json 与 topic-store blocks，不把 creeds 混进 beliefs 块。
    const prompt = buildPromptBlocksFromRuntime({ runtimeDir: fx.runtimeDir, dataDir: realDataDir, nowSeconds: fx.at });
    const beliefBlock = prompt.blocks.find((block) => block.id === 'stable-beliefs');
    assert.ok(beliefBlock);
    assert.equal(beliefBlock.text.includes('旧信念'), true);
    assert.equal(beliefBlock.text.includes(CLAIM), false);

    // 同拍幂等：同一 at 再拍 ⇒ 待处理空，不再调模型。
    const again = await runCreedTick({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, ctx });
    assert.equal(again.ran, false);
    assert.equal(again.modelCalls, 0);
    assert.equal(calls.length, 3);
  } finally { t.cleanup(); }
});

test('每拍最多跑 1 个 pending 桩：两个桩分两拍处理，不并发抢跑', async () => {
  const t = tempRoot('xinyun-creed-one-');
  try {
    const fx = makeCreedRuntime(t, 'one');
    // 空库即可：桩上无条目 ⇒ 原链记「没有可判段落」，不调模型、但该桩照样记账 pending→done。
    writeTopicStore(fx.storeFile, {
      pegs: [], unpegged: { items: [], expireAt: 0 }, tooGenericPool: { items: [] }, rawRecords: [], blocks: [],
    });
    seedPending(fx.runtimeDir, fx.dataDir, fx.at, { pegs: ['F01-P1', 'F02-P1'] });
    let modelCalls = 0;
    const llm = { async complete() { modelCalls += 1; return JSON.stringify({ claim: CLAIM }); } };
    const first = await runCreedTick({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, llm });
    assert.equal(first.ran, true);
    assert.equal(first.peg, 'F01-P1');
    assert.equal(first.pending, 1);
    assert.deepEqual(first.creed.steps.some((step) => /没有可判的段落/u.test(step.result)), true);
    let record = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: realDataDir });
    assert.deepEqual(record.done, ['F01-P1']);
    assert.deepEqual(record.pending.map((item) => item.peg), ['F02-P1']);

    const second = await runCreedTick({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at + 60, llm });
    assert.equal(second.ran, true);
    assert.equal(second.peg, 'F02-P1');
    assert.equal(second.pending, 0);
    record = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: realDataDir });
    assert.deepEqual(record.done, ['F01-P1', 'F02-P1']);
    assert.deepEqual(record.pending, []);
    assert.equal(modelCalls, 0, '无条目桩不调模型');
  } finally { t.cleanup(); }
});

test('同档案串行/同拍幂等：并发两拍只有一个桩被执行（只发一轮完整链模型调用）', async () => {
  const t = tempRoot('xinyun-creed-serial-');
  try {
    const fx = makeCreedRuntime(t, 'serial', { seedCreed: true });
    seedPending(fx.runtimeDir, fx.dataDir, fx.at);
    const { ctx, calls } = makeFakeCtx();
    const [a, b] = await Promise.all([
      runCreedTick({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, ctx }),
      runCreedTick({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, ctx }),
    ]);
    const ran = [a, b].filter((item) => item.ran === true);
    const skipped = [a, b].filter((item) => item.ran === false);
    assert.equal(ran.length, 1, '只跑一拍');
    assert.equal(skipped.length, 1, '后一拍读到 pending 已出队 ⇒ 空拍');
    assert.equal(calls.length, 3, '只发一轮（推荐/选举/成长）');
    const record = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: realDataDir });
    assert.deepEqual(record.done, [PEG]);
    assert.deepEqual(record.pending, []);
  } finally { t.cleanup(); }
});

test('无 ctx / 模型不可用：不调用模型、不伪造；该桩 pending→done gap 可见，后续不自动重跑', async () => {
  const t = tempRoot('xinyun-creed-nomodel-');
  try {
    const fx = makeCreedRuntime(t, 'nomodel');
    seedPending(fx.runtimeDir, fx.dataDir, fx.at);
    const noCtx = await runCreedTick({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at });
    assert.equal(noCtx.ran, true);
    assert.equal(noCtx.modelCalls, 0);
    assert.equal(noCtx.ok, false);
    assert.match(noCtx.gap, /无宿主 ctx/u);
    assert.equal(noCtx.creed, null, '不伪造链读数');
    let record = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: realDataDir });
    assert.deepEqual(record.done, [PEG]);
    assert.deepEqual(record.pending, []);
    assert.match(record.gap, /无宿主 ctx/u);
    // topic-store 未被写（无 chain 不落库/不升级内容）。
    const afterNoCtx = readJson(fx.storeFile);
    assert.equal(afterNoCtx.core.creedIds.length, 0);
    assert.equal(afterNoCtx.creeds.items.length, 0);

    // 重置 pending，换一个「有 ctx 但模型不可用」的拍。
    resetPending(fx.runtimeDir);
    seedPending(fx.runtimeDir, fx.dataDir, fx.at);
    const unavailable = await runCreedTick({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, ctx: { get() { return null; } },
    });
    assert.equal(unavailable.ran, true);
    assert.equal(unavailable.modelCalls, 0);
    assert.equal(unavailable.ok, false);
    assert.match(unavailable.gap, /模型不可用/u);
    record = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: realDataDir });
    assert.deepEqual(record.done, [PEG]);
    assert.deepEqual(record.pending, []);
    assert.match(record.gap, /模型不可用/u);

    // 再拍：无 pending 空拍，不重跑。
    let called = 0;
    const rerun = await runCreedTick({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at + 60,
      llm: { async complete() { called += 1; return '{}'; } },
    });
    assert.equal(rerun.ran, false);
    assert.equal(called, 0);
  } finally { t.cleanup(); }
});

test('模型失败/链失败：pending→done 且 gap 可见（步骤错误原文），不自动重跑同一桩', async () => {
  const t = tempRoot('xinyun-creed-fail-');
  try {
    const fx = makeCreedRuntime(t, 'fail');
    seedPending(fx.runtimeDir, fx.dataDir, fx.at);
    let calls = 0;
    const failing = {
      async complete() {
        calls += 1;
        throw new Error('模拟模型挂了');
      },
    };
    const first = await runCreedTick({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, llm: failing });
    assert.equal(first.ran, true);
    assert.equal(first.ok, false);
    assert.equal(first.modelCalls, 1, '模型挂即止，不重试成瘾');
    assert.equal(calls, 1);
    assert.match(first.gap, /模拟模型挂了/u);
    assert.equal(first.gaps.some((gap) => /模拟模型挂了/u.test(gap)), true);
    let record = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: realDataDir });
    assert.deepEqual(record.done, [PEG]);
    assert.deepEqual(record.pending, []);
    assert.match(record.gap, /模拟模型挂了/u);

    // 下一拍不重跑。
    const second = await runCreedTick({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at + 60,
      llm: { async complete() { calls += 1; return JSON.stringify({ claim: CLAIM }); } },
    });
    assert.equal(second.ran, false);
    assert.equal(calls, 1);

    // 链在模型调用前就失败（缺参数件）：同样 pending→done、gap 可见、不伪造库。
    const missingDir = join(t.dir, 'missing-data');
    mkdirSync(missingDir, { recursive: true });
    resetPending(fx.runtimeDir);
    seedPending(fx.runtimeDir, fx.dataDir, fx.at);
    const missing = await runCreedTick({
      runtimeDir: fx.runtimeDir, dataDir: missingDir, at: fx.at,
      llm: { async complete() { calls += 1; return JSON.stringify({ claim: CLAIM }); } },
    });
    assert.equal(missing.ran, true);
    assert.equal(missing.ok, false);
    assert.equal(missing.modelCalls, 0, '读配置失败在调模型前');
    assert.match(missing.gap, /creed\.json|读不到/u);
    record = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: realDataDir });
    assert.deepEqual(record.pending, []);
    assert.deepEqual(record.done, [PEG]);
    assert.match(record.gap, /读不到|creed/u);
  } finally { t.cleanup(); }
});

test('坏 pending 不覆盖也不阻断 tidy；后台拍读不动不猜不跑', async () => {
  const t = tempRoot('xinyun-creed-bad-');
  try {
    const fx = makeTidyFixture(t, 'bad-tidy');
    const badBytes = '{"schema":"creed-pending/1", bad\n';
    const pendingFile = join(fx.runtimeDir, 'state', 'creed-pending.json');
    mkdirSync(join(fx.runtimeDir, 'state'), { recursive: true });
    writeFileSync(pendingFile, badBytes, 'utf8');

    const reading = await runMemoryV2Tidy({
      runtimeDir: fx.runtimeDir,
      dataDir: realDataDir,
      nowMs: fx.nowMs,
      askModel: async () => TIDY_REPLY,
      expectationLlm: { async complete() { return NO_EVENT_REPLY; } },
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.tidied, true, JSON.stringify(reading));
    assert.ok(reading.creedPending);
    assert.equal(reading.creedPending.ok, false);
    assert.deepEqual(reading.creedPending.registered, []);
    assert.equal(reading.gaps.some((gap) => /信念链标记没置上/u.test(gap)), true, JSON.stringify(reading.gaps));
    assert.equal(readFileSync(pendingFile, 'utf8'), badBytes, '坏标记原字节保留，不覆盖');
    assert.equal(existsSync(fx.paths.topicStoreFile), true, 'tidy 照常落话题库');

    let calls = 0;
    const tick = await runCreedTick({
      runtimeDir: fx.runtimeDir, dataDir: realDataDir, at: fx.nowMs / 1000,
      llm: { async complete() { calls += 1; return JSON.stringify({ claim: CLAIM }); } },
    });
    assert.equal(tick.ok, false);
    assert.equal(tick.ran, false);
    assert.equal(tick.modelCalls, 0);
    assert.match(tick.gap, /标记读不动/u);
    assert.equal(calls, 0, '坏标记不调模型');
    assert.equal(readFileSync(pendingFile, 'utf8'), badBytes, '坏标记不被后台拍覆盖');
  } finally { t.cleanup(); }
});

test('显式路径不落 cwd：chdir 空目录后 tidy/register/tick 全走 runtimeDir/dataDir（提示词也从显式 dataDir 锚定）', async () => {
  const t = tempRoot('xinyun-creed-cwd-');
  const originalCwd = process.cwd();
  try {
    const fx = makeCreedRuntime(t, 'cwd', { seedCreed: true });
    seedPending(fx.runtimeDir, fx.dataDir, fx.at);
    const emptyCwd = join(t.dir, 'cwd-empty');
    mkdirSync(emptyCwd, { recursive: true });
    process.chdir(emptyCwd);
    const { ctx } = makeFakeCtx();
    const reading = await runCreedTick({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, ctx,
    });
    assert.equal(reading.ok, true, JSON.stringify(reading.gaps));
    assert.equal(reading.modelCalls, 3, '提示词从显式 dataDir 的仓根解析成功');
    assert.deepEqual(readdirSync(emptyCwd), [], 'cwd 不落任何文件');
    const paths = creedPaths(fx.runtimeDir, fx.dataDir);
    assert.equal(existsSync(paths.pendingFile), true);
    assert.equal(existsSync(paths.readingsFile), true);
    assert.equal(existsSync(paths.topicStoreFile), true);
  } finally {
    process.chdir(originalCwd);
    t.cleanup();
  }
});

test('creed 链不把 creeds/beliefs 混写：缺 beliefs.json 时 creed 也不创建它', async () => {
  const t = tempRoot('xinyun-creed-nobeliefs-');
  try {
    const fx = makeCreedRuntime(t, 'nobeliefs', { seedCreed: true });
    seedPending(fx.runtimeDir, fx.dataDir, fx.at);
    const { ctx } = makeFakeCtx();
    const reading = await runCreedTick({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, ctx });
    assert.equal(reading.ok, true, JSON.stringify(reading.gaps));
    assert.equal(existsSync(join(fx.runtimeDir, 'beliefs.json')), false, 'creed 不写 beliefs.json');
    assert.equal(existsSync(join(fx.runtimeDir, 'expectation-chains.json')), false);
    assert.equal(existsSync(join(fx.runtimeDir, 'memory.json')), false);
  } finally { t.cleanup(); }
});


test('后台 tick 每拍最多跑 1 个 pending 桩：首拍跑第一个、二拍跑第二个（真 runCreedInduction/Fake ctx）', async () => {
  const t = tempRoot('xinyun-creed-bg-');
  try {
    const at = SEC(2026, 12, 20, 10, 0);
    const store = makeStore(t.archivesRoot, { clock: () => at });
    const archive = store.create({ id: 'bg-creed', name: '小云' });
    const runtimeDir = store.runtimeDirOf(archive.archiveId);
    mkdirSync(runtimeDir, { recursive: true });
    const fx = makeCreedRuntime(t, 'bg-fixture', { at, seedCreed: true });
    // 把 fixture 的运行数据搬到真实 ArchiveStore 的 runtimeDir（保持显式路径）。
    for (const rel of ['topic-store.json', 'snapshot.json']) {
      writeFileSync(join(runtimeDir, rel), readFileSync(join(fx.runtimeDir, rel)));
    }
    const plan = buildCreedPendingPlanFromSnapshot({
      snapshotPath: join(runtimeDir, 'snapshot.json'),
      budgetSeconds: 60,
      pushes: { self: {} },
    });
    registerCreedPending({
      runtimeDir, dataDir: realDataDir, at, pegs: [PEG, 'F01-P1'], plan,
    });
    const { ctx, calls } = makeFakeCtx();
    const service = createBackgroundService({
      store,
      dataDir: realDataDir,
      ctx,
      clock: () => at,
    });
    const first = await service.tickArchive(archive.archiveId, { now: at });
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.ok(first.creed, 'tick 回执应带 creed 读数');
    assert.equal(first.creed.ran, true);
    assert.equal(first.creed.peg, PEG);
    assert.equal(first.creed.modelCalls, 3);
    assert.equal(first.creed.pending, 1, '一拍只跑 1 个桩，另一个留待下一拍');
    let record = readCreedPending({ runtimeDir, dataDir: realDataDir });
    assert.deepEqual(record.done, [PEG]);
    assert.deepEqual(record.pending.map((item) => item.peg), ['F01-P1']);

    const second = await service.tickArchive(archive.archiveId, { now: at + 60 });
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(second.creed.ran, true);
    assert.equal(second.creed.peg, 'F01-P1');
    assert.equal(second.creed.pending, 0);
    assert.equal(calls.length, 3, '第二个桩无条目 ⇒ 不再调模型');
    record = readCreedPending({ runtimeDir, dataDir: realDataDir });
    assert.deepEqual(record.done, [PEG, 'F01-P1']);
    assert.deepEqual(record.pending, []);
    assert.equal(service.diagnostics().archives.find((item) => item.archiveId === archive.archiveId).creed.peg, 'F01-P1');
  } finally { t.cleanup(); }
});
