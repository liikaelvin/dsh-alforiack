import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';

import { RollbackStore, defaultRollbackRoot } from '../index.js';
import { ROLLBACK_SCHEMA } from '../lib/rollback-store.js';
import { tempRoot } from './_fixtures.mjs';

const ARCHIVE = 'a-rollback-test';

function makeRuntime(t) {
  const runtimeDir = join(t.dir, 'archives', ARCHIVE, 'app', 'runtime');
  mkdirSync(join(runtimeDir, 'xinyun', 'locks'), { recursive: true });
  writeFileSync(join(runtimeDir, 'snapshot.json'), JSON.stringify({ schema: 'snapshot/1', turn: 1, name: '原名字' }));
  writeFileSync(join(runtimeDir, 'cognition.json'), JSON.stringify({ entries: [{ id: 'cog-1', text: '她记得你说过喜欢雨' }] }));
  writeFileSync(join(runtimeDir, 'memory.json'), JSON.stringify({ schema: 'memory/1', items: [{ id: 'm1', text: '雨' }] }));
  return runtimeDir;
}

test('默认回滚根在 archivesRoot 之外（不是档案工作区）', () => {
  const archivesRoot = tempRoot('rb-root-').archivesRoot;
  const rb = defaultRollbackRoot(archivesRoot);
  assert.equal(rb, join(dirname(archivesRoot), '.xinyun-rollbacks'));
  assert.equal(rb.startsWith(archivesRoot), false, '回滚根不得在 archivesRoot 内');
});

test('save 生成不可变回滚点，且落在档案目录之外', () => {
  const t = tempRoot('rb-save-');
  const runtimeDir = makeRuntime(t);
  const rbRoot = join(t.dir, '.xinyun-rollbacks');
  const store = new RollbackStore({ rollbackRoot: rbRoot, nowIso: () => '2026-12-17T00:00:00.000Z' });

  const snap = store.save({ archiveId: ARCHIVE, runtimeDir, turn: 1 });
  assert.equal(snap.turn, 1);
  assert.equal(snap.archiveId, ARCHIVE);
  assert.ok(snap.files >= 3, '至少记下 snapshot/cognition/memory');

  const savedPath = resolve(rbRoot, ARCHIVE, snap.id + '.json');
  assert.equal(existsSync(savedPath), true, '快照必须落盘');
  assert.equal(savedPath.startsWith(resolve(runtimeDir)), false, '快照不得写进档案目录');

  const doc = JSON.parse(readFileSync(savedPath, 'utf8'));
  assert.equal(doc.schema, ROLLBACK_SCHEMA);
  const cog = doc.files.find((f) => f.name === 'cognition');
  assert.equal(cog.content.entries[0].text, '她记得你说过喜欢雨');
  assert.ok(cog.hash, '每个文件都记 canonical 哈希');
  assert.equal(existsSync(savedPath + '.tmp'), false, '不得残留 .tmp');
});

test('restore 能救回被误改/误删的档案文件', () => {
  const t = tempRoot('rb-restore-');
  const runtimeDir = makeRuntime(t);
  const cogFile = join(runtimeDir, 'cognition.json');
  const store = new RollbackStore({ rollbackRoot: join(t.dir, '.xinyun-rollbacks') });
  const snap = store.save({ archiveId: ARCHIVE, runtimeDir, turn: 1 });

  // 模拟 AI 昏头：把认知改了、把记忆删了。
  writeFileSync(cogFile, JSON.stringify({ entries: [{ id: 'cog-1', text: '被误改的乱码' }] }));
  const memFile = join(runtimeDir, 'memory.json');
  rmSync(memFile);

  const result = store.restore({ archiveId: ARCHIVE, id: snap.id });
  assert.ok(result.restored.includes('cognition'));
  assert.ok(result.restored.includes('memory'));

  const cog = JSON.parse(readFileSync(cogFile, 'utf8'));
  assert.equal(cog.entries[0].text, '她记得你说过喜欢雨', '认知必须还原');
  assert.equal(existsSync(memFile), true, '被删的记忆必须重建');
  assert.equal(existsSync(cogFile + '.tmp'), false, '恢复不得残留 .tmp');
});

test('快照被外部篡改时 restore fail-closed，拒绝写回', () => {
  const t = tempRoot('rb-tamper-');
  const runtimeDir = makeRuntime(t);
  const rbRoot = join(t.dir, '.xinyun-rollbacks');
  const store = new RollbackStore({ rollbackRoot: rbRoot });
  const snap = store.save({ archiveId: ARCHIVE, runtimeDir, turn: 1 });

  // 篡改快照里 cognition 的 content，但 hash 还是旧的。
  const snapPath = join(rbRoot, ARCHIVE, snap.id + '.json');
  const doc = JSON.parse(readFileSync(snapPath, 'utf8'));
  doc.files.find((f) => f.name === 'cognition').content.entries[0].text = '投毒内容';
  writeFileSync(snapPath, JSON.stringify(doc));

  assert.throws(
    () => store.restore({ archiveId: ARCHIVE, id: snap.id }),
    (error) => error.code === 'ROLLBACK_CORRUPT' && error.retryable === false,
    '哈希不符必须拒绝恢复（fail-closed）',
  );
  const cog = JSON.parse(readFileSync(join(runtimeDir, 'cognition.json'), 'utf8'));
  assert.equal(cog.entries[0].text, '她记得你说过喜欢雨', '拒绝恢复时不得写任何文件');
});

test('保存多份时只保留最近 keep 份', () => {
  const t = tempRoot('rb-keep-');
  const runtimeDir = makeRuntime(t);
  const rbRoot = join(t.dir, '.xinyun-rollbacks');
  const store = new RollbackStore({ rollbackRoot: rbRoot, keep: 3 });
  for (let turn = 1; turn <= 5; turn += 1) {
    store.save({ archiveId: ARCHIVE, runtimeDir, turn });
  }
  const files = readdirSync(join(rbRoot, ARCHIVE)).filter((n) => n.endsWith('.json')).sort();
  assert.equal(files.length, 3, '只保留最近 3 份');
  assert.ok(files[0].includes('turn3') && files[2].includes('turn5'), '保留的应是最近的 3/4/5');
});
