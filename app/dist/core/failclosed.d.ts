import type { PipelineDeps, PipelineResult, PipelineSnapshot } from './pipeline.js';
/** 一行策略：哪段 · 该谁给 · 缺了怎么办（缺什么由 `readings` 原文给，不在此重复）。 */
export interface MissingRow {
    readonly segment: string;
    readonly provider: string;
    readonly behavior: string;
}
/** 缺依据的统一行为（表里各行即此口径；安全段另有既有「一律拒」口径，见 s15 行）。 */
export declare const FAIL_CLOSED_BEHAVIOR = "fail-closed\uFF1A\u629B\u9519\u5E76\u5217\u51FA\u7F3A\u9879\uFF0C\u672C\u8F6E\u505C\uFF08\u4E0D\u9759\u9ED8\u8DF3\u8FC7\u3001\u4E0D\u6309 0 \u9876\uFF09";
/** 策略表：**缺什么→该谁给→行为**（16 段逐行；段号同 `PIPE_SEGMENTS`）。 */
export declare const MISSING_POLICY: readonly MissingRow[];
/** 取某段的策略行（表外段号 ⇒ `undefined`，调用方按缺项原文照报，不猜）。 */
export declare const policyOf: (segment: string) => MissingRow | undefined;
/** 缺依据的**可见失败**：消息逐行＝「段号｜缺什么｜该谁给｜行为」。 */
export declare class MissingInputError extends Error {
    readonly lines: readonly string[];
    constructor(lines: readonly string[]);
}
/** 把 `missing` 折成逐行说明（缺项原文来自读数；表外段号只报缺项，不编归属）。 */
export declare function missingLines(result: PipelineResult): readonly string[];
/** 严格的入口出口：有任一段缺依据 ⇒ 抛（失败可见，不把半成品当结果）。 */
export declare function requireFed(result: PipelineResult): PipelineResult;
/** 跑一遍 1→16 并**要求喂满**：缺依据即抛（入口用这个，而不是只看 `missing` 数组）。 */
export declare function runFedPipeline(deps: PipelineDeps, snap: PipelineSnapshot): Promise<PipelineResult>;
