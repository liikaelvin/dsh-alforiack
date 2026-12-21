import { writeSnapshot } from '../snapshot.js';
/** 本模块的 id ＝缓存片区名（回执落 `app/runtime/cache/heartbeat-beat.json`）。 */
export const HEARTBEAT_BEAT_MODULE_ID = 'heartbeat-beat';
/** 载荷里的 `at`：入口若已为本拍读过钟就带上（同拍同源）；没给 ⇒ 用 `pump` 的 `now`。非数 ⇒ 抛（不补）。 */
const beatAtOf = (payload, now) => {
    const raw = payload['at'];
    if (raw === undefined || raw === null)
        return now;
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        throw new Error(`心跳拍载荷的 at 不是有限数：${JSON.stringify(raw) ?? 'undefined'}（不补默认值）`);
    }
    return raw;
};
/** 载荷里的 `deadlineEpochSeconds`（开口那一路的截止时刻）：没给 ⇒ `null`（那一支如实说缺，不代填）。 */
const deadlineOfPayload = (payload) => {
    const raw = payload['deadlineEpochSeconds'];
    if (raw === undefined || raw === null || raw === '')
        return null;
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        throw new Error(`心跳拍载荷的 deadlineEpochSeconds 不是有限数：${JSON.stringify(raw) ?? 'undefined'}（不补默认值）`);
    }
    return raw;
};
/**
 * 造 `s14.time` 的**实现体**（`createWiredMain({ timeStep })` 登记它；不注入 ⇒ 仍走 `timeStepModule` 的
 * `unimplemented` 回执，见 `core/main.ts`）。
 *
 * 一拍：`settle` → 有 `proactive_cross` 才 `open` → `queue` → `deliver` → 有东西要落才 `writeSnapshot`。
 * **不吞错**：任何一步抛都往上抛，由 `pump` 折成 `stopped='error'`（游标不前进，入口据此 500 并点名）。
 */
export function createHeartbeatBeatSpec(ports) {
    const handle = async ({ signal, now }) => {
        const at = beatAtOf(signal.payload, now);
        const deadline = deadlineOfPayload(signal.payload);
        const run = ports.settle(at);
        const crosses = run.settled.events.filter((event) => event.kind === 'proactive_cross');
        const opened = crosses.length === 0
            ? { lines: [], note: '无 proactive_cross ⇒ 不开口（结算／判断 0 次模型调用）' }
            : await ports.open(run, at, deadline);
        const queued = ports.queue(run.state.pendingEvents, opened.lines);
        const delivered = ports.deliver(queued);
        for (const item of delivered)
            ports.display?.(`${item.memoryId ?? '—'}｜${String(item.at)}｜${item.text}`);
        const wrote = run.settled.prepared || delivered.length > 0
            ? writeSnapshot(ports.withState(run.before, ports.clear({ ...run.state, pendingEvents: queued })), ports.snapshotFile, ports.writeText).path
            : null;
        const patch = {
            owner: HEARTBEAT_BEAT_MODULE_ID,
            data: {
                status: 'beat',
                at,
                signalSeq: signal.trace.seq,
                signalAt: signal.trace.at,
                settled: run.settled.reason,
                cross: crosses.length,
                delivered: delivered.map((item) => ({ at: item.at, text: item.text, memoryId: item.memoryId })),
                modelCalls: opened.lines.length,
                wrote,
                note: opened.note,
                reason: run.reason,
            },
        };
        return { patch: [patch], emits: [] };
    };
    return {
        id: HEARTBEAT_BEAT_MODULE_ID,
        on: ['s14.time'],
        requires: [],
        provides: [`cache:${HEARTBEAT_BEAT_MODULE_ID}`],
        handle,
    };
}
//# sourceMappingURL=heartbeat-beat.js.map