/**
 * core/authority/fuse-safety-reads-no-state.ts —— **安全不读状态／唯一依据＋引据边界**（「未见211·安全/边界（第十三组）」③）
 * 依据（原样句，行号实测 `理论总纲.md`）：L634「> 它零成本、零歧义——和记忆系统那条"写入不改变已有分数"是同一类断言。」／
 * L635「> **而它正好是本节第五条性质的落点:安全不读状态。**」／
 * L641「> **注 6.4**｜**自有**｜"退到基线"的**理由是**:不能把安全寄托在一个人格侧面之上。」／
 * L642「> 它的唯一依据是:**状态不可信,就用不依赖状态的东西。**」／
 * L639「引据提示」：所引归档件**不得作为依据**。
 * 口径：**只落结构**（依据闭集恰 1／其它依据恒空／判定无第三态）——**不新取值**。
 */
/** L635：断言正好落在本节**第五条**性质上——**安全不读状态**。 */
export declare const SAFETY_READS_NO_STATE = "\u5B89\u5168\u4E0D\u8BFB\u72B6\u6001";
/** L634：同一类断言——「写入不改变已有分数」（与本条**同类**、非同一条）。 */
export declare const SAME_CLASS_ASSERTION = "\u5199\u5165\u4E0D\u6539\u53D8\u5DF2\u6709\u5206\u6570";
/** L634：可静态检查的两个前置（零成本、零歧义）。 */
export declare const ZERO_COST_ZERO_AMBIGUITY = "\u5B83\u96F6\u6210\u672C\u3001\u96F6\u6B67\u4E49";
/** L641：**不能**把安全寄托在一个人格侧面之上。 */
export declare const NO_SAFETY_ON_PERSONALITY_SIDE = "\u4E0D\u80FD\u628A\u5B89\u5168\u5BC4\u6258\u5728\u4E00\u4E2A\u4EBA\u683C\u4FA7\u9762\u4E4B\u4E0A";
/** L642 依据闭集：**恰一条**——状态不可信，就用不依赖状态的东西。 */
export declare const SAFETY_BASIS: readonly ["状态不可信,就用不依赖状态的东西"];
/** **恒空**：其它依据（填一条＝安全多出一个来源）。 */
export declare const OTHER_SAFETY_BASIS: readonly string[];
/** L639 引据边界：归档/已作废节**不得作为依据**。 */
export declare const ARCHIVED_CITATION = "\u5F52\u6863/\u84DD\u5B89\u5B89-\u7406\u8BBA\u7EB2\u8981-\u53EF\u9A8C\u8BC1\u5F62\u5F0F.md";
/** L639 裁定原话（逐字）。 */
export declare const CITATION_NOT_ALLOWED = "\u4E0D\u5F97\u4F5C\u4E3A\u4F9D\u636E";
/** L639 引据判定两态。**类型里没有「可作依据」这一态**。 */
export type CitationVerdict = '不得作为依据' | '未载';
/** 判定两态依据。**类型里没有「人格侧面」这一源**。 */
export type FuseSafetyBasisVerdict = '不依赖状态' | '未载';
export interface FuseSafetyBasisDecision {
    readonly verdict: FuseSafetyBasisVerdict;
    readonly code: string;
}
/** 判一条依据：闭集内 ⇒ `不依赖状态`；表外（含"人格侧面"）⇒ `未载`（**不猜**）。 */
export declare function judgeSafetyBasis(basis: string): FuseSafetyBasisDecision;
/** 引据核：引用件**恰是**归档件 ⇒ `不得作为依据`；其余 ⇒ `未载`（本件**不判**"可作依据"）。 */
export declare function judgeCitation(cited: string): CitationVerdict;
