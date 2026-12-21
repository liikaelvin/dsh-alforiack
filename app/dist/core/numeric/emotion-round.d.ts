/**
 * core/numeric/emotion-round.ts —— **情绪一轮总装（E1）**：串既有件，中间量落 `TurnContext`
 * 公式（本件不重写）：`push_d=k·w_d·f(e)`｜`g(d)=1/(1+β·d)`｜`Δ_d=push_d·g(d)−d·r_d`｜`composed=clamp(基线+Σ染色,0,1)`；
 * `净值=P−N`｜`矛盾度=min(P,N)`｜`唤醒=Σ负载×维度`（第五对**不进** VAD）。出处：`派生量与动力学` §九 L703–745／`spec-stage3-appendix` §1–2。
 * 每步只调一处既有件：① `appraisal-emotion.ts:emotionValues`（评价→八维）② `push-capture.ts:captureEmotionDimStep`（内部仍是
 * `inertia-layer.ts` 的 `g(d)` ＋ `compose.ts` 的钳制）③ `vad.ts` 的 `mass／arousalWithBaseline／valenceOf／ambivalenceOf`
 * （＝`composeVad` 的同一三条算式；**逐量调用**只为分清「哪一量被待定维挡住」）④ `distance.ts:mapFifthPair`（第五对，缺省路径）
 * ⑤ `affection-impact.ts:detectImpact`＋`affectionStep`；`push／headroom／g／Δ／composed` 由 `push-capture` 写进同一份 `ctx`。
 * **待定维（F1）**：`preset.pending` 命中的情绪维**允许缺席**——不抛、不按 0／0.5 顶，只在 `nullCodes`／`nulls` 里落
 * `not_loaded` ＋ 出处（「断面 `preset.pending` 之 `emo_surprise`」）并跳算；VAD 逐量判，依赖集含待定维的量同样缺席带码，
 * 其余量照算。**十维齐的要求已去掉**：只有「非待定维缺值」才抛（该给未给＝bug，不许静默）。
 * 防环：第五对**只**吃 `previousAffection`；感情一步的 `current／base` 也只取上一轮 ⇒ 本轮新值不回喂。顺序钉死：情绪 → 感情 → 表达。
 * 既有件报出的缺口（本件不补）：`mapFifthPair().gaps` 记 `aff_trust／aff_commitment` 未载荷；`参数清单` #4 的喜悦/恐惧按 RW-4③
 * 不进映射；E3 报告 §6-3 记「走到映射目标的步长／时间常数」未载。`headroom_d` 口径仓内无出处 ⇒ 由调用方逐维给、本件不自算。
 * **缺维不整片空（F2）**：某一维没给 `headroom` **不再抛**（改前抛 ⇒ 整轮八维一格不落，即「整片空」）。改后该维只缺
 * `headrooms.<dim>` 一格：落 `nullCodes['headrooms.<dim>'] = 'not_loaded'` ＋ `gaps` 一条，`pushes／stiffness／deltas／composed`
 * 照写，其余维的 `headrooms` 照写 ⇒ `shock.ts:judgeAppraisalShock` 仍能对已有 headroom 的维算 `r_d`，不必整片判不了。
 */
import { type EmotionKernelCoefficients } from './appraisal-emotion.js';
import { type AffectionStepResult, type ImpactFinding } from './affection-impact.js';
import { type EmotionCaptureInput } from './push-capture.js';
import { type ArousalResting } from './vad.js';
import { type FifthPairRow } from './distance.js';
import type { AffectionState } from './affection-state.js';
import type { TurnContext } from '../turn-context.js';
/** 第五对映射：**只吃上一轮感情断面**（防环唯一入口）。缺省＝既有件 `distance.ts:mapFifthPair`。 */
export type FifthPairOf = (previousAffection: AffectionState) => Readonly<Record<string, number>>;
/** 一维一步入参：`s` 由评价六维给；`headroom_d` 由调用方给（`r_d` 的判据来源，口径无出处 ⇒ 本件不自算）。
 *  **可缺**：缺 ⇒ 该维只少 `headrooms.<dim>` 一格并记码，不抛、不整片空（见文件头「缺维不整片空」）。 */
