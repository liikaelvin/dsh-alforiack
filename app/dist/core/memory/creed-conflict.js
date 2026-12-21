/**
 * core/memory/creed-conflict.ts —— B8 矛盾信条（`team/spec-creed.md` §8：取代／解除／张力／滤镜偏移）。
 * 数值纪律：本文件**不含数值常量**，阈值与系数全部读 `app/data/creed-params.json`（每键 `value`＋`source`／`gap`）。
 * 纯函数：不写盘、不改入参、无全局状态；缺数即抛错点名，不补默认值。
 * 边界（§8.4 三层）：本件只**算**张力与**偏移量**——基础值／实际底色一律不写；有效基线＝实际底色 ⊕ 偏移，由消费方派生。
 */
import { readFileSync } from 'node:fs';
export const CREED_PARAMS_FILE = 'app/data/creed-params.json';
function nodeOf(root, path) {
    let cur = root;
    for (const key of path.split('.')) {
        if (typeof cur !== 'object' || cur === null || Array.isArray(cur))
            throw new Error(`矛盾参数件缺节点:${path}`);
        cur = cur[key];
        if (cur === undefined)
            throw new Error(`矛盾参数件缺键:${path}`);
    }
    if (typeof cur !== 'object' || cur === null || Array.isArray(cur))
        throw new Error(`矛盾参数件节点不是对象:${path}`);
    return cur;
}
function numOf(root, path) {
    const raw = nodeOf(root, path)['value'];
    if (typeof raw !== 'number' || !Number.isFinite(raw))
        throw new Error(`矛盾参数件 ${path}.value 必须是有限数`);
    return raw;
}
/** 读参数件（形状不符即抛；不补键、不补默认）。 */
export function loadCreedParams(file = CREED_PARAMS_FILE) {
    const root = JSON.parse(readFileSync(file, 'utf8'));
    const n = (path) => numOf(root, path);
    const rawTier = nodeOf(root, 'conflict.tierOnResolve')['value'];
    if (rawTier !== 'long' && rawTier !== 'creed')
        throw new Error(`矛盾参数件 conflict.tierOnResolve 不支持:${String(rawTier)}`);
    const rawPairs = nodeOf(root, 'antonym.pairs')['value'];
    if (!Array.isArray(rawPairs) || rawPairs.length === 0)
        throw new Error('矛盾参数件 antonym.pairs 必须是非空数组');
    const pairs = rawPairs.map((pair) => {
        if (!Array.isArray(pair) || pair.length !== 2 || pair.some((word) => typeof word !== 'string' || word.length === 0))
            throw new Error('矛盾参数件 antonym.pairs 每项必须是两个非空字符串');
        return [pair[0], pair[1]];
    });
    return {
        daySeconds: n('daySeconds'),
        conflict: { takeoverLead: n('conflict.takeoverLead'), resolveLead: n('conflict.resolveLead'), resolveHoldDays: n('conflict.resolveHoldDays'), hitScoreGain: n('conflict.hitScoreGain'), initialScore: n('conflict.initialScore'), tierOnResolve: rawTier },
        tension: { tauBaseDays: n('tension.tauBaseDays'), onResolveTension: n('tension.onResolveTension') },
        stateFilter: { emo_fear: n('stateFilter.emo_fear'), aff_trust: n('stateFilter.aff_trust'), emo_ambivalence_baseline: n('stateFilter.emo_ambivalence_baseline'), emo_distance: n('stateFilter.emo_distance') },
        antonym: { pairs },
    };
}
function requireNow(now, fn) {
    if (!Number.isFinite(now) || now < 0)
        throw new Error(`${fn}: now 必须是非负有限时刻，实得 ${String(now)}`);
    return now;
}
/** 判两条是否**相反**：存在一对反义词，各落一边（§8.1「同主题＋反义词表」）。判不出 ⇒ 不相反（自然共存）。 */
function oppositeWhy(a, b, pairs) {
    for (const [left, right] of pairs) {
        if (a.text.includes(left) && b.text.includes(right))
            return `「${left}」vs「${right}」`;
        if (a.text.includes(right) && b.text.includes(left))
            return `「${right}」vs「${left}」`;
    }
    return null;
}
/** ① 建矛盾状态：反之 ⇒ 状态（active＝a、standby＝b，分数取计数零元）；不反 ⇒ `null`（自然共存，§8.1）。 */
export function newConflict(topic, a, b, now, params = loadCreedParams()) {
    requireNow(now, 'newConflict');
    if (typeof topic !== 'string' || topic.trim() === '')
        throw new Error('newConflict: topic 不得为空（§8.1 同主题是判反的前提）');
    if (a.id === b.id)
        throw new Error(`newConflict: 两条不得是同一条（${a.id}）`);
    const why = oppositeWhy(a, b, params.antonym.pairs);
    if (why === null)
        return null;
    const score = { active: params.conflict.initialScore, standby: params.conflict.initialScore };
    return { topic, active: a, standby: b, score, since: now, heldSince: null, resolved: false, history: [{ at: now, kind: 'init', why: `建矛盾状态：${why}` }] };
}
/** ② 一次命中：命中的那条 +1；反超 ≥3 取代（互换＋留痕）；分差 ≥5 且持续 14 天 ⇒ 解除（输家降 long、张力归零）。 */
export function conflictTick(state, hitEntryId, now, params = loadCreedParams()) {
    requireNow(now, 'conflictTick');
    if (now < state.since)
        throw new Error(`conflictTick: now(${now}) 早于状态建立时刻(${state.since})`);
    if (state.resolved)
        return state;
    const hitActive = state.active.id === hitEntryId, hitStandby = state.standby.id === hitEntryId;
    if (!hitActive && !hitStandby)
        throw new Error(`conflictTick: 命中 id 不属于本矛盾的两条（${hitEntryId}）`);
    const gain = params.conflict.hitScoreGain;
    const score = { active: state.score.active + (hitActive ? gain : 0), standby: state.score.standby + (hitStandby ? gain : 0) };
    const p = params.conflict, history = [...state.history];
    // 取代：standby 反超 active ≥ 门槛 ⇒ 互换（张力不归零：矛盾仍在，§8.2）
    if (score.standby - score.active >= p.takeoverLead) {
        history.push({ at: now, kind: 'takeover', why: `standby 反超 ${score.standby - score.active}（≥${p.takeoverLead}）：${state.standby.id} 取代 ${state.active.id}` });
        return { ...state, active: state.standby, standby: state.active, score: { active: score.standby, standby: score.active }, history, heldSince: null };
    }
    const lead = Math.abs(score.active - score.standby);
    const heldSince = lead >= p.resolveLead ? state.heldSince ?? now : null;
    const heldDays = heldSince === null ? 0 : (now - heldSince) / params.daySeconds;
    // 解除：分差 ≥ 门槛且持续满 14 天 ⇒ 输家降级、矛盾解除、张力归零
    if (heldSince !== null && heldDays >= p.resolveHoldDays) {
        const activeWins = score.active >= score.standby;
        const loserId = activeWins ? state.standby.id : state.active.id;
        const demote = (side) => (side.id === loserId ? { ...side, tier: p.tierOnResolve } : side);
        history.push({ at: now, kind: 'resolve', why: `分差 ${lead}（≥${p.resolveLead}）持续 ${heldDays} 天（≥${p.resolveHoldDays}）：${loserId} 降级为 ${p.tierOnResolve}，矛盾解除、张力归零` });
        return { ...state, active: demote(state.active), standby: demote(state.standby), score, history, heldSince, resolved: true, loserId };
    }
    return { ...state, score, history, heldSince };
}
/** ③ 张力：`τ = 21天×stability`，`t = 1 − exp(−距今/τ)`；无阈值、无软门（§8.3）。已解除 ⇒ 张力归零。 */
export function tensionAt(state, now, stability, params = loadCreedParams()) {
    requireNow(now, 'tensionAt');
    if (!Number.isFinite(stability) || !(stability > 0))
        throw new Error(`tensionAt: stability 必须是有限正数，实得 ${String(stability)}`);
    if (state.resolved)
        return params.tension.onResolveTension;
    const elapsed = now - state.since;
    if (elapsed < 0)
        throw new Error(`tensionAt: now(${now}) 早于状态建立时刻(${state.since})`);
    const tau = params.tension.tauBaseDays * params.daySeconds * stability;
    return 1 - Math.exp(-elapsed / tau);
}
/** ④ 状态滤镜：返回**偏移量**（四个系数 × 张力）。纯函数、不改任何基线；有效基线＝实际底色 ⊕ 本偏移（§8.4）。 */
export function creedFilter(tension, params = loadCreedParams()) {
    if (!Number.isFinite(tension) || tension < 0 || tension > 1)
        throw new Error(`creedFilter: 张力必须在 [0,1]，实得 ${String(tension)}`);
    const c = params.stateFilter;
    return { emo_fear: c.emo_fear * tension, aff_trust: c.aff_trust * tension, emo_ambivalence_baseline: c.emo_ambivalence_baseline * tension, emo_distance: c.emo_distance * tension };
}
/*
 * 〔2026-12-08 删·所有者〕「候选信条是否与既有九条同一条」这一判定随旧信条九条一起退场
 * （memory-v2：信条 ≡ 概念级钩子，不再有单独信条层）。`judgeCreedDuplicate`／`creedJudgeMaterials`
 * 与它们专用的 `CreedJudge*` 类型**全仓零调用**，提示词 `kind:'creed'` 也一并删除。
 * 本件只剩**信念矛盾**那一段（`newConflict`／`conflictTick`／`tensionAt`／`creedFilter`），
 * 供 `core/memory/growth.ts`（信念成长）使用。
 */
//# sourceMappingURL=creed-conflict.js.map