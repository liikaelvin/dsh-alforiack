/**
 * adapters/model-local.ts —— **本地路**（统一模型路的本地臂；同一 `Llm` 端口）
 *
 * 口径（本批 · 所有者原话：「模型调用都应该是同一条路（云端或者本地）」）：
 * - 本文件只做**接线**：本地＝无凭据、OpenAI 兼容端点，实现 `ports/llm.ts` 的 `Llm`。
 *   ⇒ 与 `./model-cloud.ts` **同一个端口、同一个调法**（`complete(request)`，失败一律 reject）。
 * - **不发明端点**：URL／模型名由宿主（CLI／环境变量）给；本文件没有兜底字面量、没有默认值。
 * - 探活只给出**要访问哪个 URL**；真正的 GET 能力由宿主注入（`adapters/http-post.ts`），
 *   探活流程与云端臂**同一处**（`./model-route.ts` 的 `probeModelRoute`）。
 * - 失败只有一种表示：`Promise` reject（`ports/llm.ts` 裁决二）。
 *
 * 依据：`ports/llm.ts`（端口契约）＋ `adapters/model-local-endpoint.ts`（既有本地接线，本文件复用、不改其语义）。
 */
import { createLocalEndpointModel } from './model-local-endpoint.js';
import { parseHttpUrl } from './http-post.js';
/** 造本地路的 `Llm`（无凭据；OpenAI 兼容）。 */
export function createLocalModel(config) {
    assertRouteFields(config.url, config.model, 'local');
    return createLocalEndpointModel({
        url: config.url,
        model: config.model,
        httpPost: config.httpPost,
        nowMilliseconds: config.nowMilliseconds,
    });
}
/** 本地探活地址＝**端点 origin 的 `/health`**（llama.cpp server 健康面；与 `cli/turn-local.ts` 既有轮询同路径）。
 *  **只给 URL，不发请求**；GET 由宿主注入。 */
export function localProbeUrl(url) {
    const target = parseHttpUrl(url);
    return `http://${target.host}:${String(target.port)}/health`;
}
/** 两条路共用的入参校验：缺什么就点名（**不填默认值**）。 */
export function assertRouteFields(url, model, kind) {
    if (url === '')
        throw new Error(`${kind} 路缺端点：URL 未给（不发明默认端点）`);
    if (model === '')
        throw new Error(`${kind} 路缺模型名：模型未给（不发明默认模型）`);
}
//# sourceMappingURL=model-local.js.map