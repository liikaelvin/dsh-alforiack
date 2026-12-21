/**
 * core/support-consumers-request.ts —— 〔TASK-PROTOCOL-REQUEST-20261207〕**请求协议的两条读者登记**
 *
 * 抽成单独文件是为了不动 `support-consumers.ts` 的既有行数（它在 400 行棘轮登记里）。
 * 由 `support-consumers.ts` 展开进 `ARTIFACT_READERS`。
 */
import type { ArtifactReader } from './support-consumers.js';
export declare const REQUEST_ARTIFACT_READERS: readonly ArtifactReader[];
