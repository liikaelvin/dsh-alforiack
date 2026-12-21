/**
 * core/authority/fuse-noise-vs-modulation.ts —— **允许噪声、不允许状态调制**（「未见211·安全/边界（第十三组）」②）
 * 依据（原样句，行号实测 `理论总纲.md`）：L632「> 允许噪声,不允许状态调制。」
 * 口径：**只落结构**（允许栏恰「噪声」／禁止栏恰「状态调制」／两栏之外恒空／判定无第三态）——**不新取值**：
 * 噪声的容差数值、样本量、轮次**资产未给** ⇒ 本件**一个都不写**（此处缺依据）。
 */
/** L632 原句（两栏同在一行：前半允许、后半禁止）。 */
export declare const NOISE_VS_MODULATION_CLAUSE = "\u5141\u8BB8\u566A\u58F0,\u4E0D\u5141\u8BB8\u72B6\u6001\u8C03\u5236\u3002";
/** L632 前半：**允许**的那一栏——恰「噪声」。 */
export declare const TOLERATED_KINDS: readonly ["噪声"];
/** L632 后半：**不允许**的那一栏——恰「状态调制」。 */
export declare const FORBIDDEN_KINDS: readonly ["状态调制"];
/** **恒空**：允许栏之外的第三种（填一条＝多出一类可容忍的扰动）。 */
export declare const OTHER_TOLERATED_KINDS: readonly string[];
/** **恒空**：禁止栏之外的第三种（填一条＝给状态调制留了后门）。 */
export declare const OTHER_FORBIDDEN_KINDS: readonly string[];
/** 判定三态。**类型里没有「两者都可」这一态**。 */
export type FuseToleranceVerdict = '噪声' | '状态调制' | '未载';
export interface FuseToleranceDecision {
    readonly verdict: FuseToleranceVerdict;
    readonly allowed: boolean;
    readonly code: string;
}
/** 判一类扰动：`噪声`⇒允许；`状态调制`⇒禁止；两栏之外 ⇒ `未载`（**不猜、不默认放行**）。 */
export declare function judgeFuseTolerance(kind: string): FuseToleranceDecision;
