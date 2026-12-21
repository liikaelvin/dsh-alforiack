/**
 * lib/diary-vault.js —— 日记加密保险库薄适配（建档初始化 + 自动日记写前备份）
 *
 * 复用已编译原实现（不复制密码算法）：
 *  - `app/dist/adapters/vault-init-store.js`：`initializeVaultAtConfirm` / `readVaultInitRecord`
 *  - `app/dist/adapters/diary-vault.js`：`createDiaryVault({dir}).append(record)`
 *  - `app/dist/core/init/vault-init.js`：密钥派生式（唯一实现）
 *  - `app/dist/core/memory/diary-write.js`：`backup:{port,at}` 先 append 再写活体
 *
 * 落点显式：`<runtimeDir>/.vault`（原 `PRODUCT_VAULT_DIR = app/runtime/.vault`）。
 * - 初始化件 `vault.log` 的密钥只落盘在 `vault-init.log`，本模块不缓存、不打印、不返回 keyHex；
 * - 保险库只有 append，没有解密/读回；
 * - 缺种子/坏初始化件 fail-visible（不造默认密钥、不降级明文）。
 */
import './compiled-data-paths.js';

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { readJsonFile, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';

export const VAULT_DIR_NAME = '.vault';
export const VAULT_INIT_FILE = 'vault-init.log';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');

/** 档案保险库目录（显式 runtimeDir；不依赖 cwd）。 */
export function vaultDirOf(runtimeDir) {
  const root = textOf(runtimeDir);
  if (root === '') {
    throw new XinyunError('ARCHIVE_PATH_INVALID', '日记保险库需要显式 runtimeDir（不允许依赖 cwd）', {
      stage: 'diary-vault', retryable: false,
    });
  }
  return join(root, VAULT_DIR_NAME);
}

/** 只读状态（不返回 keyHex、不读密文正文）。 */
export function vaultStatus(runtimeDir) {
  let dir;
  try {
    dir = vaultDirOf(runtimeDir);
  } catch (error) {
    return { ok: false, dir: null, file: null, initialized: false, error: messageOf(error) };
  }
  const file = join(dir, VAULT_INIT_FILE);
  if (!existsSync(file)) {
    return { ok: true, dir, file, initialized: false, error: null };
  }
  try {
    const store = loadSync('../../../app/dist/adapters/vault-init-store.js');
    const record = store.readVaultInitRecord(dir);
    // 只暴露对账用的非敏感字段；keyHex/seed 原文一律不出本模块。
    return {
      ok: true,
      dir,
      file,
      initialized: true,
      error: null,
      at: record.at,
      keySource: record.keySource,
    };
  } catch (error) {
    return { ok: false, dir, file, initialized: false, error: messageOf(error), code: error?.code ?? 'VAULT_INIT_CORRUPT' };
  }
}

/**
 * 确保档案保险库初始化（幂等）：
 *  - `vault-init.log` 已存在且合法 ⇒ 保留（零写入）；
 *  - 缺失 ⇒ 调用 compiled `initializeVaultAtConfirm({dir,seed,statePath,at})`；
 *  - 种子空/时刻非法/坏件 ⇒ 抛（不造密钥、不覆盖坏件）。
 * @returns {{ok:true, created:boolean, dir:string, file:string, at:number|null}}
 */
export function ensureVaultInitialized({ runtimeDir, seed, statePath, at } = {}) {
  const dir = vaultDirOf(runtimeDir);
  const file = join(dir, VAULT_INIT_FILE);
  const store = loadSync('../../../app/dist/adapters/vault-init-store.js');
  if (existsSync(file)) {
    // 已存在：必须能读回；坏件不重建（重建等于换钥）。
    const record = store.readVaultInitRecord(dir);
    return { ok: true, created: false, dir, file, at: record.at };
  }
  const seedText = textOf(seed);
  if (seedText === '') {
    throw new XinyunError('VAULT_SEED_MISSING', '初始化日记保险库缺世界种子（snapshot.world.seed 为空；不造默认密钥）', {
      stage: 'diary-vault', retryable: false, detail: { dir },
    });
  }
  const statePathText = textOf(statePath);
  if (statePathText === '') {
    throw new XinyunError('VAULT_STATE_PATH_MISSING', '初始化日记保险库缺 statePath（建档快照路径；仅作对账记录）', {
      stage: 'diary-vault', retryable: false,
    });
  }
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) {
    throw new XinyunError('VAULT_AT_INVALID', `初始化日记保险库缺合法时刻（at=${String(at)}）`, {
      stage: 'diary-vault', retryable: false,
    });
  }
  try {
    store.initializeVaultAtConfirm({ dir, seed: seedText, statePath: statePathText, at: Math.floor(at) });
  } catch (error) {
    throw new XinyunError('VAULT_INIT_FAILED', `日记保险库初始化失败：${messageOf(error)}`, {
      stage: 'diary-vault', retryable: false, detail: { dir }, cause: error,
    });
  }
  return { ok: true, created: true, dir, file, at: Math.floor(at) };
}

/** 从档案快照补初始化（旧档案回填/自动日记兜底）：只读 snapshot.json 的 world.seed 与 at。 */
export function ensureVaultFromSnapshot({ runtimeDir, snapshotPath, nowSeconds, io = NODE_IO } = {}) {
  const root = textOf(runtimeDir);
  if (root === '') throw new XinyunError('ARCHIVE_PATH_INVALID', 'ensureVaultFromSnapshot 需要显式 runtimeDir', { stage: 'diary-vault', retryable: false });
  const file = textOf(snapshotPath) || join(root, 'snapshot.json');
  let raw;
  try {
    raw = readJsonFile(file, io);
  } catch (error) {
    throw new XinyunError('SNAPSHOT_READ_FAILED', `读取档案断面失败（${file}）：${messageOf(error)}`, {
      stage: 'diary-vault', retryable: false, cause: error,
    });
  }
  if (raw === null) {
    throw new XinyunError('SNAPSHOT_MISSING', `初始化日记保险库缺档案断面（${file}）`, { stage: 'diary-vault', retryable: false });
  }
  if (!isRecord(raw)) {
    throw new XinyunError('FILE_CORRUPT', `档案断面不是 JSON 对象（${file}）`, { stage: 'diary-vault', retryable: false });
  }
  const world = isRecord(raw.world) ? raw.world : {};
  const at = Number.isFinite(raw.at) ? raw.at : nowSeconds;
  return ensureVaultInitialized({ runtimeDir: root, seed: world.seed, statePath: file, at });
}

/**
 * 自动日记使用的备份端口（`writeDiary` 的 `backup` 形状）：{ port, at }。
 * 缺 vault-init 时不在此时悄悄重建——由 append 抛 VaultNotInitializedError（调用方先 ensureVaultFromSnapshot）。
 */
export function diaryBackupOf({ runtimeDir, at } = {}) {
  const dir = vaultDirOf(runtimeDir);
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) {
    throw new XinyunError('VAULT_AT_INVALID', `日记备份缺合法事件时刻（at=${String(at)}）`, { stage: 'diary-vault', retryable: false });
  }
  const vault = loadSync('../../../app/dist/adapters/diary-vault.js');
  return { port: vault.createDiaryVault({ dir }), at: Math.floor(at) };
}

export default {
  VAULT_DIR_NAME,
  VAULT_INIT_FILE,
  vaultDirOf,
  vaultStatus,
  ensureVaultInitialized,
  ensureVaultFromSnapshot,
  diaryBackupOf,
};
