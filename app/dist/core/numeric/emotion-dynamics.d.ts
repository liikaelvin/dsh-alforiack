import { EMOTION10_PERSISTENT, LEVEL_RANGE } from '../emotion10.js';
import type { Emotion10Coeffs, Emotion10Delta, Emotion10Persistent, Emotion10State } from '../emotion10.js';
/** 数据件形状（`app/data/dynamics-persona.json`；字段名即文件键名）。 */
/**
 * **λ 调制器**（〔H238·单 P7〕）：除主驱动轴（P1）之外，另有一条轴只调制 λ、不碰 β。
 * 形状（数据件 `lambdaModulators[]`）：`{axis, name?, param, kappaLambda: {情绪维: κ}}`；
 * 算式 `λ_d ← λ_d · (1 + κ_d · (2·t_mod − 1))`，多个调制器**相乘**（不加法合成，免得两轴极端时 λ 被加成 0／负）。
 * 缺值 ⇒ **跳过并登记**（`skippedModulators`，不按 0.5 顶）；越出参数区间 ⇒ 抛错点名（与驱动轴同口径）。
 */
export interface LambdaModulator {
    readonly axis: string;
    readonly name?: string;
    readonly param: string;
    /** 逐维 κ_λ（只列该调制器真正作用的维；未列出的维逐位不变）。 */
    readonly kappaLambda: Readonly<Record<string, number>>;
}
export interface DynamicsPersonaSpec {
    readonly version: string;
    readonly kind: string;
    /** **β 驱动轴**（现 P1 情绪波动／`per_volatility`）：只决定「上升多快」。 */
    readonly driver: {
        readonly axis: string;
        readonly param: string;
    };
    /** **λ 驱动轴**（H259 起 P2 情绪回落／`per_recovery`）：只决定「下降多快」（好不好哄）。
     *  缺省 ⇒ 退回 `driver`（H259 之前的形状，读数与改前逐字相同）。 */
    readonly lambdaDriver?: {
        readonly axis: string;
        readonly param: string;
    };
    readonly betaBase: number;
    readonly kappaBeta: number;
    readonly lambdaBase: Readonly<Record<string, number>>;
    /** H237 的四组粗分（`highArousal`／`positive`／`negativeLow`／`relational`）：H256 起只作**后备分组**与文档，
     *  现行 κ_λ 由 `kappaLambda` 按维名给（十维各不相同）；两处都给时以维名为准。 */
    readonly lambdaGroups: Readonly<Record<string, readonly string[]>>;
    /** κ_λ：现行为**逐维**（键＝十个情绪维名）；也接受 H237 的分组键（`lambdaGroups` 的名字）作后备。 */
    readonly kappaLambda: Readonly<Record<string, number>>;
    /** 〔H238〕λ 调制器（可选；缺省＝无调制器，行为逐位不变）。 */
    readonly lambdaModulators?: readonly LambdaModulator[];
}
/** 解析出的**该角色**动力学常数（十维各一份 λ）。 */
export interface EmotionDynamics {
    readonly beta: number;
    readonly lambda: Readonly<Record<string, number>>;
    /** β 驱动轴位 t（0…1）。 */
    readonly t: number;
    readonly axis: string;
    readonly param: string;
    /** λ 驱动轴位 t（0…1；H259 起与 `t` 不同轴：`t`=β←P1、`lambdaT`=λ←P2）。 */
    readonly lambdaT: number;
    readonly lambdaAxis: string;
    readonly lambdaParam: string;
    readonly kappaBeta: number;
    /** 逐维用的 κ_λ（H256 起**按维独立**：数据件的键就是维名；仍兼容 H237 的分组键）。缺项解析时就抛。 */
    readonly kappaLambda: Readonly<Record<string, number>>;
    /** 〔H238〕实际生效的 λ 调制器（逐维 κ ＋ 该调制器的轴位）；空数组＝无／全跳过。 */
    readonly lambdaModulators: readonly {
        readonly axis: string;
        readonly param: string;
        readonly t: number;
        readonly kappaLambda: Readonly<Record<string, number>>;
    }[];
    /** 〔H238〕被跳过的调制器与原因（缺值／区间未登记；**不按 0.5 顶**）。 */
    readonly skippedModulators: readonly {
        readonly axis: string;
        readonly param: string;
        readonly why: string;
    }[];
}
/** 调用方给的两类入参：性格参数现值（`per_*`）或直接给轴位（`{P1:0.95}`）；`resting` 可选覆盖。 */
export interface DynamicsParamsInput {
    /** 性格参数现值（`per_*`）；按 `parameters.json` 区间归一成轴位 t。 */
    readonly persona?: Readonly<Record<string, number>>;
    /** 直接给归一化轴位（键＝驱动轴 id，如 `{P1:0.95}`）；与 `persona` 同时给时**本项优先**。 */
    readonly axes?: Readonly<Record<string, number>>;
    /** 静息水平（十维基线）覆盖；缺 ⇒ 调用方用断面 `snapshot.emotion.resting`。 */
    readonly resting?: Readonly<Record<string, number>>;
}
/** 解析结论（未定 ⇒ 带原因；调用方**不得**按 0／0.5 顶）。 */
export type DynamicsResolution = {
    readonly status: 'resolved';
    readonly value: EmotionDynamics;
} | {
    readonly status: 'undetermined';
    readonly reason: string;
};
/** 读数据件（按路径缓存一次；坏件／缺键 ⇒ 抛错点名，不补默认）。 */
export declare function loadDynamicsPersona(file?: string): DynamicsPersonaSpec;
/**
 * 读「该角色」的 β／λ。
 * @param input 性格参数现值或轴位（见 `DynamicsParamsInput`）
 * @param spec 数据件（缺省读 `app/data/dynamics-persona.json`）
 */
