import type { ActAxisFile as AxisFile, ActData } from './init/act-data.js';
export declare const ACTS: readonly ["露", "给", "要", "挡", "攻", "退", "平"];
export type ActId = (typeof ACTS)[number];
/** 八情绪维（与 `act-weights.json` 行键、`emotion10.ts` 推动键同名）。 */
export declare const ACT_DIMS: readonly ["d_joy", "d_sadness", "d_acceptance", "d_disgust", "d_fear", "d_anger", "d_relief", "surprise"];
export type ActDim = (typeof ACT_DIMS)[number];
/**
 * 〔H240·返工〕**中值中性**的结构校验：声明了 `neutralAt` 的轴，两端必须关于中性点对称
 * （`(low + high)/2 = 1`，即 `low + high = 2`，容差 1e-12）。不对称 ⇒ **装载即抛**（数据坏了不 clamp 掩盖，
 * 也不等读数对不上才发现）。未声明 `neutralAt` 的轴不在此列——它们不承诺中点中性。
 *
 * 〔H262〕原来紧跟其后的 `rehashModifier` 二段校验随 `rehash` 旁路一并删除。
 */
export declare function assertAxisFile(file: AxisFile, label: string): void;
export interface ModulationResult {
    /** **逐维增益**（键＝`ACT_DIMS`；未出现的维＝1.0）：>1 放大该维、<1 抑制。 */
    readonly gainByDim: Readonly<Record<string, number>>;
    /** 读数用：**主推维**（该行为基线推动量绝对值最大的那一维）的增益。 */
    readonly factor: number;
    /** 读数用：`factor − 1`。 */
    readonly gainExcess: number;
    /** 主推维名（全 0 行＝「平」⇒ null）。 */
    readonly dominantDim: string | null;
    readonly applied: readonly {
        readonly axis: string;
        readonly param: string;
        readonly t: number;
        /** 该轴在该行为上的逐维系数组（只列填了的格）。 */
        readonly factors: Readonly<Record<string, number>>;
    }[];
    /** 跳过的轴与原因（缺值 / 参数未登记）。 */
    readonly skipped: readonly {
        readonly axis: string;
        readonly param: string;
        readonly why: string;
    }[];
}
/**
 * 计算调制。
 * @param personaValues 性格参数现值（`per_*`）；缺 ⇒ 对应轴跳过
 * @param relationValues 关系参数现值（`aff_*`）；缺 ⇒ 对应轴跳过
 */
export declare function modulationOfAct(act: ActId, personaValues: Readonly<Record<string, number>>, relationValues: Readonly<Record<string, number>>, data: ActData): ModulationResult;
/** 最终推动量＝基线 × **逐维**增益（每维独立 clamp 到矩阵口径；可饱和）。 */
export declare function applyModulation(push: Readonly<Record<string, number>>, mod: ModulationResult): Readonly<Record<string, number>>;
