/**
 * adapters/expectation-continuation-ask.ts —— 期待续判的「问一次／问几次」：**带原因重问**
 *
 * 所有者 2026-12-09：「维护＝能读、能改已有内容……另外的都需要反馈或者多步。」
 * 改前：`judgeContinuationSegment` 里 `parseContinuationAnswerOf` 一抛就直接上抛，
 * 靠 charter 层重跑整步——**重跑不带原因**，模型看不到自己错在哪。
 * 现在：拒了就把「哪一条不合法／证据 ref 不在材料里」原样带回去，只让它改那一条（≤3 次）。
 *
 * 抽成独立件：`judgeContinuationSegment` 本身已接近 80 行线。
 */
import type { Llm } from '../ports/llm.js';
import type { Timestamp } from '../types/time.js';
import type { LlmMessage } from '../types/llm.js';
import { type ContinuationAnswer } from '../core/memory/expectation-continuation.js';
/** 期待续判最多问几次（首次 ＋ 2 次带原因重问）。 */
export declare const CONTINUATION_MAX_ATTEMPTS = 3;
export interface ContinuationAskInput {
    readonly llm: Llm;
    readonly system: string;
    readonly messages: readonly LlmMessage[];
    readonly deadline: Timestamp;
    /** 材料里出现过的 ref（证据闸：模型给的 refs 必须落在这里）。 */
    readonly allowedRefs: readonly string[];
    /** 解析器（由调用方给，本件不反向 import 调用方的装配）。 */
    readonly parse?: (raw: string) => ContinuationAnswer;
}
export interface ContinuationAskResult {
    readonly raw: string;
    readonly answer: ContinuationAnswer | null;
    readonly calls: number;
    /** 非 null ⇒ 这一轮最终没拿到可用答案（原因含最后一次的拒因）。 */
    readonly error: string | null;
}
/**
 * 问一次；不合格就带原因再问（≤{@link CONTINUATION_MAX_ATTEMPTS} 次）。
 * 两道闸：① 解析不过；② 解析过了但 **refs 里有材料里没有的**（证据必须能回源）。
 */
export declare function askContinuationOf(input: ContinuationAskInput): Promise<ContinuationAskResult>;
