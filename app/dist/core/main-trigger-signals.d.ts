/**
 * core/main-trigger-signals.ts —— **触发器名 ↔ 承载信号**：7 条触发器名的折表与收窄，
 * 以及「这条信号说的是哪个触发器事件」；不含任何判定。
 */
import { type CacheTrace, type SignalId } from './events.js';
import { SUPPORT_TRIGGER_SIGNAL_IDS } from './support-catalog.js';
/** 触发器信号清单（7 条，名字归 `team/spec-triggers.md` §2；类型由名字定：6 条 `message` ＋ 1 条 `intent`）。
 *  〔H110〕**值改由支持库目录给**（`core/support-catalog.ts` 的 `SUPPORT_TRIGGER_SIGNAL_IDS`，逐字同值）；
 *  本行仍是 `as const` 同名的导出面，`type TriggerSignalId` 的类型链一字未动。 */
export declare const TRIGGER_SIGNAL_IDS: typeof SUPPORT_TRIGGER_SIGNAL_IDS;
export type TriggerSignalId = (typeof TRIGGER_SIGNAL_IDS)[number];
/** 是不是触发器名（收窄；未知串一律 false，不猜）。 */
export declare function isTriggerSignalId(value: unknown): value is TriggerSignalId;
/**
 * **折表**：触发器名 → 清单里已有的承载信号（与 `adapters/ui-api.ts:EVENT_SIGNALS` 同一折法；
 * 那一份归入口、本件不 import 适配层——两处同值时以 `events.ts` 的同名信号为最终形态）。
 */
export declare const TRIGGER_CARRIER: Readonly<Record<TriggerSignalId, SignalId>>;
/** 触发器名 → 承载信号：清单收录同名 id 后**优先用同名**（本函数不另立清单）。未知名 ⇒ 抛。 */
export declare function carrierOfSignal(name: string): SignalId;
/**
 * 这条信号说的是**哪个触发器事件**：先看 `payload.event`（入口把外部事件原名放这里），
 * 再看 `trace.trigger`（`createSignalBridge` 也是这么留档的）。都不是触发器名 ⇒ `null`（不是触发器事件）。
 */
export declare function triggerNameOf(signal: {
    readonly payload: Readonly<Record<string, unknown>>;
    readonly trace: CacheTrace;
}): TriggerSignalId | null;
