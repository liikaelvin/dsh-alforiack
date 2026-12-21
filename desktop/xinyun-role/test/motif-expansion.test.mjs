import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CORE_FACE_COUNT, buildFaceTable, faceOfPeg } from '../../../app/dist/core/memory/creed-face.js';
import { parseTidyPegTable, buildTidyPrompt } from '../../../app/dist/core/memory/topic-agent-tidy-data.js';
import { tidyItemOf } from '../../../app/dist/core/memory/topic-agent-tidy-validate-item.js';
import { TOPIC_STORE_CORE_MAX, setCore } from '../../../app/dist/core/memory/topic-store.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(testDir, '..');
const productDir = resolve(packageDir, '..', '..');
const repoRoot = productDir;
const productDataDir = join(productDir, 'app', 'data');
const appDataDir = join(repoRoot, 'app', 'data');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
const motifs = readJson(join(productDataDir, 'motifs.json'));

/** 旧 F01–F12 的 36 桩逐字快照（P4a 前 HEAD=619fdf9；不得改写、删除）。 */
const OLD_FACES = [
  ['F01', '予与取', ['给得出去', '想要'], [
    ['F01-P1', '我能给出的东西'], ['F01-P2', '我做出来的东西的用处'],
    ['F01-P3', '我想要的东西'], ['F01-P4', '我开口的分寸'],
  ]],
  ['F02', '亲密', ['靠过去', '退开'], [
    ['F02-P1', '对方要不要我'], ['F02-P2', '我靠近的分寸'], ['F02-P3', '我独占的边界'],
  ]],
  ['F03', '归属', ['算这里的', '只属于自己'], [
    ['F03-P1', '我在这里的位置'], ['F03-P2', '我的人'], ['F03-P3', '我忠诚的去处'],
  ]],
  ['F04', '权力', ['让', '争'], [
    ['F04-P1', '谁说了算'], ['F04-P2', '公不公平'], ['F04-P3', '我让步的分寸'], ['F04-P4', '我争执的分寸'],
  ]],
  ['F05', '认知', ['看得清', '看不懂'], [
    ['F05-P1', '我看得清的程度'], ['F05-P2', '我学得会的把握'],
  ]],
  ['F06', '身份', ['自己怎么看', '别人怎么看'], [
    ['F06-P1', '我是谁'], ['F06-P2', '别人眼里的我'], ['F06-P3', '我眼里的自己'],
  ]],
  ['F07', '时间', ['等', '不再等'], [
    ['F07-P1', '我等的期限'], ['F07-P2', '我等下去的价值'], ['F07-P3', '我不再等的时机'],
  ]],
  ['F08', '承诺', ['守', '失'], [
    ['F08-P1', '我许下的话'], ['F08-P2', '我负责的范围'], ['F08-P3', '别人对我许下的话'],
  ]],
  ['F09', '自由', ['走', '留'], [
    ['F09-P1', '我走的理由'], ['F09-P2', '我留下的理由'],
  ]],
  ['F10', '美与创造', ['做出来', '放弃做'], [
    ['F10-P1', '我想做出来的东西'], ['F10-P2', '我好与不好的标准'], ['F10-P3', '我不值得做的事'],
  ]],
  ['F11', '超越', ['信', '疑'], [
    ['F11-P1', '比我大的东西'], ['F11-P2', '我所信的'], ['F11-P3', '我信的凭据'],
  ]],
  ['F12', '终点', ['继续', '结束'], [
    ['F12-P1', '我的存在与消失'], ['F12-P2', '我失去的'], ['F12-P3', '我继续的理由'],
  ]],
];

const expectedFaceShape = ([id, name, poles, pegs]) => ({
  id, name, poles, pegs: pegs.map(([pegId, topic]) => ({ id: pegId, topic })),
});

test('P4a：motifs.json 为 15 面/45 桩，app 与 product 副本逐字一致', () => {
  const appMotifs = readJson(join(appDataDir, 'motifs.json'));
  assert.deepEqual(motifs, appMotifs);
  assert.equal(motifs.version, 'motifs/v3');
  assert.equal(motifs.faces.length, 15);
  assert.equal(motifs.faces.reduce((n, face) => n + face.pegs.length, 0), 45);
  assert.deepEqual(motifs.counts, { faces: 15, pegs: 45 });
  assert.equal(motifs.faces[12].id, 'F13');
  assert.equal(motifs.faces[13].id, 'F14');
  assert.equal(motifs.faces[14].id, 'F15');
});

test('P4a：旧 F01–F12 及 36 桩逐字不改', () => {
  const oldFaces = motifs.faces.slice(0, 12);
  assert.deepEqual(oldFaces, OLD_FACES.map(expectedFaceShape));
  const oldTopics = oldFaces.flatMap((face) => face.pegs.map((peg) => `${peg.id}|${peg.topic}`));
  assert.equal(oldTopics.length, 36);
  assert.deepEqual(oldTopics, OLD_FACES.flatMap(([, , , pegs]) => pegs.map(([id, topic]) => `${id}|${topic}`)));
});

