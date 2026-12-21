/**
 * core/refresh.ts —— **结算核心：区间内事件回放**（纯函数 · 不调模型 · 不读钟）
 *
 * 口径 `team/spec-refresh.md`：结算面＝`[lastRefreshAt, now]`；动作＝在区间内**求出每个事件的触发时刻**再按时间序回放，
 * 事件带**真实时间戳**；跳过面＝Δt < 阈值且区间内无事件 ⇒ `prepared:false` 且 `lastRefreshAt` 不推进；
 * 幂等＝`now <= lastRefreshAt` ⇒ no-op；任何阈值／周期**全部来自 `config`**（`app/data/refresh-config.json`），
 * 本文件无默认数值、不 import 任何 Llm 端口；未载数值的判据为 `null` ⇒ 不产该类事件并写进 `reason`（不代填）。
 * 「求触发时刻」＝**数值二分（1s 分辨率）**：`firstAt` 在 `[last, now]` 上取 `hit(t)` 的第一个真点。
 */
import { halfLifeHoursOf, proactiveRate, recallThresholdOf } from './proactive-rate.js';
/** 五类事件（v1，照 spec §2 表）。 */
export const REFRESH_EVENT_KINDS = ['day_rollover', 'memory_recall_drop', 'consolidation', 'proactive_cross', 'emotion_settle'];
const DAY = 86_400;
/** 日键（口径同 `core/diary/library.ts` 的 `dayKey`：墙切点由 `cut` 声明）。 */
function dayKeyOf(at, cut) {
    const d = new Date((at + cut.offsetHours * 3600 - cut.splitHour * 3600) * 1000);
    return `${String(d.getUTCFullYear())}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
/** 区间内跨过的每个本地日切时刻（升序）。 */
function dayRollovers(last, now, cut) {
    const shift = cut.offsetHours * 3600 - cut.splitHour * 3600;
    const out = [];
    for (let at = (Math.floor((last + shift) / DAY) + 1) * DAY - shift; at <= now; at += DAY)
        out.push(at);
    return out;
}
/* ── 日键／日切点：写侧（W1）判「跨日」要用同一份墙切口径，故把 `dayKeyOf` 的两种导出形放出来（纯函数） ───────── */
/** 时刻 → 日键（与 `dayKeyOf` 同式；导出给写侧用同一份口径，不另写一套）。 */
export function dayKeyAt(at, cut) { return dayKeyOf(at, cut); }
/** 日键 → **该日的切点**（epoch 秒）＝`dayKeyOf` 的逆运算：`at` 满足 `dayKeyOf(at)===dayKey ∧ at` 是切点本身。
 *  形不符 ⇒ **抛**（不猜、不拿 0 顶）。 */
export function dayStartOf(dayKey, cut) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(dayKey);
    if (match === null)
        throw new Error(`日键只认 'YYYY-MM-DD'，实得 ${JSON.stringify(dayKey)}`);
    const shift = cut.offsetHours * 3600 - cut.splitHour * 3600;
    const utcMidnight = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 1000;
    return utcMidnight - shift;
}
/** 跨日判定（纯函数 · 不读钟）：写侧「日切巩固」的**唯一**判据入口。 */
export function dayRolledOver(prevAt, now, cut) {
    const dayKey = dayKeyOf(now, cut), dayStart = dayStartOf(dayKey, cut);
    const prevDayKey = prevAt === null ? null : dayKeyOf(prevAt, cut);
    return { rolled: prevDayKey !== null && prevDayKey !== dayKey, prevDayKey, dayKey, dayStart, dayEnd: dayStart + DAY,
        prevDayStart: prevDayKey === null ? null : dayStartOf(prevDayKey, cut) };
}
/** **数值二分（1s）**：前置 `hit(lo)===false`、`hit(hi)===true`；返回第一个满足 `hit` 的整秒时刻。 */
function firstAt(lo, hi, hit) {
    let a = lo;
    let b = hi;
    while (b - a > 1) {
        const mid = Math.floor((a + b) / 2);
        if (hit(mid))
            b = mid;
        else
            a = mid;
    }
    return b;
}
/** 记忆激活值跌破 τ 的时刻（A(t)=A₀·exp(−ln2·Δt/T½_i)，**每条自己的半衰期**〔B-39〕；τ 现算）。 */
function memoryDrops(memory, last, now, rate, axes) {
    const threshold = recallThresholdOf(rate, axes);
    const out = [];
    for (const entry of memory) {
        const lambda = Math.log(2) / halfLifeHoursOf(entry, rate);
        const activation = (at) => entry.initialActivation * Math.exp(-lambda * ((at - entry.lastMentionedAt) / 3600));
        if (!(activation(last) > threshold) || activation(now) > threshold)
            continue;
        out.push({ kind: 'memory_recall_drop', at: firstAt(last, now, (at) => activation(at) <= threshold), deliver: true,
            detail: `记忆 ${entry.id} 激活值跌破 recallThreshold（${String(threshold)}）` });
    }
    return out;
}
/** 主动表达率穿越阈值的时刻（1s 二分）；阈值未载 ⇒ 不产事件。 */
function proactiveCross(snapshot, memory, last, now, cfg, axes) {
    const threshold = cfg.proactiveCrossThreshold;
    if (threshold === null)
        return [];
    const rate = (at) => proactiveRate({ snapshot, memory, now: at, config: cfg.rate, axes }).rate;
    if (!(rate(last) < threshold) || !(rate(now) >= threshold))
        return [];
    return [{ kind: 'proactive_cross', at: firstAt(last, now, (at) => rate(at) >= threshold), deliver: true, detail: `主动表达率穿越阈值（${String(threshold)}）` }];
}
/** 巩固周期到点（每 `periodSeconds` 一次，锚在 `lastRefreshAt`）。 */
function consolidations(last, now, periodSeconds) {
    const out = [];
    for (let at = last + periodSeconds; at <= now; at += periodSeconds)
        out.push({ kind: 'consolidation', at, deliver: false, detail: '巩固周期到（改写上限／合并）' });
    return out;
}
/** **结算**：`settle(断面, now, config, axes) → { snapshot', prepared, events, reason }`（纯函数：同一入参同一输出，不调模型）。 */
export function settle(snapshot, now, config, axes) {
    const last = snapshot.refresh?.lastRefreshAt;
    if (last === undefined)
        return { snapshot, prepared: false, events: [], reason: '无 lastRefreshAt（首次结算无区间，断面不动）' };
    if (!(now > last))
        return { snapshot, prepared: false, events: [], reason: `now ≤ lastRefreshAt（${String(now)} ≤ ${String(last)}）⇒ 幂等 no-op` };
    const found = [
        ...dayRollovers(last, now, config.dayCut).map((at) => ({ kind: 'day_rollover', at, deliver: false, detail: `跨本地日切 → ${dayKeyOf(at - 1, config.dayCut)} → ${dayKeyOf(at, config.dayCut)}` })),
        ...memoryDrops(config.memory, last, now, config.rate, axes),
        ...consolidations(last, now, config.consolidation.periodSeconds),
        ...proactiveCross(snapshot, config.memory, last, now, config, axes),
    ].sort((a, b) => a.at - b.at || REFRESH_EVENT_KINDS.indexOf(a.kind) - REFRESH_EVENT_KINDS.indexOf(b.kind));
    const delta = now - last;
    if (delta < config.skip.minElapsedSeconds && found.length === 0) {
        return { snapshot, prepared: false, events: [], reason: `Δt=${String(delta)}s < ${String(config.skip.minElapsedSeconds)}s 且区间内无事件 ⇒ 跳过结算（lastRefreshAt 不推进）` };
    }
    const previous = snapshot.refresh;
    const delivered = found.filter((event) => event.deliver);
    const next = { ...snapshot, refresh: {
            lastRefreshAt: now,
            pendingEvents: [...(previous?.pendingEvents ?? []), ...delivered],
            dayRollovers: [...(previous?.dayRollovers ?? []), ...found.filter((e) => e.kind === 'day_rollover').map((e) => dayKeyOf(e.at, config.dayCut))],
            consolidations: (previous?.consolidations ?? 0) + found.filter((e) => e.kind === 'consolidation').length,
        } };
    const count = (kind) => found.filter((e) => e.kind === kind).length;
    const notes = [`日切 ${String(count('day_rollover'))}`, `记忆跌破 ${String(count('memory_recall_drop'))}`, `巩固 ${String(count('consolidation'))}`,
        `主动穿越 ${config.proactiveCrossThreshold === null ? '未产（阈值未载）' : String(count('proactive_cross'))}`, '情绪收敛 未产（情绪动力学不在本件）'];
    return { snapshot: next, prepared: true, events: found,
        reason: `回放区间 [${String(last)}, ${String(now)}] Δt=${String(delta)}s：${notes.join('／')}；待送达 ${String(delivered.length)} 条` };
}
/** 一轮缓存里的时刻：出生基线看顶层 `at`，普通回合看 `input.atEpochSeconds`；都没有 ⇒ `null`。 */
export function turnAtOf(raw) {
    if (typeof raw !== 'object' || raw === null)
        return null;
    const record = raw;
    const top = record['at'];
    if (typeof top === 'number' && Number.isFinite(top))
        return top;
    const input = record['input'];
    if (typeof input !== 'object' || input === null)
        return null;
    const at = input['atEpochSeconds'];
    return typeof at === 'number' && Number.isFinite(at) ? at : null;
}
/** 目录里**最新的一轮**（按 turn 取最大；无文件 ⇒ `null`＝无上一轮）。 */
export function latestTurnRef(entries) {
    let newest = null;
    for (const entry of entries)
        if (newest === null || entry.turn > newest.turn)
            newest = { turn: entry.turn, at: turnAtOf(entry.raw) };
    return newest;
}
/**
 * **打开顺序判定**（纯函数 · 不读文件不读钟）：`lastRefreshAt` **早于**最后一轮缓存时刻 ⇒ 先补结算、再读缓存；否则先读缓存、再结算。
 * 任一侧时刻缺 ⇒ 走 `settle` 先行（本件只定「早于」这一条；缺值时不声称缓存已新），`condition` 写明缺什么。
 */
export function planOpenOrder(lastRefreshAt, lastTurn, now) {
    const cacheAt = lastTurn?.at ?? null;
    const lag = lastRefreshAt === null || cacheAt === null ? null : lastRefreshAt < cacheAt;
    const steps = lag === false ? ['read-cache', 'settle'] : ['settle', 'read-cache'];
    const condition = lastTurn === null ? '无上一轮缓存 ⇒ 无「早于」可比'
        : lastRefreshAt === null ? '无 lastRefreshAt（首次：settle 无区间，只立锚）⇒ 仍先结算'
            : cacheAt === null ? `第 ${String(lastTurn.turn)} 轮缓存无 at ⇒ 先后比不出 ⇒ 先结算（不声称缓存已新）`
                : `lastRefreshAt=${String(lastRefreshAt)} ${lag === true ? '<' : '≥'} 上一轮缓存 at=${String(cacheAt)} ⇒ ${lag === true ? '先补结算、再读缓存' : '先读缓存、再结算'}`;
    const cacheLine = lastTurn === null ? '缓存：无上一轮' : `缓存：第 ${String(lastTurn.turn)} 轮 at=${cacheAt === null ? '未载' : String(cacheAt)}`;
    return { steps, settleFirst: lag !== false, condition, log: [`打开顺序 now=${String(now)}｜${cacheLine}`, `判据：${condition}`,
            ...steps.map((step, index) => `${String(index + 1)}. ${step === 'settle' ? '补结算 settle([lastRefreshAt, now])' : '读缓存（上一轮）'}`)] };
}
//# sourceMappingURL=refresh.js.map