/**
 * core/memory/mood-quantities.ts —— **三个情绪字段**：`mem_weight` ／ `mem_mood` ／ `mem_mood_now`
 * （资产 `记忆系统.md` **L66–92**）
 *
 * ## 出处（原样句）
 * - L70「**`mem_weight`(分量)** ｜ **编码时她有多激动 → 这条记忆有多重** ｜ 遗忘曲线 · 核心记忆筛选」
 * - L71「**`mem_mood`(当时的心情)** ｜ **编码时她是什么情绪** —— **快照,不再改** ｜ 她自己说「当时」的那一面」
 * - L72「**`mem_mood_now`(此刻的感受)** ｜ **每一次提取时,按她**当下**的状态重算** ｜ **检索打分** · 注入」
 * - L89「**检索打分读的是 `mem_mood_now`,不是 `mem_mood`。**」
 * - L91「**`mem_mood` 只是**当时那一下的快照**,它会随着她现在的状态被重写。**」（「重写」的是 `mem_mood_now`，见 L72）
 * - 判定出处：`design-diff-memory.md` **#9**（缺失／修代码／中，原话「三字段及其写入／重算通路全缺」）；
 *   `design-code-pending-master.md` MEM 片「L66~L74︱N｜mem_weight…｜/」「L73~L74·L89~L92︱N｜mem_mood…｜/」。
 *
 * ## 本条补的是什么（C 类 · 不必新取值）
 * 改前：`grep -rn -E "mem_weight|memWeight|mem_mood|mood_now" app/src app/selfcheck` ⇒ **0 命中**
 * （`design-diff-memory.md` #9 的检索记录）—— 三个字段的写入／重算通路整节无落点。
 *
 * ## 数值纪律（R9）
 * 本文件**不含任何数值**：`mem_weight`／`mem_mood` 由**编码方**（评价侧）传入；
 * `mem_mood_now` 的「重算」**形式文档未载**（L72 只说「按她当下的状态重算」）⇒ **由调用方传 `recompute` 回函数**；
 * 缺任一 ⇒ `undetermined`（**不补 0／不补默认情绪／不退回 `mem_mood`**）。
 */
import type { Resolved } from '../../types/numeric.js';
/** 三个字段名（与资产 L70–72 表同字面）。 */
export declare const MOOD_FIELDS: readonly ["mem_weight", "mem_mood", "mem_mood_now"];
export type MoodField = (typeof MOOD_FIELDS)[number];
/** 各字段的**读者**（资产 L70–72「谁读它」栏原样）。 */
export declare const MOOD_READERS: Readonly<Record<MoodField, string>>;
/** 检索打分的**唯一**输入字段（L89）。 */
export declare const MOOD_SCORE_FIELD: MoodField;
/** 打分字段规矩（随产出报出的原样声明）。 */
export declare const MOOD_SCORE_RULE = "\u68C0\u7D22\u6253\u5206\u8BFB\u7684\u662F mem_mood_now,\u4E0D\u662F mem_mood(\u8D44\u4EA7 L89)";
/** 快照规矩（`mem_mood` 是快照，被重算的是 `mem_mood_now`）。 */
export declare const MOOD_SNAPSHOT_RULE = "mem_mood \u662F\u7F16\u7801\u65F6\u90A3\u4E00\u4E0B\u7684\u5FEB\u7167(\u4E0D\u518D\u6539,L71/L91);\u6BCF\u6B21\u63D0\u53D6\u91CD\u7B97\u7684\u662F mem_mood_now(L72)";
/** 一条记忆上的三个情绪字段；**缺即缺席**（不是 `undefined` 顶上去的假值）。 */
export interface MoodQuantities<TMood = unknown> {
    readonly memWeight?: number;
    readonly memMood?: TMood;
    readonly memMoodNow?: TMood;
}
/**
 * **编码时**给出分量与心情快照（L70–71）。
 * 缺 `mem_weight` ／ 缺 `mem_mood` ⇒ `undetermined`（**不补 0、不补默认情绪**）。
 */
export declare function encodeMood<TMood>(input: {
    readonly memWeight?: number;
    readonly memMood?: TMood;
}): Resolved<{
    readonly memWeight: number;
    readonly memMood: TMood;
}>;
/**
 * **检索打分的输入**：只认 `mem_mood_now`（L89）。
 *
 * - `field` 不是 `mem_mood_now`（典型：传了 `mem_mood`）⇒ **抛错**；
 * - `value` 缺席 ⇒ `undetermined`（**不退回 `mem_mood`**：那正是 L89 禁掉的做法）。
 */
export declare function scoreInputFrom<TMood>(input: {
    readonly field: string;
    readonly value?: TMood;
}): Resolved<TMood>;
/**
 * **每一次提取**：按她当下的状态重算 `mem_mood_now`（L72）；`mem_mood` **一字不动**（L71/L91）。
 *
 * - `recompute` 缺席 ⇒ `undetermined`（「重算」的形式文档未载 ⇒ 不代拟）；
 * - 回函数返回 `undefined` ⇒ **抛错**（缺值走 `undetermined` 分支，不许把字段顶成空）。
 */
export declare function recomputeMoodNow<TMood>(quantities: MoodQuantities<TMood>, recompute?: (snapshot: MoodQuantities<TMood>) => TMood): Resolved<MoodQuantities<TMood>>;
