declare module 'node:fs' {
    interface ShardStat {
        readonly size: number;
        isFile(): boolean;
    }
    function statSync(path: string): ShardStat;
    function readdirSync(path: string): readonly string[];
}
declare module 'node:path' {
    function basename(path: string): string;
}
/**
 * **UTF-8 字节数**（不引 `Buffer`：`tsconfig` 的 `types: []` 里没有 `@types/node`，
 * 同仓先例 `core/init/vault-init.ts`「不引 `Buffer`」）。
 * 分片上限按**字节**算（不是字符数）：这一格必须与落盘字节一致，否则 8 MiB 封顶不成立。
 */
export declare function utf8Bytes(text: string): number;
/** 单个分片的上限（8 MiB）。 */
export declare const SHARD_MAX_BYTES: number;
/** 迁移时旧单文件改名保留的后缀（原件备份）。 */
export declare const SHARD_LEGACY_SUFFIX = ".migrated";
/** 分片文件名（不含目录）：`steps.0001.2026-11-20.jsonl`。 */
export declare function shardFileName(baseName: string, seq: number, day: string): string;
/** epoch 秒 → UTC 日键 `YYYY-MM-DD`（**只作分片名标签**，不是日切口径 `dayKeyAt`）。 */
export declare function utcDayKey(epochSeconds: number): string;
export interface ShardEntry {
    /** 绝对/相对路径（与逻辑路径同目录）。 */
    readonly path: string;
    /** 序号（读序：越小越早）。 */
    readonly seq: number;
    /** 名字里的日期段（建片那天的 UTC 日；只是标签）。 */
    readonly day: string;
    readonly bytes: number;
}
/** 该逻辑日志的全部分片（按序号升序）。不存在 ⇒ 空数组（不抛）。 */
export declare function listShards(logicalPath: string): readonly ShardEntry[];
/** 当前（最后一个）分片；没有 ⇒ `null`。 */
export declare function currentShard(logicalPath: string): ShardEntry | null;
/** 旧单文件是否还在（迁移前／回滚后 / 从未分片）。 */
export declare function hasLegacyFile(logicalPath: string): boolean;
/**
 * **读口**：旧单文件（若在）在前 ＋ 全部分片按序号拼全。
 * 不存在任何分片也没有旧单文件 ⇒ `''`（不抛：只增日志的"还没有一行"是合法状态）。
 */
export declare function readShardedText(logicalPath: string): string;
/** 读数：分片清单（名字／序号／字节）。给报告与迁移校验用，不参与判定。 */
export declare function shardSummary(logicalPath: string): readonly {
    readonly name: string;
    readonly seq: number;
    readonly day: string;
    readonly bytes: number;
}[];
export interface AppendShardOptions {
    /** 分片上限；缺省 `SHARD_MAX_BYTES`。 */
    readonly maxBytes?: number;
    /** 建新片写的日期标签（`YYYY-MM-DD`）；缺省取 `nowEpochSeconds` 的 UTC 日。 */
    readonly day?: string;
    /** 建新片时的时刻（用于日期标签）；缺省 `0`（⇒ `1970-01-01`，不静默取墙钟：调用方必须给依据）。 */
    readonly nowEpochSeconds?: number;
}
/**
 * **追加一行**到该逻辑日志的当前分片；当前分片放不下这一行 ⇒ 先滚动到下一个分片。
 * 返回 `{ path, chars, shardSeq, rolled }`（`path` ＝ 真正写进去的那个分片；`chars` ＝ **该分片**的落盘字符数，
 * 与 `writeTextAtomic` 同口径；不再是整份日志的长度）。
 *
 * 幂等：不 append 就不建片；分片切换本身只是"选目标"，重复调用同一行仍是重复追加（append 语义，不改）。
 */
export declare function appendShardedLine(logicalPath: string, line: string, options?: AppendShardOptions): {
    readonly path: string;
    readonly chars: number;
    readonly shardSeq: number;
    readonly rolled: boolean;
    readonly shardBytes: number;
};
/**
 * **追加一段原文**（可多行，行尾由调用方保证）到当前分片；每行单独过滚动判定。
 * 给「写口一次给一段」的调用点用（`MainIo.writeText(mode='append')` 的 text 自带 `\n`）。
 */
export declare function appendShardedText(logicalPath: string, text: string, options?: AppendShardOptions): {
    readonly path: string;
    readonly chars: number;
    readonly shardSeq: number;
    readonly rolled: boolean;
    readonly shardBytes: number;
};
