/** DSH 0.4 Workspace：目录从 Workspace.path 移到默认环境；设置与建档仍须按路径认领同一个工作区。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { WorkspaceSettingsManager } from '../lib/workspace-settings.js';
import { OnboardingProvisioner } from '../lib/onboarding.js';
import { tempRoot, makeStore } from './_fixtures.mjs';

const keyOf = (path) => {
  const resolved = resolve(path);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};

/** 只暴露 0.4 的 Workspace 形状：无 path、无 findByPath；目录只在默认环境。 */
function makeDsh040Registry({ withResolveByPath = true } = {}) {
  let workspaceSeq = 0;
  let environmentSeq = 0;
  const workspaces = new Map();
  const directories = new Map();
  const calls = { create: [], resolveByPath: 0 };

  const registry = {
    environments: {
      mainDirectory(environmentId) {
        if (!directories.has(environmentId)) throw new Error(`unknown environment: ${environmentId}`);
        return directories.get(environmentId);
      },
    },
    get(id) { return workspaces.get(id); },
    list() { return [...workspaces.values()]; },
    async create(path, title) {
      calls.create.push({ path, title });
      for (const item of workspaces.values()) {
        if (keyOf(registry.environments.mainDirectory(item.defaultEnvironmentId)) === keyOf(path)) return item;
      }
      const id = `ws-${++workspaceSeq}`;
      const environmentId = `env-${++environmentSeq}`;
      directories.set(environmentId, resolve(path));
      const record = {
        id, title: title ?? 'workspace', defaultEnvironmentId: environmentId,
        createdAt: '2026-12-28T00:00:00.000Z', updatedAt: '2026-12-28T00:00:00.000Z', sessionIds: [],
        async setTitle(next) { record.title = String(next); record.updatedAt = '2026-12-28T00:00:00.000Z'; },
      };
      workspaces.set(id, record);
      return record;
    },
    async delete(id) {
      const found = workspaces.get(id);
      if (!found) return false;
      directories.delete(found.defaultEnvironmentId);
      workspaces.delete(id);
      return true;
    },
  };
  if (withResolveByPath) {
    registry.resolveByPath = async (path) => {
      calls.resolveByPath += 1;
      for (const item of workspaces.values()) {
        if (keyOf(registry.environments.mainDirectory(item.defaultEnvironmentId)) === keyOf(path)) return item;
      }
      return undefined;
    };
  }
  return {
    registry, workspaces, calls,
    async seed(path, title, sessionIds = []) {
      const record = await registry.create(path, title);
      record.sessionIds = [...sessionIds];
      calls.create.length = 0;
      calls.resolveByPath = 0;
      return record;
    },
  };
}

function managerWith(t, host, workspaceRoot, archives = []) {
  return new WorkspaceSettingsManager({
    store: { workspaceRoot, list: () => archives },
    getWorkspaceRegistry: () => host.registry,
    onboarding: { sharedWorkspaceTitle: '方寸心云角色' },
    settingsPath: join(t.dir, 'settings.json'),
    nowIso: () => '2026-12-28T00:00:00.000Z',
  });
}

test('DSH 0.4 Workspace：按 resolveByPath 或默认环境目录认领，设置能读出共享工作区与会话数', async () => {
  const t = tempRoot('xinyun-dsh040-ws-inspect-');
  try {
    for (const withResolveByPath of [true, false]) {
      const root = join(t.dir, withResolveByPath ? 'shared-resolve' : 'shared-environment');
      mkdirSync(root, { recursive: true });
      const host = makeDsh040Registry({ withResolveByPath });
      const seeded = await host.seed(root, '方寸心云角色', ['sess-existing']);
      assert.equal(Object.hasOwn(seeded, 'path'), false, '0.4 Workspace 不再有 path 字段');

      const state = await managerWith(t, host, root).inspect();
      assert.equal(state.ok, true);
      assert.equal(state.workspace.workspaceId, seeded.id, `应识别已有工作区（resolveByPath=${withResolveByPath}）`);
      assert.equal(state.workspace.sessionCount, 1, 'sessionIds 来自对应 Workspace');
      assert.equal(state.workspace.canChange, false, '当前工作区有会话时不能切换');
      assert.match(state.workspace.reason, /会话/);
      if (withResolveByPath) assert.ok(host.calls.resolveByPath > 0, '优先调用 0.4 的 resolveByPath');
    }
  } finally { t.cleanup(); }
});

