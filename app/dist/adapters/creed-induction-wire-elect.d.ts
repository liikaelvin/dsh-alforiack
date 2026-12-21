/**
 * adapters/creed-induction-wire-elect.ts —— ③ 选举与 ④ 计票落库（该桩全部历史条目逐条投票；支持 > 反对且规律才立住）。
 */
import { type ElectFact, type ElectReading } from '../core/memory/creed-elect.js';
import type { Omen } from '../core/memory/omen.js';
import type { CreedRunState } from './creed-induction-wire-state.js';
/** 选举那一步：抛错记读数并返回 `null`（调用方据此停在该桩）。 */
export declare function electStageOf(state: CreedRunState, peg: string, claim: string, facts: readonly ElectFact[]): Promise<ElectReading | null>;
/** 计票落库那一步：`applyElection` 判立住／落选，并把结果记进读数与 standing／guesses。 */
export declare function applyElectionStage(state: CreedRunState, peg: string, claim: string, omen: Omen, elect: ElectReading): void;
