/**
 * core/compile/param-ranges-derived.ts —— **「有据可推」与「文档已给区间」的落地登记**（`task-numerics`）
 *
 * ## 为什么单独一份（**纯搬迁，语义一字未改**）
 * 原 `./param-ranges.ts` 在 `task-numerics` 追加本节后**越 400 行结构红线**（586 行；判据＝
 * `app/selfcheck/check-code-health.mjs` ①）。本节**整块搬到这里**（原文照搬、逐字未改），
 * 由 `./param-ranges.ts` **再导出** ⇒ **对外导出面一字不变**
 * （`import { PARAM_RANGE_DERIVED } from '…/param-ranges.js'` 的调用方**无需改动**）。
 * **判据强度不变**：`check-param-ranges` 的 ①–⑨ 条、三桶期望值、三种 `basisKind` 枚举都未动。
 *
 * ## 依据（搬迁前原注释的出处，照录）
 * - `team/dsh/numeric-derivability-20261015.md`（可推性四态）；
 * - `team/dsh/numeric-intervals-20261015.md`（区间提案：三框架常数／情绪十维衰减／记忆遗忘与成长）。
 *
 * ## 口径（**不是放宽判据**；见搬迁前原注释第 1–6 条，原文已随本节搬运）
 */
import type { ParamRangeBasisKind } from './param-ranges.js';
/** 一条**落地登记**：与 `ParamRangeBand` 同形，但**不参与 `PARAM_RANGE_BANDS` 的三桶对账**
 *  （它们**不在** `app/data/parameters.json` 的 31 行里——不冒充参数表行、不撑大三桶合计）。 */
export interface ParamRangeDerived {
    readonly id: string;
    readonly low: number;
    readonly high: number;
    /** 单位（量纲）；**逐字写清，避免跨桶相减**。 */
    readonly unit: string;
    readonly basisKind: ParamRangeBasisKind;
    /** 依据出处（文件名＋行号）。 */
    readonly basisRef: string;
    /** 推导式（**有据可推**者必写；照录者写"照录"）。 */
    readonly formula: string;
    /** 是否由推导得出（`true`）还是照录文档／提案区间（`false`）。 */
    readonly derived: boolean;
    /** **点值型**（原文已给死值，`low`／`high` 只是跨度登记，不是估计区间）。 */
    readonly pointLike: boolean;
    readonly note: string;
}
/** 一条**待所有者定的选择**（**不得给区间**；只记"等哪一句"）。 */
export interface ParamRangePendingChoice {
    readonly id: string;
    /** 现状（保持未定）。 */
    readonly stillUndetermined: string;
    /** 等哪一句话。 */
    readonly awaitingOwner: string;
    readonly basisRef: string;
}
/**
 * **新增落地条目**（`task-numerics`；逐条带推导式与出处）。
 * ⚠️ 不落地的理由写在各条 `note` 与 `PARAM_RANGE_PENDING_CHOICES` 里；**不为变绿编数**。
 */
export declare const PARAM_RANGE_DERIVED: readonly ParamRangeDerived[];
/**
 * **保持未定**（`task-numerics` 明确不落）：**等所有者一句话**。
 * ⚠️ 本节**不是缺口桶**（缺口桶是 `PARAM_RANGE_GAPS`，逐条有触发条件）；
 * 本节只记「**已经查清为什么算不出来**」的那几处选择。
 */
export declare const PARAM_RANGE_PENDING_CHOICES: readonly ParamRangePendingChoice[];
/** **新增落地的计数**（供机检 ⑨ 与 `app/data/numeric-landing-20261015.json` 对账）。 */
export declare const PARAM_RANGE_DERIVED_TOTAL: {
    /** 由推导得出区间的条数。 */
    readonly derived: number;
    /** 照录文档／提案区间的条数。 */
    readonly recorded: number;
    /** 点值型（原文已给死值）的条数。 */
    readonly pointLike: number;
    /** 登记总条数。 */
    readonly total: number;
    /** **仍等所有者定**的选择条数。 */
    readonly pendingOwnerChoices: number;
};
