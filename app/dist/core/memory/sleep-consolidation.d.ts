/**
 * core/memory/sleep-consolidation.ts —— **睡眠巩固模拟**（资产 `记忆系统.md` **L382–388**，节标题 §6.4）
 *
 * ## 出处（原样句）
 * - L384「**触发**：**长时间未互动后再次唤醒**时，执行一次「睡眠巩固」。」
 * - L386「**动作**：」
 * - L387「- 对**高情感强度**的记忆进行**强化**」
 * - L388「- 对**低强度**的进行**衰减**」
 * - L379–380（§5.4 尾部）「研究表明：**睡眠**与**应激 / 唤醒**可以帮助标记重要记忆，使其在睡眠中得到**选择性巩固**。」
 * - 判定出处：`design-code-pending-master.md` MEM 片「L381~L387︱N｜睡眠巩固模拟｜/」（落点 `/`）。
 *
 * ## 本条补的是什么（C 类 · 不必新取值）
 * 改前：`core/memory` 下「睡眠」**0 命中**（`consolidation.ts` 走的是「巩固 → 上限 `Cap`」三级门槛那条路）⇒
 *   §6.4 的两支动作无落点。
 * 现在：`simulateSleepConsolidation()` 把两支动作**在同一次调用里各归其位**，
 *   并把「被强化／被衰减／不动」三类 id **分栏留档**（不静默丢）。
 *
 * ## 数值纪律（R9）
 * 本文件**不含任何数值常量**：
 * - 「高情感强度」的门槛**文档未载点值**（L387 只写「高情感强度」）⇒ **不判阈值**：
 *   分支由调用方传入的 `isHighIntensity(entry)` **显式给定**；**缺 ⇒ 结果 `undetermined`**（不代拟门槛）;
 * - 强化的倍率、衰减的倍率（`strengthenFactor` / `attenuateFactor`）同样**由调用方给**;
 * - 本函数**不读** `Entry` 上的任何强度字段（资产未把「情感强度」定为 `MemoryEntry` 的字段）⇒
 *   没有「缺值 ⇒ 补 0」的余地。
 */
import type { Resolved } from '../../types/numeric.js';
import type { MemoryEntry } from '../../types/memory.js';
/** 一次睡眠巩固的参数（**全部由调用方给**；本文件不自带任何默认值）。 */
export interface SleepConsolidationInput {
    readonly library: readonly MemoryEntry[];
    /**
     * 该条是否属「高情感强度」（资产 L387）。
     * **门槛的点值文档未载** ⇒ 判定**由调用方给**；缺 ⇒ 整个结果 `undetermined`（本函数不代拟门槛）。
     */
    readonly isHighIntensity?: (entry: MemoryEntry) => boolean;
    /** 强化倍率（资产 L387「强化」；缺 ⇒ `undetermined`）。 */
    readonly strengthenFactor?: number;
    /** 衰减倍率（资产 L388「衰减」；缺 ⇒ `undetermined`）。 */
    readonly attenuateFactor?: number;
}
/** 一条的改动留档。 */
export interface SleepConsolidationChange {
    readonly id: string;
    readonly branch: '强化' | '衰减';
    readonly activationBefore: number;
    readonly activationAfter: number;
    /** 变动量（＝绝对值；资产只写「强化／衰减」的**方向**，本字段只做读数留档）。 */
    readonly delta: number;
}
/** 一次睡眠巩固的结果。 */
export interface SleepConsolidationOutcome {
    readonly changes: readonly SleepConsolidationChange[];
    /** 未被这两支碰到的 id（含调用方标为不可动者）——如实列名。 */
    readonly untouchedIds: readonly string[];
    readonly strengthenedIds: readonly string[];
    readonly attenuatedIds: readonly string[];
    /** 触发口径声明（资产 L384 原样）。 */
    readonly triggerNote: string;
}
/** 触发口径声明（资产 L384 原样句）。 */
export declare const SLEEP_CONSOLIDATION_TRIGGER = "\u957F\u65F6\u95F4\u672A\u4E92\u52A8\u540E\u518D\u6B21\u5524\u9192\u65F6\uFF0C\u6267\u884C\u4E00\u6B21\u300C\u7761\u7720\u5DE9\u56FA\u300D(L384)";
/**
 * **睡眠巩固**：对高情感强度的条目**强化**、对低强度的**衰减**（资产 L387–388）。
 *
 * 口径（**能真报错**）：
 * - `isHighIntensity`／`strengthenFactor`／`attenuateFactor` **任一缺** ⇒ 返回 `undetermined`
 *   （**不代拟门槛、不代拟倍率**）;
 * - 倍率为**非正**或非有限数 ⇒ **抛错**（强化/衰减的**方向**由资产 L387–388 定：倍率必须 > 0）;
 * - 结果非有限数 ⇒ **抛错**（不产出 `NaN`／`Infinity` 当「读数」）。
 *
 * ⚠️ 本函数**不判定**「现在是不是睡眠巩固时机」（L384 的触发条件由调用方按真实时间判定）——
 *   它只做「两支动作」的形态与留档。
 *
 * @param safeToTouch 可选的**不可动**判据（返回 `true` ⇒ 该条原样保留、列进 `untouchedIds`）。
 */
export declare function simulateSleepConsolidation(input: SleepConsolidationInput, safeToTouch?: (entry: MemoryEntry) => boolean): {
    readonly library: readonly MemoryEntry[];
    readonly outcome: Resolved<SleepConsolidationOutcome>;
};
