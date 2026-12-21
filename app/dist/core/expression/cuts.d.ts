/**
 * core/expression/cuts.ts —— **档位切点的唯一装载口**（run R22）
 *
 * ## 为什么要有这一件
 * 改前「档」有两把尺：
 * ```
 * 第一族（renderMatrix 的九档判定）  band-table.ts:BAND_CUTS = [0.15,0.35,0.41,0.47,0.53,0.59,0.65,0.85]
 *                                    ＝ spec §三 的旧 0.5 等宽切点（手写常量）
 * 第二族（趋近／疏离／接纳／舒缓）     family2.ts:F2_CUTS ← `app/data/expression.json` 的 `cuts.dims`
 *                                    ＝ R16 拟合版（逐维 Beta 矩估计的 1/9…8/9 分位）
 * ```
 * 于是同一个值在两族里能落两个档（R22 派单一：「切点用错」）。本件把**两族的切点并到同一份数据件**：
 * `state-matrix.ts`（第一族）与 `family2.ts:cutBandOf`（第二族）都从这里取，代码里**不再有第二个切点数组**。
 *
 * ## 数据件与切法
 * - 来源：`app/data/expression.json` → `cuts.method`（现为 `beta-moments-quantile-all-dims`）、
 *   `cuts.sampleRounds`、`cuts.temporary`、`cuts.dims.<dim>.cuts`（8 个切点，左闭右开，1.00 属档9）；
 * - 出处与逐维参数见 `app/reports/REVIEW-R16-fit.md`、`_tmp/r16/cuts2.md`。
 *
 * ## 纪律
 * - **缺键／形状不对／非 [0,1]／非递减 ⇒ 装载即抛**：不回车到旧的 0.5 等宽那套默认值；
 * - 本件零时钟、零随机；同数据件逐字同结果（导入期读一次）。
 */
import { type Emotion10Dim } from '../emotion10.js';
import type { Band } from './band-table.js';
/** 切点数据件（相对工作区根；与 `state-matrix` 读 `resting.tol`、`family2` 读 `family2` 段同一份文件）。 */
export declare const CUTS_SOURCE = "app/data/expression.json";
/** 装载结果（逐维切点 ＋ 切法读数）。 */
export interface CutTable {
    /** 逐维 8 个切点（左闭右开）。 */
    readonly cuts: Readonly<Record<Emotion10Dim, readonly number[]>>;
    /** 整块切法名（数据件 `cuts.method`；缺 ⇒ `unknown`）。 */
    readonly method: string;
    /** 样本轮数（数据件 `cuts.sampleRounds`；缺 ⇒ `null`）。 */
    readonly sampleRounds: number | null;
    /** 是否临时表（数据件 `cuts.temporary === true`）。 */
    readonly temporary: boolean;
}
/** 装载一次（导入期；只读）。 */
export declare const CUT_TABLE: CutTable;
/** 逐维切点（读数与报告用；**不许在别处再写一份数组**）。 */
export declare const CUTS: Readonly<Record<Emotion10Dim, readonly number[]>>;
/** 取某维切点（缺键即抛；装载期已保证齐十维，这里是第二道）。 */
export declare function cutsOf(dim: Emotion10Dim): readonly number[];
/**
 * 某维某值 → 档（1–9，左闭右开，1.00 属档9）。
 *
 * 走法与 `family2.ts:cutBandOf` 逐字相同：从最高切点往下找第一个 `值 ≥ 切点`，落在它后面那一档；
 * 切点可重复（同值样本并列）时取**最高的那个同值切点**之后的档。
 * 非有限数或越出 [0,1] ⇒ 抛（本件不替调用方猜档）。
 */
export declare function bandOfDim(dim: Emotion10Dim, value: number): Band;
