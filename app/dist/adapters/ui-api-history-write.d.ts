/**
 * `ui-api-history-write.ts` —— **历史导出／导入／会话标题**三条写动作（`/history/*`）＋它们的装配。
 *
 * 导入强制先备份再覆盖；标题那一条模型不给就退回规则兜底（不编内容）。三条都不新增写入口。
 */
import type { ServiceRoute } from './local-service.js';
import type { UiWriteApiConfig } from './ui-api-config.js';
/** `/history/*` 三条写动作的装配（条数／顺序＝原 `buildWriteRoutes` 的前三条）。 */
export declare function historyWriteRoutesOf(config: UiWriteApiConfig): readonly ServiceRoute[];
