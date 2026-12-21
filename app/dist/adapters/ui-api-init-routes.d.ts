/**
 * `ui-api-init-routes.ts` —— **初始化四步的写路由装配**（写档案／编译／确认／重来）。
 *
 * "确认后的只读快照"不在这里（`GET /init/state` 在 `ui-api-init-extra.ts`）；
 * 本件只搬路由与把原内联 handler 提成具名函数（判据与顺序一字未改）。
 */
import type { ServiceRoute } from './local-service.js';
import type { UiWriteApiConfig } from './ui-api-config.js';
/** `/init/*` 四条写动作的装配（条数／顺序＝原 `buildWriteRoutes` 的第四至第七条）。 */
export declare function initWriteRoutesOf(config: UiWriteApiConfig): readonly ServiceRoute[];
