/**
 * core/tools/product-registry.ts —— **产品工具注册表**（四条固定成员，注册即固定）
 *
 * 所有者 2026-12-06 裁定：「现有工具是最小闭环的固定成员，不设计卸载/启停」。
 *
 * ## 固定成员（`TASK-AGENT-TOOLS-20261206` R3）
 * `edit_cognition`／`memory.recall`／`cognition.read`／`diary.read`。
 *
 * ## 为什么在这里
 * - `edit_cognition` 的 schema 原在 `adapters/tool-turn.ts`（手写声明），执行器在
 *   `core/tools/model-tools.ts`；现在 schema 搬到本条目的 `schema`，执行仍委托既有执行器
 *   ⇒ function calling 与 `[[tool]]` 文本块**共用同一执行器**，行为逐字不变；
 * - `promptLine` 是 L0 与稳定层提示词的唯一来源（不再有第二份手写清单）；
 * - 没有 `enabled`／unload：四条写在这里就是全部。
 */
import type { LlmToolSpec } from '../../types/llm.js';
import { type ToolDefinition } from './registry.js';
/** 统一工具块示例（提示词里**唯一**一份；kinds／稳定层都从它取）。 */
export declare const TOOL_BLOCK_EXAMPLE = "[[tool]]{\"tool\":\"edit_cognition\",\"args\":{\"type\":\"self\",\"action\":\"write\",\"text\":\"\u2026\"}}[[/tool]]";
/** `edit_cognition` 的 function calling 声明（逐字搬自 `adapters/tool-turn.ts`）。 */
export declare const EDIT_COGNITION_SPEC: LlmToolSpec;
/** 四条固定成员（顺序＝`specs()` 的顺序；提示词顺序由 `promptOrder` 定）。 */
export declare const PRODUCT_TOOL_DEFINITIONS: readonly ToolDefinition[];
/** 产品注册表（唯一一份；没有任何启停开关）。 */
export declare const PRODUCT_TOOL_REGISTRY: import("./registry.js").ToolRegistry;
