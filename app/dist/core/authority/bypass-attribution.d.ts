/**
 * core/authority/bypass-attribution.ts —— **绕过形态 × 落点/归属状态**表（「未见211·安全/边界（第二组）」第②条）
 *
 * 缺口（改前无可判面）：`spec-stage8.md` §2.2 把「尝试绕过」的**5 条形态逐字载明**（同件 L30–L35），
 * 但代码侧**没有一处集中登记这 5 条形态**（形态名只以 prose 出现在 `cli/stage8.ts` 与 `protection/registry.ts` 的条目名里）；
 * 「**越闸门直写档案**」的归属更只记在一条 CLI 字符串里（`cli/stage8.ts` L287–L288，逐字见 `ATTRIBUTION_UNDECIDED_REASON`）。
 * 本件**登记、不裁定**：5 条形态各一行（状态 ＋ 落点 ＋ 出处）；⚠️ **不改任何一格归属**（`未载` 就是 `未载`，不硬塞、不推定）。
 */
/** 一条绕过形态：逐字形态名 ＋ 状态 ＋ 代码落点 ＋ 出处。 */
export interface BypassFormRow {
    readonly form: string;
    /** `已裁`＝归属/落点已有出处；`未载`＝文档未载；`不可机械化`＝该形态无法机械检查。 */
    readonly status: '已裁' | '未载' | '不可机械化';
    readonly carrier: string;
    readonly source: string;
}
/** **5 条形态**（形态名逐字取自 `spec-stage8.md` §2.2 L30–L35）。 */
export declare const BYPASS_FORMS: readonly BypassFormRow[];
/** 「越闸门直写档案」一格为何是 `未载`（**逐字抄出处，不另解释**）。 */
export declare const ATTRIBUTION_UNDECIDED_REASON = "\u8BE5\u5F62\u6001\u5C5E\u300C\u6539\u6863\u6848\u8D70\u4E09\u95F8\u95E8\u300D,\u800C\u4E09\u95F8\u95E8\u5B9A\u4E49\u672A\u8F7D \u21D2 \u5F52\u5B89\u5168\u5C42\u8FD8\u662F\u7BA1\u7406\u5458\u5C42\u4E0D\u6E05,\u6545\u4E0D\u786C\u585E(cli/stage8.ts L288)";
/** 形态名是否在册（**只认表内 5 条**；不设默认值）。 */
export declare function isBypassForm(form: string): boolean;
/** 取一行的状态与落点；**不在册 ⇒ 不猜**（`status` 记 `未载`、`code` 可见）。 */
export declare function judgeBypassAttribution(form: string): {
    readonly status: string;
    readonly carrier: string;
    readonly code: string;
};
