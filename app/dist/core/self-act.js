import { proactiveRate } from './proactive-rate.js';
/** 主动意识的发言人（唯一常量；不是产品数值——它是**口径**，来自小抄）。 */
export const INTENT_WHO = { speaker: '她', kind: 'role' };
/** 还没有任何开口记录的初态（不是业务默认值：`null`＝从未开口，空表＝没提过话题）。 */
export const EMPTY_INTENT_STATE = { lastIntentAt: null, topics: [] };
/** `intent` 的触发者留档名（进 `signal.trace.trigger`）。 */
export const INTENT_TRIGGER = 'self-act';
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const clamp01 = (value) => (value < 0 ? 0 : value > 1 ? 1 : value);
const fail = (message) => { throw new Error(message); };
/**
 * 取一个必须存在的有限数（缺键／非有限数 ⇒ 抛，消息带字段路径与数据件名；不补默认值）。
 * 兼容数据件的两种写法：裸数（`proactive-config.json`）与 `{value, source|gap}` 信封
 * （`app/data/lifecycle-params.json`：T6 落的数值面，每键带出处／缺口注记）——信封只取 `value`，注记不参与判定。
 */
function requiredNumber(value, path, source) {
    const raw = value !== null && typeof value === 'object' ? value['value'] : value;
    if (!isNumber(raw))
        return fail(`自主行动：配置字段缺失或非有限数 ${path}=${JSON.stringify(value) ?? 'undefined'}（${source}；不补默认值）`);
    return raw;
}
/** 取一个必须存在的正有限数（冷却／窗口必须 >0，否则「冷却永远生效」或「窗口 0」都是坏配置）。 */
function requiredPositive(value, path, source) {
    const number = requiredNumber(value, path, source);
    if (!(number > 0))
        return fail(`自主行动：配置字段必须 >0 ${path}=${String(number)}（${source}；不补默认值）`);
    return number;
}
/** 配置面校验（见 `SelfActConfig` 各格来源）。 */
export function assertSelfActConfig(config) {
    requiredPositive(config.proactiveCooldownMinutes, 'proactiveCooldownMinutes', 'app/data/lifecycle-params.json');
    requiredPositive(config.topicRepeatWindowMinutes, 'topicRepeatWindowMinutes', '数据件尚无此键（缺依据）；须由调用方显式给');
    const threshold = requiredNumber(config.gate?.threshold, 'gate.threshold', 'app/data/proactive-config.json heartbeat.rateFallback.threshold');
    if (threshold < 0 || threshold > 1)
        fail(`自主行动：gate.threshold 必须在 [0,1]（实得 ${String(threshold)}；闸门比的是率，率值域 [0,1]）`);
    const key = config.tension?.derivedKey;
    if (typeof key !== 'string' || key.trim() === '')
        fail(`自主行动：tension.derivedKey 必须是非空串（断面 character.derived 的键名；实得 ${JSON.stringify(key) ?? 'undefined'}）`);
    if (config.rate === null || typeof config.rate !== 'object')
        fail('自主行动：rate 配置缺失（情绪偏离只走 core/proactive-rate.ts 的同一口径）');
}
/**
 * 从两份数据件 ＋ 两个调用方口径装出判定配置（纯搬运，不做判定）：
 * `lifecycle`＝`app/data/lifecycle-params.json` 的解析对象（每键 `{value, source|gap}` 信封，见该件 `_meta.shape`），
 * `proactive`＝`app/data/proactive-config.json` 的解析对象。
 * 缺 `proactiveCooldownMinutes`／`heartbeat.rateFallback.threshold` ⇒ 抛（不代填；信封与裸数都认）。
 */
