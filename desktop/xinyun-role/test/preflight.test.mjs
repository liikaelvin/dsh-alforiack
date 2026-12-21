import test from 'node:test';
import assert from 'node:assert/strict';

import { tempRoot, makeStore, makeMachine, runThrough, firstTurnInput } from './_fixtures.mjs';
import { preflight, assertPreflightOk } from '../lib/preflight.js';

async function sealed(overrides = {}) {
  const t = tempRoot('xinyun-preflight-');
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name: 'x' });
  await runThrough(machine, archive.archiveId, 'confirm');
  return { t, store, archive };
}

const deps = (store) => ({ store, modelAvailable: () => true, lockProbe: () => true });

test('预检通过：封存档案 + 正确 cwd/preset/model → ok:true，无错误', async () => {
  const { t, store, archive } = await sealed();
  try {
    const result = await preflight(firstTurnInput(archive), deps(store));
    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, []);
    assert.equal(result.archiveId, archive.archiveId);
    assert.equal(result.runtimeDir, archive.runtimeDir);
    assert.equal(result.workspacePath, archive.workspacePath);
    assert.equal(assertPreflightOk(result), result);
  } finally { t.cleanup(); }
});

test('预检失败：cwd 指向别处 → SESSION_CWD_MISMATCH，且封存档案不被改动', async () => {
  const { t, store, archive } = await sealed();
  try {
    const before = JSON.stringify(store.get(archive.archiveId).manifest);
    const result = await preflight(firstTurnInput(archive, { cwd: t.dir }), deps(store));
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.code === 'SESSION_CWD_MISMATCH'));
    assert.throws(() => assertPreflightOk(result), (e) => e.code === 'SESSION_CWD_MISMATCH' && e.stage === 'preflight');
    assert.equal(JSON.stringify(store.get(archive.archiveId).manifest), before);
  } finally { t.cleanup(); }
});

test('预检失败：preset 不对 / 模型不可用 / 未封存 → 各自错误码，统一信封', async () => {
  const { t, store, archive } = await sealed();
  try {
    const preset = await preflight(firstTurnInput(archive, { agentPreset: 'default' }), deps(store));
    assert.equal(preset.ok, false);
    assert.ok(preset.errors.some((e) => e.code === 'SESSION_PRESET_MISMATCH'));

    const model = await preflight(firstTurnInput(archive), { store, modelAvailable: () => false, lockProbe: () => true });
    assert.equal(model.ok, false);
    assert.ok(model.errors.some((e) => e.code === 'MODEL_NOT_CONFIGURED'));

    // 未封存档案：新建后不跑六步。
    const fresh = store.create({ name: 'fresh' });
    const unsealed = await preflight(firstTurnInput(fresh), deps(store));
    assert.equal(unsealed.ok, false);
    assert.ok(unsealed.errors.some((e) => e.code === 'ARCHIVE_NOT_SEALED'));
    assert.ok(unsealed.errors.some((e) => e.code === 'SNAPSHOT_INCOMPLETE'));
  } finally { t.cleanup(); }
});
