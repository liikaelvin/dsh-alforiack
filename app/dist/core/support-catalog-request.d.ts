/**
 * core/support-catalog-request.ts —— 〔TASK-PROTOCOL-REQUEST-20261207〕**外部请求的三条条目**
 *
 * 抽成单独文件是为了不动 `support-catalog.ts` 的既有行数（它已在 400 行棘轮登记里）；条目 id 接在
 * 各自类末尾（S18／L08／V14），不重编号、不改旧条目。由 `support-catalog.ts` 展开进 `SUPPORT_ACTIONS`。
 */
import type { SupportEntry } from './support-catalog.js';
export declare const REQUEST_SUPPORT_ACTIONS: readonly SupportEntry[];
