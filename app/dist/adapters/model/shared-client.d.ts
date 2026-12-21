/**
 * adapters/model/shared-client.ts —— **共享模型客户端工厂**（压缩与回复复用同一条模型路）
 *
 * ## 所有者口径（逐字）
 * 「凡是调用模型，都用一个请求方式，只不过提示词不一样就是了。Key是全软件共享的。」
 *
 * ## 它是什么
 * 把「解析配置（`resolveDshModelConfig`）＋ 取 key（`readDshModelApiKey`）＋ 建 http 客户端
 * （`createModelHttp`）」收进**唯一出口**，并在进程内**各解析一次、各建一次**后缓存复用：
 * - `cli/product-model.ts`（回复路）不再自己解析；
 * - `adapters/snapshot-entry.ts:localCompressModel`（压缩路）也不再自己解析；
 * 两条路从同一份已解析配置、同一个 http 客户端出发 ⇒ **回复能通 ⇒ 压缩也能通**，key 全软件共享。
 *
 * ## 边界
 * - **毫秒源不缓存**：两条路的时钟不同（回复路＝入口墙钟／真实墙钟，压缩路＝`core/clock-holder` 那只钟），
 *   故 `createSharedModelLlm` 的 `nowMilliseconds` 由调用方给，本件只缓存与时钟无关的部分。
 * - **key 三不**：不打印、不落读数、不进错误消息；只拼进 `authorization` 头（沿用 `dsh-config.ts` 口径）。
 * - **失败照抛**：解析/取 key 失败不吞错、不回退（`resolveDshModelConfig`／`readDshModelApiKey` 本来就抛）；
 *   调用方各自决定失败时怎么交回 gap（压缩＝「本轮不压」，回复＝ reject）。
 */
import type { Llm } from '../../ports/llm.js';
import type { ModelHttpGet } from './http.js';
import type { HttpPost } from '../model-remote.js';
import type { DshModelConfig } from './dsh-config.js';
/** 解析结果：config（**不含 key**）＋ 云端时才有的 `authorization` 头（key 值只在这里进头）。 */
export interface SharedModelClient {
    readonly config: DshModelConfig;
    readonly headers: Readonly<Record<string, string>> | undefined;
}
/** 解析一次、进程内缓存（config＋key 各一次）；失败照抛（不吞错、不回退）。 */
export declare function resolveSharedModelClient(): SharedModelClient;
/** 建一次、进程内复用的 http／https 客户端（POST／GET 都从这里拿）。 */
export declare function getSharedModelHttp(): {
    readonly post: HttpPost;
    readonly get: ModelHttpGet;
};
/** 用共享的已解析配置造 `Llm`（毫秒源由调用方给；两条路的钟不同，不在此缓存）。 */
export declare function createSharedModelLlm(nowMilliseconds: () => number): Llm;
