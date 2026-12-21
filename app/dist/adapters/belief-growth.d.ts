/**
 * adapters/belief-growth.ts —— 〔成长〕信念变动 ⇒ **对这个人的人格轴微调** ⇒ 走初始化链路重算基线
 *
 * ## 所有者口径（2026-12-08）
 * > 「产生新的信念，模型要做的是：这句话，对于这个人（把哪些轴给他看）产生的影响。返回后走初始化链路（后台）
 * >  把牵扯面算好，当前轮次结束后替换好相关文件。」
 * > 「只是用初始化链路里面的算式把初始值加偏移值之后的新值算一遍，应该会得到新的基线和权重，
 * >  但是不改变当前状态，改变的是下一轮的推动量。」
 *
 * ## 形状（一条变动的信念一次模型调用，逐条；一轮上限 {@link MAX_GROWTHS_PER_ROUND}）
 * ```
 * 信念文本 ＋ 15 根轴的清单（id／问句／两端）  ──模型──▶  push{轴 id → 增量}
 * push 落到该条信念的 `push` 格（信念库）
 * 新轴值 = recomputeAxes(初始值 axes, 当前核, 带 push 的核, 13 轴 id)      ← 既有算式，不新造
 * 走初始化链路：新轴值 → bits → restingOf／affectionBaseOf → personaPositionsOf → applyPersonaEndpoints
 *   ⇒ 新的基线（resting 十维／affectionBase 六维／personaAxes）
 * **只写 `initParams`（基线）**：`character` 块（当前情绪／感情当前值／派生量）一个字不动。
 * ```
 *
 * ## 档案隔离
 * 写盘前比对「任务启动时的档案 id」与「现在 `state/archive-layout.json` 的 current」：
 * 任一未知或不同 ⇒ **不写**，记读数（`archive-switched`／`archive-unknown`）。两处写盘都过这道闸。
 *
 * ## 不做的事
 * 不新造阈值、不碰 `character` 块、不改 `axes`（初始值）、不重试模型调用（一次一条）。
 */
import { type InitParams } from '../core/init/init-params.js';
import { type BeliefStore } from '../core/memory/belief.js';
import type { Llm } from '../ports/llm.js';
import type { Timestamp } from '../types/time.js';
/** 一轮最多做几条成长（防信念大洗牌时把模型打爆）。 */
export declare const MAX_GROWTHS_PER_ROUND = 3;
/** 单条信念任一轴的增量上限（**归一化**，绝对值）：模型给的是「轴位 t∈[0,1]」的偏移。 */
export declare const MAX_PUSH_ABS = 0.5;
/** 轴滑条的量程（`initParams.axes` 的刻度：−100…+100）。 */
export declare const AXIS_SLIDER_SPAN = 200;
/** 轴表的一行（给模型看的形状）。 */
export interface AxisCatalogRow {
    readonly id: string;
    readonly question: string;
    readonly left: string;
    readonly right: string;
}
/** 一次成长的入参。 */
export interface BeliefGrowthInput {
    readonly llm: Llm;
    readonly at: number;
    readonly deadline: Timestamp;
    readonly store: BeliefStore;
    /** 本轮**有变动**的信念 id（created／replaced；由调用方给，不猜）。 */
    readonly changedIds: readonly string[];
    readonly snapshotFile?: string;
    readonly storeFile?: string;
    readonly archiveLayoutFile?: string;
}
/** 一次成长的结果（没落盘的原因也照实报）。 */
export interface BeliefGrowthReading {
    readonly at: number;
    readonly tried: number;
    readonly pushed: readonly {
        readonly beliefId: string;
        readonly axes: readonly string[];
    }[];
    readonly errors: readonly string[];
    readonly written: 'ok' | 'archive-switched' | 'archive-unknown' | 'no-change' | 'no-init-params';
    readonly axisBefore: Readonly<Record<string, number>> | null;
    readonly axisAfter: Readonly<Record<string, number>> | null;
    readonly restingBefore: Readonly<Record<string, number>> | null;
    readonly restingAfter: Readonly<Record<string, number>> | null;
}
/** 当前档案 id（`state/archive-layout.json` 的 `current`；读不到 ⇒ `null`）。 */
export declare function currentArchiveIdOf(layoutFile?: string): string | null;
/** 13 轴 id（`preset-axis.json` 的 axes ＋ personalityAxes）。 */
export declare function axisIdsOf(file?: string): readonly string[];
/** 轴表（给模型看：id／问句／两端语义）。 */
export declare function axisCatalogOf(file?: string): readonly AxisCatalogRow[];
/**
 * **重算基线与轴值**（纯编排，不写盘）：轴值＝初始值＋Σ（当前核的 push）；
 * 再走初始化链路（bits → restingOf／affectionBaseOf → personaAxes → applyPersonaEndpoints）得到新基线。
 */
export declare function rebaseBeliefBaseline(input: {
    readonly params: InitParams;
    readonly creeds: readonly {
        readonly id: string;
        readonly status?: string;
        readonly affectionPush?: Readonly<Record<string, number>>;
    }[];
    readonly coreIds: readonly string[];
    readonly axisIds: readonly string[];
}): {
    readonly axisValues: Readonly<Record<string, number>>;
    readonly personaAxes: Record<string, number>;
    readonly resting: Record<string, number>;
    readonly affectionBase: Record<string, number>;
};
/** 解析模型回的 `push`（只收对象；轴 id 与上限由调用方校验；空对象＝这条信念不推）。 */
export declare function parsePushOf(raw: string): Record<string, number>;
/**
 * **跑一轮成长**（后台；调用方不要 await 在对话路径上）。
 *
 * 顺序：读库与断面 → 逐条变动信念调模型得 push → 落信念库（`push` 格）→ 重算基线与轴值 → 写回断面。
 * 档案 id 在**启动时**与**写盘前**各读一次，不同就不写。
 */
export declare function runBeliefGrowth(input: BeliefGrowthInput): Promise<BeliefGrowthReading>;
/** 判一条信念是否算「有变动」（给调用方用：created／replaced 的 id 清单）。 */
export declare function changedBeliefIdsOf(before: BeliefStore, after: BeliefStore): readonly string[];
/** `readBeliefStore` 的转出（调用方要读库时用这个，别自己拼形状）。 */
export declare function beliefStoreOfFile(file: string): BeliefStore;
