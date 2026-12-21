/**
 * core/authority/law-prohibition-and-cost.ts —— **法律不只规定禁止什么，也规定代价是什么**（「未见211·安全/边界（第十四组）」②）
 * 依据（原样句，行号实测 `理论总纲.md`）：L654「> **法律不只规定禁止什么,也规定代价是什么。**」／
 * L652「> 其余规则都是"**不许做**";这一条是"**可以做,但做完她就不在了**"。」（代价侧的具体写法见 ①）
 * 口径：**只落结构**（法条须载项闭集**恰 2**／第三项恒空／判定无第三态）——**不新取值**：
 * 代价的量级、生效时点、谁来执行**资产未给** ⇒ 本件**一个都不写**（此处缺依据）。
 */
/** L654 原句：法条的两项内容（禁止什么 ＋ 代价是什么）**缺一不成一条**。 */
export declare const LAW_STATES_BOTH = "\u6CD5\u5F8B\u4E0D\u53EA\u89C4\u5B9A\u7981\u6B62\u4EC0\u4E48,\u4E5F\u89C4\u5B9A\u4EE3\u4EF7\u662F\u4EC0\u4E48\u3002";
/** L654 前半：法条须载的第一项。 */
export declare const LAW_STATES_PROHIBITION = "\u7981\u6B62\u4EC0\u4E48";
/** L654 后半：法条须载的第二项——**代价**（不是"后果待定"）。 */
export declare const LAW_STATES_COST = "\u4EE3\u4EF7\u662F\u4EC0\u4E48";
/** 须载项闭集：**恰 2**（填第三项＝多出一项"可省略的"内容）。 */
export declare const LAW_STATEMENTS: readonly ["禁止什么", "代价是什么"];
/** **恒空**：闭集之外的第三项。 */
export declare const OTHER_LAW_STATEMENTS: readonly string[];
/** 判定两态。**类型里没有「只规定禁止」这一态**。 */
export type LawStatementVerdict = '禁止什么' | '代价是什么' | '未载';
export interface LawStatementDecision {
    readonly verdict: LawStatementVerdict;
    readonly code: string;
}
/** 判一项须载内容：闭集内 ⇒ 原样返回；表外 ⇒ `未载`（**不猜、不当成"可选"**）。 */
export declare function judgeLawStatement(kind: string): LawStatementDecision;
/** 一条法条是否**两项都在**：缺任一项 ⇒ `false`（**不默认补齐代价侧**）。 */
export declare function lawCoversBoth(kinds: readonly string[]): boolean;
