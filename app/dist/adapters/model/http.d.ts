/**
 * adapters/model/http.ts —— **支持 https 的产品自有 HTTP 客户端**（M1 云端路由所需）
 *
 * ## 为什么要另起一件（而不是复用 `adapters/http-post.ts`）
 * 既有 `http-post.ts` 的 `parseHttpUrl` **只处理 `http://`**（非 http 一律抛「不支持的 URL」），
 * 而云端路由的端点按简报是 `https://api.deepseek.com/...` ⇒ 直接复用会在**第一次真调用**就红，
 * 且失败原因看起来像"配置错"，不像"客户端不支持 https"。
 *
 * ## 边界（与既有客户端同形，不新增语义）
 * - **只做传输**：本件不拼业务请求体、不解析业务响应（那是 `model-remote.ts`／`model-cloud.ts` 的事）。
 * - **失败只有一种表示**：`Promise` reject；错误原文前缀与既有客户端同形
 *   （`product-http-error(<host>:<port>) …`），便于判「谁发的」。
 * - **不起定时器**：截止时刻由调用方经 `LlmRequest.deadline` 下传，适配器只在发起前检查（既有口径）。
 * - **不改 `adapters/http-post.ts`**：那件是别的写域（本单只在自己写域内新增文件）。
 */
import type { HttpPost } from '../model-remote.js';
/** 宿主 HTTP GET 形状（与 `adapters/model-route.ts` 的 `HttpGet` 同形）。 */
export interface ModelHttpGet {
    (url: string, headers?: Readonly<Record<string, string>>): Promise<{
        readonly status: number;
        readonly body: string;
    }>;
}
/** 造一对 http／https 都能走的 `POST`／`GET`（各一次连接；不复用连接池）。 */
export declare function createModelHttp(): {
    readonly post: HttpPost;
    readonly get: ModelHttpGet;
};
