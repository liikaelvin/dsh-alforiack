import test from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';

import { apply, FirstTurnRunner } from '../index.js';
import { tempRoot, makeMachine, runThrough, dataDir, firstTurnInput } from './_fixtures.mjs';

test('apply 不再运行时注册 preset：不调用 agentPresets.register，preset 为声明式占位句柄', () => {
  const t = tempRoot('xinyun-apply-preset-');
  try {
    let registerCalls = 0;
    const ctx = {
      get(name) {
        return name === 'agentPresets'
          ? { register() { registerCalls += 1; throw new Error('should-not-register'); } }
          : undefined;
      },
    };
    const result = apply(ctx, { archivesRoot: t.archivesRoot, dataDir });
    assert.equal(result.configured, true);
    assert.equal(registerCalls, 0, 'apply 不得调用 agentPresets.register');
    assert.equal(result.preset.registered, false);
    assert.equal(result.preset.mode, 'declarative');
    assert.equal(result.preset.definition.id, 'xinyun-role');
    assert.deepEqual([...result.preset.definition.plugins], []);
    assert.match(result.preset.reason, /cordis\.patch\.yml|声明式/);
    assert.equal(result.preset.dispose(), false);
    const disposed = result.dispose();
    assert.deepEqual(disposed.errors, []);
  } finally { t.cleanup(); }
});

test('apply 裸 ctx：无 ctx.llm 保持可加载、不抛，speech/runner 未接线', () => {
  const t = tempRoot('xinyun-apply-bare-');
  try {
    const undef = apply(undefined, { archivesRoot: t.archivesRoot });
    assert.equal(undef.configured, true);
    assert.equal(undef.llmPort, null);
    assert.equal(undef.runner, null);
    assert.match(undef.note, /ctx\.llm/);
    assert.ok(undef.store);
    assert.ok(undef.machine);

    const blank = apply({}, { archivesRoot: t.archivesRoot, dataDir });
    assert.equal(blank.configured, true);
    assert.equal(blank.llmPort, null);
    assert.equal(blank.runner, null);

    // 零配置安装：不再因 archivesRoot 为空返回空句柄，自动落到 <homedir>/.dsh/xinyun-role 下。
    const auto = apply(undefined, { homedir: t.dir, dataDir });
    assert.equal(auto.configured, true);
    assert.ok(auto.store);
    assert.equal(resolve(auto.store.archivesRoot), resolve(t.dir, '.dsh', 'xinyun-role', 'archives-meta'));
    assert.equal(resolve(auto.store.workspaceRoot), resolve(t.dir, '.dsh', 'xinyun-role', 'archives'));
    assert.equal(auto.config.archivesRootSource, 'default');
    assert.equal(auto.config.workspaceRootSource, 'default');
    assert.equal(auto.config.workspaceSettingsSource, 'default');
    assert.equal(auto.llmPort, null);
    assert.equal(auto.runner, null);
    assert.deepEqual(auto.dispose().errors, []);

    // 只有显式 archivesRoot、没有 workspaceRoot 的旧配置：保持原布局（不偷偷加共享工作区根）。
    const legacy = apply(undefined, { archivesRoot: t.archivesRoot, homedir: t.dir, dataDir });
    assert.equal(legacy.store.workspaceRoot, null);
    assert.equal(legacy.config.workspaceSettingsSource, 'none');
    legacy.dispose();
  } finally { t.cleanup(); }
});

test('apply 带 llm ctx：构造 speech 端口 + modelAvailable 注入 FirstTurnRunner，首轮真实可跑', async () => {
  const t = tempRoot('xinyun-apply-llm-');
  try {
    const captured = [];
    const ctx = {
      agentDefaultModel: { currentSelection: () => ({ provider: 'sel-p', model: 'sel-m' }) },
      llm: {
        stream(options) {
          captured.push(options);
          return (async function* () {
            yield { type: 'reasoning-delta', text: '想一想' };
            yield { type: 'text-delta', text: '我在这里' };
            yield { type: 'text-delta', text: '陪着你' };
            yield { type: 'finish', reason: { kind: 'stop' } };
          })();
        },
      },
    };
    const result = apply(ctx, { archivesRoot: t.archivesRoot, dataDir, maxReplyChars: 150 });
    assert.equal(result.configured, true);
    assert.ok(result.llmPort);
    assert.ok(result.runner instanceof FirstTurnRunner);

    const { machine } = makeMachine(result.store);
    const archive = result.store.create({ name: 'x' });
    await runThrough(machine, archive.archiveId, 'confirm');

    const receipt = await result.runner.run(firstTurnInput(archive, { model: 'sel-m', agentPreset: 'xinyun-role' }));
    assert.equal(receipt.speech, '我在这里陪着你');
    assert.equal(receipt.duplicate, false);
    assert.equal(captured.length, 1);
    assert.equal(captured[0].provider, 'sel-p');
    assert.equal(captured[0].model, 'sel-m');
    assert.equal(captured[0].messages[0].content[0].text, '你好呀');
    assert.match(captured[0].system, /【稳定层】/);
    assert.match(captured[0].system, /生理性别：女/);
  } finally { t.cleanup(); }
});

test('apply 有 llm 但缺 dataDir：按模块位置注入核心数据目录仍构造 runner；配置路由覆盖当前选择', () => {
  const t = tempRoot('xinyun-apply-nodata-');
  try {
    const ctx = {
      agentDefaultModel: { currentSelection: () => ({ provider: 'sel-p', model: 'sel-m' }) },
      llm: { stream: () => (async function* () {})() },
    };
    const result = apply(ctx, {
      archivesRoot: t.archivesRoot,
      provider: 'cfg-p',
      model: 'cfg-m',
    });
    assert.ok(result.llmPort);
    assert.ok(result.runner instanceof FirstTurnRunner);
    assert.deepEqual(result.llmPort.resolveRoute(), { provider: 'cfg-p', model: 'cfg-m' });
  } finally { t.cleanup(); }
});
