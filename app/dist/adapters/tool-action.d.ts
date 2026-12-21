/**
 * adapters/tool-action.ts —— **行动步骤**：出话之前，先让她决定要不要动工具
 *
 * ## 为什么要单独一步（照 `@deepseek-ai/dsh-agent-loop` 的思路）
 * 实测（2026-12-05）：把工具塞进**说话那次调用**（文本工具块或 function calling）都不稳——
 * 她的出话提示词第一句就是「只输出角色说出的内容，不写旁白」，模型因此不敢在台词里写工具块，
 * 也不愿意为工具中断说话 ⇒ 嘴上说「记下了」，系统里什么都没有。
 *
 * DSH 的循环里，**行动与说话是分开的步骤**。这里照做：
 *
 * ```
 * 用户话 → 行动步骤（带 tools、短提示词、只决定「调不调」）→ 执行 → 出话（不带 tools，只出台词）
 * ```
 *
 * 行动步骤只回 `tool_calls` 或什么都不做；**它不说话**，所以不受「只输出台词」的约束。
 *
 * ## 工具清单与执行器
 * 一律来自产品注册表（`core/tools/product-registry.ts`）：本件不手写第二份清单，
 * 也不认识具体工具的参数（按 id 分派 `registry.executeOne`）。
 *
 * ## 纪律
 * - 失败不关闭这一轮（工具失败只进读数；这一轮照常说话）；
 * - `at` 由调用方给（这一拍），本件不读钟；
 * - 只调一次模型（不循环）；调不到就什么都不做。
 */
import type { Llm } from '../ports/llm.js';
import type { ToolResult } from '../core/tools/model-tools.js';
import type { ToolContext } from '../core/tools/registry.js';
export interface ToolActionInput {
    /** 这一拍的时刻（调用方给；本件不读钟）。 */
    readonly at: number;
    /** 用户这一轮说的话。 */
    readonly sentence: string;
    readonly llm: Llm;
    /** 写口＋检索口（由装配层给；本件不读盘）。 */
    readonly context: ToolContext;
}
export interface ToolActionReading {
    readonly ran: boolean;
    readonly calls: number;
    readonly results: readonly ToolResult[];
    readonly gap: string | null;
}
/** 跑一次行动步骤（**不抛**：失败只进读数）。 */
export declare function runToolAction(input: ToolActionInput): Promise<ToolActionReading>;
