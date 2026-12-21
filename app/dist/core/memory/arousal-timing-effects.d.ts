/**
 * core/memory/arousal-timing-effects.ts —— **唤起增益不是单调的：按发生时机分档**
 * （资产 `记忆系统.md` **L37–45**，§〇·五）
 *
 * ## 出处（原样句）
 * - L39「**原写「过阈就增强」。文献说不是:**」
 * - L43「| 编码**前 / 中** | **损害** —— 除非间隔极短且材料与它直接相关 |」
 * - L44「| 编码**后** | **增强** |」
 * - L45「| **提取**时 | **一律损害** |」
 * - 判定出处：本节**未登记**在 `design-code-pending-master.md`／`design-code-memory.md`；
 *   本单先查后写：`grep -rn "编码后|损害" app/src` ⇒ **0 命中**。
 *
 * ## 数值纪律（R9）
 * 本文件**不含任何数值**：L43 的例外条件是「间隔极短且材料与它直接相关」——
 * **「极短」的量值文档未载** ⇒ 本文件**不代拟秒数**，只要求调用方把两项条件同时给成 `true`。
 */
/** 时机 → 效应（L43–45 三行**逐行照抄**，时机字面＝表首列原样）。 */
export declare const AROUSAL_TIMING_ROWS: readonly {
    readonly timing: string;
    readonly effect: '损害' | '增强';
}[];
/** L45 的强调：**提取时一律损害**——「编码后」那档的增强**不**救得了提取。 */
export declare const EXTRACTION_ALWAYS_HARMFUL = "\u63D0\u53D6\u65F6\u4E00\u5F8B\u635F\u5BB3(L45)\u2014\u2014\u54EA\u6015\u5524\u8D77\u53D1\u751F\u5728\u7F16\u7801\u540E(L44 \u7684\u589E\u5F3A\u6863)";
/** 判据：时机取「损害／增强」，时机不在三档之内 ⇒ **抛错**（不许按「增强」兜底）。 */
export declare function arousalEffectAt(timing: string): '损害' | '增强';
/** L43 例外的**唯一**形式：间隔极短 ＋ 材料与它直接相关；两项必须由调用方同时给出（值未载）。 */
export declare function requireEncodingHarmException(basis: {
    readonly intervalExtremelyShort?: boolean;
    readonly materialDirectlyRelated?: boolean;
}): {
    readonly intervalExtremelyShort: true;
    readonly materialDirectlyRelated: true;
};
