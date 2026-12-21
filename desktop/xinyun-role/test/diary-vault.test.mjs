import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  diaryBackupOf,
  ensureVaultFromSnapshot,
  ensureVaultInitialized,
  vaultDirOf,
  vaultStatus,
} from '../lib/diary-vault.js';

function tempArchive(name, seed = 'vault-test-seed') {
  const root = mkdtempSync(join(tmpdir(), 'xinyun-vault-'));
  const runtimeDir = join(root, 'app', 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  const snapshotPath = join(runtimeDir, 'snapshot.json');
  writeFileSync(snapshotPath, JSON.stringify({
    schema: 'snapshot/1',
    at: 1797500000,
    turn: 0,
    world: { seed, seedSource: 'given' },
    character: {},
  }), 'utf8');
  return { root, runtimeDir, snapshotPath };
}

test('日记保险库：快照种子初始化 vault-init.log，幂等零写入；可创建只追加备份端口', () => {
  const t = tempArchive('init');
  try {
    const first = ensureVaultFromSnapshot({ runtimeDir: t.runtimeDir, snapshotPath: t.snapshotPath, nowSeconds: 1797500000 });
    assert.equal(first.ok, true);
    assert.equal(first.created, true);
    const initFile = join(vaultDirOf(t.runtimeDir), 'vault-init.log');
    assert.equal(existsSync(initFile), true);
    const before = readFileSync(initFile, 'utf8');
    const status = vaultStatus(t.runtimeDir);
    assert.equal(status.ok, true);
    assert.equal(status.initialized, true);
    assert.equal(Object.prototype.hasOwnProperty.call(status, 'keyHex'), false, '只读状态不得泄漏密钥');
    const second = ensureVaultFromSnapshot({ runtimeDir: t.runtimeDir, snapshotPath: t.snapshotPath, nowSeconds: 1797500100 });
    assert.equal(second.created, false);
    assert.equal(readFileSync(initFile, 'utf8'), before, '已有合法初始化件零写入');
    const backup = diaryBackupOf({ runtimeDir: t.runtimeDir, at: 1797500200 });
    assert.equal(typeof backup.port.append, 'function');
    assert.equal(backup.at, 1797500200);
  } finally {
    rmSync(t.root, { recursive: true, force: true });
  }
});

test('日记保险库：缺种子 fail-visible 不造密钥/不落盘；坏初始化件不重建', () => {
  const t = tempArchive('missing', '');
  try {
    assert.throws(
      () => ensureVaultFromSnapshot({ runtimeDir: t.runtimeDir, snapshotPath: t.snapshotPath, nowSeconds: 1797500000 }),
      (error) => error?.code === 'VAULT_SEED_MISSING',
    );
    assert.equal(existsSync(join(vaultDirOf(t.runtimeDir), 'vault-init.log')), false);
    const dir = vaultDirOf(t.runtimeDir);
    mkdirSync(dir, { recursive: true });
    const badFile = join(dir, 'vault-init.log');
    writeFileSync(badFile, 'not-json', 'utf8');
    assert.throws(() => ensureVaultInitialized({ runtimeDir: t.runtimeDir, seed: 'x', statePath: t.snapshotPath, at: 1797500000 }));
    assert.equal(readFileSync(badFile, 'utf8'), 'not-json', '坏初始化件不被覆盖（覆盖等于换钥）');
  } finally {
    rmSync(t.root, { recursive: true, force: true });
  }
});
