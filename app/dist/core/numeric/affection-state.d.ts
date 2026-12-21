import type { ParamRangeBand } from '../compile/param-ranges.js';
/** S4 默认值表的路径常量（**本件不再读它**；情绪侧 `adapters/snapshot-params.ts` 仍按类读 `emo_*` 十行）。 */
export declare const S4_DEFAULTS_FILE = "app/data/s4-defaults.json";
export declare const APPROVED_STAGE3_FILE = "app/data/approved-values-stage3.json";
/** 暂缺维标记的**唯一数据源**（本件按行上的 `status` 现读，不写死维清单）。 */
export declare const AFFECTION_WEIGHTS_FILE = "app/data/affection-weights.json";
/**
 * **暂缺维**（〔R05〕）：数据件 `app/data/affection-weights.json` 里 `status:'pendingDriver'` 的行。
 * 该维**这一轮不出值**（无基座）⇒ 不进组话必填；`reason` 逐字来自数据件的 `pendingDriverReason`。
 * 渴望（`aff_longing`）：驱动源＝情绪滑动窗口统计（`win_*`），与期待链同源，归心云；链接回后补。
 */
export interface PendingDriverDim {
    readonly id: string;
    readonly reason: string;
}
/**
 * **驱动维**（〔R60〕）：数据件 `app/data/affection-weights.json` 里带 `driver` 的行。
 * 该维的值由其**窗口驱动源**每轮直接给（现为 `aff_longing` ← 期待窗口「被满足比例」的两阶段函数），
 * **不**走「主项＋修正项 → 基座 → 回归量／漂移量」那两条腿，也**不需要** `resting` 里有基座（本行本来就没 `main`）。
 * 驱动值缺（窗口里没有已定论样本）⇒ 该维不出值，由入口记进 `skipped`（理由原话「无可算输入」）。
 */
export interface DrivenDim {
    readonly id: string;
    readonly driver: string;
}
/** 一条被跳过的维：缺它**不抛**（仅暂缺维／驱动维缺值）；`upstreamValue`＝上游若给了值就记下来（不采用、不顶）。 */
export interface SkippedDim {
    readonly id: string;
    readonly reason: string;
    readonly upstreamValue: number | null;
}
/** 感情维度的一轮输入面 ＋ 冲击/回归要用的已批标量。 */
export interface AffectionState {
    /** 类概念已取消（见头注）：恒空串，仅为旧链返回形状兼容。 */
    readonly classId: string;
    readonly current: Readonly<Record<string, number>>;
    readonly base: Readonly<Record<string, number>>;
    readonly bounds: Readonly<Record<string, readonly [number, number]>>;
    /** 暂缺维（不出值、不进组话必填）；基础维缺项仍抛，不在此列。 */
    readonly skipped: readonly SkippedDim[];
    /** 〔R60〕驱动维（值由窗口驱动源每轮给；本件只交 bounds 与 id）。 */
    readonly driven: readonly DrivenDim[];
    readonly theta: {
        readonly base: number;
        readonly min: number;
    };
    readonly capC: number;
    readonly regressionRate: number;
    readonly beta: number;
    readonly gain: number;
    /**
     * 〔R54·G12〕**漂移系数**（`aff.drift_coefficient` #29，已批 0.03）。
     * 与 `regressionRate`（#30 `aff.regression_coefficient` 0.02）**是两个数、两条腿**：
     * 本条进 `感情更新机制.md` §9.3 的**偏移量腿** `(窗口统计值 − 当前值) × 本系数`；`regressionRate` 进回归量腿。
     * 以前 `buildApprovedConfig` 读进来后**没有任何消费者**（R53·G12）⇒ 这里把它接到 `AffectionState`，由 `affectionStep` 用。
     */
    readonly driftCoefficient: number;
}
/** 某一感情维在 `compile/param-ranges.ts:PARAM_RANGE_BANDS` 里的那一行（没有 ⇒ `undefined`，调用方**抛**）。 */
export declare function affectionBandOf(id: string): ParamRangeBand | undefined;
/**
 * **越界即抛并点名**（〔R49〕审计 §二⑤：`affection-state.ts:83-105` 只抄 bounds、不校验 ⇒ 负控制
 * `intimacy=2`／`trust=−2` 原样被收下）。口径与仓内其它数值件一致：**缺就是缺、坏就是坏**，不 clamp 掩盖。
 *
 * @param where 边界名（读入＝断面 `character.affection`／写入＝段 7 的 `step.after`）
 * @throws 值不是有限数 ⇒ 抛（点名维与收到的原值）；越出该维区间 ⇒ 抛（点名维、允许区间、区间出处行）
 */
