import { type LayerStepInputs } from './inertia-layer.js';
import { type InertiaLayer } from './inertia-layer.js';
import type { Resolved } from '../../types/numeric.js';
/** 执行侧(原文标注)。 */
export type StepSide = '模型' | '代码';
/** 一步的规格(逐字对附录 §1 的表)。 */
export interface StepSpec {
    readonly id: number;
    readonly side: StepSide;
    readonly headline: string;
    readonly inputs: readonly string[];
    readonly outputs: readonly string[];
    readonly requirement: string;
}
/** 八步规格(附录 §1 的表)。 */
export declare const EIGHT_STEPS: readonly StepSpec[];
/**
 * 一维一步的**中间量**（E2）：`push_d`／`g(d)`／`Δ_d`／`headroom_d` 四格 ＋ 支撑它的 `rawPush`／`decay`。
 * ★ **计算与记录同源**：数值一律取自 `layerContinuousStepDetail`（`inertia-layer.ts` 唯一那算式），
 *   本文件**不另算一份**、不发明数值；无定 ⇒ 该格 `null`（不按 0 顶）。
 * ★ `headroom_d` 的口径（到上界还是到下界的余量）**仓内无出处** ⇒ 只搬调用方给的值，缺 ⇒ `null`。
 */
export interface DimStepReading {
    readonly rawPush: number | null;
    readonly push: number | null;
    readonly g: number | null;
    readonly decay: number | null;
    readonly delta: number | null;
    readonly headroom: number | null;
}
/** 一维一步的入参：`LayerStepInputs` 另加**调用方给的** `headroom`（本文件不算它）。 */
export type StepDimensionInput = LayerStepInputs & {
    readonly headroom?: number | null;
};
/** 逐维中间量（键即维名；缺项不补数，值域与算式见 `DimStepReading`）。 */
export declare function stepReadings(layer: InertiaLayer, perDimension: Readonly<Record<string, StepDimensionInput>>): Readonly<Record<string, DimStepReading>>;
/** 一步的实现:吃整份状态,返回该步产出。 */
export type StepImplementation = (state: Readonly<Record<string, unknown>>) => Resolved<unknown> | Promise<Resolved<unknown>>;
/** 八步运行的轨迹。 */
export interface StepTrace {
    readonly id: number;
    readonly side: StepSide;
    readonly status: 'resolved' | 'undetermined';
    readonly digest: string;
}
export interface EightStepResult {
    readonly order: readonly number[];
    readonly trace: readonly StepTrace[];
    readonly values: Readonly<Record<string, unknown>>;
}
/**
 * 第 5 步 · **连续通道**的**每维**入参(`推动 = s·k·g(d)`,再减 `d·r`)。
 * 全部由调用方给(`派生量与动力学` L723–725 只给式子,不给取值)⇒ 缺项走 `undetermined`,**不填数**。
 */
export interface AffectionStepInput {
    /** 推动源 `s`。 */
    readonly s: number;
    /** 位移 `d`＝当前值 − 静息值。 */
    readonly d: number;
    /** 分层参数 `β`(`β_aff`;取值来自已批准数值,由调用方传)。 */
    readonly beta: number | null | undefined;
    /** 推动增益 `k`。 */
    readonly gain: number | null | undefined;
    /** 回归/衰减速率 `r`。 */
    readonly rate: number | null | undefined;
    /** `headroom_d`：口径仓内无出处（`c2` §5-1）⇒ 由调用方给；缺 ⇒ 该格 `null`。 */
    readonly headroom?: number | null;
}
/** 第 5 步 · **离散通道**(冲击)入参:`θ` 被焦虑调制、`C` 封顶(L724)。 */
export interface ImpactStepInput {
    /** 冲击强度。 */
    readonly intensity: number;
    /** 冲击档数。 */
    readonly steps: number;
    /** 幅度上限 `C`(`impact.cap_c`;未载 ⇒ `null`)。 */
    readonly capC: number | null | undefined;
}
/**
 * 跑一个时间步的八步。
 * ★ **纯确定性**:按 1→8 顺序执行;每步产出做指纹(便于「同输入重跑逐位相同」)。
 * ★ **[模型] 步未注入 ⇒ `undetermined`**(阶段 6 才接线真模型)。
 */
export declare function runEightSteps(state: Readonly<Record<string, unknown>>, injected?: Readonly<Record<number, StepImplementation>>): Promise<EightStepResult>;
/** 合法用途（L57–L58 两行；`显示` 已删、`注入` 不在其中）。 */
export type UsageKind = '内部计算' | '验证';
export declare const USAGE_KINDS: readonly {
    readonly kind: UsageKind;
    readonly quote: string;
    readonly source: string;
}[];
/** **不是**用途的两项（L60 已删／L62 明写不在其中）。 */
export declare const RETIRED_USAGES: readonly {
    readonly kind: string;
    readonly quote: string;
    readonly source: string;
}[];
/** 第 6 步派生量的用途登记。 */
export interface DerivedUsageSpec {
    readonly id: string;
    readonly usage: UsageKind | null;
    readonly note: string;
    readonly source: string;
}
export declare const DERIVED_USAGE: readonly DerivedUsageSpec[];
/** 一个用途值不合法 ⇒ 报错文本（合法 ⇒ `null`；`显示`／`注入`／三选之外各自具名）。 */
export declare function usageViolation(id: string, usage: string): string | null;
/** 逐条校验用途登记：**每项要么有合法用途、要么显式标 `未取值`**；否则 `throw`。 */
export declare function assertUsageGrading(specs: readonly DerivedUsageSpec[]): void;
