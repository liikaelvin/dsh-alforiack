import { createModelHttp } from './http.js';
import { createHostSsePost } from './sse-post.js';
import { createHostDelay } from './delay.js';
import { createLocalEndpointModel } from '../model-local-endpoint.js';
import { readDshModelApiKey, resolveDshModelConfig } from './dsh-config.js';
let sharedClient = null;
let sharedHttp = null;
/** 解析一次、进程内缓存（config＋key 各一次）；失败照抛（不吞错、不回退）。 */
export function resolveSharedModelClient() {
    if (sharedClient !== null)
        return sharedClient;
    const config = resolveDshModelConfig();
    const headers = config.target === 'cloud'
        ? { authorization: `Bearer ${readDshModelApiKey({ ignoreEnvKey: true }).key}` }
        : undefined;
    sharedClient = { config, headers };
    return sharedClient;
}
/** 建一次、进程内复用的 http／https 客户端（POST／GET 都从这里拿）。 */
export function getSharedModelHttp() {
    if (sharedHttp === null)
        sharedHttp = createModelHttp();
    return sharedHttp;
}
/** 用共享的已解析配置造 `Llm`（毫秒源由调用方给；两条路的钟不同，不在此缓存）。 */
export function createSharedModelLlm(nowMilliseconds) {
    const { config, headers } = resolveSharedModelClient();
    return createLocalEndpointModel({
        url: config.endpoint,
        model: config.model,
        httpPost: getSharedModelHttp().post,
        nowMilliseconds,
        ssePost: createHostSsePost(),
        delay: createHostDelay(),
        ...(headers === undefined ? {} : { headers }),
    });
}
//# sourceMappingURL=shared-client.js.map