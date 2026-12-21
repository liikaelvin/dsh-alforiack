/**
 * adapters/local-service.ts —— **本机服务端点骨架**（`task-107`；适配层）
 *
 * ## 四条硬约束（Lead 定，照此实现）
 * 1. **只监听本机／私网**：`127.0.0.1` ＋ 显式私网段；**`0.0.0.0`／`::` 构造时就拒**（不可能误暴露公网）；
 * 2. **必须鉴权**：`Authorization: Bearer <sessionToken>`；**未鉴权／错 token 一律 401**；
 * 3. **拒绝可见、且不留痕**：401 带可见拒绝码（`unauthenticated`），**服务层不写任何业务留档**；
 * 4. **只转发**：路由表由调用方给（每条指向**盘上已有函数**），**本文件不实现业务规则**。
 *
 * ## 形态
 * **内嵌 HTTP 服务**（`node:http`，形状见 `node-builtins.d.ts` 的 `task-107` 追加段）；
 * **单进程**；**可优雅退出**（`close()` 返回 Promise）。
 * ⚠️ 响应**不设 `content-length`** ⇒ 由运行时按 chunked 发（避免引 `Buffer`）。
 */
import { createServer } from 'node:http';
// 一个请求怎么处理搬去 `local-service-http.ts`（body 读失败不许打崩进程）。
import { handleRequest } from './local-service-http.js';
export { UNAUTH_ROUTES } from './local-service-http.js';
/** 允许监听的地址（**白名单**）。 */
const LOOPBACK = ['127.0.0.1', 'localhost', '::1'];
/**
 * **私网前缀**（`task-144` 起**导出**，作为**唯一口径来源**；此前散在脚本里各写一套 ⇒ 出过"本机有无私网 IPv4"的分歧）。
 * 口径＝`10.`／`192.168.`／`172.16.`–`172.31.`（RFC1918）。
 */
export const PRIVATE_PREFIXES = [
    '10.',
    '192.168.',
    ...Array.from({ length: 16 }, (_, index) => `172.${String(16 + index)}.`),
];
/** **这个地址是不是私网地址**（`task-144` 追加：给"本机私网可达性"读数用，**与监听白名单同源**）。 */
export function isPrivateAddress(address) {
    return PRIVATE_PREFIXES.some((prefix) => address.startsWith(prefix));
}
/** 这个地址能不能监听（**只允许本机／私网**）。 */
export function isAllowedListenHost(host) {
    if (LOOPBACK.includes(host))
        return true;
    if (host === '0.0.0.0' || host === '::' || host === '')
        return false;
    return isPrivateAddress(host);
}
export async function startLocalService(config) {
    if (!isAllowedListenHost(config.host))
        throw new Error(`拒绝监听该地址(只允许本机/私网):${config.host}`);
    const table = new Map();
    table.set('GET /health', { method: 'GET', path: '/health', handler: () => ({ ok: true, service: 'local-service', task: 'task-107' }) });
    for (const route of config.routes)
        table.set(`${route.method} ${route.path}`, route);
    const server = createServer((request, response) => handleRequest(config, table, request, response));
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, config.host, resolve);
    });
    const address = server.address();
    const actual = typeof address === 'object' && address !== null ? { address: address.address, port: address.port } : null;
    return {
        host: config.host,
        port: actual?.port ?? config.port,
        address: () => actual,
        close: () => new Promise((resolve) => {
            server.close(() => resolve());
        }),
    };
}
//# sourceMappingURL=local-service.js.map