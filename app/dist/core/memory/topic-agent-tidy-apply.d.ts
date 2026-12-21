/**
 * core/memory/topic-agent-tidy-apply.ts —— 落库：整理结果并进库（桩／未成条池）与太泛池落库（纯函数，含去重读数）。
 */
import { type TidyPegTable } from './topic-agent-tidy-data.js';
import { type TidyDedupeReading } from './topic-agent-tidy-dedupe.js';
import { type TidyGenericItem, type TidyStore } from './topic-agent-tidy-store.js';
import type { TidySegmentResult } from './topic-agent-tidy-segment-types.js';
/**
 * **落库（带读数）**：把一个段的整理结果并进库（纯函数，返回新库；入参不动）。
 * ```
 * summaries[].peg 非空 ⇒ 该群落到该桩
 * summaries[].peg 空   ⇒ 进未成条池，池级 expireAt ＝ max(旧, at + 1h)
 * tidyPending 的段     ⇒ 什么都不写（原文由调用方保留）
 * ```
 * 〔H325·追加即定稿〕身份键＝`tidyEntryIdentityOf`，**跨全部桩与两池**判存在：
 * 1. 身份已存在（桩上／未成条池／太泛池任一处）⇒ **一律跳过**：不改摘要、不换桩、不折叠重复、
 *    不从池里搬家、不顺延任何 DDL（`skippedExisting`＋`drift{summaryDrift,pegDrift,tiesDrift}` 只作观察）；
 * 2. 身份不存在 ⇒ `append` 追加一条（**唯一会改库的动作**）。
 * 什么都不追加时**原样返回入参库**（逐字节稳定：重跑同一批结果不会动盘上任何一个字节）。
 */
export declare function applyTidySegmentDetailed(store: TidyStore, result: TidySegmentResult, table: TidyPegTable): {
    readonly store: TidyStore;
    readonly reading: TidyDedupeReading;
};
/**
 * **落库**：同 `applyTidySegmentDetailed`，只回新库（旧调用点不断链）。
 * 口径见那个函数的「追加即定稿」：身份已存在就跳过。
 */
export declare function applyTidySegment(store: TidyStore, result: TidySegmentResult, table: TidyPegTable): TidyStore;
/**
 * **太泛池落库（带读数）**（〔H312〕，纯函数；取代 H308 的 `appendTidyPending`）：把判不了的句群并进库。
 *
 * 条目形状见 `TidyGenericItem`（＝`app/data/topic-store-schema.json` 的 `tooGenericPool`），
 * 由 `tidy-vote.ts:tooGenericItemsOf(vote, segmentId, at, ttlMs)` 产出（`expireAt = at + ttlMs`）。
 * 校验只认形状：`segmentId`／`groupKey`／`at`／`expireAt` 必填，`expireAt` 必须晚于 `at`
 * （DDL 只能是往后走的）；`summary` 允许空串（旧 `pendingPool` 迁移来的条目没有摘要），
 * `sentences` 允许空数组，`runs` 允许空数组（整段没票时）。
 *
 * 〔H325·追加即定稿〕身份键＝`tidyEntryIdentityOf`（与桩条目同一个键，跨桩与两池判存在）：
 * - 身份不存在 ⇒ `append`；池级「条目」一旦进池，`at`／`expireAt` 也定稿；
 * - 身份已存在（太泛池里／未成条池里／桩上）⇒ **跳过**：不顺延 `expireAt`、不替换摘要、不搬家。
 */
export declare function appendTooGenericDetailed(store: TidyStore, items: readonly TidyGenericItem[]): {
    readonly store: TidyStore;
    readonly reading: TidyDedupeReading;
};
/** **太泛池落库**：同 `appendTooGenericDetailed`，只回新库（旧调用点不断链）。 */
export declare function appendTooGeneric(store: TidyStore, items: readonly TidyGenericItem[]): TidyStore;
/**
 * @deprecated〔H312〕改名并改语义为 `appendTooGeneric`（待定池 → 太泛池）。旧名保留只为外部调用不断链，
 * **新代码一律用 `appendTooGeneric`**；本别名不改变任何行为（同样不兜底、不落桩）。
 */
export declare const appendTidyPending: typeof appendTooGeneric;