test('P4a：新三面 F13 日常／F14 安全/风险／F15 玩与好奇 文本精确，日常不含「我做事的分寸」', () => {
  assert.deepEqual(motifs.faces.slice(12), [
    {
      id: 'F13',
      name: '日常',
      poles: ['过得下去', '过不下去'],
      pegs: [
        { id: 'F13-P1', topic: '我每天醒来，愿不愿意面对这一天' },
        { id: 'F13-P2', topic: '我有没有把日子过下去的办法' },
        { id: 'F13-P3', topic: '我要把生活过成什么样' },
      ],
    },
    {
      id: 'F14',
      name: '安全/风险',
      poles: ['敢松下来', '总在防备'],
      pegs: [
        { id: 'F14-P1', topic: '什么让我觉得这个世界不安全' },
        { id: 'F14-P2', topic: '我最怕真的发生的事' },
        { id: 'F14-P3', topic: '我要怎样才敢真的松下来' },
      ],
    },
    {
      id: 'F15',
      name: '玩与好奇',
      poles: ['想凑近', '不想碰'],
      pegs: [
        { id: 'F15-P1', topic: '什么让我不用理由就开心' },
        { id: 'F15-P2', topic: '什么让我忍不住想凑近看' },
        { id: 'F15-P3', topic: '我什么时候会忘了时间' },
      ],
    },
  ]);
  const f13Text = JSON.stringify(motifs.faces[12]);
  assert.equal(f13Text.includes('我做事的分寸'), false);
  assert.equal(f13Text.includes('做事的分寸'), false);
  const allIds = motifs.faces.flatMap((face) => [face.id, ...face.pegs.map((peg) => peg.id)]);
  assert.equal(new Set(allIds).size, allIds.length);
});

test('P4a：旧 compiled face table 识别 15 面/45 桩，旧 12 面形状被拒且错误可见', () => {
  assert.equal(CORE_FACE_COUNT, 15);
  const table = buildFaceTable(motifs.faces);
  assert.equal(table.faces.length, 15);
  assert.equal(table.faceOfPeg.size, 45);
  assert.equal(faceOfPeg('F01-P1', table), 'F01');
  assert.equal(faceOfPeg('F13-P1', table), 'F13');
  assert.equal(faceOfPeg('F14-P2', table), 'F14');
  assert.equal(faceOfPeg('F15-P3', table), 'F15');
  assert.throws(() => buildFaceTable(motifs.faces.slice(0, 12)), /面数 12 ≠ 15/u);
  assert.throws(() => faceOfPeg('F13-P9', table), /映射不到面.*15 个面/u);
});

test('P4a：topic tidy parse 与 buildTidyPrompt 按 15 面/45 桩工作，错数报错可见', () => {
  const table = parseTidyPegTable(motifs, 'motifs.json');
  assert.equal(table.faces.length, 15);
  assert.equal(table.pegs.length, 45);
  assert.equal(table.faceById.get('F13').name, '日常');
  assert.equal(table.faceById.get('F14').name, '安全/风险');
  assert.equal(table.faceById.get('F15').name, '玩与好奇');
  assert.equal(table.byId.get('F15-P3').topic, '我什么时候会忘了时间');

  const tooFewPegs = JSON.parse(JSON.stringify(motifs));
  tooFewPegs.faces[14].pegs.pop();
  assert.throws(() => parseTidyPegTable(tooFewPegs), /桩数 44 ≠ 45/u);

  const tooFewFaces = JSON.parse(JSON.stringify(motifs));
  const moved = tooFewFaces.faces.pop();
  tooFewFaces.faces[0].pegs.push(...moved.pegs);
  assert.throws(() => parseTidyPegTable(tooFewFaces), /面数 14 ≠ 15/u);

  const prompt = buildTidyPrompt({
    body: '规则正文',
    segmentId: 'seg-p4a',
    sentences: [{ speaker: 'her', text: '我每天醒来，愿不愿意面对这一天' }],
    table,
  });
  assert.ok(prompt.includes('【甲】面表（十五个生活面'));
  assert.ok(prompt.includes('- 面 F13　日常　两端：过得下去 ⇄ 过不下去'));
  assert.ok(prompt.includes('    · F13-P1　我每天醒来，愿不愿意面对这一天'));
  assert.ok(prompt.includes('    · F15-P3　我什么时候会忘了时间'));
  assert.throws(() => buildTidyPrompt({ body: '规则正文', segmentId: 'seg', sentences: [{ text: 'x' }], table: { faces: table.faces.slice(0, 14), pegs: table.pegs } }), /15 面 45 桩/u);

  for (const file of [
    join(repoRoot, 'prompts', 'topic-merge.v22.md'),
    join(productDir, 'prompts', 'topic-merge.v22.md'),
    join(repoRoot, 'prompts', 'archive', 'topic-merge.v19.md'),
  ]) {
    const text = readFileSync(file, 'utf8');
    assert.ok(text.includes('15 面 × 45 桩'), file);
    assert.ok(text.includes('十五个生活面'), file);
    assert.ok(text.includes('motifs.json 的 45 桩里'), file);
    assert.ok(text.includes('face ∈ F01..F15'), file);
    assert.ok(text.includes('15 面 45 桩全列'), file);
    assert.equal(text.includes('36 桩'), false, file);
    assert.equal(text.includes('12 面'), false, file);
  }
});

