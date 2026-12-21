import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempRoot, dataDir as realDataDir, PROFILE_AXES } from './_fixtures.mjs';
import {
  buildCreedPendingPlanFromSnapshot,
  readCreedPending,
  registerCreedPending,
  runCreedTick,
} from '../lib/creed.js';
import { loadMemoryV2Data } from '../lib/memory-v2.js';
import { writeTopicStore, readTopicStore } from '../../../app/dist/adapters/topic-store-file.js';
import { fromBeliefDiskShape } from '../../../app/dist/core/memory/belief.js';

/**
 * R1 后半段：模拟外部条件验证 F13/F15 新面经真实 creed tick／升核／成长／写回。
 *
 * 模拟的只是「外部条件」：
 *  - topic-store 已含 F13-P2／F15-P2 的桩与条目（模拟真实 tidy 后的库；另有旧面 F01-P1 桩核对不被破坏）；
 *  - beliefs.json 已有 standing 新面信念（带 P7 正／负 push；作为既有外部状态只核对不被改动）；
 *  - creed-pending 已登记 F13-P2／F15-P2（模拟整理链登记后的待处理标记）；
 *  - snapshot.initParams 已有 15 轴基线与 axisValues（模拟真实档案断面）。
 *
 * 真实执行的代码：`runCreedTick` → compiled `runCreedInduction`
 * （征兆→推荐→选举→计票→面内升核心→成长→底色/15 轴重算→topic-store 落库→snapshot 写回）。
 * 假 ctx/LLM 只提供模型侧的 claim／投票／成长 push 文本，不冒充真实模型或真实 UI。
 */
const F13 = 'F13-P2';
const F15 = 'F15-P2';
const OLD = 'F01-P1';
const F13_CLAIM = '遇到难处我总能找到出路';
const F15_CLAIM = '新鲜的东西总会让我靠近';
const P7_PUSH_F13 = 0.12;
const P7_PUSH_F15 = -0.05;

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const SEC = (y, m, d, h, min = 0) => Date.UTC(y, m - 1, d, h, min, 0) / 1000;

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

function entriesOf(prefix, oldMs, count = 5) {
  const entries = [];
  const rawRecords = [];
  for (let i = 1; i <= count; i += 1) {
    const seg = `${prefix}-seg-${String(i)}`;
    const at = oldMs + i * 1000;
    entries.push({
      segmentId: seg,
      summary: `${prefix} 模拟摘要：我答应过的事一直记得`,
      sentences: [1],
      at,
      ties: 0,
    });
    rawRecords.push({
      segmentId: seg,
      sentences: [{
        idx: 1,
        speaker: '她',
        text: '我答应你，我会一直在。',
        t: Math.floor(at / 1000),
        at,
        referencedBy: [`${seg}#1`],
      }],
    });
  }
  return { entries, rawRecords };
}

