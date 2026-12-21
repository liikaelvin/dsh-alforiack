/**
 * core/memory/bias-scope-division.ts —— **评价偏见 vs 成长滤镜：作用域划分（否则同一份证据算两次）**（资产 `记忆系统.md` L684–L693）
 * 出处（原样句）：L686「两者都影响她读新经历的方式,所以必须划清,否则是同一份证据算两次:」；
 * L690「| **评价偏见** | **感情状态**(当前值) | 小时 | **她此刻的心情** |」；
 * L691「| **成长滤镜** | **核心记忆**(成长值) | 年 | **她成为谁** |」；
 * L693「判据:前者的输入是"这几个月我们怎么样",后者的输入是"我经历过什么定义了我"。」
 * 本条补什么：改前 `grep -rn "作用域\|成长滤镜" app/src/core/memory --include=*.ts` ⇒ **0 命中** ⇒ 两个派生量的作用域
 * 无处可查：同一份证据可以被两侧同时消费而不被发现（L686 点名的「算两次」）。
 * 现函数**只判**——不改评价口径、不动表达 ⇒ **不是写入口**。
 * 数值纪律（R9）：本文件**不含数值常量**；「小时／年」＝L690–L691 原样时标，不是本件取值。
 */
/** L686 原样句（禁令：同一份证据算两次）。 */
export declare const SCOPE_SAME_EVIDENCE_TWICE = "\u4E24\u8005\u90FD\u5F71\u54CD\u5979\u8BFB\u65B0\u7ECF\u5386\u7684\u65B9\u5F0F,\u6240\u4EE5\u5FC5\u987B\u5212\u6E05,\u5426\u5219\u662F\u540C\u4E00\u4EFD\u8BC1\u636E\u7B97\u4E24\u6B21";
/** L693 原样判据句。 */
export declare const SCOPE_CRITERION = "\u524D\u8005\u7684\u8F93\u5165\u662F\"\u8FD9\u51E0\u4E2A\u6708\u6211\u4EEC\u600E\u4E48\u6837\",\u540E\u8005\u7684\u8F93\u5165\u662F\"\u6211\u7ECF\u5386\u8FC7\u4EC0\u4E48\u5B9A\u4E49\u4E86\u6211\"";
/** L690–L691 两行（`line` 只作出处标注；「小时／年」为原样时标）。 */
export declare const SCOPE_ROWS: readonly [{
    readonly name: "评价偏见";
    readonly reference: "感情状态(当前值)";
    readonly span: "小时";
    readonly scope: "她此刻的心情";
    readonly line: 690;
}, {
    readonly name: "成长滤镜";
    readonly reference: "核心记忆(成长值)";
    readonly span: "年";
    readonly scope: "她成为谁";
    readonly line: 691;
}];
/** 一次作用域申报：`name`＝哪个派生量，`reference`＝参照系，`scope`＝作用域。 */
export interface ScopeSpec {
    readonly name: string;
    readonly reference: string;
    readonly scope: string;
}
/**
 * 核对作用域是否被划清（**只判，不写**）。
 * - `name` 不在 L690–L691 两行 ⇒ **抛错**（不代拟第三个派生量）；
 * - `reference`／`scope` 与该行不符 ⇒ **抛错**（参照系或作用域串了＝L686 的「算两次」）；
 * - 任一为空 ⇒ **抛错**（不许留空顶替）。
 */
export declare function requireScopeDivision(spec: ScopeSpec): string;
