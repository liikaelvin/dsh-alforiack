/**
 * adapters/creed-induction-wire-promote.ts —— ⑤ 升核心：面内选举（15 面各 1 条）＋逐条读数；被顶掉的旧核写沿革。
 */
import { type TopicStoreCore } from '../core/memory/topic-store.js';
import { promoteCore } from '../core/memory/creed-store.js';
import type { CreedRunState } from './creed-induction-wire-state.js';
/** 升核心那一步的结果（后续成长／回写要用到新的核心集与换核沿革）。 */
export interface PromoteOutcome {
    readonly promotion: ReturnType<typeof promoteCore>;
    readonly coreBefore: TopicStoreCore;
    readonly promotedNew: readonly string[];
}
/** 升核心：门槛（5／0／30 天）由 `promoteCore` 判；抛错记读数、不把整条链打断。 */
export declare function promoteStageOf(state: CreedRunState): PromoteOutcome;