test('DSH 0.4 Workspace：同路径且已有档案可幂等保存；有会话时仍拒切换；不重复创建', async () => {
  const t = tempRoot('xinyun-dsh040-ws-save-');
  try {
    const root = join(t.dir, 'shared');
    const newRoot = join(t.dir, 'new-shared');
    mkdirSync(root, { recursive: true });
    const host = makeDsh040Registry();
    const seeded = await host.seed(root, '方寸心云角色', ['sess-existing']);
    const manager = managerWith(t, host, root, [{ id: 'a-existing' }]);

    const saved = await manager.update({ path: root, title: '方寸心云角色' });
    assert.equal(saved.ok, true);
    assert.equal(saved.workspace.workspaceId, seeded.id);
    assert.equal(saved.workspace.sessionCount, 1);
    assert.equal(saved.createdWorkspace, false);
    assert.equal(host.calls.create.length, 0, '已有工作区只认领不新建');
    assert.equal(host.workspaces.size, 1);

    const again = await manager.update({ path: root, title: '方寸心云角色' });
    assert.equal(again.changed, false);
    assert.equal(again.idempotent, true);
    assert.equal(again.workspace.workspaceId, seeded.id);
    assert.equal(host.calls.create.length, 0);

    const canSwitch = managerWith(t, host, root, []);
    await assert.rejects(
      () => canSwitch.update({ path: newRoot }),
      (error) => error?.code === 'WORKSPACE_MIGRATION_UNSUPPORTED' && /会话/.test(error.message),
      '无档案但当前共享工作区仍有会话时，0.4 也不能绕过迁移保护',
    );
    assert.equal(host.workspaces.size, 1);
    assert.equal(host.workspaces.has(seeded.id), true);
  } finally { t.cleanup(); }
});

test('DSH 0.4 Workspace：建档认领共享工作区走默认环境查询，不把已有工作区误报为新建', async () => {
  const t = tempRoot('xinyun-dsh040-onboarding-claim-');
  try {
    for (const withResolveByPath of [true, false]) {
      const root = join(t.dir, withResolveByPath ? 'shared-resolve' : 'shared-environment');
      mkdirSync(root, { recursive: true });
      const host = makeDsh040Registry({ withResolveByPath });
      const seeded = await host.seed(root, '方寸心云角色');
      const store = makeStore(t.archivesRoot, { workspaceRoot: root });
      const archive = store.create({ id: withResolveByPath ? 'a-modern-resolve' : 'a-modern-environment', name: '新档案' });
      const onboarding = new OnboardingProvisioner({
        store,
        workspaceRegistry: host.registry,
        sessionController: { get: () => null, list: () => [] },
        workspaceRoot: root,
        nowIso: () => '2026-12-28T00:00:00.000Z',
      });

      const ensured = await onboarding.ensureWorkspace(archive.archiveId, '新档案');
      assert.equal(ensured.ok, true);
      assert.equal(ensured.workspaceId, seeded.id, `应认领同目录已有工作区（resolveByPath=${withResolveByPath}）`);
      assert.equal(ensured.reused, true);
      assert.equal(ensured.claimed, true);
      assert.equal(ensured.created, false, '不能把已有工作区误报为新建');
      assert.equal(host.calls.create.length, 0, '已有共享工作区时不调用 create');
      assert.equal(host.workspaces.size, 1);
    }
  } finally { t.cleanup(); }
});
