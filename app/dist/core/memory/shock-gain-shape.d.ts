/**
 * core/memory/shock-gain-shape.ts —— **「冲击」的形状＝一个增益函数**（资产 `记忆系统.md` **L50–59**，§〇·五）
 *
 * ## 出处（原样句）
 * - L54「| 一个**事件触发器**(某维 ≥ θ 就记一条) | **一个增益函数**(非单调,有上限) |」
 * - L55「| 由**负性维度**定义 | **`emo_arousal` 为主**;负性效价做**修正项** |」
 * - L58「**唤起增强是**自动的**、分心任务下仍在;效价增强依赖受控编码、一分心就消失。**」
 * - L59「**所以把"冲击"完全压在负性维度上,会丢掉最稳的那条机制。**」
 * - 判定出处：本节**未登记**在 `design-code-pending-master.md`／`design-code-memory.md`；
 *   本单先查后写：`grep -rn "共同上游|编码后|损害" app/src` ⇒ **0 命中**（`emo_arousal` 只在
 *   `core/numeric/vad.ts` 作情绪侧量，**未**接到记忆写入的增益上）。
 *
 * ## 数值纪律（R9）
 * 本文件**不含任何数值**：L54 明写增益函数「**有上限**」而**上限值文档未载** ⇒
 * 由**调用方**传 `cap`；缺 ⇒ 抛错（不代拟、也不许当作「无上限」）。
 */
/** 形状声明（L52–54 的「改」栏原样）。 */
export declare const SHOCK_SHAPE_NOTE = "\u300C\u51B2\u51FB\u300D\uFF1D\u4E00\u4E2A\u589E\u76CA\u51FD\u6570(\u975E\u5355\u8C03,\u6709\u4E0A\u9650),\u4E0D\u662F\u300C\u67D0\u7EF4 \u2265 \u03B8 \u5C31\u8BB0\u4E00\u6761\u300D\u7684\u4E8B\u4EF6\u89E6\u53D1\u5668(L54)";
/** 主项（L55「**`emo_arousal`** 为主」）── 不许把负性维度当主项（L59）。 */
export declare const SHOCK_PRIMARY_TERM = "emo_arousal";
/** 修正项（L55「负性效价做**修正项**」）。 */
export declare const SHOCK_CORRECTION_TERM = "\u8D1F\u6027\u6548\u4EF7";
/**
 * 判据：冲击的两个项必须**主辅分明**——主项＝`emo_arousal`、负性效价只做修正项。
 * 主项换成负性维度（或任一栏缺席）⇒ **抛错**（L55／L59）。
 */
export declare function requireShockTerms(input: {
    readonly primary?: string;
    readonly correction?: string;
}): {
    readonly primary: string;
    readonly correction: string;
};
/** 判据：L54「有上限」——`cap` 必须由调用方给出有限数；缺／非有限 ⇒ **抛错**（上限值文档未载）。 */
export declare function requireGainCap(cap?: number): number;
