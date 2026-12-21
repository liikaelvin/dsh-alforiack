/**
 * adapters/creed-induction-wire-writeback.ts —— ⑦／⑦b 回写：底色与 13 轴重算（只交读数）＋ 落库（一次写盘）。
 */
import { type AxisRecomputeReading, type RecomputeReading } from '../core/memory/creed-growth.js';
import { type TopicStoreCore } from '../core/memory/topic-store.js';
import type { PromoteOutcome } from './creed-induction-wire-promote.js';
import type { CreedRunState } from './creed-induction-wire-state.js';
import type { AffectionWriteBack, AxisWriteBack } from './creed-induction-wire-types.js';
/** 底色重算的产出（新基座只交读数，写盘归入口）。 */
export interface AffectionStageOutcome {
    readonly affectionRecompute: RecomputeReading | null;
    readonly affectionWrite: AffectionWriteBack | null;
    readonly affectionDelta: Readonly<Record<string, number>>;
}
/** ⑦ 底色重算：感情＝基座 ＋ Σ（核心集里有效信念的 push）；换核先移除旧核再加入新核。 */
export declare function affectionStageOf(state: CreedRunState, coreBefore: TopicStoreCore, promotion: PromoteOutcome['promotion']): AffectionStageOutcome;
/** 13 轴重算的产出（新轴值只交读数，写盘归入口）。 */
export interface AxesStageOutcome {
    readonly axesRecompute: AxisRecomputeReading | null;
    readonly axesWrite: AxisWriteBack | null;
    readonly axesDelta: Readonly<Record<string, number>>;
}
/** ⑦b 13 轴重算：`轴值 = 初始值 ＋ Σ（核心集里有效信念在该轴的增量）`（来路闸与底色共用一张表）。 */
export declare function axesStageOf(state: CreedRunState, coreBefore: TopicStoreCore, promotion: PromoteOutcome['promotion']): AxesStageOutcome;
/** 落库（一次写盘：信念池 ＋ 核心集；两个段互不覆盖）；返回这个库文件是否被写过。 */
export declare function persistStageOf(state: CreedRunState, promotion: PromoteOutcome['promotion'], promotedNew: readonly string[]): boolean;
