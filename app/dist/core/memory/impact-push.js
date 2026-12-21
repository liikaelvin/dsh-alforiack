/**
 * core/memory/impact-push.ts —— **出口二：情绪冲击（软件主动推）**〔H268〕
 *
 * 口径：`team/spec-xinyun-tool.md` §四（触发＝本轮「刺激」超过阈值；输出一段短内容
 * `{碰到了什么旧事, 当年那一下有多重, 现在被戳的是什么}`；**一次冲击最多推一条**；冲击是「提醒」不是「命令」）
 * ＋ §二②（出声必须带理由：哪一维被推多少、碰到了哪条旧记忆）＋ §二③（只给事实，不解释语义）。
 *
 * ## 两个数照既有已定值，本件一个数字面量都不写
 * - **θ＝0.9**：`app/data/approved-values-stage3.json` 的 `impact.theta.value.base`（所有者已批；
 *   依据 `派生量与动力学.md` 表行「阈值 `θ` = 0.9 ✅ 已定」；见 `team/spec-emotion-chain-v2.md` §2 第 4 行「θ=0.9 不变」）。
 *   生产侧装载口＝`loadImpactThresholds()`（读**同一个**已批文件，经 `numeric/approved-config.ts:buildApprovedConfig`）。
 * - **档数封顶 3 档**：`team/spec-stage3-appendix.md` §4／`core/numeric/dynamics.ts:IMPACT_MAX_STEPS`
 *   （「单次冲击最多 3 档」；`team/spec-emotion-chain-v2.md` §2 第 4 行「冲击封顶 3 档不变」）。
 *   `capSteps` 由调用方给，本件用 `dynamics.ts:capImpactSteps` 再封一次（同一函数，不复制判据）。
 *
 * ## 触发条件（两条同时成立，缺一即 `null`）
 * 1. **本轮推动量超阈**：`push` 逐维取最大（与 `numeric/affection-impact.ts:detectImpact` 的「某维 ≥ θ」同一口径）
 *    ∧ `numeric/dynamics.ts:isImpact`；
 * 2. **碰到旧记忆**：`touchedMemoryIds` 非空（＝本轮被检索命中、且与旧情绪同类的条目，由调用方判定后传入）。
 *
 * ## 一次最多一条（不新造排序规则）
 * 取 `touchedMemoryIds` 的**第一条能在库里解出原文的**：顺序由调用方给（＝检索命中的顺序），
 * 本件**不另立「哪条更重要」的名次**——那是 M-10／M-03 的事，不在这里重算。
 *
 * ## 不说什么
 * **不写「所以你应该…」**：只交事件／当年情绪词／强度档／多久以前 ＋ 触发理由。说不说由模型定（§四纪律 2）。
 */
import { readFileSync } from 'node:fs';
import { buildApprovedConfig } from '../numeric/approved-config.js';
import { capImpactSteps, IMPACT_MAX_STEPS, isImpact } from '../numeric/dynamics.js';
import { DAY_SECONDS } from './recall.js';
/** θ 的在册出处（本件不复制数值，只点名来源）。 */
export const THETA_SOURCE = 'app/data/approved-values-stage3.json#impact.theta.value.base（θ=0.9；所有者已批，见 team/spec-emotion-chain-v2.md §2 第 4 行）';
/** 档数封顶的在册出处。 */
export const CAP_SOURCE = 'team/spec-stage3-appendix.md §4（单次冲击最多 3 档）＝core/numeric/dynamics.ts:IMPACT_MAX_STEPS';
/**
 * **在册值装载口**：读 `app/data/approved-values-stage3.json`（唯一集中处）取 θ，
 * 档数上限取 `dynamics.ts:IMPACT_MAX_STEPS`（同一份已定值，不再写第二遍）。
 * 文件缺／已批缺项 ⇒ 真抛并点名（不按 0 顶、不自造默认值）。
 */
