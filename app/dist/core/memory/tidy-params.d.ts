/**
 * core/memory/tidy-params.ts —— 〔memory-v2·R4〕**整理链的模型调用参数**（取料口，只读一个数据件）
 *
 * ## 为什么从这个名字的文件里来
 * 这些参数原来在 `app/data/tidy-vote.json:params`（跟着投票机一起放的）。规格 §11.2 废弃 `tidy-vote`
 * 之后，它们不属于投票、只属于「怎么调模型整理」⇒ 搬到 `app/data/tidy-params.json`，**值一个没改**。
 *
 * ## 纪律
 * - 只读一个数据件；缺件／坏 JSON／字段不合 ⇒ 抛，不兜底（同 `forget-ttl.ts`）；
 * - **这里没有 `runs`**：单跑直采（所有者 2026-11-29）写死在代码里。要恢复多跑＝恢复投票机＝设计变更；
 * - 三档遗忘 TTL 不在这里（在 `app/data/forget-ttl.json`）。
 */
/** 数据件路径（相对 cwd，与其它数据件同一套口径）。 */
export declare const TIDY_PARAMS_FILE = "app/data/tidy-params.json";
/** 推理强度（与 `ports/llm.ts` 同域）。 */
export type TidyReasoningEffort = 'low' | 'medium' | 'high';
/** 整理链的模型调用参数。 */
export interface TidyParams {
    /** 每一跑被校验拦下后的重试次数（硬上限 3）。 */
    readonly retriesPerRun: number;
    /** 摘要长度上限（字）；v22 起摘要空串，这一项只作兜底校验。 */
    readonly summaryMaxChars: number;
    /** 单次调用输出上限。 */
    readonly maxTokens: number;
    readonly reasoningEffort: TidyReasoningEffort;
    readonly temperature: number;
}
/** 缺省快照（与数据件同值；自检逐项比对用）。 */
export declare const TIDY_PARAMS_DEFAULTS: TidyParams;
/** 解析数据件（纯函数；形状不对即抛）。 */
export declare function parseTidyParams(raw: unknown, source?: string): TidyParams;
/** 读 `app/data/tidy-params.json`（缺件／坏 JSON／字段不合 ⇒ 抛）。 */
export declare function loadTidyParams(file?: string): TidyParams;
/** 自检用：清缓存。 */
export declare function clearTidyParamsCache(): void;
