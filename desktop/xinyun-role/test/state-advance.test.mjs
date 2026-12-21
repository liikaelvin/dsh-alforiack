import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { advanceSnapshotState, STATE_ADVANCE_SCHEMA, TurnCommitter } from '../index.js';
import { decayFactorOf, recoveryMultiplierOf } from '../../../app/dist/core/numeric/emotion-dynamics.js';
import { EMOTION10_PERSISTENT, acceptanceOf, approachOf, distanceOf } from '../../../app/dist/core/emotion10.js';
import { derivedRowsLive } from '../../../app/dist/core/derive/live-derived.js';
import { readVadLoads } from '../../../app/dist/core/numeric/vad-loads.js';
import { tempRoot, dataDir, makeStore, makeMachine, runThrough, makeIo } from './_fixtures.mjs';
import { xinyunPaths } from '../lib/archive-store.js';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const halfLifeSpec = readJson(join(dataDir, 'emotion-half-life.json'));
const vadLoads = readVadLoads(join(dataDir, 'vad-loads.json'));

/** 取自真实档案 snapshot 的形状（preset 无 values、initParams.personaAxes.P2、restingDrift.rest）。 */
const REAL_EMOTION = {
  emo_joy: 0.401714885112783,
  emo_sadness: 0.14141801103732377,
  emo_acceptance: 0.29539345815753326,
  emo_disgust: 0.0021187087240224535,
  emo_fear: 0.14871075386127283,
  emo_anger: 0.019641487047435572,
  emo_surprise: 0,
  emo_relief: 0,
  emo_approach: 0.5747985685592489,
  emo_distance: 0,
};
const REAL_REST = {
  emo_joy: 0.3181203683116945,
  emo_sadness: 0.20394562519252876,
  emo_acceptance: 0.3007680991708472,
  emo_disgust: 0.02300124595810873,
  emo_fear: 0.1468539082209962,
  emo_anger: 0.02,
  emo_surprise: 0.20149999999999998,
  emo_relief: 0.5041789651669074,
  emo_approach: 0.3457227086115048,
  emo_distance: 0.02,
};
const REAL_DRIFT = {
  emo_joy: 0.0011203683116944602,
  emo_sadness: 0.0024456251925287662,
  emo_acceptance: 0.00026809917084721034,
  emo_disgust: 0.00300124595810873,
  emo_fear: -0.005146091779003783,
  emo_anger: -0.002550698766548752,
  emo_surprise: 0,
  emo_relief: 0.004178965166907432,
  emo_approach: -0.00427729138849517,
  emo_distance: -0.00017473162944795767,
};
const BASE_SNAPSHOT = {
  schema: 'snapshot/1',
  classId: 'RLRRRRRL',
  preset: { version: 'preset-gen/v8', pending: ['appr_asem_weight', 'appr_bias'] },
  character: {
    archive: {
      name: '小云',
      self_claim: '我',
      birthday: '2006-03-04',
      user_name: '',
      user_gender: '男',
      user_birth_month: '',
    },
    emotion: { ...REAL_EMOTION },
    affection: {
      aff_intimacy: 0.7821337441276396,
      aff_commitment: 0.6006382551576195,
      aff_trust: 0.4606295507079941,
      aff_attach_anx: 0.33060795810737154,
      aff_attach_avo: 0.17849468851837627,
    },
    memory: { count: 0 },
    restingDrift: {
      version: 'resting-drift/v1',
      basis: 'init+current-drift',
      dims: 10,
      drift: { ...REAL_DRIFT },
      rest: { ...REAL_REST },
      gaps: [],
      clamped: [],
    },
    derived: {
      valence: 0.2745147426651644,
      ambivalence: 0.07737338193687823,
      arousal: 0.14871075386127283,
    },
    expression: {
      actionDensity: 0.4,
      metaphorTemperature: 0.7596492560915733,
      selfDisclosure: 0.607410117968542,
      initiative: 0.7389087775584188,
      addressForm: '默认',
    },
  },
  world: { nature: '内陆平原', civ: '乡镇', description: '', sync: true },
  at: 1796805145,
  turn: 3,
  initParams: {
    version: 'init-params/v1',
    at: 1796805005,
    classId: 'RLRRRRRL',
    axes: { S1: 67, S2: -33, S3: 67, S4: 100, S5: 100, S6: 67, S7: 33, S8: -33, P1: -33, P2: -33, P3: 33, P4: 33, P5: 67, P6: -33, P7: 33 },
    axisValues: { S1: 67, S2: -33, S3: 67, S4: 100, S5: 100, S6: 67, S7: 33, S8: -33, P1: -33, P2: -33, P3: 33, P4: 33, P5: 67, P6: -33, P7: 33 },
    personaAxes: { P1: 0.335, P2: 0.335, P3: 0.665, P4: 0.665, P5: 0.835, P6: 0.335, P7: 0.665 },
    resting: { ...REAL_REST },
    affectionBase: {
      aff_intimacy: 0.765,
      aff_commitment: 0.595,
      aff_trust: 0.425,
      aff_attach_anx: 0.33537,
      aff_attach_avo: 0.1814,
    },
  },
  gates: {},
  gaps: [],
};

function makeSnapshot(mutator) {
  const snapshot = structuredClone(BASE_SNAPSHOT);
  if (typeof mutator === 'function') mutator(snapshot);
  return snapshot;
}