export function loadImpactThresholds(paths = {}) {
    const file = paths.approved ?? 'app/data/approved-values-stage3.json';
    let parsed;
    try {
        parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
    }
    catch (error) {
        throw new Error(`${file}：读不到／解析失败（工作目录须为工作区根）：${error instanceof Error ? error.message : String(error)}`);
    }
    const built = buildApprovedConfig(parsed);
    if (built.status !== 'resolved')
        throw new Error(`冲击阈值缺项：${built.reason}（不按 0 顶）`);
    const clamped = capImpactSteps(IMPACT_MAX_STEPS);
    if (clamped.status !== 'resolved')
        throw new Error(`冲击档数封顶取不到：${clamped.reason}`);
    return { theta: built.value.theta.base, capSteps: clamped.value };
}
const finiteOf = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const eventOf = (entry) => (typeof entry.text === 'string' && entry.text !== '' ? entry.text : null);
const timeOf = (entry) => entry.at ?? entry.lastAt;
/** 多久以前的可读写法（只换算既有单位，不新造阈值）。 */
const agoText = (seconds) => {
    if (seconds === null)
        return null;
    const days = Math.floor(seconds / DAY_SECONDS);
    return days >= 1 ? `${String(days)} 天以前` : `${String(Math.max(0, Math.round(seconds)))} 秒以前`;
};
/**
 * **出口二：情绪冲击**。两条触发同时成立 ⇒ 一条 `Impact`；否则 `null`（不出声）。
 */
export function impactOf(input) {
    const dims = Object.keys(input.push).filter((dim) => finiteOf(input.push[dim]) !== null);
    if (dims.length === 0)
        return null; // 没有推动量 ⇒ 谈不上「戳到」
    let dimension = dims[0], push = finiteOf(input.push[dimension]);
    for (const dim of dims) {
        const value = finiteOf(input.push[dim]);
        if (value > push) {
            dimension = dim;
            push = value;
        }
    }
    if (!isImpact(push, input.theta))
        return null; // 条件①：本轮推动量没超阈 ⇒ 不出声
    if (input.touchedMemoryIds.length === 0)
        return null; // 条件②：没碰到旧记忆 ⇒ 不出声
    const clampedCap = capImpactSteps(input.capSteps);
    if (clampedCap.status !== 'resolved')
        throw new Error(`冲击档数封顶非法：${clampedCap.reason}`);
    const capSteps = clampedCap.value;
    // 一次最多一条：取第一条能在库里解出原文的（顺序由调用方给，本件不另立名次）。
    const store = input.store ?? [];
    const byId = new Map(store.map((entry) => [entry.id, entry]));
    let memoryId = null;
    let entry = null;
    for (const id of input.touchedMemoryIds) {
        const found = byId.get(id);
        if (found !== undefined && eventOf(found) !== null) {
            memoryId = id;
            entry = found;
            break;
        }
    }
    const factsGap = input.store === undefined
        ? '记忆库未注入（deps 只给了 id 列表）⇒ 事件／情绪词／强度档解不出，不编'
        : memoryId === null
            ? `被碰到的 id（${input.touchedMemoryIds.join('／')}）在库里解不出原文 ⇒ 事实格留空，不编`
            : null;
    // 一次最多一条：库解不出时仍只报**第一条** id（不逐条堆内容）。
    const reportedId = memoryId ?? input.touchedMemoryIds[0];
    const event = entry === null ? null : eventOf(entry);
    const emotionWords = entry === null || !Array.isArray(entry.feeling) || entry.feeling.length === 0 ? null : [...entry.feeling];
    const strengthTier = entry === null ? null : finiteOf(entry.arousal);
    const then = entry === null ? undefined : timeOf(entry);
    const agoSeconds = then === undefined || input.now === undefined ? null : input.now - then;
    const stepsGap = '各维冲击的幅度表未载（参数清单.md #39）⇒ 只判不落，档数记 0';
    const ago = agoText(agoSeconds);
    const facts = [];
    if (event !== null)
        facts.push(`事件：${event}`);
    if (emotionWords !== null)
        facts.push(`当年情绪词：${emotionWords.join('／')}`);
    if (strengthTier !== null)
        facts.push(`强度档：${String(strengthTier)}`);
    if (ago !== null)
        facts.push(`多久以前：${ago}`);
    const text = facts.length === 0
        ? `碰到旧事（${reportedId}）：事实解不出（${factsGap ?? '未知'}）｜这一轮 ${dimension} 推了 ${String(push)}（θ=${String(input.theta)}）`
        : `碰到旧事（${reportedId}）｜${facts.join('｜')}｜这一轮 ${dimension} 推了 ${String(push)}（θ=${String(input.theta)}）`;
    return {
        channel: 'impact', memoryId: reportedId, event, emotionWords, strengthTier, agoSeconds, factsGap,
        why: { dimension, push, theta: input.theta, capSteps, steps: 0, stepsGap, touched: [...input.touchedMemoryIds] },
        text,
    };
}
//# sourceMappingURL=impact-push.js.map