/**
 * test/memory-activation.test.mjs —— 激活值按需计算（纯函数，fake 条目）
 *
 * 只测函数层：调用 compiled `activationAt`，不读写真实档案、不调模型、不读 cwd。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { activationAt } from '../../../app/dist/core/memory/activation.js';
import {
  MEMORY_ACTIVATION_GAP,
  MEMORY_ACTIVATION_STATUS,
  activationOfEntries,
} from '../lib/memory-activation.js';

test('显式 d：缺 activation 的条目按 compiled activationAt 计算；已有有限 activation 原样保留不覆盖', () => {
  const at = 72000;
  const d = 0.5;
  const entries = [
    { id: 'm1', text: '已有激活', activation: 2.5, useEpochSeconds: [0, 18000] },
    { id: 'm2', text: '缺激活', useEpochSeconds: [0, 18000] },
    { id: 'm3', text: '缺激活但历史单次', useEpochSeconds: [36000] },
  ];
  const snapshot = JSON.stringify(entries);
  const result = activationOfEntries({ entries, atEpochSeconds: at, activationDecayExponent: d });
  assert.equal(result.status, MEMORY_ACTIVATION_STATUS.OK);
  assert.deepEqual(result.gaps, []);
  assert.equal(result.entries.length, 3);
  assert.deepEqual(result.entries[0], entries[0], '已有 finite activation 不重算、不覆盖');
  for (const index of [1, 2]) {
    const expected = activationAt(entries[index], at, { activationDecayExponent: d });
    assert.equal(expected.status, 'resolved');
    assert.equal(result.entries[index].activation, expected.value);
    assert.equal(result.entries[index].id, entries[index].id);
    assert.deepEqual(result.entries[index].useEpochSeconds, entries[index].useEpochSeconds);
  }
  assert.equal(JSON.stringify(entries), snapshot, '不改动输入条目');
  assert.equal(Object.hasOwn(entries[1], 'activation'), false, '不改动输入对象');
});

test('缺 d：不造激活值，返回结构化 gap（已有 activation 的条目无需 d）', () => {
  const entries = [
    { id: 'm1', activation: 2, useEpochSeconds: [0] },
    { id: 'm2', useEpochSeconds: [0, 18000] },
  ];
  const gapResult = activationOfEntries({ entries, atEpochSeconds: 72000 });
  assert.equal(gapResult.status, MEMORY_ACTIVATION_STATUS.GAP);
  assert.equal(Object.hasOwn(gapResult, 'entries'), false);
  assert.deepEqual(gapResult.gaps.map((gap) => gap.code), [MEMORY_ACTIVATION_GAP.ACTIVATION_DECAY_EXPONENT_MISSING]);
  assert.match(gapResult.gaps[0].message, /1\/2/u);

  const onlyExisting = activationOfEntries({ entries: [entries[0]], atEpochSeconds: 72000 });
  assert.equal(onlyExisting.status, MEMORY_ACTIVATION_STATUS.OK);
  assert.deepEqual(onlyExisting.entries, [entries[0]]);
  assert.deepEqual(onlyExisting.gaps, []);
});

test('useEpochSeconds 空／缺失／坏：不可算，不顶 0', () => {
  const badEntries = [
    { id: 'empty', useEpochSeconds: [] },
    { id: 'missing' },
    { id: 'not-array', useEpochSeconds: 0 },
    { id: 'non-finite', useEpochSeconds: [0, Number.NaN] },
  ];
  for (const entry of badEntries) {
    const result = activationOfEntries({
      entries: [entry],
      atEpochSeconds: 72000,
      activationDecayExponent: 0.5,
    });
    assert.equal(result.status, MEMORY_ACTIVATION_STATUS.GAP, entry.id);
    assert.deepEqual(result.gaps.map((gap) => gap.code), [MEMORY_ACTIVATION_GAP.USE_EPOCH_SECONDS_MISSING], entry.id);
    assert.equal(Object.hasOwn(result, 'entries'), false);
  }
});

test('compiled activationAt 未定／抛错：如实 gap，不造数', () => {
  const futureOrNow = activationOfEntries({
    entries: [{ id: 'now-use', useEpochSeconds: [72000] }],
    atEpochSeconds: 72000,
    activationDecayExponent: 0.5,
  });
  assert.equal(futureOrNow.status, MEMORY_ACTIVATION_STATUS.GAP);
  assert.deepEqual(futureOrNow.gaps.map((gap) => gap.code), [MEMORY_ACTIVATION_GAP.ACTIVATION_COMPUTATION_FAILED]);

  const malformed = activationOfEntries({
    entries: [{ id: 'ok', useEpochSeconds: [0] }, null],
    atEpochSeconds: 72000,
    activationDecayExponent: 0.5,
  });
  assert.equal(malformed.status, MEMORY_ACTIVATION_STATUS.GAP);
  assert.deepEqual(malformed.gaps.map((gap) => gap.code), [MEMORY_ACTIVATION_GAP.ENTRY_INVALID]);
});

test('入参校验：缺 entries / 坏 atEpochSeconds 抛 INVALID_INPUT，不读 cwd', () => {
  assert.throws(
    () => activationOfEntries({ entries: 'x', atEpochSeconds: 0 }),
    (error) => error?.code === 'INVALID_INPUT',
  );
  assert.throws(
    () => activationOfEntries({ entries: [], atEpochSeconds: -1 }),
    (error) => error?.code === 'INVALID_INPUT',
  );
  assert.throws(
    () => activationOfEntries({ entries: [] }),
    (error) => error?.code === 'INVALID_INPUT',
  );
});
