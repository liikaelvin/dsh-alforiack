import type { ToolDefinition } from './registry.js';
export { MIN_USEFUL_RECEIPT_CHARS, RECEIPT_TURN_BUDGET_EXHAUSTED, TOOL_RECEIPT_BUDGET_CHARS } from './receipts.js';
/** 三件只读工具（注册表条目）。 */
export declare const memoryRecallDefinition: ToolDefinition;
export declare const cognitionReadDefinition: ToolDefinition;
export declare const diaryReadDefinition: ToolDefinition;