export type EmotionRoundDimInput = Omit<EmotionCaptureInput, 's' | 'headroom'> & {
    readonly headroom?: number | null;
};
/** 一轮入参：感情**只**以 `previousAffection` 出现（没有「本轮感情」这个入参，结构上没有回环口）。 */
export interface EmotionRoundInputs {
    readonly appraisal: Readonly<Record<string, number>>;
    readonly coefficients?: EmotionKernelCoefficients;
    readonly emotion: Readonly<Record<string, EmotionRoundDimInput>>;
    /** 断面 `preset.pending` **原样**（例：`["appr_asem_weight","appr_bias","emo_surprise"]`）；命中的情绪维**允许缺席**（非情绪项忽略）。 */
    readonly pending?: readonly string[];
    readonly previousAffection: AffectionState;
    readonly fifthPairOf?: FifthPairOf | null;
    /** 第五对映射表两行（`app/data/resting-weights.json`，由装配层注入）。
     *  D1：`distance.ts` 不再自己读盘 ⇒ 缺省第五对**必须**拿到这两行，否则真抛（不按 0 顶、不偷偷读文件）。 */
    readonly fifthPairRows?: readonly FifthPairRow[];
    readonly vad: {
        readonly weights: Readonly<Record<string, number | null | undefined>> | null | undefined;
        readonly loads: Readonly<Record<string, number | null | undefined>> | null | undefined;
        readonly resting: ArousalResting | null | undefined;
    };
    readonly expression: (values: Readonly<Record<string, number>>, affection: Readonly<Record<string, number>>) => unknown;
}
/** 顺序钉死（乱序即红）：情绪 → 感情 → 表达。 */
export declare const EMOTION_ROUND_ORDER: readonly ["emotion", "affection", "expression"];
/** 派生三量：**段名取字典**（`DERIVED_3`），值只取 `composeVad().value` 的同名字段（不另算）。 */
export declare const DERIVED_OF_VAD: {
    readonly emo_valence: "valence";
    readonly emo_ambivalence: "ambivalence";
    readonly emo_arousal: "arousal";
};
/** 一条缺席记录（形状对齐字典 `nullEncoding.nulls` 的 `{code, why, source}`）。 */
export interface NullCodeEntry {
    readonly code: string;
    readonly why: string;
    readonly source: string;
}
/** 三量**逐量判**：待定维只挡依赖它的量（`emo_surprise` 不进 P／N，故只挡唤醒），其余照算；`null` 一律在同名 `nullCodes` 里有码。
 *  `p`／`n` 是中间质量（不是载体字段），其缺席由上游维的码覆盖。 */
export interface EmotionRoundVad {
    readonly p: number | null;
    readonly n: number | null;
    readonly valence: number | null;
    readonly ambivalence: number | null;
    readonly arousal: number | null;
    readonly clamped: Readonly<Record<string, number>>;
}
export interface EmotionRoundResult {
    readonly order: typeof EMOTION_ROUND_ORDER;
    /** 评价六维**原值**（`appraisal` 段＝入参照落，不换算）。 */
    readonly appraisal: Readonly<Record<string, number>>;
    readonly emotion: Readonly<Record<string, number>>;
    readonly headrooms: Readonly<Record<string, number>>;
    readonly stiffness: Readonly<Record<string, number>>;
    readonly deltas: Readonly<Record<string, number>>;
    readonly fifthPair: Readonly<Record<string, number>>;
    readonly vad: EmotionRoundVad;
    /** 逐维缺口（人类可读）：含「`headroom_d` 未给」与「待定维缺席」两类；**不参与判据**，只作回执。 */
    readonly gaps: readonly string[];
    /** 缺席码：`名 → 'not_loaded'`（键名与字典同名：情绪维用八维 id、派生量用 `emo_*`）。 */
    readonly nullCodes: Readonly<Record<string, string>>;
    /** `nullCodes` 的明细（码／说明／出处），出处写清是 `preset.pending` 之哪一项。 */
    readonly nulls: Readonly<Record<string, NullCodeEntry>>;
    readonly impact: ImpactFinding;
    readonly affection: AffectionStepResult;
    readonly expression: unknown;
}
/** 一轮总装：逐维一步 → 第五对 → VAD → 感情 → 表达；缺件一律抛错点名（不按 0 顶、不补默认值）。 */
export declare function emotionRound(ctx: TurnContext, inputs: EmotionRoundInputs): EmotionRoundResult;
