/**
 * adapters/creed-induction-wire-omen.ts —— ① 征兆：对每个桩的全部段落跑 `detectOmen`（无征兆 ⇒ 到此为止）。
 */
import { type Omen, type OmenEntry } from '../core/memory/omen.js';
import type { CreedRunState } from './creed-induction-wire-state.js';
/** 征兆那一步：抛错／无征兆都记读数并返回 `null`（调用方据此停在该桩）。 */
export declare function omenStageOf(state: CreedRunState, peg: string, omenEntries: readonly OmenEntry[]): Omen | null;
