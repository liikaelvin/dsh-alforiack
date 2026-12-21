/**
 * `ui-api-routes-read.ts` —— **只读路由装配**（`buildUiRoutes`）。
 *
 * 每条只把请求转到盘上已有的函数／常量（`LANDS_ON` 是证据表）。
 */
import type { ServiceRoute } from './local-service.js';
import type { UiApiConfig } from './ui-api-config.js';
/** 造 UI 接口的路由表（**全是只读**；无任何写入口）。 */
export declare function buildUiRoutes(config: UiApiConfig): readonly ServiceRoute[];
