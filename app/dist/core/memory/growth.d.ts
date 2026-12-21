import { type PresetValue } from '../init/preset-gen.js';
export declare const GROWTH_PARAMS_FILE = "app/data/growth-params.json";
export declare const PRESET_AXIS_FILE = "app/data/preset-axis.json";
export type GrowthTier = 'strong' | 'mid' | 'weak';
/** 参数件形状（出处写在 JSON 里，代码只读不解释）。 */
export interface GrowthParams {
    readonly tierOffset: Readonly<Record<GrowthTier, number>>;
    readonly cap: number;
    readonly maxAxesPerCreed: number;
}
/** 读参数件（形状不符即抛；不补键、不补默认）。 */
export declare function loadGrowthParams(file?: string): GrowthParams;
/** 10 轴 id／顺序的唯一来源＝预设轴件（B9 不自拟轴表、不复制轴名）。 */
export declare const GROWTH_AXIS_IDS: readonly string[];
/** 一条信条对某轴的一次改动：方向（`sign`）＋档位（`tier` ⇒ 数值从参数件取）。 */
export interface AxisMove {
    readonly axis: string;
    readonly tier: GrowthTier;
    readonly sign: 1 | -1;
}
/** 一条信条（`id` 只用于去重与报错点名）。 */
export interface CreedGrowth {
    readonly id: string;
    readonly moves: readonly AxisMove[];
}
/** ① 各信条轴偏移之和（**等权**，不取平均）⇒ 逐维封顶后返回 10 维偏移。无信条 ⇒ 全零（断言 D）。 */
export declare function growthOffsetOf(creeds: readonly CreedGrowth[], params?: GrowthParams): readonly number[];
/** ② 出厂轴位 ⊕ 偏移，夹回轴位域 [0,1]。 */
export declare function growthAxes(factoryAxes: readonly number[], creeds: readonly CreedGrowth[], params?: GrowthParams): readonly number[];
/** 注入点：10 轴位 → 29 参数。**只允许接到既有 preset 公式**，本件不代算参数。 */
export type PresetFn = (axes: readonly number[]) => Readonly<Record<string, PresetValue>>;
/** 默认 preset 调用＝既有 `presetOf`＋`applyGain`：轴位 `.5` 分侧，增益＝`2t−1`＝朝该极的“无极”量（参数全由 preset-gen 算）。 */
export declare function presetFromAxes(axes: readonly number[]): Readonly<Record<string, PresetValue>>;
/** ③ 实际底色：调既有 preset 公式得整套参数（派生、不落盘、不改基础值）。 */
export declare function growthBase(factoryAxes: readonly number[], creeds: readonly CreedGrowth[], presetFn?: PresetFn, params?: GrowthParams): Readonly<Record<string, PresetValue>>;
/** 有效基线（§8.4 第三层）：实际底色 ⊕ 状态滤镜偏移。**纯派生**：不改入参、不改前两层、只报账。 */
export interface EffectiveBaseline {
    readonly baseline: Readonly<Record<string, PresetValue>>;
    readonly applied: readonly string[];
    readonly unaddressed: readonly string[];
    readonly derived: true;
    readonly notStored: true;
}
export declare function effectiveBaseline(growthParams: Readonly<Record<string, PresetValue>>, tension: number): EffectiveBaseline;
