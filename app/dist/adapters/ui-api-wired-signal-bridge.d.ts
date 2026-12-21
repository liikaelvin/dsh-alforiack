/**
 * adapters/ui-api-wired-signal-bridge.ts —— 真入口的**唯一装配** `createSignalBridge`：
 * 装配（`createWiredMain`）→ 入队一条外部事件 → `pump()` 抽干 → 从片区读回产物。
 *
 * 从 `ui-api-wired.ts` 按职责拆出：本件只做编排；结算装配在 `ui-api-wired-bridge-settlement.ts`、
 * 模块登记在 `ui-api-wired-bridge-modules.ts`、一次运行在 `ui-api-wired-bridge-run.ts`。
 * 日志、顺序与错误分支逐字未改（`S2`／`X2`／`R3` 的注释随段保留）。
 */
import type { SignalBridge, SignalBridgeConfig } from './ui-api-wired-bridge-types.js';
/**
 * **造一条入口→信号→`createWiredMain` 的桥**：装配（`createWiredMain`）→ 入队一条外部事件 → `pump()` 抽干 →
 * 从片区读回产物。**不抛**：任何一步失败都折进 `BridgeRun.error`，由调用方当场报错（**没有回退旧路**）。
 * 日志三行（入队／逐条处理／泵完），`trigger` 里带外部事件原名。
 */
export declare function createSignalBridge(config: SignalBridgeConfig): SignalBridge;
