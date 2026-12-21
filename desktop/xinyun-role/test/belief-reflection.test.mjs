import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempRoot, dataDir as realDataDir, makeStore, makeMachine, runThrough, sampleArchiveInput } from './_fixtures.mjs';
import { memoryV2BeliefPaths } from '../lib/belief.js';
import { runBeliefReflection, applyReflectionPlan, normalizeBeliefStore, parseReflectSurvey, parseReflectPlan } from '../lib/belief-reflection.js';
import { buildSpeechPrompt } from '../lib/speech-prompt.js';
import { buildChainOf } from '../../../app/dist/core/memory/blockchain.js';
import { writeTopicStore } from '../../../app/dist/adapters/topic-store-file.js';
import { daypartKeyOf } from '../../../app/dist/core/subconscious/daypart.js';
import { beliefIdOf } from '../../../app/dist/core/memory/belief.js';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
const SEC = (y, m, d, h, min = 0) => Date.UTC(y, m - 1, d, h, min, 0) / 1000;

function makeFixture(t, name, options = {}) {
  const runtimeDir = join(t.dir, name, 'app', 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  const dataDir = join(t.dir, name, 'data');
  mkdirSync(dataDir, { recursive: true });
  copyFileSync(join(realDataDir, 'belief-params.json'), join(dataDir, 'belief-params.json'));
  copyFileSync(join(realDataDir, 'motifs.json'), join(dataDir, 'motifs.json'));
  const at = SEC(2026, 12, 18, 2, 0);
  const seg = daypartKeyOf(at).key;
  const ref = `raw#${seg}#1`;
  const chain = buildChainOf([{ seg, entries: [{ ref, at, text: options.text ?? '用户：我在意这件事。', tokens: ['我'] }] }]);
  writeTopicStore(join(runtimeDir, 'topic-store.json'), {
    pegs: [], unpegged: { items: [], expireAt: at }, tooGenericPool: { items: [] }, rawRecords: [], blocks: chain,
  });
  writeJson(join(runtimeDir, 'memory-index.json'), {
    kind: 'memory-index', version: 'memory-index/v1',
    entries: [{ ref, pegs: options.pegs ?? ['F01-P1'], emotion: 0, marks: [], recallCount: 1, chainRefs: [] }],
  });
  if (options.seedBeliefs !== undefined) {
    writeJson(join(runtimeDir, 'beliefs.json'), options.seedBeliefs);
  }
  const paths = memoryV2BeliefPaths(runtimeDir, dataDir);
  return { runtimeDir, dataDir, at, seg, ref, paths };
}

const surveyReply = (ref, text = '我会在意这件事') => JSON.stringify({
  enough: true, notes: '看见一个稳定的自我结论', patterns: ['在意'],
  candidates: [{ text, refs: [ref], why: '跨条目稳定出现' }],
});
const finalAdd = (ref, text = '我会在意这件事') => JSON.stringify({
  abstain: false, why: '两次阅读都指向同一结论',
  add: [{ text, refs: [ref], counters: [], why: '跨条目稳定出现' }],
  revise: [], ascend: [], tension: [], resolve: [],
});

test('信念反思：两次阅读后才产生；v1 旧库只读兼容并升级 v2；无 KPI 配额', async () => {
  const t = tempRoot('xinyun-belief-reflect-add-');
  try {
    const fx = makeFixture(t, 'add');
    const calls = [];
    const reading = await runBeliefReflection({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at,
      llm: {
        async complete(request) {
          calls.push(request);
          return request.system.includes('第一次阅读') ? surveyReply(fx.ref) : finalAdd(fx.ref);
        },
      },
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.calls, 2);
    assert.equal(calls.length, 2);
    assert.match(calls[0].system, /第一次阅读/u);
    assert.match(calls[1].system, /第二次阅读/u);
    assert.match(calls[0].system, /不是给用户的行为写总结/u);
    assert.match(calls[1].system, /不允许为了配额写一条/u);
    assert.deepEqual(reading.created, ['F01-P1']);
    assert.equal(reading.written, true);
    const store = readJson(fx.paths.beliefStoreFile);
    assert.equal(store.version, 'belief-store/v2');
    assert.equal(store.beliefs.length, 1);
    assert.equal(store.beliefs[0].status, 'standing');
    assert.equal(store.beliefs[0].text, '我会在意这件事');
    assert.deepEqual(store.tensions, []);
    const lines = readFileSync(fx.paths.readingsFile, 'utf8').trim().split('\n');
    assert.equal(JSON.parse(lines[0]).step, 'belief-reflection');
    assert.equal(JSON.parse(lines[0]).calls, 2);
  } finally { t.cleanup(); }
});

test('信念反思：第一次阅读判定证据不足 ⇒ 只调一次、abstain、不产生信念但推进备忘', async () => {
  const t = tempRoot('xinyun-belief-reflect-abstain-');
  try {
    const fx = makeFixture(t, 'abstain');
    let calls = 0;
    const reading = await runBeliefReflection({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at,
      llm: {
        async complete() {
          calls += 1;
          return JSON.stringify({ enough: false, notes: '只是一次性事件', patterns: [], candidates: [] });
        },
      },
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(calls, 1);
    assert.equal(reading.calls, 1);
    assert.deepEqual(reading.abstained, ['F01-P1']);
    assert.deepEqual(reading.added, []);
    assert.deepEqual(reading.created, []);
    const store = readJson(fx.paths.beliefStoreFile);
    assert.equal(store.beliefs.length, 0, '证据不够就不产生信念');
    assert.equal(store.memos.length, 1, '但要写备忘，避免同一信号每拍重复请求');
    assert.equal(store.memos[0].pegId, 'F01-P1');
  } finally { t.cleanup(); }
});

test('信念反思：一个桩可以同时有多条；矛盾不强行替换，保留两边并进入提示词拉扯块', async () => {
  const t = tempRoot('xinyun-belief-reflect-tension-');
  try {
    const fx = makeFixture(t, 'tension');
    const oldId = beliefIdOf('F01-P1', '我总是先把自己藏起来', fx.at - 100);
    const seed = {
      kind: 'belief-store', version: 'belief-store/v2',
      beliefs: [{
        id: oldId, peg: 'F01-P1', face: 'F01', text: '我总是先把自己藏起来', at: fx.at - 100,
        since: fx.at - 100, supports: [fx.ref], counters: [], status: 'standing', replacedBy: null, from: [],
      }],
      memos: [], tensions: [],
    };
    writeJson(fx.paths.beliefStoreFile, seed);
    const reading = await runBeliefReflection({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at,
      llm: {
        async complete(request) {
          return request.system.includes('第一次阅读') ? surveyReply(fx.ref, '我也会在安全的时候走出来') : JSON.stringify({
            abstain: false, why: '两句话都在，方向相反',
            add: [{ text: '我也会在安全的时候走出来', refs: [fx.ref], counters: [], why: '新出现的一段生命经验' }],
            tension: [{ a: oldId, b: 'new:0', why: '藏起来与走出来都在我身上，是真的在拉扯' }],
            revise: [], ascend: [], resolve: [],
          });
        },
      },
    });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.tensionsOpened.length, 1);
    const store = readJson(fx.paths.beliefStoreFile);
    const active = store.beliefs.filter((belief) => belief.replacedBy === null);
    assert.equal(active.length, 2, '两条都保留，不能偷偷 replace');
    assert.equal(active.some((belief) => belief.text === '我总是先把自己藏起来'), true);
    assert.equal(active.some((belief) => belief.text === '我也会在安全的时候走出来'), true);
    assert.equal(active.every((belief) => belief.status === 'held'), true, '拉扯中的两边都不当唯一主信念');
    assert.equal(store.tensions.length, 1);
    assert.equal(store.tensions[0].status, 'open');
    assert.equal(store.tensions[0].a, oldId);

    // 真实提示词：两句都在，并且明确告诉她带着拉扯、不要假装只有一句。
    const { t: promptT, archive } = await (async () => {
      const promptT = tempRoot('xinyun-belief-tension-prompt-');
      const store = makeStore(promptT.archivesRoot);
      const { machine } = makeMachine(store);
      const archive = store.create({ name: 'x' });
      await runThrough(machine, archive.archiveId, 'confirm', sampleArchiveInput());
      return { t: promptT, archive };
    })();
    try {
      writeJson(join(archive.runtimeDir, 'beliefs.json'), store);
      const prompt = await buildSpeechPrompt({ runtimeDir: archive.runtimeDir, dataDir: realDataDir });
      const stable = prompt.blocks.find((block) => block.id === 'stable-beliefs');
      const tension = prompt.blocks.find((block) => block.id === 'stable-belief-tensions');
      assert.ok(stable);
      assert.match(stable.text, /我总是先把自己藏起来/u);
      assert.match(stable.text, /我也会在安全的时候走出来/u);
      assert.ok(tension, '提示词应有独立拉扯块');
      assert.match(tension.text, /不要假装只有一句/u);
      assert.match(tension.text, /我总是先把自己藏起来/u);
      assert.match(tension.text, /我也会在安全的时候走出来/u);
      assert.equal(prompt.stableSystem.includes('不要假装只有一句'), true);
    } finally { promptT.cleanup(); }
  } finally { t.cleanup(); }
});

test('信念升格：两条当前信念合成更高一层父信念，子信念留痕不删除', () => {
  const at = SEC(2026, 12, 18, 2, 0);
  const aId = beliefIdOf('F13-P2', '我先做最小的一件', at - 200);
  const bId = beliefIdOf('F13-P2', '我会把乱日子慢慢过下去', at - 100);
  const seed = normalizeBeliefStore({
    kind: 'belief-store', version: 'belief-store/v2',
    beliefs: [
      { id: aId, peg: 'F13-P2', face: 'F13', text: '我先做最小的一件', at: at - 200, status: 'standing', replacedBy: null, supports: ['r1'], counters: [], from: [] },
      { id: bId, peg: 'F13-P2', face: 'F13', text: '我会把乱日子慢慢过下去', at: at - 100, status: 'held', replacedBy: null, supports: ['r2'], counters: [], from: [] },
    ],
    memos: [], tensions: [],
  });
  const result = applyReflectionPlan({
    store: seed, peg: 'F13-P2', face: 'F13', at, allowedRefs: ['r1', 'r2'],
    plan: {
      abstain: false, why: '两条在更高一层是一件事',
      add: [], revise: [], tension: [], resolve: [],
      ascend: [{ from: [aId, bId], text: '我不需要一下子赢过乱，只要每天还愿意动一下，日子就会继续', refs: ['r1', 'r2'], counters: [], why: '一个说第一步，一个说长期，合起来是同一个活法' }],
    },
  });
  assert.equal(result.reading.ascended.length, 1);
  const parent = result.store.beliefs.find((belief) => belief.kind === 'ascended');
  assert.ok(parent);
  assert.equal(parent.status, 'standing');
  assert.deepEqual(parent.from, [aId, bId]);
  const children = result.store.beliefs.filter((belief) => belief.id === aId || belief.id === bId);
  assert.equal(children.length, 2, '子信念不删除');
  assert.equal(children.every((child) => child.status === 'absorbed'), true);
  assert.equal(children.every((child) => child.replacedBy === parent.id && child.absorbedBy === parent.id), true);
});

test('信念矛盾落定：resolve 只放下一方，另一方继续；不会把历史删掉', () => {
  const at = SEC(2026, 12, 18, 2, 0);
  const aId = beliefIdOf('F14-P2', '危险是真的', at - 200);
  const bId = beliefIdOf('F14-P2', '世上没有真正的危险', at - 100);
  const seed = normalizeBeliefStore({
    kind: 'belief-store', version: 'belief-store/v2',
    beliefs: [
      { id: aId, peg: 'F14-P2', face: 'F14', text: '危险是真的', at: at - 200, status: 'held', replacedBy: null, supports: ['r1'], counters: [], from: [] },
      { id: bId, peg: 'F14-P2', face: 'F14', text: '世上没有真正的危险', at: at - 100, status: 'held', replacedBy: null, supports: ['r2'], counters: [], from: [] },
    ],
    memos: [], tensions: [],
  });
  const opened = applyReflectionPlan({
    store: seed, peg: 'F14-P2', face: 'F14', at, allowedRefs: ['r1', 'r2'],
    plan: { abstain: false, why: '两句都活着', add: [], revise: [], ascend: [], resolve: [], tension: [{ a: aId, b: bId, why: '相反' }] },
  });
  assert.equal(opened.reading.tensionsOpened.length, 1);
  const tensionId = opened.reading.tensionsOpened[0].id;
  const resolved = applyReflectionPlan({
    store: opened.store, peg: 'F14-P2', face: 'F14', at: at + 100, allowedRefs: ['r1', 'r2'],
    plan: { abstain: false, why: '新证据落定', add: [], revise: [], ascend: [], tension: [], resolve: [{ id: tensionId, winner: aId, why: '经历证明危险是真的' }] },
  });
  assert.equal(resolved.reading.tensionsResolved.length, 1);
  const winner = resolved.store.beliefs.find((belief) => belief.id === aId);
  const loser = resolved.store.beliefs.find((belief) => belief.id === bId);
  assert.equal(winner.status, 'standing');
  assert.equal(loser.status, 'superseded');
  assert.equal(loser.replacedBy, aId);
  assert.equal(resolved.store.beliefs.length, 2, '历史不删除');
  assert.equal(resolved.store.tensions[0].status, 'resolved');
  assert.equal(resolved.store.tensions[0].winnerId, aId);
});

test('信念反思解析：容忍 JSON 对象后的解释文字；abstain=false 却无动作会被拒', () => {
  const survey = parseReflectSurvey('```json\n{"enough":true,"notes":"ok","patterns":[],"candidates":[]}\n```\n补充解释里就算有 {花括号} 也不影响。');
  assert.equal(survey.enough, true);
  assert.deepEqual(survey.candidates, []);
  assert.equal(survey.notes, 'ok');
  assert.throws(() => parseReflectPlan('{"abstain":false,"why":"我想说的其实已经说完了","add":[],"revise":[],"ascend":[],"tension":[],"resolve":[]}'),
    /没有任何动作/u);
});

test('信念反思失败可见：第一次阅读形状不合 ⇒ 不写库、不产生信念', async () => {
  const t = tempRoot('xinyun-belief-reflect-bad-');
  try {
    const fx = makeFixture(t, 'bad');
    const reading = await runBeliefReflection({
      runtimeDir: fx.runtimeDir, dataDir: fx.dataDir, at: fx.at,
      llm: { async complete() { return '{"not":"survey"}'; } },
    });
    assert.equal(reading.ok, false);
    assert.equal(reading.written, false);
    assert.equal(existsSync(fx.paths.beliefStoreFile), false);
    assert.equal(reading.errors.some((item) => /第一次阅读失败/u.test(item)), true);
  } finally { t.cleanup(); }
});
