/** 表文件（只读一次）。 */
export declare const RESTING_AXES_FILE = "app/data/resting-axes.json";
/** 一维的静息素材。 */
export interface RestingAxesDim {
    readonly id: string;
    /** 低端那个人（轴位 0 时）的值。 */
    readonly L: number;
    /** 高端那个人（轴位 1 时）的值。 */
    readonly H: number;
    /** 各轴的权重（可为负：负号表示「这轴越高、该维越低」）。 */
    readonly w: Readonly<Record<string, number>>;
    /** 为什么这么配（人读）。 */
    readonly why?: string;
}
/** 表本体。 */
export interface RestingAxesTable {
    readonly version: string;
    readonly dims: readonly RestingAxesDim[];
}
/** 静息表（装载一次）。 */
export declare const RESTING_AXES: RestingAxesTable;
/** 一次产出的读数（缺口逐条点名，不静默）。 */
export interface RestingAxesReading {
    readonly resting: Readonly<Record<string, number>>;
    /** 表里出现了、但调用方没给轴位的轴（按 0.5 算，逐条点名）。 */
    readonly missingAxes: readonly string[];
    /** 表里的维（顺序同表）。 */
    readonly dims: readonly string[];
}
/**
 * **按轴位算十维静息**（纯函数）。
 *
 * @param axisPosition 轴 id → 轴位（0–1）。缺的轴按 0.5（中间）算，并记进 `missingAxes`。
 */
export declare function restingFromAxes(axisPosition: Readonly<Record<string, number>>): RestingAxesReading;
/** 关系轴（S）的轴位：建档的极性串按 `preset-axis.axes` 顺序给 `L→0／R→1`。 */
export declare function axisPositionsOfBasis(classId: string, axisIds: readonly string[], personaAxes?: Readonly<Record<string, number>>): Readonly<Record<string, number>>;
/** 关系轴（S1–S8）的 id，顺序＝建档极性串的位序（`preset-axis.axes`）。 */
export declare function presetAxisIdsOf(file?: string): readonly string[];
/** 静息维全集（十维，顺序同表）。 */
export declare const RESTING_AXES_DIMS: readonly string[];
/** 该维是否在表里（调用方据它决定要不要走别的路）。 */
export declare const hasRestingDim: (dim: string) => boolean;
/** 十维与情绪维度表对齐检查（表里的 id 必须都是 `emo_*`；PULL_MAP 的键只作引用，不参与计算）。 */
export declare const RESTING_AXES_SUPPORTED: readonly string[];
