import test from 'node:test';
import assert from 'node:assert/strict';

import { LoopBridge } from '../lib/loop-bridge.js';

function fakeBridge() {
  return {
    nowIso: () => '2026-12-20T00:00:00.000Z',
    _recordError() {},
  };
}

test('跨轮清空：保留 system 头，把旧表面替换成一条空 user reset 节点', () => {
  const calls = [];
  const session = {
    surface: { nodes: [1, 2, 3] },
    eventAt(seq) { return seq === 1 ? { type: 'system/message' } : { type: 'user/message' }; },
    append(type, data, opts) { calls.push({ type, data, opts }); return { seq: 4 }; },
  };
  const state = { session };
  const changed = LoopBridge.prototype._resetCrossTurnSurface.call(fakeBridge(), state);
  assert.equal(changed, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'user/message');
  assert.deepEqual(calls[0].data.content, []);
  assert.equal(calls[0].data.source.kind, 'xinyun:context-reset');
  assert.deepEqual(calls[0].opts.surfaceOp, { op: 'replace', startSeq: 2, endSeq: 3 });
  assert.deepEqual(calls[0].opts.sourceEventSeqs, [2, 3]);
  assert.equal(state.lastContextReset.ok, true);
  assert.equal(state.lastContextReset.shadowed, 2);
});

test('跨轮清空：只有 system 头时不动表面', () => {
  const calls = [];
  const session = {
    surface: { nodes: [1] },
    eventAt() { return { type: 'system/message' }; },
    append(...args) { calls.push(args); },
  };
  const changed = LoopBridge.prototype._resetCrossTurnSurface.call(fakeBridge(), { session });
  assert.equal(changed, false);
  assert.equal(calls.length, 0);
});
