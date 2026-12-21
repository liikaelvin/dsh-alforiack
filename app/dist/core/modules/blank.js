/**
 * core/modules/blank.ts —— **空白结算的处理器**（`world.blank.begin` / `world.blank.end`）〔B-29 ⑤⑥〕
 *
 * ## 〔TASK-OFFLINE-GAP-ABSENCE〕所有者 2026-12-07 改主意
 * 「去掉『补演』，软件下线再上线之间的这几天，记忆只记『当天没有对话内容，对方不在』。」
 * ⇒ 本模块不再「补演」任何东西：两条通知齐了 ⇒ 判跨度 ⇒ **按天**把「对方不在」交给注入的写口。
 *
 * ## 它在主链上的位置
 * ```
 * ④ 空白通知：app.open 入队前 ⇒ 读 lastSeenAt(t1) 与 now(t2) ⇒ 各发一条 world.blank.begin/end
 * ⑤ 空窗记账：settleBlank 注册成 world.blank.* 的处理器                    ← 本件
 * ```
 * 本件只做两件事：**攒两条通知**（各自带着自己的 `at`）→ **两条齐了就叫一次 `settleBlank`**，
 * 再把「该记哪几天」逐天交给写口（写口＝装配侧；本件不碰盘、不取钟、不调模型）。
 *
 * ## 没材料就不跑（不编、不猜）
 * 两条通知缺 `at`／同刻／条数不对 ⇒ `settleBlank` 真抛（不按到达顺序、不按 0 顶）。
 * 写口写入失败 ⇒ 逐条进读数（`recorded[]` 里 `written:false` ＋ reason），不假装写了。
 *
 * ## 产物
 * - 写自己片区 `blank`（一条 `patch`）：两条通知、这次结算的跨度／指纹／**按天记录的笔数**；
 * - **不发 `emits`**：旧补演会发 `world.sleep`／`world.wake`（那是「补演出来的作息事件」）——
 *   现在不补演，这两条信号只由**真实世界事件**发（`core/absence/action.ts:SCHEDULE_SIGNALS` 仍是它们的名字）。
 *
 * ## 不做什么
 * 不读钟、不调模型、不写 `turns/`／`memory.json`（写口是注入的）、不设阈值
 * （5 天在数据件 `lifecycle-params.json:blankGapCoarsenDays`，只作读数）。
 */
import { BLANK_AT_KEY, BLANK_SIGNALS, settleBlank } from '../absence/blank-settle.js';
/** 本模块的片区名（＝模块 id）。 */
export const BLANK_MODULE_ID = 'blank';
/** 片区数据 schema。 */
export const BLANK_STATE_SCHEMA = 'blank/v1';
/** 两条通知的 `id`（**同值**由 `core/absence/blank-settle.ts:BLANK_SIGNALS` 给，本件不另写一份字面）。 */
export const BLANK_ON = [BLANK_SIGNALS.begin, BLANK_SIGNALS.end];
/** 一条通知的载荷时刻（缺／非整数 ⇒ 退回信号时刻；与 `blank.ts:blankAtOf` 同一口径，本件不另定）。 */
function atOfNotification(signal, fallback) {
    const raw = signal.payload[BLANK_AT_KEY];
    if (typeof raw === 'number' && Number.isFinite(raw) && Number.isInteger(raw))
        return raw;
    // 载荷没给合法 `at`：退回信号自己的时刻（`trace.at`，也是触发器给的数）——这是**如实**的次优，
    // 不是编一个时刻：信号时刻就是那条通知被发出／入队的时刻，片区里会记下「用的是哪一个」。
    return fallback;
}
/** `settleBlank` 的产出 ⇒ 片区读数（只搬）。 */
function readingOf(settlement, scan) {
    return {
        fingerprint: settlement.fingerprint,
        mode: settlement.gap.mode,
        from: settlement.gap.from,
        to: settlement.gap.to,
        seconds: settlement.gap.seconds,
        days: settlement.gap.days,
        thresholdDays: settlement.gap.thresholdDays,
        notes: [...settlement.notes, settlement.gap.reason, '缺勤判定＝整日历日零事件；连续多日合并成一条（TASK-ABSENCE-DAY-COLLAPSE）'],
        judgedDays: scan.judged,
        absentDays: scan.absentDays,
        spans: scan.spans,
    };
}
/** 片区空态（没有历史）。 */
export const EMPTY_BLANK_DATA = Object.freeze({
    schema: BLANK_STATE_SCHEMA,
    pending: { begin: null, end: null },
    arrival: [],
    received: 0,
    lastSettlement: null,
    skipped: null,
});
const isObj = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 片区数据读回（坏形状 ⇒ 从空态起，不猜）。 */
export function readBlankData(raw) {
    if (!isObj(raw))
        return EMPTY_BLANK_DATA;
    const pending = isObj(raw['pending']) ? raw['pending'] : {};
    return {
        schema: BLANK_STATE_SCHEMA,
        pending: {
            begin: Number.isFinite(pending['begin']) ? pending['begin'] : null,
            end: Number.isFinite(pending['end']) ? pending['end'] : null,
        },
        arrival: Array.isArray(raw['arrival']) ? raw['arrival'].filter((row) => typeof row === 'string') : [],
        lastSettlement: (raw['lastSettlement'] ?? null),
        skipped: (raw['skipped'] ?? null),
        received: typeof raw['received'] === 'number' && Number.isFinite(raw['received']) ? raw['received'] : 0,
    };
}
/**
 * **造空白结算模块**（登记进 main 的 `specs`：`on:['world.blank.begin','world.blank.end']`）。
 * @throws 缺 `params`／`recordDay`（建库当场抛，不带半套登记跑）
 */