export declare function resolveEmotionDynamics(input: DynamicsParamsInput, spec?: DynamicsPersonaSpec): DynamicsResolution;
/** 位移所需的静息水平缺哪些维（推动维里缺静息的）；空数组＝齐。 */
export declare function missingRestingOf(delta: Emotion10Delta, resting: Readonly<Record<string, number>>): readonly string[];
/** 数据件里的一维（`app/data/emotion-half-life.json:dims[维]`）。 */
export interface HalfLifeDimension {
    readonly tauMinutes: number;
    readonly halfLifeMinutes?: number;
    readonly lambdaPerRound?: number;
    /** **来源必须写清**（由哪条已批每轮速率换算、或为什么没有已批值）。 */
    readonly basis: string;
    readonly source?: string;
}
export interface EmotionHalfLifeSpec {
    readonly version: string;
    readonly _formula: string;
    readonly dims: Readonly<Record<string, HalfLifeDimension>>;
    /** 标称 1 轮＝多少秒（Δt 三路来源都缺时用它，并在读数里点名）。 */
    readonly nominalSecondsPerRound: number;
    readonly recoveryAxis: {
        readonly axis: string;
        readonly param: string;
        /** 轴位**慢端**（t=1）的乘数：`m > 1` ⇒ τ 变长、回落更慢。 */
        readonly slowEnd: number;
        /** 轴位**快端**（t=0）的乘数：`0 < m < 1` ⇒ τ 变短、回落更快。 */
        readonly fastEnd: number;
    };
}
/** 读半衰期数据件（按路径缓存一次；坏件／缺维／缺 `basis` ⇒ **装载即抛**，不补默认）。 */
export declare function loadEmotionHalfLife(file?: string): EmotionHalfLifeSpec;
/**
 * **P2 轴位 ⇒ 乘数 m(t)**（**分段几何插值**，每半段在 `ln m` 上对 t 线性）：
 * `t ≤ 0.5 ⇒ m = exp((1−2t)·ln fastEnd)`、`t > 0.5 ⇒ m = exp((2t−1)·ln slowEnd)`。
 * 锚点：`m(0) = fastEnd`、`m(1) = slowEnd`；**t = 0.5 ⇒ 指数精确为 0 ⇒ `Math.exp(0) === 1`**
 * （不变量：中点与「不传 P2」逐字节同读数）。
 *
 * 为什么不是一根式 `exp(ln fastEnd + t·(ln slowEnd − ln fastEnd))`：那样 t=0.5 得 `√(fastEnd·slowEnd)`，
 * 例如 1/3 与 6 之间得 √2 ≈ 1.4142 ≠ 1，**中点不变量与两端锚点不能同时成立**。分成两半各自等比插值后，
 * 三点全中，且两端在 ln m 上对 t 对称。
 *
 * 方向（〔H261〕裁定）：t=0 ⇒ 一会儿就缓 ⇒ m 最小；t=1 ⇒ 好几天缓不过来 ⇒ m 最大。
 * 越出 [0,1] ⇒ 抛（不 clamp 掩盖）。
 */
