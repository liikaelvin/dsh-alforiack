import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  ArchiveStore,
  ARCHIVE_INDEX_SCHEMA_V1,
  ARCHIVE_INDEX_SCHEMA_V2,
  ARCHIVE_MANIFEST_SCHEMA,
  xinyunPaths,
} from '../lib/archive-store.js';
import { apply } from '../index.js';
import { tempRoot, makeIo, makeStore, writeManifestFixture, readJson } from './_fixtures.mjs';

test('空档案创建：workspace/runtime/manifest/index v2 映射正确', () => {
  const t = tempRoot();
  try {
    const store = makeStore(t.archivesRoot);
    const created = store.create({ id: 'a-empty', name: '她' });
    const expectedWorkspace = resolve(t.archivesRoot, 'a-empty');
    const expectedRuntime = join(expectedWorkspace, 'app', 'runtime');
    assert.equal(created.workspacePath, expectedWorkspace);
    assert.equal(created.runtimeDir, expectedRuntime);
    assert.equal(store.workspacePathOf('a-empty'), expectedWorkspace);
    assert.equal(store.runtimeDirOf('a-empty'), expectedRuntime);

    const paths = xinyunPaths(expectedRuntime);
    assert.equal(paths.manifestPath, join(expectedRuntime, 'xinyun', 'archive-manifest.json'));
    assert.ok(existsSync(paths.manifestPath), 'manifest 应落盘');

    const manifest = store.readManifest('a-empty');
    assert.equal(manifest.schema, ARCHIVE_MANIFEST_SCHEMA);
    assert.equal(manifest.archiveId, 'a-empty');
    assert.equal(manifest.workspace.path, expectedWorkspace);
    assert.equal(manifest.presetId, 'xinyun-role');
    assert.equal(manifest.state.sealed, false);
    assert.equal(manifest.state.revision, 0);
    assert.equal(manifest.state.sealHash, null);
    assert.deepEqual(manifest.compat.fileSchemas, { snapshot: 'snapshot/1', deadArchive: 'dead-archive/v1', memory: 'memory-library/v1' });

    const index = readJson(join(t.archivesRoot, 'index.json'));
    assert.equal(index.schema, ARCHIVE_INDEX_SCHEMA_V2);
    assert.equal(index.revision, 1);
    assert.equal(index.current, null, 'M3：不再维护全局 current 档案指针');
    assert.equal(index.list.length, 1);
    assert.equal(index.list[0].id, 'a-empty');
    assert.equal(index.list[0].name, '她');
    assert.equal(index.list[0].path, expectedWorkspace);
    assert.equal(index.list[0].revision, 0);

    const got = store.get('a-empty');
    assert.equal(got.manifest.archiveId, 'a-empty');
    assert.equal(store.list().length, 1);
  } finally {
    t.cleanup();
  }
});

test('host bundle 入口最小可加载（不依赖宿主服务）', () => {
  const t = tempRoot();
  try {
    const auto = apply({}, { homedir: t.dir });
    assert.equal(auto.name, 'alforiack');
    assert.equal(auto.configured, true, '零配置安装自动使用默认档案根');
    assert.ok(auto.store instanceof ArchiveStore);
    assert.equal(resolve(auto.store.archivesRoot), resolve(t.dir, '.dsh', 'xinyun-role', 'archives-meta'));
    auto.dispose();

    const configured = apply({}, { archivesRoot: t.archivesRoot, homedir: t.dir });
    assert.equal(configured.configured, true);
    assert.ok(configured.store instanceof ArchiveStore);
    assert.equal(configured.machine.constructor.name, 'InitMachine');
  } finally {
    t.cleanup();
  }
});

test('archives/index v1 → v2 迁移：备份旧索引并补 path/revision', () => {
  const t = tempRoot();
  try {
    mkdirSync(t.archivesRoot, { recursive: true });
    writeManifestFixture(t.archivesRoot, 'a-old');
    const indexV1 = {
      schema: ARCHIVE_INDEX_SCHEMA_V1,
      current: 'a-old',
      list: [{ id: 'a-old', name: '旧档案', createdAt: '2026-12-08T00:00:00.000Z' }],
    };
    writeFileSync(join(t.archivesRoot, 'index.json'), `${JSON.stringify(indexV1, null, 2)}\n`, 'utf8');

    const store = makeStore(t.archivesRoot);
    const result = store.migrateIndexV1ToV2();
    assert.equal(result.migrated, true);
    assert.equal(result.index.schema, ARCHIVE_INDEX_SCHEMA_V2);
    assert.equal(result.index.revision, 1);
    assert.equal(result.index.current, null, 'M3：迁移后不保留全局 current 指针');
    assert.equal(result.index.list[0].path, resolve(t.archivesRoot, 'a-old'));
    assert.equal(result.index.list[0].revision, 0);

    const backup = readJson(join(t.archivesRoot, 'index.v1.bak.json'));
    assert.equal(backup.schema, ARCHIVE_INDEX_SCHEMA_V1);
    const onDisk = readJson(join(t.archivesRoot, 'index.json'));
    assert.equal(onDisk.schema, ARCHIVE_INDEX_SCHEMA_V2);

    const again = store.migrateIndexV1ToV2();
    assert.equal(again.migrated, false);
    assert.equal(store.list().length, 1);
  } finally {
    t.cleanup();
  }
});

