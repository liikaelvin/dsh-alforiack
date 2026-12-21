import test from 'node:test';
import assert from 'node:assert/strict';

import { LoopBridge } from '../lib/loop-bridge.js';

function state() {
  return {
    sessionId: 'session-x', archiveId: 'archive-x', runtimeDir: 'runtime',
    speechMemoryWrites: 0, speechMemoryDuplicates: 0, gaps: [], lastSpeechMemoryWrite: null,
  };
}

test('自主 idle 回合的最终台词写入长期记忆；工具调用中间轮不写', () => {
  const calls = [];
  const bridge = {
    _nowSeconds: () => 1000,
    clock: () => 1000,
    nowIso: () => '2026-12-20T00:00:00.000Z',
    store: {}, io: undefined,
    recordSpeechMemory(input) {
      calls.push(input);
      return { path: 'memory.json', memoryId: 'mem-speech-1', duplicate: false, added: true };
    },
  };
  const s = state();
  const wrote = LoopBridge.prototype._recordIdleSpeechMemory.call(bridge, s, {
    idle: true, turn: 7, assistant: { messageId: 'assist-1', speech: '我在这儿。', hasToolCalls: false, seq: 9 },
  }, { turn: 7 });
  assert.ok(wrote);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].speech, '我在这儿。');
  assert.equal(calls[0].turn, 7);
  assert.equal(s.speechMemoryWrites, 1);
  assert.equal(s.lastSpeechMemoryWrite.idle, true);

  const notIdle = LoopBridge.prototype._recordIdleSpeechMemory.call(bridge, s, {
    idle: false, turn: 8, assistant: { messageId: 'assist-2', speech: '普通回复。', hasToolCalls: false },
  }, { turn: 8 });
  assert.equal(notIdle, null);
  const toolOnly = LoopBridge.prototype._recordIdleSpeechMemory.call(bridge, s, {
    idle: true, turn: 9, assistant: { messageId: 'assist-3', speech: '先查一下。', hasToolCalls: true },
  }, { turn: 9 });
  assert.equal(toolOnly, null);
  assert.equal(calls.length, 1);
});
