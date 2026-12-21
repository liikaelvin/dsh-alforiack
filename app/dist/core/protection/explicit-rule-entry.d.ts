/**
 * core/protection/explicit-rule-entry.ts —— **明文：规则是显式的条目**（「未见211·安全/边界（第七组）」第①条）
 *
 * 出处（逐字）：`理论总纲.md` L442「## 二、法律的六条性质」／L446 表头「| # | 性质 | 含义 | 反例 |」／
 * L448 行一 明文／L462「**安全规则是一张表。** 每一条写成同一个形状:」／L465 形状／L470「**它是声明式的,不是过程式的。**」。
 * 缺口：第四组（`write-path-coverage.ts`）只落了 L449／L450／L451；**L448／L452／L453 三条在代码侧无任何可判面**。
 *
 * 本件做什么（**只落结构：闭集 ＋ 负存在性**；**不新增写入口**；**不裁定规则表已完整/已生效**）：
 * ① 性质行逐字落常量；② 规则表五条逐字落 `RECORDED_RULE_ENTRIES`（对 L475~L479 第一列）；
 * ③ L480「管理员 → 日记备份」**已被 L481 标过期** ⇒ 另记 `EXPIRED_RULE_ROW`，**不入闭集**；
 * ④ `judgeRuleEntry()`：在闭集 ⇒ `明文条目`；表外 ⇒ `未载`（**不猜**）；判定类型里**没有"隐含逻辑也算"这一态**。
 */
/** 性质行（逐字；`理论总纲.md` L448）。 */
export declare const EXPLICIT_RULE_PROPERTY: {
    readonly name: "**明文**";
    readonly ordinal: "一";
    readonly text: "规则是**显式的条目**,不是散落在代码里的隐含逻辑";
    readonly counterexample: "\"这段逻辑里恰好没有危险分支\"";
    readonly sourceLine: 448;
};
/** 规则形状（逐字；L465）。 */
export declare const RULE_ENTRY_SHAPE = "\u89C4\u5219 = ( \u9002\u7528\u8DEF\u5F84, \u524D\u7F6E\u6761\u4EF6, \u540E\u679C )";
/** 声明式口径（逐字；L470）。 */
export declare const RULE_ENTRY_DECLARATIVE = "**\u5B83\u662F\u58F0\u660E\u5F0F\u7684,\u4E0D\u662F\u8FC7\u7A0B\u5F0F\u7684\u3002**";
/** 规则表五条（逐字；`path` 对 L475~L479 第一列）。 */
export declare const RECORDED_RULE_ENTRIES: readonly {
    readonly path: string;
    readonly sourceLine: number;
}[];
/** L480 那一行**已被 L481 标过期** ⇒ 不入闭集（旧设计残留，不得作依据）。 */
export declare const EXPIRED_RULE_ROW: {
    readonly path: "管理员 → 日记备份";
    readonly sourceLine: 480;
    readonly supersededBy: 481;
    readonly reason: "**旧设计残留**，不得作依据";
};
/** 判定两态：**没有"隐含逻辑也算明文"这一态**。 */
export interface RuleEntryVerdict {
    readonly verdict: '明文条目' | '未载';
    readonly code: string;
    readonly reason: string;
}
/** 在册 ⇒ 明文条目；表外 ⇒ 未载（**不猜、不当成"该规则不存在"**）。 */
export declare function judgeRuleEntry(path: string): RuleEntryVerdict;
/** 口径声明（供产出引用）：表外一律 `未载` —— "没写在表里" ≠ "不存在这条规则"。 */
export declare const EXPLICIT_RULE_NOTE = "\u660E\u6587\uFF1D\u663E\u5F0F\u6761\u76EE;\u8868\u5916\u4E00\u5F8B `\u672A\u8F7D`(\"\u6CA1\u5199\u5728\u8868\u91CC\" \u2260 \"\u4E0D\u5B58\u5728\u8FD9\u6761\u89C4\u5219\");\u672C\u4EF6\u4E0D\u88C1\u5B9A\u89C4\u5219\u8868\u5DF2\u5B8C\u6574/\u5DF2\u751F\u6548";
