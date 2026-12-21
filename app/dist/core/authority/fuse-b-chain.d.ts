/**
 * core/authority/fuse-b-chain.ts —— **乙（保守兜底）的链：同一信号，失效链 vs 修正**（「未见211·安全/边界（第十组）」③）
 * 依据（原样句，行号实测 `理论总纲.md`）：L552「**乙的那条链**(它是"保守兜底",不是熔断):」／
 * L555「情绪评估失败  →  状态不可信  →  该退基线时不退      ← 失效链」／
 * L556「情绪评估失败  →  退到基线                          ← 修正」／L559「**同一个信号,前者是漏洞,后者是触发器。**」
 * 口径：**只落结构**（两条链闭集／同一信号两个角色／判定无第三路由／路由闭集恒一条）——**不新取值**：
 * 链上没有阈值、没有超时毫秒数、没有重试次数（资产里没有这些数，见报告 §五）。
 * ⚠️ 与 `core/fuse.ts` 的 `guardedComplete` 不是同一件事（**我方推演**）：那件是**乙的落点**（失败⇒基线）；
 * 本件落 L555／L556 的**两条链形状**与 L559 的**角色区分**，不判运行时走哪条。
 */
/** L552 范围句：乙是保守兜底，**不是**熔断（与甲分栏的边界）。 */
export declare const FUSE_B_SCOPE = "\u5B83\u662F\"\u4FDD\u5B88\u515C\u5E95\",\u4E0D\u662F\u7194\u65AD";
/** L555：失效链（三段）——「状态不可信」之后**该退基线却没退**。 */
export declare const FAILURE_CHAIN: readonly ["情绪评估失败", "状态不可信", "该退基线时不退"];
/** L556：修正链（两段）——同一信号，**直接退到基线**。 */
export declare const CORRECTION_CHAIN: readonly ["情绪评估失败", "退到基线"];
/** 链尾标记（L555／L556 逐字）。 */
export declare const FAILURE_CHAIN_MARK = "\u2190 \u5931\u6548\u94FE";
export declare const CORRECTION_CHAIN_MARK = "\u2190 \u4FEE\u6B63";
/** L559：同一信号两个角色——前者是**漏洞**，后者是**触发器**。 */
export declare const SAME_SIGNAL_TWO_ROLES = "\u540C\u4E00\u4E2A\u4FE1\u53F7,\u524D\u8005\u662F\u6F0F\u6D1E,\u540E\u8005\u662F\u89E6\u53D1\u5668\u3002";
/** 该信号的**唯一**路由：修正（⇒ 退到基线）。 */
export declare const SIGNAL_ROUTE: readonly ["修正"];
/** **恒空**：第三条路由（L555／L556 只有两条）。填一条＝凭空多一条链。 */
export declare const OTHER_FALLBACK_ROUTES: readonly string[];
/** 判定三态。**类型里没有「第三条链」这一态**。 */
export type FallbackChainVerdict = '修正' | '失效链' | '未载';
export interface FallbackChainDecision {
    readonly verdict: FallbackChainVerdict;
    readonly code: string;
    readonly note: string;
}
/** 判一条链名：`修正` ⇒ 修正；`失效链` ⇒ 失效链（**它是漏洞，不是路由**）；表外 ⇒ `未载`。 */
export declare function judgeFallbackChain(chain: string): FallbackChainDecision;
/** 判该信号的路由：`情绪评估失败` ⇒ `修正`（唯一一条，L556）；其它信号 ⇒ `未载`（不猜、不套用这条链）。 */
export declare function routeFallbackSignal(signal: string): FallbackChainDecision;