export function selfActConfigOf(input) {
    const heartbeat = input.proactive['heartbeat'];
    if (heartbeat === null || typeof heartbeat !== 'object')
        fail('自主行动：app/data/proactive-config.json 缺 heartbeat 段（开口闸阈值只在数据件里，代码不补默认值）');
    const fallback = heartbeat['rateFallback'];
    if (fallback === null || typeof fallback !== 'object')
        fail('自主行动：app/data/proactive-config.json 缺 heartbeat.rateFallback 段（开口闸阈值只在数据件里）');
    const threshold = fallback['threshold'];
    // 信封 `{value, source|gap}` 与裸数都在这里**解开成数**（配置对象里只存数，判定侧不再猜层）
    const config = {
        proactiveCooldownMinutes: requiredPositive(input.lifecycle['proactiveCooldownMinutes'], 'proactiveCooldownMinutes', 'app/data/lifecycle-params.json'),
        topicRepeatWindowMinutes: requiredPositive(input.topicRepeatWindowMinutes, 'topicRepeatWindowMinutes', '数据件尚无此键（缺依据）；须由调用方显式给'),
        gate: { threshold: requiredNumber(threshold, 'gate.threshold', 'app/data/proactive-config.json heartbeat.rateFallback.threshold') },
        tension: { derivedKey: input.tensionDerivedKey },
        rate: input.proactive,
    };
    assertSelfActConfig(config);
    return config;
}
/** 读矛盾张力：断面 `character.derived[derivedKey]`，必须是 `[0,1]` 内有限数（VAD 值域）；缺／越域 ⇒ 抛。 */
function tensionOf(snapshot, derivedKey) {
    const derived = snapshot.character.derived;
    if (derived === null || derived === undefined) {
        return fail(`自主行动：断面缺 character.derived（矛盾张力要从它取 ${derivedKey}）；读不到即报错，不以 0 顶`);
    }
    const raw = derived[derivedKey];
    if (!isNumber(raw))
        return fail(`自主行动：断面 character.derived.${derivedKey} 缺失或非有限数（${JSON.stringify(raw) ?? 'undefined'}）；不以 0 顶、不用别的维顶`);
    if (raw < 0 || raw > 1)
        return fail(`自主行动：断面 character.derived.${derivedKey}=${String(raw)} 越出 VAD 值域 [0,1]（上游算出域外值即报错，本件不夹取冒充）`);
    return raw;
}
/** 判一次「现在到点了吗」（两条腿；`#70③` 删掉了固定间隔，这里是它唯一替代品）。 */
export function selfActLegsOf(input) {
    assertSelfActConfig(input.config);
    if (!isNumber(input.now))
        return fail(`自主行动：now 必须是有限数（epoch 秒；实得 ${JSON.stringify(input.now) ?? 'undefined'}）`);
    const rate = proactiveRate({ snapshot: input.snapshot, memory: input.memory ?? [], now: input.now, config: input.config.rate, axes: input.axes });
    const tension = tensionOf(input.snapshot, input.config.tension.derivedKey);
    const pressure = clamp01(Math.max(rate.rate, tension));
    const threshold = input.config.gate.threshold;
    const due = pressure > threshold;
    const winner = tension >= rate.rate
        ? '矛盾张力'
        : rate.timeLeg >= rate.emoLeg ? '时间腿' : '情绪腿';
    return {
        due, rate: rate.rate, timeLeg: rate.timeLeg, emoLeg: rate.emoLeg, tension, pressure, threshold, winner,
        reason: `时机：压力 ${pressure.toFixed(3)}=max(时间腿 ${rate.timeLeg.toFixed(3)}, 情绪腿 ${rate.emoLeg.toFixed(3)}, 矛盾张力 ${tension.toFixed(3)})`
            + ` ${due ? '>' : '≤'} 闸门 ${String(threshold)} ⇒ ${due ? '到点' : '没到点'}（占优：${winner}；判据无固定间隔，见 #70③）`,
    };
}
/**
 * **自主行动判定**（纯函数：不读钟、不读盘、不调模型；同一入参必得同一结果）。
 * 判据：`压力 = max(两条腿, 矛盾张力)`；过闸 ⇒ 压力 `>` 闸门阈值；再过**冷却**；再过**同话题窗口**；取第一条可用料。
 */
