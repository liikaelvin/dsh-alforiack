import type { RetrievalResult } from '../retrieval-tools.js';
import type { BlockRecallReading } from './registry.js';
/**
 * 单次工具回执的字数上限（所有者 2026-11-25：「单轮回执总量 3000 字」）。
 * 〔T2 收口〕检索旁路退役后**这里是唯一一份**（旧 `retrieval-loop.ts:MAX_RECEIPT_CHARS` 已删）；
 * 回执超了明说「还有几条没展开」，不静默截断。
 */
export declare const TOOL_RECEIPT_BUDGET_CHARS = 3000;
/**
 * 〔单轮累计闸〕**本轮预算用完时的那一句**（所有者口径：「用尽明说，这一段没查」）。
 * 短句是刻意的：它本身也是回执，不能长到又占预算。
 */
export declare const RECEIPT_TURN_BUDGET_EXHAUSTED = "\uFF08\u672C\u8F6E\u56DE\u6267\u5B57\u6570\u5DF2\u5230\u4E0A\u9650\uFF1A\u8FD9\u4E00\u6BB5\u8FD9\u6B21\u6CA1\u67E5\u3002\uFF09";
/**
 * 〔单轮累计闸〕**低于这个剩余字数就不查了**：连「表头＋还有几条没展开」都装不下，
 * 查了也只能给她一句挤不下的残句 ⇒ 走「用尽」那条路（明说没查，不硬塞）。
 */
export declare const MIN_USEFUL_RECEIPT_CHARS = 32;
/** 预算口的窄化类型（与 `registry.ts:ReceiptBudget` 同形；本件只读剩下的那一格）。 */
interface ReceiptBudgetLike {
    readonly remaining: () => number;
    readonly spend: (chars: number) => void;
}
export declare const charCount: (text: string) => number;
/** 这一跳实际能用的字数＝min(单次 3000, 本轮剩余)。 */
export declare function receiptLimitOf(budget: ReceiptBudgetLike | undefined): number;
/** 第几条（1 起）：`bodies` 里已有几条。 */
export declare const shownOf: (bodies: readonly unknown[]) => number;
/** 截断提示（「还有 N 条没展开」那句本身也占回执；装不下就从尾部退行，直到它也能装下）。 */
export declare function truncationNoteOf(limit: number, hidden: number, limitedByTurnBudget: boolean): string;
/** 收尾：记一笔实际字数并把这一段交出去。 */
export declare function finishReceipt(budget: ReceiptBudgetLike | undefined, content: string): string;
/** 记一笔**实际**发出去的字数（超发不可能：逐行都是按 limit 判的）。 */
export declare function spendOf(budget: ReceiptBudgetLike | undefined, content: string): void;
/** 命中回执：逐条原文，到「这一跳的可用字数」就停并写清「还有几条没展开」。 */
export declare function receiptOf(label: string, result: RetrievalResult, budget?: ReceiptBudgetLike): string;
/**
 * 〔memory-v2·R9-part2〕**整段翻**的回执：关键词长得像时段键（`2026-11-29#睡前`）时，
 * 直接给那一段的原句（不是摘要）。同一份 3000 字预算，超了同样明说。
 */
export declare function blockReceiptOf(seg: string, reading: BlockRecallReading, budget?: ReceiptBudgetLike): string;
export {};
