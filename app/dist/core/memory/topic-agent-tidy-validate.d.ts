/**
 * core/memory/topic-agent-tidy-validate.ts —— 校验：v19 九条（① 段级 ＋ ②…⑧ 条级 ＋ ⑨ 解析）逐条给读数。
 */
import { type TidyValidation, type TidyValidateOptions } from './topic-agent-tidy-checks.js';
/**
 * v19 九条校验。`candidate` 是宽容解析出来的对象（含 `summaries`）。
 * ⑨ 由解析侧给出（`parseMode`），在本函数里落成一条读数；⑧ 走 `checkFactFaithfulness`（只查事实）。
 */
export declare function validateTidySummaries(candidate: Record<string, unknown>, options: TidyValidateOptions): TidyValidation;
