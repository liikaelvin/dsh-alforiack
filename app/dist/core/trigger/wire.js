/**
 * 把这次 tick 的请求逐条翻成信号并交给 main。
 *
 * - 顺序＝`requests` 的顺序（触发器已按数据件的 `order` 排好，本件不再排）；
 * - 载荷：任务自己那份 ＋ `event`（任务名，供下游按名字认）＋ `triggerDedupeKey`（同一到期点的留痕）；
 * - `trace.trigger` 记任务名（main 只要求非空串），`trace.at` 就是触发器给的时间；
 * - 〔B-30〕`roundAt` ＝**这一拍的时刻**（`TriggerTick.at`，由调用方原样传进来）——它不是某条请求的时刻，
 *   而是「这一轮跑在什么时候」。缺 ⇒ `main.enqueue` 抛并点名（本件不补、不读钟）。
 */
export function wireRequests(requests, registry, sink, roundAt) {
    const rows = [];
    for (const request of requests) {
        const carrier = registry.configOf(request.task).carrier;
        const signal = sink.enqueue({
            id: carrier,
            trigger: request.task,
            roundAt,
            at: request.at,
            payload: { ...request.payload, event: request.task, triggerDedupeKey: request.dedupeKey },
        });
        rows.push({ task: request.task, at: request.at, seq: signal.trace.seq, carrier, dedupeKey: request.dedupeKey });
    }
    return rows;
}
/** 造一只「触发器 → main」的跑手（最小闭环；装配点调 `run()` 即可）。 */
export function createTriggerRunner(options) {
    return {
        run: () => {
            const tick = options.trigger.tick();
            // 〔B-30〕这一拍唯一的时间（`tick.at`）原样交给 main：既是 `roundAt`，也是缺省 `at` 的来源。
            const rows = wireRequests(tick.requests, options.registry, options.sink, tick.at);
            return { tick, rows };
        },
    };
}
//# sourceMappingURL=wire.js.map