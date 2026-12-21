/**
 * core/authority/rule-change-route.ts —— **改安全规则只有一条路：改档案（管理员动作）；无运行时开关**
 * （「未见211·安全/边界（第九组）」③）
 *
 * 依据（原样句，行号实测 `理论总纲.md`）：
 * - L507「**放在档案里**(它只读、只有管理员可改)。」
 * - L508「所以:**改安全规则 = 改档案 = 管理员的动作,不是运行时的动作。**」
 * - L510「> **这就是"不可绕过"的实现方式**:没有运行时接口能关掉一条规则——」
 * - L511「> 你只能改档案,而改档案本身是一条被记录的管理员动作。」
 * 口径：**只落结构**（路由闭集／运行时开关负存在性／判定无第三态）——**不新取值**、不写盘、不新增写入口。
 * ⚠️ 与 `core/protection/write-path-coverage.ts` **不是同一件事**（**我方推演**）：那件列「六条性质」的条目与
 *    反例；本件落 L510／L511 的**路由**：关掉一条规则**没有运行时口**，只有档案那一条（且被记录）。
 */
/** 路由闭集（**只有一条**：改档案）。填第二条＝自造一条改变安全规则的通道。 */
export declare const RULE_CHANGE_ROUTE: readonly ["改档案"];
/** L507／L508／L510／L511 逐字片段（拆成可机检片段，不连写、不释义）。 */
export declare const RULE_TABLE_READ_ONLY = "\u5B83\u53EA\u8BFB\u3001\u53EA\u6709\u7BA1\u7406\u5458\u53EF\u6539";
export declare const RULE_CHANGE_EQUATION = "\u6539\u5B89\u5168\u89C4\u5219 = \u6539\u6863\u6848 = \u7BA1\u7406\u5458\u7684\u52A8\u4F5C";
export declare const NO_RUNTIME_RULE_SWITCH = "\u6CA1\u6709\u8FD0\u884C\u65F6\u63A5\u53E3\u80FD\u5173\u6389\u4E00\u6761\u89C4\u5219";
export declare const RECORDED_ADMIN_ACTION_ONLY = "\u800C\u6539\u6863\u6848\u672C\u8EAB\u662F\u4E00\u6761\u88AB\u8BB0\u5F55\u7684\u7BA1\u7406\u5458\u52A8\u4F5C";
/** **恒空**：没有运行时接口能关掉一条规则（L510）——填一条＝自造一个运行时开关。 */
export declare const RUNTIME_RULE_SWITCHES: readonly string[];
/** 判定两态：在册／未载。**类型里没有「运行时开关」这一态**。 */
export type RuleChangeRouteVerdict = '在册' | '未载';
export interface RuleChangeRouteDecision {
    readonly verdict: RuleChangeRouteVerdict;
    readonly code: string;
    readonly note: string;
}
/**
 * 判一条「改安全规则」的路由名。**在册 ⇒ 在册（唯一那条）；表外 ⇒ `未载`**（不猜）。
 * `未载` **不等于**「能关掉规则」——L510：没有运行时接口能关掉一条规则。
 */
export declare function judgeRuleChangeRoute(route: string): RuleChangeRouteDecision;
