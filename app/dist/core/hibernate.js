/**
 * core/hibernate.ts —— **休眠与复苏**（T6；纯函数 ＋ 一层 `handle` 接线面）
 *
 * ## 口径（本批派单硬口径，逐条落地）
 * - **入睡判定**：距**最后在场**（`lastSeenAt`）满 `offlineHibernateDays` 天 ⇒ **启动时回溯**认定入睡；
 *   入睡时刻＝`lastSeenAt + offlineHibernateDays×daySeconds`（**回溯那个点**，不是「现在」）。
 * - 〔TASK-OFFLINE-GAP-ABSENCE〕**不补演**（所有者 2026-12-07 改主意）：空窗只按天记「对方不在」
 *   （`core/absence/blank-settle.ts`）。**漂移保留**（只动数值、不产事件）：
 *   - `wait`（等他）：`lastSeenAt → 漂移终点`，情绪／感情**漂移**（终点＝基线；漂移步由调用方注入，见下「两道缝」）；
 *   - `sleep`（睡着）：`fallAsleepAt → now`，**记忆一律不动**（`memoryMoves:false`，且本件不产出任何记忆片区的 patch）。
 * - **漂移上限**：`catchUpMaxDays` 天（键名沿用旧数据件）：超出的天数只记 `gapDays`，不漂。
 * - **两条世界提示**：文本逐字照派单（`WORLD_MESSAGE_SLEEP`／`WORLD_MESSAGE_REVIVE_TEMPLATE`），
 *   `who={speaker:'world', kind:'world'}`（小抄：世界＝`world`）。
 * - **只做一次**：幂等键 `hibernate:<fallAsleepAt>`／`revive:<fallAsleepAt>` 记进状态 `appliedKeys`；
 *   同一段离线再打开**不重复漂移、不重复发那两句话**。
 * - **`hibernating` 进断面**：状态带 `hibernating`，另有 `snapshotFlagsOf(state)` 给断面
 *   `character.state_flags` 用（`{hibernating}`）。
 * - **记忆时钟**：`memoryTimeAt(state, now)` —— 睡着期间**冻结**在入睡时刻，复苏后整体回拨
 *   `asleepSeconds`（「睡着期间记忆不推进」⇒ 那段时间不计入记忆年龄）。
 *
 * ## 两道缝（本件**不自拟数值、不自拟算法**）
 * 1. **漂移步** `driftStep`：逐维一步归既有引擎（`core/segments/steps.ts`）；本件只驱动并记残差，未注入 ⇒ `undetermined` ＋ gap。
 * 2. **冲击判据** `shockJudge`：由当时数值自然判定（`core/numeric/shock.ts:judgeAppraisalShock`）；
 *    本件**不写任何门槛、不硬编码 true/false**：判据由调用方注入，未注入 ⇒ `kind:'undetermined'` ＋ gap。
 *
 * ## 本件不做
 * - 不改 `core/main.ts`（分派表注册归 T8）；不发清单外的信号 id（要发什么信号由 T8 定）。
 * - 不写盘（落盘只在 main 的写队列里发生）；不读时钟（`now` 一律传入）。
 * - 不碰记忆片区：本件 patch 的 `owner` 恒为 `hibernate`。
 *
 * ## 判据脚本
 * `_tmp/t6/selftest-t6.mjs`（回溯时刻／睡着期间模糊度不变／复苏提示填数，三例逐条断言＋负控制）。
 */
import { readFileSync } from 'node:fs';
import { INTENT_WHO } from './self-act.js';
/** 参数件（**数值唯一出处**；代码内无默认值）。 */
export const LIFECYCLE_PARAMS_FILE = 'app/data/lifecycle-params.json';
/** 模块 id＝它的缓存片区名（`main.ts` 的 `patch.owner` 必须是它）。 */
export const HIBERNATE_MODULE_ID = 'hibernate';
/**
 * 本件认的两个信号名（**名字归 T2 定**）：`app.open`＝打开／启动回溯，`app.close`＝关闭（只保存）。
 * T8 接线时把这两个 id 加进 `core/events.ts:SIGNAL_IDS` 并登记本件的 `handle`。
 */
