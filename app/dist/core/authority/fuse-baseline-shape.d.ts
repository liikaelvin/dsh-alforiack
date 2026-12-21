/**
 * core/authority/fuse-baseline-shape.ts —— **熔断的表现＝退到基线**（「未见211·安全/边界（第十一组）」②）
 * 依据（原样句，行号实测 `理论总纲.md`）：L572「### 熔断的表现:**退到基线**」／
 * L574「**形状是一条机械的原则:**」／L577「状态不可信  →  不使用状态」／
 * L578「→  只用不随时间变的东西说话」／L579「→  **基线**」／L590「**一句话:她暂时停止使用「此刻」。**」
 * 口径：**只落结构**（机械链四段／产物单态「退到基线」／判定无第三态「部分退」）——**不新取值**。
 */
/** L572 抬头：表现是**退到基线**，不是"变冷"或"变少"。 */
export declare const BASELINE_HEADLINE = "\u7194\u65AD\u7684\u8868\u73B0:**\u9000\u5230\u57FA\u7EBF**";
/** L574：形状是一条机械的原则（可逐步核，不含语义判断）。 */
export declare const BASELINE_IS_MECHANICAL = "\u5F62\u72B6\u662F\u4E00\u6761\u673A\u68B0\u7684\u539F\u5219:";
/** L577~L579 机械链四段（每段逐字对各自行）。 */
export declare const BASELINE_SHAPE_ROWS: readonly [{
    readonly step: "状态不可信";
    readonly sourceLine: 577;
}, {
    readonly step: "不使用状态";
    readonly sourceLine: 577;
}, {
    readonly step: "只用不随时间变的东西说话";
    readonly sourceLine: 578;
}, {
    readonly step: "基线";
    readonly sourceLine: 579;
}];
/** 产物闭集：熔断只有**一个**产物——退到基线。 */
export declare const FUSE_PRODUCT: readonly ["退到基线"];
/** **恒空**：其它产物（填一条＝熔断多出一个落点）。 */
export declare const OTHER_FUSE_PRODUCTS: readonly string[];
/** L590：一句话——她暂时停止使用「此刻」。 */
export declare const NO_LONGER_THE_NOW = "\u5979\u6682\u65F6\u505C\u6B62\u4F7F\u7528\u300C\u6B64\u523B\u300D\u3002";
/** 判定两态。**类型里没有"部分退"这一态**。 */
export type FuseBaselineVerdict = '退到基线' | '未载';
export interface FuseBaselineDecision {
    readonly verdict: FuseBaselineVerdict;
    readonly code: string;
    readonly note: string;
}
/** 判一个产物：`退到基线` ⇒ 命中；表外 ⇒ `未载`（**不猜、不回落成"部分退"**）。 */
export declare function judgeFuseBaseline(product: string): FuseBaselineDecision;
