/**
 * core/request-queue.ts —— 〔B-31〕main 的**请求队列**（按发起时刻排队、串行、一次一个、不丢不合并）
 *
 * ## 一句话
 * 一个请求＝`{ roundAt, signals }`（**发起时刻** ＋ 这一轮要跑的若干条信号）。请求进队列后**不立刻跑**；
 * 队列按 `roundAt` **升序**取（同刻按到达先后，稳定），**同一时刻只允许一个请求在跑**，跑完再取下一个。
 * 于是「谁先跑」由**请求发起的时刻**决定（所有者裁定 `DECISIONS #69`
 * 「实际上的时序是由请求发起的时间排队保证的。」）。
 *
 * ## 五条判定（与任务简报 §一 逐条对应）
 * 1. **入队**：`enqueue({roundAt, signals})` 只排队，不执行；回交一张票（`index` 入队号／`arrival` 到达序／`roundAt`）。
 * 2. **排序**：`roundAt` 升序；**同刻按 `arrival`**（入队先后）——插入时就地排好，取队头即最小。
 *    ⚠️ 排序**不看** `signals` 里任何时刻（`signal.at` 是「这条信号自己发生在何时」，不是「这一轮何时发起」）。
 *    本件对 `S` 是**不透明**的（泛型），物理上读不到信号里的 `at`——判据由类型面保证，不只是口头纪律。
 * 3. **串行**：`run(executor)` 是唯一执行口；已有一次抽干在跑 ⇒ 新来的请求**排队等它**（`run()` 加入同一次抽干，
 *    不并发跑第二个 executor）。`run()` 的 while 循环一直抽到队列空——中途入队的也会被这一轮带走。
 * 4. **迟到**：入队时 `roundAt < 已见最大 roundAt`（`watermark`，含还在队里没跑的）⇒ 记一条 `late-request` 读数
 *    （`late()`），并在这条请求的收据上标 `late=true` 与提交时水位；**仍照常补跑**（不丢、不改序）。
 *    水位取「已见」而不是「已跑完」的理由：验收②要求「先发起大 `roundAt`、后发起小 `roundAt`」在**还没开跑**时
 *    就记迟到；「已处理的最大」是「已见的最大」的子集，④ 的情形同样被这条覆盖（两种水位都在读数里给出）。
 * 5. **上限**：队列有上限（`capacity`，产品侧来自数据件 `app/data/request-queue.json`）——
 *    满了**当场抛 `RequestQueueFullError`（red）并点名**第几条请求、`roundAt` 多少、容量多少；
 *    **绝不静默丢**：抛出去的请求从没入队，队里原有的请求一条不动（`dropped()` 恒 `0`）。
 *
 * ## 不做什么（免得把「没做」读成「做了」）
 * - **不合并**：没有去重、没有合并、没有「同刻合成一条」——合并会改变「她经历了几轮」；
 * - **不读钟**：本件没有任何取时调用（`Date.now`／`performance.now`／`node:timers` 一个都没有，
 *   见检件 `_tmp/b31/neg.md` ⑧）；时间只从请求的 `roundAt` 来；
 * - **不设定时器**：没有 `setTimeout`／`setInterval`／`setImmediate`——空闲就是空闲，没人来叫就什么也不发生；
 * - **不建第二个执行口**：执行什么由 `run(executor)` 的调用方决定（main 里就是 `enqueue`＋`pump`），
 *   本件只管「谁先谁后、一次几个」。
 *
 * ## 观测口（读数用）
 * `stamp` 是**可选注入的观测时钟**（只在收据上记 `startedAt`／`finishedAt`，**不参与排序、不参与判定**）；
 * 不注入 ⇒ 收据里这两个字段为 `null`（本件不自己取时，main 也不为它读钟）。
 */
