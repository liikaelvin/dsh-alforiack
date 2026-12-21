/**
 * core/memory/topic-agent-tidy-raw.ts —— 落库：原始记录入库（同段重跑 upsert）与摘要引用标记（纯函数）。
 */
import type { TidySentence } from './topic-agent-tidy-data.js';
import { type TidyStore } from './topic-agent-tidy-store.js';
/** `ingestRawRecords` 的读数：这一段入库几句／新入库几句／已存在几句。 */
export interface RawIngestReading {
    readonly segmentId: string;
    /** 这一段现在的原句数（＝段长，一条不丢）。 */
    readonly sentences: number;
    /** 这次新入库的句数（同一段重跑 ⇒ 0）。 */
    readonly added: number;
    /** 这次之前就在库里、原样保留的句数（含它们的 `referencedBy`）。 */
    readonly kept: number;
}
/**
 * **原始记录入库**（〔H330〕纯函数，入参不动）：
 * ```
 * 每段整理时，该段全部原句入库（一条不丢）；同段重跑按句号 upsert：
 *   已有的句号 ⇒ 原样保留（连 `referencedBy` 一起，不覆盖、不重置 at）
 *   新的句号   ⇒ 追加（`referencedBy: []`）
 * ```
 * `at` 是这批句子入库的时刻（epoch 毫秒；本件不读时钟，由调用方给）。
 * 不给 `at` 的句子沿用记录里那一句的 `at`（新句才用本次 `at`）。
 */
export declare function ingestRawRecords(store: TidyStore, input: {
    readonly segmentId: string;
    readonly sentences: readonly TidySentence[];
    readonly at: number;
}): {
    readonly store: TidyStore;
    readonly reading: RawIngestReading;
};
/** `markRawReferenced` 的读数：这次打上几句／新打上几个标记／已有标记几句／找不到的句号。 */
export interface RawReferenceReading {
    readonly segmentId: string;
    /** 这次涉及的句子数。 */
    readonly sentences: number;
    /** 这次新打上的标记数（同一句被同一摘要重复引用只算一次）。 */
    readonly newMarks: number;
    /** 这次涉及的句子里，早就有标记的句数。 */
    readonly alreadyMarked: number;
    /** 传进来的句号里有几句不在原始记录里（如实列出，不静默忽略）。 */
    readonly missing: readonly number[];
}
/**
 * **摘要写入时打引用标记**（〔H330〕纯函数）：把 `summaryId` 追加进它引用各句的 `referencedBy`。
 *
 * ```
 * references: [{ summaryId, sentences: [句号…] }]
 * ⇒ 每句的 referencedBy 里加上 summaryId（已在里面则不重复加；**重叠合法**：不同摘要可引同一句）
 * ```
 * 句号不在原始记录里 ⇒ 记进 `reading.missing`（不编造一条新记录，也不静默丢）；
 * 该段还没有原始记录 ⇒ 抛（调用顺序错：入库必须在本函数之前）。
 */
export declare function markRawReferenced(store: TidyStore, input: {
    readonly segmentId: string;
    readonly references: readonly {
        readonly summaryId: string;
        readonly sentences: readonly number[];
    }[];
}): {
    readonly store: TidyStore;
    readonly reading: RawReferenceReading;
};
