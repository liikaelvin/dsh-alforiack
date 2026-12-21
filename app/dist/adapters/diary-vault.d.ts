import type { DiaryBackup } from '../ports/diary-backup.js';
/** 保险库文件名（**单一文件**、**不含日键**；`.log` 后缀落进 `.gitignore` 的既有忽略面）。 */
export declare const VAULT_FILE_NAME = "vault.log";
/** 行内信封的 schema（升级密文格式时改这里；解密脚本按它判版本）。 */
export declare const VAULT_RECORD_SCHEMA = "diary-vault/1";
/** 写失败（磁盘／权限／只读）：**真抛**，绝不降级成明文、也不静默丢记录。 */
export declare class VaultWriteError extends Error {
    readonly file: string;
    readonly cause: unknown;
    constructor(file: string, reason: string, cause: unknown);
}
/**
 * 造保险库要什么：**只要落点目录**（H62）。
 * 钥从该目录下的初始化件 `vault-init.log` 取（建档那一步写）；件缺／坏 ⇒ `append` 时具名抛
 * （`VaultNotInitializedError`）。**本件没有第二格可传**——状态文件路径已从本件整条删除。
 */
export interface DiaryVaultOptions {
    /** 落点目录（**独立于** `app/runtime/diary`；由装配侧给产品常量，本件不自定位）。 */
    readonly dir: string;
}
/** 保险库文件的绝对/相对落点（仪器与报告要「指得出是哪一份」；本件只做字符串拼接，不做判断）。 */
export declare function vaultFilePath(dir: string): string;
/**
 * 造一个只追加的日记保险库。
 * 建库**不读初始化件、不取钥**（缺件不许拖垮启动：`adapters/ui-api-wired.ts` 建桥那一句之前抛就会让四入口全红）；
 * 缺件／坏件在**真要写备份那一刻**抛并点名（`VaultNotInitializedError`，见 `adapters/vault-init-store.ts`）。
 */
export declare function createDiaryVault(options: DiaryVaultOptions): DiaryBackup;
