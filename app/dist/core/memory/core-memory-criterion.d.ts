/**
 * core/memory/core-memory-criterion.ts —— **核心记忆的判据：不是「最重要的记忆」，是「定义她是谁的时刻」**
 * （资产 `记忆系统.md` L372–L380，§6.3 三级巩固 末行 ＋ 其下注解）
 *
 * ## 出处（原样句）
 * - L376（表行）「| **核心** | 20 | 高 | **几乎不可遗忘,定义"她是谁"的时刻** |」
 * - L378「> **"核心记忆 = 定义她是谁的时刻"** 这一句很重要。」
 * - L379「> 它把记忆的等级与人物的身份直接挂钩——」
 * - L380「> **核心记忆不是"最重要的记忆",是"她之所以是她的那些记忆"。**」
 *
 * ## 本条补的是什么（C 类 · 不必新取值）
 * 改前：`grep -rn -E "定义她是谁|最重要的记忆|几乎不可遗忘" app/src --include=*.ts` ⇒ **0 命中**
 *   ⇒ 核心记忆的**入选判据**无处可查：调用方可以把「重要性最高／分数排序」当作选核心记忆的依据，**代码不报错**。
 *   （既有落点只覆盖「上限 ≤ 5」与「替换由模型决定」：`core-memory-table.ts`；**未**覆盖「按什么算核心」。）
 * 现在：`requireCoreMemoryCriterion` 只**判**，不建表、不写状态 ⇒ **不是写入口**。
 *
 * ## 数值纪律（R9）
 * 本文件**不含任何数值常量**：档位值（100／60／20）属 `consolidation-level.ts`／`consolidation.ts` 既有落点，
 * 本件**不重抄、不改**。拒收依据＝L380 原样句（「不是最重要的记忆」），**不是**本件自定的阈值。
 */
/** L378 原样句。 */
export declare const CORE_MEMORY_DEFINITION = "\u6838\u5FC3\u8BB0\u5FC6 = \u5B9A\u4E49\u5979\u662F\u8C01\u7684\u65F6\u523B";
/** L380 原样句（拒收「按最重要」）。 */
export declare const CORE_MEMORY_NOT_MOST_IMPORTANT = "\u6838\u5FC3\u8BB0\u5FC6\u4E0D\u662F\"\u6700\u91CD\u8981\u7684\u8BB0\u5FC6\",\u662F\"\u5979\u4E4B\u6240\u4EE5\u662F\u5979\u7684\u90A3\u4E9B\u8BB0\u5FC6\"";
/** L376 表行的说明列原样字面。 */
export declare const CORE_MEMORY_NEAR_UNFORGETTABLE = "\u51E0\u4E4E\u4E0D\u53EF\u9057\u5FD8,\u5B9A\u4E49\"\u5979\u662F\u8C01\"\u7684\u65F6\u523B";
/** 一次核心记忆入选的申报：`basis`＝凭什么算核心；`selectedByRanking`＝是否按重要性／分数排序选出。 */
export interface CoreMemoryCriterion {
    readonly basis: string;
    readonly selectedByRanking: boolean;
}
/**
 * 核对核心记忆的入选依据（**只判、不写**）。
 * - `selectedByRanking: true`（按重要性／分数排序选）⇒ **抛错**（L380「不是最重要的记忆」）；
 * - `basis` 空／非字符串 ⇒ **抛错**（依据不得留空顶替）；
 * - 其余 ⇒ 原样返回 L378 的定义句。
 */
export declare function requireCoreMemoryCriterion(criterion: CoreMemoryCriterion): string;
