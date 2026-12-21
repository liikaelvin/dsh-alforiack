/**
 * core/memory/consolidation-triggers.ts —— **巩固的三个触发条件**（`记忆系统.md` §6.2 L362–368）
 *
 * ## 出处（原样句）
 * L362「## 6.2 三个触发条件」；L366「| **情感强度** | ≥ 8 自动触发 |」；L367「| **检索频率** | 被**连续 3 轮以上**检索 |」；
 * L368「| **显式标记** | 用户 明确要求记住(`//记住`) |」。
 * ## 数值纪律（R9）
 * 点值 `8` 与「3 轮」＝**已载**（同上两行；`参数清单.md` L279–280「巩固阈值（强度 ≥8／连续 ≥3 轮）」）⇒ **照抄，不自定**。
 * **缺值不顶成「不成立」**：未给的条件进 `unjudgedConditions`；显式标记**只认原样字面**。
 * ## 本文件补的是什么
 * 改前：`consolidation.ts:8` 自注「触发三条件（已载，**不在本函数里判定**）」；`app/reports/impl-consolidation-cap.md:55`
 * 把「触发三条件未接线」列为该单未决项 ⇒ `app/src/core/memory/**` 内**无判定落点**。
 * 现在：`judgeConsolidationTriggers` 只**判定**（任一条件成立 ⇒ 该条应被巩固）。**不是写入口**：不写任何状态。
 */
export declare const CONSOLIDATION_TRIGGER_CONDITIONS: readonly ["情感强度", "检索频率", "显式标记"];
export type ConsolidationTriggerCondition = (typeof CONSOLIDATION_TRIGGER_CONDITIONS)[number];
/** 点值照抄 L366（「≥ 8 自动触发」）。 */
export declare const CONSOLIDATION_INTENSITY_MIN = 8;
/** 点值照抄 L367（「被连续 3 轮以上检索」）。 */
export declare const CONSOLIDATION_CONSECUTIVE_ROUNDS_MIN = 3;
/** 原样标记（L368）——**只认这个字面**。 */
export declare const CONSOLIDATION_EXPLICIT_MARK = "//\u8BB0\u4F4F";
export declare const CONSOLIDATION_TRIGGER_NOTE = "\u4E09\u4E2A\u89E6\u53D1\u6761\u4EF6(L362\u2013368):\u60C5\u611F\u5F3A\u5EA6 \u2265 8 \u81EA\u52A8\u89E6\u53D1\uFF0F\u88AB\u8FDE\u7EED 3 \u8F6E\u4EE5\u4E0A\u68C0\u7D22\uFF0F\u7528\u6237\u660E\u786E\u8981\u6C42\u8BB0\u4F4F(`//\u8BB0\u4F4F`)\u2014\u2014\u4EFB\u4E00\u6210\u7ACB\u5373\u5DE9\u56FA";
/** 三个条件的**输入读数**（缺一项＝该项**未判**）。 */
export interface ConsolidationSignals {
    readonly emotionalIntensity?: number;
    readonly consecutiveRetrievalRounds?: number;
    readonly explicitMark?: string;
}
/** 一次判定留档（**不写状态**）。 */
export interface ConsolidationTriggerOutcome {
    readonly triggered: boolean;
    readonly matchedConditions: readonly ConsolidationTriggerCondition[];
    readonly unjudgedConditions: readonly ConsolidationTriggerCondition[];
    readonly triggerNote: string;
}
/** 判定一次巩固触发。拒收（**真报错**）：强度非有限数／轮数非整数／显式标记非原样字面。 */
export declare function judgeConsolidationTriggers(signals: ConsolidationSignals): ConsolidationTriggerOutcome;