function assertClose(actual, expected, epsilon = 1e-12, message = '') {
  assert.equal(Number.isFinite(actual), true, `${message} actual 非有限数：${String(actual)}`);
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message} 期望 ${expected}，实际 ${actual}（差 ${Math.abs(actual - expected)}）`);
}

function expectedEmotion(snapshot, dt) {
  const p2 = snapshot?.initParams?.personaAxes?.P2;
  const multiplier = Number.isFinite(p2) ? recoveryMultiplierOf(p2, halfLifeSpec) : 1;
  const out = {};
  for (const dim of EMOTION10_PERSISTENT) {
    const current = snapshot.character.emotion[dim];
    const resting = snapshot.character.restingDrift.rest[dim];
    const tauMinutes = halfLifeSpec.dims[dim].tauMinutes * multiplier;
    const factor = decayFactorOf(tauMinutes, dt);
    out[dim] = Math.min(1, Math.max(0, resting + (current - resting) * factor));
  }
  // 关系向度由上一轮感情＋本轮情绪现算（与 state-advance 共用原函数），覆盖纯回落结果。
  const prevAff = snapshot.character.affection;
  if (prevAff) {
    try {
      out.emo_acceptance = acceptanceOf({ affection: prevAff, levels: out });
      out.emo_approach = approachOf({ affection: prevAff, levels: out });
      out.emo_distance = distanceOf({ affection: prevAff, levels: out });
    } catch { /* 缺维时保持回落结果（state-advance 同样保留并记 gap） */ }
  }
  return { multiplier, out };
}

function expectedDerived(emotion) {
  const rows = derivedRowsLive({ values: emotion, inputs: { vad: vadLoads } });
  assert.equal(rows.status, 'rows');
  const byId = new Map(rows.rows.map((row) => [row.id, row]));
  return {
    valence: byId.get('emo_valence').value,
    ambivalence: byId.get('emo_ambivalence').value,
    arousal: byId.get('emo_arousal').value,
  };
}

const approvedValues = readJson(join(dataDir, 'approved-values-stage3.json'));
const AFF_REGRESSION_RATE = approvedValues.values.find((row) => row.id === 'aff.regression_coefficient').value;
const AFF_BOUNDS = {
  aff_intimacy: [-1, 1],
  aff_commitment: [-1, 1],
  aff_trust: [-1, 1],
  aff_longing: [0, 1],
  aff_attach_anx: [0.24, 0.614],
  aff_attach_avo: [0.122, 0.518],
};

/** 原 affectionStep 的回归量 `-displacement × rate`（rate＝每小时系数 × Δt/3600）＋染色（expectation）＋边界钳制。 */
function expectedAffection(snapshot, dt, expectationDelta = {}) {
  const base = snapshot.initParams.affectionBase;
  const current = snapshot.character.affection;
  const rate = AFF_REGRESSION_RATE * (dt / 3600);
  const out = {};
  for (const dim of Object.keys(base)) {
    const value = current[dim];
    let next = value + (base[dim] - value) * rate + (expectationDelta[dim] ?? 0);
    const band = AFF_BOUNDS[dim];
    if (band !== undefined) next = Math.min(band[1], Math.max(band[0], next));
    out[dim] = next;
  }
  return out;
}

async function sealedArchive() {
  const t = tempRoot('xinyun-state-advance-');
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, archive };
}

function writeSnapshot(archive, snapshot) {
  const paths = xinyunPaths(archive.runtimeDir);
  writeFileSync(paths.snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  return paths;
}

function commitInput(archive, overrides = {}) {
  return {
    archiveId: archive.archiveId,
    sessionId: 'sess-state',
    messageId: 'msg-1',
    userMessage: '你好呀',
    speech: '我在这里陪着你',
    maxReplyChars: 150,
    ...overrides,
  };
}

// ── 1) 纯函数：Δt=3600 回落、夹值、派生重算、其余保留记 gap ───────────────────

test('M2-B2 state-advance：Δt=3600 按核心 τ 与 P2 乘数回落并夹 0..1，派生与表达重算，感情按 Δt 回归基线', () => {
  const snapshot = makeSnapshot();
  const before = structuredClone(snapshot);
  const at = snapshot.at + 3600;
  const { snapshot: next, reading } = advanceSnapshotState({ snapshot, atEpochSeconds: at, dataDir });

  assert.equal(reading.schema, STATE_ADVANCE_SCHEMA);
  assert.equal(reading.status, 'applied');
  assert.equal(reading.applied, true);
  assert.equal(reading.reason, null);
  assert.equal(reading.previousAt, snapshot.at);
  assert.equal(reading.at, at);
  assert.equal(reading.deltaSeconds, 3600);

  const expected = expectedEmotion(snapshot, 3600);
  assert.equal(reading.emotion.applied, true);
  assert.equal(reading.emotion.preserved, false);
  assert.equal(reading.emotion.multiplier, expected.multiplier);
  assert.deepEqual(reading.emotion.recovery, { status: 'given', t: 0.335 });
  assert.deepEqual(reading.emotion.instantDims, ['emo_surprise']);
  assert.equal(reading.emotion.skippedDims.length, 0);
  assert.equal(reading.relationImpulse?.applied, true, '关系向度（接纳/趋近/疏离）应由上一轮感情重算');
  assert.equal(typeof reading.relationImpulse.values.emo_approach, 'number');

  for (const dim of Object.keys(snapshot.character.emotion)) {
    if (dim === 'emo_surprise') {
      assert.equal(next.character.emotion[dim], snapshot.character.emotion[dim], '瞬时维不参与回落');
      continue;
    }
    assertClose(next.character.emotion[dim], expected.out[dim], 1e-12, dim);
    assert.ok(next.character.emotion[dim] >= 0 && next.character.emotion[dim] <= 1, `${dim} 必须夹在 0..1`);
    assert.ok(Number.isFinite(reading.emotion.dims[dim].factor));
  }
  assert.deepEqual(reading.emotion.dims.emo_surprise, undefined);

  const derivedExpected = expectedDerived(next.character.emotion);
  assert.equal(reading.derived.applied, true);
  assert.equal(reading.derived.preserved, false);
  for (const key of ['valence', 'ambivalence', 'arousal']) {
    assertClose(next.character.derived[key], derivedExpected[key], 1e-12, `derived.${key}`);
    assertClose(reading.derived.values[key], derivedExpected[key], 1e-12, `reading.derived.${key}`);
  }

  const expectedAff = expectedAffection(snapshot, 3600);
  assert.equal(reading.affection.applied, true);
  assert.equal(reading.affection.preserved, false);
  assert.equal(reading.affection.status, 'applied');
  assert.equal(reading.affection.reason, null);
  assert.equal(reading.affection.deltaSeconds, 3600);
  for (const [dim, value] of Object.entries(expectedAff)) {
    assertClose(next.character.affection[dim], value, 1e-12, `affection.${dim}`);
    assertClose(reading.affection.dims[dim].to, value, 1e-12, `reading.affection.${dim}`);
    assert.equal(reading.affection.dims[dim].from, snapshot.character.affection[dim]);
  }
  assert.equal(next.character.affection.aff_longing, undefined, '无驱动值时 aff_longing 按原函数跳过（不补 0）');
  assert.equal(reading.affection.skipped.some((row) => row.id === 'aff_longing'), true);
  assert.ok(reading.affection.gaps.some((gap) => gap.includes('aff_longing') && gap.includes('跳过')));

  assert.equal(reading.expression.applied, true, 'expression 由 classId 按原口径现算');
  assert.equal(reading.expression.preserved, false);
  assert.equal(Number.isFinite(next.character.expression.actionDensity), true);

  assert.equal(reading.gaps.some((gap) => /affection/.test(gap) && /未推进/.test(gap)), false, 'affection 已推进，不得再记未推进 gap');
  assert.equal(reading.gaps.some((gap) => /expression/.test(gap) && /未重算/.test(gap)), false, 'expression 已按原口径重算，不再记 gap');

  assert.deepEqual(snapshot, before, '不得修改入参 snapshot');
  assert.deepEqual(next.preset, before.preset, '不得发明 preset.values');
});

test('M2-B2 state-advance：越界值回落结果仍夹 0..1', () => {
  const snapshot = makeSnapshot((s) => {
    s.character.emotion.emo_joy = 2;
    s.character.restingDrift.rest.emo_joy = 0.9;
    s.character.emotion.emo_sadness = -1;
    s.character.restingDrift.rest.emo_sadness = 0.1;
  });
  const { snapshot: next, reading } = advanceSnapshotState({
    snapshot, atEpochSeconds: snapshot.at + 60, dataDir,
  });
  assert.equal(reading.status, 'applied');
  assert.equal(next.character.emotion.emo_joy, 1, '上溢出夹到 1');
  assert.equal(next.character.emotion.emo_sadness, 0, '下溢出夹到 0');
  assert.ok(Object.values(next.character.emotion).every((value) => value >= 0 && value <= 1));
});

test('M2-B2 state-advance：真实档案 snapshot 形状兼容（preset 无 values、personaAxes.P2、restingDrift.rest）', () => {
  const snapshot = makeSnapshot();
  assert.equal(snapshot.preset.values, undefined);
  assert.equal(snapshot.preset.version, 'preset-gen/v8');
  assert.equal(snapshot.initParams.personaAxes.P2, 0.335);
  assert.equal(snapshot.character.restingDrift.rest.emo_joy, 0.3181203683116945);

  const { snapshot: next, reading } = advanceSnapshotState({
    snapshot, atEpochSeconds: snapshot.at + 3600, dataDir,
  });
  assert.equal(reading.status, 'applied');
  assert.equal(reading.emotion.recovery.t, 0.335);
  assert.equal(reading.emotion.multiplier, recoveryMultiplierOf(0.335, halfLifeSpec));
  assert.equal(Object.keys(reading.emotion.dims).length, 9);
  assert.equal(reading.emotion.dims.emo_surprise, undefined);
  assert.equal(next.character.emotion.emo_surprise, 0);
  const expectedAff = expectedAffection(snapshot, 3600);
  assert.equal(reading.affection.applied, true);
  for (const [dim, value] of Object.entries(expectedAff)) {
    assertClose(next.character.affection[dim], value, 1e-12, `affection.${dim}`);
  }
  assert.equal(reading.expression.applied, true);
  assert.equal(Number.isFinite(next.character.expression.actionDensity), true);
  assert.equal(reading.derived.applied, true);
  for (const key of ['valence', 'ambivalence', 'arousal']) {
    assert.equal(Number.isFinite(next.character.derived[key]), true, `derived.${key} 必须是有限数`);
  }
  assert.equal(reading.gaps.some((gap) => gap.includes('P2') && gap.includes('缺')), false, '有 P2 时不得报 P2 缺');
  assert.equal(reading.gaps.some((gap) => gap.includes('静息')), false, '有 restingDrift.rest 时不得报静息缺');
});

test('M2-B2 state-advance：缺显式静息表时优先用 initParams.resting；无 initParams 仍按 classId 现算兼容', async () => {
  const fromInit = makeSnapshot((s) => {
    delete s.character.restingDrift;
    delete s.character.resting;
    delete s.classId;
    s.initParams.resting = { ...s.initParams.resting, emo_joy: 0.4 };
  });
  const r1 = advanceSnapshotState({ snapshot: fromInit, atEpochSeconds: fromInit.at + 3600, dataDir });
  assert.equal(r1.reading.status, 'applied');
  assert.equal(r1.reading.emotion.dims.emo_joy.resting, 0.4, '静息表取自 initParams.resting');
  assert.equal(Number.isFinite(r1.snapshot.character.emotion.emo_joy), true);

  const legacy = makeSnapshot((s) => {
    delete s.character.restingDrift;
    delete s.character.resting;
    delete s.initParams;
  });
  const r2 = advanceSnapshotState({ snapshot: legacy, atEpochSeconds: legacy.at + 3600, dataDir });
  assert.equal(r2.reading.status, 'applied');
  const { emotionInitOfBits } = await import('../../../app/dist/core/init/snapshot-emotion.js');
  const computed = emotionInitOfBits([...legacy.classId]).base;
  assert.equal(r2.reading.emotion.dims.emo_joy.resting, computed.emo_joy, '旧行为：无 initParams 时仍由 classId 现算静息');
});

// ── 2) Δt=0 恒等与分段 Δt ───────────────────────────────────────────────────

test('M2-B2 state-advance：Δt=0 恒等不推进不记 gap；分段 Δt 与一次总 Δt 结果一致', () => {
  const snapshot = makeSnapshot();

  const zero = advanceSnapshotState({ snapshot, atEpochSeconds: snapshot.at, dataDir });
  assert.equal(zero.snapshot, snapshot, 'Δt=0 返回原快照（恒等）');
  assert.equal(zero.reading.status, 'skipped');
  assert.equal(zero.reading.applied, false);
  assert.equal(zero.reading.reason, 'no-elapsed-time');
  assert.equal(zero.reading.deltaSeconds, 0);
  assert.deepEqual(zero.reading.gaps, [], 'Δt=0 不得产生缺参数 gap');

  const direct = advanceSnapshotState({ snapshot, atEpochSeconds: snapshot.at + 3600, dataDir });
  const first = advanceSnapshotState({ snapshot, atEpochSeconds: snapshot.at + 1800, dataDir });
  assert.equal(first.reading.status, 'applied');
  assert.equal(first.reading.deltaSeconds, 1800);

  const midSnapshot = { ...first.snapshot, at: snapshot.at + 1800 };
  const second = advanceSnapshotState({ snapshot: midSnapshot, atEpochSeconds: snapshot.at + 3600, dataDir });
  assert.equal(second.reading.status, 'applied');
  assert.equal(second.reading.deltaSeconds, 1800);

  // 关系向度（接纳/趋近/疏离）每轮由上一轮感情现算 ⇒ 分段与一次总 Δt 不再逐位相等（反馈腿）；其余持续维与衰减可组合性仍成立。
  const feedbackDims = new Set(['emo_acceptance', 'emo_approach', 'emo_distance']);
  for (const dim of EMOTION10_PERSISTENT) {
    if (feedbackDims.has(dim)) continue;
    assertClose(second.snapshot.character.emotion[dim], direct.snapshot.character.emotion[dim], 1e-12, `分段 ${dim}`);
  }
  assert.equal(typeof second.snapshot.character.emotion.emo_approach, 'number');
  assert.equal(typeof second.snapshot.character.emotion.emo_distance, 'number');
  // derived 由含反馈腿的情绪现算，分段与一次总 Δt 同样不强求逐位相等；只验证非空有限。
  for (const key of ['valence', 'ambivalence', 'arousal']) {
    assert.equal(Number.isFinite(second.snapshot.character.derived[key]), true);
    assert.equal(Number.isFinite(direct.snapshot.character.derived[key]), true);
  }
});

// ── 3) 缺参数 / 缺 at / 时钟回拨：保留原值并记 gap，不发明默认值 ───────────────

test('M2-B2 state-advance：缺 P2 记 gap 并按核心口径倍率 1.0 回落；P2 越界拒绝回落并记 gap', () => {
  const noP2 = makeSnapshot((s) => { delete s.initParams.personaAxes.P2; });
  const result = advanceSnapshotState({ snapshot: noP2, atEpochSeconds: noP2.at + 3600, dataDir });
  assert.equal(result.reading.status, 'applied');
  assert.equal(result.reading.emotion.multiplier, 1);
  assert.equal(result.reading.emotion.recovery.status, 'missing');
  assert.ok(result.reading.gaps.some((gap) => gap.includes('P2') && gap.includes('缺')));
  const expected = expectedEmotion(noP2, 3600);
  for (const dim of EMOTION10_PERSISTENT) {
    assertClose(result.snapshot.character.emotion[dim], expected.out[dim], 1e-12, `缺 P2 ${dim}`);
  }

  const badP2 = makeSnapshot((s) => { s.initParams.personaAxes.P2 = 2; });
  const rejected = advanceSnapshotState({ snapshot: badP2, atEpochSeconds: badP2.at + 3600, dataDir });
  assert.equal(rejected.reading.status, 'applied');
  assert.equal(rejected.reading.emotion.applied, false, 'P2 越界 ⇒ 情绪不回落');
  assert.deepEqual(rejected.snapshot.character.emotion, badP2.character.emotion, '情绪保留原值');
  assert.deepEqual(rejected.snapshot.character.derived, badP2.character.derived, '派生保留原值');
  assert.deepEqual(rejected.snapshot.character.expression, badP2.character.expression, '表达保留原值');
  assert.ok(rejected.reading.gaps.some((gap) => /乘数/.test(gap) && gap.includes('P2')));
  // affection 独立于 P2：仍按真实 Δt 回归（不因为情绪乘数失败被静默跳过）。
  assert.equal(rejected.reading.affection.applied, true);
  const expectedAff = expectedAffection(badP2, 3600);
  for (const [dim, value] of Object.entries(expectedAff)) {
    assertClose(rejected.snapshot.character.affection[dim], value, 1e-12, `P2 越界 affection.${dim}`);
  }
});

test('M2-B2 state-advance：缺某维静息/缺 τ/缺 half-life 数据件时跳过并记 gap，其余维仍按核心回落', () => {
  const missingRestDim = makeSnapshot((s) => { delete s.character.restingDrift.rest.emo_joy; });
  const r1 = advanceSnapshotState({ snapshot: missingRestDim, atEpochSeconds: missingRestDim.at + 3600, dataDir });
  assert.equal(r1.reading.status, 'applied');
  assert.equal(r1.snapshot.character.emotion.emo_joy, missingRestDim.character.emotion.emo_joy, '缺静息维保留原值');
  assert.equal(r1.reading.emotion.dims.emo_joy, undefined);
  assert.ok(r1.reading.emotion.skippedDims.some((item) => item.dim === 'emo_joy' && /静息/.test(item.why)));
  assert.ok(r1.reading.gaps.some((gap) => gap.includes('emo_joy') && gap.includes('静息')));
  assert.notEqual(r1.snapshot.character.emotion.emo_sadness, missingRestDim.character.emotion.emo_sadness, '其余维照落');

  const noRestTable = makeSnapshot((s) => { delete s.character.restingDrift.rest; delete s.character.resting; delete s.initParams.resting; delete s.classId; });
  const r2 = advanceSnapshotState({ snapshot: noRestTable, atEpochSeconds: noRestTable.at + 3600, dataDir });
  assert.equal(r2.reading.status, 'applied');
  assert.equal(r2.reading.emotion.applied, false, '无静息表且无合法 classId 可现算时情绪不得推进');
  assert.deepEqual(r2.snapshot.character.emotion, noRestTable.character.emotion, '情绪保留原值');
  assert.deepEqual(r2.snapshot.character.derived, noRestTable.character.derived, '派生保留原值');
  assert.deepEqual(r2.snapshot.character.expression, noRestTable.character.expression, '表达保留原值');
  assert.equal(r2.reading.affection.applied, true, '感情基线来自 initParams.affectionBase，独立按 Δt 回归');
  const expectedAff = expectedAffection(noRestTable, 3600);
  for (const [dim, value] of Object.entries(expectedAff)) {
    assertClose(r2.snapshot.character.affection[dim], value, 1e-12, `无静息表 affection.${dim}`);
  }
  assert.ok(r2.reading.gaps.some((gap) => gap.includes('静息表')));

  const t = tempRoot('xinyun-state-advance-data-');
  try {
    const dir = join(t.dir, 'data');
    mkdirSync(dir, { recursive: true });
    const spec = readJson(join(dataDir, 'emotion-half-life.json'));
    delete spec.dims.emo_joy.tauMinutes;
    writeFileSync(join(dir, 'emotion-half-life.json'), `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
    copyFileSync(join(dataDir, 'vad-loads.json'), join(dir, 'vad-loads.json'));

    const s = makeSnapshot();
    const r3 = advanceSnapshotState({ snapshot: s, atEpochSeconds: s.at + 3600, dataDir: dir });
    assert.equal(r3.reading.status, 'applied');
    assert.equal(r3.snapshot.character.emotion.emo_joy, s.character.emotion.emo_joy, '缺 τ 维保留原值');
    assert.equal(r3.reading.emotion.dims.emo_joy, undefined);
    assert.ok(r3.reading.emotion.skippedDims.some((item) => item.dim === 'emo_joy' && /τ_base/.test(item.why)));
    assert.ok(r3.reading.gaps.some((gap) => gap.includes('emo_joy') && gap.includes('tauMinutes')));
    assert.notEqual(r3.snapshot.character.emotion.emo_sadness, s.character.emotion.emo_sadness);

    const emptyDir = join(t.dir, 'empty-data');
    mkdirSync(emptyDir, { recursive: true });
    const r4 = advanceSnapshotState({ snapshot: s, atEpochSeconds: s.at + 3600, dataDir: emptyDir });
    assert.equal(r4.snapshot, s, '数据件缺失不得改快照');
    assert.equal(r4.reading.status, 'skipped');
    assert.equal(r4.reading.emotion.reason, 'half-life-data-unavailable');
    assert.ok(r4.reading.gaps.some((gap) => gap.includes('emotion-half-life.json')));
  } finally {
    t.cleanup();
  }
});

