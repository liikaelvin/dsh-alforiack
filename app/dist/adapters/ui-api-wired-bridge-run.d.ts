/**
 * adapters/ui-api-wired-bridge-run.ts —— 建桥之后的一次「入队→泵→读数」（`SignalBridge.run`）：
 * 敲触发器 → 入队外部事件 → `pump()` → 检查单打勾 → 回合末再敲一拍 → 读回片区与结算读数。
 *
 * 从 `ui-api-wired.ts` 的 `createSignalBridge` 内联 `run` 按职责拆出；顺序与日志文案逐字未改。
 */
import { type CachePort, type WiredMain } from '../core/main.js';
import type { DueSettlement, SettlementRunReport } from '../core/modules/due-settlement.js';
import type { ProductTrigger } from './trigger-wire.js';
import type { createChecklistDesk } from './checklist-wire.js';
import type { BridgeRun, SignalBridge, SignalBridgeConfig, SignalModuleSpec } from './ui-api-wired-bridge-types.js';
/** `S2`：结算读数降到回交形状（只搬，不改）。 */
export declare function settlementReadoutOf(report: SettlementRunReport | null): BridgeRun['settlement'];
/** 建桥后 `run` 的依赖（全部来自 `createSignalBridge` 已建好的那一套，不另建）。 */
export interface BridgeRunDeps {
    readonly config: SignalBridgeConfig;
    readonly cache: CachePort;
    readonly main: WiredMain;
    readonly spec: SignalModuleSpec | undefined;
    readonly trigger: ProductTrigger;
    readonly checklist: ReturnType<typeof createChecklistDesk>;
    readonly settlement: DueSettlement;
    readonly readoutOwners: readonly string[];
}
/** 造桥的 `run`：任何一步失败都折进 `BridgeRun.error`，由调用方当场报错（**没有回退旧路**）。 */
export declare function bridgeRunOf(deps: BridgeRunDeps): SignalBridge['run'];
