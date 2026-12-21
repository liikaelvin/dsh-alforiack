import { type HeartbeatConfig } from '../core/heartbeat.js';
import type { ClockSource } from '../ports/clock.js';
import { type HeartbeatTrigger } from './heartbeat-gate.js';
import type { ServiceRoute } from './local-service.js';
import type { BridgeRun } from './ui-api-wired.js';
/** 该路由的挂载路径（页面按它轮转；与 `GET /proactive` 并列，不改其语义）。 */
export declare const HEARTBEAT_PATH = "/heartbeat";
/** 交给 main 的一拍（`at`＝本件唯一一次读钟的读数；`deadlineEpochSeconds`＝开口那一路的截止时刻）。 */
export interface HeartbeatRunInput {
    readonly at: number;
    readonly trigger: HeartbeatTrigger;
    readonly deadlineEpochSeconds: number | null;
}
export interface HeartbeatRouteConfig {
    readonly clock: ClockSource;
    readonly snapshotFile?: string;
    readonly refreshConfigFile?: string;
    readonly heartbeatConfigFile?: string;
    readonly memoryFile?: string;
    /**
     * **一拍经 main 跑的出口**（装配给；`adapters/ui-api-all.ts` 用 `createSignalBridge(...).run` 包成这一格）。
     * 不给 ⇒ 本函数当场抛：本路由**没有**「入口自己结算」的第二条路（旧路已在 H42·V4 删除）。
     */
    readonly runBeat: (input: HeartbeatRunInput) => Promise<BridgeRun>;
}
/** 配置面：`heartbeat` 一节的**唯一**数值源是 `app/data/proactive-config.json`；缺节 ⇒ 抛（不补默认档位）。 */
export declare function readHeartbeatConfig(file?: string): HeartbeatConfig;
/** **`GET /heartbeat?visible=1|0&trigger=enter|fire[&deadlineEpochSeconds=…]`**。 */
export declare function buildHeartbeatRoutes(config: HeartbeatRouteConfig): readonly ServiceRoute[];
