/**
 * adapters/creed-induction-wire-chain.ts —— 单桩链的编排：征兆 → 推荐 → 选举 → 计票（顺序即判据）。
 */
import type { CreedRunState } from './creed-induction-wire-state.js';
/** 一个桩：没有可判段落就记一条读数；任一阶段没结果就停在该桩（不推进后续阶段）。 */
export declare function runPegChain(state: CreedRunState, peg: string): Promise<void>;
