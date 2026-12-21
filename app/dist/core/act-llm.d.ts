/**
 * core/act-llm.ts —— **低置信句子的模型兜底判行**（级联的第二级）
 *
 * 所有者 2026-12-05 判定：
 * - 「规则不可用：主语变了，宾语变了，承前省略都没招。」
 * - 「LLM 是绝对可以胜任这项工作的。但是：成本和延迟都是很大的一笔账，所以我考虑了本地化。」
 *
 * 所以这一级**不是每轮都跑**：只由调用方在本地判定**拿不准**（`actMargin` 小于阈值）时才调，
 * 一次一句话、一个很短的分类回答。大部分句子仍走本地线性模型（0 ms、零成本）。
 *
 * 纪律：
 * - 只做分类，不做台词（system 明确「只输出 JSON」）；
 * - 解析失败／模型不出合法行为 ⇒ **抛错点名**（调用方据此回退本地判定并记 gap，不静默当「平」）；
 * - 不给「上下文」时不编造（上下文只在给了才进 prompt）。
 */
import type { Llm } from '../ports/llm.js';
import type { Timestamp } from '../types/time.js';
import { type ActId, type CertaintyId, type EmotionId, type ForceId } from './act-judge.js';
/**
 * 兜底判行的接口（只给句子、可选上下文与**绝对截止时刻**）。
 *
 * 〔2026-12-07 修〕改前这里传的是 `timeoutMs: 8000`，而 `LlmRequest.deadline` 的契约是
 * **绝对时刻**（`{__kind:'timestamp', epochSeconds}`）——适配器读 `epochSeconds` 得到 `undefined`
 * ⇒ `NaN * 1000` ⇒ 定时器拿到 NaN（Node 警告 `TimeoutNaNWarning`）⇒ 每次调用都在 1–3ms 内
 * 被判「已到截止时刻」。于是模型判行**从来没成功过**，每轮都静默回退本地。
 */
export interface ActLlmOptions {
    /** 绝对截止时刻（宿主给）；不给 ⇒ 本调用直接抛，调用方按失败回退本地并在 gap 里说明。 */
    readonly deadline?: Timestamp;
    /** 上一句（用户或她），用于处理承前省略；不给就不进 prompt。 */
    readonly context?: string;
}
/** 兜底判行的结果（四项；模型没给的项保持 `undefined`，由调用方决定沿用哪一份）。 */
export interface ActLlmVerdict {
    readonly act: ActId;
    readonly force?: ForceId;
    readonly certainty?: CertaintyId;
    readonly emotion?: EmotionId;
    /** 模型原文（读数用）。 */
    readonly raw: string;
}
/**
 * 调一次模型做判行（级联第二级）。
 *
 * @throws 模型没回合法 JSON／没给出合法 `act` ⇒ 抛（调用方回退本地并记 gap）。
 */
export declare function judgeActByLlm(sentence: string, llm: Llm, options?: ActLlmOptions): Promise<ActLlmVerdict>;
/** 本地判定「拿不准」的阈值（第一名与第二名分差小于它 ⇒ 交给模型）。可按实测调。 */
export declare const ACT_MARGIN_THRESHOLD = 0.5;
/**
 * **判行模式**（所有者 2026-12-05）：
 * > 「留着，但是先注释掉，用回退链直接走 LLM。等后面数据攒起来了，我们训练。」
 *
 * - `'llm'`（**当前默认**）：每句直接走模型判行；本地线性模型只作失败回退。
 * - `'cascade'`：本地先判，拿不准或判「平」才问模型（省调用，但本地判错过「倾诉」类，
 *   见 `_tmp` 重训实验：字级 54%、词级 64%，核心样例仍错）。
 * - `'local'`：只用本地（零成本，仅供对比／缺模型时）。
 */
export type ActJudgeMode = 'llm' | 'cascade' | 'local';
/** 当前生效的判行模式（改这里一处；级联代码保留，等数据攒够再切回）。 */
export declare const ACT_JUDGE_MODE: ActJudgeMode;
