import test from 'node:test';
import assert from 'node:assert/strict';
import { factsOfPeg } from '../../../app/dist/adapters/creed-induction-wire-store.js';

test('creed facts: v22 空 summary 回退原句；非空 summary 原样保留', () => {
  const store = {
    pegs: [{ peg: 'F13-P2', entries: [
      { segmentId: 'seg-a', summary: '', sentences: [1], at: 100 },
      { segmentId: 'seg-b', summary: '原摘要', sentences: [2], at: 200 },
    ] }],
    rawRecords: [{ segmentId: 'seg-a', sentences: [{ idx: 1, text: '原句一' }] }, { segmentId: 'seg-b', sentences: [{ idx: 2, text: '原句二' }] }],
  };
  const facts = factsOfPeg(store, 'F13-P2');
  assert.equal(facts.length, 2);
  assert.equal(facts[0].summary, '原句一');
  assert.equal(facts[1].summary, '原摘要');
});
