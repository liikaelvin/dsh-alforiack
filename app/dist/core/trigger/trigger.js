import { readTriggerConfig } from './support/config.js';
import { alreadyFired, remember } from './support/dedupe.js';
import { inDeclaredOrder } from './support/order.js';
import { createRegistry } from './support/registry.js';
import { createMemoryStateStore } from './support/state.js';
import { EMPTY_TRIGGER_STATE, TRIGGER_TASK_IDS, } from './types.js';
const stateOf = (state, id) => state[id] ?? { lastAt: null, seen: [] };
/** 造一只触发器。数值全部来自数据件；本件不含任何阈值。 */
export function createTrigger(options) {
    if (options.clock === undefined)
        throw new Error('触发器必须给钟端口（clock）：时间戳只有触发器能写，但钟要靠装配注入');
    const config = options.config ?? readTriggerConfig();
    const registry = options.registry ?? createRegistry(config);
    const store = options.store ?? createMemoryStateStore(null);
    const ordered = inDeclaredOrder(registry, config.order);
    return {
        order: () => ordered.map((spec) => spec.id),
        state: () => store.read() ?? EMPTY_TRIGGER_STATE,
        tick: () => {
            // ★ 唯一读钟处：一次 tick 只读一次，五类任务共用这个数。
            const at = options.clock.now().epochSeconds;
            const previous = store.read() ?? EMPTY_TRIGGER_STATE;
            const next = { ...EMPTY_TRIGGER_STATE };
            const requests = [];
            const deduped = [];
            for (const spec of ordered) {
                const before = stateOf(previous, spec.id);
                let after = before;
                if (spec.isDue(before, at)) {
                    const key = spec.dedupeKey(before, at);
                    if (alreadyFired(before, key)) {
                        // 同一到期点发过了（连拨钟／状态丢失后的重放）⇒ 只记读数，不产请求；`lastAt` 照样前推。
                        deduped.push({ task: spec.id, dedupeKey: key });
                        after = { lastAt: at, seen: before.seen };
                    }
                    else {
                        requests.push({ task: spec.id, at, payload: spec.request(before, at), dedupeKey: key });
                        after = { lastAt: at, seen: remember(before, key, config.seenLimit) };
                    }
                }
                next[spec.id] = after;
            }
            store.write(next);
            return { at, requests, deduped };
        },
    };
}
/** 五类任务 id（简报顺序；发出顺序取 {@link Trigger.order}）。 */
export const TRIGGER_TASKS = TRIGGER_TASK_IDS;
//# sourceMappingURL=trigger.js.map