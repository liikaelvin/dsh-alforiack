/**
 * core/memory/index-store.ts —— 〔memory-v2 覆盖版·§1 Index〕**可变索引（纯函数，零 I/O）**
 *
 * ## 它是什么
 * 设计 `docs/memory-v2.md` §1 逐字：
 * > **不可改的只有区块内容。** 挂桩、情绪、主动标记、回忆次数、链引用都放索引／账本，按 `ref` 指回区块——
 * > 这是「合并不改变区块内容」和「只追加」的前提。
 *
 * 索引件（`app/data/memory-index.json` 指路，运行时 `app/runtime/memory-index.json`）：
 * ```jsonc
 * {
 *   "kind": "memory-index",
 *   "version": "memory-index/v1",
 *   "entries": [{
 *     "ref": "raw#2026-11-29#睡前#3",     // 指向块里的一条条目（块的 entries[].ref）
 *     "pegs": ["F01-P1"],                  // R3 挂桩（整理写；块里**没有**这个字段）
 *     "emotion": 0.62,                     // R12 情绪：增加单条目权重（排序／展示）
 *     "marks": ["like"],                   // R11 主动标记（只影响展示与遗忘）
 *     "recallCount": 2,                    // R13 回忆**次数**（旧「被想起加分」作废，次数保留供 R5）
 *     "chainRefs": [{ "blockId": "blk:…", "seg": "2026-11-29#睡前", "at": 1796000000 }]
 *   }]
 * }
 * ```
 *
 * ## 三条纪律
 * 1. **本件只动索引，不动块**：所有写函数都返回**新的索引**，签名里根本没有块（`memoryBlock`）；
 *    块哈希前后相同由 `app/scripts/check-memory-pack.mjs` 的断言证明（不是靠「我没写」这句自述）。
 * 2. **缺省即空值**：索引里没有某条 `ref` ⇒ `indexEntryOf` 给 `{pegs:[], emotion:0, marks:[], recallCount:0, chainRefs:[]}`
 *    （「没有挂桩／没过情绪／没被回忆」是事实，不是编造）；写函数只在真要记一笔时才建这条记录。
 * 3. **不兜底**：不合形状一律抛（`[memory-index]` 前缀），不修不补；同一 `ref` 出现两条 ⇒ 抛（两份真相）。
 *
 * ## I/O 在哪
 * 读写在 `app/src/adapters/memory-index-file.ts`（路径来自 `app/data/memory-index.json`）。
 * 本件不 import `node:fs`。
 */
