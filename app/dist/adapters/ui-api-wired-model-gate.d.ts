/**
 * adapters/ui-api-wired-model-gate.ts —— 进程级模型并发闸（全局 2 位、前台优先、后台自带上限 1）。
 *
 * 从 `ui-api-wired.ts` 按职责拆出：本件只有计数与排队（不改 `Llm.complete` 语义）。
 */
import type { Llm } from '../ports/llm.js';
/** 全局并发上限（条）：前台一轮 1 位＋后台整理段 1 位（见上面「这两个数是怎么定的」）。 */
export declare const MODEL_CONCURRENCY_LIMIT = 2;
/** 后台并发上限（条）：**同一时刻只有一个整理段**（逐段投票本身串行；这条防的是两个段并跑）。 */
export declare const MODEL_POST_CONCURRENCY_LIMIT = 1;
/** 模型调用的来源（前台一轮＝`turn`；后台整理＝`post`）。 */
export type ModelCallSource = 'turn' | 'post';
/** 闸的读数（日志／自验读它，不靠猜）。 */
export interface ModelGateReadout {
    readonly limit: number;
    /** 后台上限（＝{@link MODEL_POST_CONCURRENCY_LIMIT}）。 */
    readonly postLimit: number;
    readonly running: number;
    readonly turn: number;
    readonly post: number;
    readonly waitingTurn: number;
    readonly waitingPost: number;
}
/** 闸的当前读数（`running` 是**真的在跑**的调用数；超上限只可能来自没走闸的调用方）。 */
export declare function modelGateReadout(): ModelGateReadout;
/**
 * **把产品模型口包一层闸**（不改 `complete` 的语义：入参原样、结果原样、失败原样 reject）。
 * 每次调用（前台一段、后台一跑）各拿一次位，退出时无论成／败都归还。
 */
export declare function gatedLlm(llm: Llm, source: ModelCallSource, log?: (line: string) => void): Llm & {
    takeUsage?(): {
        readonly inputTokens: number;
        readonly outputTokens: number;
        readonly cacheReadInputTokens?: number;
    } | null;
};
