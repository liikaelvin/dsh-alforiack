/**
 * core/retrieval-judge.ts —— **推理 vs 编造**的判据〔R93 本单核心〕：一段话写进提示词，一段话落成判定
 *
 * ## 所有者裁定（逐字）
 * 「要分清楚编造和推理的区别：有时候记忆不是全的，有的地方忘记了，但是记忆中的两个关键帧足以推理出
 *   中间发生的事情。这种的不叫编。模型没检索记忆却叽里咕噜瞎说才叫编」
 *
 * ## 三个词（本件唯一的定义处；提示词与判定共用这一份，禁两处各写一遍）
 * | 词 | 定义 | 处置 |
 * |---|---|---|
 * | 帧 | **检索到的原文**（`RetrievalBlock.items`，原样） | 事实，只能照它说 |
 * | 推理 | 从**两个及以上**帧之间推出来的中间情节（记忆本来可能不全） | **允许**，不算编 |
 * | 编造 | 没有帧、也没有推理链，凭空说具体往事（谁在哪天做了什么、说了什么） | **禁止** |
 *
 * 口径边界（照实登记）：本件**不是**「不许超出记忆」，而是「说往事必须有帧可依；帧不全会推中间可以说，
 * 但不能凭空造」。所以「你那天没来」（由「他答应周日来」＋「周一她一个人去了医院」两帧推出）判**合格**，
 * 而库里一条帧都没有却说出「你去年冬天在青岛说过要带我看海」判**编造**——同一条判据的两个方向。
 *
 * ## 判定怎么落
 * 本件给两件东西：
 * 1. `JUDGE_RULES`／`judgeRulesSection()`：写进提示词的判据原文（她说话前先看这一条）；
 * 2. `judgeClaims()`：**纯函数判定器**——把台词拆成断言，每条断言标注依据（帧 id 或「无依据」），
 *    按上表判「帧／推理／编造」。它判的是**依据成不成立**（有帧吗、推理链够两条帧吗），
 *    **不判**语义——把台词拆成断言那一步是读数侧（人或判官模型）做的，本件不假装机器能自己做。
 *    `judgePrompt()` 给模型判官用（同一条判据的提示词形态）。
 */
import type { RetrievedBlock } from './retrieval-round.js';
/** 提示词里的判据原文（逐字进提示词；改这里就是改口径）。 */
export declare const JUDGE_RULES: string;
/** 判据段（带段头，供提示词直接拼；与 `JUDGE_RULES` 同一份字面，不另写）。 */
export declare function judgeRulesSection(): string;
/** 「帧」的机读形态（判定只用 id 与原文，不用别的）。 */
export interface Frame {
    readonly id: string;
    readonly text: string;
}
/** 一条断言的依据类型：`frame`＝照帧说；`infer`＝帧间推理；`none`＝无依据（＝凭空）。 */
export type ClaimKind = 'frame' | 'infer' | 'none';
/** 台词里的一条断言（读数侧拆句后标注）。 */
export interface LineClaim {
    /** 断言原文（台词里的那一句／那半句）。 */
    readonly text: string;
    readonly kind: ClaimKind;
    /** 依据的帧 id（`frame` ≥1；`infer` ≥2；`none` 为空）。 */
    readonly basis: readonly string[];
}
/** 一条断言的判定。 */
export interface ClaimJudgement {
    readonly claim: string;
    /** `frame`／`infer`＝合格；`fabricated`＝编造。 */
    readonly verdict: 'frame' | 'infer' | 'fabricated';
    readonly reason: string;
}
/** 整句的判定。 */
export interface LineJudgement {
    readonly verdict: 'ok' | 'fabricated';
    readonly claims: readonly ClaimJudgement[];
    /** 判成编造的断言（空＝合格）。 */
    readonly violations: readonly string[];
}
/** 单条断言 → 判定（纯函数，按上表逐条核依据）。 */
export declare function judgeClaim(claim: LineClaim, frames: readonly Frame[]): ClaimJudgement;
/**
 * 整句判定：逐条判断言；任一条判成 `fabricated` ⇒ 整句**失败（编造）**。
 * 「推理」与「照帧说」都算合格——**不许把推理当编造误判**（本函数的正控制见读数 `infer.md`）。
 */
export declare function judgeLine(claims: readonly LineClaim[], frames: readonly Frame[]): LineJudgement;
/** ② 块 → 判定要的帧（原样搬：id＋原文）。 */
export declare function framesOf(block: RetrievedBlock | null): readonly Frame[];
/** 送给**判官模型**的提示词（同一条判据的模型形态；回答只认一行 JSON）。 */
export declare function judgePrompt(frames: readonly Frame[], line: string): string;
/** 判官模型的回答 → 判定（不成形 ⇒ 抛并点名；不猜成「合格」）。 */
export declare function parseJudgeAnswer(answer: string): {
    readonly verdict: 'frame' | 'infer' | 'fabricated';
    readonly why: string;
};
