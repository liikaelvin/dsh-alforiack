/**
 * core/memory/growth-value.ts —— **成长值：各条偏移之和（不取平均）／整体封顶／不单独存储**（`记忆系统.md` L564–607）
 *
 * ## 出处（原样句）
 * L569「     成长值              ← ⚙ 派生量」；L574「> **它是核心记忆表的函数,所以是 `⚙ 派生量`——只能重算,不能单独写。**」；
 * L605「| 一 | **每条核心记忆携带一个 29 维偏移向量**——由**模型**在生成那条记忆时一并给出 |」；
 * L606「| 二 | **成长值 = 各条偏移之和**——不取平均,**因为每条都是独立的一次成长** |」；L607「| 三 | **整体封顶**——否则 5 条叠加会顶穿 |」。
 * ## 数值纪律（R9）
 * - 本文件**不含任何数值常量**：维数（「29 维」）**只作引文、不写死**——各条向量长度由调用方给，只校验**一致**。
 * - 「整体封顶」的**形式**文档未载（逐维 or 整体范数 ⇒ `spec-growth-filter.md` §6-B 列**待所有者审**）⇒ 由调用方以 `cap` 传入；
 *   **缺 ⇒ 不施加**（`capped:false` ＋ `capNote` 写明「未载」），**不代拟**。
 * ## 本文件补的是什么
 * 改前：`app/src` 内「成长值」只在引文／注释里出现（`core/compile/param-ranges-derived.ts` 的 `basisRef`、
 * `core/expression.ts:350` 的消费者声明、`core/init/core-memory-empty.ts` 的引文）⇒ **求和落点为空**。
 * 现在：`computeGrowthValue` 只**算**（派生量：不落盘、不单独存储）——**不是写入口**；**不碰** `#90 实际底色`
 * 的滤镜函数（那是 `app/reports/spec-growth-filter.md` 的地盘）。
 */
export declare const GROWTH_VALUE_IS_DERIVED = "\u5B83\u662F\u6838\u5FC3\u8BB0\u5FC6\u8868\u7684\u51FD\u6570,\u6240\u4EE5\u662F \u2699 \u6D3E\u751F\u91CF\u2014\u2014\u53EA\u80FD\u91CD\u7B97,\u4E0D\u80FD\u5355\u72EC\u5199";
export declare const GROWTH_VALUE_SUM_RULE = "\u6210\u957F\u503C = \u5404\u6761\u504F\u79FB\u4E4B\u548C\u2014\u2014\u4E0D\u53D6\u5E73\u5747,\u56E0\u4E3A\u6BCF\u6761\u90FD\u662F\u72EC\u7ACB\u7684\u4E00\u6B21\u6210\u957F";
export declare const GROWTH_VALUE_CAP_UNDETERMINED = "\u6574\u4F53\u5C01\u9876(L607)\u7684\u5F62\u5F0F\u672A\u8F7D(\u9010\u7EF4 or \u6574\u4F53\u8303\u6570 \u21D2 spec-growth-filter.md \u00A76-B \u5F85\u6240\u6709\u8005\u5BA1)\u21D2 \u672A\u65BD\u52A0,\u4E0D\u4EE3\u62DF";
/** 参与求和的**一节核心记忆**：一个 id ＋ 一条偏移向量（L605）。 */
export interface GrowthValueRow {
    readonly id: string;
    readonly offsetVector?: readonly number[];
}
/** 一次「重算成长值」的留档（**派生量**：不落盘、不单独存储）。 */
export interface GrowthValueOutcome {
    readonly value: readonly number[];
    readonly summedIds: readonly string[];
    readonly derived: boolean;
    readonly notStored: boolean;
    readonly capped: boolean;
    readonly capNote: string;
    readonly ruleNote: string;
}
/** 重算成长值＝各条偏移向量**逐分量相加**（L606「不取平均」）。拒收（**真报错**）：缺向量（**不顶成 0**）／空向量／分量非有限数／维数不一致／封顶返回形状不合。 */
export declare function computeGrowthValue(rows: readonly GrowthValueRow[], cap?: (vector: readonly number[]) => readonly number[]): GrowthValueOutcome;
