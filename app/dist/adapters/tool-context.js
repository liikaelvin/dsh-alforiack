import { TOOL_RECEIPT_BUDGET_CHARS } from '../core/tools/recall-tools.js';
import { createNoteToolPort } from './note-tool-port.js';
import { createCognitionSlotPort } from './cognition-slot-port.js';
import { createDiaryPort } from './diary-port.js';
import { cognitionSourceOf } from './cognition-read.js';
import { readDiarySource } from './diary-read.js';
import { COGNITION_STORE_FILE } from './cognition-read.js';
/** 造一份本轮的回执预算（跨 `memory.recall` 调用共享；`spend` 记的是**实际发出去**的字数）。 */
function createReceiptBudget(chars) {
    let left = Math.max(0, chars);
    return {
        remaining: () => left,
        spend: (used) => { left = Math.max(0, left - Math.max(0, used)); },
        exhausted: () => left <= 0,
    };
}
/** 造一次工具调用上下文（写口＋只读检索口）。 */
export function createProductToolContext(input) {
    const cognitionPath = input.cognitionPath ?? COGNITION_STORE_FILE;
    return {
        deps: {
            at: input.at,
            note: createNoteToolPort(input.at, input.sidePath),
            cognition: createCognitionSlotPort(input.at, cognitionPath),
            diary: createDiaryPort(input.at, input.diaryDir),
        },
        retrieval: {
            memories: input.memories,
            ...(input.memoryOptions === undefined ? {} : { memoryOptions: input.memoryOptions }),
            ...(input.blockRecall === undefined ? {} : { blockRecall: input.blockRecall }),
            receiptBudget: createReceiptBudget(input.receiptBudgetChars ?? TOOL_RECEIPT_BUDGET_CHARS),
            cognition: () => cognitionSourceOf({
                cognitionPath,
                ...(input.sidePath === undefined ? {} : { sidePath: input.sidePath }),
            }),
            diary: () => readDiarySource(input.diaryDir),
        },
    };
}
//# sourceMappingURL=tool-context.js.map