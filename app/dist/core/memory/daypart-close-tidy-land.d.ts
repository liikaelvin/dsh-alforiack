/**
 * core/memory/daypart-close-tidy-land.ts —— **整理执行·落库件**：逐段跑模型（单跑直采）、按投票结果落桩／进太泛池、
 * pending 交接。判定与顺序照拆前逐字不变（模型口／桩表／词性表都由调用方注入，本件不自己发请求）。
 */
import type { EventSentence } from './theme-of-event.js';
import type { PosTable } from './fact-check.js';
import type { PendingFragment, TidyQueueItem } from './daypart-close-tidy-queue.js';
import type { TidyAskModelV19, TidyDedupeReadingV19, TidyPegTableV19, TidySegmentReadingV19, TidySegmentVoteV19, TidyStoreV19 } from './daypart-close-tidy-segments-types.js';
/** 落定的一条摘要（与 `topic-agent.ts:TidySummaryOut` 同形；结构相同即可赋）。 */
export interface LandedSummary {
    readonly summary: string;
    readonly sentences: readonly number[];
    readonly face: string;
    readonly peg: string;
    readonly ties: number;
    readonly also: string;
    readonly why: string;
}
type TopicAgentModule = typeof import('./topic-agent.js');
type TidyRunModule = typeof import('./tidy-run.js');
export interface RunSegmentAttemptsInput {
    readonly mod: TopicAgentModule;
    readonly singleRun: TidyRunModule;
    readonly item: TidyQueueItem;
    readonly sentences: readonly EventSentence[];
    readonly askModel: TidyAskModelV19;
    readonly promptBody: string;
    readonly pegs: TidyPegTableV19;
    readonly posOf: PosTable;
    readonly now: number;
    readonly runsPerSegment: number;
    readonly attemptsPerRun: number;
    readonly segmentParams: {
        readonly summaryMaxChars: number;
        readonly maxTokens: number;
        readonly reasoningEffort: string;
        readonly temperature: number;
    };
}
/** 逐段跑模型（单跑直采）并把结果折成投票读数；返回本段读数与调用次数（订单的累加在调用方）。 */
export declare function runSegmentAttempts(input: RunSegmentAttemptsInput): Promise<{
    readonly runReadings: TidySegmentReadingV19[];
    readonly singleObservations: import('./tidy-run.js').SingleRunObservation[];
    readonly voted: TidySegmentVoteV19;
    readonly calls: number;
}>;
export interface LandSegmentSummariesInput {
    readonly mod: TopicAgentModule;
    readonly pegs: TidyPegTableV19;
    readonly now: number;
    readonly item: TidyQueueItem;
    readonly sentences: readonly EventSentence[];
    readonly voted: TidySegmentVoteV19;
    readonly store: TidyStoreV19;
}
/** 投票定下来的群 ⇒ 打引用标记（未成条池的原始记录）⇒ 按身份键落桩（追加即定稿：只追加或跳过）。 */
export declare function landSegmentSummaries(input: LandSegmentSummariesInput): {
    readonly store: TidyStoreV19;
    readonly landedSummaries: readonly LandedSummary[];
    readonly dedupe: TidyDedupeReadingV19;
};
export interface LandTooGenericInput {
    readonly mod: TopicAgentModule;
    readonly singleRun: TidyRunModule;
    readonly item: TidyQueueItem;
    readonly voted: TidySegmentVoteV19;
    readonly now: number;
    readonly store: TidyStoreV19;
    readonly ttl: {
        readonly tooGenericTtlMs: number;
    };
}
/** 判不了的处 ⇒ 太泛（不兜底落桩、不设复投）：进太泛池（按身份键去重，到期真删）。 */
export declare function landTooGeneric(input: LandTooGenericInput): {
    readonly store: TidyStoreV19;
    readonly reading: TidyDedupeReadingV19;
};
/** pending 交接：一整段没拿到可用结果 ⇒ 原文进 pending；否则若是 pending 合并来的 ⇒ 记合并读数。 */
export declare function segmentPendingOf(input: {
    readonly item: TidyQueueItem;
    readonly voted: TidySegmentVoteV19;
    readonly runReadings: readonly TidySegmentReadingV19[];
    readonly landedSummaries: readonly LandedSummary[];
}): {
    readonly pending?: PendingFragment;
    readonly pendingMergedId?: string;
};
export {};