test('损坏/缺失/不支持版本的 manifest fail-closed 报错', () => {
  const t = tempRoot();
  try {
    const store = makeStore(t.archivesRoot);
    store.create({ id: 'a-bad', name: '坏档案' });
    const paths = xinyunPaths(store.runtimeDirOf('a-bad'));

    writeFileSync(paths.manifestPath, '{not-valid-json', 'utf8');
    assert.throws(() => store.readManifest('a-bad'), (error) => error.code === 'FILE_CORRUPT' && /JSON/.test(error.message));

    const fresh = writeManifestFixture(t.archivesRoot, 'a-bad').manifest;
    assert.equal(fresh.schema, ARCHIVE_MANIFEST_SCHEMA);
    writeFileSync(paths.manifestPath, `${JSON.stringify({ ...fresh, schema: 'xinyun-archive/v9' }, null, 2)}\n`, 'utf8');
    assert.throws(() => store.readManifest('a-bad'), (error) => error.code === 'UNSUPPORTED_SCHEMA_VERSION');

    writeFileSync(paths.manifestPath, `${JSON.stringify({ ...fresh, state: { ...fresh.state, sealed: 'yes' } }, null, 2)}\n`, 'utf8');
    assert.throws(() => store.readManifest('a-bad'), (error) => error.code === 'FILE_CORRUPT');

  } finally {
    t.cleanup();
  }
});

test('缺失 manifest 报 ARCHIVE_MANIFEST_MISSING', () => {
  const t = tempRoot();
  try {
    const store = makeStore(t.archivesRoot);
    mkdirSync(store.runtimeDirOf('a-nom'), { recursive: true });
    assert.throws(() => store.readManifest('a-nom'), (error) => error.code === 'ARCHIVE_MANIFEST_MISSING');
  } finally {
    t.cleanup();
  }
});

test('原子写失败：旧 manifest 不动、.tmp 不残留', () => {
  const t = tempRoot();
  try {
    const ioWrap = makeIo();
    const store = makeStore(t.archivesRoot, { io: ioWrap.io });
    store.create({ id: 'a-atomic', name: '原子写' });
    const paths = xinyunPaths(store.runtimeDirOf('a-atomic'));
    const before = readFileSync(paths.manifestPath, 'utf8');

    ioWrap.failOnceEnding('archive-manifest.json.tmp');
    assert.throws(
      () => store.updateManifest('a-atomic', (m) => { m.engineVersion = 'changed-by-test'; }),
      (error) => error.code === 'ARCHIVE_WRITE_FAILED',
    );
    assert.equal(readFileSync(paths.manifestPath, 'utf8'), before, '旧 manifest 必须保持原样');
    assert.equal(existsSync(`${paths.manifestPath}.tmp`), false, '失败后 .tmp 应清理');

    ioWrap.clearFail();
    const updated = store.updateManifest('a-atomic', (m) => { m.engineVersion = 'changed-by-test'; });
    assert.equal(updated.verified, true);
    assert.equal(readJson(paths.manifestPath).engineVersion, 'changed-by-test');
  } finally {
    t.cleanup();
  }
});

test('单写者锁：活动锁拒绝 ARCHIVE_BUSY，释放后可取，陈锁可接管', async () => {
  const t = tempRoot();
  try {
    const store = makeStore(t.archivesRoot);
    store.create({ id: 'a-lock', name: '锁' });
    const paths = xinyunPaths(store.runtimeDirOf('a-lock'));

    const held = store.acquireArchiveLock('a-lock', { ownerSessionId: 'session-1' });
    assert.equal(existsSync(paths.archiveLockPath), true);
    assert.throws(
      () => store.acquireArchiveLock('a-lock', { ownerSessionId: 'session-2' }),
      (error) => error.code === 'ARCHIVE_BUSY' && error.retryable === true,
    );
    await assert.rejects(
      store.withArchiveLock('a-lock', { ownerSessionId: 'session-2' }, async () => 'never'),
      (error) => error.code === 'ARCHIVE_BUSY',
    );
    held.release();
    assert.equal(existsSync(paths.archiveLockPath), false);

    const held2 = store.acquireArchiveLock('a-lock', { ownerSessionId: 'session-2' });
    held2.release();

    // 陈锁：pid 已死 ⇒ 允许接管
    mkdirSync(paths.locksDir, { recursive: true });
    writeFileSync(paths.archiveLockPath, `${JSON.stringify({ ownerSessionId: 'dead', pid: 999999, acquiredAt: 1, txid: 'stale', leaseUntil: 9999999999 })}\n`, 'utf8');
    const takenOver = store.acquireArchiveLock('a-lock', { ownerSessionId: 'session-3' });
    assert.equal(takenOver.info.ownerSessionId, 'session-3');
    takenOver.release();

    // 租约过期（即使 pid 存活）⇒ 允许接管
    writeFileSync(paths.archiveLockPath, `${JSON.stringify({ ownerSessionId: 'expired', pid: process.pid, acquiredAt: 1, txid: 'expired', leaseUntil: 1 })}\n`, 'utf8');
    const takenOver2 = store.acquireArchiveLock('a-lock', { ownerSessionId: 'session-4' });
    assert.equal(takenOver2.info.ownerSessionId, 'session-4');
    takenOver2.release();
  } finally {
    t.cleanup();
  }
});