test('M2-B2 state-advance：缺 VAD 数据件时保留并记 gap；缺 affection/derived/expression 子对象时 affection 保留、derived/expression 可现算', () => {
  const t = tempRoot('xinyun-state-advance-vad-');
  try {
    const dir = join(t.dir, 'data');
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(dataDir, 'emotion-half-life.json'), join(dir, 'emotion-half-life.json'));

    const snapshot = makeSnapshot();
    const result = advanceSnapshotState({ snapshot, atEpochSeconds: snapshot.at + 3600, dataDir: dir });
    assert.equal(result.reading.emotion.applied, true, '情绪回落不依赖 vad-loads');
    assert.equal(result.reading.derived.applied, false);
    assert.equal(result.reading.derived.preserved, true);
    assert.deepEqual(result.snapshot.character.derived, snapshot.character.derived, '缺 VAD 负载表 ⇒ 派生保留原值');
    assert.ok(result.reading.gaps.some((gap) => /VAD|vad-loads/.test(gap)));

    const bare = makeSnapshot((s) => {
      delete s.character.affection;
      delete s.character.derived;
      delete s.character.expression;
    });
    const r2 = advanceSnapshotState({ snapshot: bare, atEpochSeconds: bare.at + 3600, dataDir });
    assert.equal(r2.reading.emotion.applied, true);
    assert.equal(r2.reading.affection.applied, false);
    assert.equal(r2.reading.derived.applied, true, 'derived 缺子对象时可由推进后的情绪现算');
    assert.equal(r2.reading.expression.applied, true, 'expression 缺子对象时可由 classId 按原口径现算');
    assert.ok(r2.reading.gaps.some((gap) => gap.includes('缺 character.affection')));
    assert.equal(r2.reading.gaps.some((gap) => gap.includes('缺 character.derived')), false);
    assert.equal(r2.reading.gaps.some((gap) => gap.includes('缺 character.expression')), false);
    assert.equal(r2.snapshot.character.affection, undefined);
    assert.equal(Number.isFinite(r2.snapshot.character.derived.valence), true);
    assert.equal(Number.isFinite(r2.snapshot.character.expression.actionDensity), true);
  } finally {
    t.cleanup();
  }
});

