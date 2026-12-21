/**
 * test/appraisal.test.mjs —— 评价六数（appraisal → emotion）薄适配与提交路径测试
 *
 * 覆盖：
 *  1) 原解析器/提示词：system=APPRAISAL_DELTA_SYSTEM、user=句子+APPRAISAL_DELTA_OUTPUT_RULE；
 *     合法六数解析、d_relief 缺省未判、surprise:null、d_acceptance 抛错、非法 JSON、模型不可用、缺系数；
 *  2) state-advance：先按真实 Δt 回落（decay），再 applyDelta（delta×coeff clamp）；surprise 只一轮（读数保留、
 *     快照 emo_surprise 轮末清 0）、clearInstant 让 emo_relief 归零；读数写进 snapshot.stateAdvance.appraisal；
 *  3) TurnCommitter：每轮一次调用、结果随 prepared 账本缓存、重放/崩溃重试不二次调模型；
 *     模型失败/非法读数/缺系数 → 回合仍提交、情绪只回落、gap 可见；
 *  4) 不建会话/不写聊天记录/不改入参。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { TurnCommitter } from '../index.js';
import { appraiseTurn, readPushCoeff, EMOTION_PUSH_COEFF_ID } from '../lib/appraisal.js';
import { advanceSnapshotState, STATE_ADVANCE_SCHEMA } from '../lib/state-advance.js';
import { EMOTION10_PERSISTENT, PULLED } from '../../../app/dist/core/emotion10.js';
import { decayFactorOf, recoveryMultiplierOf } from '../../../app/dist/core/numeric/emotion-dynamics.js';
import { APPRAISAL_DELTA_SYSTEM, APPRAISAL_DELTA_OUTPUT_RULE } from '../../../app/dist/core/appraisal-delta.js';
import { tempRoot, dataDir, makeIo, makeMachine, makeStore, runThrough } from './_fixtures.mjs';
import { xinyunPaths } from '../lib/archive-store.js';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const halfLifeSpec = readJson(join(dataDir, 'emotion-half-life.json'));
const PUSH_COEFF = readJson(join(dataDir, 'approved-values-stage3.json')).values
  .find((item) => item.id === EMOTION_PUSH_COEFF_ID).value;

const EMOTION_BASE = {
  emo_joy: 0.5,
  emo_sadness: 0.2,
  emo_acceptance: 0.3,
  emo_disgust: 0.1,
  emo_fear: 0.3,
  emo_anger: 0.1,
  emo_surprise: 0,
  emo_relief: 0.4,
  emo_approach: 0.5,
  emo_distance: 0.1,
};
const REST_BASE = {
  emo_joy: 0.2,
  emo_sadness: 0.25,
  emo_acceptance: 0.3,
  emo_disgust: 0.15,
  emo_fear: 0.2,
  emo_anger: 0.12,
  emo_surprise: 0.2,
  emo_relief: 0.3,
  emo_approach: 0.4,
  emo_distance: 0.2,
};
const VALID_DELTA = {
  d_joy: 0.25,
  d_sadness: -0.4,
  d_disgust: 0.3,
  d_fear: -0.2,
  d_anger: 0.15,
  d_relief: 0.6,
  surprise: 0.75,
};

function assertClose(actual, expected, epsilon = 1e-12, message = '') {
  assert.equal(Number.isFinite(actual), true, `${message} actual 非有限数：${String(actual)}`);
  assert.ok(Math.abs(actual - expected) <= epsilon, `${message} 期望 ${expected}，实际 ${actual}`);
}

async function sealedArchive(prefix = 'xinyun-appraisal-') {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name: '小云' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, archive };
}

function makeSnapshot(archive, store) {
  const paths = xinyunPaths(archive.runtimeDir);
  const base = readJson(paths.snapshotPath);
  return {
    ...base,
    at: 1000,
    turn: 0,
    initParams: { ...(base.initParams ?? {}), personaAxes: { P2: 0.335 } },
    character: {
      ...base.character,
      emotion: { ...EMOTION_BASE },
      restingDrift: {
        version: 'resting-drift/v1',
        basis: 'test-fixture',
        dims: 10,
        drift: {},
        rest: { ...REST_BASE },
        gaps: [],
        clamped: [],
      },
      affection: { ...base.character.affection },
    },
    gaps: [],
  };
}

function expectedDecay(emotion, dt) {
  const multiplier = recoveryMultiplierOf(0.335, halfLifeSpec);
  const out = {};
  for (const dim of EMOTION10_PERSISTENT) {
    const factor = decayFactorOf(halfLifeSpec.dims[dim].tauMinutes * multiplier, dt);
    out[dim] = Math.min(1, Math.max(0, REST_BASE[dim] + (emotion[dim] - REST_BASE[dim]) * factor));
  }
  out.emo_surprise = emotion.emo_surprise;
  return out;
}

function makeAppraisalCtx({ reply, missingLlm = false } = {}) {
  const calls = [];
  const llm = {
    stream(options) {
      calls.push(options);
      return (async function* stream() {
        const value = typeof reply === 'function' ? reply(options, calls.length - 1) : reply;
        if (value instanceof Error) throw value;
        yield { type: 'text-delta', text: typeof value === 'string' ? value : JSON.stringify(VALID_DELTA) };
        yield { type: 'finish', reason: { kind: 'completed' } };
      })();
    },
  };
  const ctx = {
    get(name) {
      if (name === 'llm') return missingLlm ? null : llm;
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model' }) };
      return null;
    },
  };
  return { ctx, calls };
}

// ── 1) 原解析器/提示词薄适配 ────────────────────────────────────────────────

test('appraisal 适配：system/user 逐字用原常量；合法六数严格解析；d_relief 缺省未判；surprise null 保留', async () => {
  const { ctx, calls } = makeAppraisalCtx({ reply: JSON.stringify(VALID_DELTA) });
  const result = await appraiseTurn({ ctx, dataDir, userMessage: '你考了第一名' });
  assert.equal(result.error, null);
  assert.equal(result.source, 'dsh-llm');
  assert.deepEqual(result.gaps, []);
  assert.deepEqual(result.delta, VALID_DELTA);
  assert.equal(calls.length, 1, '每轮只调用一次 DSH LLM');
  const call = calls[0];
  assert.equal(call.system, APPRAISAL_DELTA_SYSTEM);
  assert.equal(call.temperature, 0);
  assert.equal(call.messages.length, 1);
  assert.equal(call.messages[0].role, 'user');
  assert.equal(call.messages[0].content[0].text, `你考了第一名\n\n${APPRAISAL_DELTA_OUTPUT_RULE}`);
  assert.equal(call.provider, 'fake-provider');
  assert.equal(call.model, 'fake-model');

  const noReliefCtx = makeAppraisalCtx({
    reply: JSON.stringify({ d_joy: 0, d_sadness: 0, d_disgust: 0, d_fear: 0, d_anger: 0, surprise: null }),
  });
  const noRelief = await appraiseTurn({ ctx: noReliefCtx.ctx, dataDir, userMessage: '嗯' });
  assert.equal(noRelief.error, null);
  assert.equal('d_relief' in noRelief.delta, false, '缺 d_relief ⇒ 未判，不补 0');
  assert.equal(noRelief.delta.surprise, null, 'surprise:null ⇒ 判不了保留 null');
});

test('appraisal 适配：d_acceptance 抛错可见；非法 JSON/模型不可用/缺系数都转可见 gap 且不抛', async () => {
  const acceptCtx = makeAppraisalCtx({
    reply: JSON.stringify({ ...VALID_DELTA, d_acceptance: 0.4 }),
  });
  const accepted = await appraiseTurn({ ctx: acceptCtx.ctx, dataDir, userMessage: '一句话' });
  assert.equal(accepted.delta, null);
  assert.equal(accepted.error.code, 'APPRAISAL_DELTA_INVALID');
  assert.equal(accepted.error.name, 'AppraisalDeltaError');
  assert.match(accepted.error.message, /d_acceptance/);
  assert.ok(accepted.gaps.some((gap) => gap.includes('d_acceptance')));

  const badJsonCtx = makeAppraisalCtx({ reply: '不是 JSON' });
  const badJson = await appraiseTurn({ ctx: badJsonCtx.ctx, dataDir, userMessage: '一句话' });
  assert.equal(badJson.delta, null);
  assert.equal(badJson.error.code, 'APPRAISAL_DELTA_INVALID');
  assert.ok(badJson.gaps.some((gap) => gap.includes('评价六数解析失败')));

  const missingCtx = makeAppraisalCtx({ missingLlm: true });
  const unavailable = await appraiseTurn({ ctx: missingCtx.ctx, dataDir, userMessage: '一句话' });
  assert.equal(unavailable.delta, null);
  assert.equal(unavailable.error.code, 'LLM_UNAVAILABLE');
  assert.ok(unavailable.gaps.some((gap) => gap.includes('LLM_UNAVAILABLE')));
  assert.equal(missingCtx.calls.length, 0);

  const t = tempRoot('xinyun-appraisal-nocoeff-');
  try {
    const dir = join(t.dir, 'data');
    mkdirSync(dir, { recursive: true });
    const ctx = makeAppraisalCtx({ reply: JSON.stringify(VALID_DELTA) });
    const noCoeff = await appraiseTurn({ ctx: ctx.ctx, dataDir: dir, userMessage: '一句话' });
    assert.equal(noCoeff.delta, null);
    assert.equal(noCoeff.error.code, 'APPRAISAL_COEFF_MISSING');
    assert.ok(noCoeff.gaps.some((gap) => gap.includes('inertia.push_gain_k')));
    assert.equal(ctx.calls.length, 0, '缺系数不调模型（不编造/不浪费）');
    const read = readPushCoeff(dir);
    assert.equal(read.coeff, null);
  } finally {
    t.cleanup();
  }
});

// ── 2) state-advance：先 decay 再 push，clearInstant 轮末 ─────────────────────

test('appraisal → emotion：先按 Δt 回落再按 delta×coeff clamp 推动；surprise/relief 轮末按原 clearInstant 处理', () => {
  // 用完整快照形状（直接构造，避免依赖临时档案）。
  const complete = {
    schema: 'snapshot/1',
    classId: 'RLRLRLRL',
    at: 1000,
    turn: 0,
    character: {
      archive: { name: '小云', self_claim: '我', birthday: '2006-03-04' },
      emotion: { ...EMOTION_BASE },
      affection: {},
      memory: { count: 0 },
      restingDrift: { dims: 10, drift: {}, rest: { ...REST_BASE }, gaps: [], clamped: [] },
    },
    world: { nature: '内陆平原', civ: '乡镇', description: '', sync: true },
    initParams: { personaAxes: { P2: 0.335 } },
    gates: {},
    gaps: [],
  };
  const before = structuredClone(complete);
  const dt = 600;
  const at = complete.at + dt;
  const appraisal = { delta: { ...VALID_DELTA }, source: 'dsh-llm', error: null, gaps: [] };
  const { snapshot: next, reading } = advanceSnapshotState({
    snapshot: complete, atEpochSeconds: at, dataDir, appraisal,
  });
  assert.deepEqual(complete, before, '不得修改入参 snapshot');
  assert.equal(reading.schema, STATE_ADVANCE_SCHEMA);
  assert.equal(reading.status, 'applied');
  assert.equal(reading.applied, true);
  assert.equal(reading.appraisal.status, 'applied');
  assert.equal(reading.appraisal.applied, true);
  assert.equal(reading.appraisal.coeff, PUSH_COEFF);
  assert.equal(reading.appraisal.coeffId, EMOTION_PUSH_COEFF_ID);
  assert.deepEqual(reading.appraisal.delta, VALID_DELTA);

  const decayed = expectedDecay(before.character.emotion, dt);
  const pairs = [['d_joy', 'emo_joy'], ['d_sadness', 'emo_sadness'], ['d_disgust', 'emo_disgust'], ['d_fear', 'emo_fear'], ['d_anger', 'emo_anger']];
  for (const [key, dim] of pairs) {
    const expected = Math.min(1, Math.max(0, decayed[dim] + VALID_DELTA[key] * PUSH_COEFF));
    assertClose(next.character.emotion[dim], expected, 1e-12, `${dim} 先 decay 后 push clamp`);
    assertClose(reading.appraisal.dims[dim].to, expected, 1e-12, `${dim} 读数`);
    assertClose(reading.appraisal.dims[dim].from, decayed[dim], 1e-12, `${dim} from`);
  }
  // emo_relief：push 后读数可见，轮末 clearInstant 归零（不跨轮累积）。
  const reliefBeforeClear = Math.min(1, Math.max(0, decayed.emo_relief + VALID_DELTA.d_relief * PUSH_COEFF));
  assertClose(reading.appraisal.levels.emo_relief, reliefBeforeClear, 1e-12);
  assertClose(reading.appraisal.relief.valueBeforeClear, reliefBeforeClear, 1e-12);
  assert.equal(reading.appraisal.relief.judged, true);
  assert.equal(next.character.emotion.emo_relief, 0, 'emo_relief 轮末归零');
  assert.equal(reading.appraisal.relief.valueAfterClear, 0);
  assert.equal(reading.appraisal.nextState.levels.emo_relief, 0);
  // 瞬时惊讶：读数保留当轮值，轮末 clearInstant 清空（nextState null）；快照记当轮惊讶一位（只存在一轮）。
  assert.equal(reading.appraisal.instantSurprise, 0.75);
  assert.equal(reading.appraisal.nextState.instantSurprise, null);
  assert.equal(next.character.emotion.emo_surprise, 0.75);
  // 非拉动维只回落不推动。
  for (const dim of ['emo_acceptance', 'emo_approach', 'emo_distance']) {
    assertClose(next.character.emotion[dim], decayed[dim], 1e-12, `${dim} 只回落`);
  }
  assert.equal(reading.appraisal.status, 'applied');
  assert.equal(reading.emotion.push.status, 'applied');
});

test('state-advance：d_relief 缺省＝未判不推进该维（不补 0）；surprise:null 读数不按 0 顶', () => {
  const snapshot = {
    schema: 'snapshot/1',
    classId: 'RLRLRLRL',
    at: 1000,
    turn: 0,
    character: {
      emotion: { ...EMOTION_BASE, emo_relief: 0.4 },
      affection: {},
      restingDrift: { dims: 10, drift: {}, rest: { ...REST_BASE }, gaps: [], clamped: [] },
    },
    world: {},
    initParams: { personaAxes: { P2: 0.335 } },
    gaps: [],
  };
  const { d_relief: _relief, ...noReliefDelta } = VALID_DELTA;
  const { snapshot: next, reading } = advanceSnapshotState({
    snapshot, atEpochSeconds: 4600, dataDir,
    appraisal: { delta: { ...noReliefDelta, surprise: null }, source: 'dsh-llm', error: null, gaps: [] },
  });
  assert.equal('d_relief' in reading.appraisal.delta, false);
  assert.equal(reading.appraisal.relief.judged, false);
  assert.equal(reading.appraisal.dims.emo_relief, undefined, '未判的舒缓不进推动读数');
  assert.equal(reading.appraisal.instantSurprise, null, 'surprise null 保留判不了，不按 0 顶');
  assert.equal(next.character.emotion.emo_relief, 0, '轮末照原规则归零');
});

test('state-advance：d_acceptance 读数非法 → 不推动、gap 可见、不抛；缺系数 → 只回落并记 gap', () => {
  const build = () => ({
    schema: 'snapshot/1',
    classId: 'RLRLRLRL',
    at: 1000,
    turn: 0,
    character: {
      emotion: { ...EMOTION_BASE },
      affection: {},
      restingDrift: { dims: 10, drift: {}, rest: { ...REST_BASE }, gaps: [], clamped: [] },
    },
    world: {},
    initParams: { personaAxes: { P2: 0.335 } },
    gaps: [],
  });
  const snapshot = build();
  const illegal = advanceSnapshotState({
    snapshot, atEpochSeconds: 1600, dataDir,
    appraisal: { delta: { ...VALID_DELTA, d_acceptance: 0.2 }, source: 'dsh-llm', error: null, gaps: [] },
  });
  assert.equal(illegal.reading.appraisal.status, 'invalid');
  assert.equal(illegal.reading.appraisal.error.code, 'APPRAISAL_DELTA_INVALID');
  assert.equal(illegal.reading.appraisal.error.name, 'AppraisalDeltaError');
  assert.ok(illegal.reading.gaps.some((gap) => gap.includes('d_acceptance')));
  const decayed = expectedDecay(snapshot.character.emotion, 600);
  for (const dim of EMOTION10_PERSISTENT) {
    assertClose(illegal.snapshot.character.emotion[dim], decayed[dim], 1e-12, `${dim} 只回落`);
  }

  const t = tempRoot('xinyun-appraisal-coeff-');
  try {
    const dir = join(t.dir, 'data');
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(dataDir, 'emotion-half-life.json'), join(dir, 'emotion-half-life.json'));
    copyFileSync(join(dataDir, 'vad-loads.json'), join(dir, 'vad-loads.json'));
    const noCoeff = advanceSnapshotState({
      snapshot: build(), atEpochSeconds: 1600, dataDir: dir,
      appraisal: { delta: { ...VALID_DELTA }, source: 'dsh-llm', error: null, gaps: [] },
    });
    assert.equal(noCoeff.reading.appraisal.status, 'coeff-missing');
    assert.equal(noCoeff.reading.appraisal.error.code, 'APPRAISAL_COEFF_MISSING');
    assert.ok(noCoeff.reading.gaps.some((gap) => gap.includes('inertia.push_gain_k')));
    const decayOnly = expectedDecay(snapshot.character.emotion, 600);
    for (const dim of ['emo_joy', 'emo_sadness', 'emo_disgust', 'emo_fear', 'emo_anger']) {
      assertClose(noCoeff.snapshot.character.emotion[dim], decayOnly[dim], 1e-12, `${dim} 缺系数只回落`);
    }
    assert.equal(noCoeff.snapshot.character.emotion.emo_relief, decayOnly.emo_relief, '缺系数时 emo_relief 未被 clearInstant 改动（只回落）');
  } finally {
    t.cleanup();
  }
});

// ── 3) TurnCommitter：一次调用 / 账本缓存 / 重放与崩溃重试不二次调用 ──────────

test('TurnCommitter appraisal：每轮调用一次并随 prepared/committed 账本缓存；重放不二次调用、快照读数保留', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const snapshot = makeSnapshot(archive, store);
    const paths = xinyunPaths(archive.runtimeDir);
    writeFileSync(paths.snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
    let calls = 0;
    const committer = new TurnCommitter({
      store,
      dataDir,
      clock: () => 1600,
      maxReplyChars: 150,
      appraise: async ({ userMessage, messageId }) => {
        calls += 1;
        assert.equal(userMessage, '你考了第一名');
        assert.equal(messageId, 'msg-appr-1');
        return { delta: { ...VALID_DELTA }, source: 'dsh-llm', error: null, gaps: [] };
      },
    });
    const input = {
      archiveId: archive.archiveId,
      sessionId: 'sess-appraisal',
      messageId: 'msg-appr-1',
      userMessage: '你考了第一名',
      speech: '我在这里陪着你',
      maxReplyChars: 150,
    };
    const receipt = await committer.commitTurn(input);
    assert.equal(receipt.turn, 1);
    assert.equal(calls, 1, '首次提交调用一次评价模型');
    assert.equal(receipt.stateAdvance.appraisal.status, 'applied');
    assert.equal(receipt.appraisal.source, 'dsh-llm');

    const onDisk = readJson(paths.snapshotPath);
    assert.deepEqual(onDisk.stateAdvance.appraisal.delta, VALID_DELTA);
    assert.equal(onDisk.stateAdvance.appraisal.applied, true);
    const decayed = expectedDecay(snapshot.character.emotion, 600);
    const joyExpected = Math.min(1, Math.max(0, decayed.emo_joy + VALID_DELTA.d_joy * PUSH_COEFF));
    assertClose(onDisk.character.emotion.emo_joy, joyExpected, 1e-12);
    assert.equal(onDisk.character.emotion.emo_relief, 0);
    assert.equal(onDisk.character.emotion.emo_surprise, 0.75);

    const ledger = readJson(paths.turnCommitPath);
    const entry = ledger.entries[`${archive.archiveId}:sess-appraisal:msg-appr-1`];
    assert.equal(entry.phase, 'committed');
    assert.deepEqual(entry.appraisal.delta, VALID_DELTA);
    assert.equal(entry.appraisal.source, 'dsh-llm');
    assert.equal(entry.appraisal.error, null);

    const snapshotBytes = readFileSync(paths.snapshotPath, 'utf8');
    const replay = await committer.commitTurn(input);
    assert.equal(replay.duplicate, true);
    assert.equal(calls, 1, '同一轮重放不得二次调用评价模型');
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBytes, '重放不改快照');
  } finally {
    t.cleanup();
  }
});

test('TurnCommitter appraisal：崩溃重试（snapshot 已写/committed 未写）复用 prepared 缓存的读数，不二次调模型', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const snapshot = makeSnapshot(archive, store);
    const paths = xinyunPaths(archive.runtimeDir);
    writeFileSync(paths.snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
    const base = makeIo();
    let ledgerTmpWrites = 0;
    const io = {
      ...base.io,
      writeFileSync: (path, text) => {
        if (path.endsWith('turn-commit.json.tmp')) {
          ledgerTmpWrites += 1;
          if (ledgerTmpWrites === 2) throw new Error('injected crash between snapshot and committed');
        }
        base.io.writeFileSync(path, text);
      },
    };
    let calls = 0;
    let now = 1600;
    const committer = new TurnCommitter({
      store, dataDir, io, clock: () => now, maxReplyChars: 150,
      appraise: async () => {
        calls += 1;
        return { delta: { ...VALID_DELTA }, source: 'dsh-llm', error: null, gaps: [] };
      },
    });
    const input = {
      archiveId: archive.archiveId,
      sessionId: 'sess-crash',
      messageId: 'msg-crash-1',
      userMessage: '你考了第一名',
      speech: '我在这里陪着你',
      maxReplyChars: 150,
    };
    await assert.rejects(() => committer.commitTurn(input), (error) => error.code === 'TURN_COMMIT_FAILED');
    assert.equal(calls, 1);
    const prepared = readJson(paths.turnCommitPath).entries[`${archive.archiveId}:sess-crash:msg-crash-1`];
    assert.equal(prepared.phase, 'prepared');
    assert.deepEqual(prepared.appraisal.delta, VALID_DELTA);
    const bytes = readFileSync(paths.snapshotPath, 'utf8');

    now = 9999;
    const retried = await committer.commitTurn(input);
    assert.equal(calls, 1, '崩溃重试不得二次调用评价模型');
    assert.equal(retried.turn, 1);
    assert.deepEqual(retried.stateAdvance.appraisal.delta, VALID_DELTA);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), bytes);
  } finally {
    t.cleanup();
  }
});

// ── 4) 失败不阻断提交、情绪只回落、gap 可见 ──────────────────────────────────

test('TurnCommitter appraisal：模型失败/抛错/非法读数/缺系数 → 回合仍提交、情绪只回落、gap 可见', async () => {
  const { t, store, archive } = await sealedArchive();
  try {
    const snapshot = makeSnapshot(archive, store);
    const paths = xinyunPaths(archive.runtimeDir);
    const makeCommitter = (appraise, now = 1600, useDataDir = dataDir) => new TurnCommitter({
      store, dataDir: useDataDir, clock: () => now, maxReplyChars: 150, appraise,
    });
    const baseInput = (messageId, offset = 0) => ({
      archiveId: archive.archiveId,
      sessionId: 'sess-fail',
      messageId,
      userMessage: '你考了第一名',
      speech: '我在这里陪着你',
      maxReplyChars: 150,
      userSeq: 10 + offset,
      assistantSeq: 20 + offset,
    });

    // (a) 模型失败可见结果 + 结果随账本缓存（不二次调用）
    writeFileSync(paths.snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
    let failCalls = 0;
    const failureCommitter = makeCommitter(async () => {
      failCalls += 1;
      return {
        delta: null,
        source: 'dsh-llm',
        error: { code: 'LLM_TIMEOUT', message: '评价调用超时' },
        gaps: ['评价六数模型调用失败：LLM_TIMEOUT：评价调用超时（本轮不推动情绪，保留回落结果）'],
      };
    });
    const failed = await failureCommitter.commitTurn(baseInput('msg-fail-1'));
    assert.equal(failed.turn, 1, '模型失败仍提交回合');
    assert.equal(failCalls, 1);
    assert.equal(failed.stateAdvance.appraisal.status, 'failed');
    assert.equal(failed.stateAdvance.appraisal.error.code, 'LLM_TIMEOUT');
    assert.ok(failed.gaps.some((gap) => gap.includes('LLM_TIMEOUT')));
    const snapAfterFail = readJson(paths.snapshotPath);
    assert.ok(snapAfterFail.gaps.some((gap) => gap.includes('LLM_TIMEOUT')));
    assert.equal(snapAfterFail.stateAdvance.appraisal.applied, false);
    const decayed = expectedDecay(snapshot.character.emotion, 600);
    for (const dim of ['emo_joy', 'emo_sadness', 'emo_disgust', 'emo_fear', 'emo_anger', 'emo_relief']) {
      assertClose(snapAfterFail.character.emotion[dim], decayed[dim], 1e-12, `${dim} 失败只回落`);
    }

    // (b) appraise 抛错也被吸收为可见 gap，不阻断提交；不同轮基于新快照推进
    const throwCommitter = makeCommitter(async () => { throw new Error('boom'); }, 2200);
    const thrown = await throwCommitter.commitTurn(baseInput('msg-throw-1', 1));
    assert.equal(thrown.turn, 2);
    assert.equal(thrown.stateAdvance.appraisal.status, 'failed');
    assert.ok(thrown.gaps.some((gap) => gap.includes('boom')));
    assert.equal(readJson(paths.snapshotPath).turn, 2);

    // (c) d_acceptance 非法读数：gap 可见、只回落
    const acceptCommitter = makeCommitter(async () => ({
      delta: { ...VALID_DELTA, d_acceptance: 0.3 }, source: 'dsh-llm', error: null, gaps: [],
    }), 2800);
    const beforeAccept = readJson(paths.snapshotPath);
    const accepted = await acceptCommitter.commitTurn(baseInput('msg-accept-1', 2));
    assert.equal(accepted.turn, 3);
    assert.equal(accepted.stateAdvance.appraisal.status, 'invalid');
    assert.equal(accepted.stateAdvance.appraisal.error.name, 'AppraisalDeltaError');
    assert.ok(accepted.gaps.some((gap) => gap.includes('d_acceptance')));
    const acceptDecayed = expectedDecay(beforeAccept.character.emotion, 2800 - beforeAccept.at);
    assertClose(readJson(paths.snapshotPath).character.emotion.emo_joy, acceptDecayed.emo_joy, 1e-12, '非法读数只回落');

    // (d) 缺系数：回合仍提交、只回落、gap 可见
    const dir = join(t.dir, 'data-no-coeff');
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(dataDir, 'emotion-half-life.json'), join(dir, 'emotion-half-life.json'));
    copyFileSync(join(dataDir, 'vad-loads.json'), join(dir, 'vad-loads.json'));
    const noCoeffCommitter = makeCommitter(
      async () => ({ delta: { ...VALID_DELTA }, source: 'dsh-llm', error: null, gaps: [] }),
      4600,
      dir,
    );
    const beforeNoCoeff = readJson(paths.snapshotPath);
    const noCoeff = await noCoeffCommitter.commitTurn(baseInput('msg-nocoeff-1', 3));
    assert.equal(noCoeff.turn, 4);
    assert.equal(noCoeff.stateAdvance.appraisal.status, 'coeff-missing');
    assert.ok(noCoeff.gaps.some((gap) => gap.includes('inertia.push_gain_k')));
    const noCoeffDecayed = expectedDecay(beforeNoCoeff.character.emotion, 4600 - beforeNoCoeff.at);
    assertClose(readJson(paths.snapshotPath).character.emotion.emo_joy, noCoeffDecayed.emo_joy, 1e-12, '缺系数只回落');
    assert.equal(readJson(paths.snapshotPath).character.emotion.emo_relief, noCoeffDecayed.emo_relief, '缺系数不改舒缓');
  } finally {
    t.cleanup();
  }
});

test('appraisal 不污染入参/不建会话：state-advance 纯函数返回新快照；appraiseTurn 不追加任何 session/聊天事件', async () => {
  const { ctx, calls } = makeAppraisalCtx({ reply: JSON.stringify(VALID_DELTA) });
  const session = { events: [], append() { throw new Error('appraiseTurn 不得写 session'); } };
  const result = await appraiseTurn({ ctx, dataDir, userMessage: '你好', session });
  assert.equal(result.error, null);
  assert.equal(calls.length, 1);
  assert.equal(session.events.length, 0, '评价调用不碰 DSH 会话');
});