test('P4a：topic tidy validate 接受 F13–F15 桩/面/副桩，文案为 45 桩与 F01..F15', () => {
  const table = parseTidyPegTable(motifs, 'motifs.json');
  const texts = ['我每天醒来，愿不愿意面对这一天', '什么让我觉得这个世界不安全'];
  const posOf = new Map();
  // sentences 故意留空以跳过 ⑧ 读盘（fact-check）；这里只读 ④⑤⑥⑦ 的判定与文案。
  const okItem = tidyItemOf({
    summary: '', sentences: [], face: 'F13', peg: 'F13-P1', ties: 2, also: 'F14-P1', why: '落在日常',
  }, 0, texts, table, posOf, 30);
  assert.equal(okItem.face, 'F13');
  assert.equal(okItem.peg, 'F13-P1');
  assert.equal(okItem.also, 'F14-P1');
  for (const id of ['④', '⑤', '⑥', '⑦']) {
    assert.equal(okItem.checks.find((check) => check.id === id).ok, true, `${id} 应通过`);
  }
  assert.ok(okItem.checks.find((check) => check.id === '④').name.includes('45 桩'));
  assert.ok(okItem.checks.find((check) => check.id === '④').detail.includes('F13-P1'));
  assert.ok(okItem.checks.find((check) => check.id === '⑤').detail.includes('F13'));
  assert.ok(okItem.checks.find((check) => check.id === '⑤').name.includes('F01..F15'));
  assert.ok(okItem.checks.find((check) => check.id === '⑦').detail.includes('F14-P1'));

  const badPeg = tidyItemOf({
    summary: '', sentences: [], face: 'F13', peg: 'F13-P9', ties: 0, also: '', why: '不存在',
  }, 0, texts, table, posOf, 30);
  assert.equal(badPeg.checks.find((check) => check.id === '④').ok, false);
  assert.ok(badPeg.checks.find((check) => check.id === '④').detail.includes('不在 45 桩里'));

  const badFace = tidyItemOf({
    summary: '', sentences: [], face: 'F16', peg: 'F13-P1', ties: 0, also: '', why: '面不对',
  }, 0, texts, table, posOf, 30);
  assert.equal(badFace.checks.find((check) => check.id === '⑤').ok, false);
  assert.ok(badFace.checks.find((check) => check.id === '⑤').detail.includes('不在 F01..F15 里'));
});

test('P4a：creed store 核心集上限为 15，schema maxItems 同步为 15/45', () => {
  assert.equal(TOPIC_STORE_CORE_MAX, 15);
  const schema = readJson(join(appDataDir, 'topic-store-schema.json'));
  const productSchema = readJson(join(productDataDir, 'topic-store-schema.json'));
  assert.deepEqual(schema, productSchema);
  assert.equal(schema.core.creedIds.maxItems, 15);
  assert.equal(schema.core.entryIds.maxItems, 45);
  assert.ok(schema.upstream.pegTable.includes('15 面 × 45 桩'));
  assert.equal(schema.upstream.validation.includes('36 桩'), false);
  assert.ok(schema.upstream.validation.includes('45 桩'));
  assert.ok(schema.upstream.validation.includes('F01..F15'));

  const table = parseTidyPegTable(motifs, 'motifs.json');
  const pegs = table.pegs.slice(0, 16);
  const items = pegs.map((peg, index) => ({
    id: `creed:${peg.id}#1`,
    peg: peg.id,
    claim: `面 ${peg.faceId} 的信念 ${String(index + 1)}`,
    supports: [],
    counters: [],
    status: 'standing',
    since: 1,
    omen: { kind: '表态', at: 1, segmentId: 'seg' },
    history: [],
  }));
  const store = {
    pegs: [],
    unpegged: { items: [], expireAt: 0 },
    tooGenericPool: { items: [] },
    creeds: { items, guesses: [], updatedAt: 0 },
  };
  const fifteen = items.slice(0, 15).map((item) => item.id);
  const accepted = setCore(store, [], 123, { creedIds: fifteen, source: 'motif-expansion' });
  assert.equal(accepted.core.creedIds.length, 15);
  assert.deepEqual(accepted.core.creedIds, fifteen);
  assert.throws(
    () => setCore(store, [], 123, { creedIds: items.map((item) => item.id), source: 'motif-expansion' }),
    /核心集超上限.*15/u,
  );
});