test('M2-B2 state-advance：缺 dataDir/缺 snapshot.at/缺本轮 at/时钟回拨均不推进并记 gap', () => {
  const snapshot = makeSnapshot();

  const noDataDir = advanceSnapshotState({ snapshot, atEpochSeconds: snapshot.at + 3600 });
  assert.equal(noDataDir.snapshot, snapshot);
  assert.equal(noDataDir.reading.reason, 'dataDir-missing');
  assert.ok(noDataDir.reading.gaps.length > 0);

  const noSnapshotAt = makeSnapshot((s) => { delete s.at; });
  const r1 = advanceSnapshotState({ snapshot: noSnapshotAt, atEpochSeconds: 1796809000, dataDir });
  assert.equal(r1.snapshot, noSnapshotAt, '缺 snapshot.at 不得推进');
  assert.equal(r1.reading.status, 'skipped');
  assert.equal(r1.reading.reason, 'snapshot-at-missing');
  assert.equal(r1.reading.previousAt, null);
  assert.ok(r1.reading.gaps.some((gap) => gap.includes('snapshot.at')));

  const r2 = advanceSnapshotState({ snapshot, dataDir });
  assert.equal(r2.snapshot, snapshot, '缺本轮 at 不得推进');
  assert.equal(r2.reading.reason, 'at-missing');
  assert.equal(r2.reading.at, null);
  assert.ok(r2.reading.gaps.some((gap) => gap.includes('本轮提交时刻')));

  const r3 = advanceSnapshotState({ snapshot, atEpochSeconds: snapshot.at - 30, dataDir });
  assert.equal(r3.snapshot, snapshot, '时钟回拨不得推进');
  assert.equal(r3.reading.status, 'skipped');
  assert.equal(r3.reading.reason, 'clock-rollback');
  assert.equal(r3.reading.deltaSeconds, -30);
  assert.ok(r3.reading.gaps.some((gap) => gap.includes('时钟回拨')));
});

