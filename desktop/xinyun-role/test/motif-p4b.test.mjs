import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CORE_FACE_COUNT,
  buildFaceTable,
  candidateOf,
  electCoresByFace,
  faceOfPeg,
} from '../../../app/dist/core/memory/creed-face.js';
import { promoteCore } from '../../../app/dist/core/memory/creed-store.js';
import { electBeliefFaces } from '../../../app/dist/core/memory/belief-face.js';
import { beliefStoreOf, emptyBeliefStore } from '../../../app/dist/core/memory/belief.js';
import { recomputeAxes } from '../../../app/dist/core/memory/creed-growth.js';
import { entryIdOf } from '../../../app/dist/core/memory/topic-store.js';
import { parseTidyPegTable } from '../../../app/dist/core/memory/topic-agent-tidy-data.js';
import { maintainCore, readTopicStore, writeTopicStore } from '../../../app/dist/adapters/topic-store-file.js';
import { PROFILE_AXES, dataDir, tempRoot } from './_fixtures.mjs';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(testDir, '..');
const productDir = resolve(packageDir, '..', '..');
const repoRoot = productDir;
const productDataDir = join(productDir, 'app', 'data');
const appDataDir = join(repoRoot, 'app', 'data');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
// belief-growth 的编译件在载入时按 cwd 读 app/data/preset-axis.json（旧口径）；这里显式切到仓库根载入再切回。
const previousCwd = process.cwd();
process.chdir(repoRoot);
const { axisIdsOf, rebaseBeliefBaseline } = await import('../../../app/dist/adapters/belief-growth.js');
process.chdir(previousCwd);
const motifs = readJson(join(dataDir, 'motifs.json'));
const table = buildFaceTable(motifs.faces);
const tidyTable = parseTidyPegTable(motifs, 'motifs.json');
const NOW = 2000000000;
const SINCE = NOW - 40 * 86400 * 1000;

function promoteParamsOf() {
  const raw = readJson(join(appDataDir, 'creed.json')).params.promote;
  return {
    supportsLead: raw.supportsLead.value,
    countersMax: raw.countersMax.value,
    holdDays: raw.holdDays.value,
    coresPerFace: raw.coresPerFace.value,
    daySeconds: raw.daySeconds.value,
  };
}

function creedOf(id, peg, overrides = {}) {
  return {
    id,
    peg,
    claim: `面 ${peg} 的信念`,
    supports: ['s1', 's2', 's3', 's4', 's5'],
    counters: [],
    status: 'standing',
    since: SINCE,
    omen: { kind: '表态', at: SINCE, segmentId: 's1' },
    history: [],
    ...overrides,
  };
}

function beliefOf(id, peg, face, overrides = {}) {
  return {
    id,
    peg,
    face,
    text: `面 ${face} 的信念 ${id}`,
    at: SINCE,
    since: SINCE,
    supports: ['r1', 'r2', 'r3', 'r4', 'r5'],
    counters: [],
    status: 'candidate',
    replacedBy: null,
    ...overrides,
  };
}

test('P4b：15 面 45 桩面表；旧 F01–F12 的 36 桩仍映射，F13–F15 新桩映射到各自面', () => {
  assert.equal(CORE_FACE_COUNT, 15);
  assert.equal(table.faces.length, 15);
  assert.equal(table.faceOfPeg.size, 45);

  const oldFaces = motifs.faces.slice(0, 12);
  const oldPegs = oldFaces.flatMap((face) => face.pegs.map((peg) => [face.id, peg.id]));
  assert.equal(oldPegs.length, 36);
  for (const [faceId, pegId] of oldPegs) {
    assert.equal(table.faceOfPeg.get(pegId), faceId);
    assert.equal(faceOfPeg(pegId, table), faceId);
  }

  for (const faceId of ['F13', 'F14', 'F15']) {
    const face = motifs.faces.find((row) => row.id === faceId);
    assert.ok(face, `缺 ${faceId}`);
    assert.equal(face.pegs.length, 3);
    for (const peg of face.pegs) assert.equal(faceOfPeg(peg.id, table), faceId);
  }
  assert.equal(faceOfPeg('F13-P1', table), 'F13');
  assert.equal(faceOfPeg('F13-P2', table), 'F13');
  assert.equal(faceOfPeg('F13-P3', table), 'F13');
  assert.equal(faceOfPeg('F14-P1', table), 'F14');
  assert.equal(faceOfPeg('F14-P2', table), 'F14');
  assert.equal(faceOfPeg('F14-P3', table), 'F14');
  assert.equal(faceOfPeg('F15-P1', table), 'F15');
  assert.equal(faceOfPeg('F15-P2', table), 'F15');
  assert.equal(faceOfPeg('F15-P3', table), 'F15');
});

