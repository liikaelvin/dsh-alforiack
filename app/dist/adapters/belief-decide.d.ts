/**
 * adapters/belief-decide.ts —— 一次信念判定：**调模型 → 解析 → 引用闸 → 落地**，带原因重问
 *
 * 从 `belief-wire.ts:runBeliefRound` 的循环体抽出（那个函数已登记 95 行，就地加行必触棘轮）。
 *
 * 所有者 2026-12-09：「维护＝能读、能改已有内容……另外的都需要反馈或者多步。」
 * 改前：模型给什么就用什么，`supports`／`counters` 只校验「是非空字符串」——
 * 而面内选举正是按 `supports − counters` 排的，凭空写几个 ref 就能把一条信念顶成核心。
 * 现在：
 * 1. **引用闸**：`supports`／`counters` 里的 ref 必须出现在本桩材料里（材料每条带 ref）；引用不存在的 ⇒ 整条拒；
 * 2. **带原因重问**：拒了就把「哪几个 ref 不在材料里／哪里不合形状」原样带回去，让她只改那一条（≤3 次）；
 * 3. 仍然不过 ⇒ 记 `errors`（不静默、不兜底成 keep）。
 */
import type { BeliefDecision, BeliefStore, BeliefApplyReading } from '../core/memory/belief.js';
import type { BeliefRequest } from './belief-wire.js';
import type { Llm } from '../ports/llm.js';
import type { Timestamp } from '../types/time.js';
import type { BeliefParams } from '../core/memory/belief.js';
/** 单桩判定最多问几次（首次 ＋ 2 次带原因重问）。 */
export declare const BELIEF_MAX_ATTEMPTS = 3;
export interface BeliefDecideInput {
    readonly llm: Llm;
    readonly request: BeliefRequest;
    readonly store: BeliefStore;
    readonly params: BeliefParams;
    readonly at: number;
    readonly deadline: Timestamp;
    /** 桩 → 面（缺 ⇒ 空串；面由调用方给，本件不读盘）。 */
    readonly faceOf: (peg: string) => string;
    /** 解析器由调用方给（`belief-wire.ts` 的 `parseBeliefDecisionOf`）——本件不反向 import，避免环。 */
    readonly parse: (raw: string) => BeliefDecision;
}
export interface BeliefDecideResult {
    readonly store: BeliefStore;
    readonly calls: number;
    readonly promptSize: {
        readonly systemChars: number;
        readonly userChars: number;
    };
    readonly applied: BeliefApplyReading | null;
    /** 非 null ⇒ 这一桩最终没落地（原因原样，含最后一次的拒因）。 */
    readonly error: string | null;
}
export declare function decideBeliefOf(input: BeliefDecideInput): Promise<BeliefDecideResult>;
