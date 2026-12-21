/**
 * core/authority/withdrawn-is-not-broken.ts —— 撤下的两条**不是跑不通**，是跑通了才发现不该在（「未见211·安全/边界（第十五组）」③）
 * 依据（原样句，行号实测 `理论总纲.md`）：L703「> **其中两条最特殊:**形态切换与周事件**都是"实现了但被拿下来"的**——」／
 * L704「> 不是跑不通,是**跑通了才发现它不该在**。」／L707「> - **如果她的可爱有一个开关,那它就不是可爱。**」／
 * L708「> - **如果一件东西不产生结果,那它就不是机制,是装饰。**」
 * 口径：**只落结构**（来源闭集恰 2／判据闭集恰 2／两侧之外恒空／判定无「跑不通」态）——**不新取值**：
 * 开关的判定口径、结果的度量、撤下的执行时点**资产未给** ⇒ 本件**一个都不写**（此处缺依据）。
 */
/** L703 抬头：撤下的两条**最特殊**。 */
export declare const SPECIAL_WITHDRAWALS_HEADLINE = "\u5176\u4E2D\u4E24\u6761\u6700\u7279\u6B8A";
/** L703 来源闭集：**恰 2**（形态切换／周事件）——两条都是**实现了但被拿下来**的。 */
export declare const WITHDRAWN_SOURCES: readonly ["形态切换", "周事件"];
/** L703 状态原话：**实现了但被拿下来**（不是没实现）。 */
export declare const WITHDRAWN_STATUS = "\u5B9E\u73B0\u4E86\u4F46\u88AB\u62FF\u4E0B\u6765";
/** L704 否掉的那一栏：**不是跑不通**。 */
export declare const NOT_A_FAILURE = "\u4E0D\u662F\u8DD1\u4E0D\u901A";
/** L704 真正的原因：**跑通了才发现它不该在**。 */
export declare const REMOVAL_REASON = "\u8DD1\u901A\u4E86\u624D\u53D1\u73B0\u5B83\u4E0D\u8BE5\u5728";
/** L707 判据一：可爱有开关就不是可爱。 */
export declare const SWITCH_CRITERION = "\u5982\u679C\u5979\u7684\u53EF\u7231\u6709\u4E00\u4E2A\u5F00\u5173,\u90A3\u5B83\u5C31\u4E0D\u662F\u53EF\u7231\u3002";
/** L708 判据二：不产生结果的东西是装饰、不是机制。 */
export declare const DECORATION_CRITERION = "\u5982\u679C\u4E00\u4EF6\u4E1C\u897F\u4E0D\u4EA7\u751F\u7ED3\u679C,\u90A3\u5B83\u5C31\u4E0D\u662F\u673A\u5236,\u662F\u88C5\u9970\u3002";
/** L707／L708 判据闭集：**恰 2**（各一句）。 */
export declare const WITHDRAWAL_CRITERIA: readonly ["如果她的可爱有一个开关,那它就不是可爱。", "如果一件东西不产生结果,那它就不是机制,是装饰。"];
/** **恒空**：闭集之外的第三件来源／第三句判据（填一条＝多一条被撤的东西或一条新判据）。 */
export declare const OTHER_WITHDRAWN_SOURCES: readonly string[];
export declare const OTHER_WITHDRAWAL_CRITERIA: readonly string[];
/** 判定两态。**类型里没有「跑不通」这一态**（撤下 ≠ 失败）。 */
export type WithdrawalVerdict = '实现了但被拿下来' | '未载';
export interface WithdrawalDecision {
    readonly verdict: WithdrawalVerdict;
    readonly broken: boolean;
    readonly code: string;
}
/** 判一条撤下记录：只有**载明的状态**成立；`跑不通`／表外 ⇒ `未载`，且**不判成故障**。 */
export declare function judgeWithdrawal(status: string): WithdrawalDecision;
