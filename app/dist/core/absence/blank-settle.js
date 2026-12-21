/** 两条通知的信号 id（＝`core/events.ts:SIGNAL_IDS` 里那两条；同值由自测比对）。 */
export const BLANK_SIGNALS = Object.freeze({
    begin: 'world.blank.begin',
    end: 'world.blank.end',
});
/** 载荷里唯一被认的键。 */
export const BLANK_AT_KEY = 'at';
function fail(message) {
    throw new Error(`[absence/blank-settle] ${message}`);
}
const isFinite = (value) => typeof value === 'number' && Number.isFinite(value);
/** 一条通知的载荷时刻（**只认 `at`**；缺／非数／非整数 ⇒ 抛，不按到达顺序或 0 顶）。 */
export function blankAtOf(notification) {
    if (typeof notification.id !== 'string' || notification.id === '')
        fail('通知必须有非空 id（不猜是哪一条）');
    const at = notification.payload[BLANK_AT_KEY];
    if (!isFinite(at)) {
        fail(`通知「${notification.id}」的载荷缺 ${BLANK_AT_KEY} 或缺一个有限数（收到 ${JSON.stringify(at) ?? 'undefined'}）：` +
            '判时长只读载荷时间戳，不许靠事件先后推断（#60）');
    }
    if (!Number.isInteger(at))
        fail(`通知「${notification.id}」的 ${BLANK_AT_KEY} 必须是整数秒：${String(at)}`);
    return at;
}
/**
 * **两条通知 ⇒ 空白跨度**（只读载荷；到达顺序对调结果逐位相同）。
 * @throws 通知条数 ≠ 2／缺时刻／时刻非整数／两条同一时刻（同刻无法定先后，不猜）
 */
export function blankGapOf(input) {
    const notifications = input.notifications;
    if (notifications.length !== 2) {
        fail(`空白只有两条通知（#60「只通过世界发送两个通知」），收到 ${String(notifications.length)} 条：不猜第 3 条从哪来`);
    }
    const first = notifications[0];
    const second = notifications[1];
    const atFirst = blankAtOf(first);
    const atSecond = blankAtOf(second);
    if (atFirst === atSecond)
        fail(`两条通知的 ${BLANK_AT_KEY} 相同（${String(atFirst)}）：同刻无法定哪个是上一次，不猜`);
    const from = Math.min(atFirst, atSecond);
    const to = Math.max(atFirst, atSecond);
    const thresholdDays = input.params.blankGapCoarsenDays;
    if (!isFinite(thresholdDays) || !(thresholdDays > 0)) {
        fail(`阈值必须为正有限数（数据件 lifecycle-params.json 的 blankGapCoarsenDays）：收到 ${String(thresholdDays)}`);
    }
    const seconds = to - from;
    const days = seconds / input.params.daySeconds;
    return {
        from, to, seconds, days, thresholdDays, mode: '空窗',
        reason: `空窗 ${days.toFixed(6)} 天（阈值 ${String(thresholdDays)} 天只作读数，不再分流）⇒ 按天记「当天没有对话内容，对方不在」，不补演`,
        arrivalMatchesPayload: atFirst <= atSecond,
    };
}
/**
 * **两条通知 ⇒ 一次空窗记账**：不补演、不粗化、只给「该记哪几天」。
 * 到达顺序只进 `notes`（留档），不进任何判定。
 */
export function settleBlank(input) {
    const gap = blankGapOf({ notifications: input.notifications, params: input.params });
    return {
        gap,
        fingerprint: `blank:${String(gap.from)}:${String(gap.to)}`,
        notes: [
            `到达顺序与载荷顺序${gap.arrivalMatchesPayload ? '一致' : '相反'}：判时长只读载荷时间戳（#60），到达顺序不参与判定`,
            '缺勤判定＝整日历日零事件；连续多日合并成一条；不补演、不演生活事件',
        ],
    };
}
//# sourceMappingURL=blank-settle.js.map