import type { ClockSource } from '../ports/clock.js';
import type { TriggerSink, WiredTriggerRow } from '../core/trigger/wire.js';
import { EMPTY_TRIGGER_STATE, type TriggerTaskId } from '../core/trigger/types.js';
import type { TriggerStateStore } from '../core/trigger/support/state.js';
/** 触发器状态格的产品落点（工作区根相对）。 */
export declare const TRIGGER_STATE_FILE = "app/runtime/signals/trigger-state.json";
/** 文件状态格：读一次／写一次，原子写（`.tmp`→`rename`）。文件不在 ⇒ `null`（＝还没存过）。 */
export declare function createFileStateStore(file?: string): TriggerStateStore;
/** 本件的入参（钟——触发器唯一读它的地方；其余全是落点）。 */
export interface ProductTriggerConfig {
    /** 钟端口（触发器 `tick()` 里唯一读它一次；本件自己不读）。 */
    readonly clock: ClockSource;
    /** 状态格落点（缺省 {@link TRIGGER_STATE_FILE}）。 */
    readonly stateFile?: string;
    /** 数据件（缺省＝`app/data/trigger-config.json`，由 `readTriggerConfig()` 严格读）。 */
    readonly configFile?: string;
    readonly log?: (line: string) => void;
}
/** 一次闭环的读数（装配层拿 `at` 去喂 app.open 的 t2 与空闲判定）。 */
export interface TriggerFire {
    /** 本次读钟的结果（epoch 秒）——**这一拍唯一的时间**。 */
    readonly at: number;
    readonly rows: readonly WiredTriggerRow[];
    /** 本次被去重挡下的（同一到期点发过了；只留读数）。 */
    readonly deduped: readonly {
        readonly task: TriggerTaskId;
        readonly dedupeKey: string;
    }[];
}
/** 产品触发器：`fire()` 一次＝读钟一次 ⇒ 到期请求 ⇒ 交 main。 */
export interface ProductTrigger {
    readonly fire: () => TriggerFire;
    /** 发出顺序（数据件 `order`；读数用）。 */
    readonly order: () => readonly TriggerTaskId[];
}
/**
 * **接线：`createTriggerRunner({trigger, registry, sink})`**（简报 ② 的原句）。
 * `sink` 就是建好之后的 `main`（`main.enqueue` 满足 `TriggerSink`）。
 */
export declare function createProductTrigger(sink: TriggerSink, config: ProductTriggerConfig): ProductTrigger;
/** 空状态的导出（自跑／判据要从「没发过」起时用它，不新造第二份）。 */
export { EMPTY_TRIGGER_STATE };
