/**
 * core/memory/activation-clarity.ts —— **激活值与遗忘度不是冗余**（资产 `记忆系统.md` **L231–245**）
 *
 * ## 出处（原样句）
 * - L237「| **激活值** | **可及性** | **能不能被检索到** |」；L238「| **遗忘度** | **清晰度** | 检索到的时候**有多清楚** |」；
 * - L240「一个高激活、高遗忘度的记忆是**真实存在的体验**:」；L242「**"我记得有这件事,但细节想不起来了。"**」；
 * - L244「所以两者必须独立——」；L245「**激活值决定进不进上下文,遗忘度决定进去之后是完整的还是模糊的。**」
 *
 * ## 本条补的是什么（口径：**我方推演**，非所有者原话）
 * 改前：两个量**各自有落点**（`activation.ts` / `oblivion.ts`），但 L244「必须独立」这条**约束**无落点 ——
 *   调用方可以把两个量**折叠成一个标量**（谁大取谁），或让「清晰度」去 gate「可及性」，代码不报错。
 * 现在：`separateActivationAndClarity()` —— 两轴独立判定 ＋ **禁止互相 gate**；`judgeIndependentAxiom()`
 *   只判「有没有把两者折叠」这一件事。
 *
 * ## 数值纪律（R9）
 * 两轴的高低刻度**文档未载**（L235–238 只给「可及性／清晰度」两列文字）⇒ 一律由调用方以 `high` 传入；
 * **本文件不设阈值、不给默认值**。`high` 缺 ⇒ `undetermined`（不按 0 顶）。
 */
import type { Resolved } from '../../types/numeric.js';
/** L237／L238 两列的文字原样（留档用）。 */
export declare const ACTIVATION_MEASURES = "\u53EF\u53CA\u6027 \u2014\u2014 \u80FD\u4E0D\u80FD\u88AB\u68C0\u7D22\u5230(L237)";
export declare const FORGETTING_MEASURES = "\u6E05\u6670\u5EA6 \u2014\u2014 \u68C0\u7D22\u5230\u7684\u65F6\u5019\u6709\u591A\u6E05\u695A(L238)";
/** L245 的独立声明原样。 */
export declare const INDEPENDENCE_RULE = "\u6FC0\u6D3B\u503C\u51B3\u5B9A\u8FDB\u4E0D\u8FDB\u4E0A\u4E0B\u6587,\u9057\u5FD8\u5EA6\u51B3\u5B9A\u8FDB\u53BB\u4E4B\u540E\u662F\u5B8C\u6574\u7684\u8FD8\u662F\u6A21\u7CCA\u7684(L245)";
/** L242 的体验原样（高激活 ＋ 高遗忘度这一格的读数）。 */
export declare const VIVID_RECALL_MISSING_DETAIL = "\u6211\u8BB0\u5F97\u6709\u8FD9\u4EF6\u4E8B,\u4F46\u7EC6\u8282\u60F3\u4E0D\u8D77\u6765\u4E86\u3002";
export interface ActivationClaritySample {
    readonly entryId: string;
    /** 可及性（激活值）。 */
    readonly activation: number;
    /** 清晰度（**越大 ＝ 越模糊**，与资产 L215 的遗忘度同向）。 */
    readonly forgetting: number;
}
export interface IndependenceOutcome {
    readonly entryId: string;
    /** 两轴各自是否过调用方给的高位刻线。 */
    readonly activationHigh: boolean;
    readonly forgettingHigh: boolean;
    /** 高激活 ＋ 高遗忘度 ⇒ 资产 L242 那一格（**不是矛盾**，是真实体验）。 */
    readonly rememberButBlurry: boolean;
    readonly measures: readonly [string, string];
    readonly independenceRule: string;
}
/**
 * 两轴**独立**判定。
 * - `high` 缺席（`undefined`）⇒ `undetermined`（刻度未载，不许按 0 顶）；
 * - `activation`／`forgetting` 非有限数 ⇒ **抛错**。
 */
export declare function separateActivationAndClarity(sample: ActivationClaritySample, high: {
    readonly activationHigh: number | undefined;
    readonly forgettingHigh: number | undefined;
}): Resolved<IndependenceOutcome>;
/**
 * **独立 axiom 判定**（L244）：一个把两轴折叠成单标量的读法必须**不被判过**。
 * `folded` 为有限数 ⇒ 判过；`undefined` ⇒ 不判过（**缺 ＝ 没有折叠**，不顶成 0 再当成折叠）。
 */
export declare function judgeIndependentAxiom(folded: number | undefined): boolean;
