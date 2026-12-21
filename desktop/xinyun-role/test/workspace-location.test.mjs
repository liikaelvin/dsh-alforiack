import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createArchiveAdmin } from '../lib/archive-admin.js';
import { createArchiveAdminHttp } from '../lib/archive-admin-http.js';
import { HUMAN_AXIS_IDS } from '../lib/human-init.js';
import { xinyunPaths, ARCHIVE_INDEX_SCHEMA_V2 } from '../lib/archive-store.js';
import {
  tempRoot,
  makeStore,
  makeMachine,
  makeIo,
  readJson,
} from './_fixtures.mjs';

function makeFakeHost() {
  let seq = 0;
  const workspaces = new Map();
  const sessions = new Map();
  const calls = { workspaceCreate: [], sessionCreate: [] };
  const fail = { workspaceCreate: false, deleteWorkspace: false };
  const workspaceRegistry = {
    create(path, title) {
      calls.workspaceCreate.push({ path, title });
      if (fail.workspaceCreate) {
        fail.workspaceCreate = false;
        throw new Error('injected workspace create failure');
      }
      const id = `ws-${++seq}`;
      const record = { id, path, title };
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
    archiveSession(sessionId) { return { archived: true, sessionId }; },
    delete(workspaceId) {
      if (fail.deleteWorkspace) {
        fail.deleteWorkspace = false;
        throw new Error('injected workspace delete failure');
      }
      workspaces.delete(workspaceId);
      return { deleted: true, workspaceId };
    },
  };
  const sessionController = {
    create(options = {}) {
      calls.sessionCreate.push({ ...options });
      const id = options.sessionId ?? `sess-${sessions.size + 1}`;
      const workspace = options.workspaceId ? workspaces.get(options.workspaceId) : null;
      const record = {
        id,
        sessionId: id,
        workspaceId: options.workspaceId ?? null,
        cwd: options.cwd ?? workspace?.path ?? null,
        agentPreset: options.agentPreset ?? null,
      };
      sessions.set(id, record);
      return { sessionId: id, agentPreset: record.agentPreset };
    },
    get(id) { return sessions.get(id) ?? null; },
    list() { return [...sessions.values()]; },
  };
  return { workspaceRegistry, sessionController, workspaces, sessions, calls, fail };
}

function setup(prefix = 'xinyun-ws-loc-', extra = {}) {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const host = makeFakeHost();
  const admin = createArchiveAdmin({
    store,
    machine,
    // 历史编辑事务测试显式打开 opt-in；生产路径/默认值已关闭。
    sealedEditEnabled: true,
    workspaceRegistry: host.workspaceRegistry,
    sessionController: host.sessionController,
    clock: () => 1790000000,
    nowIso: () => '2026-12-15T00:00:00.000Z',
    ...extra,
  });
  return { t, store, machine, host, admin };
}

function makeAxes() {
  return Object.fromEntries(HUMAN_AXIS_IDS.map((id, index) => [id, index % 2 === 0 ? 3 : -3]));
}

function makeHuman(overrides = {}) {
  return {
    name: '小云',
    sex: '女',
    age: 17,
    race: { mode: 'system', system: 'arknights', name: '菲林' },
    callTas: ['小云'],
    user: { name: '阿明', sex: '男', birthday: '2000-05-20', callYou: ['阿明'] },
    taIsWho: ['朋友'],
    iAmWho: ['女仆'],
    world: { sync: false, mode: 'manual', nature: '山地', culture: '城市' },
    axes: makeAxes(),
    appearance: '银发金瞳',
    habit: '说话很轻',
    memory: '她记得雨天',
    ...overrides,
  };
}

test('自定义工作区位置：ArchiveStore 建档落在指定绝对目录，默认位置仍兼容', () => {
  const t = tempRoot('xinyun-store-custom-');
  try {
    const store = makeStore(t.archivesRoot);
    const custom = join(t.dir, 'elsewhere', 'xiaoyun');
    const created = store.create({ id: 'a-custom', name: '小云', workspacePath: custom });
    assert.equal(created.workspacePath, custom);
    assert.equal(created.runtimeDir, join(custom, 'app', 'runtime'));
    assert.equal(store.workspacePathOf('a-custom'), custom);
    assert.equal(store.runtimeDirOf('a-custom'), join(custom, 'app', 'runtime'));
    assert.equal(existsSync(t.archivesRoot + sep + 'a-custom'), false, '不应在 archivesRoot 下再建同名目录');
    assert.equal(existsSync(xinyunPaths(created.runtimeDir).manifestPath), true);
    assert.equal(store.readManifest('a-custom').workspace.path, custom);
    assert.equal(store.get('a-custom').workspacePath, custom);

    const index = readJson(join(t.archivesRoot, 'index.json'));
    assert.equal(index.schema, ARCHIVE_INDEX_SCHEMA_V2);
    assert.equal(index.list[0].path, custom);
    assert.equal(index.list[0].id, 'a-custom');
    assert.equal(relative(t.archivesRoot, join(t.archivesRoot, 'index.json')).startsWith('..'), false);

    // 锁/读写/更新全走自定义目录
    const lock = store.acquireArchiveLock('a-custom', { ownerSessionId: 's-1' });
    assert.equal(lock.lockPath, xinyunPaths(created.runtimeDir).archiveLockPath);
    lock.release();
    store.updateManifest('a-custom', (m) => { m.engineVersion = 'custom-test'; });
    assert.equal(readJson(xinyunPaths(created.runtimeDir).manifestPath).engineVersion, 'custom-test');

    // 已存在的空目录允许使用
    const emptyDir = join(t.dir, 'empty-dir');
    mkdirSync(emptyDir, { recursive: true });
    const inEmpty = store.create({ id: 'a-empty-dir', name: '空目录', workspacePath: emptyDir });
    assert.equal(inEmpty.workspacePath, emptyDir);
    assert.equal(existsSync(join(emptyDir, 'app', 'runtime', 'xinyun', 'archive-manifest.json')), true);

    // 旧档案未给位置继续走 <archivesRoot>/<archiveId>
    const defaults = store.create({ id: 'a-default', name: '默认' });
    assert.equal(defaults.workspacePath, resolve(t.archivesRoot, 'a-default'));
    assert.equal(store.workspacePathOf('a-default'), resolve(t.archivesRoot, 'a-default'));
    const indexAfter = readJson(join(t.archivesRoot, 'index.json'));
    assert.equal(indexAfter.list.length, 3);
  } finally {
    t.cleanup();
  }
});

test('拒绝非法工作区位置：相对/非绝对/已存在非空/重复/落在其它档案内/包含其它档案，且不产生半成品', () => {
  const t = tempRoot('xinyun-store-reject-');
  try {
    const store = makeStore(t.archivesRoot);
    const custom = join(t.dir, 'custom', 'first');
    store.create({ id: 'a-first', name: '第一', workspacePath: custom });

    const reject = (workspacePath, code, label) => {
      const before = store.list().length;
      assert.throws(
        () => store.create({ id: `a-bad-${Math.random().toString(36).slice(2, 8)}`, name: '坏', workspacePath }),
        (error) => error.code === code,
        label,
      );
      assert.equal(store.list().length, before, `${label}：索引不得增加`);
    };
    reject('relative/space', 'ARCHIVE_PATH_INVALID', '相对路径');
    reject('', 'ARCHIVE_PATH_INVALID', '空路径');
    reject(123, 'ARCHIVE_PATH_INVALID', '非字符串');

    const nonEmpty = join(t.dir, 'non-empty');
    mkdirSync(nonEmpty, { recursive: true });
    writeFileSync(join(nonEmpty, 'keep.txt'), 'keep me', 'utf8');
    reject(nonEmpty, 'ARCHIVE_EXISTS', '已存在非空目录');
    assert.equal(readFileSync(join(nonEmpty, 'keep.txt'), 'utf8'), 'keep me', '原文件不得被覆盖/删除');
    assert.equal(existsSync(join(nonEmpty, 'app')), false, '拒绝时不得写入 app');

    reject(custom, 'ARCHIVE_EXISTS', '与现有档案路径重复');
    reject(join(custom, 'nested'), 'ARCHIVE_PATH_INVALID', '落在其它档案内');
    reject(dirname(custom), 'ARCHIVE_PATH_INVALID', '包含其它档案目录');

    const notDir = join(t.dir, 'plain-file');
    writeFileSync(notDir, 'x', 'utf8');
    reject(notDir, 'ARCHIVE_EXISTS', '已存在且不是目录');

    assert.equal(existsSync(join(custom, 'nested')), false, '被拒路径不应被创建');
  } finally {
    t.cleanup();
  }
});

test('human 建档指定工作区位置（workspacePath / location 别名）全链路：落在该目录、workspace 登记/首会话/绑定/查看/编辑一致', async () => {
  const { t, store, admin, host } = setup();
  try {
    const custom = join(t.dir, 'my-drive', 'xiaoyun');
    const created = await admin.createHumanArchive(makeHuman({ workspacePath: custom }));
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    assert.equal(created.workspacePath, custom);
    assert.equal(created.path, custom);
    assert.equal(created.workspacePathSource, 'user');
    assert.equal(store.workspacePathOf(id), custom);
    assert.equal(created.confirm.ok, true);
    assert.equal(created.ready, true);

    const archive = store.get(id);
    assert.equal(archive.workspacePath, custom);
    assert.equal(archive.manifest.workspace.path, custom);
    const paths = xinyunPaths(archive.runtimeDir);
    assert.ok(existsSync(paths.deadArchivePath));
    assert.ok(existsSync(paths.manifestPath));
    assert.ok(existsSync(paths.snapshotPath));
    assert.equal(existsSync(join(t.archivesRoot, id)), false);

    assert.equal(host.calls.workspaceCreate.length, 1);
    assert.equal(host.calls.workspaceCreate[0].path, custom);
    assert.equal(host.calls.sessionCreate.length, 1);
    const ws = host.workspaces.get(created.workspaceId);
    assert.equal(ws.path, custom);
    assert.equal(created.navigation.cwd, custom);
    assert.equal(created.sessionId, host.calls.sessionCreate[0].sessionId);
    assert.equal(host.sessions.get(created.sessionId).cwd, custom);

    const list = await admin.listArchives();
    assert.equal(list.find((item) => item.id === id).workspacePath, custom);
    const detail = await admin.getArchive(id);
    assert.equal(detail.workspacePath, custom);
    assert.equal(detail.path, custom);

    // 查看/编辑按自定义路径解析
    const view = await admin.getArchiveView(id);
    assert.equal(view.basic.name, '小云');
    const edited = await admin.applyEdit(id, { draft: { prose: '新的来历' } });
    assert.equal(edited.ok, true, JSON.stringify(edited));
    assert.equal(readJson(paths.draftPath).prose, '新的来历');
    assert.equal(store.get(id).workspacePath, custom);
    assert.equal((await admin.getArchive(id)).workspacePath, custom);

    // location 别名也可用且另一个档案独立位置
    const custom2 = join(t.dir, 'my-drive', 'second');
    const second = await admin.createHumanArchive(makeHuman({ name: '小雪', location: custom2 }));
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(second.workspacePath, custom2);
    assert.equal(store.workspacePathOf(second.archiveId), custom2);
    assert.notEqual(store.workspacePathOf(id), store.workspacePathOf(second.archiveId));
    assert.equal(host.workspaces.get(second.workspaceId).path, custom2);
    assert.equal(host.sessions.get(second.sessionId).cwd, custom2);
    assert.equal(existsSync(join(custom, 'app', 'runtime', 'xinyun', 'archive-manifest.json')), true);
    assert.equal(existsSync(join(custom2, 'app', 'runtime', 'xinyun', 'archive-manifest.json')), true);

    const index = readJson(join(t.archivesRoot, 'index.json'));
    assert.equal(index.list.length, 2);
    assert.equal(index.list.find((item) => item.id === id).path, custom);
    assert.equal(index.list.find((item) => item.id === second.archiveId).path, custom2);
    // 两档案不同位置隔离：一个的编辑/文件不串到另一个
    assert.equal(readJson(xinyunPaths(store.runtimeDirOf(id)).draftPath).prose, '新的来历');
    assert.equal(readJson(xinyunPaths(store.runtimeDirOf(second.archiveId)).draftPath).prose, '她记得雨天');
    assert.equal(
      xinyunPaths(store.runtimeDirOf(id)).manifestPath.startsWith(custom),
      true,
    );
    assert.equal(
      xinyunPaths(store.runtimeDirOf(second.archiveId)).manifestPath.startsWith(custom2),
      true,
    );
  } finally {
    t.cleanup();
  }
});

test('默认位置仍可用：不给位置时落到 <archivesRoot>/<archiveId>，可完成全链路', async () => {
  const { t, store, admin, host } = setup();
  try {
    const created = await admin.createHumanArchive(makeHuman());
    assert.equal(created.ok, true, JSON.stringify(created));
    assert.equal(created.workspacePathSource, 'default');
    const expected = resolve(t.archivesRoot, created.archiveId);
    assert.equal(created.workspacePath, expected);
    assert.equal(store.workspacePathOf(created.archiveId), expected);
    assert.equal(host.workspaces.get(created.workspaceId).path, expected);
    assert.equal(existsSync(join(expected, 'app', 'runtime', 'xinyun', 'archive-manifest.json')), true);
    assert.equal(created.ready, true);
  } finally {
    t.cleanup();
  }
});

test('human 建档拒绝危险工作区位置：错误可见、不建档案/不写目录，修正后可重试成功', async () => {
  const { t, store, admin } = setup();
  try {
    const before = store.list().length;
    const relative = await admin.createHumanArchive(makeHuman({ workspacePath: 'relative/dir' }));
    assert.equal(relative.ok, false);
    assert.equal(relative.code, 'ARCHIVE_PATH_INVALID');
    assert.match(relative.message, /绝对路径/u);
    assert.equal(store.list().length, before);

    const nonEmpty = join(t.dir, 'busy');
    mkdirSync(nonEmpty, { recursive: true });
    writeFileSync(join(nonEmpty, 'existing.txt'), 'keep', 'utf8');
    const busy = await admin.createHumanArchive(makeHuman({ workspacePath: nonEmpty }));
    assert.equal(busy.ok, false);
    assert.equal(busy.code, 'ARCHIVE_EXISTS');
    assert.equal(store.list().length, before);
    assert.equal(readFileSync(join(nonEmpty, 'existing.txt'), 'utf8'), 'keep');
    assert.equal(existsSync(join(nonEmpty, 'app')), false);

    const custom = join(t.dir, 'ok-path');
    const first = await admin.createHumanArchive(makeHuman({ workspacePath: custom }));
    assert.equal(first.ok, true);
    const duplicate = await admin.createHumanArchive(makeHuman({ name: '第二个', workspacePath: custom }));
    assert.equal(duplicate.ok, false);
    assert.equal(duplicate.code, 'ARCHIVE_EXISTS');
    assert.equal(store.list().length, before + 1);

    const nested = await admin.createHumanArchive(makeHuman({ name: '第三个', workspacePath: join(custom, 'inner') }));
    assert.equal(nested.ok, false);
    assert.equal(nested.code, 'ARCHIVE_PATH_INVALID');
    assert.equal(store.list().length, before + 1);
    assert.equal(existsSync(join(custom, 'inner')), false);

    // 失败的输入不产生半成品；改用可用目录重试成功
    const retried = await admin.createHumanArchive(makeHuman({ name: '重试', workspacePath: join(t.dir, 'retry-ok') }));
    assert.equal(retried.ok, true);

    // HTTP 入口也返回可见错误且不建档案
    const http = createArchiveAdminHttp(admin);
    const httpBad = await http.dispatch({
      method: 'POST',
      path: '/xinyun/archives/human',
      body: makeHuman({ name: '坏路径', workspacePath: 'not-absolute' }),
    });
    assert.equal(httpBad.status, 400);
    assert.equal(httpBad.body.ok, false);
    assert.equal(httpBad.body.code, 'ARCHIVE_PATH_INVALID');
    assert.equal(store.list().length, before + 2);
  } finally {
    t.cleanup();
  }
});

test('删除/回收站：自定义位置档案移入 archivesRoot/.trash，跨盘（EXDEV）复制安全搬移不丢数据', async () => {
  const { t, store, admin, host } = setup();
  try {
    const custom = join(t.dir, 'external', 'to-delete');
    const created = await admin.createHumanArchive(makeHuman({ workspacePath: custom }));
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    const deadBefore = readFileSync(xinyunPaths(store.runtimeDirOf(id)).deadArchivePath, 'utf8');

    const deleted = await admin.deleteArchive(id, { confirm: true, confirmName: '小云' });
    assert.equal(deleted.ok, true, JSON.stringify(deleted));
    assert.equal(deleted.workspacePath, custom);
    assert.equal(existsSync(custom), false);
    const trashPath = join(t.archivesRoot, '.trash', id);
    assert.equal(deleted.trashPath, trashPath);
    assert.equal(existsSync(trashPath), true);
    assert.equal(readFileSync(join(trashPath, 'app', 'runtime', 'dead-archive.json'), 'utf8'), deadBefore);
    assert.equal(store.list().some((item) => item.id === id), false);
    const trash = await admin.listTrash();
    assert.equal(trash.some((item) => item.id === id && item.originalPath === custom), true);
  } finally {
    t.cleanup();
  }

  // 跨盘模拟：自定义位置在“另一块盘”，io.renameSync 对原目录抛 EXDEV
  const t2 = tempRoot('xinyun-cross-drive-');
  try {
    const store2 = makeStore(t2.archivesRoot);
    const { machine } = makeMachine(store2);
    const host2 = makeFakeHost();
    const custom = join(t2.dir, 'other-volume', 'xiaoyun');
    const realBootstrap = createArchiveAdmin({
      store: store2,
      machine,
      workspaceRegistry: host2.workspaceRegistry,
      sessionController: host2.sessionController,
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const created = await realBootstrap.createHumanArchive(makeHuman({ workspacePath: custom }));
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    const deadBefore = readFileSync(xinyunPaths(store2.runtimeDirOf(id)).deadArchivePath, 'utf8');

    const ioWrap = makeIo();
    const originalRename = ioWrap.io.renameSync;
    let exdevCount = 0;
    ioWrap.io.renameSync = (from, to) => {
      const fromNorm = resolve(from).toLowerCase();
      const customNorm = resolve(custom).toLowerCase();
      const targetTrash = resolve(join(t2.archivesRoot, '.trash', id)).toLowerCase();
      if (fromNorm === customNorm || (fromNorm === targetTrash)) {
        exdevCount += 1;
        const error = new Error('simulated cross-device link');
        error.code = 'EXDEV';
        throw error;
      }
      return originalRename(from, to);
    };
    const crossAdmin = createArchiveAdmin({
      store: store2,
      machine,
      io: ioWrap.io,
      workspaceRegistry: host2.workspaceRegistry,
      sessionController: host2.sessionController,
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const deleted = await crossAdmin.deleteArchive(id, { confirm: true, confirmName: '小云' });
    assert.equal(deleted.ok, true, JSON.stringify(deleted));
    assert.ok(exdevCount >= 1);
    assert.equal(existsSync(custom), false, '跨盘搬移后原目录应清理');
    const trashPath = join(t2.archivesRoot, '.trash', id);
    assert.equal(existsSync(trashPath), true);
    assert.equal(readFileSync(join(trashPath, 'app', 'runtime', 'dead-archive.json'), 'utf8'), deadBefore);
    assert.equal(store2.list().some((item) => item.id === id), false);
    assert.equal(basename(deleted.trashPath), id);
  } finally {
    t2.cleanup();
  }
});

test('跨盘删除失败回滚：宿主清理失败时自定义目录内容完整搬回原位', async () => {
  const t = tempRoot('xinyun-cross-drive-rollback-');
  try {
    const store = makeStore(t.archivesRoot);
    const { machine } = makeMachine(store);
    const host = makeFakeHost();
    const custom = join(t.dir, 'other-volume', 'xiaoyun');
    const bootstrap = createArchiveAdmin({
      store,
      machine,
      workspaceRegistry: host.workspaceRegistry,
      sessionController: host.sessionController,
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const created = await bootstrap.createHumanArchive(makeHuman({ workspacePath: custom }));
    assert.equal(created.ok, true, JSON.stringify(created));
    const id = created.archiveId;
    const deadBefore = readFileSync(xinyunPaths(store.runtimeDirOf(id)).deadArchivePath, 'utf8');

    const ioWrap = makeIo();
    const originalRename = ioWrap.io.renameSync;
    ioWrap.io.renameSync = (from, to) => {
      const fromNorm = resolve(from).toLowerCase();
      const customNorm = resolve(custom).toLowerCase();
      const targetTrash = resolve(join(t.archivesRoot, '.trash', id)).toLowerCase();
      const isCopyingStaging = basename(from).includes('.copying-');
      if (!isCopyingStaging && (fromNorm === customNorm || fromNorm === targetTrash)) {
        const error = new Error('simulated cross-device link');
        error.code = 'EXDEV';
        throw error;
      }
      return originalRename(from, to);
    };
    host.fail.deleteWorkspace = true;
    const rollbackAdmin = createArchiveAdmin({
      store,
      machine,
      io: ioWrap.io,
      workspaceRegistry: host.workspaceRegistry,
      sessionController: host.sessionController,
      clock: () => 1790000000,
      nowIso: () => '2026-12-15T00:00:00.000Z',
    });
    const failed = await rollbackAdmin.deleteArchive(id, { confirm: true, confirmName: '小云' });
    assert.equal(failed.ok, false);
    assert.equal(failed.code, 'DELETE_HOST_CLEANUP_FAILED');
    assert.equal(failed.rolledBack, true);
    assert.equal(existsSync(custom), true, '回滚后自定义目录应回到原位');
    assert.equal(readFileSync(join(custom, 'app', 'runtime', 'dead-archive.json'), 'utf8'), deadBefore, '数据不得丢失');
    assert.equal(existsSync(join(t.archivesRoot, '.trash', id)), false);
    assert.equal(store.list().some((item) => item.id === id), true, '索引条目保留');
  } finally {
    t.cleanup();
  }
});

test('客户端静态检查：六步向导无逐档案位置；设置页有共享工作区入口/选择目录/保存/当前路径/锁定说明', () => {
  const clientPath = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'client.js');
  const source = readFileSync(clientPath, 'utf8');

  const titlesMatch = source.match(/const STEP_TITLES = \[([^\]]*)\]/u);
  assert.ok(titlesMatch, 'client.js 应有 STEP_TITLES');
  const titles = [...titlesMatch[1].matchAll(/'([^']+)'/gu)].map((item) => item[1]);
  assert.deepEqual(titles, [
    '角色基本信息',
    '你',
    '世界设置',
    '关系位置、底色、性格',
    '外貌、习惯、初始记忆',
    '确认',
  ], 'STEP_TITLES 应为 6 步且顺序一致');
  assert.equal(titles.length, 6, '向导共 6 步');
  assert.ok(source.includes('第 ${step}/6 步'), '创建页标题应显示第 x/6 步');
  assert.equal(source.includes('/7 步'), false, '不应残留第 x/7 步');
  assert.equal(source.includes('step === 6'), false, '第 6 步确认走默认分支，步骤条件 1..5');

  assert.equal(source.includes('工作区位置'), false, '建档向导不应再出现「工作区位置」步骤/文案');
  assert.equal(source.includes('专属 workspace'), false, '文案不应再写创建专属 workspace');
  assert.equal(/\bworkspacePath\s*:/.test(source), false, '建档 payload 不应提交逐档案 workspacePath');
  // 设置页共享工作区入口（显著位置）：当前路径、输入框、选择目录、保存、锁定说明、调用 admin /workspace
  for (const keyword of [
    '共享工作区',
    '当前生效路径',
    '选择目录',
    'pickDirectory',
    '保存共享工作区',
    'DSH 不支持已有会话目录直接迁移',
    '当前不可更改',
    '已锁定',
    `${'${API_BASE}'}/workspace`,
  ]) {
    assert.ok(source.includes(keyword), `client.js 应包含共享工作区设置入口关键字：${keyword}`);
  }
  assert.match(source, /async function tryPickDirectory\(/u);
  assert.match(source, /const saveWorkspace = async \(\)/u);
  assert.match(source, /renderWorkspaceCard\(\)/u);
  assert.match(source, /canChange/u);
  assert.match(source, /disabled/u);
});