// ── 3b) 感情回归 / 期待驱动 / 缺项 fail-visible / 幂等 ────────────────────────

test('affection：真实 Δt 回归按原函数方向与量级（Δt 折小时，速率来自已批参数件）', () => {
  for (const dt of [1800, 7200]) {
    const snapshot = makeSnapshot();
    const { snapshot: next, reading } = advanceSnapshotState({
      snapshot, atEpochSeconds: snapshot.at + dt, dataDir,
    });
    assert.equal(reading.affection.status, 'applied');
    assert.equal(reading.affection.applied, true);
    const expected = expectedAffection(snapshot, dt);
    for (const [dim, value] of Object.entries(expected)) {
      assertClose(next.character.affection[dim], value, 1e-12, `Δt=${dt} ${dim}`);
      const base = snapshot.initParams.affectionBase[dim];
      const before = snapshot.character.affection[dim];
      if (base > before) assert.ok(next.character.affection[dim] >= before, `${dim} 应向基线上升`);
      if (base < before) assert.ok(next.character.affection[dim] <= before, `${dim} 应向基线下落`);
    }
    assertClose(reading.affection.regression.ratePerHour, AFF_REGRESSION_RATE, 1e-12);
    assertClose(reading.affection.regression.effectiveRate, (AFF_REGRESSION_RATE * dt) / 3600, 1e-12);
  }
});

