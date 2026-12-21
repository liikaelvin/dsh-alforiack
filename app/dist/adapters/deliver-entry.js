import { clearedState, deliverPending, settleAtEntry, withSettleState } from './entry-pipeline.js';
/** 入口配送：结算是**读**、结果写断面；`snapshotFile` 只给自跑换路径用（缺省＝单一事实源那份）。 */
export function deliverAtEntry(clock, snapshotFile) {
    try {
        const settle = settleAtEntry({ clock, ...(snapshotFile === undefined ? {} : { snapshotFile }) });
        return { settle, pendingEvents: deliverPending(settle.pending), note: settle.reason };
    }
    catch (error) {
        return { settle: null, pendingEvents: [], note: `送达未做（结算不可用 ⇒ 队列原样留着）：${error.message}` };
    }
}
/** 交付后清空队列：在**本轮写回后的断面**上盖结算状态（`lastRefreshAt` 取结算那一次的值；空队列＝已送达）。 */
export function clearDelivered(after, delivery) {
    return delivery.settle === null ? after : withSettleState(after, clearedState(delivery.settle.state));
}
//# sourceMappingURL=deliver-entry.js.map