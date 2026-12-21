import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { apply } from '../index.js';
import { createArchiveAdmin } from '../lib/archive-admin.js';
import { createArchiveAdminHttp } from '../lib/archive-admin-http.js';
import { WORKSPACE_SETTINGS_SCHEMA, loadWorkspaceSettings, resolveWorkspaceSettingsPath, saveWorkspaceSettingsFile } from '../lib/workspace-settings.js';
import { tempRoot, makeStore, makeMachine, makeIo, readJson } from './_fixtures.mjs';

function makeWorkspaceHost() {
  let seq = 0;
  const workspaces = new Map();
  const calls = { create: [], delete: [], setTitle: [] };
  const registry = {
    create(path, title) {
      calls.create.push({ path, title });
      const id = `ws-${++seq}`;
      const record = { id, path, title, sessionIds: [] };
      workspaces.set(id, record);
      return record;
    },
    get(id) { return workspaces.get(id) ?? null; },
    list() { return [...workspaces.values()]; },
    findByPath(path) {
      const target = resolve(path).toLowerCase();
      for (const item of workspaces.values()) {
        if (resolve(item.path).toLowerCase() === target) return item;
      }
      return null;
    },
    delete(id) {
      calls.delete.push(id);
      workspaces.delete(id);
      return { deleted: true, workspaceId: id };
    },
  };
  const sessionController = {
    get() { return null; },
    list() { return []; },
  };
  return { registry, sessionController, workspaces, calls };
}

function hostCtx(host) {
  return {
    get(name) {
      if (name === 'workspaceRegistry') return host.registry;
      if (name === 'sessionController') return host.sessionController;
      return undefined;
    },
  };
}

function settingsFileOf(homedir) {
  return join(homedir, '.dsh', 'xinyun-role', 'settings.json');
}