export declare function recoveryMultiplierOf(t: number, spec?: EmotionHalfLifeSpec): number;
/** 该角色的半衰期读数（十维 τ_base ＋ 乘数 m ＋ P2 来路）。 */
export interface EmotionHalfLife {
    readonly specVersion: string;
    /** τ_base（分钟，十维；运行时只用九个持续维）。 */
    readonly tauMinutes: Readonly<Record<string, number>>;
    /** P2 乘数 m(t)：`tau_eff = tau_base · multiplier`。 */
    readonly multiplier: number;
    /** P2 轴位来路：`given` 才有 t；缺 ⇒ **m 取精确 1.0 并点名**（不静默、也不擅自按 0.5 顶）。 */
    readonly recovery: {
        readonly status: 'given';
        readonly t: number;
    } | {
        readonly status: 'missing';
        readonly why: string;
    };
    readonly nominalSecondsPerRound: number;
}
/**
 * 解析该角色的半衰期（τ_base 原样取数据件，**不因 P2 改变**；P2 只进乘数）。
 *
 * 为什么这里**不**返回 `undetermined`：P2 缺项时有一个唯一且可证的不变量——乘数＝精确 1.0
 * （＝「不传 P2」那条路），所以缺项不是「算不出」，而是「按中性算并点名」。与 `resolveEmotionDynamics`
 * 的「λ 缺项 ⇒ undetermined」分工不同：λ 缺项会让整条动力学退回去，这里不会。
 */
export declare function resolveEmotionHalfLife(input?: DynamicsParamsInput, spec?: EmotionHalfLifeSpec): EmotionHalfLife;
/** **Δt 的三路来源读数**（`deps` → `snapshot-previous` → 标称 1 轮；缺项一律点名）。 */
export interface DecayDeltaReading {
    readonly deltaSeconds: number;
    readonly source: 'deps' | 'snapshot-previous' | 'nominal-1-round';
    readonly why?: string;
}
/**
 * 取本轮 Δt（秒）。三路按优先级：
 * ① `explicitSeconds`（调用方给的 `deps.decayDeltaSeconds`）→ ② 上一轮时刻与本轮时刻之差（快照里现成的
 * `percept.previousAtEpochSeconds`）→ ③ 标称 1 轮（数据件 `nominalSecondsPerRound`）。
 * 给了但坏（负数／非有限／时刻倒流）⇒ **抛**；完全没给 ⇒ 用标称并点名（不静默）。
 */
