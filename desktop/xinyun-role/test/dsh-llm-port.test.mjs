import test from 'node:test';
import assert from 'node:assert/strict';

import { createDshLlmPort, deadlineToEpochMs } from '../lib/dsh-llm-port.js';

function ctxWith({ selection = { provider: 'sel-p', model: 'sel-m' }, llm } = {}) {
  return {
    agentDefaultModel: { currentSelection: () => selection },
    llm,
  };
}

test('dsh-llm-port：流映射 text/reasoning/finish 与 system/messages 映射（配置路由优先）', async () => {
  let captured = null;
  const ctx = ctxWith({
    selection: { provider: 'sel-p', model: 'sel-m' },
    llm: {
      stream(options) {
        captured = options;
        return (async function* () {
          yield { type: 'block-start', index: 0, blockType: 'reasoning' };
          yield { type: 'reasoning-delta', index: 0, text: '先想一下' };
          yield { type: 'text-delta', index: 1, text: '我在这里' };
          yield { type: 'text-delta', index: 1, text: '陪着你' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  });
  const port = createDshLlmPort(ctx, { provider: 'cfg-p', model: 'cfg-m', maxTokens: 64 });
  const deltas = [];
  const reasonings = [];
  const text = await port.speech({
    stableSystem: '稳定层',
    dynamicContext: '状态层',
    userMessage: '你好',
    sessionId: 'sess-1',
    onDelta: (chunk) => deltas.push(chunk),
    onReasoning: (chunk) => reasonings.push(chunk),
  });

  assert.equal(text, '我在这里陪着你');
  assert.deepEqual(deltas, ['我在这里', '陪着你']);
  assert.deepEqual(reasonings, ['先想一下']);
  assert.equal(captured.provider, 'cfg-p');
  assert.equal(captured.model, 'cfg-m');
  assert.equal(captured.system, '稳定层\n\n状态层');
  assert.deepEqual(captured.messages, [{
    role: 'user',
    content: [{ type: 'text', text: '你好' }],
  }]);
  assert.equal(captured.maxTokens, 64);
  assert.equal(captured.sessionId, 'sess-1');
  assert.equal(captured.signal instanceof AbortSignal, true);
});

test('dsh-llm-port：provider/model 缺省取 agentDefaultModel.currentSelection()，缺失则拒绝', async () => {
  let captured = null;
  const ctx = ctxWith({
    selection: { provider: 'sel-p', model: 'sel-m' },
    llm: {
      stream(options) {
        captured = options;
        return (async function* () {
          yield { type: 'text-delta', text: '好' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  });
  const port = createDshLlmPort(ctx);
  assert.equal(await port.speech({ stableSystem: 's', userMessage: 'hi' }), '好');
  assert.equal(captured.provider, 'sel-p');
  assert.equal(captured.model, 'sel-m');
  assert.equal(captured.system, 's');

  const missing = createDshLlmPort(ctxWith({
    selection: { provider: '', model: '' },
    llm: { stream: () => (async function* () {})() },
  }));
  await assert.rejects(
    () => missing.speech({ userMessage: 'hi' }),
    (e) => e.code === 'LLM_CONFIG_MISSING' && e.stage === 'speech',
  );
});

test('dsh-llm-port B-1：统一走公开 stream，带会抛错的 prepareCall 也不被调用', async () => {
  let prepareCalls = 0;
  let streamOptions = null;
  const ctx = ctxWith({
    selection: { provider: 'sel-p', model: 'sel-m' },
    llm: {
      prepareCall() {
        prepareCalls += 1;
        throw new Error('不应调用 prepareCall（真实路由有 callConfigEquals 校验）');
      },
      stream(options) {
        streamOptions = options;
        return (async function* () {
          yield { type: 'text-delta', text: '准备好了' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  });
  const port = createDshLlmPort(ctx, {
    provider: 'p', model: 'm', maxTokens: 100, temperature: 0.3, stop: ['END'],
  });
  const text = await port.speech({ stableSystem: 'sys', dynamicContext: 'dyn', userMessage: '问' });
  assert.equal(text, '准备好了');
  assert.equal(prepareCalls, 0, 'prepareCall 绝不能被调用');
  assert.equal(streamOptions.provider, 'p');
  assert.equal(streamOptions.model, 'm');
  assert.equal(streamOptions.system, 'sys\n\ndyn');
  assert.deepEqual(streamOptions.messages, [{ role: 'user', content: [{ type: 'text', text: '问' }] }]);
  assert.equal(streamOptions.signal instanceof AbortSignal, true);
  assert.equal(streamOptions.maxTokens, 100);
  assert.equal(streamOptions.temperature, 0.3);
  assert.deepEqual(streamOptions.stop, ['END']);
  assert.equal('reasoningEffort' in streamOptions, false, '默认不传 reasoningEffort');
});

test('dsh-llm-port：finish.error / finish.aborted / stream 错误均 reject 映射', async () => {
  const errorCtx = ctxWith({
    selection: { provider: 'p', model: 'm' },
    llm: {
      stream: () => (async function* () {
        yield { type: 'text-delta', text: '半句' };
        yield { type: 'finish', reason: { kind: 'error', failure: { message: '密钥无效', code: 'AUTH' } } };
      })(),
    },
  });
  await assert.rejects(
    () => createDshLlmPort(errorCtx).speech({ userMessage: 'hi' }),
    (e) => e.code === 'LLM_ERROR' && e.stage === 'speech' && e.message === '密钥无效' && e.detail?.failureCode === 'AUTH',
  );

  const abortedCtx = ctxWith({
    selection: { provider: 'p', model: 'm' },
    llm: {
      stream: () => (async function* () {
        yield { type: 'finish', reason: { kind: 'aborted', failure: { message: '已取消', code: 'ABORTED' } } };
      })(),
    },
  });
  await assert.rejects(
    () => createDshLlmPort(abortedCtx).speech({ userMessage: 'hi' }),
    (e) => e.code === 'LLM_ABORTED' && e.stage === 'speech',
  );

  const thrownCtx = ctxWith({
    selection: { provider: 'p', model: 'm' },
    llm: {
      stream: () => (async function* () {
        throw new Error('连接断开');
      })(),
    },
  });
  await assert.rejects(
    () => createDshLlmPort(thrownCtx).speech({ userMessage: 'hi' }),
    (e) => e.code === 'LLM_ERROR' && e.message.includes('连接断开'),
  );
});

test('dsh-llm-port H-3：默认不传 effort；显式 effort 经 resolveModelInfo 校验后透传，medium→high/不支持省略并记 gap', async () => {
  const captured = [];
  const resolveCalls = [];
  const validInfo = { provider: 'p', id: 'm', reasoning: { efforts: [{ id: 'off' }, { id: 'low' }, { id: 'high' }, { id: 'max' }], defaultEffort: 'high' } };
  const ctx = ctxWith({
    selection: { provider: 'p', model: 'm' },
    llm: {
      resolveModelInfo: async (provider, model) => {
        resolveCalls.push([provider, model]);
        return { ...validInfo, provider, id: model };
      },
      stream(options) {
        captured.push(options);
        return (async function* () {
          yield { type: 'text-delta', text: '好' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  });

  await createDshLlmPort(ctx).speech({ stableSystem: 's', userMessage: 'hi' });
  assert.equal('reasoningEffort' in captured[0], false, '默认不得传 reasoningEffort');
  assert.equal(resolveCalls.length, 0, '无 effort 时不应调用 resolveModelInfo');

  await createDshLlmPort(ctx, { reasoningEffort: 'low' }).speech({ stableSystem: 's', userMessage: 'hi' });
  assert.equal(captured[1].reasoningEffort, 'low');
  assert.deepEqual(resolveCalls[0], ['p', 'm']);

  const gaps = [];
  const mediumPort = createDshLlmPort(ctx, { reasoningEffort: 'medium', onGap: (gap) => gaps.push(gap) });
  await mediumPort.speech({ stableSystem: 's', userMessage: 'hi' });
  assert.equal(captured[2].reasoningEffort, 'high', 'medium 应映射为 high');
  assert.ok(gaps.some((gap) => gap.includes('medium') && gap.includes('high')), '映射需记 gap');

  const invalidPort = createDshLlmPort(ctx, { reasoningEffort: 'turbo' });
  await invalidPort.speech({ stableSystem: 's', userMessage: 'hi' });
  assert.equal('reasoningEffort' in captured[3], false, '不支持的 effort 必须省略，不得透传');
  assert.ok(invalidPort.gaps().some((gap) => gap.includes('turbo') && gap.includes('省略')));

  // selection 带 effort 也走同一校验路径
  const selCaptured = [];
  const selCtx = ctxWith({
    selection: { provider: 'p', model: 'm', reasoningEffort: 'max' },
    llm: {
      resolveModelInfo: async (provider, model) => ({ ...validInfo, provider, id: model }),
      stream(options) {
        selCaptured.push(options);
        return (async function* () {
          yield { type: 'text-delta', text: '好' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  });
  await createDshLlmPort(selCtx).speech({ stableSystem: 's', userMessage: 'hi' });
  assert.equal(selCaptured[0].reasoningEffort, 'max');

  // 无 resolveModelInfo：无法校验 ⇒ 省略并记 gap，绝不把可能非法的值发给路由
  const noProbeCaptured = [];
  const noProbePort = createDshLlmPort(ctxWith({
    selection: { provider: 'p', model: 'm' },
    llm: {
      stream(options) {
        noProbeCaptured.push(options);
        return (async function* () {
          yield { type: 'text-delta', text: '好' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  }), { reasoningEffort: 'medium' });
  await noProbePort.speech({ stableSystem: 's', userMessage: 'hi' });
  assert.equal('reasoningEffort' in noProbeCaptured[0], false);
  assert.ok(noProbePort.gaps().some((gap) => gap.includes('resolveModelInfo')));
});

test('dsh-llm-port：deadline 转 AbortController 超时，底层流不响应也会 reject LLM_TIMEOUT', async () => {
  let observedSignal = null;
  const ctx = ctxWith({
    selection: { provider: 'p', model: 'm' },
    llm: {
      stream(options) {
        observedSignal = options.signal;
        return (async function* () {
          await new Promise((resolve) => {
            if (options.signal.aborted) resolve();
            else options.signal.addEventListener('abort', resolve, { once: true });
          });
          yield { type: 'finish', reason: { kind: 'aborted', failure: { message: 'aborted', code: 'ABORTED' } } };
        })();
      },
    },
  });
  const port = createDshLlmPort(ctx);
  const deadline = { epochSeconds: Date.now() / 1000 + 0.03 };
  assert.equal(typeof deadlineToEpochMs(deadline), 'number');
  await assert.rejects(
    () => port.speech({ userMessage: 'hi', deadline }),
    (e) => e.code === 'LLM_TIMEOUT' && e.stage === 'speech' && e.retryable === true,
  );
  assert.equal(observedSignal instanceof AbortSignal, true);
  assert.equal(observedSignal.aborted, true);
});

test('dsh-llm-port：modelAvailable 按配置/当前选择与 provider 列表校验（回退路径记录 gap）', async () => {
  const ctx = ctxWith({
    selection: { provider: 'sel-p', model: 'sel-m' },
    llm: {
      stream: () => (async function* () {})(),
      listProviders: () => [{ id: 'sel-p' }, { id: 'cfg-p' }],
    },
  });
  const fromSelection = createDshLlmPort(ctx);
  assert.equal(await fromSelection.modelAvailable({ model: 'sel-m' }), true);
  assert.equal(await fromSelection.modelAvailable({ model: 'other' }), false);
  assert.ok(fromSelection.gaps().some((gap) => gap.includes('resolveModelInfo') && gap.includes('回退')));

  const fromConfig = createDshLlmPort(ctx, { provider: 'cfg-p', model: 'cfg-m' });
  assert.equal(await fromConfig.modelAvailable({ model: 'cfg-m' }), true);

  const noProvider = ctxWith({
    selection: { provider: 'sel-p', model: 'sel-m' },
    llm: { stream: () => (async function* () {})(), listProviders: () => [{ id: 'other' }] },
  });
  assert.equal(await createDshLlmPort(noProvider).modelAvailable({ model: 'sel-m' }), false);
  assert.equal(await createDshLlmPort(ctxWith({ selection: undefined })).modelAvailable({ model: 'sel-m' }), false);
});

test('dsh-llm-port M-3：modelAvailable 用 resolveModelInfo 做真探测，失败返回 false', async () => {
  const probed = [];
  const okCtx = ctxWith({
    selection: { provider: 'p', model: 'm' },
    llm: {
      stream: () => (async function* () {})(),
      resolveModelInfo: async (provider, model) => {
        probed.push([provider, model]);
        return { provider, id: model, name: model };
      },
    },
  });
  const okPort = createDshLlmPort(okCtx);
  assert.equal(await okPort.modelAvailable({ model: 'm' }), true);
  assert.deepEqual(probed, [['p', 'm']]);

  const badCtx = ctxWith({
    selection: { provider: 'p', model: 'm' },
    llm: {
      stream: () => (async function* () {})(),
      resolveModelInfo: async () => { throw new Error('model not found in catalog'); },
    },
  });
  const badPort = createDshLlmPort(badCtx);
  assert.equal(await badPort.modelAvailable({ model: 'm' }), false);
  assert.ok(badPort.gaps().some((gap) => gap.includes('探测失败')));

  const mismatchCtx = ctxWith({
    selection: { provider: 'p', model: 'm' },
    llm: {
      stream: () => (async function* () {})(),
      resolveModelInfo: async () => ({ provider: 'p', id: 'other' }),
    },
  });
  assert.equal(await createDshLlmPort(mismatchCtx).modelAvailable({ model: 'm' }), false);
});
