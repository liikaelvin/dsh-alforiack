/**
 * adapters/local-service-http.ts —— **本机服务的一个请求怎么处理**（从 `local-service.ts` 原样搬出）
 *
 * 为什么单独成文件：`readBody` 的 reject 原来落在 `try` 之外、外层 IIFE 也没 `.catch`，
 * 一次超 1MB 的 POST（或客户端传到一半断开）就是**未处理的 Promise rejection**，
 * Node 默认会把整个服务进程带走（实测 exit 1，客户端连响应都收不到）；
 * 且 `local-service.ts` 已到 400 行线，函数不能就地再长。
 *
 * 分工：`local-service.ts`＝建服务／监听／退出；本件＝按路由表处理单个请求（鉴权、CORS、页面、body）。
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { LocalServiceConfig, ServiceRoute } from './local-service.js';
/**
 * **未鉴权豁免清单**（`task-131`；**必须最小化**）。
 *
 * ## 为什么恰有 `/pair/qr`
 * 它的用途是「**手机在配对前读到"往哪连"**」——手机此刻**还没有 token**，
 * 若它也要鉴权，**配对流程根本起不来**（`task-130` 复核实测：未带 token 探活得 401 ⇒ 流程断）。
 *
 * ## 安全边界（豁免的代价，逐条写清）
 * - **只读**：`GET`，不改任何状态；
 * - **只回白名单四键**：`serviceId`／`hosts`／`handshakePath`／`protocolVersion`（`ui-api.ts` 的 `PAIR_QR_FIELDS`）；
 * - **无凭据**：**不回吐配对码／token／任何疑似凭据**（Lead 2026-10-13 裁定）；
 * - **除它以外一律要 Bearer**：**加一条这条路就多一个未鉴权面** ⇒ 新增必须走裁定＋登记。
 */
export declare const UNAUTH_ROUTES: readonly string[];
/**
 * **一个请求的完整处理**（从 `startLocalService` 的 `createServer` 回调原样搬出）。
 *
 * 为什么单独成函数：`readBody` 的 reject 原来落在 `try` 之外、外层 IIFE 也没 `.catch`
 * ⇒ 一次超 1MB 的 POST（或客户端传到一半断开）就是**未处理的 Promise rejection**，
 * Node 默认会把整个服务进程带走（实测 exit 1，客户端连响应都收不到）。
 * 现在：读 body 与业务同在一个 `try` 里（超限回 413），IIFE 末尾再挂一层 `.catch`。
 */
export declare function handleRequest(config: LocalServiceConfig, table: ReadonlyMap<string, ServiceRoute>, request: IncomingMessage, response: ServerResponse): void;
