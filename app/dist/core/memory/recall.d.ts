import type { SynonymTable } from './token-index.js';
export type RecallLevel = 'exact' | 'root' | 'prefix';
export type RecallRoute = 'relevance' | 'weight' | 'activation' | 'clarity' | 'recency' | 'mood';
/** 降级原因（＝该条缺的字段；M2）。 */
export type RecallDegraded = 'weight' | 'tokens' | 'forgetting' | 'activation';
/** 检索侧输入：只声明检索要读的格（`tokens` 须来自 B1 `extractTokens`；其余可缺席＝缺席不是 0）。
 *  **M2**：`weight`／`tokens` 允许缺（`null`≠`0`），缺即降级参与，**不再整条排除**。 */
export interface RecallInput {
    readonly id: string;
    readonly weight?: number | null;
    readonly tokens?: readonly string[];
    readonly at?: number;
    readonly lastAt?: number;
    readonly arousal?: number;
    readonly activation?: number;
    readonly recallCount?: number;
    readonly feeling?: readonly string[];
    readonly tier?: 'long' | 'creed';
    readonly archived?: boolean;
}
/** 兼容名（旧调用点＝12 格全形，`weight`／`tokens` 必在）；一律可当 `RecallInput` 传进来。 */
export interface RecallEntry extends RecallInput {
    readonly weight: number;
    readonly tokens: readonly string[];
}
/** 六路读数；`null`＝该路缺数据（不顶 0）。 */
export type RecallParts = Readonly<Record<RecallRoute, number | null>>;
export interface RecallHit {
    readonly id: string;
    readonly score: number;
    readonly rank: number;
    readonly level: RecallLevel | null;
    readonly matched: readonly string[];
    readonly parts: RecallParts;
    /** 该条缺过哪些字段（空＝六路数据齐全；供注入端标注「这条记不清了」）。 */
    readonly degraded: readonly RecallDegraded[];
}
export interface RecallOptions {
    readonly now?: number;
    readonly mood?: readonly string[];
    readonly maxRank?: number;
    readonly table?: SynonymTable;
}
/** 名次上限（M-10：取名次 ≤5；**不是**条数上限，并列可多于 5 条）。 */
export declare const RECALL_TOP_K = 5;
/** 六路权重（M-10 原文百分比）。 */
export declare const ROUTE_WEIGHTS: Readonly<Record<RecallRoute, number>>;
/** M-08／M-10 的规格常数（非可调阈值）。M-05 的 `S` 要用的 `7／0.5／0.4／0.6` **不在本件登记**：
 *  它们在 `app/data/evolution-params.json`（`forgetting.*`）由 `evolution.ts:sOf` 取用——本件曾另写一份副本，
 *  X1 单已删（同一式子只留一条实现）。 */
export declare const DAY_SECONDS = 86400, ARCHIVE_AMBIGUITY = 0.9, RECENCY_DAYS = 30, ACTIVATION_CAP = 5;
/** 六路分值的**归一域**：每路按构造落在 `[0,1]`（相关＝命中 idf ÷ 查询 idf 之和；权重／激活＝池内相对归一，最大者 1；
 *  清晰＝`1−模糊度`，模糊度∈`[0,1)`；时间＝`exp(−Δ/τ)`∈`(0,1]`；心情＝Jaccard∈`[0,1]`）。 */
export declare const ROUTE_SCORE_DOMAIN: {
    readonly low: 0;
    readonly high: 1;
};
/** M2 降级分：缺字段的那一路按「中等分」参与。**不写死结果**（D1 A-3 订正）：旧写法是孤立字面量 `0.5`，出处只有派单。
 *  现改为**由归一域算出**：中等分＝该路分值域的算术中点（`(low+high)/2`），取法沿用本仓既有口径「不偏＝区间中点」
 *  （`core/init/preset-gen.ts: neutralOf`，出处 `team/spec-preset-gen.md` §3）⇒ 域若改，本值随之改，不再是自选阈值。
 *  **残留**：该数值仍无 `team/spec-*.md` 的逐字定值（M-10／C-10 未给缺值分）⇒ 出处至今是「团队构造」；若所有者给数，只改这里一处。 */
export declare const DEGRADE_ROUTE_VALUE: number;
/**
 * 六路配分检索（M-10）。
 * @param opts.maxRank 名次上限（默认 5；**不截条数**，并列同名次者可多于它）
 * @param opts.now 当前 unix 秒（缺 ⇒ 清晰／时间两路缺席，权重重归一）；`opts.mood` 缺 ⇒ 心情路缺席
 */
export declare function rankMemories(query: string, entries: readonly RecallInput[], opts?: RecallOptions): RecallHit[];
/** 兼容名（B7 旧调用点）：第三参＝**名次上限**，不是条数。新调用请直接用 `rankMemories`。 */
export declare function searchRelated(query: string, entries: readonly RecallInput[], maxRank?: number, opts?: RecallOptions): RecallHit[];
