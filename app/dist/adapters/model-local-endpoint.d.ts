/**
 * adapters/model-local-endpoint.ts —— **本地端点的 Llm 接线**（适配层；`task-57`）
 *
 * ## 为什么另起一个适配器（而不是用 `model-remote.ts`）
 * `createRemoteModel` **硬要求凭据**（环境变量缺 ⇒ `reject('missing-credential')`）；
 * 而本机 `llama-server`（`E:\local-ai\runtime\llama-server.exe`，llama.cpp **b11560**）
 * 自述 **no API key**、**仅监听 `127.0.0.1`** ⇒ 用远端适配器**必然失败**。
 * ⇒ 本文件是**同一端口契约（`ports/llm.ts` 的 `Llm`）下的另一个实现**：
 *   **本地、无凭据、OpenAI 兼容**。**不改既有导出语义**（新增文件，不动 `model-remote.ts`）。
 *
 * ## 边界（团队构造 · 文档未载）
 * - 端点形状（`POST /v1/chat/completions`、`choices[0].message.content`）＝**OpenAI 兼容惯例**；
 *   本库文档未载本地端点形态 ⇒ **标团队构造**。
 * - **不发 `authorization` 头**（本地服务无鉴权）；若将来端点要鉴权，**另立单**，不在本文件里加开关。
 * - **不起定时器**：只在**发起前**检查 `request.deadline`（绝对截止时刻）；在途超时待裁（同 `model-remote`）。
 * - **HTTP 能力由宿主注入**（`adapters/http-post.ts` 的 `createHostHttpPost`），不在本文件里发明 `fetch`。
 * - **失败只有一种表示**：`Promise` reject（错误原文保留）。
 */
import type { SsePost } from './model/sse-post.js';
import type { Llm } from '../ports/llm.js';
import type { HttpPost } from './model-remote.js';
export interface LocalEndpointConfig {
    /** 端点 URL（宿主给；如 `http://127.0.0.1:8085/v1/chat/completions`）。 */
    readonly url: string;
    /** 模型名（宿主给；本地服务通常忽略，仍按契约传）。 */
    readonly model: string;
    /** 注入的 HTTP 能力（**唯一外部依赖**）。 */
    readonly httpPost: HttpPost;
    /** 〔流式〕可选：能读 `text/event-stream` 的 POST（不给 ⇒ 不实现 `stream`，调用方退回 `complete`）。 */
    readonly ssePost?: SsePost;
    /** 毫秒墙钟（测量／截止检查用；由宿主给）。 */
    readonly nowMilliseconds: () => number;
    /** 可选：`max_tokens`（不传则不发该字段）。 */
    readonly maxTokens?: number;
    /** 可选：`temperature`（本地取证建议 0；不传则不发该字段）。 */
    readonly temperature?: number;
    /**
     * 〔R38〕可选：额外请求头（**唯一用途＝云端的 `authorization`**）。
     * 本地路不给 ⇒ 与改前逐字相同（只发 `content-type`，不发 `authorization`）。
     * ⚠️ 调用方只许把 `dsh-config.ts:readDshModelApiKey()` 的 key 拼进 `Authorization` 头；
     *    **不许打印、不许写日志／读数／错误消息**。
     */
    readonly headers?: Readonly<Record<string, string>>;
    /**
     * 〔T1〕**在途超时**（可选）：返回一个在 `milliseconds` 后 settle 的 Promise。
     * 给了 ⇒ 非流式调用与它赛跑，到绝对截止时刻就 reject（`deadline-exceeded(在途超时…)`），不再无限等；
     * 不给 ⇒ 与改前逐字相同（只在发起前检查）。SSE 那条本来就按 `deadlineEpochSeconds` 主动断开。
     */
    readonly delay?: (milliseconds: number) => Promise<void>;
}
/** 本地端点的模型适配器（**无凭据**；OpenAI 兼容）。 */
export declare function createLocalEndpointModel(config: LocalEndpointConfig): Llm & {
    takeUsage?(): {
        readonly inputTokens: number;
        readonly outputTokens: number;
        readonly cacheReadInputTokens?: number;
    } | null;
};
