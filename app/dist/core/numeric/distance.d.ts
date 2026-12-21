/**
 * core/numeric/distance.ts —— **距离与量纲**(L-55 默认口径)
 *
 * 出处:Lead 已采纳惯例 **L-55** —— 距离默认 **欧氏 ＋ z-score 标准化**;
 * 且 **原型必须与样本同变换**(硬要求)。
 *
 * ⇒ 本文件**不提供**「拿两个已各自变换过的向量来比距离」这种接口:
 *   唯一的距离入口是 `sandboxDistance(sample, prototype)`,**同一次拟合**同时变换两者。
 */
import type { Resolved } from '../../types/numeric.js';
/** z-score 的拟合结果(均值 / 标准差)。 */
export interface Standardizer {
    readonly mean: readonly number[];
    readonly std: readonly number[];
}
/**
 * 用**同一批样本**拟合 z-score(总体标准差)。
 * 标准差为 0 的维度 ⇒ 分母取 1(该维在变换后恒为 0;**不引入任何数值默认值**)。
 */
export declare function fitStandardizer(samples: readonly (readonly number[])[]): Resolved<Standardizer>;
/** 按给定统计量做 z-score 变换(样本与原型**必须用同一份**统计量)。 */
export declare function transform(vector: readonly number[], standardizer: Standardizer): readonly number[];
/** 欧氏距离。 */
export declare function euclidean(left: readonly number[], right: readonly number[]): number;
/**
 * **唯一入口**:在**样本**上拟合 z-score,并用**同一份**统计量同时变换样本与原型,再取欧氏距离。
 * ⇒ 结构上保证「原型与样本同变换」(L-55 硬要求)。
 */
export declare function sameTransformDistance(sample: readonly number[], prototype: readonly number[], fitOn: readonly (readonly number[])[]): Resolved<{
    readonly distance: number;
    readonly standardizer: Standardizer;
}>;
/** 映射表数据件：`app/data/resting-weights.json` 的 `emo_approach`／`emo_distance` 两行（逐条带 `basis`）。 */
export declare const FIFTH_PAIR_ROWS_FILE = "app/data/resting-weights.json";
export declare const FIFTH_PAIR_IDS: readonly ["emo_approach", "emo_distance"];
/** 一条载荷：`column`＝感情维 id，`w`＝系数，`role`＝主项／修正项，`basis`＝`team/spec-resting-weights.md` §2 依据标签。 */
export interface FifthPairTerm {
    readonly column: string;
    readonly w: number;
    readonly role: 'main' | 'correction';
    readonly basis: readonly string[];
}
export interface FifthPairRow {
    readonly d: string;
    readonly terms: readonly FifthPairTerm[];
}
export interface FifthPairMapping {
    readonly approach: number;
    readonly distance: number;
    readonly gaps: readonly string[];
}
/** 读两行映射表**入参**（已解析对象／文件原文由装配层给）；缺行 ⇒ 抛（不代拟）。
 *  D1：本件**不再自己读盘** —— 旧行为是模块级 `const FIFTH_PAIR_ROWS = loadFifthPairRows()`（import 期 IO），
 *  现已删除：谁要这两行，谁把行递进来（`parseFifthPairRows` 只做**形状与缺行**校验，不碰 fs）。 */
export declare function parseFifthPairRows(raw: unknown): readonly FifthPairRow[];
/** 文件**原文** → 两行（去 BOM、解析、再按 `parseFifthPairRows` 校验）。**纯函数**：不读盘。 */
export declare function readFifthPairRows(text: string): readonly FifthPairRow[];
/** 感情六维 → 第五对。`t=(x−min)/(max−min)`（RW-6）；`T_m=t_m(w_m>0)｜1−t_m`；
 *  `s=clamp(|w_m|·T_m·(1+Σ_k (w_k/|w_m|)(2t_k−1)),0,1)`（RW-11）。本件只搬数据件系数，不设数值。
 *  `参数清单` §3.1 #4 的「喜悦／恐惧」两输入**不进本映射**：本步只由感情六维映射（不经评价、不读 `emo_*`）。
 *  `rows`＝`resting-weights.json` 的 `emo_approach`／`emo_distance` 两行（**必给**，由装配层注入）。 */
export declare function mapFifthPair(affection: Readonly<Record<string, number>>, bounds: Readonly<Record<string, readonly [number, number]>>, rows: readonly FifthPairRow[]): FifthPairMapping;
