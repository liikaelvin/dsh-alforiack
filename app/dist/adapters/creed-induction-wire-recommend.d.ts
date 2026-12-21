/**
 * adapters/creed-induction-wire-recommend.ts —— ② 推荐：只读征兆那一段（`recommendClaim`；提不出就答没有）。
 */
import type { Omen, OmenEntry } from '../core/memory/omen.js';
import type { CreedRunState } from './creed-induction-wire-state.js';
/** 推荐那一步：抛错／答没有／被形式约束拦下都记读数并返回 `null`。 */
export declare function recommendStageOf(state: CreedRunState, peg: string, omen: Omen, omenEntries: readonly OmenEntry[]): Promise<string | null>;