export declare function assertAffectionValueWithinBand(id: string, value: unknown, where: string): number;
/** 一张感情维读数表的**逐维**校验（只校验表里出现的维；缺维由调用方另行点名）。 */
export declare function assertAffectionValuesWithinBand(values: Readonly<Record<string, number>>, where: string): void;
/**
 * **暂缺维解析（纯）**：`app/data/affection-weights.json` 的对象 → 标了 `status:'pendingDriver'` 的行。
 * - 行上有 `status` 但不是 `pendingDriver` ⇒ 抛（不认识的标记不猜）；
 * - `pendingDriver` 行**必须**带非空 `pendingDriverReason`（理由不代拟）；
 * - 没有 `rows` ⇒ 抛（读不到就报错，**不猜「没有暂缺维」**）。
 * 依据：`team/spec-longing-origin.md` §四「渴望＝暂缺维；不进组话；不编值」。
 */
export declare function pendingDriverDimsOf(weights: unknown): readonly PendingDriverDim[];
/**
 * **驱动维解析（纯）**〔R60〕：数据件 `app/data/affection-weights.json` 的对象 → 带 `driver` 的行。
 * - 行上的 `driver` 须为非空串（驱动源名，如 `expectation-window`），否则抛；
 * - 没有 `rows` ⇒ 抛（读不到就报错，**不猜「没有驱动维」**）。
 * 依据：`team/spec-longing-origin.md` §二「驱动源＝窗口统计里的『亲近被满足比例』」。
 */
export declare function drivenDimsOf(weights: unknown): readonly DrivenDim[];
/**
 * **注入口（纯）**：`resting`（断面 `character.affectionBase`）＋ **已批标量文件的对象**（`approved`）
 * ＋ **暂缺维清单**（`pending`，由装载层从数据件现读）＋ **驱动维清单**（`driven`，〔R60〕同上现读）
 * → 初值/基线/区间 ＋ θ／C／r／β_aff／k ＋ `skipped`／`driven`。
 * **不读盘**：文件怎么来的不归本件管（D1：main 注入）。
 * **必填维＝六维 − 暂缺维 − 驱动维（即基础五维）**：暂缺维／驱动维缺基座 ⇒ **不抛**；
 * 基础维缺值／无区间／已批缺项 ⇒ 仍**真抛并点名**（**不按 0 顶、不自选默认类**）。
 *
 * 〔R49·二〕`current`（可选）＝**断面 `character.affection` 的当前值**（入口按断面 `affectionPrevious` 给）。
 * 改前这里把 `current` 写死成 `{ ...current }`（＝基线本身）⇒ 位移 `d = current − base` **恒 0**
 * ⇒ `affectionStep` 的回归量 `−d·r`（§9.3）恒 0 ⇒ 感情永远不动（审计 §二③「四轮 `s7.changed=[]`」的结构性根因之一）。
 * 不给 `current` ⇒ **与改前逐字相同**（current＝base；负控制）。
 * 〔R49·三〕基线与当前值都在这里**按 `PARAM_RANGE_BANDS` 逐维校验**，越界/非有限数**抛错点名**。
 * 〔R60〕驱动维（`driven`）：**不要求 resting 里有基座**（`aff_longing` 本行无 `main`，`affectionBaseOf` 产不出），
 * 只交区间与 `driven` 清单；当前值有就校验并收下（只用于记「这一轮动没动」），没有就不出（不是 0）。
 */
export declare function buildAffectionState(resting: Readonly<Record<string, number>>, approved: unknown, pending?: readonly PendingDriverDim[], current?: Readonly<Record<string, number>> | null, driven?: readonly DrivenDim[]): AffectionState;
/**
 * 取一轮（**装载层**）：读已批标量文件 ＋ 数据件的暂缺维标记 ＋ **驱动维标记**（〔R60〕）后交给 `buildAffectionState`。
 * 缺值／区间／已批缺项 ⇒ 真抛并点名（**不按 0 顶、不自选默认类**）。
 * 〔R49·二〕`current` 可选：断面当前值（`aff_*`）；不给 ⇒ 与改前逐字相同（current＝base）。
 */
export declare function loadAffectionState(resting: Readonly<Record<string, number>>, paths?: {
    readonly approved?: string;
    readonly weights?: string;
}, current?: Readonly<Record<string, number>> | null): AffectionState;
