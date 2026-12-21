/**
 * `ui-api-routes-write.ts` —— **写动作路由装配**（`buildWriteRoutes`；仍恰 5 条写入口）。
 *
 * 按"历史 / 初始化 / 回合"三组装配；handler 实现在各自职责件里（装配只做三组拼接）。
 */
import type { ServiceRoute } from './local-service.js';
import type { UiWriteApiConfig } from './ui-api-config.js';
/** **写动作**（`task-112`）：**只这五条**，且**都在既定动作之内**（见 `WRITE_ACTIONS` 的注释）。 */
export declare function buildWriteRoutes(config: UiWriteApiConfig): readonly ServiceRoute[];