export function createBlankModule(deps) {
    if (typeof deps.scanAbsence !== 'function')
        throw new Error('[blank] 缺注入 scanAbsence（零事件日判定＋连续合并写到哪：装配侧给写口）');
    if (deps.params === undefined || typeof deps.params !== 'object')
        throw new Error('[blank] 缺注入 params（lifecycle-params：daySeconds／5 天阈值在那里）');
    return {
        id: BLANK_MODULE_ID,
        on: [...BLANK_ON],
        requires: ['signal.payload.at', 'signal.trace.at'],
        provides: [`cache:${BLANK_MODULE_ID}.lastSettlement`],
        handle({ signal, cache }) {
            const prior = readBlankData(cache.read(BLANK_MODULE_ID));
            const at = atOfNotification(signal, signal.trace.at);
            const isBegin = signal.id === BLANK_SIGNALS.begin;
            const pending = isBegin ? { begin: at, end: prior.pending.end } : { begin: prior.pending.begin, end: at };
            const arrival = [...prior.arrival, `${signal.id}@${String(at)}`].slice(-4);
            const patch = (data) => ({ patch: [{ owner: BLANK_MODULE_ID, data: data }] });
            if (pending.begin === null || pending.end === null) {
                // 只有一条：攒着，等另一条（不猜跨度、不拿信号时刻顶另一侧）。
                return patch({ ...prior, schema: BLANK_STATE_SCHEMA, pending, arrival, received: prior.received + 1, skipped: null });
            }
            // 同一对通知不重复结算（幂等：重放／重复 app.open 不会把同一段空窗记两遍）。
            const from = Math.min(pending.begin, pending.end);
            const to = Math.max(pending.begin, pending.end);
            if (prior.lastSettlement !== null && prior.lastSettlement.from === from && prior.lastSettlement.to === to) {
                return patch({
                    ...prior,
                    schema: BLANK_STATE_SCHEMA,
                    pending,
                    arrival,
                    received: prior.received + 1,
                    skipped: { reason: `同一对通知已结算过（from=${String(from)}／to=${String(to)}，指纹 ${prior.lastSettlement.fingerprint}）⇒ 不重复记账`, gaps: [] },
                });
            }
            try {
                const settlement = settleBlank({ notifications: [
                        { id: BLANK_SIGNALS.begin, payload: { [BLANK_AT_KEY]: pending.begin } },
                        { id: BLANK_SIGNALS.end, payload: { [BLANK_AT_KEY]: pending.end } },
                    ], params: deps.params });
                /* 〔TASK-ABSENCE-DAY-COLLAPSE〕不再逐天写：按「整日历日零事件」判，连续多日合并成一条。 */
                const scan = deps.scanAbsence({ from: settlement.gap.from, to: settlement.gap.to });
                return patch({
                    ...prior,
                    schema: BLANK_STATE_SCHEMA,
                    pending,
                    arrival,
                    received: prior.received + 1,
                    lastSettlement: readingOf(settlement, scan),
                    skipped: null,
                });
            }
            catch (error) {
                // 通知坏（缺时刻／同刻）⇒ 如实记 skipped，不抛穿这一拍（下一对通知照旧能结算）。
                return patch({
                    ...prior,
                    schema: BLANK_STATE_SCHEMA,
                    pending,
                    arrival,
                    received: prior.received + 1,
                    skipped: { reason: `空窗结算失败：${error instanceof Error ? error.message : String(error)}`, gaps: [] },
                });
            }
        },
    };
}
//# sourceMappingURL=blank.js.map