test('P4b：F13–F15 新桩候选与面内选核可产生新面核心（electCoresByFace/promoteCore）', () => {
  const params = promoteParamsOf();
  const c13 = creedOf('creed:F13-P1#1', 'F13-P1');
  const c14 = creedOf('creed:F14-P2#1', 'F14-P2');
  const c15 = creedOf('creed:F15-P3#1', 'F15-P3');
  assert.equal(candidateOf(c13, params, NOW, table).eligible, true);
  assert.equal(candidateOf(c13, params, NOW, table).face, 'F13');
  assert.equal(candidateOf(c14, params, NOW, table).face, 'F14');
  assert.equal(candidateOf(c15, params, NOW, table).face, 'F15');

  const pool = { items: [c13, c14, c15], guesses: [], updatedAt: 0 };
  const elected = electCoresByFace({ pool, params, now: NOW, table });
  assert.deepEqual(elected.core.creedIds, ['creed:F13-P1#1', 'creed:F14-P2#1', 'creed:F15-P3#1']);
  assert.deepEqual(elected.core.pegIds, ['F13-P1', 'F14-P2', 'F15-P3']);
  const winnersByFace = Object.fromEntries(elected.faces.map((face) => [face.face, face.winners]));
  assert.deepEqual(winnersByFace.F13, ['creed:F13-P1#1']);
  assert.deepEqual(winnersByFace.F14, ['creed:F14-P2#1']);
  assert.deepEqual(winnersByFace.F15, ['creed:F15-P3#1']);
  assert.equal(elected.emptyFaces.length, 12);
  for (const faceId of ['F13', 'F14', 'F15']) assert.equal(elected.emptyFaces.includes(faceId), false);

  const promoted = promoteCore(pool, params, NOW, table);
  assert.deepEqual(promoted.promoted.map((item) => item.face).sort(), ['F13', 'F14', 'F15']);
  assert.deepEqual(promoted.core.creedIds, elected.core.creedIds);
});

test('P4b：belief-face 面内选举接受 F13–F15 的面与信念，选出新面当前核', () => {
  const params = promoteParamsOf();
  const seed = beliefStoreOf({
    kind: 'belief-store',
    version: 'belief-store/v1',
    beliefs: [
      beliefOf('bel:f13', 'F13-P2', 'F13'),
      beliefOf('bel:f14', 'F14-P1', 'F14'),
      beliefOf('bel:f15', 'F15-P1', 'F15'),
    ],
    memos: [],
  });
  assert.equal(seed.beliefs.length, 3);
  assert.deepEqual(seed.beliefs.map((row) => row.face), ['F13', 'F14', 'F15']);

  const result = electBeliefFaces({
    beliefs: seed.beliefs,
    store: seed,
    faceOfPeg: (peg) => table.faceOfPeg.get(peg) ?? '',
    faceIds: table.faces.map((face) => face.id),
    params,
    now: NOW,
  });
  assert.equal(result.faces.length, 15);
  const byFace = Object.fromEntries(result.faces.map((face) => [face.face, face]));
  assert.deepEqual(byFace.F13.winners, ['bel:f13']);
  assert.deepEqual(byFace.F14.winners, ['bel:f14']);
  assert.deepEqual(byFace.F15.winners, ['bel:f15']);
  assert.equal(result.changed, true);
  assert.equal(result.store.beliefs.length, 3);
  for (const id of ['bel:f13', 'bel:f14', 'bel:f15']) {
    assert.equal(result.store.beliefs.find((row) => row.id === id).status, 'standing');
  }
  for (const faceId of ['F01', 'F02', 'F12']) assert.deepEqual(byFace[faceId].winners, []);
});

test('P4b：新面信念的 push 可经 15 轴成长重算回写 P7（recomputeAxes/rebaseBeliefBaseline）', () => {
  const axisFile = join(appDataDir, 'preset-axis.json');
  const axisIds = axisIdsOf(axisFile);
  assert.equal(axisIds.length, 15);
  assert.equal(axisIds.includes('P7'), true);
  assert.deepEqual(axisIds, Object.keys(PROFILE_AXES));

  const belief = { id: 'bel:f13-growth', status: 'standing', affectionPush: { P7: 20, P6: -10 } };
  const axes = recomputeAxes(
    PROFILE_AXES,
    { creedIds: [belief.id] },
    [belief],
    { axisIds },
  );
  assert.equal(axes.axes.P7, PROFILE_AXES.P7 + 20);
  assert.equal(axes.axes.P6, PROFILE_AXES.P6 - 10);
  assert.equal(Object.keys(axes.axes).length, 15);
  assert.equal(axes.skipped.length, 0);

  const rebased = rebaseBeliefBaseline({
    params: { axes: PROFILE_AXES },
    creeds: [{ id: belief.id, status: 'standing', affectionPush: { P7: 20 } }],
    coreIds: [belief.id],
    axisIds,
  });
  assert.equal(rebased.axisValues.P7, PROFILE_AXES.P7 + 20);
  assert.equal(Object.keys(rebased.axisValues).length, 15);
  assert.equal(typeof rebased.personaAxes.P7, 'number');
});

