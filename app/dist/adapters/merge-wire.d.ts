/**
 * adapters/merge-wire.ts —— 〔memory-v2 覆盖版·R16〕**合并的接线口：周期收尾 ⇒ 读块链 ⇒ 合出新区块 ⇒ 落盘**
 *
 * ## 它是什么
 * `core/memory/merge.ts:mergeBlocks` 是纯函数（选源块 → 按 `at` 拼接 → `appendBlock`）；本件是它的**唯一 I/O 编排**：
 * ```
 * ① 读库（adapters/topic-store-file.ts:readTopicStore）—— 块链就在 store.blocks
 * ② 合并（core/memory/merge.ts:mergeBlocks）—— 只往链尾追加，原块一个字不动
 * ③ 落盘（adapters/topic-store-file.ts:writeTopicStore）—— 原子写 ＋ 回读逐字校验
 * ④ 回读读数：新块 hash 与写进去的相同；原块 hash 一个都没变
 * ```
 *
 * ## 纪律
 * - **不重复合并**：这一粗时段已经有块 ⇒ 不写盘（`reason:'already-merged'`）；没有可合的源块 ⇒ 不写盘（`reason:'empty'`）；
 * - **原块一字不改**：写盘前后逐块比对 `hash`，读数里给 `sourcesUnchanged`（不是靠本件自述）；
 * - **不在本件加判定**：读哪一天／哪一周由调用方在周期收尾时定（`level`＋可选 `seg`／`blockIds`）；
 *   本件不读钟、不读输入行。
 */
import { type MergeOptions, type MergeReading } from '../core/memory/merge.js';
import { type MemoryBlockLevel } from '../core/memory/blockchain.js';
import type { TopicStoreWrite } from './topic-store-file.js';
/** 周期合并的入参。 */
export interface MergePeriodInput extends MergeOptions {
    /** 目标层级（`天／周／月／年`；§4 周期表）。 */
    readonly level: MemoryBlockLevel;
    /** 库落点（缺省 `app/runtime/topic-store.json`）。 */
    readonly storeFile?: string;
}
/** 周期合并的读数。 */
export interface MergePeriodReading {
    /** 目标层级。 */
    readonly level: MemoryBlockLevel;
    /** 源层级。 */
    readonly sourceLevel: MemoryBlockLevel;
    /** 目标粗时段键。 */
    readonly seg: string;
    /** 合并的读数本体（源块 id／条目数／新链／新块／原因）。 */
    readonly merged: MergeReading;
    /** 库文件。 */
    readonly storeFile: string;
    /** 落盘读数（没合并 ⇒ null）。 */
    readonly written: TopicStoreWrite | null;
    /** 写后回读：块链与新链逐字相同（没合并 ⇒ null）。 */
    readonly readBackEquals: boolean | null;
    /** 写后回读：新块 hash 与新链上的相同（没合并 ⇒ null）。 */
    readonly blockHashUnchanged: boolean | null;
    /** 写后回读：被吃掉的源块 hash 一个都没变（「原块一字不改」的现场读数；没合并 ⇒ null）。 */
    readonly sourcesUnchanged: boolean | null;
    /** 人读的一句话（没合并时说明原因）。 */
    readonly note: string;
}
/**
 * **周期收尾合并**（R16）：读库 → 合出新区块 → 落盘 → 回读核对。
 *
 * 不抛「没有可合的块」这类正常情况（返回 `reason:'empty'`／`'already-merged'`，不写盘）；
 * 形状／链序／版本错一律抛（不兜底）。
 */
export declare function mergePeriod(input: MergePeriodInput): MergePeriodReading;
/** 上一周期（日／周／月／年）的日期键；`now` 用逻辑日（`daypartKeyOf`，Asia/Shanghai 05:00 起算）。 */
export declare function previousPeriodSegOf(nowSeconds: number, level: MemoryBlockLevel): string;
/** 某一层级这一拍合出来的汇总（读数；不逐个列块）。 */
export interface MergeLevelSummary {
    readonly level: MemoryBlockLevel;
    /** 这一层这一拍合出的块数（补账可能 >1）。 */
    readonly mergedBlocks: number;
    /** 合进去的条目数合计。 */
    readonly entries: number;
    /** 停下来时的原因（`already-merged`／`empty`；合到没得合为止）。 */
    readonly reasons: readonly string[];
}
/** 一次「周期收尾合并」的总读数（四个层级各一条汇总）。 */
export interface MergePreviousPeriodsReading {
    readonly now: number;
    /** 这一拍合出的块数合计。 */
    readonly merged: number;
    readonly levels: readonly MergeLevelSummary[];
}
/**
 * **周期收尾：把上一日／上一周／上一月／上一年的块合掉**（R16）。
 *
 * **补账**：每层不只看「正好一个上一周期」，而是**反复合到没得合**——进程停过几天／几周，
 * 回来第一次收尾时会把断档里所有未合的源块逐组补成粗块（`mergeBlocks` 省略 `seg` ⇒ 取链尾源块的粗键）。
 * 每层最多 1000 组（防呆）；没有源块／已经合过 ⇒ 该层不写盘（`reasons` 如实）。
 * 只在「时段收尾」那拍调用（`turn.post`），不读输入行。
 */
export declare function mergePreviousPeriods(input: {
    readonly now: number;
    readonly storeFile?: string;
}): MergePreviousPeriodsReading;