test('affection：期待 driverValues(aff_longing)/trustDelta(aff_trust) 真实改变对应维，叠加并按区间钳制', () => {
  const snapshot = makeSnapshot();
  const expectation = { driverValues: { aff_longing: 0.73 }, trustDelta: { aff_trust: 0.05 } };
  const dt = 3600;
  const { snapshot: next, reading } = advanceSnapshotState({
    snapshot, atEpochSeconds: snapshot.at + dt, dataDir, expectation,
  });
  assert.equal(reading.affection.applied, true);
  assert.equal(next.character.affection.aff_longing, 0.73, '驱动维直接取期待窗口读数（不走回归）');
  assert.equal(reading.affection.dims.aff_longing.from, null);
  assert.equal(reading.affection.dims.aff_longing.to, 0.73);
  assert.equal(reading.affection.step.driven.applied[0].id, 'aff_longing');
  assert.equal(reading.affection.step.driven.applied[0].value, 0.73);
  const expected = expectedAffection(snapshot, dt, { aff_trust: 0.05 });
  for (const [dim, value] of Object.entries(expected)) {
    assertClose(next.character.affection[dim], value, 1e-12, `叠加 ${dim}`);
  }
  assertClose(reading.affection.step.expectation.deltas.aff_trust, 0.05, 1e-12);
  assert.equal(reading.affection.step.expectation.applied, true);

  const upper = makeSnapshot((s) => {
    s.character.affection.aff_trust = 0.7;
    s.initParams.affectionBase.aff_trust = 0.8;
  });
  const ru = advanceSnapshotState({
    snapshot: upper, atEpochSeconds: upper.at + 3600, dataDir,
    expectation: { trustDelta: { aff_trust: 0.9 } },
  });
  assert.equal(ru.reading.affection.applied, true);
  assert.equal(ru.snapshot.character.affection.aff_trust, 1, '回归 + trustDelta 叠加后夹到上界');

  const lower = makeSnapshot((s) => {
    s.character.affection.aff_trust = -0.7;
    s.initParams.affectionBase.aff_trust = -0.8;
  });
  const rl = advanceSnapshotState({
    snapshot: lower, atEpochSeconds: lower.at + 3600, dataDir,
    expectation: { trustDelta: { aff_trust: -0.9 } },
  });
  assert.equal(rl.reading.affection.applied, true);
  assert.equal(rl.snapshot.character.affection.aff_trust, -1, '回归 + trustDelta 叠加后夹到下界');
});

