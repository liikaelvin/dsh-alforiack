/**
 * core/memory/time-ruling-block.ts —— **资产末尾的时间口径裁定块（2026-10-16）：六行「不得作依据」**（`记忆系统.md` L741–L748）
 *
 * ## 出处（原样句）
 * L741「# 时间口径标注（2026-10-16 裁定 · 「所有时间严格与现实同步」）」；
 * L742「<!-- ══ 时间口径标注 · 2026-10-16 所有者裁定「所有时间严格与现实同步」（本块**只新增行**；以上正文一字未改） ══ -->」；
 * L743–L748 六条裁定行各自点名 L139／L582／L618／L646／L648／L639 与『所有时间严格与现实同步』冲突,**不得作依据**。
 *
 * ## 本条补的是什么
 * 改前：`grep -rn -E "不得作依据|现实同步" app/src/core/memory` ⇒ **0 命中** ⇒
 * 代码可以拿这六行里的 `tick`／`年` 当时基依据而不被拦（`core/diary/library.ts` 对日记侧同款裁定已有登记，记忆侧没有）。
 * 现在函数**只判**——不读时钟、不算时刻、不改任何时基 ⇒ **不是写入口**。
 *
 * ## 数值纪律（R9）
 * 本文件**不含数值**：`139/582/618/646/648/639` 是**资产行号**，`743–748` 是裁定行号；时间点值一个未载、一个未拟。
 */
/** L741／L742 原样：裁定句。 */
export declare const TIME_RULING = "\u6240\u6709\u65F6\u95F4\u4E25\u683C\u4E0E\u73B0\u5B9E\u540C\u6B65";
export declare const RULING_ONLY_ADDS_LINES = "\u672C\u5757\u53EA\u65B0\u589E\u884C;\u4EE5\u4E0A\u6B63\u6587\u4E00\u5B57\u672A\u6539";
/** L743–L748 的拒收字面。 */
export declare const RULED_OUT_NOT_BASIS = "\u4E0D\u5F97\u4F5C\u4F9D\u636E";
/**
 * 被裁定的六行（`line`＝资产行号，`quote`＝该行原样片段，`citation`＝裁定块里的引用行号）。
 * 顺序照裁定块 L743→L748。
 */
export declare const RULED_OUT_LINES: readonly [{
    readonly line: 139;
    readonly quote: "写入:轮";
    readonly citation: 743;
}, {
    readonly line: 582;
    readonly quote: "重算:tick";
    readonly citation: 744;
}, {
    readonly line: 618;
    readonly quote: "核心记忆逐年给";
    readonly citation: 745;
}, {
    readonly line: 646;
    readonly quote: "重算可以挂在 tick 上";
    readonly citation: 746;
}, {
    readonly line: 648;
    readonly quote: "轮决定\"变不变\",tick 决定\"什么时候把它算出来\"";
    readonly citation: 747;
}, {
    readonly line: 639;
    readonly quote: "成长值的时标 = 核心记忆表的时标 = 年";
    readonly citation: 748;
}];
/** 一次「引一行作时间依据」的申报：`assetLine`＝被引行，`basis`＝据此说的时间口径。 */
export interface BasisSpec {
    readonly assetLine: number;
    readonly basis: string;
}
/**
 * 引资产某行作时间依据前先查裁定（**只判**）。
 * - `assetLine` 在六行内 ⇒ **抛错**（2026-10-16 裁定：不得作依据）；
 * - `basis` 空 ⇒ **抛错**（空则无据可查）。
 */
export declare function requireBasisNotRuledOut(spec: BasisSpec): string;
