/**
 * core/modules/idle-cycle.ts —— **自主行动的处理器**（`turn.open` 上的 `self-act` 请求）〔B-29 ③／B-33 改口〕
 *
 * ## 它在主链上的位置（所有者方案逐字）
 * ```
 * 触发器  唯一时间源：读钟 ⇒ 判该发什么请求 ⇒ 发带时间戳的请求      ← core/trigger/** ＋ adapters/trigger-wire.ts
 * 支持库  检查单                                                    ← core/checklist/**
 * main    机长：收请求 ⇒ 发 seq ⇒ 按分派表跑处理器 ⇒ 单写队列 ⇒ 游标前移
 * ```
 * 本件就是「按分派表跑」的那一格：触发器发来 `self-act` 请求（承载信号 `turn.open`，`payload.event='self-act'`）
 * ⇒ main 发 seq ⇒ 分派到本模块 ⇒ **这里**判时机、判候选、起循环。
 *
 * ## B-33 改了什么（`team/DECISIONS-xinyun.md` #70 ②③⑤）
 * - **时机**：不再用「空闲到多少秒」那套固定间隔（旧 `idleLimitSeconds`／`idleGate` 已从本模块摘掉，
 *   `#70③`「不要固定间隔」）⇒ 改由**状态腿**判：`deps.selfActGate(at)`（实现＝`core/self-act.ts:selfActLegsOf`，
 *   `max(时间腿, 情绪腿)` ＋ 闸门）。
 * - **做什么**：两个行为由 `core/idle/behaviors.ts` 判候选（日记三条件的前两条是硬条件，第三条由模型判），
 *   **上限＝候选数**（`#70⑤`），问过的不再重复 —— 由 `core/idle/cycle.ts` 执行。
 * - 片区数据里多两块读数：`legs`（时机两腿）＋ `behaviors`（这一拍的候选与为什么没有另一个）。
 *
 * ## 时间只有一处（不在本模块读钟）
 * - 判定用的「此刻」＝`signal.trace.at`（**触发器给的那个数**，不是处理时刻）；
 * - 「他最后一次活动的时刻」＝缓存片区 `lifecycle.lastSeenAt`（只用来判「软件开着」这一前提）；
 * - 于是本件一个 `clock.now()` 都没有。
 *
 * ## 模型口／写盘口（本件零 I/O）
 * `ask`／`perform`／`materials`／`lookup`／`selfActGate`／`diariesToday` 全是注入的端口（产品实现见 `adapters/idle-wire.ts`）。
 * **没注入 `ask` ⇒ 如实记 `status:'skipped'`＋原因**，不假装跑过、不编一句话。
 */
import { behaviorCandidatesOf } from '../idle/behaviors.js';
import { runIdleCycle } from '../idle/cycle.js';
import { readLifecycleState, LIFECYCLE_MODULE_ID } from '../lifecycle.js';
/** 本模块的片区名（＝模块 id）。 */
export const IDLE_CYCLE_MODULE_ID = 'idle';
/** 本模块认的触发名（触发器 `self-act` 任务的 id；**不新造**第二个名字；旧名 `self-initiate` 已改名）。 */
export const IDLE_CYCLE_EVENT = 'self-act';
/** 片区里那一条的 `status`（读数面：跑了／没到点／没模型口／出错）。 */
export const IDLE_STATUSES = ['ran', 'not-due', 'skipped', 'error'];
/** 一次循环结果降到片区数据（只搬，不改写；提示词全文不进片区——它已经由 `core/idle/cycle.ts` 留在结果里）。 */
function cycleDataOf(result) {
    return {
        stoppedBy: result.stoppedBy,
        messagesSent: result.messagesSent,
        diariesWritten: result.diariesWritten,
        candidates: result.candidates,
        iterations: result.iterations.map((row) => ({
            index: row.index,
            promptKind: row.promptKind,
            raw: row.raw,
            action: row.reply === null ? null : row.reply.action,
            performed: row.performed,
            performError: row.performError,
            lookups: row.lookups,
        })),
        error: result.error,
    };
}
/** 事件名（与 `core/lifecycle.ts:eventOf` 同口径：先 `payload.event`，再 `trace.trigger`；认不出 ⇒ `null`）。 */
function eventOf(signal) {
    const event = signal.payload['event'];
    if (typeof event === 'string' && event !== '')
        return event;
    return signal.trace.trigger === '' ? null : signal.trace.trigger;
}
/**
 * **造自主行动的模块**（登记进 main 的 `specs`：`on:['turn.open']`）。
 * @throws 缺 `perform`／`selfActGate`／`behaviors`／`diariesToday`（建库当场抛，不带半套登记跑）
 */
