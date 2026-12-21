/**
 * core/subconscious/touch-index.ts —— 触点**倒排索引**（内存态派生结构·不落盘·不进 schema·零魔数）
 *
 * ## 要解决的事（H153）
 * `matchTouchpoints`（`touch.ts`）原本对**每个点**跑一遍「整条 `indexOf` ∪ `longestCommonFragment`（DP）」；
 * 覆盖口径（`merge.ts:touchpointCoverage`）又是「每个点 × 每条细节」⇒ 真库 77 点 × 206 细节 ＝ **15862 次**
 * `matchTouchpoints`，合并判定再对同层点对两两试。本件把「按说法找点」从**全库扫**换成**先查倒排表取候选**，
 * 候选之外的点**一次判据都不跑**。
 *
 * ## 键口径（**等价，不是放宽**；正确性支点，逐条可复算）
 * `touch.ts:matchFragmentOf` 的两支判据：
 *   a. 整条命中：`text.indexOf(s) >= 0`；
 *   b. 公共片段：`longestCommonFragment(text, s)` 的长度 ≥ `gramChars`（n）。
 * 对一条触点串 `s`：
 * - `len(s) >= n` ⇒ 记 **s 的全部 n-gram**。理由：a 支成立 ⇒ `s` 逐字出现在 `text` 里 ⇒ `s` 的每个 n-gram
 *   都是 `text` 的 n-gram；b 支成立 ⇒ 长度 ≥ n 的公共片段**必含**一个公共 n-gram。两支都意味着
 *   「`text` 的 n-gram 集 ∩ `s` 的 n-gram 集 ≠ ∅」⇒ 该点必进候选。
 * - `len(s) < n` ⇒ 进**短串列**（按 `text.includes(s)` 判；`longestCommonFragment` 对 `len < n` 恒返回 `null`，
 *   故短串只有 a 支）。
 * ⇒ **候选集 ⊇ 精确命中集**；再由 `touch.ts` 的**原判据**精确判定 ⇒ 命中结果逐字不变（候选只减少「白跑的判据」）。
 *
 * ## 维护方式（为什么不「在写点/删点时插钩子」）
 * `Store` 全冻结、每次改动产出新对象（`point.ts:growPoints`、`merge.ts:mergeOptimize`、`prune.ts`、
 * `layers.ts:absorbSentencePoint`）⇒ 索引挂在**对象身份**上（`WeakMap`）：写出新对象＝天然换一份索引，
 * 旧索引随旧对象回收。**「删点后不得留悬空键」由构造保证**（新对象没有旧点的键），但仍由
 * `app/scripts/h153-touch-index.mjs` 的负控制**真跑**一遍（不以「结构上不可能」代替读数）。
 * 先例：`merge.ts:storeIndexes`（H151）、`layers.ts` 的 `sentenceTouchIndex`。
 *
 * ## 纪律
 * - 只读派生：不改 `Store`／不改点、不写盘、不进 `model.ts` 结构与 `assertStore` 白名单。
 * - `n` 不在这里拍：由调用方（`touch.ts`）传 `MIN_LITERAL_FRAGMENT_CHARS`，本件**没有**自己的阈值常量。
 * - 顺序可复现：所有 id／位置列表都按**入参出现序**追加；候选位置返回**升序**（＝`Store.details` 出现序）。
 */
import type { TouchSource } from './touch.js';
/** 一段文本的全部连续 `gramChars` 字片段（不足 `gramChars` 字 ⇒ 空数组）。 */
export declare function touchGramsOf(text: string, gramChars: number): readonly string[];
/**
 * 点侧倒排表：`n-gram → 点 id` ＋ `短串 → 点 id`。
 * 两张表都按「入参点出现序」记 id；查询时用 `candidatePointIdsOf`。
 */
export interface TouchPointIndex {
    /** 取自调用方的 `MIN_LITERAL_FRAGMENT_CHARS`（本件不拍数）。 */
    readonly gramChars: number;
    /** n-gram → 含这条 n-gram 的点的 id。 */
    readonly grams: ReadonlyMap<string, readonly string[]>;
    /** 短于 `gramChars` 字的触点串 → 该点的 id（判据＝整条被 `text` 包含）。 */
    readonly shorts: ReadonlyMap<string, readonly string[]>;
    /** 建表读到的点条数（读数，供核验方对账）。 */
    readonly sourceCount: number;
    /** 建表读到的触点串条数（读数）。 */
    readonly sayingCount: number;
}
/** 建一张点侧倒排表（**无缓存**；给「重建 vs 缓存」的比对用）。 */
export declare function buildTouchPointIndex(points: readonly TouchSource[], gramChars: number): TouchPointIndex;
/**
 * 取（或建）点数组的倒排表。同一数组对象只建一次。
 *
 * **调用前提**：同一个数组对象**不得原地改**（原地改 ⇒ 缓存表与内容不符）。仓内调用点要么传冻结的
 * `Store.points`，要么传每次新建的数组（`point.ts` 的 `candidatePoints`、`recall.ts` 的分层数组、
 * `layers.ts:touchpointsIntersect` 的 `sources`）⇒ 不会命中这个前提。
 */
export declare function touchPointIndexOf(points: readonly TouchSource[], gramChars: number): TouchPointIndex;
/**
 * **`text` 的候选点 id 集**（精确命中集的**超集**；口径见文件头）。
 * 返回的集合只用于「要不要对这个点跑原判据」，不参与排序 —— 命中顺序仍由 `touch.ts` 的比较器全序决定。
 */
export declare function candidatePointIdsOf(index: TouchPointIndex, text: string): ReadonlySet<string>;
/** 细节侧倒排表读到的**最小形状**（只读 `text`，不读 id／其它字段）。 */
export interface TouchTextSource {
    readonly text: string;
}
/**
 * 细节侧倒排表：`n-gram → 细节位置` ＋ `单字 → 细节位置`。
 * 位置＝该细节在传入数组里的下标（＝`Store.details` 出现序）。
 */
export interface TouchDetailIndex {
    readonly gramChars: number;
    /** n-gram → 含它的细节下标（升序）。 */
    readonly grams: ReadonlyMap<string, readonly number[]>;
    /** 单字 → 含它的细节下标（升序）：`len < gramChars` 的短串里最常见的长度＝1。 */
    readonly units: ReadonlyMap<string, readonly number[]>;
    /** 其余长度的短串（仅当 `gramChars > 2` 才可能用到）：懒算，键＝短串。 */
    readonly shortAt: Map<string, readonly number[]>;
    /** 建表时的细节原文（懒算短串位置用）。 */
    readonly texts: readonly string[];
    /** 建表读到的细节条数（读数）。 */
    readonly sourceCount: number;
}
/** 建一张细节侧倒排表（**无缓存**）。 */
export declare function buildTouchDetailIndex(details: readonly TouchTextSource[], gramChars: number): TouchDetailIndex;
/** 取（或建）细节数组的倒排表。 */
export declare function touchDetailIndexOf(details: readonly TouchTextSource[], gramChars: number): TouchDetailIndex;
/**
 * **某组触点的候选细节位置**（升序，＝`Store.details` 出现序；精确覆盖集的**超集**）。
 * 口径与 `candidatePointIdsOf` 同一条论证，只是方向反过来（细节文本 → 触点）。
 */
export declare function candidateDetailPositionsOf(index: TouchDetailIndex, sayings: readonly string[]): readonly number[];
