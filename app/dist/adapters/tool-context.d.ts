/**
 * adapters/tool-context.ts —— **工具上下文的产品接线**（一次装配，三处共用）
 *
 * 她这一轮的工具执行要两样东西：
 * - `ToolDeps`：便签／认知／日记的**写口**（`core/tools/model-tools.ts` 既有 port）；
 * - `RetrievalToolContext`：`memory.recall`／`cognition.read`／`diary.read` 的**只读取料口**。
 *
 * 本件只做接线：记忆切片由调用方给（或给读盘闭包），认知／日记走既有两个读口。
 * **惰性**：只有真的调了检索工具才会读盘（没人调工具的那一轮不多读一次）。
 */
import type { BlockRecallReading, ToolContext } from '../core/tools/registry.js';
import type { MemoryEntry, MemorySearchOptions } from '../core/retrieval-tools.js';
export interface ProductToolContextInput {
    /** 这一拍的时刻（来自请求/触发器；本件不读钟）。 */
    readonly at: number;
    /** 记忆切片（惰性：工具真被调了才取）。 */
    readonly memories: () => readonly MemoryEntry[];
    /** 检索选项（`now` 等；缺省由既有检索实现自己处理）。 */
    readonly memoryOptions?: () => MemorySearchOptions;
    /** 〔memory-v2·R9-part2〕按块开窗（块键 ⇒ 那一段原句）；不给 ⇒ 块键按关键词查。 */
    readonly blockRecall?: (seg: string) => BlockRecallReading | null;
    /**
     * 〔单轮累计闸〕本轮回执累计预算（缺省＝`TOOL_RECEIPT_BUDGET_CHARS`）。
     * **每建一次上下文就是新的一轮**（本件由装配层每轮调一次）⇒ 预算天然按轮重置、不跨轮泄漏。
     */
    readonly receiptBudgetChars?: number;
    /** 认知层槽位文件（缺省＝产品既有落点）。 */
    readonly cognitionPath?: string;
    /** 认知层副状态文件（缺省＝`app/runtime/cognition-side.json`）。 */
    readonly sidePath?: string;
    /** 日记目录（缺省＝`app/runtime/diary`）。 */
    readonly diaryDir?: string;
}
/** 造一次工具调用上下文（写口＋只读检索口）。 */
export declare function createProductToolContext(input: ProductToolContextInput): ToolContext;
