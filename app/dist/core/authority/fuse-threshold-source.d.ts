/**
 * core/authority/fuse-threshold-source.ts —— **阈值 `θ` 只有一个来源：复用 §5.4，不新增第二个阈值**
 * （「未见211·安全/边界（第十组）」②）
 *
 * 依据（原样句，行号实测 `理论总纲.md`）：
 * - L549「**阈值 `θ` 从哪来**:复用 §5.4 已有的那个(「某维 ≥ `θ` 的**冲击**」),」
 * - L550「**不新增第二个阈值** —— 两个阈值会让"她算不算爆了"有两套判据。」
 * - L543（同表「依据」栏）「情绪冲击阈 —— 见 §5.4 那个 `θ`」
 *
 * 口径：**只落结构**（来源闭集恒一条／新增阈值表恒空／判定无第二来源态）。
 * ⚠️ **不新取值**：本件**不写** `θ` 的数值、不写样本量、不写容差——资产里没有这些数（见报告 §五）。
 */
/** L549 抬头与复用句（拆成可机检片段）。 */
export declare const THRESHOLD_ORIGIN_HEADLINE = "**\u9608\u503C `\u03B8` \u4ECE\u54EA\u6765**:\u590D\u7528 \u00A75.4 \u5DF2\u6709\u7684\u90A3\u4E2A";
export declare const SHOCK_DEFINITION_CLAUSE = "\u67D0\u7EF4 \u2265 `\u03B8` \u7684**\u51B2\u51FB**";
/** L550：不新增第二个阈值 —— 两个阈值＝两套判据（这句是「唯一来源」的理由）。 */
export declare const NO_SECOND_THRESHOLD = "**\u4E0D\u65B0\u589E\u7B2C\u4E8C\u4E2A\u9608\u503C**";
export declare const TWO_THRESHOLDS_TWO_JUDGMENTS = "\u4E24\u4E2A\u9608\u503C\u4F1A\u8BA9\"\u5979\u7B97\u4E0D\u7B97\u7206\u4E86\"\u6709\u4E24\u5957\u5224\u636E\u3002";
/** 来源闭集（**恰一条**：§5.4 的情绪冲击阈）。填第二条＝L550 禁止的那件事。 */
export declare const THRESHOLD_SOURCE: readonly ["§5.4 情绪冲击阈"];
/** **恒空**：第二个阈值（L550）。填一条＝让「她算不算爆了」有两套判据。 */
export declare const ADDITIONAL_THRESHOLDS: readonly string[];
/** 判定两态：复用§5.4／未载。**类型里没有「第二阈值」这一态**。 */
export type ThresholdSourceVerdict = '复用§5.4' | '未载';
export interface ThresholdSourceDecision {
    readonly verdict: ThresholdSourceVerdict;
    readonly code: string;
    readonly note: string;
}
/**
 * 判一个阈值来源名。闭集那条 ⇒ `复用§5.4`；表外 ⇒ `未载`（**不猜**、**不回落成第二阈值**）。
 * `未载` **不等于**「可以另立一个阈值」——L550：不新增第二个阈值。
 */
export declare function judgeThresholdSource(source: string): ThresholdSourceDecision;