/** 索引件的 kind（与 version 一起作双重指纹）。 */
export declare const MEMORY_INDEX_KIND = "memory-index";
/** 磁盘形状的版本号（改形状必须改它；不静默兼容旧形状）。 */
export declare const MEMORY_INDEX_VERSION = "memory-index/v1";
/** 主动标记（§1「主动标记」；R11 Like／Dislike 只影响展示与遗忘）。 */
export declare const MEMORY_INDEX_MARKS: readonly ["like", "dislike"];
/** 主动标记联合。 */
export type MemoryIndexMark = (typeof MEMORY_INDEX_MARKS)[number];
/** 一级链引用：这条 `ref` 被块 `blockId` 装着（「按 ref 指回块」的门牌号）。 */
export interface MemoryChainRef {
    /** 块 id（`blockchain.ts:blockIdOfHash` 派生；空串 ⇒ 抛）。 */
    readonly blockId: string;
    /** 块时段键（`YYYY-MM-DD` 或 `YYYY-MM-DD#时段名`）。 */
    readonly seg: string;
    /** 这一笔链引用的时刻（epoch 秒）。 */
    readonly at: number;
}
/** 一条条目的可变索引（按 `ref` 指回块里的条目）。 */
export interface MemoryIndexEntry {
    readonly ref: string;
    /** R3 挂桩：条目挂在哪些桩上（整理写；空数组＝未挂桩）。 */
    readonly pegs: readonly string[];
    /** R12 情绪：单条目权重（0..1；0＝没有情绪加成）。 */
    readonly emotion: number;
    /** R11 主动标记（like／dislike；空数组＝没打过标）。 */
    readonly marks: readonly MemoryIndexMark[];
    /** R13 回忆次数（≥0 的整数；旧「被想起加分」已作废，次数留着供信念合成）。 */
    readonly recallCount: number;
    /** 链引用（这条 ref 被哪些块装着；再记忆／合并后可以多于一条）。 */
    readonly chainRefs: readonly MemoryChainRef[];
}
/** 整份索引。 */
export interface MemoryIndex {
    readonly kind: typeof MEMORY_INDEX_KIND;
    readonly version: string;
    readonly entries: readonly MemoryIndexEntry[];
}
/** 空索引（旧文件缺失时的落点：没有可变数据＝空表，不是编造）。 */
export declare function emptyMemoryIndex(): MemoryIndex;
/** 空的一条索引（`indexEntryOf` 的缺省值）。 */
export declare function emptyMemoryIndexEntry(ref: string): MemoryIndexEntry;
/** 索引里这条 `ref` 的现值（没有 ⇒ 空值；不写盘、不改索引）。 */
export declare function indexEntryOf(index: MemoryIndex, ref: string): MemoryIndexEntry;
/** 索引里的全部条目（形状校验一次，返回冻结副本）。 */
export declare function entriesOf(index: MemoryIndex): readonly MemoryIndexEntry[];
/** R3 挂桩：把 `peg` 记到 `ref` 上（已在 ⇒ 原样一条，不重复）。 */
export declare function withPegOf(index: MemoryIndex, ref: string, peg: string): MemoryIndex;
/** R12 情绪：设这条 `ref` 的情绪权重（0..1；越界 ⇒ 抛，不夹取）。 */
export declare function withEmotionOf(index: MemoryIndex, ref: string, emotion: number): MemoryIndex;
/** R11 主动标记：给这条 `ref` 加一个标记（已在 ⇒ 原样一条）。 */
export declare function withMarkOf(index: MemoryIndex, ref: string, mark: MemoryIndexMark): MemoryIndex;
/** R13 回忆：**次数＋1**（只记次数，不加分；加分口径已作废）。 */
export declare function withRecallHitOf(index: MemoryIndex, ref: string): MemoryIndex;
/** 链引用：记下这条 `ref` 被哪一块装着（同一块 id 不重复记）。 */
export declare function withChainRefOf(index: MemoryIndex, ref: string, chainRef: MemoryChainRef): MemoryIndex;
/** 一条链引用的形状校验（返回冻结副本）。 */
export declare function chainRefOf(raw: MemoryChainRef): MemoryChainRef;
/** **索引 → 磁盘形状**（纯函数）：字段逐项抄，不排序、不去重、不补默认值。 */
export declare function memoryIndexToDiskShape(index: MemoryIndex): MemoryIndex;
/**
 * **磁盘形状 → 索引**（纯函数；校验只抛不修）。
 * `kind` 不符／版本不符／字段缺 ⇒ 抛，并在消息里给恢复建议（**不清空、不覆盖原文件**）。
 */
export declare function fromMemoryIndexDiskShape(raw: unknown, source?: string): MemoryIndex;
/** 索引里挂过桩的条目数（读数用；不是判定）。 */
export declare function peggedCountOf(index: MemoryIndex): number;
/** 索引里被回忆过的条目数（读数用）。 */
export declare function recalledCountOf(index: MemoryIndex): number;
/** 索引总条数（读数用）。 */
export declare function entryCountOf(index: MemoryIndex): number;
/** 索引里有没有这条 ref（导出给自检用；内部实现是 `hasEntryOf`）。 */
export declare function hasEntry(index: MemoryIndex, ref: string): boolean;