function writeSettings(homedir, data) {
  const file = settingsFileOf(homedir);
  mkdirSync(join(homedir, '.dsh', 'xinyun-role'), { recursive: true });
  writeFileSync(file, typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return file;
}

test('共享工作区设置：设置文件覆盖 profile config；无设置文件回落 config', () => {
  const t = tempRoot('xinyun-ws-settings-precedence-');
  try {
    const homedir = join(t.dir, 'home');
    const fromSettings = join(t.dir, 'from-settings');
    const fromConfig = join(t.dir, 'from-config');
    const host = makeWorkspaceHost();
    writeSettings(homedir, {
      schema: WORKSPACE_SETTINGS_SCHEMA,
      workspaceRoot: fromSettings,
      workspaceTitle: '设置里的标题',
    });

    const handle = apply(hostCtx(host), {
      archivesRoot: t.archivesRoot,
      workspaceRoot: fromConfig,
      workspaceTitle: '配置里的标题',
      homedir,
    });
    try {
      assert.equal(resolve(handle.store.workspaceRoot), resolve(fromSettings), '设置文件优先于 config');
      assert.equal(handle.onboarding.sharedWorkspaceRoot, resolve(fromSettings));
      assert.equal(handle.onboarding.sharedWorkspaceTitle, '设置里的标题');
      assert.equal(handle.config.workspaceSettingsSource, 'settings');
      assert.equal(handle.workspaceSettingsPath, settingsFileOf(homedir));
    } finally {
      handle.dispose();
    }

    // 无设置文件：回落 profile config
    const homedir2 = join(t.dir, 'home2');
    const handle2 = apply(hostCtx(host), {
      archivesRoot: join(t.dir, 'archives2'),
      workspaceRoot: fromConfig,
      workspaceTitle: '配置里的标题',
      homedir: homedir2,
    });
    try {
      assert.equal(resolve(handle2.store.workspaceRoot), resolve(fromConfig));
      assert.equal(handle2.onboarding.sharedWorkspaceTitle, '配置里的标题');
      assert.equal(handle2.config.workspaceSettingsSource, 'config');
      assert.equal(existsSync(settingsFileOf(homedir2)), false, '启动只读不自动创建设置文件');
    } finally {
      handle2.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('共享工作区路由：GET 当前状态；无档案保存新路径成功且落盘 workspace/设置/运行时，重启仍读取', async () => {
  const t = tempRoot('xinyun-ws-settings-save-');
  try {
    const homedir = join(t.dir, 'home');
    const oldRoot = join(t.dir, 'old-root');
    const newRoot = join(t.dir, 'new-root');
    const host = makeWorkspaceHost();
    const handle = apply(hostCtx(host), {
      archivesRoot: t.archivesRoot,
      workspaceRoot: oldRoot,
      homedir,
    });
    try {
      const http = createArchiveAdminHttp(handle.archiveAdmin);
      const before = await http.dispatch({ method: 'GET', path: '/xinyun/workspace' });
      assert.equal(before.status, 200);
      assert.equal(before.body.ok, true);
      assert.equal(resolve(before.body.workspace.path), resolve(oldRoot));
      assert.equal(before.body.workspace.title, '方寸心云角色');
      assert.equal(before.body.workspace.canChange, true, '无档案/无会话时可更改');
      assert.equal(before.body.workspace.archiveCount, 0);
      assert.equal(before.body.workspace.reason, '');

      const saved = await http.dispatch({
        method: 'POST',
        path: '/xinyun/workspace',
        body: { path: newRoot, title: '方寸心云角色' },
      });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      assert.equal(saved.body.ok, true);
      assert.equal(saved.body.changed, true);
      assert.equal(saved.body.idempotent, false);
      assert.equal(resolve(saved.body.workspace.path), resolve(newRoot));
      assert.ok(saved.body.workspace.workspaceId, '新路径的 workspace 已创建');

      // DSH 工作区条目创建/落盘：唯一共享 workspace 在设置路径
      assert.equal(host.calls.create.length, 1);
      assert.equal(resolve(host.calls.create[0].path), resolve(newRoot));
      assert.equal(host.workspaces.size, 1);
      const createdWs = [...host.workspaces.values()][0];
      assert.equal(createdWs.title, '方寸心云角色');

      // 插件自己的设置文件持久化，不是 DSH 全局配置
      const file = settingsFileOf(homedir);
      assert.equal(existsSync(file), true);
      const stored = readJson(file);
      assert.equal(stored.schema, WORKSPACE_SETTINGS_SCHEMA);
      assert.equal(resolve(stored.workspaceRoot), resolve(newRoot));
      assert.equal(stored.workspaceTitle, '方寸心云角色');

      // 运行时立即生效
      assert.equal(handle.store.workspaceRoot, resolve(newRoot));
      assert.equal(handle.onboarding.sharedWorkspaceRoot, resolve(newRoot));
      const archive = handle.store.create({ id: 'a-after', name: '新档案' });
      assert.equal(archive.workspacePath, resolve(newRoot, 'a-after'));
      assert.equal(existsSync(join(newRoot, 'a-after')), true);

      // 重新 apply（模拟重启/重载）：优先读设置文件，旧 config 不再覆盖
      const restarted = apply(hostCtx(host), {
        archivesRoot: t.archivesRoot,
        workspaceRoot: oldRoot,
        homedir,
      });
      try {
        assert.equal(resolve(restarted.store.workspaceRoot), resolve(newRoot));
        assert.equal(restarted.onboarding.sharedWorkspaceRoot, resolve(newRoot));
        assert.equal(restarted.config.workspaceSettingsSource, 'settings');
      } finally {
        restarted.dispose();
      }
    } finally {
      handle.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('共享工作区：相同路径保存幂等；目标路径已有 workspace 时复用不新建', async () => {
  const t = tempRoot('xinyun-ws-settings-idempotent-');
  try {
    const homedir = join(t.dir, 'home');
    const root = join(t.dir, 'shared');
    const host = makeWorkspaceHost();
    // 目标路径已有 workspace：切换时应认领复用，不重复建、不改已有标题
    const preexisting = host.registry.create(root, '已有工作区');
    const handle = apply(hostCtx(host), {
      archivesRoot: t.archivesRoot,
      workspaceRoot: join(t.dir, 'old'),
      homedir,
    });
    try {
      const http = createArchiveAdminHttp(handle.archiveAdmin);
      const first = await http.dispatch({ method: 'POST', path: '/xinyun/workspace', body: { path: root } });
      assert.equal(first.status, 200, JSON.stringify(first.body));
      assert.equal(first.body.changed, true);
      assert.equal(first.body.workspace.workspaceId, preexisting.id);
      assert.equal(first.body.workspace.title, '已有工作区');
      assert.equal(host.calls.create.length, 1, '只算预置那一次，不再创建新 workspace');
      const settingsAfterFirst = readFileSync(settingsFileOf(homedir), 'utf8');

      const second = await http.dispatch({ method: 'POST', path: '/xinyun/workspace', body: { path: root } });
      assert.equal(second.status, 200, JSON.stringify(second.body));
      assert.equal(second.body.changed, false);
      assert.equal(second.body.idempotent, true);
      assert.equal(second.body.workspace.workspaceId, preexisting.id);
      assert.equal(host.workspaces.size, 1);
      assert.equal(readFileSync(settingsFileOf(homedir), 'utf8'), settingsAfterFirst, '幂等保存不改写设置文件');
    } finally {
      handle.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('共享工作区：保存前有档案 → 明确拒绝 WORKSPACE_MIGRATION_UNSUPPORTED，文件/索引/目录不变', async () => {
  const t = tempRoot('xinyun-ws-settings-refuse-archives-');
  try {
    const homedir = join(t.dir, 'home');
    const oldRoot = join(t.dir, 'old-root');
    const newRoot = join(t.dir, 'new-root');
    const host = makeWorkspaceHost();
    const handle = apply(hostCtx(host), {
      archivesRoot: t.archivesRoot,
      workspaceRoot: oldRoot,
      homedir,
    });
    try {
      const http = createArchiveAdminHttp(handle.archiveAdmin);
      // 先确保旧共享 workspace 存在（同路径保存）
      const same = await http.dispatch({ method: 'POST', path: '/xinyun/workspace', body: { path: oldRoot } });
      assert.equal(same.status, 200, JSON.stringify(same.body));
      const settingsBefore = readFileSync(settingsFileOf(homedir), 'utf8');
      const created = await handle.archiveAdmin.createArchive({ id: 'a-exists', name: '小云' });
      assert.equal(created.ok, true, JSON.stringify(created));
      const indexBefore = readFileSync(join(t.archivesRoot, 'index.json'), 'utf8');
      const archiveDir = handle.store.workspacePathOf('a-exists');
      assert.equal(existsSync(archiveDir), true);
      const workspacesBefore = JSON.stringify([...host.workspaces.values()]);

      const rejected = await http.dispatch({ method: 'POST', path: '/xinyun/workspace', body: { path: newRoot } });
      assert.equal(rejected.status, 409, JSON.stringify(rejected.body));
      assert.equal(rejected.body.ok, false);
      assert.equal(rejected.body.code, 'WORKSPACE_MIGRATION_UNSUPPORTED');
      assert.match(rejected.body.message, /DSH 不支持已有会话目录直接迁移/u);
      assert.match(rejected.body.message, /未移动任何文件/u);

      assert.equal(readFileSync(settingsFileOf(homedir), 'utf8'), settingsBefore, '设置文件不变');
      assert.equal(readFileSync(join(t.archivesRoot, 'index.json'), 'utf8'), indexBefore, '索引不变');
      assert.equal(existsSync(archiveDir), true, '原档案目录不动');
      assert.equal(existsSync(newRoot), false, '新路径不被创建');
      assert.equal(JSON.stringify([...host.workspaces.values()]), workspacesBefore, 'workspace 列表不变');
      assert.equal(handle.store.workspaceRoot, resolve(oldRoot), '运行时路径不变');
    } finally {
      handle.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('共享工作区：当前 workspace 有 sessionIds → 明确拒绝，设置/目录/运行时均不变', async () => {
  const t = tempRoot('xinyun-ws-settings-refuse-sessions-');
  try {
    const homedir = join(t.dir, 'home');
    const oldRoot = join(t.dir, 'old-root');
    const newRoot = join(t.dir, 'new-root');
    const host = makeWorkspaceHost();
    const oldWs = host.registry.create(oldRoot, '方寸心云角色');
    oldWs.sessionIds.push('session-existing-1', 'session-existing-2');
    const handle = apply(hostCtx(host), {
      archivesRoot: t.archivesRoot,
      workspaceRoot: oldRoot,
      homedir,
    });
    try {
      const http = createArchiveAdminHttp(handle.archiveAdmin);
      const info = await http.dispatch({ method: 'GET', path: '/xinyun/workspace' });
      assert.equal(info.status, 200);
      assert.equal(info.body.workspace.canChange, false);
      assert.equal(info.body.workspace.sessionCount, 2);
      assert.match(info.body.workspace.reason, /DSH 不支持已有会话目录直接迁移/u);

      const rejected = await http.dispatch({ method: 'POST', path: '/xinyun/workspace', body: { path: newRoot } });
      assert.equal(rejected.status, 409, JSON.stringify(rejected.body));
      assert.equal(rejected.body.code, 'WORKSPACE_MIGRATION_UNSUPPORTED');
      assert.match(rejected.body.message, /2 个会话/u);
      assert.equal(existsSync(settingsFileOf(homedir)), false, '不写设置文件');
      assert.equal(existsSync(newRoot), false, '不创建新目录');
      assert.equal(host.workspaces.size, 1);
      assert.equal(handle.store.workspaceRoot, resolve(oldRoot));

      // 同路径保存（例如只保存当前路径/标题）仍允许且幂等落地
      const same = await http.dispatch({ method: 'POST', path: '/xinyun/workspace', body: { path: oldRoot } });
      assert.equal(same.status, 200, JSON.stringify(same.body));
      assert.equal(same.body.workspace.path, resolve(oldRoot));
      assert.equal(readJson(settingsFileOf(homedir)).workspaceRoot, resolve(oldRoot));
    } finally {
      handle.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('共享工作区：旧空 workspace 删除失败不破坏切换，保留旧注册并带 warning', async () => {
  const t = tempRoot('xinyun-ws-settings-delete-fail-');
  try {
    const homedir = join(t.dir, 'home');
    const oldRoot = join(t.dir, 'old-root');
    const newRoot = join(t.dir, 'new-root');
    const host = makeWorkspaceHost();
    const oldWs = host.registry.create(oldRoot, '方寸心云角色');
    host.registry.delete = (id) => {
      host.calls.delete.push(id);
      throw new Error('delete boom');
    };
    const handle = apply(hostCtx(host), {
      archivesRoot: t.archivesRoot,
      workspaceRoot: oldRoot,
      homedir,
    });
    try {
      const http = createArchiveAdminHttp(handle.archiveAdmin);
      const switched = await http.dispatch({ method: 'POST', path: '/xinyun/workspace', body: { path: newRoot } });
      assert.equal(switched.status, 200, JSON.stringify(switched.body));
      assert.equal(switched.body.ok, true);
      assert.equal(switched.body.changed, true);
      assert.equal(switched.body.oldWorkspaceId, oldWs.id);
      assert.equal(switched.body.oldWorkspaceKept, true);
      assert.equal(switched.body.oldWorkspaceDeleted, false);
      assert.match(switched.body.oldWorkspaceDeleteError, /delete boom/u);
      assert.equal(Array.isArray(switched.body.warnings), true);
      assert.equal(switched.body.warnings[0].code, 'OLD_WORKSPACE_DELETE_FAILED');
      assert.match(switched.body.warnings[0].message, /旧共享工作区注册清理失败/u);

      // 切换本身已生效：设置已写、运行时已切、新 workspace 可用
      assert.equal(host.calls.delete.includes(oldWs.id), true);
      assert.equal(host.workspaces.has(oldWs.id), true, '删除失败时旧注册保留');
      const newId = switched.body.workspace.workspaceId;
      assert.ok(newId && newId !== oldWs.id);
      assert.equal(host.workspaces.has(newId), true, '新 workspace 可用');
      assert.equal(resolve(host.workspaces.get(newId).path), resolve(newRoot));
      assert.equal(resolve(readJson(settingsFileOf(homedir)).workspaceRoot), resolve(newRoot));
      assert.equal(handle.store.workspaceRoot, resolve(newRoot));
      assert.equal(handle.onboarding.sharedWorkspaceRoot, resolve(newRoot));
    } finally {
      handle.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('共享工作区：旧空 workspace 标题不匹配时不误删（如 default-workspace）', async () => {
  const t = tempRoot('xinyun-ws-settings-no-misdelete-');
  try {
    const homedir = join(t.dir, 'home');
    const oldRoot = join(t.dir, 'old-root');
    const newRoot = join(t.dir, 'new-root');
    const host = makeWorkspaceHost();
    const otherWs = host.registry.create(oldRoot, 'default-workspace');
    const handle = apply(hostCtx(host), {
      archivesRoot: t.archivesRoot,
      workspaceRoot: oldRoot,
      homedir,
    });
    try {
      const http = createArchiveAdminHttp(handle.archiveAdmin);
      const switched = await http.dispatch({ method: 'POST', path: '/xinyun/workspace', body: { path: newRoot } });
      assert.equal(switched.status, 200, JSON.stringify(switched.body));
      assert.equal(switched.body.changed, true);
      assert.equal(switched.body.oldWorkspaceId, otherWs.id);
      assert.equal(switched.body.oldWorkspaceKept, true);
      assert.equal(switched.body.oldWorkspaceDeleted, false);
      assert.equal(switched.body.warnings, undefined);
      assert.equal(host.calls.delete.length, 0, '不调用 delete');
      assert.equal(host.workspaces.has(otherWs.id), true, '标题不同的工作区保留');
      assert.equal(host.workspaces.size, 2);
      const newId = switched.body.workspace.workspaceId;
      assert.ok(newId && newId !== otherWs.id);
      assert.equal(resolve(host.workspaces.get(newId).path), resolve(newRoot));
      assert.equal(handle.store.workspaceRoot, resolve(newRoot));
    } finally {
      handle.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('共享工作区：设置文件损坏 fail-visible（不静默重置/不覆盖）', () => {
  const t = tempRoot('xinyun-ws-settings-corrupt-');
  try {
    const homedir = join(t.dir, 'home');
    const file = writeSettings(homedir, '{ not valid json');
    const host = makeWorkspaceHost();
    assert.throws(
      () => apply(hostCtx(host), { archivesRoot: t.archivesRoot, workspaceRoot: join(t.dir, 'cfg'), homedir }),
      (error) => error.code === 'WORKSPACE_SETTINGS_CORRUPT' && /损坏/u.test(error.message),
    );
    assert.equal(readFileSync(file, 'utf8'), '{ not valid json', '损坏文件必须原样保留');

    // 形状不对（相对路径）同样 fail-visible
    writeSettings(homedir, { schema: WORKSPACE_SETTINGS_SCHEMA, workspaceRoot: 'relative/path' });
    assert.throws(
      () => apply(hostCtx(host), { archivesRoot: t.archivesRoot, homedir }),
      (error) => error.code === 'WORKSPACE_SETTINGS_CORRUPT',
    );
  } finally {
    t.cleanup();
  }
});

test('共享工作区：保存失败全部回滚（新建 workspace 清理、设置文件/运行时不变）', async () => {
  const t = tempRoot('xinyun-ws-settings-rollback-');
  try {
    const homedir = join(t.dir, 'home');
    const oldRoot = join(t.dir, 'old-root');
    const newRoot = join(t.dir, 'new-root');
    const store = makeStore(t.archivesRoot, { workspaceRoot: oldRoot });
    const { machine } = makeMachine(store);
    const host = makeWorkspaceHost();
    const ioWrap = makeIo();
    ioWrap.failOnceEnding('settings.json.tmp');
    const admin = createArchiveAdmin({
      store,
      machine,
      io: ioWrap.io,
      homedir,
      workspaceRegistry: host.registry,
      sessionController: host.sessionController,
      clock: () => 1790000000,
      nowIso: () => '2026-12-17T00:00:00.000Z',
    });
    const http = createArchiveAdminHttp(admin);
    const failed = await http.dispatch({ method: 'POST', path: '/xinyun/workspace', body: { path: newRoot } });
    assert.equal(failed.status, 503, JSON.stringify(failed.body));
    assert.equal(failed.body.ok, false);
    assert.equal(failed.body.code, 'WORKSPACE_SAVE_FAILED');
    assert.equal(existsSync(settingsFileOf(homedir)), false, '设置文件未落盘');
    assert.equal(host.workspaces.size, 0, '新建的 workspace 已回滚删除');
    assert.equal(host.calls.delete.length, 1);
    assert.equal(store.workspaceRoot, resolve(oldRoot), '运行时工作区根不变');
    assert.equal(admin.onboarding.sharedWorkspaceRoot, resolve(oldRoot));
    assert.equal(existsSync(newRoot), true, '被回滚的空目录可保留（不含任何档案数据）');
  } finally {
    t.cleanup();
  }
});

test('共享工作区：空档案删除后共享 workspace 仍保留，且之后可安全切换', async () => {
  const t = tempRoot('xinyun-ws-settings-empty-delete-');
  try {
    const homedir = join(t.dir, 'home');
    const oldRoot = join(t.dir, 'old-root');
    const newRoot = join(t.dir, 'new-root');
    const host = makeWorkspaceHost();
    const handle = apply(hostCtx(host), {
      archivesRoot: t.archivesRoot,
      workspaceRoot: oldRoot,
      homedir,
    });
    try {
      const http = createArchiveAdminHttp(handle.archiveAdmin);
      const ensured = await http.dispatch({ method: 'POST', path: '/xinyun/workspace', body: { path: oldRoot } });
      assert.equal(ensured.status, 200, JSON.stringify(ensured.body));
      const workspaceId = ensured.body.workspace.workspaceId;
      assert.ok(workspaceId);

      const created = await handle.archiveAdmin.createArchive({ id: 'a-empty', name: '空档' });
      assert.equal(created.ok, true);
      const deleted = await handle.archiveAdmin.deleteArchive('a-empty', { confirm: true, confirmName: '空档' });
      assert.equal(deleted.ok, true, JSON.stringify(deleted));
      assert.equal(deleted.workspaceDeleted, false);
      assert.equal(deleted.workspaceRetained, true);
      assert.equal(host.workspaces.has(workspaceId), true, '空档案删除后共享 workspace 仍保留');
      assert.equal(handle.store.list().length, 0);

      // 删除全部档案后可以安全切换：旧空共享 workspace 注册被注销（保留目录/日志），新 workspace 保留
      const switched = await http.dispatch({ method: 'POST', path: '/xinyun/workspace', body: { path: newRoot } });
      assert.equal(switched.status, 200, JSON.stringify(switched.body));
      assert.equal(switched.body.changed, true);
      assert.equal(switched.body.oldWorkspaceId, workspaceId);
      assert.equal(switched.body.oldWorkspaceKept, false);
      assert.equal(switched.body.oldWorkspaceDeleted, true);
      assert.equal(switched.body.warnings, undefined);
      assert.equal(host.calls.delete.includes(workspaceId), true, '旧空 workspace 注册被注销');
      assert.equal(host.workspaces.has(workspaceId), false, '旧空 workspace 已从 DSH 注册移除');
      assert.equal(host.workspaces.size, 1, '只保留新 workspace');
      const newId = switched.body.workspace.workspaceId;
      assert.ok(newId && newId !== workspaceId);
      assert.equal(host.workspaces.has(newId), true, '新 workspace 保留');
      assert.equal(resolve(host.workspaces.get(newId).path), resolve(newRoot));
      assert.equal(handle.store.workspaceRoot, resolve(newRoot));
      assert.equal(handle.onboarding.sharedWorkspaceRoot, resolve(newRoot));
      const storedAfter = readJson(settingsFileOf(homedir));
      assert.equal(resolve(storedAfter.workspaceRoot), resolve(newRoot));
      assert.equal(storedAfter.workspaceTitle, '方寸心云角色');
      assert.equal(handle.store.list().length, 0);
    } finally {
      handle.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('设置文件持久记住 archivesRoot/rollbackRoot：工作区改名保存时保留，profile 配置被外部重写后可兜底', () => {
  const t = tempRoot('xinyun-ws-extra-');
  try {
    const settingsFile = join(t.dir, 'settings.json');
    const archivesRoot = join(t.dir, 'archives');
    const rollbackRoot = join(t.dir, 'rollbacks');
    saveWorkspaceSettingsFile({
      workspaceRoot: t.dir, workspaceTitle: '方寸心云角色', archivesRoot, rollbackRoot,
    }, { settingsFile });
    const first = loadWorkspaceSettings({ settingsFile });
    assert.equal(first.exists, true);
    assert.equal(first.data.archivesRoot, resolve(archivesRoot));
    assert.equal(first.data.rollbackRoot, resolve(rollbackRoot));
    // 更新显示名/路径时不传 extras ⇒ 仍保留（防 profile 配置再被市场快照抹掉后落空句柄）
    saveWorkspaceSettingsFile({ workspaceRoot: t.dir, workspaceTitle: '改名后' }, { settingsFile });
    const second = loadWorkspaceSettings({ settingsFile });
    assert.equal(second.data.workspaceTitle, '改名后');
    assert.equal(second.data.archivesRoot, resolve(archivesRoot));
    assert.equal(second.data.rollbackRoot, resolve(rollbackRoot));
  } finally { t.cleanup(); }
});

test('DSH_HOME 隔离 home 时设置文件落在 <DSH_HOME>/xinyun-role/settings.json，不碰真实 ~/.dsh', () => {
  const old = process.env.DSH_HOME;
  try {
    process.env.DSH_HOME = 'E:/xinyun-lab/dsh-home';
    const resolved = resolveWorkspaceSettingsPath({});
    assert.equal(resolved, resolve('E:/xinyun-lab/dsh-home', 'xinyun-role', 'settings.json'));
    assert.equal(resolved.includes('.dsh'), false);
    // 显式 homedir 仍按旧规则 <homedir>/.dsh/...（测试/调用方注入优先于 DSH_HOME）
    assert.equal(resolveWorkspaceSettingsPath({ homedir: 'E:/tmp-home' }), resolve('E:/tmp-home', '.dsh', 'xinyun-role', 'settings.json'));
  } finally {
    if (old === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = old;
  }
});
