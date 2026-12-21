import { type TextReader } from './io-defaults.js';
import type { Resolved } from '../../types/numeric.js';
/** 规格 §1.1 的九个特征列（F8 `a_env` 取 0；F9 常数项 ≡1）。 */
export declare const KERNEL_FEATURES: readonly ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9"];
export type KernelFeature = (typeof KERNEL_FEATURES)[number];
/** 前四对八维的权威 id（第五对不在本式内）。〔H179 v4〕「期待」维已摘除（旧六维→情绪映射随之停用）。 */
export declare const FIRST_PAIR_EMOTION_IDS: readonly ["emo_joy", "emo_sadness", "emo_acceptance", "emo_disgust", "emo_fear", "emo_anger", "emo_surprise"];
/** 规格 §1.4 的 σ_k 三参（#5；文档未载）＋ §1.3 的系数形状（W 9 列 × 8 维 ＋ b 8 数）。 */
export interface SigmaParams {
    readonly tauBase: number;
    readonly kTau: number;
    readonly wTau: number;
}
export interface EmotionKernelCoefficients {
    readonly weights: Readonly<Record<string, Readonly<Partial<Record<KernelFeature, number>>>>>;
    readonly baselines: Readonly<Record<string, number>>;
    readonly sigma?: SigmaParams;
}
/** 特征／门控／逐维值三件（下游各取所需）。 */
export interface AppraisalEmotionReadout {
    readonly features: Resolved<Readonly<Record<KernelFeature, number>>>;
    readonly gates: Resolved<Readonly<Record<string, number>>>;
    readonly emotions: Readonly<Record<string, Resolved<number>>>;
}
/** 六维 → F1–F9（F8/F9 为规格定的常数列）。 */
export declare function kernelFeatures(appraisal: Readonly<Record<string, number>>): Resolved<Readonly<Record<KernelFeature, number>>>;
/** §1.4：`σ_k = clamp((ctrl − τ(ctrl))/w_τ,0,1)`，`τ(ctrl) = τ_base − κ_τ·(1−ctrl)`。 */
export declare function sigmaOf(ctrl: number, params: SigmaParams): number;
/** 评价六维 → 前四对八维（逐维 `Resolved`；某维系缺数 ⇒ 该维 `undetermined`，其余维照算）。 */
export declare function emotionValues(appraisal: Readonly<Record<string, number>>, coefficients?: EmotionKernelCoefficients): Readonly<Record<string, Resolved<number>>>;
/** 一次读出特征／门控／逐维值。 */
export declare function readAppraisalEmotion(appraisal: Readonly<Record<string, number>>, coefficients?: EmotionKernelCoefficients): AppraisalEmotionReadout;
export declare const EVAL_EMO_COEFFICIENT_FILE = "app/data/eval-emo-coefficients.json";
/** 解析系数数据文件（根对象带 `coefficients`，也接受直接给 `coefficients` 三块）；缺项／非数即抛。 */
export declare function readEmotionKernelCoefficients(raw: unknown): EmotionKernelCoefficients;
/** **注入口（纯）**：系数文件**原文** → 系数。去 BOM、解析、校验；坏 ⇒ 真抛。
 *  D1：文件怎么来的**不归本件管** —— 装配层（main）把原文／对象递进来。 */
export declare function parseEmotionKernelCoefficientsText(text: string): EmotionKernelCoefficients;
/** **注入口（纯）**：已解析的对象 → 系数（等价于 `readEmotionKernelCoefficients`，仅为调用侧对称留名）。 */
export declare function parseEmotionKernelCoefficients(raw: unknown): EmotionKernelCoefficients;
/** **产品读口（D1 起改为入参注入）**：`EVAL_EMO_COEFFICIENT_FILE` 仍是唯一的系数事实源，但
 *  **本件不再自己读盘**：读者由装配层注入（`readText`）。缺省读者仅供未迁移的旧调用点
 *  （`core/pipeline.ts`、`core/loop/l4-turn.ts` —— 不在 D1 写域）暂时取默认值，**handler 路径不经过它**。
 *  读不到／坏 ⇒ **真抛**（不返回空系数、不静默回退到门控值）。 */
export declare function loadEmotionKernelCoefficients(readText?: TextReader, path?: string): EmotionKernelCoefficients;