test('P4b：旧档案无新桩信念/核心时保持空着，不自动补造（空信念库与旧 12 面 store）', () => {
  const params = promoteParamsOf();

  // 空信念库：15 面逐面选举全空，不产生任何信念。
  const empty = emptyBeliefStore();
  const emptyElection = electBeliefFaces({
    beliefs: empty.beliefs,
    store: empty,
    faceOfPeg: (peg) => table.faceOfPeg.get(peg) ?? '',
    faceIds: table.faces.map((face) => face.id),
    params,
    now: NOW,
  });
  assert.equal(emptyElection.faces.length, 15);
  assert.equal(emptyElection.faces.every((face) => face.winners.length === 0), true);
  assert.equal(emptyElection.changed, false);
  assert.equal(emptyElection.store.beliefs.length, 0);
  for (const faceId of ['F13', 'F14', 'F15']) {
    assert.deepEqual(emptyElection.faces.find((face) => face.face === faceId).winners, []);
  }

  // 旧 12 面 store 形态：只有旧 F01–F12 的 36 桩与旧桩上的信念；维护后新三面仍空着、不补桩/不补信念。
  const t = tempRoot('xinyun-p4b-old-store-');
  try {
    const file = join(t.dir, 'topic-store.json');
    const oldFaces = motifs.faces.slice(0, 12);
    assert.equal(oldFaces.length, 12);
    const entries = [1, 2, 3, 4, 5].map((index) => ({
      segmentId: `s${String(index)}`,
      summary: `旧桩经历 ${String(index)}`,
      sentences: [1],
      at: SINCE + index * 1000,
      ties: 0,
    }));
    const pegs = oldFaces.flatMap((face) => face.pegs.map((peg) => ({
      peg: peg.id,
      topic: peg.topic,
      entries: peg.id === 'F01-P1' ? entries : [],
    })));
    assert.equal(pegs.length, 36);
    const supports = entries.map((entry) => entryIdOf('F01-P1', entry));
    const oldCreed = {
      id: 'creed:F01-P1#1',
      peg: 'F01-P1',
      claim: '我给出的东西总有价值',
      supports,
      counters: [],
      status: 'standing',
      since: SINCE,
      omen: { kind: '表态', at: SINCE, segmentId: 's1' },
      history: [],
    };
    writeTopicStore(file, {
      pegs,
      unpegged: { items: [], expireAt: SINCE },
      tooGenericPool: { items: [] },
      rawRecords: [],
      blocks: [],
      creeds: { items: [oldCreed], guesses: [], updatedAt: SINCE },
      core: { creedIds: [], entryIds: [], pegIds: [], updatedAt: SINCE },
    });

    const opened = readTopicStore(file, tidyTable);
    assert.equal(opened.store.pegs.length, 36, '旧 12 面 store 可读，不补新桩');
    assert.equal(opened.store.pegs.some((node) => /^F1[345]-/u.test(node.peg)), false);

    const maintained = maintainCore({
      store: opened.store,
      file,
      now: NOW,
      promoteParams: params,
      demoteParams: { idleMs: 30 * 86400 * 1000 },
      faceTable: table,
    });
    assert.deepEqual(maintained.promoted, ['creed:F01-P1#1']);
    for (const faceId of ['F13', 'F14', 'F15']) {
      assert.equal(maintained.promote.emptyFaces.includes(faceId), true);
    }
    const after = readTopicStore(file, tidyTable).store;
    assert.equal(after.pegs.length, 36);
    assert.equal(after.pegs.some((node) => /^F1[345]-/u.test(node.peg)), false, '不得自动补造新面桩结点');
    assert.deepEqual(after.core.creedIds, ['creed:F01-P1#1']);
    assert.equal(after.creeds.items.length, 1);
    assert.equal(after.creeds.items.some((item) => /^F1[345]-/u.test(item.peg)), false, '不得自动补造新面信念');
  } finally {
    t.cleanup();
  }
});

test('P4b：topic-store schema maxItems 为 15/45，app 与 product 副本一致', () => {
  const schema = readJson(join(appDataDir, 'topic-store-schema.json'));
  const productSchema = readJson(join(productDataDir, 'topic-store-schema.json'));
  assert.deepEqual(schema, productSchema);
  assert.equal(schema.core.creedIds.maxItems, 15);
  assert.equal(schema.core.entryIds.maxItems, 45);
});
