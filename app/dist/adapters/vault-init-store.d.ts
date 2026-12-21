import { type VaultInitRecord } from '../core/init/vault-init.js';
declare module 'node:fs' {
    function renameSync(from: string, to: string): void;
}
/** 建档那一刻写初始化件的入参（种子**必须**是已经落进状态文件的那个值）。 */
export interface VaultInitInput {
    /** 保险库落点目录（装配侧常量；本层不自定位、不拿默认目录顶）。 */
    readonly dir: string;
    /** 建档时那份状态文件（只作对账记录，运行时不读它）。 */
    readonly statePath: string;
    /** **已落盘**的世界种子（空串 ⇒ 抛；本层不抽随机、不兜底）。 */
    readonly seed: string;
    /** 建档那一刻的 epoch 秒（调用方给；本层不自造时刻）。 */
    readonly at: number;
}
/** 初始化件落定后的读数（进 `/init/confirm` 响应；也给报告当证据）。 */
export interface VaultInitReading {
    readonly initialized: true;
    /** 初始化件路径。 */
    readonly path: string;
    /** 建档时刻（epoch 秒，与件内 `at` 同一值）。 */
    readonly at: number;
    /** 种子指纹（与件内 `seedSha256` 同一值；**不是**种子原文）。 */
    readonly seedSha256: string;
    /** 钥的指纹＝`sha256_hex(keyHex)`（对 64 位十六进制文本再哈希一次，**不可逆出钥**；核验方可独立复算）。 */
    readonly keySha256: string;
    /** 钥字节数（AES-256 的算法参数：32）。 */
    readonly keyBytes: number;
    /** 件内 `keySource` 原样回显。 */
    readonly keySource: string;
}
/**
 * **建档那一步**：把「目录＋密码派生结果」落成低层初始化件，并回读逐字校验。
 * - 目录不在 ⇒ `mkdirSync(recursive)`；
 * - 写：`.tmp` → `rename` → 回读（文本与刚写的那一行**逐字相等**、且能按 schema 解析回来）；
 * - 任一步失败 ⇒ `VaultInitWriteError`（真抛；不重建、不换钥、不降级）。
 */
export declare function initializeVaultAtConfirm(input: VaultInitInput): VaultInitReading;
/**
 * **写备份那一刻取钥**：读初始化件（**每写一条取一次，不缓存**）。
 * 缺件／坏件 ⇒ `VaultNotInitializedError`（**真抛**；不回退读状态文件、不默认钥、不降级明文）。
 */
export declare function readVaultInitRecord(dir: string | undefined): VaultInitRecord;
