/**
 * adapters/window-boundary.ts —— 〔R58〕**短期窗口的边界＝「未整理段」**
 *
 * ## 所有者裁定（R58 简报逐字）
 * 「N 依赖于整理。没整理的都算在短期记忆内部。」
 * ⇒ 窗口样本**不再**按「最近 N 轮（20–30）或 24 小时」取（`参数清单.md` #32 已标废止），
 * 改成**上一次整理之后到现在的全部对话轮次**。边界由整理完成时落下的一格标记给出。
 *
 * ## 这一格在哪（复用还是新增）
 * 断面（`core/snapshot.ts`）里**没有**等价的既有字段：`character.windowHistory` 是样本本身、
 * `character.restingDrift`／`proactive` 是别的读数，都不记「上次整理到哪」。
 * ⇒ 新增一格 `character.lastTidyAt`（形态 `{at, atEpochSeconds, daypartKey}`），
 * 与 `windowHistory`／`restingDrift` 同款处理：**不在** `CHARACTER_SECTIONS` 里（缺它不记 `gaps`：
 * 还没整理过不是缺项），但 `ordered()` 单独搬一行 ⇒ 真的落盘、每轮写回不丢。
 *
 * ## 本件只做三件事（一行算式都不写）
 * 1. `readTidyBoundary(raw)`：从断面原始对象读那一格（坏形状**抛**，不静默当「没有边界」）；
 * 2. `untidiedSamples(history, boundary)`：按边界筛样本（`缺口`：没有边界 ⇒ 全部样本都算未整理）；
 * 3. `tidyMarkerOf`／`tidyGapOf`：整理完成／失败时要落进断面的那两个对象（**不写盘**，写口仍在入口）。
 *
 * ## 纪律
 * - 边界**只由整理完成**产生（`daypart-tidy-wire.ts` 在整理成功后落）；
 *   整理失败**不落标记** ⇒ 未整理段原样保留、下一个时段继续尝试（简报 ②）；
 * - 比较用**毫秒**（`sample.atEpochSeconds * 1000 > boundary.at`）：整理时刻 `now` 是毫秒，
 *   样本只到秒 ⇒ 不拿秒级截断去猜边界。
 */
import type { WindowSample } from '../types/emotion.js';
/** 断面里那一格的键（`character.lastTidyAt`）。 */
export declare const LAST_TIDY_KEY = "lastTidyAt";
/** 失败缺口那一格（`character.lastTidyGap`；只留最近一条，不累积）。 */
export declare const LAST_TIDY_GAP_KEY = "lastTidyGap";
/** 整理边界：`at`＝整理完成时刻（epoch 毫秒）；`daypartKey`＝被整理掉的时段键（幂等键）。 */
export interface TidyBoundary {
    readonly at: number;
    readonly atEpochSeconds: number;
    readonly daypartKey: string;
}
/**
 * 读断面的整理边界。
 * - 断面原始对象为 `null`（缺文件）／没有这一格 ⇒ `null`（**不是错误**：一次都还没整理过）；
 * - 有这一格但形状坏（非对象／`at` 非有限数／时段键空）⇒ **抛**（坏块不静默当「没有边界」）。
 */
export declare function readTidyBoundary(snapshotRaw: Record<string, unknown> | null): TidyBoundary | null;
/**
 * **未整理段取样**：保留「上一次整理之后」的样本（`atEpochSeconds * 1000 > boundary.at`）。
 *
 * 没有边界（一次都没整理过）⇒ **全部样本都算未整理**（所有者裁定的字面读法：
 * 没整理的都算在短期记忆内部；此时整段历史都是未整理段）。
 * 顺序原样保留（`selectWindow` 与四量都按入参顺序读首个／末个有效值）。
 */
export declare function untidiedSamples(history: readonly WindowSample[], boundary: TidyBoundary | null): readonly WindowSample[];
/** 整理成功要落进断面的那一格（`{character:{lastTidyAt:{at, atEpochSeconds, daypartKey}}}`）。 */
export declare function tidyMarkerOf(input: {
    readonly at: number;
    readonly daypartKey: string;
}): Record<string, unknown>;
/** 整理失败要落进断面的那一条缺口（`{character:{lastTidyGap:{at, gap}}}`；只留最近一条）。 */
export declare function tidyGapOf(input: {
    readonly at: number;
    readonly gap: string;
}): Record<string, unknown>;