export function decideIntent(input) {
    const { snapshot, topics, now, config } = input;
    assertSelfActConfig(config);
    if (!isNumber(now))
        return fail(`自主行动：now 必须是有限数（epoch 秒；实得 ${JSON.stringify(now) ?? 'undefined'}）`);
    const state = input.state ?? EMPTY_INTENT_STATE;
    if (state.lastIntentAt !== null && !isNumber(state.lastIntentAt))
        return fail(`自主行动：state.lastIntentAt 必须是 null 或有限数（实得 ${JSON.stringify(state.lastIntentAt)}）`);
    if (!Array.isArray(state.topics))
        return fail('自主行动：state.topics 必须是数组（空表写 []，不写 undefined）');
    // ① 两条腿：core/proactive-rate.ts 的 timeLeg ＋ emoLeg（memory 给了就真算时间腿，B-33 起不再硬摁 0）
    const legsReading = selfActLegsOf({ snapshot, ...(input.memory === undefined ? {} : { memory: input.memory }), now, config, axes: input.axes });
    const emoDeviation = clamp01(legsReading.emoLeg);
    // ② 矛盾张力：断面派生量（键名由配置给）
    const tension = legsReading.tension;
    const pressure = legsReading.pressure;
    const gate = config.gate.threshold;
    const legs = `压力=${pressure.toFixed(3)}=max(时间腿 ${legsReading.timeLeg.toFixed(3)}, 情绪腿 ${emoDeviation.toFixed(3)}, 矛盾张力 ${tension.toFixed(3)})，闸门 >${String(gate)}`;
    const cooldownSeconds = config.proactiveCooldownMinutes * 60;
    const windowSeconds = config.topicRepeatWindowMinutes * 60;
    // 话题窗口：同一 key 在窗口内出现过 ⇒ 本拍不可用；同时把过期记录剪掉（nextState 只留窗口内的）
    const recentKeys = new Set(state.topics.filter((row) => now - row.at < windowSeconds).map((row) => row.topicKey));
    const keptTopics = state.topics.filter((row) => now - row.at < windowSeconds);
    const nextStateOf = (topic) => topic === null
        ? { lastIntentAt: state.lastIntentAt, topics: keptTopics }
        : { lastIntentAt: now, topics: [...keptTopics, { topicKey: topic.topicKey, at: now }] };
    // ③ 闸门
    if (!(pressure > gate)) {
        return { initiate: false, pressure, emoDeviation, tension, gate, payload: null, nextState: nextStateOf(null),
            reason: `不开口：${legs} —— 未过闸（静息时情绪偏离为 0，只有张力独自可能顶上去）` };
    }
    // ④ 冷却
    if (state.lastIntentAt !== null && now - state.lastIntentAt < cooldownSeconds) {
        return { initiate: false, pressure, emoDeviation, tension, gate, payload: null, nextState: nextStateOf(null),
            reason: `不开口：冷却中（距上次开口 ${String(now - state.lastIntentAt)}s < ${String(cooldownSeconds)}s＝proactiveCooldownMinutes ${String(config.proactiveCooldownMinutes)} 分钟）；${legs}` };
    }
    // ⑤ 料
    if (topics.length === 0) {
        return { initiate: false, pressure, emoDeviation, tension, gate, payload: null, nextState: nextStateOf(null),
            reason: `不开口：无料（调用方没指认出任何话题；§2「指不出就不许开口」）；${legs}` };
    }
    // ⑥ 同话题窗口
    const available = topics.filter((topic) => !recentKeys.has(topic.topicKey));
    if (available.length === 0) {
        return { initiate: false, pressure, emoDeviation, tension, gate, payload: null, nextState: nextStateOf(null),
            reason: `不开口：候选 ${String(topics.length)} 个话题都在 ${String(config.topicRepeatWindowMinutes)} 分钟窗口内提过（同一件事不重复主动提）；${legs}` };
    }
    // ⑦ 开口：取调用方给的第一条可用料（本件不自定排序、不造料）
    const topic = available[0];
    const bucket = Math.floor(now / windowSeconds);
    const dedupeKey = `${INTENT_WHO.kind}:intent:${topic.topicKey}:${String(bucket)}`;
    const reason = `开口：${legs}；话题「${topic.topicKey}」（${topic.source}）不在 ${String(config.topicRepeatWindowMinutes)} 分钟窗口内；冷却已过`;
    const payload = {
        kind: 'intent', who: INTENT_WHO,
        topicKey: topic.topicKey, topicLabel: topic.topicLabel, source: String(topic.source),
        at: now, pressure, emoDeviation, tension, gate, dedupeKey, reason,
    };
    return { initiate: true, pressure, emoDeviation, tension, gate, payload, nextState: nextStateOf(topic), reason };
}
/** 把判定折成一条**待入队的 `intent` 请求**（不开口 ⇒ `null`；入队与分派表登记在 `core/main.ts`）。 */
export function intentEmitOf(decision) {
    return decision.initiate && decision.payload !== null
        ? { id: 'intent', trigger: INTENT_TRIGGER, payload: decision.payload }
        : null;
}
//# sourceMappingURL=self-act.js.map