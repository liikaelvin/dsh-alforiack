import test from 'node:test';
import assert from 'node:assert/strict';

import { defaultValidateSpeech } from '../lib/turn-committer.js';

test('当前 agent 台词不再套用旧聊天格式：长句、数字、括号都可提交；空串仍拒绝', () => {
  const longSpeech = '她慢慢把话说完，没有因为长度被截断。'.repeat(30);
  assert.ok([...longSpeech].length > 150);
  assert.equal(defaultValidateSpeech(longSpeech, {}), longSpeech);
  assert.equal(defaultValidateSpeech('完成了 3 项（文件已保存）', {}), '完成了 3 项（文件已保存）');
  assert.equal(defaultValidateSpeech('“我在这儿”', {}), '“我在这儿”');
  assert.throws(
    () => defaultValidateSpeech('   ', {}),
    (error) => error?.code === 'SPEECH_INVALID',
  );
});

