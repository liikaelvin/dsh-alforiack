/**
 * adapters/model-cloud.ts —— **云端路**（统一模型路的云端臂；同一 `Llm` 端口）
 *
 * 口径（本批 · 所有者原话：「模型调用都应该是同一条路（云端或者本地）」）：
 * - 与 `./model-local.ts` **同一个端口、同一个调法**：实现 `ports/llm.ts` 的 `Llm`，
 *   `complete(request)` 拿文本，失败一律 reject。差别只在**凭据**（云端要，本地不要）。
 * - 凭据只从**环境变量名**读（`credentialEnvName`）；本文件**不读、不落、不回显密钥本身**。
 * - **不发明端点／模型名**：URL／模型名由宿主给；缺 ⇒ 点名报错（不猜、不兜底）。
 * - 探活要发的请求由 `cloudProbeRequest` 给出（`GET <origin>/v1/models`，OpenAI 兼容惯例），
 *   GET 能力由宿主注入；探活流程在 `./model-route.ts` 一处。
 *
 * 依据：`ports/llm.ts` ＋ `adapters/model-remote.ts`（既有远端接线，本文件复用、不改其语义）。
 */
import type { Llm } from '../ports/llm.js';
import type { HttpPost } from './model-remote.js';
/** 云端路配置（**全部由宿主给**）。 */
export interface CloudModelConfig {
    /** 聊天补全端点（如 `http://host:port/v1/chat/completions`）。 */
    readonly url: string;
    /** 模型名。 */
    readonly model: string;
    /** **凭证所在的环境变量名**（凭证本身不出现）。 */
    readonly credentialEnvName: string;
    /** 宿主注入的 HTTP POST 能力。 */
    readonly httpPost: HttpPost;
    /** 毫秒墙钟（截止检查用，宿主给）。 */
    readonly nowMilliseconds: () => number;
}
/** 造云端路的 `Llm`（凭据从环境变量按名读；缺 ⇒ 调用期 reject，与端口裁决二同形）。 */
export declare function createCloudModel(config: CloudModelConfig): Llm;
/** 读凭证；缺 ⇒ **点名报错**（启动探活时就能报，不等第一次 `complete`）。 */
export declare function readCloudCredential(credentialEnvName: string, read?: (name: string) => string | undefined): string;
/** 云端探活请求＝`GET <origin>/v1/models` ＋ `authorization: Bearer <凭证>`。
 *  **只组装请求，不发请求**；GET 由宿主注入。 */
export declare function cloudProbeRequest(url: string, credentialEnvName: string, read?: (name: string) => string | undefined): {
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
};
