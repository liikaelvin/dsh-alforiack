/** 初始化件的 schema 版本（升格式时改这里；读侧按它判版本，不符即抛）。 */
export declare const VAULT_INIT_SCHEMA = "diary-vault/init/1";
/** 初始化件的文件名（`.log` 后缀＝沿用 `.gitignore` 只忽略 `*.log` 的既有忽略面；件内有钥，不得可提交）。 */
export declare const VAULT_INIT_FILE_NAME = "vault-init.log";
/** 钥来源的写法（对账用：说明这把钥是哪条式子派生的，不是同一个数的另一种记法）。 */
export declare const VAULT_KEY_SOURCE = "world.seed/reverse/sha256";
/** sha256 的十六进制位数（**算法参数**：256 bit ⇒ 64 hex；不是本件自定的阈值）。 */
export declare const VAULT_HEX_CHARS = 64;
/** 一条初始化件（形状即落盘形状；键序不影响判定）。 */
export interface VaultInitRecord {
    readonly schema: string;
    /** 建档那一刻的 epoch 秒。 */
    readonly at: number;
    readonly keySource: string;
    /** **钥匙本身**（32 字节的 64 hex）。 */
    readonly keyHex: string;
    /** 种子的 sha256 指纹（对账用；不参与派生、不是种子原文）。 */
    readonly seedSha256: string;
    /** 建档时那份状态文件（**只作对账记录**：运行时不读它）。 */
    readonly statePath: string;
}
/**
 * **缺初始化件 / 初始化件坏了**：具名抛，点名文件与「先完成建档」。
 *
 * ⚠️ 这与被所有者作废的「缺**钥文件**即抛」不是同一件事：作废的是「调用方给的钥文件不在／格式不对 ⇒ 抛」
 * （那条路仓内已整条删除，无 env、无钥文件参数）；这里缺的是**软件建档那一步没跑过**。
 */
export declare class VaultNotInitializedError extends Error {
    /** 保险库落点目录（没给就是 `null`，不虚假填一个路径）。 */
    readonly dir: string | null;
    /** 初始化件路径（由 `dir` 推出；`dir` 没给就是 `null`）。 */
    readonly file: string | null;
    /** 具名原因（缺件／坏 JSON／schema 不符／字段非法／钥长度不对）。 */
    readonly reason: string;
    constructor(dir: string | null, file: string | null, reason: string);
}
/** 初始化件**写失败**（权限／只读／回读不一致）：真抛，绝不「重建一个顶上」（那等于换钥）。 */
export declare class VaultInitWriteError extends Error {
    readonly file: string;
    readonly cause: unknown;
    constructor(file: string, reason: string, cause: unknown);
}
/** 保险库初始化件的落点（只做字符串拼接，不做判断；与 `diary-vault.ts:vaultFilePath` 同一形）。 */
export declare function vaultInitPath(dir: string): string;
/** 十六进制 → 字节（不引 `Buffer`：`tsconfig` 的 `types: []` 里没有 `@types/node`）。 */
export declare function bytesOfVaultKeyHex(hex: string): Uint8Array;
/** 文本的 sha256 十六进制（对账指纹用；只用于**指纹**，不用它派生）。 */
export declare function sha256HexOfText(text: string): string;
/**
 * **世界种子 ⇒ 保险库密钥的十六进制**（仓内**唯一**派生点；导出只为让仪器／核验方能按同一式独立复算）。
 * 式子（冻结）：`keyHex = sha256_hex( [...seed].reverse().join('') )`（按**码点**倒序，utf8）。
 */
export declare function deriveVaultKeyHexFromSeed(seed: string): string;
/** 同上的字节形（AES-256 要 32 字节；`bytesOfVaultKeyHex` 与 `toString('hex')` 互为逆）。 */
export declare function deriveVaultKeyFromSeed(seed: string): Uint8Array;
/**
 * 造一条初始化件（**不落盘**；落盘在 `adapters/vault-init-store.ts`）。
 * - 种子空／全空白 ⇒ 抛（没有种子就没有钥，**不抽随机、不兜底**）；
 * - `at` 必须是有限数（建档那一刻的 epoch 秒由调用方给，本件不自造时刻）。
 */
export declare function buildVaultInitRecord(input: {
    readonly seed: string;
    readonly statePath: string;
    readonly at: number;
}): VaultInitRecord;
/** 一行初始化件文本（落盘/回读比对用的**唯一**写法：`JSON.stringify` ＋ 行尾 `\n`）。 */
export declare function vaultInitRecordLine(record: VaultInitRecord): string;
/**
 * 读回一条初始化件文本（**坏件必抛**，不猜、不修、不重建）。
 * 判定逐条：JSON 可解析 → 是对象 → `schema` 逐字相符 → `keyHex` 是 64 位小写 hex → `seedSha256` 同 →
 * `at` 是有限数 → `statePath` 是非空串。
 */
export declare function parseVaultInitRecord(raw: string, file: string | null, dir?: string | null): VaultInitRecord;
