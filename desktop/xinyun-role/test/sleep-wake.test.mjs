/**
 * test/sleep-wake.test.mjs —— 世界侧 sleep/wake 记账 ＋ wake 触发睡眠巩固（函数层）
 *
 * 全程 fake 临时 runtime/data（tmpdir），不调真实模型、不读写真实档案、不写真实 DSH；
 * 不新增定时器；不新增第二记忆库。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  SLEEP_CONSOLIDATION_GAP,
  SLEEP_CONSOLIDATION_SCHEMA,
  SLEEP_PHASE,
  SLEEP_WAKE_GAP,
  SLEEP_WAKE_SCHEMA,
  SLEEP_WAKE_VERSION,
  WORLD_WAKE_CONSOLIDATE_SCHEMA,
  applySleepConsolidation,
  awarenessReadingOfSleepState,
  canTransitionSleepPhase,
  emptySleepWakeState,
  loadSleepWakeState,
  markDrowsy,
  recordWorldSleep,
  recordWorldWake,
  requestSleep,
  settleWaking,
  sleepPhaseOfSleepingFlag,
  sleepPhaseText,
  sleepWakePath,
  validateSleepWakeState,
  worldWakeAndConsolidate,
  writeWakeEnergyOfSleepState,
} from '../lib/sleep-wake.js';
import { simulateSleepConsolidation } from '../../../app/dist/core/memory/sleep-consolidation.js';
import { activationAt } from '../../../app/dist/core/memory/activation.js';

const writeJson = (file, value) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
};
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function makeTemp(prefix = 'xinyun-sleep-wake-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const runtimeDir = join(root, 'runtime');
  const dataDir = join(root, 'data');
  mkdirSync(runtimeDir, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  return { root, runtimeDir, dataDir, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const MEMORY_SCHEMA = 'memory-library/v1';
function writeMemoryFile(runtimeDir, entries, extra = {}) {
  const file = join(runtimeDir, 'memory.json');
  writeJson(file, { schema: MEMORY_SCHEMA, entries, atoms: [], ...extra });
  return file;
}

const PARAMS = Object.freeze({
  isHighIntensity: (entry) => entry.id === 'm1',
  strengthenFactor: 1.5,
  attenuateFactor: 0.5,
});

function assertNoPath(value, root) {
  const text = JSON.stringify(value);
  assert.equal(text.includes(root), false, '返回值不得泄漏临时根／内部路径');
  assert.equal(text.includes(root.replaceAll('\\', '/')), false, '返回值不得泄漏临时根／内部路径');
  assert.equal(/[A-Za-z]:[\\/]/u.test(text), false, '返回值不得含绝对盘符路径');
}

test('sleep→wake 记账：显式 runtimeDir/now，落 xinyun/sleep-wake.json，只 sleeping 时 wake 返回 woke:true', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    assert.equal(file, join(t.runtimeDir, 'xinyun', 'sleep-wake.json'));
    const before = loadSleepWakeState({ runtimeDir: t.runtimeDir });
    assert.equal(before.status, 'missing');
    assert.equal(before.state.sleeping, false);
    assert.equal(before.state.phase, 'awake');
    assert.deepEqual(emptySleepWakeState(), {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'awake',
      sleeping: false,
      since: null,
      lastSleepAt: null,
      lastWakeAt: null,
      events: [],
    });

    const slept = recordWorldSleep({ runtimeDir: t.runtimeDir, at: 100, now: 101 });
    assert.equal(slept.schema, SLEEP_WAKE_SCHEMA);
    assert.equal(slept.action, 'sleep');
    assert.equal(slept.sleeping, true);
    assert.equal(slept.woke, false);
    assert.equal(slept.duplicate, false);
    assert.equal(slept.changed, true);
    assert.equal(slept.written, true);
    assert.equal(slept.sleepOnset, null);
    assert.deepEqual(slept.gaps.map((gap) => gap.code), [
      'SLEEP_ONSET_MISSING',
      'SLEEP_PRESSURE_INITIALIZED',
      'ENERGY_AXIS_MISSING',
      'WAKE_BAND_INITIAL_CONSTRUCTED',
    ]);
    assert.deepEqual(slept.state, {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'asleep',
      sleeping: true,
      since: 100,
      lastSleepAt: 100,
      lastWakeAt: null,
      sleepPressure: 0.5,
      sleepDebt: 0,
      pressureAt: 100,
      sleepOnset: null,
      wakeKind: null,
      wakeBand: 4,
      events: [{ type: 'sleep', at: 100, recordedAt: 101 }],
    });
    assert.equal(existsSync(file), true);
    assert.deepEqual(readJson(file), slept.state);
    assertNoPath(slept, t.root);

    const woke = recordWorldWake({ runtimeDir: t.runtimeDir, at: 200, now: 201 });
    assert.equal(woke.action, 'wake');
    assert.equal(woke.woke, true);
    assert.equal(woke.sleeping, false);
    assert.equal(woke.duplicate, false);
    assert.equal(woke.changed, true);
    assert.equal(woke.written, true);
    assert.equal(woke.wakeKind, null);
    assert.deepEqual(woke.gaps.map((gap) => gap.code), [
      'WAKE_KIND_MISSING',
      'BAND_BEFORE_WAKE_MISSING',
      'ENERGY_AXIS_MISSING',
    ]);
    const expectedPressure = 0.5 - (1 / 8) * (100 / 3600);
    const expectedDebt = expectedPressure * 0.2;
    assert.ok(Math.abs(woke.state.sleepPressure - expectedPressure) < 1e-12);
    assert.ok(Math.abs(woke.state.sleepDebt - expectedDebt) < 1e-12);
    assert.deepEqual(
      { ...woke.state, sleepPressure: null, sleepDebt: null },
      {
        schema: SLEEP_WAKE_SCHEMA,
        version: SLEEP_WAKE_VERSION,
        phase: 'waking',
        sleeping: false,
        since: 200,
        lastSleepAt: 100,
        lastWakeAt: 200,
        sleepPressure: null,
        sleepDebt: null,
        pressureAt: 200,
        sleepOnset: null,
        wakeKind: null,
        bandBeforeWake: null,
        wakeBand: null,
        events: [
          { type: 'sleep', at: 100, recordedAt: 101 },
          { type: 'wake', at: 200, recordedAt: 201 },
        ],
      },
    );
    assert.deepEqual(readJson(file), woke.state);
    assertNoPath(woke, t.root);
  } finally {
    t.cleanup();
  }
});

test('重复 sleep/wake 幂等且可见；未睡时 wake 不写盘不返回 woke；坏文件 fail-visible 不覆盖', () => {
  const t = makeTemp();
  try {
    const firstWake = recordWorldWake({ runtimeDir: t.runtimeDir, at: 50, now: 50 });
    assert.equal(firstWake.woke, false);
    assert.equal(firstWake.duplicate, true);
    assert.equal(firstWake.changed, false);
    assert.equal(firstWake.written, false);
    assert.equal(firstWake.reason, 'already-awake');
    assert.equal(existsSync(sleepWakePath(t.runtimeDir)), false, '未睡时 wake 不建文件');

    recordWorldSleep({ runtimeDir: t.runtimeDir, at: 100, now: 101 });
    const bytesAfterFirstSleep = readFileSync(sleepWakePath(t.runtimeDir), 'utf8');
    const dupSleep = recordWorldSleep({ runtimeDir: t.runtimeDir, at: 120, now: 121 });
    assert.equal(dupSleep.woke, false);
    assert.equal(dupSleep.duplicate, true);
    assert.equal(dupSleep.changed, false);
    assert.equal(dupSleep.written, false);
    assert.equal(dupSleep.reason, 'already-sleeping');
    assert.equal(dupSleep.state.since, 100, '重复 sleep 不推进 since');
    assert.equal(dupSleep.state.events.length, 1, '重复 sleep 不追加事件');
    assert.equal(readFileSync(sleepWakePath(t.runtimeDir), 'utf8'), bytesAfterFirstSleep);

    const woke = recordWorldWake({ runtimeDir: t.runtimeDir, at: 200, now: 201 });
    assert.equal(woke.woke, true);
    const bytesAfterWake = readFileSync(sleepWakePath(t.runtimeDir), 'utf8');
    const dupWake = recordWorldWake({ runtimeDir: t.runtimeDir, at: 300, now: 301 });
    assert.equal(dupWake.woke, false);
    assert.equal(dupWake.duplicate, true);
    assert.equal(dupWake.changed, false);
    assert.equal(dupWake.written, false);
    assert.equal(dupWake.reason, 'already-awake');
    assert.equal(dupWake.state.events.length, 2);
    assert.equal(readFileSync(sleepWakePath(t.runtimeDir), 'utf8'), bytesAfterWake);

    // 坏文件：读/写均抛 FILE_CORRUPT，原字节保持不动，不静默重置
    const bad = '{"schema":"xinyun-sleep-wake/v1","version":1,"sleeping":"yes"}\n';
    writeFileSync(sleepWakePath(t.runtimeDir), bad, 'utf8');
    for (const fn of [recordWorldSleep, recordWorldWake]) {
      assert.throws(
        () => fn({ runtimeDir: t.runtimeDir, at: 400, now: 400 }),
        (error) => error?.code === 'FILE_CORRUPT' && !error.message.includes(t.runtimeDir),
      );
      assert.equal(readFileSync(sleepWakePath(t.runtimeDir), 'utf8'), bad, '坏文件不得被覆盖');
    }
    writeFileSync(sleepWakePath(t.runtimeDir), '{not json', 'utf8');
    assert.throws(
      () => loadSleepWakeState({ runtimeDir: t.runtimeDir }),
      (error) => error?.code === 'FILE_CORRUPT' && !error.message.includes(t.runtimeDir),
    );
    assert.equal(readFileSync(sleepWakePath(t.runtimeDir), 'utf8'), '{not json');
  } finally {
    t.cleanup();
  }
});

test('缺 memory.json ⇒ missing/gap，不造记忆、不调写口', () => {
  const t = makeTemp();
  try {
    let writes = 0;
    const result = applySleepConsolidation({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 500,
      ...PARAMS,
      writeMemory: () => { writes += 1; },
    });
    assert.equal(result.schema, SLEEP_CONSOLIDATION_SCHEMA);
    assert.equal(result.ok, false);
    assert.equal(result.status, 'missing');
    assert.equal(result.gaps[0].code, SLEEP_CONSOLIDATION_GAP.MEMORY_FILE_MISSING);
    assert.equal(result.library, null);
    assert.equal(result.outcome, null);
    assert.equal(result.written, false);
    assert.equal(writes, 0);
    assert.equal(existsSync(join(t.runtimeDir, 'memory.json')), false, '不得创建记忆库');
    assertNoPath(result, t.root);
  } finally {
    t.cleanup();
  }
});

test('条目缺有限 activation ⇒ ACTIVATION_MISSING gap，不写不造', () => {
  const t = makeTemp();
  try {
    const file = writeMemoryFile(t.runtimeDir, [
      { id: 'm1', text: '有激活', activation: 2 },
      { id: 'm2', text: '真实档案条目形状：无 activation' },
      { id: 'm3', text: '坏 activation', activation: 'NaN' },
    ]);
    const before = readFileSync(file, 'utf8');
    let writes = 0;
    const result = applySleepConsolidation({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 500,
      ...PARAMS,
      writeMemory: () => { writes += 1; },
    });
    assert.equal(result.ok, false);
    assert.equal(result.status, 'gap');
    assert.deepEqual(result.gaps.map((gap) => gap.code), [SLEEP_CONSOLIDATION_GAP.ACTIVATION_MISSING]);
    assert.match(result.gaps[0].message, /2\/3/u);
    assert.equal(result.written, false);
    assert.equal(result.library, null);
    assert.equal(writes, 0);
    assert.equal(readFileSync(file, 'utf8'), before, '不写不造 activation');
    assertNoPath(result, t.root);
  } finally {
    t.cleanup();
  }
});

test('缺 isHighIntensity/strengthenFactor/attenuateFactor ⇒ CONSOLIDATION_PARAMS_MISSING gap，不写', () => {
  const t = makeTemp();
  try {
    const file = writeMemoryFile(t.runtimeDir, [
      { id: 'm1', text: 'a', activation: 2 },
      { id: 'm2', text: 'b', activation: 4 },
    ]);
    const before = readFileSync(file, 'utf8');
    let writes = 0;
    const result = applySleepConsolidation({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 500,
      isHighIntensity: PARAMS.isHighIntensity,
      strengthenFactor: 1.5,
      writeMemory: () => { writes += 1; },
    });
    assert.equal(result.ok, false);
    assert.equal(result.status, 'gap');
    assert.deepEqual(result.gaps.map((gap) => gap.code), [SLEEP_CONSOLIDATION_GAP.CONSOLIDATION_PARAMS_MISSING]);
    assert.match(result.gaps[0].message, /attenuateFactor/u);
    assert.equal(result.written, false);
    assert.equal(result.library, null);
    assert.equal(writes, 0);
    assert.equal(readFileSync(file, 'utf8'), before);

    writeMemoryFile(t.runtimeDir, [{ id: 'm1', text: '无激活' }]);
    const both = applySleepConsolidation({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 500,
      writeMemory: () => { writes += 1; },
    });
    const codes = both.gaps.map((gap) => gap.code);
    assert.ok(codes.includes(SLEEP_CONSOLIDATION_GAP.CONSOLIDATION_PARAMS_MISSING));
    assert.ok(codes.includes(SLEEP_CONSOLIDATION_GAP.ACTIVATION_MISSING));
    assert.equal(writes, 0);
  } finally {
    t.cleanup();
  }
});

test('参数齐全：经 compiled simulateSleepConsolidation 得 outcome，写回调恰好一次（新数组+outcome）', () => {
  const t = makeTemp();
  try {
    const entries = [
      { id: 'm1', text: '高强度', activation: 2, lastAt: 10 },
      { id: 'm2', text: '低强度', activation: 4, lastAt: 11 },
      { id: 'm3', text: '不动', activation: 8, lastAt: 12 },
    ];
    const file = writeMemoryFile(t.runtimeDir, entries, { atoms: [{ id: 'a1' }], extraTop: 'keep' });
    const before = readFileSync(file, 'utf8');

    const calls = [];
    const result = applySleepConsolidation({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 500,
      ...PARAMS,
      writeMemory: (library, outcome) => {
        calls.push({ library: structuredClone(library), outcome: structuredClone(outcome) });
        return { written: true };
      },
    });

    const expected = simulateSleepConsolidation({ library: entries, ...PARAMS });
    assert.equal(expected.outcome.status, 'resolved');
    assert.equal(result.ok, true);
    assert.equal(result.status, 'ok');
    assert.deepEqual(result.gaps, []);
    assert.equal(result.changed, true);
    assert.equal(result.writable, true);
    assert.equal(result.written, true);
    assert.deepEqual(result.outcome, expected.outcome.value);
    assert.deepEqual(result.library, expected.library);
    assert.deepEqual(result.outcome.strengthenedIds, ['m1']);
    assert.deepEqual(result.outcome.attenuatedIds, ['m2', 'm3']);
    assert.deepEqual(result.outcome.untouchedIds, []);
    assert.equal(result.outcome.triggerNote, expected.outcome.value.triggerNote);
    assert.deepEqual(result.outcome.changes.map((change) => [change.id, change.branch, change.activationBefore, change.activationAfter, change.delta]), [
      ['m1', '强化', 2, 3, 1],
      ['m2', '衰减', 4, 2, 2],
      ['m3', '衰减', 8, 4, 4],
    ]);
    assert.deepEqual(result.library.map((entry) => [entry.id, entry.activation]), [['m1', 3], ['m2', 2], ['m3', 4]]);
    assert.equal(calls.length, 1, '写回调只调用一次');
    assert.deepEqual(calls[0].library, result.library);
    assert.deepEqual(calls[0].outcome, result.outcome);
    assert.equal(readFileSync(file, 'utf8'), before, '未提供写盘实现时本函数不改 memory.json');
    assertNoPath(result, t.root);
  } finally {
    t.cleanup();
  }
});

test('参数齐全但无实际变化（倍率 1）：不调写回调，仍返回可写结果；不提供写口只返回结果', () => {
  const t = makeTemp();
  try {
    const entries = [
      { id: 'm1', text: '高强度', activation: 2 },
      { id: 'm2', text: '低强度', activation: 4 },
    ];
    writeMemoryFile(t.runtimeDir, entries);
    let writes = 0;
    const noChange = applySleepConsolidation({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 500,
      isHighIntensity: PARAMS.isHighIntensity,
      strengthenFactor: 1,
      attenuateFactor: 1,
      writeMemory: () => { writes += 1; },
    });
    assert.equal(noChange.ok, true);
    assert.equal(noChange.status, 'ok');
    assert.equal(noChange.changed, false);
    assert.equal(noChange.writable, false);
    assert.equal(noChange.written, false);
    assert.equal(writes, 0, '无变化不写');
    assert.equal(noChange.outcome.changes.length, 2);

    const noWriter = applySleepConsolidation({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 500,
      ...PARAMS,
    });
    assert.equal(noWriter.ok, true);
    assert.equal(noWriter.changed, true);
    assert.equal(noWriter.writable, true);
    assert.equal(noWriter.written, false);
    assert.deepEqual(noWriter.library.map((entry) => entry.activation), [3, 2]);
  } finally {
    t.cleanup();
  }
});

test('worldWakeAndConsolidate：非 sleeping 不巩固；sleeping 且有激活/参数/写口才巩固一次', () => {
  const t = makeTemp();
  try {
    writeMemoryFile(t.runtimeDir, [
      { id: 'm1', text: '高强度', activation: 2 },
      { id: 'm2', text: '低强度', activation: 4 },
    ]);
    const calls = [];
    const writeMemory = (library, outcome) => { calls.push([library, outcome]); };

    // 1) 非 sleeping：wake 不返回 woke、不执行巩固、不调写口
    const notSleeping = worldWakeAndConsolidate({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 600,
      ...PARAMS,
      writeMemory,
    });
    assert.equal(notSleeping.schema, WORLD_WAKE_CONSOLIDATE_SCHEMA);
    assert.equal(notSleeping.woke, false);
    assert.equal(notSleeping.ok, true);
    assert.equal(notSleeping.wake.written, false);
    assert.equal(notSleeping.consolidation.executed, false);
    assert.equal(notSleeping.consolidation.status, 'skipped');
    assert.equal(notSleeping.consolidation.gaps[0].code, SLEEP_CONSOLIDATION_GAP.WAKE_NOT_TRIGGERED);
    assert.equal(calls.length, 0);

    // 2) sleeping：wake 触发巩固一次
    recordWorldSleep({ runtimeDir: t.runtimeDir, at: 700, now: 700 });
    const woke = worldWakeAndConsolidate({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 800,
      ...PARAMS,
      writeMemory,
    });
    assert.equal(woke.woke, true);
    assert.equal(woke.wake.written, true);
    assert.equal(woke.wake.state.sleeping, false);
    assert.equal(woke.wake.state.lastWakeAt, 800);
    assert.equal(woke.consolidation.executed, true);
    assert.equal(woke.consolidation.status, 'ok');
    assert.equal(woke.consolidation.written, true);
    assert.equal(woke.ok, true);
    assert.equal(calls.length, 1);
    assert.deepEqual(woke.consolidation.library.map((entry) => entry.activation), [3, 2]);
    assertNoPath(woke, t.root);

    // 3) 再次 wake 时已不是 sleeping：不重复巩固
    const again = worldWakeAndConsolidate({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 900,
      ...PARAMS,
      writeMemory,
    });
    assert.equal(again.woke, false);
    assert.equal(again.consolidation.status, 'skipped');
    assert.equal(calls.length, 1);
  } finally {
    t.cleanup();
  }
});

test('worldWakeAndConsolidate：缺写口/缺 activation/缺参数时 wake 记账成功但巩固如实 gap，不写', () => {
  const t = makeTemp();
  try {
    writeMemoryFile(t.runtimeDir, [
      { id: 'm1', text: '无激活' },
      { id: 'm2', text: '低强度', activation: 4 },
    ]);
    const calls = [];
    const writeMemory = (library, outcome) => { calls.push([library, outcome]); };

    // 缺写口：不执行 consolidation
    recordWorldSleep({ runtimeDir: t.runtimeDir, at: 100, now: 100 });
    const noWriter = worldWakeAndConsolidate({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 200,
      ...PARAMS,
    });
    assert.equal(noWriter.woke, true);
    assert.equal(noWriter.wake.written, true);
    assert.equal(noWriter.consolidation.executed, false);
    assert.equal(noWriter.consolidation.status, 'skipped');
    assert.deepEqual(noWriter.consolidation.gaps.map((gap) => gap.code), [SLEEP_CONSOLIDATION_GAP.WRITE_MEMORY_MISSING]);
    assert.equal(calls.length, 0);

    // 有写口但缺 activation：如实 gap，不调用写口
    recordWorldSleep({ runtimeDir: t.runtimeDir, at: 300, now: 300 });
    const missingActivation = worldWakeAndConsolidate({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 400,
      ...PARAMS,
      writeMemory,
    });
    assert.equal(missingActivation.woke, true);
    assert.equal(missingActivation.wake.written, true);
    assert.equal(missingActivation.ok, false);
    assert.equal(missingActivation.consolidation.executed, false);
    assert.equal(missingActivation.consolidation.status, 'gap');
    assert.deepEqual(missingActivation.consolidation.gaps.map((gap) => gap.code), [SLEEP_CONSOLIDATION_GAP.ACTIVATION_MISSING]);
    assert.equal(calls.length, 0);

    // 有写口、有 activation 但缺参数：如实 gap，不调用写口
    writeMemoryFile(t.runtimeDir, [{ id: 'm1', text: 'a', activation: 2 }]);
    recordWorldSleep({ runtimeDir: t.runtimeDir, at: 500, now: 500 });
    const missingParams = worldWakeAndConsolidate({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 600,
      isHighIntensity: PARAMS.isHighIntensity,
      writeMemory,
    });
    assert.equal(missingParams.woke, true);
    assert.equal(missingParams.consolidation.status, 'gap');
    assert.deepEqual(missingParams.consolidation.gaps.map((gap) => gap.code), [SLEEP_CONSOLIDATION_GAP.CONSOLIDATION_PARAMS_MISSING]);
    assert.equal(missingParams.consolidation.written, false);
    assert.equal(calls.length, 0);
    assertNoPath({ noWriter, missingActivation, missingParams }, t.root);
  } finally {
    t.cleanup();
  }
});

test('显式 d：缺 activation 的条目用 compiled activationAt 计算并参与巩固；写回保持原形状不新增字段', () => {
  const t = makeTemp();
  try {
    const entries = [
      { id: 'm1', text: '高强度', useEpochSeconds: [0, 18000], at: 0, lastAt: 18000 },
      { id: 'm2', text: '低强度', useEpochSeconds: [36000], at: 36000, lastAt: 36000 },
    ];
    const file = writeMemoryFile(t.runtimeDir, entries, { atoms: [{ id: 'a1' }] });
    const before = readFileSync(file, 'utf8');
    const now = 72000;
    const activationDecayExponent = 0.5;

    const effective = entries.map((entry) => ({
      ...entry,
      activation: activationAt(entry, now, { activationDecayExponent }).value,
    }));
    const expected = simulateSleepConsolidation({ library: effective, ...PARAMS });
    assert.equal(expected.outcome.status, 'resolved');

    const calls = [];
    const result = applySleepConsolidation({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now,
      ...PARAMS,
      activationDecayExponent,
      writeMemory: (library, outcome) => {
        calls.push({ library: structuredClone(library), outcome: structuredClone(outcome) });
        return { written: true };
      },
    });

    assert.equal(result.ok, true);
    assert.equal(result.status, 'ok');
    assert.deepEqual(result.gaps, []);
    assert.deepEqual(result.outcome, expected.outcome.value);
    assert.equal(result.changed, true);
    assert.equal(result.written, true);
    assert.deepEqual(
      result.outcome.changes.map((change) => [change.id, change.activationBefore, change.activationAfter]),
      [
        ['m1', effective[0].activation, effective[0].activation * PARAMS.strengthenFactor],
        ['m2', effective[1].activation, effective[1].activation * PARAMS.attenuateFactor],
      ],
    );

    assert.deepEqual(result.library, entries, '写回的 library 保持原条目形状，不新增 activation 字段');
    assert.equal(Object.hasOwn(result.library[0], 'activation'), false);
    assert.equal(Object.hasOwn(result.library[1], 'activation'), false);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].library, entries);
    assert.deepEqual(calls[0].outcome, result.outcome);
    assert.equal(readFileSync(file, 'utf8'), before, '本函数不改 memory.json、不持久化计算出的 activation');
    assertNoPath(result, t.root);
  } finally {
    t.cleanup();
  }
});

test('混合条目：已有有限 activation 走原路径不被公式覆盖；缺 activation 的用显式 d 算，写回仅原有条目带 activation', () => {
  const t = makeTemp();
  try {
    const entries = [
      { id: 'm1', text: '已有激活', activation: 2, useEpochSeconds: [0] },
      { id: 'm2', text: '缺激活', useEpochSeconds: [36000] },
    ];
    const file = writeMemoryFile(t.runtimeDir, entries);
    const before = readFileSync(file, 'utf8');
    const now = 72000;
    const d = 0.5;
    const computed = activationAt(entries[1], now, { activationDecayExponent: d }).value;
    const effective = [{ ...entries[0] }, { ...entries[1], activation: computed }];
    const expected = simulateSleepConsolidation({ library: effective, ...PARAMS });

    let written = null;
    const result = applySleepConsolidation({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now,
      ...PARAMS,
      activationDecayExponent: d,
      writeMemory: (library, outcome) => { written = { library, outcome }; },
    });
    assert.equal(result.ok, true);
    assert.deepEqual(result.outcome, expected.outcome.value);
    assert.deepEqual(
      result.outcome.changes.map((change) => [change.id, change.activationBefore, change.activationAfter]),
      [
        ['m1', 2, 2 * PARAMS.strengthenFactor],
        ['m2', computed, computed * PARAMS.attenuateFactor],
      ],
      '已有 activation 不被公式覆盖',
    );
    assert.deepEqual(result.library, [
      { ...entries[0], activation: 2 * PARAMS.strengthenFactor },
      entries[1],
    ]);
    assert.equal(Object.hasOwn(result.library[1], 'activation'), false);
    assert.deepEqual(written.library, result.library);
    assert.deepEqual(written.outcome, result.outcome);
    assert.equal(readFileSync(file, 'utf8'), before);
    assertNoPath(result, t.root);
  } finally {
    t.cleanup();
  }
});

test('有 useEpochSeconds 但缺 d／历史坏：仍 ACTIVATION_MISSING gap，不造数不写', () => {
  const t = makeTemp();
  try {
    const file = writeMemoryFile(t.runtimeDir, [
      { id: 'm1', text: '可算但缺 d', useEpochSeconds: [0, 36000] },
      { id: 'm2', text: '坏历史', useEpochSeconds: [] },
    ]);
    const before = readFileSync(file, 'utf8');
    let writes = 0;
    const result = applySleepConsolidation({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now: 72000,
      ...PARAMS,
      writeMemory: () => { writes += 1; },
    });
    assert.equal(result.ok, false);
    assert.equal(result.status, 'gap');
    assert.deepEqual(result.gaps.map((gap) => gap.code), [SLEEP_CONSOLIDATION_GAP.ACTIVATION_MISSING]);
    assert.match(result.gaps[0].message, /2\/2/u);
    assert.equal(result.written, false);
    assert.equal(writes, 0);
    assert.equal(readFileSync(file, 'utf8'), before);
    assertNoPath(result, t.root);
  } finally {
    t.cleanup();
  }
});

test('worldWakeAndConsolidate 透传 activationDecayExponent：醒来后按 compiled activationAt 计算并巩固一次', () => {
  const t = makeTemp();
  try {
    const entries = [
      { id: 'm1', text: '高强度', useEpochSeconds: [0, 18000] },
      { id: 'm2', text: '低强度', useEpochSeconds: [36000] },
    ];
    writeMemoryFile(t.runtimeDir, entries);
    const now = 72000;
    const d = 0.5;
    const calls = [];
    recordWorldSleep({ runtimeDir: t.runtimeDir, at: 60000, now: 60000 });
    const woke = worldWakeAndConsolidate({
      runtimeDir: t.runtimeDir,
      dataDir: t.dataDir,
      now,
      ...PARAMS,
      activationDecayExponent: d,
      writeMemory: (library, outcome) => { calls.push({ library, outcome }); },
    });
    assert.equal(woke.woke, true);
    assert.equal(woke.ok, true);
    assert.equal(woke.consolidation.executed, true);
    assert.equal(woke.consolidation.status, 'ok');
    assert.equal(woke.consolidation.written, true);
    assert.equal(calls.length, 1);
    assert.deepEqual(woke.consolidation.library, entries, '写回不新增 activation 字段');
    assert.deepEqual(
      woke.consolidation.outcome.changes.map((change) => change.id),
      ['m1', 'm2'],
    );
    assertNoPath(woke, t.root);
  } finally {
    t.cleanup();
  }
});

test('sleep-wake v1 旧文件兼容：缺 phase 按 sleeping 推导（true→asleep / false→awake），不改写原文件', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    const oldSleeping = {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      sleeping: true,
      since: 50,
      lastSleepAt: 50,
      lastWakeAt: null,
      events: [{ type: 'sleep', at: 50, recordedAt: 51 }],
    };
    writeJson(file, oldSleeping);
    const beforeBytes = readFileSync(file, 'utf8');
    const loaded = loadSleepWakeState({ runtimeDir: t.runtimeDir });
    assert.equal(loaded.status, 'ok');
    assert.equal(loaded.state.phase, 'asleep');
    assert.equal(loaded.state.sleeping, true);
    assert.equal(loaded.state.since, 50);
    assert.deepEqual(loaded.state.events, oldSleeping.events);
    assert.equal(readFileSync(file, 'utf8'), beforeBytes, '读取旧文件不改写');
    assert.equal(sleepPhaseOfSleepingFlag(true), 'asleep');
    assert.equal(sleepPhaseOfSleepingFlag(false), 'awake');

    const oldAwake = {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      sleeping: false,
      since: 80,
      lastSleepAt: 50,
      lastWakeAt: 80,
      events: [
        { type: 'sleep', at: 50, recordedAt: 51 },
        { type: 'wake', at: 80, recordedAt: 81 },
      ],
    };
    writeJson(file, oldAwake);
    const loadedAwake = loadSleepWakeState({ runtimeDir: t.runtimeDir });
    assert.equal(loadedAwake.state.phase, 'awake');
    assert.equal(loadedAwake.state.sleeping, false);
    assert.equal(validateSleepWakeState(oldAwake).phase, 'awake');

    // 旧文件 wake 后：sleeping=false（相容旧 already-awake 语义），phase=awake
    const wake = recordWorldWake({ runtimeDir: t.runtimeDir, at: 90, now: 91 });
    assert.equal(wake.woke, false);
    assert.equal(wake.duplicate, true);
    assert.equal(wake.changed, false);
    assert.equal(wake.written, false);
    assert.equal(wake.phase, 'awake');
    assert.equal(wake.reason, 'already-awake');
  } finally {
    t.cleanup();
  }
});

test('四相位转换：awake→drowsy→asleep→waking→awake；事件仅世界 sleep/wake；非法转换 fail-visible 不覆盖', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    assert.equal(canTransitionSleepPhase('awake', 'drowsy'), true);
    assert.equal(canTransitionSleepPhase('drowsy', 'asleep'), true);
    assert.equal(canTransitionSleepPhase('asleep', 'waking'), true);
    assert.equal(canTransitionSleepPhase('waking', 'awake'), true);
    assert.equal(canTransitionSleepPhase('waking', 'asleep'), true, 'world.sleep 可在 waking 后再入睡');
    assert.equal(canTransitionSleepPhase('asleep', 'drowsy'), false);
    assert.equal(canTransitionSleepPhase('waking', 'drowsy'), false);
    assert.equal(canTransitionSleepPhase('drowsy', 'waking'), false);
    assert.equal(canTransitionSleepPhase('nope', 'awake'), false);
    assert.equal(sleepPhaseText('awake'), '醒着');
    assert.match(sleepPhaseText('drowsy'), /困/u);
    assert.equal(sleepPhaseText('asleep'), '睡着');
    assert.match(sleepPhaseText('waking'), /睡眠惯性/u);

    const drowsy = markDrowsy({ runtimeDir: t.runtimeDir, at: 10, now: 11 });
    assert.equal(drowsy.ok, true);
    assert.equal(drowsy.action, 'drowsy');
    assert.equal(drowsy.phase, 'drowsy');
    assert.equal(drowsy.sleeping, false);
    assert.equal(drowsy.changed, true);
    assert.equal(drowsy.written, true);
    assert.equal(drowsy.duplicate, false);
    assert.deepEqual(drowsy.state, {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'drowsy',
      sleeping: false,
      since: 10,
      lastSleepAt: null,
      lastWakeAt: null,
      sleepPressure: 0.5,
      sleepDebt: 0,
      pressureAt: 10,
      sleepOnset: null,
      wakeKind: null,
      events: [],
    });
    const bytesDrowsy = readFileSync(file, 'utf8');
    const drowsyAgain = markDrowsy({ runtimeDir: t.runtimeDir, at: 12, now: 13 });
    assert.equal(drowsyAgain.duplicate, true);
    assert.equal(drowsyAgain.changed, false);
    assert.equal(drowsyAgain.written, false);
    assert.equal(drowsyAgain.reason, 'already-drowsy');
    assert.equal(readFileSync(file, 'utf8'), bytesDrowsy);

    const slept = recordWorldSleep({ runtimeDir: t.runtimeDir, at: 20, now: 21 });
    assert.equal(slept.phase, 'asleep');
    assert.equal(slept.sleeping, true);
    assert.equal(slept.woke, false);
    assert.equal(slept.state.since, 20);
    assert.equal(slept.state.lastSleepAt, 20);
    assert.equal(slept.state.events.length, 1);
    assert.deepEqual(slept.state.events[0], { type: 'sleep', at: 20, recordedAt: 21 });

    const woke = recordWorldWake({ runtimeDir: t.runtimeDir, at: 30, now: 31 });
    assert.equal(woke.phase, 'waking');
    assert.equal(woke.sleeping, false);
    assert.equal(woke.woke, true);
    assert.equal(woke.state.since, 30);
    assert.equal(woke.state.lastWakeAt, 30);
    assert.deepEqual(woke.state.events.map((event) => event.type), ['sleep', 'wake']);

    // waking 时非法 markDrowsy fail-visible 且不覆盖
    const bytesWaking = readFileSync(file, 'utf8');
    assert.throws(
      () => markDrowsy({ runtimeDir: t.runtimeDir, at: 35, now: 36 }),
      (error) => error?.code === 'SLEEP_TRANSITION_INVALID' && !error.message.includes(t.runtimeDir),
    );
    assert.equal(readFileSync(file, 'utf8'), bytesWaking, '非法转换不得覆盖原文件');

    // waking 时世界确认再次入睡合法
    const sleptAgain = recordWorldSleep({ runtimeDir: t.runtimeDir, at: 37, now: 38 });
    assert.equal(sleptAgain.phase, 'asleep');
    assert.equal(sleptAgain.sleeping, true);
    assert.equal(sleptAgain.changed, true);
    assert.deepEqual(sleptAgain.state.events.map((event) => event.type), ['sleep', 'wake', 'sleep']);
    assert.throws(
      () => markDrowsy({ runtimeDir: t.runtimeDir, at: 39, now: 40 }),
      (error) => error?.code === 'SLEEP_TRANSITION_INVALID',
    );
    assert.throws(
      () => settleWaking({ runtimeDir: t.runtimeDir, at: 39, now: 40 }),
      (error) => error?.code === 'SLEEP_TRANSITION_INVALID',
    );
    assert.equal(recordWorldWake({ runtimeDir: t.runtimeDir, at: 50, now: 51 }).phase, 'waking');
    const settled = settleWaking({ runtimeDir: t.runtimeDir, at: 60, now: 61 });
    assert.equal(settled.ok, true);
    assert.equal(settled.action, 'settle-waking');
    assert.equal(settled.phase, 'awake');
    assert.equal(settled.sleeping, false);
    assert.equal(settled.changed, true);
    assert.equal(settled.written, true);
    assert.equal(settled.state.schema, SLEEP_WAKE_SCHEMA);
    assert.equal(settled.state.version, SLEEP_WAKE_VERSION);
    assert.equal(settled.state.phase, 'awake');
    assert.equal(settled.state.sleeping, false);
    assert.equal(settled.state.since, 60);
    assert.equal(settled.state.lastSleepAt, 37);
    assert.equal(settled.state.lastWakeAt, 50);
    assert.ok(settled.state.sleepPressure >= 0 && settled.state.sleepPressure <= 1);
    assert.ok(settled.state.sleepDebt >= 0 && settled.state.sleepDebt <= 1);
    assert.equal(settled.state.pressureAt, 50);
    assert.equal(settled.state.sleepOnset, null);
    assert.equal(settled.state.wakeKind, null);
    assert.deepEqual(settled.state.events, [
      { type: 'sleep', at: 20, recordedAt: 21 },
      { type: 'wake', at: 30, recordedAt: 31 },
      { type: 'sleep', at: 37, recordedAt: 38 },
      { type: 'wake', at: 50, recordedAt: 51 },
    ]);
    const bytesAwake = readFileSync(file, 'utf8');
    const settledAgain = settleWaking({ runtimeDir: t.runtimeDir, at: 62, now: 63 });
    assert.equal(settledAgain.duplicate, true);
    assert.equal(settledAgain.changed, false);
    assert.equal(settledAgain.written, false);
    assert.equal(settledAgain.reason, 'already-awake');
    assert.equal(readFileSync(file, 'utf8'), bytesAwake);

    // drowsy 时 settleWaking 非法（未睡过、非 waking）
    markDrowsy({ runtimeDir: t.runtimeDir, at: 70, now: 71 });
    assert.throws(
      () => settleWaking({ runtimeDir: t.runtimeDir, at: 72, now: 73 }),
      (error) => error?.code === 'SLEEP_TRANSITION_INVALID',
    );

    // 显式 runtimeDir/at 校验；无路径泄露；无 tmp 残留
    for (const fn of [markDrowsy, settleWaking]) {
      assert.throws(() => fn({ at: 1 }), (error) => error?.code === 'INVALID_INPUT');
      assert.throws(() => fn({ runtimeDir: t.runtimeDir }), (error) => error?.code === 'INVALID_INPUT');
      assert.throws(() => fn({ runtimeDir: '', at: 1 }), (error) => error?.code === 'INVALID_INPUT');
    }
    assert.equal(existsSync(`${file}.tmp`), false);
    assertNoPath(settled, t.root);
  } finally {
    t.cleanup();
  }
});

test('坏 phase / phase 与 sleeping 不一致：fail-visible 抛 FILE_CORRUPT，不覆盖不重置', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    const cases = [
      { phase: 'dreaming', sleeping: false },
      { phase: 3, sleeping: false },
      { phase: null, sleeping: false },
      { phase: 'asleep', sleeping: false },
      { phase: 'awake', sleeping: true },
      { phase: 'waking', sleeping: true },
    ];
    for (const extra of cases) {
      const bad = {
        schema: SLEEP_WAKE_SCHEMA,
        version: SLEEP_WAKE_VERSION,
        since: 10,
        lastSleepAt: 5,
        lastWakeAt: null,
        events: [],
        ...extra,
      };
      writeJson(file, bad);
      const expectedRaw = readFileSync(file, 'utf8');
      for (const fn of [
        () => loadSleepWakeState({ runtimeDir: t.runtimeDir }),
        () => recordWorldSleep({ runtimeDir: t.runtimeDir, at: 20, now: 21 }),
        () => recordWorldWake({ runtimeDir: t.runtimeDir, at: 20, now: 21 }),
        () => markDrowsy({ runtimeDir: t.runtimeDir, at: 20, now: 21 }),
        () => settleWaking({ runtimeDir: t.runtimeDir, at: 20, now: 21 }),
      ]) {
        assert.throws(
          fn,
          (error) => error?.code === 'FILE_CORRUPT' && !error.message.includes(t.runtimeDir),
        );
      }
      assert.equal(readFileSync(file, 'utf8'), expectedRaw, '坏文件不得被覆盖或重置');
    }
  } finally {
    t.cleanup();
  }
});

test('requestSleep：awake→asleep 单事件记 requestedBy/reason、原子写单一状态文件、不写记忆库', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    assert.equal(existsSync(file), false);

    const slept = requestSleep({ runtimeDir: t.runtimeDir, at: 100, now: 101, reason: '困了' });
    assert.equal(slept.schema, SLEEP_WAKE_SCHEMA);
    assert.equal(slept.version, SLEEP_WAKE_VERSION);
    assert.equal(slept.ok, true);
    assert.equal(slept.action, 'request-sleep');
    assert.equal(slept.type, 'sleep');
    assert.equal(slept.requestedBy, 'character');
    assert.equal(slept.reason, '困了');
    assert.equal(slept.phase, 'asleep');
    assert.equal(slept.sleeping, true);
    assert.equal(slept.woke, false);
    assert.equal(slept.duplicate, false);
    assert.equal(slept.changed, true);
    assert.equal(slept.written, true);
    assert.equal(slept.file, 'xinyun/sleep-wake.json');
    assert.equal(slept.duplicateReason, undefined);
    assert.equal(slept.sleepOnset, 'request');
    assert.deepEqual(slept.state, {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'asleep',
      sleeping: true,
      since: 100,
      lastSleepAt: 100,
      lastWakeAt: null,
      sleepPressure: 0.5,
      sleepDebt: 0,
      pressureAt: 100,
      sleepOnset: 'request',
      wakeKind: null,
      wakeBand: 4,
      events: [{ type: 'sleep', at: 100, recordedAt: 101, requestedBy: 'character', reason: '困了' }],
    });
    assert.equal(existsSync(file), true);
    assert.deepEqual(readJson(file), slept.state);
    assert.equal(existsSync(join(t.runtimeDir, 'memory.json')), false, '不写记忆库/不造第二状态');
    assert.equal(existsSync(join(t.runtimeDir, 'xinyun', 'sleep-wake.json.tmp')), false);
    assertNoPath(slept, t.root);
  } finally {
    t.cleanup();
  }
});

test('requestSleep：reason 可省略；drowsy→asleep、waking→asleep 合法；已 asleep 幂等且不双账', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    // drowsy → asleep（reason 省略）
    markDrowsy({ runtimeDir: t.runtimeDir, at: 10, now: 11 });
    const fromDrowsy = requestSleep({ runtimeDir: t.runtimeDir, at: 20, now: 21 });
    assert.equal(fromDrowsy.phase, 'asleep');
    assert.equal(fromDrowsy.reason, null);
    assert.equal(fromDrowsy.requestedBy, 'character');
    assert.equal(fromDrowsy.duplicate, false);
    assert.equal(fromDrowsy.changed, true);
    assert.deepEqual(fromDrowsy.state.events, [
      { type: 'sleep', at: 20, recordedAt: 21, requestedBy: 'character' },
    ]);
    assert.equal(Object.hasOwn(fromDrowsy.state.events[0], 'reason'), false);
    assert.deepEqual(readJson(file), fromDrowsy.state);

    // 已 asleep：幂等，不写盘、不追加事件
    const bytesAsleep = readFileSync(file, 'utf8');
    const again = requestSleep({ runtimeDir: t.runtimeDir, at: 25, now: 26, reason: '再睡' });
    assert.equal(again.phase, 'asleep');
    assert.equal(again.duplicate, true);
    assert.equal(again.duplicateReason, 'already-asleep');
    assert.equal(again.changed, false);
    assert.equal(again.written, false);
    assert.equal(again.requestedBy, 'character');
    assert.equal(again.reason, '再睡');
    assert.equal(again.state.events.length, 1);
    assert.equal(readFileSync(file, 'utf8'), bytesAsleep);

    // 已 asleep 后世界 world.sleep 也只幂等，不重复记事件（无双账）
    const worldDup = recordWorldSleep({ runtimeDir: t.runtimeDir, at: 30, now: 31 });
    assert.equal(worldDup.duplicate, true);
    assert.equal(worldDup.changed, false);
    assert.equal(worldDup.written, false);
    assert.equal(worldDup.state.events.length, 1);
    assert.equal(readFileSync(file, 'utf8'), bytesAsleep);

    // asleep → waking → requestSleep：按合法转换表 waking→asleep 进入，只追加一条事件
    const woke = recordWorldWake({ runtimeDir: t.runtimeDir, at: 40, now: 41 });
    assert.equal(woke.phase, 'waking');
    assert.equal(woke.woke, true);
    const backToSleep = requestSleep({ runtimeDir: t.runtimeDir, at: 50, now: 51, reason: '回去睡' });
    assert.equal(backToSleep.phase, 'asleep');
    assert.equal(backToSleep.sleeping, true);
    assert.equal(backToSleep.duplicate, false);
    assert.equal(backToSleep.changed, true);
    assert.equal(backToSleep.written, true);
    assert.equal(backToSleep.state.since, 50);
    assert.equal(backToSleep.state.lastSleepAt, 50);
    assert.equal(backToSleep.state.lastWakeAt, 40);
    assert.deepEqual(backToSleep.state.events.map((event) => event.type), ['sleep', 'wake', 'sleep']);
    assert.deepEqual(backToSleep.state.events[2], {
      type: 'sleep', at: 50, recordedAt: 51, requestedBy: 'character', reason: '回去睡',
    });
    assert.deepEqual(readJson(file), backToSleep.state);
    assert.equal(canTransitionSleepPhase('waking', 'asleep'), true);
    assert.equal(canTransitionSleepPhase('waking', 'drowsy'), false);
    assertNoPath(backToSleep, t.root);
  } finally {
    t.cleanup();
  }
});

test('requestSleep：坏文件 fail-visible 不覆盖；显式入参与 reason 校验；不创建文件', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    for (const fn of [
      () => requestSleep({ at: 1, now: 2 }),
      () => requestSleep({ runtimeDir: t.runtimeDir }),
      () => requestSleep({ runtimeDir: '', at: 1 }),
      () => requestSleep({ runtimeDir: t.runtimeDir, at: 1, reason: '' }),
      () => requestSleep({ runtimeDir: t.runtimeDir, at: 1, reason: 123 }),
    ]) {
      assert.throws(fn, (error) => error?.code === 'INVALID_INPUT');
    }
    assert.equal(existsSync(file), false, '非法入参不创建状态文件');

    const bad = '{"schema":"xinyun-sleep-wake/v1","version":1,"phase":"dreaming","sleeping":false,"events":[]}\n';
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bad, 'utf8');
    const raw = readFileSync(file, 'utf8');
    assert.throws(
      () => requestSleep({ runtimeDir: t.runtimeDir, at: 10, now: 11 }),
      (error) => error?.code === 'FILE_CORRUPT' && !error.message.includes(t.runtimeDir),
    );
    assert.equal(readFileSync(file, 'utf8'), raw, '坏文件不得被覆盖或重置');

    writeFileSync(file, '{not json', 'utf8');
    const badJson = readFileSync(file, 'utf8');
    assert.throws(
      () => requestSleep({ runtimeDir: t.runtimeDir, at: 10, now: 11 }),
      (error) => error?.code === 'FILE_CORRUPT',
    );
    assert.equal(readFileSync(file, 'utf8'), badJson);
  } finally {
    t.cleanup();
  }
});

test('writeWakeEnergyOfSleepState：仅 asleep 写回同一文件只改 wakeEnergy；同值幂等/force；非 asleep 不写；坏值/坏文件 fail-visible', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    const asleep = {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'asleep',
      sleeping: true,
      since: 100,
      lastSleepAt: 100,
      lastWakeAt: 150,
      sleepPressure: 0.2,
      sleepDebt: 0.1,
      pressureAt: 100,
      sleepOnset: 'request',
      wakeKind: 'woken',
      bandBeforeWake: 4,
      wakeEnergy: 0.2,
      events: [{ type: 'sleep', at: 100, recordedAt: 101 }],
    };
    writeJson(file, asleep);

    // 正常写回：只改 wakeEnergy，其它字段/事件/文件集合不变
    const written = writeWakeEnergyOfSleepState({ runtimeDir: t.runtimeDir, wakeEnergy: 0.7 });
    assert.equal(written.ok, true);
    assert.equal(written.action, 'wake-energy');
    assert.equal(written.applied, true);
    assert.equal(written.changed, true);
    assert.equal(written.written, true);
    assert.equal(written.duplicate, false);
    assert.equal(written.wakeEnergy, 0.7);
    assert.equal(written.phase, 'asleep');
    assert.deepEqual(written.gaps, []);
    assert.equal(written.file, 'xinyun/sleep-wake.json');
    assertNoPath(written, t.root);
    const after = readJson(file);
    assert.deepEqual(after, { ...asleep, wakeEnergy: 0.7 });
    assert.equal(existsSync(join(t.runtimeDir, 'xinyun', 'sleep-wake.json.tmp')), false);
    assert.deepEqual(loadSleepWakeState({ runtimeDir: t.runtimeDir }).state, after);

    // 同值且非 force：幂等不写盘（内容逐字不变）
    const rawAfter = readFileSync(file, 'utf8');
    const dup = writeWakeEnergyOfSleepState({ runtimeDir: t.runtimeDir, wakeEnergy: 0.7 });
    assert.equal(dup.applied, false);
    assert.equal(dup.duplicate, true);
    assert.equal(dup.changed, false);
    assert.equal(dup.written, false);
    assert.equal(dup.phase, 'asleep');
    assert.equal(readFileSync(file, 'utf8'), rawAfter, '同值幂等不重写文件');

    // force：同值也显式落盘（跳档归零时用）
    const forced = writeWakeEnergyOfSleepState({ runtimeDir: t.runtimeDir, wakeEnergy: 0.7, force: true });
    assert.equal(forced.applied, true);
    assert.equal(forced.changed, true);
    assert.equal(forced.written, true);
    assert.equal(forced.duplicate, false);
    assert.equal(readJson(file).wakeEnergy, 0.7);

    // 旧 asleep 状态缺 wakeEnergy：写入只补 wakeEnergy，其它字段不改
    const legacy = { ...asleep };
    delete legacy.wakeEnergy;
    writeJson(file, legacy);
    const added = writeWakeEnergyOfSleepState({ runtimeDir: t.runtimeDir, wakeEnergy: 0 });
    assert.equal(added.applied, true);
    assert.equal(readJson(file).wakeEnergy, 0);
    assert.deepEqual(readJson(file), { ...legacy, wakeEnergy: 0 });

    // 非 asleep 相位：不写盘、applied:false/duplicate:false + 明确 gap
    const awake = { ...asleep, phase: 'awake', sleeping: false, wakeEnergy: 0.2 };
    writeJson(file, awake);
    const rawAwake = readFileSync(file, 'utf8');
    const awakeWrite = writeWakeEnergyOfSleepState({ runtimeDir: t.runtimeDir, wakeEnergy: 0.9 });
    assert.equal(awakeWrite.applied, false);
    assert.equal(awakeWrite.duplicate, false);
    assert.equal(awakeWrite.changed, false);
    assert.equal(awakeWrite.written, false);
    assert.equal(awakeWrite.phase, 'awake');
    assert.ok(awakeWrite.gaps.some((gap) => gap.code === SLEEP_WAKE_GAP.SLEEP_WAKE_NOT_ASLEEP));
    assert.equal(readFileSync(file, 'utf8'), rawAwake, '非 asleep 不写盘');

    // 非法入参/坏 wakeEnergy：抛 INVALID_INPUT；坏状态文件 FILE_CORRUPT 且不覆盖
    for (const [input, code] of [
      [undefined, 'INVALID_INPUT'],
      [{ runtimeDir: '', wakeEnergy: 0.1 }, 'INVALID_INPUT'],
      [{ runtimeDir: t.runtimeDir }, 'INVALID_INPUT'],
      [{ runtimeDir: t.runtimeDir, wakeEnergy: -0.1 }, 'INVALID_INPUT'],
      [{ runtimeDir: t.runtimeDir, wakeEnergy: Number.NaN }, 'INVALID_INPUT'],
      [{ runtimeDir: t.runtimeDir, wakeEnergy: '0.5' }, 'INVALID_INPUT'],
      [{ runtimeDir: t.runtimeDir, wakeEnergy: Number.POSITIVE_INFINITY }, 'INVALID_INPUT'],
    ]) {
      assert.throws(
        () => writeWakeEnergyOfSleepState(input),
        (error) => error?.code === code && error?.stage === 'sleep-wake',
        JSON.stringify(input),
      );
    }
    assert.equal(readFileSync(file, 'utf8'), rawAwake);

    // 缺文件：不创建目录/文件，按 awake 空态给 not-asleep gap
    const missing = writeWakeEnergyOfSleepState({ runtimeDir: join(t.root, 'missing-runtime'), wakeEnergy: 0.4 });
    assert.equal(missing.applied, false);
    assert.equal(missing.duplicate, false);
    assert.ok(missing.gaps.some((gap) => gap.code === SLEEP_WAKE_GAP.SLEEP_WAKE_NOT_ASLEEP));
    assert.equal(existsSync(join(t.root, 'missing-runtime', 'xinyun')), false, '缺文件不得创建状态目录');

    // 坏 JSON：fail-visible FILE_CORRUPT 且不覆盖坏文件
    writeFileSync(file, '{bad json\n', 'utf8');
    const rawBad = readFileSync(file, 'utf8');
    assert.throws(
      () => writeWakeEnergyOfSleepState({ runtimeDir: t.runtimeDir, wakeEnergy: 0.3 }),
      (error) => error?.code === 'FILE_CORRUPT' && !error.message.includes(t.runtimeDir),
    );
    assert.equal(readFileSync(file, 'utf8'), rawBad, '坏状态文件不得被覆盖');
  } finally {
    t.cleanup();
  }
});

test('P3d wakeBand：可选 1..6|null 校验；旧缺省不补造；坏值 FILE_CORRUPT 不覆盖', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    const base = {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'asleep',
      sleeping: true,
      since: 100,
      lastSleepAt: 100,
      lastWakeAt: null,
      events: [],
    };
    for (const wakeBand of [1, 2, 3, 4, 5, 6, null]) {
      const state = validateSleepWakeState({ ...base, wakeBand });
      assert.equal(state.wakeBand, wakeBand);
    }
    const legacy = validateSleepWakeState(base);
    assert.equal(Object.hasOwn(legacy, 'wakeBand'), false, '旧状态缺 key 不补造');
    writeJson(file, base);
    assert.equal(Object.hasOwn(loadSleepWakeState({ runtimeDir: t.runtimeDir }).state, 'wakeBand'), false);

    for (const bad of [0, 7, 4.5, '4', true, {}]) {
      writeJson(file, { ...base, wakeBand: bad });
      const before = readFileSync(file, 'utf8');
      assert.throws(
        () => loadSleepWakeState({ runtimeDir: t.runtimeDir }),
        (error) => error?.code === 'FILE_CORRUPT' && !error.message.includes(t.runtimeDir),
        JSON.stringify(bad),
      );
      assert.equal(readFileSync(file, 'utf8'), before, '坏值不得覆盖/重置');
    }
  } finally {
    t.cleanup();
  }
});

test('P3d writeWakeEnergyOfSleepState：wakeEnergy+wakeBand 同次原子写；同值幂等/force；坏 wakeBand 抛；非 asleep 不写', () => {
  const t = makeTemp();
  try {
    const file = sleepWakePath(t.runtimeDir);
    const asleep = {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'asleep',
      sleeping: true,
      since: 100,
      lastSleepAt: 100,
      lastWakeAt: 150,
      sleepPressure: 0.2,
      sleepDebt: 0.1,
      pressureAt: 100,
      sleepOnset: 'request',
      wakeKind: null,
      bandBeforeWake: null,
      wakeEnergy: 0,
      wakeBand: 5,
      events: [{ type: 'sleep', at: 100, recordedAt: 101 }],
    };
    writeJson(file, asleep);

    const written = writeWakeEnergyOfSleepState({
      runtimeDir: t.runtimeDir, wakeEnergy: 0.5, wakeBand: 5,
    });
    assert.equal(written.applied, true);
    assert.equal(written.written, true);
    assert.equal(written.wakeBand, 5);
    assert.deepEqual(readJson(file), { ...asleep, wakeEnergy: 0.5 });
    assert.equal(existsSync(join(t.runtimeDir, 'xinyun', 'sleep-wake.json.tmp')), false);

    const rawAfter = readFileSync(file, 'utf8');
    const dup = writeWakeEnergyOfSleepState({
      runtimeDir: t.runtimeDir, wakeEnergy: 0.5, wakeBand: 5,
    });
    assert.equal(dup.duplicate, true);
    assert.equal(dup.written, false);
    assert.equal(readFileSync(file, 'utf8'), rawAfter, '同能量同档位幂等');

    const bandChanged = writeWakeEnergyOfSleepState({
      runtimeDir: t.runtimeDir, wakeEnergy: 0, wakeBand: 4, force: true,
    });
    assert.equal(bandChanged.applied, true);
    assert.equal(bandChanged.wakeBand, 4);
    assert.equal(readJson(file).wakeBand, 4);
    assert.equal(readJson(file).wakeEnergy, 0);

    // 只给 wakeEnergy 不改已有 wakeBand；旧状态缺 wakeBand 不补造
    const energyOnly = writeWakeEnergyOfSleepState({ runtimeDir: t.runtimeDir, wakeEnergy: 0.2 });
    assert.equal(energyOnly.applied, true);
    assert.equal(readJson(file).wakeBand, 4);
    const legacy = { ...asleep };
    delete legacy.wakeBand;
    writeJson(file, legacy);
    const legacyWrite = writeWakeEnergyOfSleepState({ runtimeDir: t.runtimeDir, wakeEnergy: 0.3 });
    assert.equal(Object.hasOwn(readJson(file), 'wakeBand'), false, '旧状态缺 key 不补造');
    assert.deepEqual(readJson(file), { ...legacy, wakeEnergy: 0.3 });

    // wakeBand 可为 null；坏 wakeBand 抛 INVALID_INPUT 不写盘
    const nulled = writeWakeEnergyOfSleepState({
      runtimeDir: t.runtimeDir, wakeEnergy: 0.3, wakeBand: null,
    });
    assert.equal(nulled.applied, true);
    assert.equal(readJson(file).wakeBand, null);
    const rawNull = readFileSync(file, 'utf8');
    for (const badBand of [0, 7, 4.5, '4', true, NaN]) {
      assert.throws(
        () => writeWakeEnergyOfSleepState({
          runtimeDir: t.runtimeDir, wakeEnergy: 0.3, wakeBand: badBand,
        }),
        (error) => error?.code === 'INVALID_INPUT' && error?.stage === 'sleep-wake',
        JSON.stringify(badBand),
      );
    }
    assert.equal(readFileSync(file, 'utf8'), rawNull);

    // 非 asleep 不写 wakeEnergy/wakeBand
    const awake = { ...asleep, phase: 'awake', sleeping: false };
    writeJson(file, awake);
    const rawAwake = readFileSync(file, 'utf8');
    const awakeWrite = writeWakeEnergyOfSleepState({
      runtimeDir: t.runtimeDir, wakeEnergy: 0.9, wakeBand: 4,
    });
    assert.equal(awakeWrite.applied, false);
    assert.ok(awakeWrite.gaps.some((gap) => gap.code === SLEEP_WAKE_GAP.SLEEP_WAKE_NOT_ASLEEP));
    assert.equal(readFileSync(file, 'utf8'), rawAwake);
  } finally {
    t.cleanup();
  }
});

test('P3d/P3e 醒来清空 wakeBand；入睡已有有效 wakeBand 不覆盖，缺失则明示构造 4 + gap', () => {
  const t = makeTemp();
  try {
    const asleepWithBand = {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'asleep',
      sleeping: true,
      since: 100,
      lastSleepAt: 100,
      lastWakeAt: null,
      sleepPressure: 0.2,
      sleepDebt: 0.1,
      pressureAt: 100,
      sleepOnset: 'request',
      wakeKind: null,
      bandBeforeWake: null,
      wakeEnergy: 0,
      wakeBand: 4,
      events: [{ type: 'sleep', at: 100, recordedAt: 101 }],
    };
    writeJson(sleepWakePath(t.runtimeDir), asleepWithBand);
    const woke = recordWorldWake({
      runtimeDir: t.runtimeDir, at: 200, now: 201, wakeKind: 'woken', bandBeforeWake: 4,
    });
    assert.equal(woke.woke, true);
    assert.equal(woke.state.wakeBand, null, '醒来后清空当前睡眠档位');
    assert.equal(woke.state.bandBeforeWake, 4, '保留 bandBeforeWake');
    assert.equal(readJson(sleepWakePath(t.runtimeDir)).wakeBand, null);

    // 进入 asleep 时已有有效 wakeBand 不覆盖
    const stale = { ...asleepWithBand, phase: 'awake', sleeping: false, wakeBand: 5 };
    writeJson(sleepWakePath(t.runtimeDir), stale);
    const slept = recordWorldSleep({
      runtimeDir: t.runtimeDir, at: 300, now: 301, sleepOnset: 'natural',
    });
    assert.equal(slept.state.wakeBand, 5);
    assert.equal(readJson(sleepWakePath(t.runtimeDir)).wakeBand, 5);
    assert.ok(slept.gaps.every((gap) => gap.code !== 'WAKE_BAND_INITIAL_CONSTRUCTED'));

    // 旧状态缺 wakeBand key：进入 asleep 时明示构造 4 + gap（不是旧 awareness 读数）
    const legacySleep = { ...asleepWithBand, phase: 'waking', sleeping: false };
    delete legacySleep.wakeBand;
    writeJson(sleepWakePath(t.runtimeDir), legacySleep);
    const requestSlept = requestSleep({ runtimeDir: t.runtimeDir, at: 400, now: 401 });
    assert.equal(requestSlept.phase, 'asleep');
    assert.equal(requestSlept.state.wakeBand, 4);
    assert.equal(readJson(sleepWakePath(t.runtimeDir)).wakeBand, 4);
    assert.ok(requestSlept.gaps.some((gap) => gap.code === 'WAKE_BAND_INITIAL_CONSTRUCTED'), JSON.stringify(requestSlept.gaps));
    // 已 asleep 幂等：已有 wakeBand 不被覆盖、不写盘
    const rawAsleep = readFileSync(sleepWakePath(t.runtimeDir), 'utf8');
    const dupRequest = requestSleep({ runtimeDir: t.runtimeDir, at: 500, now: 501 });
    assert.equal(dupRequest.duplicate, true);
    assert.equal(dupRequest.state.wakeBand, 4);
    assert.equal(readFileSync(sleepWakePath(t.runtimeDir), 'utf8'), rawAsleep);

    // 新文件（无状态）经 recordWorldSleep 进入 asleep 同样构造 4 + gap
    const t2 = makeTemp();
    try {
      const freshSlept = recordWorldSleep({ runtimeDir: t2.runtimeDir, at: 10, now: 11 });
      assert.equal(freshSlept.state.wakeBand, 4);
      assert.equal(readJson(sleepWakePath(t2.runtimeDir)).wakeBand, 4);
      assert.ok(freshSlept.gaps.some((gap) => gap.code === 'WAKE_BAND_INITIAL_CONSTRUCTED'));
    } finally {
      t2.cleanup();
    }
  } finally {
    t.cleanup();
  }
});

test('P3d awareness 当前档位：asleep 且 wakeBand 有效 4–6 时 reading 以 wakeBand 为准（旧公式仍算并保留 computedBand）', () => {
  const t = makeTemp();
  try {
    writeJson(sleepWakePath(t.runtimeDir), {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'asleep',
      sleeping: true,
      since: 1600,
      lastSleepAt: 1600,
      lastWakeAt: null,
      sleepPressure: 0.2,
      sleepDebt: 0.1,
      pressureAt: 1600,
      sleepOnset: 'request',
      wakeKind: null,
      bandBeforeWake: null,
      wakeEnergy: 0,
      wakeBand: 4,
      events: [],
    });
    const raw = readFileSync(sleepWakePath(t.runtimeDir), 'utf8');
    const withBand = awarenessReadingOfSleepState({
      runtimeDir: t.runtimeDir, now: 1600, subject: 0.9, energyAxis: 0,
    });
    assert.equal(withBand.status, 'resolved');
    assert.equal(withBand.reading.value.band, 4, '当前档位用 wakeBand 4 覆盖 pressure 读出的 5');
    assert.equal(withBand.inputs.wakeBand, 4);
    assert.equal(withBand.inputs.computedBand, 5, '旧公式仍算出 5 并保留');
    assert.equal(withBand.inputs.effectiveBand, 4);
    assert.equal(readFileSync(sleepWakePath(t.runtimeDir), 'utf8'), raw, '只读零写入');

    // 无 wakeBand（旧状态）⇒ 仍按旧公式
    const legacyState = JSON.parse(raw);
    delete legacyState.wakeBand;
    writeJson(sleepWakePath(t.runtimeDir), legacyState);
    const legacy = awarenessReadingOfSleepState({
      runtimeDir: t.runtimeDir, now: 1600, subject: 0.9, energyAxis: 0,
    });
    assert.equal(legacy.reading.value.band, 5);
    assert.equal(legacy.inputs.wakeBand, null);

    // awake 相位即使有 wakeBand 也不覆盖公式读数
    writeJson(sleepWakePath(t.runtimeDir), {
      schema: SLEEP_WAKE_SCHEMA,
      version: SLEEP_WAKE_VERSION,
      phase: 'awake',
      sleeping: false,
      since: 1600,
      lastSleepAt: 1600,
      lastWakeAt: 1600,
      sleepPressure: 0.2,
      sleepDebt: 0,
      pressureAt: 1600,
      sleepOnset: 'natural',
      wakeKind: 'natural',
      bandBeforeWake: 4,
      wakeBand: 4,
      events: [],
    });
    const awake = awarenessReadingOfSleepState({
      runtimeDir: t.runtimeDir, now: 1600, subject: 0.3, energyAxis: 0,
    });
    assert.equal(awake.status, 'resolved');
    assert.ok(awake.reading.value.band <= 3);
  } finally {
    t.cleanup();
  }
});
