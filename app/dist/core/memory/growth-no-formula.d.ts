/**
 * core/memory/growth-no-formula.ts —— **「越成形越难被改」不需要新机制：那是模型的判断，不是代码的公式**（资产 `记忆系统.md` L549–L560）
 * 出处（原样句）：L549「## 而"越成形越难被改"**不需要新机制**」；L551「**相悖的事冲击变大、回退程度也变大——这两件都是模型的判断,不是代码的公式。**」；
 * L555「| **冲击有多大** | 模型读**核心记忆**——它知道那些事定义了她 |」；L556「| **该不该回退** | 模型决定核心记忆的替换 |」；
 * L558「> ⚠️ **不要给这件事写一个"阈值随成长上升"的公式。**」；L559「> **那是把一个语义判断硬写成数值——而"给参数正当,给结论越界"。**」
 * 本条补什么：改前 `grep -rn -E "越成形|阈值随成长" app/src --include=*.ts` ⇒ **0 命中** ⇒ 把语义判断硬写成数值，**代码不报错**。
 * 现在两个函数都**只判**——不建表、不写状态、不参与任何数值计算 ⇒ **不是写入口**。
 * 数值纪律（R9）：本文件**不含数值常量**；「阈值随成长上升」的量值本就不该存在（L558 禁令），故只拒收、**不代拟系数**。
 */
/** L549 原样句。 */
export declare const GROWTH_NO_NEW_MECHANISM = "\u800C\"\u8D8A\u6210\u5F62\u8D8A\u96BE\u88AB\u6539\"\u4E0D\u9700\u8981\u65B0\u673A\u5236";
/** L551 原样句（两个判断归模型，不是代码公式）。 */
export declare const GROWTH_JUDGEMENT_NOT_FORMULA = "\u76F8\u6096\u7684\u4E8B\u51B2\u51FB\u53D8\u5927\u3001\u56DE\u9000\u7A0B\u5EA6\u4E5F\u53D8\u5927\u2014\u2014\u8FD9\u4E24\u4EF6\u90FD\u662F\u6A21\u578B\u7684\u5224\u65AD,\u4E0D\u662F\u4EE3\u7801\u7684\u516C\u5F0F";
/** L558 原样禁令。 */
export declare const GROWTH_NO_THRESHOLD_FORMULA = "\u4E0D\u8981\u7ED9\u8FD9\u4EF6\u4E8B\u5199\u4E00\u4E2A\"\u9608\u503C\u968F\u6210\u957F\u4E0A\u5347\"\u7684\u516C\u5F0F";
/** L559 原样句（语义判断不许硬写成数值）。 */
export declare const SEMANTIC_JUDGEMENT_AS_NUMBER = "\u90A3\u662F\u628A\u4E00\u4E2A\u8BED\u4E49\u5224\u65AD\u786C\u5199\u6210\u6570\u503C\u2014\u2014\u800C\"\u7ED9\u53C2\u6570\u6B63\u5F53,\u7ED9\u7ED3\u8BBA\u8D8A\u754C\"";
/** L553–L556 表的两行（`line` 只作出处标注）。 */
export declare const GROWTH_JUDGEMENTS: readonly [{
    readonly what: "冲击有多大";
    readonly by: "模型";
    readonly basis: "模型读核心记忆——它知道那些事定义了她";
    readonly line: 555;
}, {
    readonly what: "该不该回退";
    readonly by: "模型";
    readonly basis: "模型决定核心记忆的替换";
    readonly line: 556;
}];
/** 一次「阈值随成长上升」式的参数申报：`name`＝参数名，`drivenBy`＝它声称由什么驱动。 */
export interface GrowthFormulaSpec {
    readonly name: string;
    readonly drivenBy: string;
}
/** 一次「谁判断」的申报（L553–L556 只登记两件事）。 */
export interface GrowthJudgementSpec {
    readonly what: string;
    readonly by: string;
}
/**
 * 拒收「阈值随成长上升」的公式（L558）。`drivenBy === '成长值'` ⇒ **抛错**；`name` 空 ⇒ **抛错**。
 * **不是**数值计算：本函数不产出任何系数。
 */
export declare function requireNoGrowthThresholdFormula(spec: GrowthFormulaSpec): string;
/** 判断方必须是**模型**（L555／L556）。判断项不在两行之内 ⇒ **抛错**（不代拟第三件）。 */
export declare function requireModelJudgement(spec: GrowthJudgementSpec): string;
