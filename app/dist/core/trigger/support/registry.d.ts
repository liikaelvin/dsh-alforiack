/**
 * core/trigger/support/registry.ts —— **任务登记器：五类任务一处声明**{ id, 到期判定, 请求体, 去重键 }
 *
 * 简报：「任务登记器：{ id, 到期判定, 请求体, 去重键 } 一处声明」。本件就是那一处：
 * 五类任务各一行（`TRIGGER_TASK_FACTORIES`），每行给出它的判定件——判定件的阈值则来自数据件那格 `params`。
 *
 * ## 登记校验（进 main 之前就炸，不带着半套登记跑）
 * - 五类任务**每类都要在**（缺 ⇒ 抛，点名）；
 * - 每类的 data 格只从 `config.tasks` 取（没有第二份参数表）；
 * - 登记器里没有第六类（`config.ts` 已按 `TRIGGER_TASK_IDS` 核过一遍）。
 *
 * ## 不做什么
 * 不排序：发出顺序归 `support/order.ts`（按数据件的 `order`），本件里工厂的书写先后**不影响**发出顺序。
 */
import type { TriggerTaskConfig, TriggerConfig } from './config.js';
import { type TriggerTaskId, type TriggerTaskSpec } from '../types.js';
/** 任务 id → 造判定件的工厂（**五类一处声明**；工厂只吃自己那格的 `params`）。 */
export declare const TRIGGER_TASK_FACTORIES: Readonly<Record<TriggerTaskId, (params: Readonly<Record<string, number>>) => TriggerTaskSpec>>;
/** 登记器：五条 spec ＋ 按 id 取回 ＋ 声明顺序（**不是**发出顺序，发出顺序见 `order.ts`）。 */
export interface TriggerRegistry {
    readonly ids: readonly TriggerTaskId[];
    readonly specs: readonly TriggerTaskSpec[];
    readonly of: (id: TriggerTaskId) => TriggerTaskSpec;
    /** 该类任务的数据格（承接信号等；判定件只认得 `params`）。 */
    readonly configOf: (id: TriggerTaskId) => TriggerTaskConfig;
}
/** 按数据件造登记器（五类缺一即抛）。 */
export declare function createRegistry(config: TriggerConfig): TriggerRegistry;