export declare function resolveDecayDelta(input: {
    readonly explicitSeconds?: number | null;
    readonly previousAtEpochSeconds?: number | null;
    readonly atEpochSeconds?: number | null;
    readonly nominalSecondsPerRound: number;
}): DecayDeltaReading;
/** 一维的回落因子 `exp(−Δt/τ)`（τ 以**分钟**给；τ 秒＝60·τ_min）。Δt=0 ⇒ 1（零回落）；Δt→∞ ⇒ 0（回到静息）。 */
export declare function decayFactorOf(tauMinutes: number, elapsedSeconds: number): number;
/** 一步的**回落读数**（写进 s6 的 `dynamics` 一格，便于逐轮复核「这一轮到底落了多少」）。 */
export interface EmotionDecayReading extends DecayDeltaReading {
    readonly multiplier: number;
    readonly recovery: EmotionHalfLife['recovery'];
    /** τ_eff = τ_base · m（分钟；九个持续维）。 */
    readonly tauMinutes: Readonly<Record<string, number>>;
    /** 逐维回落因子 `exp(−Δt/(60·τ_eff))`。 */
    readonly factor: Readonly<Record<string, number>>;
    /** 缺静息而**没回落**的维（点名；不按 0 顶）。 */
    readonly skippedDims: readonly {
        readonly dim: string;
        readonly why: string;
    }[];
}
/**
 * **一步（按绝对时间回落，H260）**：① 逐维按 Δt 回落（**不管本轮有没有推动**）② 再加本轮推动 ③ 夹值域。
 *
 * - ① `位移 ← 位移·exp(−Δt/τ_eff)`；只作用于「偏离静息」的部分，静息本身不动；
 * - ② 推动量仍是 `s·k·g(位移)`：`g` 的唯一份在 `inertia-layer.ts`，这里传 `rate:0` **只为拿同一份 `g(d)`**
 *   （`d·r` 那项已由第 ① 步的指数回落取代，不再两级相乘）；`g` 吃的是**回落之后**的位移（先降后推）；
 * - ③ `clamp(0,1)`；瞬时惊讶同 `applyDelta`（只写当轮，不参与回落——它是瞬时维）。
 * - 静息缺的维：**该维不回落并点名**（`skippedDims`），其余维照落；若该维本轮**还有推动** ⇒ 抛（位移算不出）。
 * - 当前值缺的维：**没推动** ⇒ 无可回落，点名跳过（不按 0 顶、不把整轮打断）；**有推动** ⇒ 抛（要推进就得先有原值）。
 */
export declare function stepEmotionByAbsoluteTime(input: {
    readonly state: Emotion10State;
    readonly delta: Emotion10Delta;
    readonly coeffs: Emotion10Coeffs;
    readonly resting: Readonly<Record<string, number>>;
    readonly dynamics: EmotionDynamics;
    readonly halfLife: EmotionHalfLife;
    readonly decayDelta: DecayDeltaReading;
}): {
    readonly state: Emotion10State;
    readonly reading: EmotionDecayReading;
};
/**
 * **H237 旧入口（保留形状，内部改走本单一式）**：不传 `halfLife` ⇒ 用数据件的 τ ＋ **乘数 1.0**
 * （＝不传 P2）；不传 `elapsedSeconds` ⇒ 用标称 1 轮（`nominalSecondsPerRound`）。只回 `state`，
 * 要读数（Δt 来源／乘数／逐维因子）请用 `stepEmotionByAbsoluteTime`。
 */
export declare function stepEmotionWithDynamics(input: {
    readonly state: Emotion10State;
    readonly delta: Emotion10Delta;
    readonly coeffs: Emotion10Coeffs;
    readonly resting: Readonly<Record<string, number>>;
    readonly dynamics: EmotionDynamics;
    readonly halfLife?: EmotionHalfLife;
    readonly elapsedSeconds?: number;
}): Emotion10State;
/** 十个维度的 β／λ 读数（写进 s6 段，便于逐轮复核；未分组的维不会出现）。
 *  〔H238·单 P7〕另带 `lambdaModulators`（生效的 λ 调制器及其轴位）与 `skippedModulators`（缺值被跳过的，附原因）。
 *  〔H260〕再带 `decay` 一格（Δt 及其来源／P2 乘数／逐维 τ_eff 与回落因子）——只在走绝对时间回落时出现。 */
export declare function dynamicsReadingOf(dynamics: EmotionDynamics, decay?: EmotionDecayReading): {
    readonly status: 'applied';
    readonly t: number;
    readonly axis: string;
    readonly param: string;
    readonly lambdaT: number;
    readonly lambdaAxis: string;
    readonly lambdaParam: string;
    readonly beta: number;
    readonly kappaBeta: number;
    readonly lambda: Readonly<Record<string, number>>;
    readonly kappaLambda: Readonly<Record<string, number>>;
    readonly lambdaModulators: EmotionDynamics['lambdaModulators'];
    readonly skippedModulators: EmotionDynamics['skippedModulators'];
    readonly decay?: EmotionDecayReading;
};
export type { Emotion10Persistent };
/** 十维列表原样转发（探针／核验口用；不新增定义）。 */
export { EMOTION10_PERSISTENT, LEVEL_RANGE };