test('affection：缺参数件/缺基座/驱动值越界 fail-visible 不写假值；缺驱动值按原函数 skipped', () => {
  const snapshot = makeSnapshot();
  const t = tempRoot('xinyun-affection-data-');
  try {
    const dirA = join(t.dir, 'no-approved');
    mkdirSync(dirA, { recursive: true });
    for (const name of ['affection-weights.json', 'emotion-half-life.json', 'vad-loads.json']) {
      copyFileSync(join(dataDir, name), join(dirA, name));
    }
    const ra = advanceSnapshotState({ snapshot, atEpochSeconds: snapshot.at + 3600, dataDir: dirA });
    assert.equal(ra.reading.affection.applied, false);
    assert.equal(ra.reading.affection.preserved, true);
    assert.equal(ra.reading.affection.status, 'failed');
    assert.equal(ra.reading.affection.reason, 'approved-values-unavailable');
    assert.deepEqual(ra.snapshot.character.affection, snapshot.character.affection, '缺已批数值件保留原值');
    assert.ok(ra.reading.affection.gaps.some((gap) => gap.includes('approved-values-stage3.json')));
    assert.ok(ra.reading.gaps.some((gap) => gap.includes('approved-values-stage3.json')));

    const dirW = join(t.dir, 'no-weights');
    mkdirSync(dirW, { recursive: true });
    for (const name of ['approved-values-stage3.json', 'emotion-half-life.json', 'vad-loads.json']) {
      copyFileSync(join(dataDir, name), join(dirW, name));
    }
    const rw = advanceSnapshotState({ snapshot, atEpochSeconds: snapshot.at + 3600, dataDir: dirW });
    assert.equal(rw.reading.affection.applied, false);
    assert.equal(rw.reading.affection.reason, 'affection-weights-unavailable');
    assert.deepEqual(rw.snapshot.character.affection, snapshot.character.affection, '缺权重件保留原值');
    assert.ok(rw.reading.affection.gaps.some((gap) => gap.includes('affection-weights.json')));
  } finally {
    t.cleanup();
  }

  const noBase = makeSnapshot((s) => {
    delete s.initParams.affectionBase;
    delete s.character.affectionBase;
    delete s.classId;
  });
  const rb = advanceSnapshotState({ snapshot: noBase, atEpochSeconds: noBase.at + 3600, dataDir });
  assert.equal(rb.reading.affection.applied, false);
  assert.equal(rb.reading.affection.status, 'failed');
  assert.equal(rb.reading.affection.reason, 'affection-base-unavailable');
  assert.deepEqual(rb.snapshot.character.affection, noBase.character.affection, '缺基座保留原值（不按 0 顶）');
  assert.ok(rb.reading.affection.gaps.some((gap) => gap.includes('基线')));

  const rd = advanceSnapshotState({
    snapshot, atEpochSeconds: snapshot.at + 3600, dataDir,
    expectation: { driverValues: null, trustDelta: null },
  });
  assert.equal(rd.reading.affection.applied, true);
  assert.equal(rd.snapshot.character.affection.aff_longing, undefined, '无驱动值不出 aff_longing（不补 0）');
  assert.equal(rd.reading.affection.skipped.some((row) => row.id === 'aff_longing'), true);
  assert.ok(rd.reading.gaps.some((gap) => gap.includes('aff_longing') && gap.includes('跳过')));

  const ro = advanceSnapshotState({
    snapshot, atEpochSeconds: snapshot.at + 3600, dataDir,
    expectation: { driverValues: { aff_longing: 1.5 } },
  });
  assert.equal(ro.reading.affection.applied, false);
  assert.equal(ro.reading.affection.reason, 'affection-step-undetermined');
  assert.deepEqual(ro.snapshot.character.affection, snapshot.character.affection, '驱动值越界整步保留原值（不 clamp/不写假值）');
  assert.ok(ro.reading.affection.gaps.some((gap) => gap.includes('aff_longing') && gap.includes('越出区间')));
});

test('affection：同一轮重放不重复施加 driver/trust（Δt=0 恒等，读数/快照不二次变化）', () => {
  const snapshot = makeSnapshot();
  const expectation = { driverValues: { aff_longing: 0.64 }, trustDelta: { aff_trust: 0.06 } };
  const at = snapshot.at + 3600;
  const first = advanceSnapshotState({ snapshot, atEpochSeconds: at, dataDir, expectation });
  assert.equal(first.reading.affection.applied, true);
  const saved = structuredClone(first.snapshot.character.affection);
  assert.equal(saved.aff_longing, 0.64);

  const replay = advanceSnapshotState({
    snapshot: { ...first.snapshot, at }, atEpochSeconds: at, dataDir, expectation,
  });
  assert.equal(replay.reading.reason, 'no-elapsed-time');
  assert.equal(replay.reading.applied, false);
  assert.deepEqual(replay.snapshot.character.affection, saved, '重放不得再次叠加 driver/trust');
  assert.equal(replay.snapshot.character.affection.aff_longing, 0.64);
  assert.equal(replay.snapshot.character.affection.aff_trust, saved.aff_trust);
});

// ── 4) 提交器集成：恰好一次 / 重放 / 崩溃重试 / 回拨与缺 at ───────────────────

test('M2-B2 TurnCommitter：提交成功恰好推进一次；重放不改快照；跨轮分段 Δt 与一次总 Δt 一致', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const fixture = makeSnapshot((s) => { s.at = 1000; s.turn = 0; });
    const paths = writeSnapshot(archive, fixture);
    let now = 4600;
    const committer = new TurnCommitter({ store, dataDir, clock: () => now, maxReplyChars: 150 });

    const first = await committer.commitTurn(commitInput(archive));
    assert.equal(first.duplicate, false);
    assert.equal(first.turn, 1);
    assert.equal(first.at, 4600);
    assert.equal(first.stateAdvance.schema, STATE_ADVANCE_SCHEMA);
    assert.equal(first.stateAdvance.status, 'applied');
    assert.equal(first.stateAdvance.deltaSeconds, 3600);

    const afterFirst = readJson(paths.snapshotPath);
    assert.equal(afterFirst.turn, 1);
    assert.equal(afterFirst.at, 4600);
    assert.deepEqual(afterFirst.stateAdvance, first.stateAdvance);
    const expected = expectedEmotion(fixture, 3600);
    for (const dim of EMOTION10_PERSISTENT) {
      assertClose(afterFirst.character.emotion[dim], expected.out[dim], 1e-12, `首轮 ${dim}`);
    }
    const expectedAff = expectedAffection(fixture, 3600);
    for (const [dim, value] of Object.entries(expectedAff)) {
      assertClose(afterFirst.character.affection[dim], value, 1e-12, `首轮 affection.${dim}`);
    }
    assert.equal(first.stateAdvance.affection.applied, true, 'affection 推进读数入快照单一源');
    assert.equal(afterFirst.character.affection.aff_longing, undefined);
    assert.ok(afterFirst.gaps.some((gap) => gap.includes('aff_longing')), '无驱动值的 aff_longing 跳过 gap 可见');

    const bytes1 = readFileSync(paths.snapshotPath, 'utf8');
    now = 5600;
    const replay = await committer.commitTurn(commitInput(archive));
    assert.equal(replay.duplicate, true);
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.stateAdvance, first.stateAdvance);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), bytes1, '重放不得二次衰减或改写快照');

    now = 6400;
    const second = await committer.commitTurn(commitInput(archive, {
      messageId: 'msg-2', userMessage: '第二句',
    }));
    assert.equal(second.turn, 2);
    assert.equal(second.duplicate, false);
    assert.equal(second.stateAdvance.status, 'applied');
    assert.equal(second.stateAdvance.deltaSeconds, 1800);

    const afterSecond = readJson(paths.snapshotPath);
    const direct = advanceSnapshotState({ snapshot: fixture, atEpochSeconds: 6400, dataDir });
    const feedbackDims = new Set(['emo_acceptance', 'emo_approach', 'emo_distance']);
    for (const dim of EMOTION10_PERSISTENT) {
      if (feedbackDims.has(dim)) continue;
      assertClose(afterSecond.character.emotion[dim], direct.snapshot.character.emotion[dim], 1e-10, `分段提交 ${dim}`);
    }
  } finally {
    t.cleanup();
  }
});

