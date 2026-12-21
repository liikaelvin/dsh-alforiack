/**
 * core/compile/param-ranges.ts —— **29 项「区间／带」数据**（`task-67`；④＝「乙」落地）
 *
 * ## 与既有形状层的关系（**语义不改**）
 * `./attachment.ts` 的 `defaultValues` **恒为 `null`**（那是"**点值**未定"的语义，由 `Q-011` 决定）。
 * 本文件**并列新增**：给的是**区间／带**（`{low, high, …}`），**不是点值** ⇒
 * **既不改 `defaultValues` 的语义、也不填任何点值**；**不取中点**。
 *
 * ## 依据面（本文件的每一行都可追）
 * `team/spec-param-basis.md`（`task-66`，`36674226…`／115 行）：
 * - **§2 逐项四栏**（第 35–65 行）—— 范围／方向／能否用外部参照带／归类；
 * - **§3 区间形态统一**（第 71–79 行）—— `{low, high, basisKind, basisRef, note}` 与**三种 `basisKind` 枚举**；
 * - **§4② 处置**（第 91–99 行）—— 3 项"不给数"的**触发条件**；
 * - **§1 外部参照带硬边界**（第 13–26 行）—— **只许 #5／#6**、**换算假设**、**不得笛卡尔插值**。
 * **开闭未载**（第 79 行）⇒ 照资产原样写 `0 – 1`／`−1 – +1`，**不替它解释开闭**。
 *
 * ## 本文件**不做**什么
 * 不落点值（那是"默认值"的事）；不声称"默认值已定"；不发明第四种 `basisKind`。
 */
/** **`basisKind` 枚举**（**只有三种**；依据 `team/spec-param-basis.md` 第 74–77 行）。 */
export declare const PARAM_RANGE_BASIS_KINDS: readonly ["documented-direction", "external-norm-band", "team-constructed"];
export type ParamRangeBasisKind = (typeof PARAM_RANGE_BASIS_KINDS)[number];
/** 一项「区间／带」。 */
export interface ParamRangeBand {
    /** 清单序号（`app/data/parameters.json` 的 `index`；**区间／带桶只用 1–29**，见 `PARAM_RANGE_ENUMS`）。 */
    readonly index: number;
    readonly id: string;
    readonly low: number;
    readonly high: number;
    readonly basisKind: ParamRangeBasisKind;
    /** **必须能追到** `team/spec-param-basis.md` 的行或编号（G9 判据）。 */
    readonly basisRef: string;
    readonly note: string;
}
/** 一项「不给数」的登记（**只写触发条件，不得填数**）。 */
export interface ParamRangeGap {
    readonly index: number;
    readonly id: string;
    readonly what: string;
    readonly trigger: string;
}
/** **26 项区间／带**（#20／#21／#29 不在本表，见 `PARAM_RANGE_GAPS`）。 */
export declare const PARAM_RANGE_BANDS: readonly ParamRangeBand[];
/** **3 项"不给数"**（**只登记触发条件**；依据 §4② 第 93–94／99 行）。 */
export declare const PARAM_RANGE_GAPS: readonly ParamRangeGap[];
/** 一项「**枚举**」（**既不是区间、也不是缺口**；`task-164`：世界两维）。 */
export interface ParamRangeEnum {
    /** 清单序号（`app/data/parameters.json` 的 `index`；本桶＝**30／31**）。 */
    readonly index: number;
    readonly id: string;
    /** 该维的**取值逐字**（4 类；`世界标签库.md` §一／§二，经 `team/spec-world-params.md` §1 转引）。 */
    readonly values: readonly string[];
    /** 依据（可追的团队规格行号）。 */
    readonly basisRef: string;
    readonly note: string;
}
/**
 * **2 项枚举**（`task-164`）：世界两维 `env_nature`／`env_civ`。
 *
 * - **为什么单列一桶**：它们是**枚举**（4 选 1），**没有数值区间**（`team/spec-world-params.md` §4：
 *   `basisKind` 属 `documented-direction`，但**本桶不是区间桶**）——**不得把它们塞进 `BANDS`／`GAPS`**
 *   （塞进去会让"26 项区间"和"3 项不给数"两个口径同时失真）。
 * - **取值不在这里重写**：单一真相源＝`./world.js`（**逐字**照抄资产类型名）。
 */
export declare const PARAM_RANGE_ENUMS: readonly ParamRangeEnum[];
/**
 * **三桶合计**（口径：`区间 26 ＋ 缺口 3 ＋ 枚举 2 ＝ 31 ＝ 参数表项数`）。
 * ⚠️ **16 是组合数，不是参数数**（`spec-world-params.md` §3）。
 */
export declare const PARAM_RANGE_TOTAL: {
    readonly bands: number;
    readonly gaps: number;
    readonly enums: number;
    readonly total: number;
};
/** 本文件**明确不做**的事（防误读）。 */
export declare const PARAM_RANGE_NOT_DONE: readonly string[];
/**
 * ## `task-164` 追加登记（R-031：**改前 → 改后**）
 *
 * - **改前**：本文件只有两桶 —— `PARAM_RANGE_BANDS`（**26 项**区间／带）＋ `PARAM_RANGE_GAPS`（**3 项**不给数）；
 *   合计 29 ＝ 参数表项数。
 * - **改后**：追加 **`PARAM_RANGE_ENUMS`（2 项枚举）**＝世界两维 `env_nature`／`env_civ`
 *   （依据 `team/spec-world-params.md` **§2**「参数表 **29 → 31**」／**§4**「**强制必选、无默认值**」；
 *   类型名逐字来自该件 §1，引 `世界标签库.md` §一／§二）；**新增 `PARAM_RANGE_TOTAL`** 记录三桶合计。
 * - **口径不变（不是放宽）**：**枚举项不进 `BANDS`、不进 `GAPS`**；
 *   **`BANDS` 仍恰 26、`GAPS` 仍恰 3**；判据条数、每条断言强度、三种 `basisKind` 枚举**都未动**。
 * - **为什么单列第三桶**：枚举（4 选 1）**既没有数值区间、也不是"文档没给数"**——塞进任一只会让那个口径失真。
 */
export { PARAM_RANGE_DERIVED, PARAM_RANGE_DERIVED_TOTAL, PARAM_RANGE_PENDING_CHOICES, } from './param-ranges-derived.js';
export type { ParamRangeDerived, ParamRangePendingChoice } from './param-ranges-derived.js';
