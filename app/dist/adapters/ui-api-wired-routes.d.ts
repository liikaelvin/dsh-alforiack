/**
 * adapters/ui-api-wired-routes.ts —— 三条生命周期路由（`GET /app/open`／`GET /app/close`／`GET /tick`）：
 * 把请求翻成信号交给**同一个** `createSignalBridge` 装配，再把接线读数随响应回交。
 *
 * 从 `ui-api-wired.ts` 按职责拆出：路由表／handler／`weatherReality` 转调与响应块；
 * 方法、路径、顺序、错误降级与文案逐字未改（**仍是三条 `GET`，不动 `WRITE_ACTIONS`**）。
 */
import { type DialogueCompose } from '../core/main.js';
import type { ClockSource } from '../ports/clock.js';
import type { SelfActInjection } from './ui-api-wired-self-act.js';
import type { ServiceRoute } from './local-service.js';
export interface SignalRouteConfig {
    readonly clock: ClockSource;
    readonly log?: (line: string) => void;
    /** 世界消息的出话体（见 `SignalBridgeConfig.dialogue`）；本组路由**必须**有它，否则装配建不起来。 */
    readonly dialogue: DialogueCompose;
    /** 缓存片区根（缺省＝`MAIN_CACHE_ROOT`；与 `/turn` 那一路共用同一个根，自测时可指到别处）。 */
    readonly cacheRoot?: string;
    /** `R3`：自主行动的来源（缺省＝按真实数据件装；`false` ＝明确关掉，读数写清）。 */
    readonly selfAct?: SelfActInjection | false;
    /** `S2`：到期结算账本根（装配侧缺省＝`PRODUCT_SETTLEMENT_ROOT`；自跑／门禁指到 `_tmp/**`）。 */
    readonly settlementRoot?: string;
    /**
     * 〔H74〕**现实同步读数口**（可选）。给 ⇒ `/app/open`／`/tick` 的响应体多一块 `weatherReality`；
     * 不给 ⇒ 响应**逐字不变**（`check-routes.mjs` 自搓配置、不给这一格 ⇒ 门禁**不触网**）。
     * 产出形状与降级口径由 `./ui-api-wx.ts` 负责；本层只转调、不判天气、不造数值。
     */
    readonly weatherReality?: () => unknown;
}
/** 〔H74〕转调现实同步读数口：**读数口的失败不换 500**（`check-routes` R4「零 500」）⇒ 降级为一块「推算」读数。 */
export declare function weatherRealityBlockOf(readout: () => unknown): Promise<unknown>;
/**
 * **生命周期事件的入口**（`GET /app/open`／`GET /app/close`／`GET /tick`）：把请求翻成信号交给
 * **同一个** `createWiredMain` 装配去处理。
 * - 三条都是 `GET`：**不动 `WRITE_ACTIONS`**（仍恰 5 条），也不新增业务落盘；
 * - `/app/open` 可带宿主给的 `lastSeenAt`（离线判定用）与 `deadlineEpochSeconds`（世界消息进对话链的截止时刻）；
 *   两者**都不给默认值**（缺 ⇒ 该链路按缺项如实报错或如实不判入睡）；
 * - **世界消息的回应随响应回交**：`dialogueListeners`／`worldReply` 两块直接来自 `WiredMain.wiring()` 与片区
 *   `dialogue` 的读回 —— 「世界说了话 ⇒ 有人接吗」在真实入口上看得见，而不是只在报告里。
 * - **`X2` 键集读数也随响应回交**：`wiring.triggerKeys`／`missingTriggerKeys`／`unlistedTriggerKeys`
 *   直接来自 `WiredMain.wiring()`——「这套装配该交代哪几个键、实际没交代哪几个」在真实入口上看得见。
 */
export declare function buildSignalRoutes(config: SignalRouteConfig): readonly ServiceRoute[];
