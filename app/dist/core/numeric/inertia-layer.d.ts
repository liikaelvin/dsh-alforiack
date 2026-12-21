import type { Resolved } from '../../types/numeric.js';
export type InertiaLayer = 'emotion' | 'affection';
export declare const INERTIA_LAYERS: readonly InertiaLayer[];
/** 层 → 该层**既有**的 β／速率未定 id（分层的是参数，机制只有一份；L607/L614–L617）。 */
export declare const LAYER_BETA_ID: Readonly<Record<InertiaLayer, string>>;
export declare const LAYER_RATE_ID: Readonly<Record<InertiaLayer, string>>;
/** 一层一步：`s·k·g(d) − d·r`（L723–L725）；五项全由调用方给。 */
export interface LayerStepInputs {
    readonly s: number;
    readonly d: number;
    readonly beta: number | null | undefined;
    readonly gain: number | null | undefined;
    readonly rate: number | null | undefined;
}
/** 层名守卫：不认识的层必须**真报错**（不静默当成某一层）。 */
export declare const isInertiaLayer: (v: unknown) => v is InertiaLayer;
/** 一步的**中间量**（写回合对象用；与 `delta` 出自同一份算式，不另算一份）。 */
export interface LayerStepDetail {
    /** 原始推动量 `s×k`（未乘 `g`）。 */ readonly rawPush: number;
    /** `g(d) = 1/(1+β·d)`。 */ readonly g: number;
    /** **惯性推动量** `s×k×g(d)`（`dynamics.ts:inertiaPush` 同式的那个量）。 */ readonly push: number;
    /** 回归/衰减扣减 `d×r`。 */ readonly decay: number;
    /** 一步增量 `s×k×g(d) − d×r`（＝旧 `layerContinuousStep` 的返回值）。 */ readonly delta: number;
}
/** **同一机制、按层取 β**：两层共用 `softConstraint` 这一份实现，只有 β／速率的 id 分层。
 *  中间量只在这里算一次；`layerContinuousStep` 取其中 `delta`。 */
export declare function layerContinuousStepDetail(layer: InertiaLayer, inputs: LayerStepInputs): Resolved<LayerStepDetail>;
/** 旧入口：一行增量（取自 `layerContinuousStepDetail`，算式与改前逐字相同）。 */
export declare function layerContinuousStep(layer: InertiaLayer, inputs: LayerStepInputs): Resolved<number>;
/**
 * 一层**多维**：逐维一次 `layerContinuousStep`，步状态取「任一无定 ⇒ 整步无定」
 * （与第 5 步同一语义：`eight-steps.ts` 第 5 步是 `findings` 非空就 `undeterminedBecause`）。
 * ⚠️ 缺项的维**不照算**、也不补数：整步返回 `undetermined`，原因里逐维具名。
 */
export declare function layerContinuousBatch(layer: InertiaLayer, perDimension: Readonly<Record<string, LayerStepInputs>>): Resolved<{
    readonly continuous: Record<string, Resolved<number>>;
}>;
/** 一份「层接线」声明：哪些层真有 `g(d)` 调用点 ＋ 机制几份。 */
export interface InertiaLayerDecl {
    readonly layers: readonly string[];
    readonly mechanisms: number;
}
/** 判据：两层都要有 ＋ 机制只有一份（L586–L597／L607/L614–L617）；违例逐条具名。 */
export declare function inertiaLayerViolations(decl: InertiaLayerDecl): readonly string[];
/** 不合 ⇒ 抛（首条违例作消息）。 */
export declare function assertInertiaLayers(decl: InertiaLayerDecl): void;
