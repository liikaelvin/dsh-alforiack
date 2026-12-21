/**
 * core/numeric/activation-seconds.ts —— **激活值 B_i（秒制，规格 A1-④3）**
 *
 * ## 与 `core/memory/activation.ts` 的关系（口径冲突登记，不改那件）
 * 资产 `记忆系统.md:254` 数列的是 `B_i = ln( Σ t_j^(-d) )`；`:257` 定义 `t_j`＝「以来经过的时间」；
 * `刺激与接口.md:1228` 定**单位＝秒**。产品侧 `core/memory/activation.ts` 现行按**小时**
 * （`/3600`，其注释自陈小时）⇒ **单位口径不一致**；那件在**本单写域之外** ⇒ 本单只提供秒制原语，
 * **不改它**（是否切换＝接线未决项，见回报）。
 *
 * ## 量纲（`spec-a1-rest.md` §1.3）
 * `ln` 不能带量纲 ⇒ 显式写出参考常数：`B_i = ln( Σ (t_j/t₀)^(−d) )`，`t_j`、`t₀` 同为**秒**。
 * 定义域 `t_j ≥ 1 秒`（`t_j→0 ⇒ B_i→+∞`，无界 ⇒ 拒收）。
 *
 * ## 未取值（**不给默认值**）
 * `t₀ = 1 秒` 是 ACT-R 惯例**占位**，属「**未取值**」⇒ 必须由调用方传入；
 * `d` 亦无值（`参数清单.md:274` ⚠️）⇒ 未传即 `undetermined`。
 */
import type { Resolved } from '../../types/numeric.js';
/** t_j 的下限（**秒**）：`t_j→0 ⇒ B_i→+∞`，故定义域下界＝1 秒（`spec-a1-rest.md` §1.3）。 */
export declare const ACTIVATION_SECONDS_FLOOR = 1;
/** 一秒 ＝ 1/60 分 ⇒ 秒制与分制的差恰为 `d·ln60`（单位敏感性判据用）。 */
export declare function unitSensitivity(d: number): number;
export interface ActivationSecondsInputs {
    /** 逐次使用距今的经过时间，**单位＝秒**（`t_j`）。 */
    readonly elapsedSeconds: readonly number[];
    /** 衰减参数 `d`（**未定输入** `mem.activation_decay_exponent`；未传 ⇒ `undetermined`）。 */
    readonly decayExponent: number | null | undefined;
    /** 参考常数 `t₀`（**秒**；**未取值**，必须显式传入）。 */
    readonly referenceSeconds: number | null | undefined;
}
/**
 * `B_i = ln( Σ (t_j/t₀)^(−d) )`。
 * 空 `t_j` ⇒ **抛错**（Σ 无项 ⇒ 不发明基线）；`t_j < 1s` ⇒ **抛错**；`t₀ <= 0` ⇒ **抛错**。
 */
export declare function activationSeconds(inputs: ActivationSecondsInputs): Resolved<number>;