test('M2-B2 TurnCommitter：崩溃重试（snapshot 已写、committed 未写）不二次衰减且快照字节不变', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const fixture = makeSnapshot((s) => { s.at = 2000; s.turn = 0; });
    const paths = writeSnapshot(archive, fixture);
    const base = makeIo();
    let ledgerTmpWrites = 0;
    const io = {
      ...base.io,
      writeFileSync: (path, text) => {
        if (path.endsWith('turn-commit.json.tmp')) {
          ledgerTmpWrites += 1;
          // 第 1 次 prepared；第 2 次 committed（此时 snapshot/manifest 已写成功）。
          if (ledgerTmpWrites === 2) throw new Error('injected crash between snapshot and committed');
        }
        base.io.writeFileSync(path, text);
      },
    };
    let now = 5600;
    const committer = new TurnCommitter({ store, dataDir, io, clock: () => now, maxReplyChars: 150 });
    const input = commitInput(archive);

    await assert.rejects(
      () => committer.commitTurn(input),
      (error) => error.code === 'TURN_COMMIT_FAILED' && error.stage === 'commit',
    );
    const afterCrash = readJson(paths.snapshotPath);
    assert.equal(afterCrash.turn, 1);
    assert.equal(afterCrash.at, 5600);
    assert.equal(afterCrash.stateAdvance.status, 'applied');
    assert.equal(afterCrash.stateAdvance.deltaSeconds, 3600);
    const expected = expectedEmotion(fixture, 3600);
    for (const dim of EMOTION10_PERSISTENT) {
      assertClose(afterCrash.character.emotion[dim], expected.out[dim], 1e-12, `崩溃后 ${dim}`);
    }
    const bytesCrash = readFileSync(paths.snapshotPath, 'utf8');

    // 时钟已前进；prepared 账本保留 at=5600 与 turn=1，快照已是本轮 ⇒ 重试直接复用、不再衰减。
    now = 9999;
    const retried = await committer.commitTurn(input);
    assert.equal(retried.turn, 1);
    assert.equal(retried.duplicate, false);
    assert.deepEqual(retried.stateAdvance, afterCrash.stateAdvance);
    assert.equal(retried.stateAdvance.deltaSeconds, 3600);
    assert.equal(readJson(paths.snapshotPath).stateAdvance.deltaSeconds, 3600);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), bytesCrash, '崩溃重试不得二次衰减或改写快照');

    const replay = await committer.commitTurn(input);
    assert.equal(replay.duplicate, true);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), bytesCrash, '提交后再重放也不得改写快照');
  } finally {
    t.cleanup();
  }
});

test('M2-B2 TurnCommitter：时钟回拨/快照缺 at 时提交仍成功但不推进角色状态并记 gap', async () => {
  const rollback = await sealedArchive();
  try {
    const fixture = makeSnapshot((s) => { s.at = 5000; s.turn = 0; });
    const paths = writeSnapshot(rollback.archive, fixture);
    const committer = new TurnCommitter({
      store: rollback.store, dataDir, clock: () => 4000, maxReplyChars: 150,
    });
    const receipt = await committer.commitTurn(commitInput(rollback.archive));
    assert.equal(receipt.turn, 1);
    assert.equal(receipt.stateAdvance.status, 'skipped');
    assert.equal(receipt.stateAdvance.applied, false);
    assert.equal(receipt.stateAdvance.reason, 'clock-rollback');
    assert.ok(receipt.stateAdvance.gaps.some((gap) => gap.includes('时钟回拨')));
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.turn, 1);
    assert.deepEqual(snapshot.character.emotion, fixture.character.emotion, '回拨不得改情绪');
    assert.deepEqual(snapshot.character.derived, fixture.character.derived, '回拨不得改派生');
    assert.deepEqual(snapshot.character.affection, fixture.character.affection);
    assert.deepEqual(snapshot.character.expression, fixture.character.expression);
    assert.ok(snapshot.gaps.some((gap) => gap.includes('时钟回拨')));
  } finally {
    rollback.t.cleanup();
  }

  const missingAt = await sealedArchive();
  try {
    const fixture = makeSnapshot((s) => { delete s.at; s.turn = 0; });
    const paths = writeSnapshot(missingAt.archive, fixture);
    const committer = new TurnCommitter({
      store: missingAt.store, dataDir, clock: () => 6000, maxReplyChars: 150,
    });
    const receipt = await committer.commitTurn(commitInput(missingAt.archive));
    assert.equal(receipt.turn, 1);
    assert.equal(receipt.stateAdvance.status, 'skipped');
    assert.equal(receipt.stateAdvance.applied, false);
    assert.equal(receipt.stateAdvance.reason, 'snapshot-at-missing');
    assert.ok(receipt.stateAdvance.gaps.some((gap) => gap.includes('snapshot.at')));
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.turn, 1);
    assert.equal(snapshot.at, 6000, '提交时间照常记录，供下一轮起算');
    assert.deepEqual(snapshot.character.emotion, fixture.character.emotion, '缺 at 不得改情绪');
    assert.deepEqual(snapshot.character.derived, fixture.character.derived, '缺 at 不得改派生');
    assert.ok(snapshot.gaps.some((gap) => gap.includes('snapshot.at')));
  } finally {
    missingAt.t.cleanup();
  }
});
