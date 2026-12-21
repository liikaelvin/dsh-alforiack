/**
 * core/memory/topic-agent-tidy-validate-item.ts —— 校验：v19 一条摘要的 ②…⑧ 逐条读数（① 与 ⑨ 是段级）。
 */
import { type PosTable } from './fact-check.js';
import { type TidyPegTable } from './topic-agent-tidy-data.js';
import { type TidySummaryRow } from './topic-agent-tidy-checks.js';
/** 一条摘要的 ②…⑧ 校验与读数（① 与 ⑨ 是段级，不在这里）。 */
export declare function tidyItemOf(raw: unknown, index: number, texts: readonly string[], table: TidyPegTable, posOf: PosTable, summaryMaxChars: number): TidySummaryRow;
