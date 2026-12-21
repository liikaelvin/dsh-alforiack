/**
 * core/memory/topic-agent-tidy-trace.ts —— 读数：库的树打印（桩／未成条池／太泛池，纯函数）。
 */
import { type TidyPegTable } from './topic-agent-tidy-data.js';
import { type TidyStore } from './topic-agent-tidy-store.js';
/**
 * 树打印（读数用，纯函数）：全部桩（45 个全列，空桩也列）＋各自 entries（按时间升序），另列未成条池与太泛池。
 * 桩标题＝`桩 id ＋ 定义句`；未成条池按 `at` 升序，带池级 `expireAt`；太泛池逐条带 `expireAt`（H312）。
 */
export declare function tidyTraceMarkdown(store: TidyStore, table: TidyPegTable): string;
