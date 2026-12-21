/**
 * core/memory/oblivion.ts —— **遗忘度 → 模糊状态**（资产 `记忆系统.md` **L215·L319–321·L713–715**）
 *
 * ## 出处（原样句）
 * - L215「**遗忘度** ｜ **0–100**,随时间上升」
 * - L319「每条记忆的**遗忘度**按艾宾浩斯曲线随时间上升。」
 * - L321「**遗忘度超过阈值(如 70)→ 进入模糊状态**:不再被精准检索,但**可能被情感共鸣偶然触发**。」
 * - L715（表行）「**常规检索** ｜ 只有**未模糊**的记忆(遗忘度未超阈值)」（同节标题 L713「11.1 模糊记忆:不进常规检索,只被情感共鸣唤起」）
 * - 判定出处：`design-diff-memory.md` **#13**（缺失／修代码／中，原话「字段不存在 ⇒ 阈值无宿主，模糊通道无落点」）；
 *   `design-code-pending-master.md` MEM 片「L214·L318~L320︱N｜遗忘度 0–100 ＋ 超阈值（如 70）进模糊状态｜/」。
 *
 * ## 本条补的是什么（C 类 · 不必新取值）
 * 改前：`grep -rn -E "遗忘度|fuzzy|模糊" app/src` ⇒ 仅 `param-ranges-derived.ts` 的注释与单位串 ⇒ 模糊通道**无落点**。
 *
 * ## 数值纪律（R9）
 * - 值域 `0–100`＝**资产 L215 原样句所载** ⇒ 越界**抛错**（不静默夹住）；
 * - **阈值没有点值**：L321 写的是「(如 70)」＝**举例** ⇒ **由调用方传入**；缺 ⇒ `undetermined`（**不自定 70**）；
 * - 遗忘度本身（曲线形状／三参）不在本文件：**由调用方按已定口径算出后传入**，本文件不发明形状。
 */
import type { Resolved } from '../../types/numeric.js';
/** 值域（资产 L215 原样句「**遗忘度** ｜ **0–100**,随时间上升」）。 */
export declare const FORGETTING_MIN = 0;
export declare const FORGETTING_MAX = 100;
/** 阈值口径声明（`如 70` 是**举例**，不是点值 ⇒ 必须由调用方给）。 */
export declare const OBLIVION_THRESHOLD_KIND = "\u9608\u503C\u6587\u6863\u53EA\u7ED9\u4E3E\u4F8B\u300C(\u5982 70)\u300D(L321)\u21D2 \u7531\u8C03\u7528\u65B9\u4F20\u5165,\u672C\u4EF6\u4E0D\u81EA\u5B9A";
/** 常规检索口径（资产 L715 表行原样）。 */
export declare const PRECISE_RETRIEVAL_RULE = "\u5E38\u89C4\u68C0\u7D22:\u53EA\u6709\u672A\u6A21\u7CCA\u7684\u8BB0\u5FC6(\u9057\u5FD8\u5EA6\u672A\u8D85\u9608\u503C)(L715)";
/** 一次模糊判定。 */
export interface FuzzyState {
    readonly forgetting: number;
    readonly threshold: number;
    /** 是否**超过**阈值（严格大于：L321「超过阈值」）。 */
    readonly fuzzy: boolean;
    /** 常规检索能否进（L715：只有未模糊的进）。 */
    readonly preciseRetrievable: boolean;
    /** 是否只剩「情感共鸣」通道（L321「可能被情感共鸣偶然触发」）。 */
    readonly resonanceOnly: boolean;
    readonly thresholdKind: string;
}
/** 单条的模糊判定。`forgetting` 缺席 ⇒ `undetermined`；越界 ⇒ **抛错**；`threshold` 缺席 ⇒ `undetermined`。 */
export declare function fuzzyState(forgetting: number | undefined, threshold: number | undefined): Resolved<FuzzyState>;
/**
 * **常规检索的入口过滤**（L715「只有未模糊的记忆」）。
 *
 * 三种情况**分列**，不混：可进(`retrievable`)／已模糊(`blurred`)／遗忘度未定(`unknown`)；
 * 未定者**不放行**（放行 ＝ 把「不知道」当成「清晰」）。
 */
export declare function preciseRetrieval<T extends {
    readonly id: string;
}>(entries: readonly T[], forgettingOf: (entry: T) => number | undefined, threshold: number | undefined): Resolved<{
    readonly threshold: number;
    readonly retrievable: readonly T[];
    readonly blurred: readonly T[];
    readonly unknown: readonly string[];
}>;
