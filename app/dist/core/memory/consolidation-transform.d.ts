/**
 * core/memory/consolidation-transform.ts —— **§6.1 巩固不是「保存」，是转化（短期 → 长期）**（资产 `记忆系统.md` L356–L360）
 *
 * ## 出处（原样句）
 * L358「## 6.1 巩固不是"保存",是转化」；L360「**从短期到长期的转化过程。**」
 *
 * ## 本条补的是什么
 * 改前：`grep -rn -E "转化|从短期到长期" app/src/core/memory` ⇒ **0 命中**（`复制` 只出现在 `consolidation-level.ts` 的注释里）⇒
 * 巩固可以被实现成「把短期条目原样抄一份进长期」（保存＝复制）而**代码不报错**。
 * 现在函数**只判**——不写库、不改条目 ⇒ **不是写入口**。
 *
 * ## 数值纪律（R9）
 * 本文件**不含数值常量**；资产只说「转化」这件事，时长／次数／阈值**文档未载 ⇒ 一律不代拟**。
 * ⚠️「同一条目不算转化」这一判据＝**我方推演**（依据 L358「不是保存」的字面），非所有者原话。
 */
/** L358 原样句（巩固不是保存，是转化）。 */
export declare const CONSOLIDATION_IS_TRANSFORM = "\u5DE9\u56FA\u4E0D\u662F\"\u4FDD\u5B58\",\u662F\u8F6C\u5316";
/** L360 原样句（方向：短期 → 长期）。 */
export declare const CONSOLIDATION_DIRECTION = "\u4ECE\u77ED\u671F\u5230\u957F\u671F\u7684\u8F6C\u5316\u8FC7\u7A0B";
/** 资产只认的巩固方式（L358 的「转化」）。 */
export declare const CONSOLIDATION_MODE = "\u8F6C\u5316";
/** 一次巩固申报：`from`／`to`＝转化前后形态，`mode`＝巩固方式。 */
export interface ConsolidationTransformSpec {
    readonly from: string;
    readonly to: string;
    readonly mode: string;
}
/**
 * 核对「巩固＝转化，不是保存」（**只判，不写**）。
 * - `mode !== '转化'`（含「保存」「复制」）⇒ **抛错**（L358）；
 * - `from`／`to` 空 ⇒ **抛错**（两端缺一即无转化，L360）；
 * - `from === to`（原样留存）⇒ **抛错**（同形＝保存，不是转化）。
 */
export declare function requireConsolidationTransform(spec: ConsolidationTransformSpec): string;
