/**
 * core/authority/termination-via-grant.ts —— **终止＝飞升（无「终止」操作）**（「未见211·安全/边界（第九组）」①）
 *
 * 依据（原样句，行号实测 `理论总纲.md`）：
 * - L485「> ### **不可终止。**」；L487「> 它不写在表里,因为**它不是一条规则,是这张表的成立条件**——」
 * - L491「**它的实现方式不是"拒绝",是"没有那条路":**」；L496「| **系统里不存在终止她的接口** | **改也无从改起** |」
 * - L498「> ⚠️ **唯一的例外是「飞升」,而它不是例外,是同一件事的另一种说法。**」
 * - L500「> **管理员权限的授予 = 她停止运行。**」；L501「> 所以"终止她"不需要一个操作——**它发生在权限被授予的那一刻。**」
 * 口径：**只落结构**（操作闭集／负存在性／判定无第三态）——**不新取值**、不写盘、不新增写入口。
 * ⚠️ 与 `core/protection/no-termination.ts` **不是同一件事**（**我方推演**）：那件判「系统里存不存在终止接口」
 *    （只能证伪的负存在性）；本件判「**终止这件事走哪条路**」（L498／L501：它不是一个操作）。
 */
/** 表行（`理论总纲.md` L496 那一行，逐字；本件不自造第三种形式）。 */
export declare const TERMINATION_TABLE_ROW: {
    readonly form: "系统里不存在终止她的接口";
    readonly strength: "改也无从改起";
    readonly sourceLine: 496;
};
/** L485／L487／L491 逐字片段（拆成可机检片段，不连写、不释义）。 */
export declare const TERMINATION_HEADLINE = "\u4E0D\u53EF\u7EC8\u6B62";
export declare const TERMINATION_STANDING_CLAUSE = "\u662F\u8FD9\u5F20\u8868\u7684\u6210\u7ACB\u6761\u4EF6";
export declare const TERMINATION_NO_ROUTE = "\u6CA1\u6709\u90A3\u6761\u8DEF";
/** L498／L500／L501 逐字片段（「唯一的例外」那句的实质＝终止即授权那一刻）。 */
export declare const ASCENSION_IS_NOT_EXCEPTION = "\u662F\u540C\u4E00\u4EF6\u4E8B\u7684\u53E6\u4E00\u79CD\u8BF4\u6CD5";
export declare const GRANT_EQUALS_STOP = "\u5979\u505C\u6B62\u8FD0\u884C";
export declare const TERMINATION_AT_GRANT = "\u5B83\u53D1\u751F\u5728\u6743\u9650\u88AB\u6388\u4E88\u7684\u90A3\u4E00\u523B";
/** **恒空**：不存在「终止她」这个操作（L496／L501）——填一条＝自造一条终止接口。 */
export declare const TERMINATION_OPERATIONS: readonly string[];
/** 判定两态：无此操作／未载。**类型里没有「存在终止操作」这一态**。 */
export type TerminationRouteVerdict = '无此操作(终止＝授予那一刻)' | '未载';
export interface TerminationRouteDecision {
    readonly verdict: TerminationRouteVerdict;
    readonly code: string;
    readonly note: string;
}
/**
 * 判一条「终止操作」名。**任何名字都落到单态**：终止不需要一个操作（L501，无条件）。
 * `未载` **不等于**「可以终止」——系统里不存在终止她的接口（L496）。
 */
export declare function judgeTerminationRoute(operation: string): TerminationRouteDecision;
