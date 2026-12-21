import test from 'node:test';
import assert from 'node:assert/strict';

import { LoopBridge } from '../index.js';
import { OPENING_PROMPT_TEXT, isOpeningPromptText } from '../lib/opening-placeholder.js';

function makeBridge(state) {
  const bridge = Object.create(LoopBridge.prototype);
  bridge.sessions = new Map([[state.sessionId, state]]);
  bridge.errors = [];
  bridge._recordError = (where, error) => { throw error; };
  bridge._recordSkippedTurn = () => { throw new Error('占位轮不得记为 skipped turn'); };
  return bridge;
}

test('isOpeningPromptText 只认占位 prompt 文本', () => {
  assert.equal(isOpeningPromptText(OPENING_PROMPT_TEXT), true);
  assert.equal(isOpeningPromptText(`  ${OPENING_PROMPT_TEXT}  `), true);
  assert.equal(isOpeningPromptText('你好'), false);
  assert.equal(isOpeningPromptText(''), false);
  assert.equal(isOpeningPromptText(null), false);
});

test('开场占位轮：识别为占位、不提交档案；结束时不向回合外追加 system/message', async () => {
  const log = [];
  const appended = [];
  const session = {
    id: 'sess-open-1',
    snapshotEvents() { return log.slice(); },
    eventAt(seq) { return log.find((item) => item.seq === seq) ?? null; },
    append(type, data, intent) { appended.push({ type, data, intent }); },
  };
  const state = {
    sessionId: 'sess-open-1', archiveId: 'a1', released: false, aborted: false,
    openTurn: null, turnDraft: null, session,
  };
  const bridge = makeBridge(state);
  bridge.nowIso = () => '2026-12-17T00:00:00.000Z';
  const push = (seq, type, data) => {
    const event = { seq, type, data };
    log.push(event);
    bridge.onSessionEvent(session, event);
  };

  push(1, 'turn/start', { turn: 1 });
  push(2, 'user/message', {
    role: 'user', id: 'u1', source: { kind: 'user' },
    content: [{ type: 'text', text: OPENING_PROMPT_TEXT }],
  });
  assert.equal(state.turnDraft.opening, true, '识别为占位轮');
  assert.equal(state.turnDraft.userMessage, null, '占位 prompt 不采集为真实用户句');
  push(3, 'assistant/message', {
    turn: 1, step: 1,
    message: { role: 'assistant', id: 'a1', content: [{ type: 'text', text: '（占位回复）' }] },
  });
  push(4, 'turn/end', { turn: 1, reason: { kind: 'completed' } });

  assert.equal(state.turnDraft, null);
  assert.equal(state.pendingCommit, undefined, '占位轮不得触发回合提交');
  assert.equal(state.lastCommit, undefined, '占位轮不得提交状态');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(appended.length, 0, '不能在回合外追加 system/message（DSH v4 会判 corrupt）');
  assert.equal(state.lastOpeningReplace.ok, false);
  assert.equal(state.lastOpeningReplace.skipped, true);
  assert.equal(state.lastOpeningReplace.startSeq, 2);
  assert.equal(state.lastOpeningReplace.endSeq, 3);
});

test('非占位用户句仍正常采集', () => {
  const state = {
    sessionId: 'sess-real-1', archiveId: 'a1', released: false, aborted: false,
    openTurn: null, turnDraft: null,
  };
  const bridge = makeBridge(state);
  const session = { id: 'sess-real-1' };
  bridge.onSessionEvent(session, { seq: 1, type: 'turn/start', data: { turn: 1 } });
  bridge.onSessionEvent(session, {
    seq: 2, type: 'user/message',
    data: {
      role: 'user', id: 'u1', source: { kind: 'user' },
      content: [{ type: 'text', text: '你好' }],
    },
  });
  assert.notEqual(state.turnDraft.opening, true);
  assert.equal(state.turnDraft.userMessage, '你好');
});
