/**
 * core/trigger/trigger.ts —— **触发器本体**：唯一读墙钟、唯一产带时间戳请求的地方
 *
 * ## 一件事
 * `tick()`：**读一次钟** → 按数据件的 `order` 逐类判到期 → 到期且这个到期点没发过 ⇒ 产一条
 * `{ task, at, payload, dedupeKey }`。`at` 就是那一次读钟的结果（本件之外没有第二份时间）。
 *
 * ## 为什么这样切
 * - **唯一时间源**：`clock.now()` 在本件只出现一次（`tick` 的第一行）；五类任务的 `request()` 结构上
 *   **拿不到 `at`**（只回 `payload`），所以「谁都能读钟」这条缝在类型上就封了。
 * - **main 不读钟**：请求出本件时已带 `at`；进 main 只需 `enqueue({id, trigger, at, payload})`，
 *   main 那一条「`request.at` 给了就不读钟」的分支因此必然命中（见 `wire.ts`）。
 * - **顺序显式**：发出顺序只认 `support/order.ts` + 数据件的 `order`，与本件里 spec 的书写先后无关。
 * - **去重**：`support/dedupe.ts` 按 `task@到期点` 查/记；同一到期点连拨两次钟只出一条。
 *
 * ## 不做什么
 * 不翻信号（`wire.ts`）、不调模型、不写盘、不判业务（该不该开口／整理内容全在下游）。
 * 一次 `tick()` 不排任何异步、不 await：它是同步纯算术（除了那一次读钟与一次状态读写）。
 */
import type { ClockSource } from '../../ports/clock.js';
import { type TriggerConfig } from './support/config.js';
import { type TriggerRegistry } from './support/registry.js';
import { type TriggerStateStore } from './support/state.js';
import { type TriggerState, type TriggerTaskId, type TriggerTick } from './types.js';
export interface TriggerOptions {
    /** 钟端口：**本件唯一读它的地方**（缺 ⇒ 抛，不自己造一只真钟）。 */
    readonly clock: ClockSource;
    /** 数据件（已读好的）；不给 ⇒ 读 `app/data/trigger-config.json`。 */
    readonly config?: TriggerConfig;
    /** 状态格；不给 ⇒ 内存格（进程内自持）。 */
    readonly store?: TriggerStateStore;
    /** 登记器；不给 ⇒ 按数据件现造（五类一处声明在 `support/registry.ts`）。 */
    readonly registry?: TriggerRegistry;
}
export interface Trigger {
    /** 本件认出的事件名——**发出顺序**（数据件 `order`）；报告与判据读这一格。 */
    readonly order: () => readonly TriggerTaskId[];
    /** 当前状态（读一次；判据用）。 */
    readonly state: () => TriggerState;
    /** 一次节拍：读一次钟，产 0..5 条带时间戳的请求。 */
    readonly tick: () => TriggerTick;
}
/** 造一只触发器。数值全部来自数据件；本件不含任何阈值。 */
export declare function createTrigger(options: TriggerOptions): Trigger;
/** 五类任务 id（简报顺序；发出顺序取 {@link Trigger.order}）。 */
export declare const TRIGGER_TASKS: readonly TriggerTaskId[];
