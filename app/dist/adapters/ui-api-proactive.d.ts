import type { ServiceRoute } from './local-service.js';
import type { ClockSource } from '../ports/clock.js';
/** 该路由的依赖：钟（每事件读一次）＋断面路径（只给自跑／测试换路径）。 */
export interface ProactiveRouteConfig {
    readonly clock: ClockSource;
    readonly snapshotFile?: string;
}
/** **`GET /proactive`**（页面重新聚焦 ⇒ 刷新一次；只读信封，无模型调用）。 */
export declare function buildProactiveRoutes(config: ProactiveRouteConfig): readonly ServiceRoute[];