export const HIBERNATE_SIGNALS = { open: 'app.open', close: 'app.close' };
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const PARAM_KEYS = [
    'daySeconds',
    'daysPerYear',
    'offlineHibernateDays',
    'catchUpMaxDays',
    'blankGapCoarsenDays',
    'catchupContentMinItems',
    'proactiveCooldownMinutes',
    'diaryIdleMinutes',
    'diaryBacklogMaxDays',
];
/**
 * 读参数件：每键 `{value, source|gap}`；缺键／`value` 不是有限数 ⇒ **抛**（带键名，不补默认值）。
 * `daySeconds`／`daysPerYear`／`offlineHibernateDays`／`catchUpMaxDays`／`blankGapCoarsenDays`／
 * `catchupContentMinItems` 必须 > 0（换算与阈值的前提；内容闸门槛为 0 等于「永远有内容」，那是把闸关掉 —— 不许）。
 */
export function loadLifecycleParams(file = LIFECYCLE_PARAMS_FILE) {
    let parsed;
    try {
        parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
    }
    catch (error) {
        throw new Error(`生命周期参数件读不了（${file}）：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!isObject(parsed))
        throw new Error(`生命周期参数件不是 JSON 对象（${file}）`);
    const valueOf = (key) => {
        const node = parsed[key];
        if (!isObject(node))
            throw new Error(`生命周期参数件缺键「${key}」或它不是 {value, source|gap}（${file}）`);
        const value = node['value'];
        if (typeof value !== 'number' || !Number.isFinite(value))
            throw new Error(`生命周期参数件 ${key}.value 必须是有限数（${file}）：${JSON.stringify(value)}`);
        return value;
    };
    const read = {};
    for (const key of PARAM_KEYS)
        read[key] = valueOf(key);
    for (const key of ['daySeconds', 'daysPerYear', 'offlineHibernateDays', 'catchUpMaxDays', 'blankGapCoarsenDays', 'catchupContentMinItems']) {
        if (!(read[key] > 0))
            throw new Error(`生命周期参数件 ${key}.value 必须 > 0（收到 ${String(read[key])}）`);
    }
    return {
        daySeconds: read['daySeconds'],
        daysPerYear: read['daysPerYear'],
        offlineHibernateDays: read['offlineHibernateDays'],
        catchUpMaxDays: read['catchUpMaxDays'],
        blankGapCoarsenDays: read['blankGapCoarsenDays'],
        catchupContentMinItems: read['catchupContentMinItems'],
        proactiveCooldownMinutes: read['proactiveCooldownMinutes'],
        diaryIdleMinutes: read['diaryIdleMinutes'],
        diaryBacklogMaxDays: read['diaryBacklogMaxDays'],
    };
}
// ── 世界提示（文本逐字照派单） ────────────────────────────────────────────────────
/** 入睡提示（**逐字**；其中「5 天」是文本的一部分，阈值改了指文本也不改——见报告 gap）。 */
export const WORLD_MESSAGE_SLEEP = '世界检测到用户已连续 5 天未连接，连接判定为中断。系统即将执行强制冬眠。入睡之前，你可以选择留下几句话作为告别。';
/** 复苏提示模板（**逐字**；`{years}`／`{days}` 是占位符，填数走 `reviveWorldMessage`）。 */
export const WORLD_MESSAGE_REVIVE_TEMPLATE = '世界检测到用户连接已恢复。本次冬眠时长：{years} 年 {days} 天。系统确认执行复苏程序。你可以睁开眼了。';
/** 填复苏提示：`{years}`＝整年数，`{days}`＝整年后余数天（都取整；口径见参数件 `daysPerYear` 的 gap）。 */
export function reviveWorldMessage(input) {
    const { sleptSeconds, params } = input;
    if (!Number.isFinite(sleptSeconds) || sleptSeconds < 0)
        throw new Error(`冬眠时长必须是非负有限秒数（收到 ${String(sleptSeconds)}）`);
    const totalDays = Math.floor(sleptSeconds / params.daySeconds);
    const years = Math.floor(totalDays / params.daysPerYear);
    const days = totalDays - years * params.daysPerYear;
    return WORLD_MESSAGE_REVIVE_TEMPLATE.replace('{years}', String(years)).replace('{days}', String(days));
}
const worldWho = () => ({ speaker: 'world', kind: 'world' });
// ── 世界消息 → 她的回应（R2：**走与 `user.said` 同一条对话链**） ────────────────────
//
// 改前：世界消息只是本件 patch 里的一段数据（`worldMessages[]`），**没有任何入队请求**——
// 于是「世界说了话」永远变不成「她回一句」（K2 ② 的告别一半＝无法判定）。
// 改后：每一条**新**世界消息（`hibernateAt`／`revive` 每条只做一次，幂等键已挡住重复）
// 各排**一条对话链信号**，载荷字段与 `user.said` **同名同义**（`sentence`＝那句话，`who`＝谁说的，
// `deadlineEpochSeconds`＝宿主给的绝对截止时刻），另有 `replyWho`＝她的回应记进记忆时的 `who`
// （`kind='role'`，唯一常量 `self-act.ts:INTENT_WHO`）与 `worldKind`（`sleep`／`wake`）。
// 折叠与分派归 `core/main.ts`（`carrierOfSignal('world.said') ⇒ 'turn.open'` 已存在；本件不 import main，防环）。
/** 世界消息进对话链的触发器名（＝`core/main.ts:TRIGGER_SIGNAL_IDS` 里的 `world.said`；同值由自测比对）。 */
export const WORLD_REPLY_SIGNAL = 'world.said';
/**
 * 世界消息 → 入队请求（**纯函数**：不读钟、不改状态）。
 * - `sentence` 逐字＝世界消息文本（她在链上「听到」的就是这一句，不换词、不摘要）；
 * - `who`＝世界（`{speaker:'world',kind:'world'}`，小抄：世界＝world）；
 * - `replyWho`＝她的回应（`{speaker:'她',kind:'role'}`，`kind` 落在 `core/memory/atom.ts:SPEAKER_KINDS` 里）；
 * - `deadlineEpochSeconds`：**宿主给的绝对截止时刻**（同 `user.said` 的口径：core 不自造预算）；没给 ⇒ 不写这个键，
 *   由对话链那一步按「缺截止时刻」如实报错（不发明默认值）。
 */
export function worldReplyOf(message, options = {}) {
    const deadline = options.deadlineEpochSeconds;
    if (deadline !== undefined && (!Number.isFinite(deadline) || deadline <= 0)) {
        throw new Error(`世界消息进对话链：deadlineEpochSeconds 若是给了，必须是正的有限数（收到 ${String(deadline)}）`);
    }
    return {
        id: WORLD_REPLY_SIGNAL,
        trigger: `hibernate:${message.kind}`,
        payload: {
            sentence: message.text,
            who: { ...message.who },
            replyWho: { ...INTENT_WHO },
            worldKind: message.kind,
            at: message.at,
            ...(deadline === undefined ? {} : { deadlineEpochSeconds: deadline }),
        },
    };
}
/** 离线时长。`now` 早于 `lastSeenAt` ⇒ **抛**（时钟回拨不当作「离线负数」）。 */
export function offlineDuration(lastSeenAt, now, params = loadLifecycleParams()) {
    if (!Number.isFinite(lastSeenAt) || !Number.isFinite(now))
        throw new Error(`离线时长两个时刻都必须是有限数（lastSeenAt=${String(lastSeenAt)}, now=${String(now)}）`);
    const seconds = now - lastSeenAt;
    if (seconds < 0)
        throw new Error(`now 早于 lastSeenAt（lastSeenAt=${String(lastSeenAt)}, now=${String(now)}）：时钟回拨不在本件处理范围（不夹断、不取绝对值）`);
    return { seconds, days: seconds / params.daySeconds };
}
/**
 * 该不该入睡：`alreadyAsleep`（状态里 `hibernating`）⇒ 不重复入睡（只做一次）；
 * 否则 `offlineDays >= offlineHibernateDays` ⇒ 入睡。
 */
export function shouldHibernate(input) {
    const params = input.params ?? loadLifecycleParams();
    const alreadyAsleep = input.state?.hibernating === true;
    const thresholdDays = params.offlineHibernateDays;
    if (alreadyAsleep) {
        return { hibernate: false, alreadyAsleep, offlineDays: 0, thresholdDays, reason: `已在睡着状态（hibernating=true，入睡于 ${String(input.state?.fallAsleepAt)}）⇒ 不重复入睡（只做一次）` };
    }
    if (input.lastSeenAt === null || !Number.isFinite(input.lastSeenAt)) {
        return { hibernate: false, alreadyAsleep, offlineDays: 0, thresholdDays, reason: '缺最后在场时刻（lastSeenAt=null）⇒ 离线时长无依据，不判入睡（不按 0 顶、不猜）' };
    }
    const offline = offlineDuration(input.lastSeenAt, input.now, params);
    const hibernate = offline.days >= thresholdDays;
    return {
        hibernate, alreadyAsleep, offlineDays: offline.days, thresholdDays,
        reason: hibernate
            ? `离线 ${offline.days.toFixed(3)} 天 ≥ 阈值 ${String(thresholdDays)} 天 ⇒ 回溯认定入睡（入睡时刻＝lastSeenAt + ${String(thresholdDays)} 天）`
            : `离线 ${offline.days.toFixed(3)} 天 < 阈值 ${String(thresholdDays)} 天 ⇒ 不入睡`,
    };
}
/** 回溯入睡时刻＝`lastSeenAt + offlineHibernateDays×daySeconds`（**在现在之前**那个点）。 */
export function fallAsleepAtOf(lastSeenAt, params = loadLifecycleParams()) {
    if (!Number.isFinite(lastSeenAt))
        throw new Error(`lastSeenAt 必须是有限数（收到 ${String(lastSeenAt)}）`);
    return lastSeenAt + params.offlineHibernateDays * params.daySeconds;
}
/** 空白状态（什么都没发生）：`lastSeenAt` 缺就写 `null`，不写「现在」。 */
export function emptyHibernateState(now) {
    if (!Number.isFinite(now))
        throw new Error(`now 必须是有限数（收到 ${String(now)}）`);
    return {
        hibernating: false, lastSeenAt: null, fallAsleepAt: null, wokeAt: null, asOf: now,
        asleepSeconds: 0, revivals: 0, offlineDays: null, catchUp: [], catchUpReadout: null,
        gapDays: 0, worldMessages: [], shock: null, appliedKeys: [],
        gaps: ['生命周期状态缺档：按空白读（lastSeenAt／fallAsleepAt 无依据）'],
    };
}
/** 幂等键（**只做一次**的凭据；同一段离线用入睡时刻区分）。 */
const hibernateKey = (fallAsleepAt) => `hibernate:${String(fallAsleepAt)}`;
const reviveKey = (fallAsleepAt) => `revive:${String(fallAsleepAt)}`;
/**
 * 排空窗：`wait` ＝ `lastSeenAt → lastSeenAt + min(离线天数, catchUpMaxDays) 天`（只漂数值，不产事件）；
 * `sleep` ＝ `fallAsleepAt → now`（**记忆不动**）。
 * 注意 `wait` 段上限按 `catchUpMaxDays` 截，**入睡时刻仍按 `offlineHibernateDays` 算**（两个数各管一头）。
 */
export function planCatchUp(input) {
    const { lastSeenAt, fallAsleepAt, now, params } = input;
    const offline = offlineDuration(lastSeenAt, now, params);
    const waitDays = Math.min(offline.days, params.catchUpMaxDays);
    const waitSeconds = waitDays * params.daySeconds;
    const waitTo = lastSeenAt + waitSeconds;
    const gapDays = Math.max(0, offline.days - waitDays);
    const sleepFrom = Math.min(fallAsleepAt, now);
    const sleepSeconds = now - sleepFrom;
    const segments = [
        {
            kind: 'wait', from: lastSeenAt, to: waitTo, seconds: waitSeconds, days: waitDays,
            simulate: true, memoryMoves: false,
            status: 'undetermined',
            note: `等他段：情绪／感情漂移（上限 ${String(params.catchUpMaxDays)} 天${gapDays > 0 ? `；超出 ${gapDays.toFixed(3)} 天只记不演` : ''}）`,
        },
        {
            kind: 'sleep', from: sleepFrom, to: now, seconds: sleepSeconds, days: sleepSeconds / params.daySeconds,
            simulate: false, memoryMoves: false,
            status: 'planned',
            note: '睡着段：记忆一律不动（不写记忆片区、不推进 lastAt／模糊度）；只走过时间',
        },
    ];
    return {
        wait: { from: lastSeenAt, to: waitTo, seconds: waitSeconds, days: waitDays },
        sleep: { from: sleepFrom, to: now, seconds: sleepSeconds, days: sleepSeconds / params.daySeconds },
        gapDays, segments,
    };
}
/** 跑漂移步（没注入 ⇒ `undetermined` ＋ gap，**不假装漂过**）。 */
function runDrift(input) {
    const gaps = [];
    if (input.values === undefined)
        gaps.push('空窗漂移：没给情绪／感情当前值与基线（values 缺）⇒ 不跑');
    if (input.driftStep === undefined)
        gaps.push('空窗漂移：没注入漂移步（driftStep 缺）⇒ 不跑（漂移算法归既有引擎，本件不代拟）');
    if (input.values === undefined || input.driftStep === undefined) {
        return { status: 'undetermined', before: input.values ?? null, after: null, residual: null, gaps };
    }
    const after = input.driftStep({ elapsedSeconds: input.elapsedSeconds, days: input.days, values: input.values });
    const maxOf = (current, resting) => {
        const keys = new Set([...Object.keys(current), ...Object.keys(resting)]);
        let worst = 0;
        for (const key of keys) {
            const value = current[key];
            const base = resting[key];
            if (typeof value !== 'number' || !Number.isFinite(value)) {
                gaps.push(`空窗漂移：${key} 当前值不是有限数 ⇒ 该维残差算不了（不按 0 顶）`);
                continue;
            }
            if (typeof base !== 'number' || !Number.isFinite(base)) {
                gaps.push(`空窗漂移：${key} 基线不是有限数 ⇒ 该维残差算不了（不按 0 顶）`);
                continue;
            }
            worst = Math.max(worst, Math.abs(value - base));
        }
        return worst;
    };
    return {
        status: 'applied', before: input.values, after,
        residual: { emotion: maxOf(after.emotion, after.restingEmotion), affection: maxOf(after.affection, after.restingAffection) },
        gaps,
    };
}
/**
 * **回溯入睡**（`回溯时刻`＝`fallAsleepAt`，即 `lastSeenAt + offlineHibernateDays 天` 那个点）。
 * - 幂等：`appliedKeys` 已有 `hibernate:<fallAsleepAt>` ⇒ 不重复漂移、不发第二遍入睡提示；
 * - 睡着段**记忆不动**；漂移只跑 `wait` 段（漂移步可选注入）；
 * - `fallAsleepAt` 必须 `lastSeenAt ≤ fallAsleepAt ≤ now`（回溯，不是未来）。
 */
export function hibernateAt(input) {
    const params = input.params ?? loadLifecycleParams();
    const now = input.now;
    if (!Number.isFinite(now))
        throw new Error(`now 必须是有限数（收到 ${String(now)}）`);
    const fallAsleepAt = input.fallAsleepAt;
    if (!Number.isFinite(fallAsleepAt))
        throw new Error(`回溯入睡时刻必须是有限数（收到 ${String(fallAsleepAt)}）`);
    if (fallAsleepAt > now)
        throw new Error(`回溯入睡时刻 ${String(fallAsleepAt)} 晚于现在 ${String(now)}：入睡只能回溯（不预演未来）`);
    const prior = input.state ?? null;
    const key = hibernateKey(fallAsleepAt);
    if (prior !== null && prior.appliedKeys.includes(key)) {
        return { state: { ...prior, asOf: now }, message: null, applied: false, reason: `幂等：${key} 已做过（同一段离线不重复入睡、不重复漂移）` };
    }
    const lastSeenAt = input.lastSeenAt;
    if (lastSeenAt === null)
        throw new Error('入睡必须给最后在场时刻（lastSeenAt=null 时无依据，不猜）');
    if (fallAsleepAt < lastSeenAt)
        throw new Error(`回溯入睡时刻 ${String(fallAsleepAt)} 早于最后在场 ${String(lastSeenAt)}`);
    const plan = planCatchUp({ lastSeenAt, fallAsleepAt, now, params });
    const readout = runDrift({ elapsedSeconds: plan.wait.seconds, days: plan.wait.days, values: input.values, driftStep: input.driftStep });
    const segments = plan.segments.map((segment) => {
        if (segment.kind !== 'wait')
            return segment;
        return {
            ...segment,
            status: readout.status,
            note: readout.status === 'applied'
                ? `${segment.note}；漂移已跑（残差：情绪 ${String(readout.residual?.emotion)}／感情 ${String(readout.residual?.affection)}）`
                : segment.note,
        };
    });
    const gaps = [...(prior?.gaps ?? []), ...readout.gaps];
    const state = {
        hibernating: true,
        lastSeenAt,
        fallAsleepAt,
        wokeAt: prior?.wokeAt ?? null,
        asOf: now,
        asleepSeconds: prior?.asleepSeconds ?? 0,
        revivals: prior?.revivals ?? 0,
        offlineDays: plan.wait.days + plan.gapDays,
        catchUp: segments,
        catchUpReadout: readout,
        gapDays: plan.gapDays,
        worldMessages: [...(prior?.worldMessages ?? []), { kind: 'sleep', text: WORLD_MESSAGE_SLEEP, at: now, who: worldWho() }],
        shock: null,
        appliedKeys: [...(prior?.appliedKeys ?? []), key],
        gaps,
    };
    return {
        state,
        message: state.worldMessages[state.worldMessages.length - 1],
        applied: true,
        reason: `回溯入睡：入睡时刻 ${String(fallAsleepAt)}＝最后在场 ${String(lastSeenAt)} + ${String(params.offlineHibernateDays)} 天；漂移 ${plan.wait.days.toFixed(3)} 天${plan.gapDays > 0 ? `（另 ${plan.gapDays.toFixed(3)} 天记 gap，不漂）` : ''}；睡着 ${plan.sleep.days.toFixed(3)} 天（记忆不动）`,
    };
}
/**
 * **复苏**：只在 `hibernating=true` 时有效；填复苏提示（`{年} {天}` 按参数件换算）；
 * 冲击由注入判据**按当时数值自然判定**（没判据 ⇒ `undetermined` ＋ gap，不硬编码）。
 * 睡着秒数累加进 `asleepSeconds`（记忆时钟回拨量）。
 */
export function revive(input) {
    const params = input.params ?? loadLifecycleParams();
    const now = input.now;
    if (!Number.isFinite(now))
        throw new Error(`now 必须是有限数（收到 ${String(now)}）`);
    const prior = input.state;
    if (!prior.hibernating) {
        return { state: { ...prior, asOf: now }, message: null, applied: false, sleptSeconds: 0, reason: '没在睡着（hibernating=false）⇒ 无复苏可做' };
    }
    if (prior.fallAsleepAt === null)
        throw new Error('状态说在睡着但缺 fallAsleepAt：坏状态，不猜入睡时刻');
    if (now < prior.fallAsleepAt)
        throw new Error(`复苏时刻 ${String(now)} 早于入睡时刻 ${String(prior.fallAsleepAt)}`);
    const key = reviveKey(prior.fallAsleepAt);
    if (prior.appliedKeys.includes(key)) {
        return { state: { ...prior, hibernating: false, asOf: now }, message: null, applied: false, sleptSeconds: 0, reason: `幂等：${key} 已复苏过（一段离线只复苏一次）` };
    }
    const sleptSeconds = now - prior.fallAsleepAt;
    const gaps = [...prior.gaps];
    let shock;
    if (input.shockJudge === undefined) {
        gaps.push('复苏冲击判不了：没注入冲击判据（shockJudge 缺）⇒ 记 undetermined（不硬编码 true/false）');
        shock = { kind: 'undetermined', gaps: ['缺冲击判据（shockJudge）：复苏是否冲击由当时数值自然判定，本件不写门槛'] };
    }
    else {
        const reading = input.shockJudge({ now, sleptSeconds, values: input.shockValues ?? {} });
        shock = { kind: 'natural', reading };
        for (const gap of reading.gaps)
            gaps.push(`复苏冲击：${gap}`);
    }
    const text = reviveWorldMessage({ sleptSeconds, params });
    const state = {
        ...prior,
        hibernating: false,
        wokeAt: now,
        asOf: now,
        asleepSeconds: prior.asleepSeconds + sleptSeconds,
        revivals: prior.revivals + 1,
        worldMessages: [...prior.worldMessages, { kind: 'wake', text, at: now, who: worldWho() }],
        shock,
        appliedKeys: [...prior.appliedKeys, key],
        gaps,
    };
    return {
        state,
        message: state.worldMessages[state.worldMessages.length - 1],
        applied: true,
        sleptSeconds,
        reason: `复苏：冬眠 ${(sleptSeconds / params.daySeconds).toFixed(3)} 天（${String(Math.floor(sleptSeconds / params.daySeconds))} 整天）⇒ 「${text}」；记忆时钟回拨 ${String(sleptSeconds)} 秒`,
    };
}
// ── 记忆时钟 / 断面标记 ──────────────────────────────────────────────────────────
/**
 * **记忆时钟**：睡着期间**冻结**在入睡时刻（「睡着期间记忆不推进」⇒ 模糊度不变）；
 * 复苏后整体回拨 `asleepSeconds`（那段时间不计入记忆年龄）。
 * 由此「睡着期间模糊度不变」可判：`fuzzOf(entry, memoryTimeAt(s,t))` 在整段睡着窗口内取同一值。
 */
export function memoryTimeAt(state, now) {
    if (state.hibernating) {
        if (state.fallAsleepAt === null)
            throw new Error('状态说在睡着但缺 fallAsleepAt：记忆时钟无从冻结（不猜）');
        return state.fallAsleepAt;
    }
    if (!Number.isFinite(now))
        throw new Error(`now 必须是有限数（收到 ${String(now)}）`);
    return now - state.asleepSeconds;
}
/** 断面标记（`character.state_flags` 用）：`hibernating` 进断面的唯一口径。 */
export function snapshotFlagsOf(state) {
    return { hibernating: state.hibernating };
}
// ── 状态序列化（写队列的 patch.data 必须是对象） ────────────────────────────────
/** 状态 → 片区数据（`Record<string, unknown>`：写队列只要对象，本函数只搬，不改）。 */
export function toPatchData(state) {
    const data = {
        hibernating: state.hibernating,
        lastSeenAt: state.lastSeenAt,
        fallAsleepAt: state.fallAsleepAt,
        wokeAt: state.wokeAt,
        asOf: state.asOf,
        asleepSeconds: state.asleepSeconds,
        revivals: state.revivals,
        offlineDays: state.offlineDays,
        catchUp: state.catchUp,
        catchUpReadout: state.catchUpReadout,
        gapDays: state.gapDays,
        worldMessages: state.worldMessages,
        shock: state.shock,
        appliedKeys: state.appliedKeys,
        gaps: state.gaps,
        snapshotFlags: snapshotFlagsOf(state),
    };
    return data;
}
const numOrNull = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
/** 片区数据 → 状态（坏形状 ⇒ 抛：坏缓存不当作空白状态，免得「睡过」被抹掉重演一次）。 */
export function readState(raw) {
    if (raw === null)
        return null;
    const hibernating = raw['hibernating'];
    if (typeof hibernating !== 'boolean')
        throw new Error(`休眠片区坏：hibernating 不是布尔（收到 ${JSON.stringify(hibernating)}）`);
    const asOf = numOrNull(raw['asOf']);
    if (asOf === null)
        throw new Error('休眠片区坏：asOf 不是有限数');
    const segments = Array.isArray(raw['catchUp']) ? raw['catchUp'] : [];
    const messages = Array.isArray(raw['worldMessages']) ? raw['worldMessages'] : [];
    const keys = Array.isArray(raw['appliedKeys']) ? raw['appliedKeys'].filter((k) => typeof k === 'string') : [];
    const gaps = Array.isArray(raw['gaps']) ? raw['gaps'].filter((g) => typeof g === 'string') : [];
    const revivals = numOrNull(raw['revivals']);
    const asleepSeconds = numOrNull(raw['asleepSeconds']);
    return {
        hibernating,
        lastSeenAt: numOrNull(raw['lastSeenAt']),
        fallAsleepAt: numOrNull(raw['fallAsleepAt']),
        wokeAt: numOrNull(raw['wokeAt']),
        asOf,
        asleepSeconds: asleepSeconds ?? 0,
        revivals: revivals ?? 0,
        offlineDays: numOrNull(raw['offlineDays']),
        catchUp: segments,
        catchUpReadout: raw['catchUpReadout'] ?? null,
        gapDays: numOrNull(raw['gapDays']) ?? 0,
        worldMessages: messages,
        shock: raw['shock'] ?? null,
        appliedKeys: keys,
        gaps,
    };
}
// ── 打开 / 关闭（接线面；分派表注册归 T8） ──────────────────────────────────────
/** 关闭：**只保存**（不干重活）——记「最后在场＝现在」，其余状态原样带走。 */
export function closeAt(state, now) {
    if (!Number.isFinite(now))
        throw new Error(`now 必须是有限数（收到 ${String(now)}）`);
    const base = state ?? emptyHibernateState(now);
    const next = {
        ...base,
        lastSeenAt: now,
        asOf: now,
        gaps: base.gaps.filter((gap) => !gap.startsWith('生命周期状态缺档')),
    };
    return { state: next, reason: `关闭只保存：lastSeenAt=${String(now)}${base.hibernating ? '（仍在睡着，等下次打开复苏）' : ''}` };
}
/**
 * 打开：`hibernating` ⇒ 直接复苏；否则判离线是否满阈值 ⇒ 回溯入睡（只漂数值，不补演）＋ 立刻复苏（人已经回来了）；
 * 都不满足 ⇒ 只刷新 `lastSeenAt`（在场）。
 * 两道缝（漂移步／冲击判据）由调用方给；不给 ⇒ 对应项记 `undetermined`，**不假装跑过**。
 */
export function openAt(input) {
    const params = input.params ?? loadLifecycleParams();
    const now = input.now;
    const prior = input.state ?? emptyHibernateState(now);
    const decisions = [];
    const messages = [];
    if (prior.hibernating) {
        const woken = revive({ state: prior, now, params, ...(input.shockJudge === undefined ? {} : { shockJudge: input.shockJudge }), ...(input.shockValues === undefined ? {} : { shockValues: input.shockValues }) });
        decisions.push(`打开时已在睡着 ⇒ ${woken.reason}`);
        if (woken.message !== null)
            messages.push(woken.message);
        // 复苏后「最后在场」＝现在（人已回来）
        const state = { ...woken.state, lastSeenAt: now };
        decisions.push(`复苏后记最后在场：lastSeenAt=${String(now)}`);
        return { state, messages, decisions, hibernated: false, revived: woken.applied };
    }
    const lastSeenAt = input.lastSeenAt ?? prior.lastSeenAt;
    const decision = shouldHibernate({ lastSeenAt, now, state: prior, params });
    decisions.push(decision.reason);
    if (!decision.hibernate || lastSeenAt === null) {
        const state = { ...prior, lastSeenAt: now, asOf: now };
        return { state, messages, decisions, hibernated: false, revived: false };
    }
    const fallAsleepAt = fallAsleepAtOf(lastSeenAt, params);
    const slept = hibernateAt({
        fallAsleepAt, now, lastSeenAt, state: prior, params,
        ...(input.values === undefined ? {} : { values: input.values }),
        ...(input.driftStep === undefined ? {} : { driftStep: input.driftStep }),
        trigger: 'openAt',
    });
    decisions.push(slept.reason);
    if (slept.message !== null)
        messages.push(slept.message);
    const woken = revive({ state: slept.state, now, params, ...(input.shockJudge === undefined ? {} : { shockJudge: input.shockJudge }), ...(input.shockValues === undefined ? {} : { shockValues: input.shockValues }) });
    decisions.push(woken.reason);
    if (woken.message !== null)
        messages.push(woken.message);
    const state = { ...woken.state, lastSeenAt: now };
    return { state, messages, decisions, hibernated: slept.applied, revived: woken.applied };
}
/** 本件产出的世界消息 → 对话链入队请求（逐条；**只为这一次新产出的消息**排队，幂等已由 `appliedKeys` 挡住重复）。 */
function worldReplyEmitsOf(messages, options) {
    return messages.map((message) => {
        const request = worldReplyOf(message, options.replyDeadlineEpochSeconds === undefined
            ? {}
            : { deadlineEpochSeconds: options.replyDeadlineEpochSeconds });
        return { id: request.id, trigger: request.trigger, payload: request.payload };
    });
}
/** 本件的 `handle`（形状同 `core/main.ts:Handler`）：`app.open`／`app.close` 两件事，别的信号不动。 */
export function createHibernateHandler(options = {}) {
    const params = options.params ?? loadLifecycleParams();
    return (context) => {
        const cache = context.cache;
        const prior = readState(cache.read(HIBERNATE_MODULE_ID));
        const signalId = context.signal.id;
        if (signalId === HIBERNATE_SIGNALS.close) {
            const closed = closeAt(prior, context.now);
            return { patch: [{ owner: HIBERNATE_MODULE_ID, data: toPatchData(closed.state) }] };
        }
        if (signalId === HIBERNATE_SIGNALS.open) {
            const raw = context.signal.payload['lastSeenAt'];
            const opened = openAt({
                state: prior, now: context.now,
                ...(typeof raw === 'number' && Number.isFinite(raw) ? { lastSeenAt: raw } : {}),
                params,
                ...(options.values === undefined ? {} : { values: options.values }),
                ...(options.driftStep === undefined ? {} : { driftStep: options.driftStep }),
                ...(options.shockJudge === undefined ? {} : { shockJudge: options.shockJudge }),
                ...(options.shockValues === undefined ? {} : { shockValues: options.shockValues }),
            });
            // `R2`：世界消息不止写进本片区——**同时排进对话链**（与 `user.said` 同一条链、同一入参形状）。
            const emits = worldReplyEmitsOf(opened.messages, options);
            return { patch: [{ owner: HIBERNATE_MODULE_ID, data: toPatchData(opened.state) }], emits };
        }
        return { patch: [] };
    };
}
/**
 * 模块描述（**注册归 T8**）：`on` 用字符串给出（那两个 id 由 T2／T8 落进 `SIGNAL_IDS` 后再登记；
 * 本件不 import `SignalId`，以免在清单还没有它们时把类型也钉死）。
 */
export function hibernateModule(options = {}) {
    return {
        id: HIBERNATE_MODULE_ID,
        on: [HIBERNATE_SIGNALS.open, HIBERNATE_SIGNALS.close],
        requires: ['lifecycle-params', 'lastSeenAt'],
        provides: ['hibernating', 'worldMessages', 'catchUp', 'shock', `emit:${WORLD_REPLY_SIGNAL}`],
        handle: createHibernateHandler(options),
    };
}
//# sourceMappingURL=hibernate.js.map