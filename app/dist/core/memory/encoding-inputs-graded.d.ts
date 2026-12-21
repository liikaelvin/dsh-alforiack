/**
 * core/memory/encoding-inputs-graded.ts —— **§8.2 三个输入各缺一项时她记得什么：三档递进（档位不可跳）**
 * （资产 `记忆系统.md` L454–L466）
 *
 * ## 出处（原样句，逐字）
 * L464「> **只有情感强度时,她会记得"当时很激动的事";**」
 * L465「> **加上重要性,她会记得"对她重要的关系事件";**」
 * L466「> **加上注意力,她会记得"她当时正挂心的事"。**」
 *
 * ## 本条补的是什么
 * 改前：`grep -rn -E "当时很激动的事|对她重要的关系事件|她当时正挂心的事" app/src/core/memory` ⇒ **0 命中**
 *   （`encoding-three-inputs.ts` 只登记 L456／L460–L462／L468 的**三项输入与「不是同义词」**，不登记 L464–L466 这条**档位到记忆内容的绑定**）
 *   ⇒ 实现可以把「加上注意力」这一档的记忆内容说成「当时很激动的事」、或跳过中间档直接取末档，**代码不报错**。
 *
 * ## 边界（不越权）
 * 本件**不声明**与 `encoding-three-inputs.ts` 的三项输入是同一层判据，也不声明档位与遗忘/巩固的关系；
 *   三项输入的名目归该件，本件只登记 L464–L466 的**递进与结果绑定**。
 *
 * ## 数值纪律（R9）
 * **不新增数值常量**：`454/464/465/466` 是**资产行号**；「一档／二档／三档」是**顺序位**，不是阈值或权重。
 */
/** L464–L466 原样：三档递进（`line` 只作出处标注；顺序照原文）。 */
export declare const ENCODING_GRADES: readonly [{
    readonly level: "只有情感强度";
    readonly remembers: "当时很激动的事";
    readonly line: 464;
}, {
    readonly level: "加上重要性";
    readonly remembers: "对她重要的关系事件";
    readonly line: 465;
}, {
    readonly level: "加上注意力";
    readonly remembers: "她当时正挂心的事";
    readonly line: 466;
}];
/** 一次档位申报：`level`＝档名，`remembers`＝该档登记的记忆内容。 */
export interface EncodingGradeSpec {
    readonly level: string;
    readonly remembers: string;
}
/**
 * 档位与记忆内容的核对（L464–L466，**只判**）。
 * - 档名不在三档内（自造第四档／近义改写）⇒ **抛错**；
 * - 该档登记的内容与表行不同字面（错档／串档）⇒ **抛错**；
 * - 跳档（申报了末档却没有它的前序档）⇒ **抛错**（原文是「只有…／加上…／加上…」的递进）。
 */
export declare function requireEncodingGrade(spec: EncodingGradeSpec, preceding?: readonly string[]): string;
