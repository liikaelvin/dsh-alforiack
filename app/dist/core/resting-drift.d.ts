/**
 * core/resting-drift.ts —— **静息成长染色**（H258）：静息从「初值」变成「可被感情成长染色的状态」
 *
 * ## 一句话
 * 静息不再是一个常量：`rest_dim = clamp(initRest_dim + drift_dim, 该维值域)`，
 * 其中 `drift_dim = Σ_i (aff_i − aff_base_i) · w[dim][i]`（`w` 全在数据件 `app/data/resting-drift.json`）。
 *
 * ## 三条硬口径（照任务简报逐字）
 * 1. **以初值为底 ＋ 当前漂移**，不是「在上一轮结果上继续叠」：
 *    本件入参里的 `initRest` **永远是初值**（初始化／装配侧产出的那一份，不是上一轮的 `rest`）。
 *    ⇒ 漂移量只由**当前感情**与**感情基础值**决定 ⇒ 不会无界累积（同一份感情状态永远算出同一个静息）。
 * 2. **缺项 ⇒ `gaps` 点名，不按 0 顶**：缺感情当前值／缺感情基础值／缺静息初值，三种缺法都逐条写进 `gaps`。
 *    其中「缺的这格 w≠0」⇒ 该维**不出值**（既不进 `rest` 也不进 `drift`：算不出来就说算不出来）；
 *    「缺的这格 w=0」⇒ 该维照算（缺的那一项对和式无贡献，数学上不影响结果），但缺失仍被点名、不掩盖。
 * 3. **越界逐格登记**：结果按该维值域夹住，夹住的每一格都进 `clamped`（含原始值／夹后值／上下界），
 *    **不改 `w` 去凑**。
 *
 * ## 纯度（本件是纯函数模块）
 * - **零 I/O**：不读文件、不读环境变量、不读时钟。
 * - **零依赖**：不 import 任何东西（连 `node:` 与同仓其他 core 件都不 import）。读盘在
 *   `core/init/resting-drift-table.ts:loadRestingDriftTable`（一次性装载），本件只吃**传进来的**表。
 * - 表结构校验 `assertDriftTable` 也在本件（对**对象**做校验，不做 I/O），供装载器与判据脚本共用同一份口径。
 *
 * ## 本件**不做**什么（如实登记）
 * - 不定义 `w` 的数值与方向（那是数据件 ＋ 团队构造的出处，见数据件 `_basis`）；
 * - 不决定值域（`bounds` 逐维写在数据件里，本件只读）；
 * - 不写回任何状态（持久化在装配侧：`core/snapshot.ts` 的 `character.restingDrift` 位 ＋ `adapters/snapshot-entry.ts`）；
 * - 不碰 `emotion10.ts` 十维定义、不碰 `act-weights.json`／`resting-persona.json`。
 */
/** 数据件版本（与 `app/data/resting-drift.json:version` 逐字一致）。 */
export declare const RESTING_DRIFT_VERSION = "resting-drift/v1";
/** `w` 的允许区间（闭区间；`w=0` **合法**——它是「这一维不被这个感情维染色」的正式答案，须写 `basis`）。 */
export declare const W_RANGE: readonly [number, number];
/** 一格：某情绪维被某感情维染色的权重 ＋ 一句人话理由。 */
export interface DriftCell {
    readonly w: number;
    readonly basis: string;
}
/** 一行：一个静息维的**值域**（夹住所用的上下界）＋ 六格（键＝感情维 id）。 */
export interface DriftDim {
    readonly bounds: readonly [number, number];
    readonly cells: Readonly<Record<string, DriftCell>>;
}
/** **漂移表**（＝数据件 `dims` 的形状；本件只认这个形状，不认文件路径）。 */
export interface DriftTable {
    readonly version: string;
    /** 顺序即数据件顺序（`driftOf` 的产出顺序跟它走）。 */
    readonly dims: Readonly<Record<string, DriftDim>>;
}
/** 一格被夹住的登记（逐格；原始值／夹后值／该维上下界，三样都留）。 */
export interface DriftClamp {
    readonly dim: string;
    /** 夹之前的值（`initRest + drift`）。 */
    readonly raw: number;
    /** 夹之后的值（＝`rest[dim]`）。 */
    readonly value: number;
    readonly low: number;
    readonly high: number;
}
/** `driftOf` 的产出。`rest`／`drift` 只含**算得出来**的维（缺项维在 `gaps` 里点名，不在这里按 0 顶）。 */
export interface DriftResult {
    /** 本轮静息：`clamp(initRest + drift, bounds)`。 */
    readonly rest: Readonly<Record<string, number>>;
    /** 漂移量 `Σ (aff − aff_base)·w`（未夹；0 也是有效读数）。 */
    readonly drift: Readonly<Record<string, number>>;
    /** 逐条缺项（缺感情当前值／感情基础值／静息初值；含 w=0 但仍被点名的格）。 */
    readonly gaps: readonly string[];
    /** 逐格夹住登记（不夹 ⇒ 空数组）。 */
    readonly clamped: readonly DriftClamp[];
}
/**
 * **表结构校验**（纯函数；对传进来的对象判，不读盘）。
 * 判据：`version` 非空串；`dims` 非空；每维 `bounds` 为 `[low, high]` 且 `high ≥ low`（有限数）；
 * 每维 `cells` 非空；每格 `w` 为有限数且在 `W_RANGE` 内、`basis` 为非空串。
 * 任一不满足 ⇒ **抛并点名**（缺 `basis` 的格不许静默通过：`w=0` 也要有理由）。
 */
export declare function assertDriftTable(table: unknown): DriftTable;
/**
 * **本轮静息 ＝ 初值 ＋ 当前漂移**（纯函数；入参全部由调用方给，本件不读任何东西）。
 *
 * @param table            漂移表（`app/data/resting-drift.json` 的形状；由装载器一次读好传进来）
 * @param affectionCurrent 感情**当前值**（六维 `aff_*`；来自断面 `character.affection`）
 * @param affectionBase    感情**基础值**（六维 `aff_*`；来自初始化／装配侧）
 * @param initRest        **静息初值**（键＝本表各维；来自初始化／装配侧产出的那一条腿）
 * @returns `{ rest, drift, gaps, clamped }`——算不出来的维只在 `gaps` 里，不按 0 顶。
 */
export declare function driftOf(table: DriftTable, affectionCurrent: Readonly<Record<string, number>>, affectionBase: Readonly<Record<string, number>>, initRest: Readonly<Record<string, number>>): DriftResult;
