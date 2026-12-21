/**
 * core/memory/field-contract.ts —— **九字段的「在场」判据**（资产 `记忆系统.md` **L227–229**）
 *
 * ## 出处（原样句）
 * - L227「**一个在存储侧,一个在输入侧。**」；L228「原设计只写了情感强度,**重要性从未进入记忆**——」；
 * - L229「而它恰恰是"值不值得记"的判据。**现在补上。**」
 * - L211「**重要性** ｜ `appr_importance`——**对关系有多重**(见下)」
 *
 * ## 本条补的是什么（口径：**我方推演**，非所有者原话）
 * 改前：`schema.ts` 落了**字段名表**（10 行）＋ `FIELD_PROVENANCES`（两字段的侧别），
 *   但「一条**实际**碎片在写入时必须携带哪些字段」这个**在场判据**无落点 ——
 *   现有 `writeMemory`（`library.ts` L31–59）把 `morality／importance／associationTags` 一律设为**可选**
 *   （其 L28–29 自注「『写入必须给类型/重要性』**尚未强制**（未决项）」）⇒ 缺字段可静默落库。
 * 现在：`requireFragmentFields()` —— 按 `schema.ts` 的表判**在场**，缺者**如实列名**（**不补默认值**）；
 *   越界字段名（表外）⇒ **抛错**（不许凭空造字段）。
 *
 * ## 数值纪律（R9）
 * 本文件**不含任何数值**：字段名与说明一律取自 `schema.ts`（其源头＝资产 L207–216）。
 * ⚠️ 本文件**不判定**「哪个字段必填」之外的事，也**不写库**（不是写入口）。
 */
export interface FragmentFieldReport {
    /** 实际携带的字段名（去重后，按调用方给的顺序）。 */
    readonly present: readonly string[];
    /** 表中登记、但本条**没带**的字段名（**如实列名**，不补默认值）。 */
    readonly missing: readonly string[];
    /** 依据声明（随产出报出）。 */
    readonly contractNote: string;
}
/** 在场判据的依据声明（引自 L227–229 的三句原样）。 */
export declare const FRAGMENT_FIELD_CONTRACT_NOTE = "\u5B57\u6BB5\u5728\u573A\u5224\u636E:schema.ts \u7684\u4E5D\u5B57\u6BB5\u8868(\u6E90\uFF1D\u8BB0\u5FC6\u7CFB\u7EDF L207\u2013216);\u300C\u4E00\u4E2A\u5728\u5B58\u50A8\u4FA7,\u4E00\u4E2A\u5728\u8F93\u5165\u4FA7\u300D(L227),\u91CD\u8981\u6027\u5FC5\u987B\u8FDB\u5165\u8BB0\u5FC6(L228\u2013229)";
/**
 * 判定一条碎片**带了哪些字段**。
 *
 * - `fields` 里的**未知字段名**（表外）⇒ **抛错**（`fieldRowOf`）；
 * - 重复字段名 ⇒ **抛错**（同一条不重复记）；
 * - 缺的字段**进 `missing`**（**不顶成「已带」、不补空值**）。
 */
export declare function requireFragmentFields(fields: readonly string[]): FragmentFieldReport;
