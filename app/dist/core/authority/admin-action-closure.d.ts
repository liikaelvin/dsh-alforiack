/**
 * core/authority/admin-action-closure.ts —— **管理员动作＝唯一权限入口，且只有「接管」一个动作**
 * （「未见211·安全/边界（第八组）」③）
 *
 * 依据（原样句，行号实测 `刺激与接口.md`）：
 * - L30「| 六 | **管理员动作** | 显式操作(**唯一的**管理员**权限入口**) | **不需要** |」
 * - L192「| **管理员动作** | F | ✅ **本轮改为:只有"接管"一个动作** —— 其余(档案 / 强制记忆 / 重锚)全部删除 |」
 * - L266「| ~~`//重锚` / `//状态` / 等等~~ | ✅ **本轮全删** —— 管理员只能扫墓,没有指令面 |」
 * - L273「**管理员动作不进入角色对话**——与次元壁的拒绝信息同一条规矩:」
 * - L274「**它不来自角色,也不被她经历。**」
 * 口径：**只落结构**（动作闭集／已删名单／判定无「其余动作可执行」态）——**不新取值**、不新增写入口。
 * ⚠️ 与 `ascension-flow.ts` 的 `checkAscendedAction`（飞升**之后**唯一能力＝扫墓）**不是同一件事**
 *    （**我方推演**）：那件判「她停了之后能做什么」，本件判「**输入侧**管理员动作有哪些」。
 */
/** L30 那一行（四格逐字；**唯一的权限入口**，入口名不另起）。 */
export declare const ADMIN_ACTION_ROW: {
    readonly ordinal: "六";
    readonly name: "管理员动作";
    readonly landing: "显式操作(**唯一的**管理员**权限入口**)";
    readonly needsModel: "**不需要**";
    readonly sourceLine: 30;
};
/** 动作**闭集**（恰一个：接管；L192「只有"接管"一个动作」）。 */
export declare const ADMIN_ACTIONS: readonly ["接管"];
/** 已删名单（L192 点名的三个；逐名带出处行）。 */
export declare const REMOVED_ADMIN_ACTIONS: readonly [{
    readonly name: "档案";
    readonly sourceLine: 192;
}, {
    readonly name: "强制记忆";
    readonly sourceLine: 192;
}, {
    readonly name: "重锚";
    readonly sourceLine: 192;
}];
/** L192／L266／L273／L274 逐字片段。 */
export declare const ADMIN_ACTION_CLOSED_NOTE = "\u53EA\u6709\"\u63A5\u7BA1\"\u4E00\u4E2A\u52A8\u4F5C";
export declare const ADMIN_NO_COMMAND_SURFACE = "\u7BA1\u7406\u5458\u53EA\u80FD\u626B\u5893,\u6CA1\u6709\u6307\u4EE4\u9762";
export declare const ADMIN_ACTION_NOT_IN_DIALOGUE = "\u7BA1\u7406\u5458\u52A8\u4F5C\u4E0D\u8FDB\u5165\u89D2\u8272\u5BF9\u8BDD";
export declare const ADMIN_ACTION_NOT_FROM_CHARACTER = "\u5B83\u4E0D\u6765\u81EA\u89D2\u8272,\u4E5F\u4E0D\u88AB\u5979\u7ECF\u5386";
/** 判定三态：在册／已删／未载。**类型里没有「其余动作可执行」这一态**。 */
export type AdminActionVerdict = '在册' | '已删' | '未载';
export type AdminActionDecision = Readonly<{
    verdict: AdminActionVerdict;
    code: string;
    note: string;
}>;
/**
 * 判一个管理员动作名。在闭集 ⇒ `在册`；在已删名单 ⇒ `已删`；其余 ⇒ `未载`（**不猜**——
 * 「没在册」不等于「可以执行」，L266 全删后**没有指令面**）。
 */
export declare function judgeAdminAction(action: string): AdminActionDecision;