export function createIdleCycleModule(deps) {
    if (typeof deps.perform !== 'function')
        throw new Error('[idle-cycle] 缺注入 perform（她选的那一件谁来执行：轮档／日记写口由装配给）');
    if (typeof deps.selfActGate !== 'function')
        throw new Error('[idle-cycle] 缺注入 selfActGate（时机由状态腿判；本件不收秒数、不设默认间隔）');
    if (deps.behaviors === undefined || deps.behaviors === null || typeof deps.behaviors !== 'object') {
        throw new Error('[idle-cycle] 缺注入 behaviors（app/data/self-act-config.json：日记的「下午或晚上」「每天最多一篇」）');
    }
    if (typeof deps.diariesToday !== 'function')
        throw new Error('[idle-cycle] 缺注入 diariesToday（今天写过几篇日记；数不出来不许按 0 顶）');
    return {
        id: IDLE_CYCLE_MODULE_ID,
        on: ['turn.open'],
        requires: ['signal.trace.at', 'signal.payload.event', `cache:${LIFECYCLE_MODULE_ID}`],
        provides: [`cache:${IDLE_CYCLE_MODULE_ID}.status`, `cache:${IDLE_CYCLE_MODULE_ID}.cycle`],
        async handle({ signal, cache }) {
            const event = eventOf(signal);
            if (event !== IDLE_CYCLE_EVENT) {
                // 别的 `turn.open`（用户说话／世界开口）不是自主行动请求 ⇒ 本模块不做事（也不留片区）。
                return { patch: [], emits: [] };
            }
            const at = signal.trace.at;
            let legs;
            let ledgerOpen;
            try {
                const lifecycle = readLifecycleState(cache.read(LIFECYCLE_MODULE_ID));
                ledgerOpen = lifecycle.open === true;
                legs = deps.selfActGate(at);
            }
            catch (error) {
                // 时机判不了（台账坏／断面读不到／时刻倒流）⇒ 如实记 error，不让整泵因为这一格停掉。
                const data = {
                    status: 'error',
                    at,
                    legs: { due: false, reason: '判不了（见 reason）' },
                    behaviors: null,
                    reason: `时机判不了：${error instanceof Error ? error.message : String(error)}`,
                    cycle: null,
                };
                return { patch: [{ owner: IDLE_CYCLE_MODULE_ID, data: data }], emits: [] };
            }
            if (ledgerOpen !== true) {
                // 「软件开着」是**第一前提**（`#60`「关闭软件，我们无从下手」）：台账 `open=false` ⇒ 这一拍不算。
                const data = {
                    status: 'skipped',
                    at,
                    legs,
                    behaviors: null,
                    reason: `软件没开着（台账 open=${String(ledgerOpen)}）⇒ 自主行动不成立（#60「关闭软件，我们无从下手」）：不起循环`,
                    cycle: null,
                };
                return { patch: [{ owner: IDLE_CYCLE_MODULE_ID, data: data }], emits: [] };
            }
            if (!legs.due) {
                const data = { status: 'not-due', at, legs, behaviors: null, reason: `请求到了但时机没到：${legs.reason}`, cycle: null };
                return { patch: [{ owner: IDLE_CYCLE_MODULE_ID, data: data }], emits: [] };
            }
            let availability;
            try {
                availability = behaviorCandidatesOf({ now: at, config: deps.behaviors, diariesToday: deps.diariesToday(at) });
            }
            catch (error) {
                const data = {
                    status: 'error', at, legs, behaviors: null,
                    reason: `行为候选判不了：${error instanceof Error ? error.message : String(error)}`, cycle: null,
                };
                return { patch: [{ owner: IDLE_CYCLE_MODULE_ID, data: data }], emits: [] };
            }
            const behaviorReadout = { dayPart: availability.dayPart, candidates: availability.candidates, cap: availability.cap, reason: availability.reason };
            if (availability.candidates.length === 0) {
                // #70⑤：候选数为 0 ⇒ 一次都不问（旧口径的「还要不要」在这里就不该发出去）。
                const data = {
                    status: 'skipped', at, legs, behaviors: behaviorReadout,
                    reason: `这一拍没有候选行为（上限＝候选数 0）⇒ 不问模型：${availability.reason}`, cycle: null,
                };
                return { patch: [{ owner: IDLE_CYCLE_MODULE_ID, data: data }], emits: [] };
            }
            if (deps.ask === undefined) {
                const data = { status: 'skipped', at, legs, behaviors: behaviorReadout, reason: '模型口未注入（装配没给 idle.ask）⇒ 不跑：要说的话只能由模型给，本件不编', cycle: null };
                return { patch: [{ owner: IDLE_CYCLE_MODULE_ID, data: data }], emits: [] };
            }
            try {
                const result = await runIdleCycle({
                    ask: deps.ask,
                    // 写盘口带上这一拍的「此刻」：轮档／日记的时刻＝信号时刻（不另读钟）。
                    perform: (reply) => deps.perform(reply, at),
                    candidates: availability.candidates,
                    ...(deps.speech === undefined ? {} : { speech: deps.speech }),
                    ...(deps.materials === undefined ? {} : { materials: deps.materials() }),
                    ...(deps.lookup === undefined ? {} : { lookup: deps.lookup }),
                    ...(deps.maxReviewRounds === undefined ? {} : { maxReviewRounds: deps.maxReviewRounds }),
                });
                const data = { status: 'ran', at, legs, behaviors: behaviorReadout, reason: `自主行动跑完：${legs.reason}；${availability.reason}`, cycle: cycleDataOf(result) };
                const patch = { owner: IDLE_CYCLE_MODULE_ID, data: data };
                return { patch: [patch], emits: [] };
            }
            catch (error) {
                const data = {
                    status: 'error', at, legs, behaviors: behaviorReadout,
                    reason: `循环抛出：${error instanceof Error ? error.message : String(error)}`,
                    cycle: null,
                };
                return { patch: [{ owner: IDLE_CYCLE_MODULE_ID, data: data }], emits: [] };
            }
        },
    };
}
//# sourceMappingURL=idle-cycle.js.map