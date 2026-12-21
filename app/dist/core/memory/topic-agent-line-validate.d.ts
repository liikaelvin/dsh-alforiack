/**
 * core/memory/topic-agent-line-validate.ts —— 校验：v9 旧编造校验（对照用）与六条结构化校验（逐条给读数）。
 */
import { type PosTable } from './fact-check.js';
import { type ContentWordsOf } from './theme-of-event.js';
import { type TopicLine } from './topic-agent-line.js';
import { type TopicActionValidation } from './topic-agent-line-parse.js';
/**
 * **旧编造校验（⑥）——`deprecated`（H284 起不再被调用，保留便于对照）**。
 *
 * @deprecated（H284）实词逐字或字二元组重叠 ≥0.5 的判据把语义生长判成编造，属误杀；
 * 现役判据是 `fact-check.ts:checkFactFaithfulness`。本函数保留便于新旧对照，运行时不再调用。
 *
 * 判据：摘要里除虚词／标点外的每个实词，必须逐字出现于该对话段原文，或字二元组包含度 ≥ 0.5。
 * 被取代原因（所有者裁定逐字）：「这个程度的校验不该存在。事实性的校验没问题，但是语义生长是正常的。」
 * 它把同义替换／概括／抽象／换说法一并判成编造，现役判据是 `fact-check.ts:checkFactFaithfulness`。
 */
export declare function checkSummaryFaithfulness(summary: string, texts: readonly string[], contentWordsOf: ContentWordsOf): {
    readonly ok: boolean;
    readonly offenders: readonly string[];
    readonly checked: readonly string[];
    readonly coverage: number;
};
/**
 * **结构化校验**：六条逐条判，读数一条不落（`app/scripts/h278-topic-agent-check.mjs` 逐条造反例）。
 * @deprecated〔H303〕v9 链已从产品路径摘掉（改用文件末尾的 v19 整理链 `tidySegment`）；保留本件只为回退，产品不再调用。
 *
 * `texts` 是该对话段**全部**句子原文（校验面不截断：截断只影响喂模型，不影响「原文里有没有」）。
 */
export declare function validateTopicAction(candidate: Record<string, unknown>, lines: readonly TopicLine[], texts: readonly string[], posOf: PosTable): TopicActionValidation;
