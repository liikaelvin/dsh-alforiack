/**
 * adapters/creed-induction-wire-growth.ts —— ⑥ 成长：新进核心集、还没有 `affectionPush` 的那条各跑一次成长评价。
 */
import type { CreedRunState } from './creed-induction-wire-state.js';
/** 成长那一步：逐条新核跑一次；缺输入／抛错都记读数，不打断整条链。 */
export declare function growthStageOf(state: CreedRunState, coreIds: readonly string[]): Promise<void>;