/** 队列上限的兜底值：与数据件 `app/data/request-queue.json` 的 `capacity` 同值。
 *
 * 为什么代码里还留一个数：main 的落点／配置**全由装配注入**（〔H35·F1〕），没有注入这一格时也得出一个上限
 * （「队列无上限」不是本单要的东西）。产品装配按数据件注入（`core/request-queue-config.ts`），
 * 本常量只作缺注入时的兜底；两者的相等由检件 `_tmp/b31/check-b31.mjs` 现读现比，不靠人记。
 */
export const DEFAULT_REQUEST_QUEUE_CAPACITY = 16;
/** 队列满 ⇒ **抛这个**（red；点名容量／在队条数／被拒的那一条）。不是警告，不是静默丢。 */
export class RequestQueueFullError extends Error {
    /** 上限（条）。 */
    capacity;
    /** 拒收时队里已有多少条没跑。 */
    pending;
    /** 被拒的是第几条入队请求（`index`）。 */
    index;
    /** 被拒请求的发起时刻。 */
    roundAt;
    constructor(capacity, pending, index, roundAt, source) {
        super('[request-queue] 队列满（red）：容量 ' + String(capacity) + '（来源：' + source + '），'
            + '现在队里已有 ' + String(pending) + ' 条没跑 ⇒ 拒收第 ' + String(index) + ' 条请求'
            + '（roundAt=' + String(roundAt) + '）；**不丢、不合并、不顶掉队里的**（要想继续请先把队抽干）');
        this.name = 'RequestQueueFullError';
        this.capacity = capacity;
        this.pending = pending;
        this.index = index;
        this.roundAt = roundAt;
    }
}
/** 造一只请求队列（纯件：零 I/O、零读钟、零定时器）。 */
export function createRequestQueue(options = {}) {
    const capacity = options.capacity ?? DEFAULT_REQUEST_QUEUE_CAPACITY;
    if (!Number.isInteger(capacity) || capacity <= 0) {
        throw new Error('[request-queue] 容量必须是正整数：' + String(capacity) + '（0 或负数会把「不丢」变成「全丢」）');
    }
    const capacitySource = options.capacitySource ?? 'core/request-queue.ts:DEFAULT_REQUEST_QUEUE_CAPACITY（数据件 app/data/request-queue.json 的同值兜底）';
    const stamp = options.stamp ?? null;
    /** 待跑（按 `roundAt` 升序、同刻按到达序——插入时就地排好）。 */
    const pending = [];
    const lateReadings = [];
    const fullReadings = [];
    const history = [];
    /** 入队计数（只增；拒收的那一条不占号）。 */
    let nextIndex = 1;
    /** 已见的最大发起时刻（含在队未跑的）。 */
    let watermark = null;
    /** 已跑完的最大发起时刻。 */
    let processedWatermark = null;
    /** 正在跑的抽干（加入者拿同一个）。 */
    let inFlight = null;
    /** 「有一次抽干在跑」的同步标志（`inFlight` 要等微任务才挂上，串行判定不能等它）。 */
    let draining = false;
    const enqueue = (request) => {
        const roundAt = request.roundAt;
        if (typeof roundAt !== 'number' || !Number.isFinite(roundAt)) {
            throw new Error('[request-queue] 请求的 roundAt 必须是有限数（这一轮的发起时刻）：' + String(roundAt) + '（不拿 0 或别的时刻顶）');
        }
        if (!Array.isArray(request.signals)) {
            throw new Error('[request-queue] 请求的 signals 必须是数组（可以是空数组＝这一轮没有信号）：' + JSON.stringify(request.signals));
        }
        const index = nextIndex;
        if (pending.length >= capacity) {
            const reading = {
                index,
                roundAt,
                capacity,
                pending: pending.length,
                text: '[request-queue] red｜队列满：容量 ' + String(capacity) + '（来源 ' + capacitySource + '），'
                    + '队里已有 ' + String(pending.length) + ' 条没跑，拒收第 ' + String(index) + ' 条请求（roundAt=' + String(roundAt) + '）——不丢、不合并',
            };
            fullReadings.push(reading);
            throw new RequestQueueFullError(capacity, pending.length, index, roundAt, capacitySource);
        }
        nextIndex += 1;
        const watermarkAtSubmit = watermark;
        const late = watermarkAtSubmit !== null && roundAt < watermarkAtSubmit;
        const ticket = { index, arrival: index, roundAt };
        if (late) {
            const text = 'late-request｜第 ' + String(index) + ' 条请求的发起时刻 roundAt=' + String(roundAt)
                + ' 早于提交时已见的最大发起时刻 ' + String(watermarkAtSubmit)
                + ' ⇒ 迟到（**仍补跑**：排在它该在的位置上，不丢、不合并）';
            lateReadings.push({ index, roundAt, watermark: watermarkAtSubmit, text });
        }
        if (watermark === null || roundAt > watermark)
            watermark = roundAt;
        const item = { ticket, signals: request.signals, late, watermarkAtSubmit };
        // 插入位置：第一个 `roundAt` 更大的位置之前 ⇒ 升序；同刻落在已有的后面 ⇒ 同刻按到达序（稳定）。
        let at = pending.length;
        for (let i = 0; i < pending.length; i += 1) {
            if (pending[i].ticket.roundAt > roundAt) {
                at = i;
                break;
            }
        }
        pending.splice(at, 0, item);
        return ticket;
    };
    const run = async (executor) => {
        if (draining) {
            // 串行：已有抽干在跑 ⇒ 加入它，不并发跑第二个 executor。
            const joined = inFlight === null ? [] : await inFlight;
            if (pending.length === 0)
                return joined;
            const next = await run(executor);
            return [...joined, ...next];
        }
        draining = true;
        const loop = (async () => {
            // 先让一个微任务：调用方拿到 promise 之后再进循环（`inFlight` 已在下面挂好）。
            await Promise.resolve();
            const produced = [];
            while (pending.length > 0) {
                const item = pending.shift();
                const startedAt = stamp === null ? null : stamp();
                let result = null;
                let ok = true;
                let error = null;
                try {
                    result = await executor({ roundAt: item.ticket.roundAt, signals: item.signals }, item.ticket);
                }
                catch (caught) {
                    ok = false;
                    error = caught instanceof Error ? caught.message : String(caught);
                }
                const finishedAt = stamp === null ? null : stamp();
                if (processedWatermark === null || item.ticket.roundAt > processedWatermark)
                    processedWatermark = item.ticket.roundAt;
                const receipt = {
                    index: item.ticket.index,
                    arrival: item.ticket.arrival,
                    roundAt: item.ticket.roundAt,
                    startedAt,
                    finishedAt,
                    late: item.late,
                    watermarkAtSubmit: item.watermarkAtSubmit,
                    signals: item.signals,
                    ok,
                    error,
                    result,
                };
                history.push(receipt);
                produced.push(receipt);
            }
            return produced;
        })();
        inFlight = loop;
        try {
            return (await loop);
        }
        finally {
            draining = false;
            inFlight = null;
        }
    };
    return {
        capacity,
        capacitySource,
        enqueue,
        run,
        size: () => pending.length,
        watermark: () => watermark,
        processedWatermark: () => processedWatermark,
        late: () => lateReadings.map((row) => ({ ...row })),
        full: () => fullReadings.map((row) => ({ ...row })),
        receipts: () => history.slice(),
        dropped: () => 0,
        busy: () => draining,
        readout: () => ({
            capacity,
            capacitySource,
            pending: pending.length,
            watermark,
            processedWatermark,
            late: lateReadings.map((row) => ({ ...row })),
            full: fullReadings.map((row) => ({ ...row })),
            receipts: history.slice(),
            dropped: 0,
        }),
    };
}
//# sourceMappingURL=request-queue.js.map