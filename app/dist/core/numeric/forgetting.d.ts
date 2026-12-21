/**
 * core/numeric/forgetting.ts —— **遗忘度 O(t) 与「检索 → 下降 ＋ 巩固封顶」（规格 A1-④2／④5）**
 *
 * ## 出处
 * - `记忆系统.md:319`「每条记忆的**遗忘度**按艾宾浩斯曲线随时间上升。」；
 *   同处表 `:310–313`（20 分钟 ~58% ｜ 1 小时 44.2% ｜ 1 天 33.7% ｜ 1 周 25%）＝**保留率**锚点；
 * - `:215`「遗忘度 ｜ 0–100，随时间上升」；`:306`「到最后保持水平不再降低」（端部平台）；
 * - `:338`「被频繁检索的记忆，**遗忘度下降**，甚至可能**升格为核心记忆**」；
 * - `参数清单.md:282` 三级上限（普通 100／重要 60／核心 20，✅ 已定）；
 * - 式子（**团队可自定＝量纲归一**）与判据逐条见 `app/reports/spec-a1-rest.md` §1.2／§1.5。
 *
 * ## 形状（本件实现的部分）
 * `R(t)`＝对 **`ln t`** 在四锚点上分段线性、端部取平台；`O(t) = 100·(1 − R(t))`；
 * `O_eff(t, n, cap) = O(t) − min( max(0, n·ρ), cap )`（`capScope: 'decrement'`，**PO-19 所有者裁定**「封顶只夹下降量」＝**默认**）；
 * `O_eff(t, n, cap) = min( max(0, O(t) − n·ρ), cap )`（`capScope: 'total'`，**旧字面式，显式传入仍可复算**）。
 *
 * ## PO-19（所有者 2026-10-16 批：「封顶**只夹下降量**」）
 * 原 `CONF-1`／`CONF-2`（`app/reports/impl-a1-rest.md` §3）即**夹总量**读法的两处后果：`n=0` 也会被压到 `cap`、
 * 且锚点上 `O_eff ≡ cap`。裁定读法取 `'decrement'`：**`n=0` ⇒ `O_eff = O(t)`**（夹的只是检索带来的下降量）。
 * ★ **本默认已切换**（`DEFAULT_CAP_SCOPE = 'decrement'`）：不传 `capScope` 即走裁定读法。旧字面式**不删**，
 * 由调用方显式传 `capScope: 'total'` 复算（`LEGACY_CAP_SCOPE_LITERAL`）；删除权归所有者。
 *
 * ## 未取值（**不给默认值、不写占位**）
 * - `ρ`（单次检索下降量）⇒ 必须由调用方传入；未传 ⇒ `undetermined`（`mem.retrieval_rho` 无既有登记 id，
 *   故复用 `requireNumber` 的说明位写明「未取值」，**本单不新增登记条目**）；
 * - 各级 `cap` 的**点值**已载（`参数清单.md:282`）⇒ 本件**不重写点值**，由调用方按等级传入。
 * - 曲线**闭式**（连续 λ）未载 ⇒ 本件**不给闭式**（PO-18 的三参形在 `./consolidation-curve.js`）。
 */
import type { Resolved } from '../../types/numeric.js';
/** 封顶作用域：`'decrement'`＝只夹下降量（**PO-19 裁定，本件默认**）；`'total'`＝夹总量（旧字面式，仅显式传入时用）。 */
export type CapScope = 'total' | 'decrement';
/** **PO-19 的产品默认口径**（所有者 2026-10-16 批「封顶只夹下降量」）：不传 `capScope` 即走它。 */
export declare const DEFAULT_CAP_SCOPE: CapScope;
/** 旧字面式（夹总量）的作用域名。它**保留可复算**（`app/selfcheck/check-a1-rest.mjs` 的 A1-④5-a 显式传它），但**不再是默认**。 */
export declare const LEGACY_CAP_SCOPE_LITERAL: CapScope;
/** 只夹下降量读法（`capScope: 'decrement'`）的算式（供判据独立复算用；产品路径走 `effectiveForgetting`）。
 *  `下降量 = max(0, n·ρ)`，**夹的是它**：`clamp(下降量, 0, cap)`；`O_eff = O − clamp(下降量, 0, cap)`。 */
export declare function effectiveForgettingDecrementOnly(forgetting: number, retrievals: number, rho: number, cap: number): number;
/** 保留率锚点：`minutes`（真实时间，分钟）／`retention`（`记忆系统.md:310–313` 照录）。 */
export declare const RETENTION_ANCHORS_MINUTES: readonly {
    readonly minutes: number;
    readonly retention: number;
}[];
/** `R(t >= 1 周)` 的平台值（`记忆系统.md:306`「不再降低」）。 */
export declare const RETENTION_PLATEAU = 0.25;
/** 首锚点之前**未载**（不臆造更快起始段）⇒ 取平台值外推；此常量为**标记**，不是取值。 */
export declare const RETENTION_HEAD_UNDETERMINED = true;
/** `R(t)`：`ln t` 分段线性，端部平台。`t` 单位＝**分钟**，`t <= 0` ⇒ 抛错。 */
export declare function retentionRatio(atMinutes: number): number;
/** `O(t) = 100·(1 − R(t))`（与 `记忆系统.md:215` 的 0–100 刻度对齐）。 */
export declare function forgettingDegree(atMinutes: number): number;
export interface EffectiveForgettingInputs {
    /** `O(t)`（0–100）。 */
    readonly forgetting: number;
    /** 该记忆**已被检索**的次数（写入路径不传 ⇒ `n=0`，写入不改遗忘度）。 */
    readonly retrievals: number;
    /** 单次检索的下降量 `ρ`（**未取值**；未传 ⇒ `undetermined`）。 */
    readonly rho: number | null | undefined;
    /** 该等级的上限 `cap`（`参数清单.md:282` 已载点值，由调用方传入）。 */
    readonly cap: number;
    /**
     * 封顶作用域（**PO-19**）：**不传 ⇒ `DEFAULT_CAP_SCOPE` ＝ `'decrement'`（所有者批「只夹下降量」）**；
     * 传 `'total'` ＝ 旧字面式（夹总量），仅供显式复算。
     */
    readonly capScope?: CapScope;
}
/**
 * `O_eff`。
 * - 不传 `capScope` ⇒ **`'decrement'`（PO-19 默认）** ⇒ `O − min( max(0, n·ρ), cap )`；
 * - `capScope: 'total'`（旧字面式，显式）⇒ `min( max(0, O − n·ρ), cap )`。
 *
 * `ρ < 0`、`n < 0` ⇒ 抛错；`cap` 非有限 ⇒ 抛错；`capScope` 不是两个枚举值之一 ⇒ 抛错。
 */
export declare function effectiveForgetting(inputs: EffectiveForgettingInputs): Resolved<number>;
