/**
 * core/subconscious/dayboundary.ts —— W1「日界驱动」（只推进计数；纯函数·零模型·零魔数·不落盘）
 *
 * ## 口径出处（不新造）
 * - `team/memory-v2-structure.md` **§七.1**：「日界数是唯一的时间刻度（跨了几个晚上）」；
 *   可读度＝`激活次数 ÷ (激活次数 ＋ 未激活过的日界数)`；「久不激活 ⇒ 日界数一直涨」。
 * - E1 `./readability.ts`：每个意群两个计数 `activationCount`／`idleDayBoundaries`；
 *   被激活 ⇒ `idle` 清零（`activate`／`activateSenseGroup` 已有规则）；跨日界 ⇒ 对**未被激活**的意群
 *   `idle += 跨过的日界数`。
 * - 批任务 W1 简报：输入 `now`（绝对秒）、上次结算时刻（调用方给）、「这段时间跨了几个日界」
 *   （**由调用方按本地日历算好传入**，本件不做时区判断）；动作＝对**本轮未被激活**的意群
 *   `idleDayBoundaries += 跨过的日界数`；**不做衰减函数**，只改计数。
 *
 * ## 本件只做「批量推进」
 * - 计数怎么定义、激活怎么清零，全部来自 E1；本件**不复算比例、不定义衰减**，只把「这一次结算应当
 *   加多少」一次加到各条记录上。
 * - `idle` 清零由 E1 的激活入口完成（调用方在点亮／打进材料时已调 `activateSenseGroup`）；
 *   本件对「本轮被激活」的记录**原样保留**（不加），**不代写 0**——否则会把「该激活却没走激活入口」
 *   的调用方 bug 掩盖成一次合法的清零。
 * - **不改** `SenseGroup`、**不改** `readability.ts`、不落盘。
 *
 * ## 零魔数
 * 本件出现的数只有 `0`（「没跨日界」的端点）与调用方给的 `dayBoundariesCrossed`；
 * `now`／`lastSettledAt` 只做「时钟不得倒退」的合法性检查，不换算天数、不判断昼夜、**不设任何阈值**。
 *
 * ## 纪律
 * - **纯函数**：不读时钟／环境／随机；同输入逐字同输出；入参一个字段都不改（冻结）。
 * - **不静默**：时刻非有限数、时钟倒退、日界数为负／非整数、重复激活键、台账不合法一律抛
 *   （`[subconscious] …`），不兜底、不补默认值、不静默去重。
 */
import { assertReadabilityLedger, senseKey, } from './readability.js';
/** 统一抛法（同仓风格：前缀标模块，不兜底）。 */
function fail(message) {
    throw new Error(`[subconscious] ${message}`);
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
function assertFiniteTime(value, where) {
    if (typeof value !== 'number' || !Number.isFinite(value))
        fail(`${where} 须为有限数（绝对秒）：${JSON.stringify(value)}`);
    return value;
}
function assertDayBoundaries(value, where) {
    if (typeof value !== 'number' || !Number.isInteger(value))
        fail(`${where} 须为整数：${JSON.stringify(value)}`);
    if (value < 0)
        fail(`${where} 须为非负整数（日界数）：${value}`);
    return value;
}
const INPUT_KEYS = [
    'ledger',
    'now',
    'lastSettledAt',
    'dayBoundariesCrossed',
    'activatedThisRound',
];
/** 断言一次结算输入：键齐（不多不少）、时刻合法且不倒退、日界数为非负整数、激活项不重复。 */
export function assertDayBoundaryInput(value) {
    if (!isRecord(value))
        fail(`日界结算输入不是对象：${JSON.stringify(value)}`);
    const actual = Object.keys(value).sort().join(',');
    const want = [...INPUT_KEYS].sort().join(',');
    if (actual !== want)
        fail(`日界结算输入键不符（应为 ${want}）：${actual}`);
    assertReadabilityLedger(value.ledger);
    const now = assertFiniteTime(value.now, '日界结算输入.now');
    const lastSettledAt = assertFiniteTime(value.lastSettledAt, '日界结算输入.lastSettledAt');
    if (now < lastSettledAt) {
        fail(`日界结算输入.now 早于上次结算时刻（时钟不得倒退）：now=${now} lastSettledAt=${lastSettledAt}`);
    }
    assertDayBoundaries(value.dayBoundariesCrossed, '日界结算输入.dayBoundariesCrossed');
    if (!Array.isArray(value.activatedThisRound)) {
        fail(`日界结算输入.activatedThisRound 须为数组：${JSON.stringify(value.activatedThisRound)}`);
    }
    const seen = new Set();
    for (const ref of value.activatedThisRound) {
        if (!isRecord(ref))
            fail(`日界结算输入.activatedThisRound[] 不是对象：${JSON.stringify(ref)}`);
        const key = senseKey(ref.sentenceId, ref.start);
        if (seen.has(key))
            fail(`日界结算输入.activatedThisRound 含重复项：${JSON.stringify(key)}`);
        seen.add(key);
    }
}
function freezeRecord(record) {
    return Object.freeze({
        sentenceId: record.sentenceId,
        start: record.start,
        activationCount: record.activationCount,
        idleDayBoundaries: record.idleDayBoundaries,
    });
}
/**
 * **日界驱动**：把一次结算落在台账上（§七.1 的「未激活 ⇒ 日界数涨」批量版）。
 *
 * - `dayBoundariesCrossed === 0` ⇒ **不做任何事**：原样返回同一台账、不清当日集合、`advancedKeys` 为空；
 *   （`now` 与 `lastSettledAt` 只在输入校验里用，本件不据此推算天数。）
 * - `dayBoundariesCrossed > 0` ⇒ 对所有**本轮未被激活**的记录 `idleDayBoundaries += crossed`；
 *   本轮被激活的（`activatedThisRound` ∪ 台账已有的 `activatedThisDay`）记录**原样保留**；
 *   随后清空 `activatedThisDay`（新的一天从空集起——与 E1 `crossDayBoundaries` 同口径）。
 * - 返回**新冻结对象**；入参台账与记录一个字段都不改。
 */
export function driveDayBoundary(input) {
    assertDayBoundaryInput(input);
    const crossed = input.dayBoundariesCrossed;
    if (crossed === 0) {
        return Object.freeze({
            ledger: input.ledger,
            settledAt: input.now,
            previousSettledAt: input.lastSettledAt,
            dayBoundariesCrossed: crossed,
            advancedKeys: Object.freeze([]),
        });
    }
    const activated = new Set(input.ledger.activatedThisDay);
    for (const ref of input.activatedThisRound)
        activated.add(senseKey(ref.sentenceId, ref.start));
    const advancedKeys = [];
    const records = input.ledger.records.map((record) => {
        const key = `${record.sentenceId}@${record.start}`;
        if (activated.has(key))
            return freezeRecord(record);
        advancedKeys.push(key);
        return freezeRecord({
            sentenceId: record.sentenceId,
            start: record.start,
            activationCount: record.activationCount,
            idleDayBoundaries: record.idleDayBoundaries + crossed,
        });
    });
    const ledger = Object.freeze({
        records: Object.freeze(records),
        activatedThisDay: Object.freeze([]),
    });
    assertReadabilityLedger(ledger);
    return Object.freeze({
        ledger,
        settledAt: input.now,
        previousSettledAt: input.lastSettledAt,
        dayBoundariesCrossed: crossed,
        advancedKeys: Object.freeze(advancedKeys),
    });
}
//# sourceMappingURL=dayboundary.js.map