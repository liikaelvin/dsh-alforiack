/**
 * core/absence/day.ts —— **零事件日判定 ＋ 连续缺勤合并**（〔TASK-ABSENCE-DAY-COLLAPSE〕所有者 2026-12-07 再改口径）
 *
 * ## 口径（逐字）
 * 「一整天没有任何事件（即便软件开着）才判定；连续的几天缩成同一个。」
 *
 * ## 判定单位
 * **整日历日**：日键 `YYYY-MM-DD`（切点由 `core/refresh.ts` 的 `dayCut` 给——既有口径，不另发明）。
 * 某一天在 `[日切点, 次日切点)` 内**零事件** ⇒ 缺勤日。事件集合由调用方给（本件不读盘）：
 * `/turn`、工具/记忆/日记写、自主说话（若真发生）——**本件的 `events` 入参就是这些时刻**；
 * 只求「这一天有没有事件」，不按「软件开没开」判（开着但一天没人动也算缺勤）。
 *
 * ## 合并
 * 相邻（日切点恰差 `daySeconds`）的缺勤日合成 **一条**：`{from, to, days}`；不连续的分开。
 * id 在 1 天时沿用 `act-absence-<当日切点>`（与上一单的逐天记录同 id ⇒ 不重复追加）；
 * 多天时 `act-absence-<首日切点>-<天数>d`（同一段重算逐位相同）。
 *
 * ## 不做
 * 不改旧记录、不删旧逐天记录（旧库只增不改）；不产生「她做了什么」。
 */
import { ABSENCE_DAY_TEXT } from './gap.js';
/** 记录的 id（1 天＝旧形，多天＝带天数；同一段重算逐位相同）。 */
export function absenceSpanIdOf(fromAt, days) {
    if (!Number.isInteger(fromAt) || fromAt < 0)
        throw new Error(`[absence/day] 首日切点必须是非负整数秒（收到 ${String(fromAt)}）`);
    if (!Number.isInteger(days) || days < 1)
        throw new Error(`[absence/day] 天数必须是正整数（收到 ${String(days)}）`);
    return days === 1 ? `act-absence-${String(fromAt)}` : `act-absence-${String(fromAt)}-${String(days)}d`;
}
/**
 * 缺勤日清单 ⇒ 合并后的记录（输入须按 `start` 升序；相邻＝`start` 恰差一天）。
 * @throws 乱序／重复日／`daySeconds` 非正 ⇒ 抛（不猜、不排序掩盖调用方错）
 */
export function collapseAbsentDays(input) {
    const { daySeconds } = input;
    if (!Number.isFinite(daySeconds) || !(daySeconds > 0))
        throw new Error(`[absence/day] daySeconds 必须是正有限数（收到 ${String(daySeconds)}）`);
    const days = input.days;
    for (let i = 1; i < days.length; i += 1) {
        const prev = days[i - 1];
        const cur = days[i];
        if (!(cur.start > prev.start))
            throw new Error(`[absence/day] 缺勤日必须严格升序（${prev.dayKey} → ${cur.dayKey}）`);
    }
    const spans = [];
    let run = [];
    const flush = () => {
        if (run.length === 0)
            return;
        const first = run[0];
        const last = run[run.length - 1];
        const daysInRun = run.length;
        spans.push({
            id: absenceSpanIdOf(first.start, daysInRun),
            text: ABSENCE_DAY_TEXT,
            fromAt: first.start,
            toAt: last.start + daySeconds,
            from: first.dayKey,
            to: last.dayKey,
            days: daysInRun,
        });
        run = [];
    };
    for (const day of days) {
        const prev = run[run.length - 1];
        if (prev !== undefined && day.start !== prev.start + daySeconds)
            flush();
        run.push(day);
    }
    flush();
    return spans;
}
//# sourceMappingURL=day.js.map