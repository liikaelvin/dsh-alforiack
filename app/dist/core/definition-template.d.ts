/**
 * core/definition-template.ts —— **定义模板八槽**的机验形态
 *
 * 出处（原样句）：`定义层.md` **L116–L126** 的槽表（1 量什么／2 排他／3 判定依据／4 范围／
 * 5 由什么算出／6 时标／7 边界情形／8 表现，次序即文档次序）；**L140–L141** 的变体：
 * 「`派生量` **没有「升」「降」两项**（它不是升上去的,是被算出来的）——它那一项填**「由什么算出」**,
 * `时标` 填**「继承自来源」**。**⇒ 机器验时,派生量缺这两项不算缺项。**」；
 * 旧名归一出处 **L132**（`一句话` → `量什么`）、**L133**（`升 / 降` → `由什么算出`）。
 * ⚠️ 本文件只判**项数与填没填**；槽里填什么话属文档。**不含任何数值。**
 */
/** 八槽（次序＝`定义层.md` L118–L126 的文档次序）。 */
export declare const TEMPLATE_SLOTS: readonly ["量什么", "排他", "判定依据", "范围", "由什么算出", "时标", "边界情形", "表现"];
export type SlotName = (typeof TEMPLATE_SLOTS)[number];
/** 派生量的时标槽＝这一句（`定义层.md` L141 原样）。 */
export declare const DERIVED_INHERITED_TIMESCALE = "\u7EE7\u627F\u81EA\u6765\u6E90";
/** 派生量**没有**这两项（`定义层.md` L140 原样）⇒ 机器验时缺它们不算缺项。 */
export declare const DERIVED_EXEMPT_SLOTS: readonly string[];
/** 旧槽名 → 正式槽名（`定义层.md` L132–L133 的对照表）。 */
export declare const LEGACY_SLOT_ALIASES: Readonly<Record<string, SlotName>>;
export type QuantityFamily = '状态量' | '派生量';
/** 一个量的定义填法 ＋ 一条变体违例（都由调用方给）。 */
export interface TemplateFill {
    readonly id: string;
    readonly family: QuantityFamily;
    readonly slots: {
        readonly [slot: string]: string;
    };
}
export interface TemplateFinding {
    readonly slot: string;
    readonly why: string;
    readonly source: string;
}
/** 旧槽名归一到正式槽名（同槽多名不改变项数）。 */
export declare function normalizeSlots(slots: TemplateFill['slots']): Readonly<Record<string, string>>;
/** 未填的槽（空串／纯空白＝没填）。**只查八槽**——`升`／`降` 不在其中，故派生量不会被误报（L140）。 */
export declare function missingSlots(fill: TemplateFill): readonly SlotName[];
/** 派生量变体的违例（`定义层.md` L140–L141）：填了它没有的「升」「降」，或时标填了具体刻度。 */
export declare function variantFindings(fill: TemplateFill): readonly TemplateFinding[];