function seedSealedFiles(runtimeDir, beliefs) {
  const files = {
    'identity.json': `${JSON.stringify({ schema: 'stable-identity/v1', source: 'test', fields: { sex: '女', race: '人类' } }, null, 2)}\n`,
    'dead-archive.json': `${JSON.stringify({ schema: 'dead-archive/v1', persona: '她喜欢雨天', fields: { name: '小云' } }, null, 2)}\n`,
    'persona-blocks.json': `${JSON.stringify({ schema: 'persona-blocks/v1', blocks: { trait: '温柔而坚定' } }, null, 2)}\n`,
    'cognition.json': `${JSON.stringify({ schema: 'cognition-store/v1', slots: { self: [] } }, null, 2)}\n`,
    'chat-log.json': `${JSON.stringify({ schema: 'chat-log/v1', lines: [{ role: 'user', text: '你好' }] }, null, 2)}\n`,
    'turns/0001.json': `${JSON.stringify({ schema: 'xinyun-turn/v1', turn: 1, at: 1790000000, user: '你好', her: ['你好呀'] }, null, 2)}\n`,
    'beliefs.json': `${JSON.stringify(beliefs, null, 2)}\n`,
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

/**
 * 造新面桩夹具：合规 topic-store（F13-P2/F15-P2 各 5 条 + 旧面 F01-P1 一条桩）、
 * 合规 standing beliefs.json（P7 正/负 push）、断面与 creed-pending。
 */
function makeNewFaceFixture(t, name) {
  const runtimeDir = join(t.dir, name, 'app', 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  const at = SEC(2026, 12, 20, 10, 0);
  const oldMs = at * 1000 - 40 * 86400 * 1000;
  const f13 = entriesOf('F13-P2', oldMs);
  const f15 = entriesOf('F15-P2', oldMs);
  const old = entriesOf('F01-P1', oldMs, 1);
  const storeFile = join(runtimeDir, 'topic-store.json');
  writeTopicStore(storeFile, {
    pegs: [
      { peg: OLD, topic: '我能给出的东西', entries: old.entries },
      { peg: F13, topic: '我有没有把日子过下去的办法', entries: f13.entries },
      { peg: F15, topic: '什么让我忍不住想凑近看', entries: f15.entries },
    ],
    unpegged: { items: [], expireAt: oldMs },
    tooGenericPool: { items: [] },
    rawRecords: [...old.rawRecords, ...f13.rawRecords, ...f15.rawRecords],
    blocks: [],
    creeds: { items: [], guesses: [], updatedAt: oldMs },
    core: { creedIds: [], entryIds: [], pegIds: [], updatedAt: oldMs },
  });

  // beliefs.json：standing 新面信念（P7 正/负 push）＋一条旧面 standing 信念；仅作既有外部状态。
  const beliefs = {
    kind: 'belief-store',
    version: 'belief-store/v1',
    beliefs: [
      {
        id: 'bel:sim-f13-standing', peg: F13, face: 'F13',
        text: '模拟 standing 新面信念 F13：日常一直有办法',
        at: Math.floor(oldMs / 1000), since: Math.floor(oldMs / 1000),
        supports: ['sim-ref-f13-1', 'sim-ref-f13-2', 'sim-ref-f13-3', 'sim-ref-f13-4', 'sim-ref-f13-5'],
        counters: [], status: 'standing', replacedBy: null, push: { P7: P7_PUSH_F13 },
      },
      {
        id: 'bel:sim-f15-standing', peg: F15, face: 'F15',
        text: '模拟 standing 新面信念 F15：好奇总会把注意力带过去',
        at: Math.floor(oldMs / 1000), since: Math.floor(oldMs / 1000),
        supports: ['sim-ref-f15-1', 'sim-ref-f15-2', 'sim-ref-f15-3', 'sim-ref-f15-4', 'sim-ref-f15-5'],
        counters: [], status: 'standing', replacedBy: null, push: { P7: P7_PUSH_F15 },
      },
      {
        id: 'bel:sim-f01-standing', peg: OLD, face: 'F01',
        text: '模拟 standing 旧面信念 F01：给出的东西有价值',
        at: Math.floor(oldMs / 1000), since: Math.floor(oldMs / 1000),
        supports: ['sim-ref-f01-1'], counters: [], status: 'standing', replacedBy: null,
      },
    ],
    memos: [],
  };
  fromBeliefDiskShape(beliefs); // 夹具合规性由真实形状校验确认
  const sealedHashes = seedSealedFiles(runtimeDir, beliefs);

  const snapshotPath = join(runtimeDir, 'snapshot.json');
  writeJson(snapshotPath, {
    schema: 'snapshot/1', at: 1790000000, turn: 3,
    classId: 'RLRLRLRL',
    character: {
      emotion: { emo_joy: 0.5 },
      affectionBase: { ...INIT_PARAMS.affectionBase },
    },
    initParams: {
      ...INIT_PARAMS,
      axes: { ...INIT_PARAMS.axes },
      axisValues: { ...INIT_PARAMS.axisValues },
      personaAxes: { ...INIT_PARAMS.personaAxes },
      resting: { ...INIT_PARAMS.resting },
      affectionBase: { ...INIT_PARAMS.affectionBase },
    },
    world: {}, gates: {}, gaps: [],
  });

  const plan = buildCreedPendingPlanFromSnapshot({ snapshotPath, budgetSeconds: 60, pushes: { self: {} } });
  const registered = registerCreedPending({
    runtimeDir, dataDir: realDataDir, at, pegs: [F13, F15], plan,
  });
  assert.equal(registered.pending, 2);
  assert.deepEqual(registered.registered, [F13, F15]);
  return {
    runtimeDir, dataDir: realDataDir, at, nowMs: at * 1000, storeFile, snapshotPath,
    sealedHashes, oldEntries: old.entries, beliefs, table: loadMemoryV2Data({ dataDir: realDataDir }).pegs,
  };
}

/** 假 ctx/LLM：经真实 createDshLlmPort 的 ctx.llm.stream，只产出 claim／投票／成长文本。 */
function makeFakeCtx() {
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
            if (system.includes('给每一条投一票')) {
              const labels = [...system.matchAll(/^f(\d+)｜/gmu)].map((match) => `f${match[1]}`);
              const votes = (labels.length > 0 ? labels : ['f1', 'f2', 'f3', 'f4', 'f5'])
                .map((id) => ({ id, vote: '支持' }));
              reply = JSON.stringify({ generality: '规律', votes });
            } else if (system.includes('刚刚立成了核心')) {
              if (system.includes(`桩：${F13}`)) {
                reply = JSON.stringify({ push: { P7: P7_PUSH_F13 }, why: '模拟成长文本：F13 日常信念给 P7 正向推动' });
              } else if (system.includes(`桩：${F15}`)) {
                reply = JSON.stringify({ push: { P7: P7_PUSH_F15 }, why: '模拟成长文本：F15 玩与好奇信念给 P7 负向推动' });
              } else {
                reply = JSON.stringify({ push: {}, why: '模拟成长文本：其它桩默认不推' });
              }
            } else if (system.includes('把日子过下去')) {
              reply = JSON.stringify({ claim: F13_CLAIM });
            } else if (system.includes('凑近看')) {
              reply = JSON.stringify({ claim: F15_CLAIM });
            } else {
              reply = JSON.stringify({ claim: F13_CLAIM });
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

test('模拟外部条件：F13/F15 新面经真实 creed tick 升核＋成长，P7 按新面 push 回写，旧面/封存/信念库不动', async () => {
  const t = tempRoot('xinyun-motif-creed-sim-');
  try {
    const fx = makeNewFaceFixture(t, 'new-face');
    const snapshotBefore = readJson(fx.snapshotPath);
    const beforeStore = readTopicStore(fx.storeFile, fx.table).store;
    const oldEntriesBefore = beforeStore.pegs.find((node) => node.peg === OLD).entries;
    assert.deepEqual(oldEntriesBefore, fx.oldEntries);

    const { ctx, calls } = makeFakeCtx();

    // 第 1 拍：只跑 F13-P2（每拍最多 1 个 pending 桩）。
    const first = await runCreedTick({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at, ctx,
    });
    assert.equal(first.ran, true, JSON.stringify(first));
    assert.equal(first.peg, F13);
    assert.equal(first.ok, true, JSON.stringify(first.gaps));
    assert.equal(first.modelCalls, 3, '推荐＋选举＋成长各一次');
    assert.equal(calls.length, 3);
    assert.equal(first.creed.promotedNew.length, 1);
    assert.equal(first.creed.growth.length, 1);
    assert.deepEqual(first.gaps, []);
    assert.equal(first.axesWriteback.written, true, JSON.stringify(first.axesWriteback));

    let store = readTopicStore(fx.storeFile, fx.table).store;
    assert.deepEqual(store.core.creedIds, ['creed:F13-P2#1']);
    assert.equal(store.core.pegIds.includes(F13), true);
    const creed13 = store.creeds.items.find((item) => item.peg === F13);
    assert.ok(creed13);
    assert.equal(creed13.status, 'standing');
    assert.equal(creed13.claim, F13_CLAIM);
    assert.equal(creed13.supports.length, 5);
    assert.equal(creed13.counters.length, 0);
    assert.deepEqual(creed13.affectionPush, { P7: P7_PUSH_F13 });
    assert.match(creed13.growthWhy, /模拟成长文本/u);
    assert.equal(store.creeds.items.some((item) => /^F15-/u.test(item.peg)), false, '第二桩应留到下一拍');
    assert.equal(store.creeds.items.some((item) => /^F01-/u.test(item.peg)), false, '旧面不因新面拍被改动');
    assert.deepEqual(store.pegs.find((node) => node.peg === OLD).entries, fx.oldEntries, '旧面 F01-P1 桩与条目不动');

    let snapAfter = readJson(fx.snapshotPath);
    assert.equal(snapAfter.initParams.axisValues.P7, PROFILE_AXES.P7 + P7_PUSH_F13);
    assert.deepEqual({ ...snapAfter.initParams.axisValues, P7: PROFILE_AXES.P7 }, snapshotBefore.initParams.axisValues);
    assert.deepEqual(snapAfter.initParams.axes, snapshotBefore.initParams.axes, '15 轴初始值不得被改写');
    assert.deepEqual(snapAfter.initParams.personaAxes, snapshotBefore.initParams.personaAxes);
    for (const [rel, hash] of Object.entries(fx.sealedHashes)) {
      assert.equal(sha(join(fx.runtimeDir, rel)), hash, `${rel} 不得被改写`);
    }
    let record = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir });
    assert.deepEqual(record.done, [F13]);
    assert.deepEqual(record.pending.map((item) => item.peg), [F15]);

    // 第 2 拍：只跑 F15-P2（负向 P7 push）。
    const second = await runCreedTick({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at + 60, ctx,
    });
    assert.equal(second.ran, true, JSON.stringify(second));
    assert.equal(second.peg, F15);
    assert.equal(second.ok, true, JSON.stringify(second.gaps));
    assert.equal(second.modelCalls, 3);
    assert.equal(calls.length, 6);
    assert.equal(second.creed.promotedNew.length, 1);
    assert.equal(second.creed.growth.length, 1);
    assert.deepEqual(second.gaps, []);

    store = readTopicStore(fx.storeFile, fx.table).store;
    assert.equal(store.core.creedIds.includes('creed:F13-P2#1'), true);
    assert.equal(store.core.creedIds.includes('creed:F15-P2#1'), true);
    assert.equal(store.core.creedIds.length, 2);
    assert.equal(store.core.pegIds.includes(F13), true);
    assert.equal(store.core.pegIds.includes(F15), true);
    const creed15 = store.creeds.items.find((item) => item.peg === F15);
    assert.ok(creed15);
    assert.equal(creed15.status, 'standing');
    assert.equal(creed15.claim, F15_CLAIM);
    assert.equal(creed15.supports.length, 5);
    assert.equal(creed15.counters.length, 0);
    assert.deepEqual(creed15.affectionPush, { P7: P7_PUSH_F15 });
    assert.match(creed15.growthWhy, /模拟成长文本/u);
    assert.equal(store.creeds.items.some((item) => /^F01-/u.test(item.peg)), false, '旧面无新造信念');

    snapAfter = readJson(fx.snapshotPath);
    // 两次新面 standing 核心的 push 现值：F13 +0.12、F15 -0.05；其它 14 轴保持初始值。
    assert.equal(snapAfter.initParams.axisValues.P7, PROFILE_AXES.P7 + P7_PUSH_F13 + P7_PUSH_F15);
    assert.deepEqual(
      { ...snapAfter.initParams.axisValues, P7: PROFILE_AXES.P7 },
      snapshotBefore.initParams.axisValues,
      '除 P7 外其它轴不得被乱改',
    );
    assert.deepEqual(snapAfter.initParams.axes, snapshotBefore.initParams.axes);
    assert.deepEqual(snapAfter.initParams.personaAxes, snapshotBefore.initParams.personaAxes);
    for (const [rel, hash] of Object.entries(fx.sealedHashes)) {
      assert.equal(sha(join(fx.runtimeDir, rel)), hash, `${rel} 不得被改写`);
    }
    // beliefs.json 仍是合规的既有 standing 信念库，里面的 P7 正/负 push 原样未被 creed 链路改写。
    const beliefsAfter = fromBeliefDiskShape(readJson(join(fx.runtimeDir, 'beliefs.json')));
    assert.deepEqual(beliefsAfter.beliefs.map((row) => row.id), fx.beliefs.beliefs.map((row) => row.id));
    assert.deepEqual(beliefsAfter.beliefs.find((row) => row.peg === F13).push, { P7: P7_PUSH_F13 });
    assert.deepEqual(beliefsAfter.beliefs.find((row) => row.peg === F15).push, { P7: P7_PUSH_F15 });

    record = readCreedPending({ runtimeDir: fx.runtimeDir, dataDir: fx.dataDir });
    assert.deepEqual(record.done, [F13, F15]);
    assert.deepEqual(record.pending, []);
    assert.equal(record.gap, null);

    // 第 3 拍：pending 已空，不再调模型、不再改盘。
    const snapshotHash = sha(fx.snapshotPath);
    const storeHash = sha(fx.storeFile);
    const third = await runCreedTick({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at + 120, ctx,
    });
    assert.equal(third.ran, false);
    assert.equal(third.modelCalls, 0);
    assert.equal(calls.length, 6);
    assert.equal(sha(fx.snapshotPath), snapshotHash);
    assert.equal(sha(fx.storeFile), storeHash);
  } finally {
    t.cleanup();
  }
});
