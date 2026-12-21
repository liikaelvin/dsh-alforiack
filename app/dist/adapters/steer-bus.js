/**
 * adapters/steer-bus.ts —— 〔memory-v2·R10〕**插队窗口**的进程内登记处（唯一一处可变状态）
 *
 * ## 为什么需要它
 * `/turn` 是一次「请求 → 长时间响应」的调用；用户在她说话时想插一句，就得有一个**跨请求**的落点。
 * 本件就是那个落点：`/turn` 开头 `open()` 一个窗口，`POST /turn/steer` 往窗口里 `push`，
 * `/turn` 在出话前从窗口 `drain`（见 `core/reply.ts` 的 `steer` 注入点），结束后 `close()`。
 *
 * ## 纪律
 * - **同一进程同一时刻只有一个窗口**：产品是一个进程服务一个会话；多开会让「插给谁」变成猜。
 *   已经有窗口时再 `open` ⇒ 先把旧窗口关掉（关掉的那个窗口后续 `push` 一律拒收）。
 * - **不进磁盘**：这是运行期排队，重启就没了（不做持久化 —— 持久化会让"隔天还在插话"变成怪事）。
 * - **窗口关了就是关了**：`push` 返回 `no-window`，路由层据此回 409（不静默吞掉用户的话）。
 * - **不编内容**：进来什么原话，出去什么原话。
 */
import { createSteerQueue } from '../core/steer.js';
let active = null;
let sequence = 0;
/** 打开一个窗口（会关掉上一个）。 */
export function openSteerWindow(id) {
    if (active !== null)
        active.closed = true;
    sequence += 1;
    const windowId = id ?? `turn-${String(sequence)}`;
    const queue = createSteerQueue();
    const current = { id: windowId, queue, closed: false };
    active = current;
    return Object.freeze({
        id: windowId,
        drain: (max) => (current.closed ? Object.freeze([]) : queue.drain(max)),
        close: () => {
            current.closed = true;
            if (active === current)
                active = null;
        },
    });
}
/** 往当前窗口塞一句话（没有窗口 ⇒ `no-window`，由路由回 409）。 */
export function pushSteer(text, at) {
    if (active === null || active.closed) {
        return Object.freeze({ accepted: false, reason: 'no-window', pending: 0, windowId: null });
    }
    const windowId = active.id;
    const accepted = active.queue.push(text, at);
    return Object.freeze({
        accepted,
        reason: accepted ? null : 'empty',
        pending: active.queue.reading().size,
        windowId,
    });
}
/** 当前窗口的状态（读数／自检用；不改任何东西）。 */
export function steerWindowState() {
    if (active === null || active.closed)
        return Object.freeze({ open: false, id: null, pending: 0, texts: Object.freeze([]) });
    const reading = active.queue.reading();
    return Object.freeze({ open: true, id: active.id, pending: reading.size, texts: reading.texts });
}
/** 自检用：把登记处清空（产品路径不调用）。 */
export function resetSteerBus() {
    if (active !== null)
        active.closed = true;
    active = null;
    sequence = 0;
}
//# sourceMappingURL=steer-bus.js.map