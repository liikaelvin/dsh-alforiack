/**
 * core/subconscious/model.ts —— 记忆 v2「心云」数据模型（第一批／S1；口径＝批任务 S1 简报）
 *
 * ## 出处（不新造口径）
 * - `team/memory-v2-structure.md` §一：保存单位＝原文，计量单位＝意群；§四：情景＝一次相处，成云＝共享情境标记＋无中断；
 *   §五：记忆点＝最小单位是一个意群，分 `sense`／`sentence`／`concept` 三层，带触点集／绑定／强度（＝比例）／最近点亮时刻；
 *   §三：绝对时间只用于算遗忘；§七：侵蚀按每条细节自己的 Δt（`f` 为 0–1 比例）。
 * - 批任务 S1 简报：五个类型（`SenseGroup`／`Detail`／`MemoryPoint`／`Scene`／`Store`）＋构造函数；
 *   **本阶段不落盘**；纯函数、零副作用。
 *
 * ## 本件只做形状与构造（不实现逻辑）
 * 本件**不含**：切分（S2 的 `sense-group.ts`）、入库与成云（S3 的 `ingest.ts`）、落盘、读盘、
 * 读系统时钟、读环境变量、调模型。构造与校验以外的运算一律在本件之外。
 *
 * ## 数值纪律（RULES §0.1「单一事实源」／§1「自陈不算」）
 * - 本件**不出现任何拍的常数**：`f` 的取值域 `0–1`、`hitCount ÷ seenCount` 的「比例」口径均来自上引设计件；
 *   校验里出现的 `0`／`1` 是**区间端点**，不是阈值。
 * - 时刻 `t`／`opensAt`／`lastLitAt` 一律**由调用方给**（绝对时刻，单位由调用方统一），本件不取 `Date.now()`。
 * - 「强度」不在此计算（它是派生比例，不存成字段；字段只有 `hitCount`／`seenCount` 两个计数）。
 *
 * ## 校验口径
 * 构造 = **先校验再冻结**：键必须**逐字齐全且不多键**（同仓 `core/cache/types.ts` 风格），
 * 不合法则抛 `[subconscious] …`，**不兜底、不补默认值、不静默去重**（重复项视同错误，交由调用方说清）。
 *
 * ## 〔H107·tm〕新增可选键：`Detail.source`（第三条可选键）
 * `team/spec-context-retrieval.md:93`「一条链：**思考 → 一句结论 → 进记忆（来源＝thinking）**」⇒ 细节需要一个
 * **来源**格。原提案「记忆细节来源字段加一个 `thinking` 值」在本仓**没有现成字段可加**（`DETAIL_KEYS` 里没有来源格）
 * ⇒ 按 W1 加 `emotionTags` 的同一手法**新增可选键**：旧库没有这个键**必须仍读得进**（进 `DETAIL_OPTIONAL_KEYS`）。
 * - **取值域本件不封闭**：`team/spec-cognition-todo.md:18` 明写「来源有哪几种……**未获确认**」⇒ 本件只校验
 *   「非空串」，并把**已登记的那一个值**放在常量 `DETAIL_SOURCE_THINKING`；其余取值待所有者裁定（不改判据）。
 * - 缺这个键 ＝ 这条细节**没有来源记录**（旧库／写入侧没给）⇒ **不带、不补默认值**（不拿 `'user'` 之类顶上）。
 *
 * ## 〔H91·fw〕第二个可选键：`Detail.forgetting`
 * `team/spec-forgetting.md:12`「算在每个细节上，不写在每个意群上」⇒ 遗忘载荷挂在 `Detail` 上，
 * 与 W1 的 `emotionTags` **同一手法**（可选键、旧库照读、`assertKeysWithOptional`）：
 * - 三个字段：`weight`／`shock`／`consolidationLevel`（**没有数值口径**：巩固级别走既有
 *   `core/memory/consolidation-level.ts` 的三值校验，`weight` 只判有限数，**不设上下界**）；
 * - 情绪标签**不在这里**（在 `emotionTags`，由写入侧的 H19 路径写；本件不代拟「无情绪」）；
 * - 缺这个键 ＝ 这条细节还没有载荷（旧库／写入侧没注入）⇒ **不带、不补默认值**。
 *
 * ## 〔H172·tp〕第五个集合：`Store.topics`（派生结构，不占 schema 版本）
 * 话题＝**一条记录＋指向**（所有者口径）；旧库（四键）没有这个键 ⇒ `assertStore` 走 `assertKeysWithOptional`
 * 放行、`storeTopics` 归一到空表；写入一律走 `storeWithTopics`（校验＋冻结）。事件登记与指向判定在
 * `./topic-index.ts`，本件只提供形状、构造与两个 Store 级操作。
 */
import { requireConsolidationLevel } from '../memory/consolidation-level.js';
/** 统一抛法（同仓风格：前缀标模块，不兜底）。 */
function fail(message) {
    throw new Error(`[subconscious] ${message}`);
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/**
 * 〔H151〕校验通过后**原地深度冻结**一个值（数组／对象逐层）。
 *
 * 为什么在这里冻：`assert*` 的判据是「形状合法且不再变」，但读盘得到的 `Store` 是普通 JSON 对象；
 * 不冻结就不能用 WeakSet 记「已校验」（对象随时可能被改写，跳过校验会降安全性）。
 * 逐字段校验**通过之后**才冻 ⇒ 判据不降，只是把「已校验」这个事实变成不可反驳的（冻结不可逆）。
 */
/**
 * 〔H154·刀2〕本件**整棵冻过**的对象（只在「子节点已全部处理完、自己也已冻结」之后登记）。
 * 冻结不可逆 ⇒ 登记过的节点连子节点都不会再变 ⇒ 再遇到它可 O(1) 返回，不必重走整棵。
 * 注意：只登记**本函数亲自走完**的节点；外面手工 `Object.freeze` 的壳（子节点未必冻）不在本集里，照旧逐层走。
 */
const deeplyFrozen = new WeakSet();
function deepFreeze(value, seen = new Set()) {
    if (value === null || typeof value !== 'object')
        return value;
    const object = value;
    if (deeplyFrozen.has(object))
        return value;
    if (seen.has(object))
        return value;
    seen.add(object);
    for (const key of Object.keys(value)) {
        deepFreeze(value[key], seen);
    }
    if (!Object.isFrozen(object))
        Object.freeze(object);
    deeplyFrozen.add(object);
    return value;
}
/**
 * 键集合必须**逐字等于** `expected`（多键/缺键都算错）。
 * 〔H151〕不再每次 `Object.keys().sort().join()` 现算 `want`：键数先比、再逐键查存在性（O(k)，k＝字段数）。
 * 判据与修前**逐字相同**：键集相等（对象不可能有重复键）；错误串在失败时才拼。
 */
function assertKeys(value, expected, where) {
    const actual = Object.keys(value);
    let ok = actual.length === expected.length;
    if (ok) {
        for (const key of expected) {
            if (!Object.prototype.hasOwnProperty.call(value, key)) {
                ok = false;
                break;
            }
        }
    }
    if (!ok) {
        fail(`${where} 键不符（应为 ${[...expected].sort().join(',')}）：${actual.sort().join(',')}`);
    }
}
/** 〔H151〕已校验对象（只记**冻结**对象；未冻结的每次都全量校验）。 */
const validatedStores = new WeakSet();
const validatedDetails = new WeakSet();
const validatedPoints = new WeakSet();
const validatedGroups = new WeakSet();
const validatedScenes = new WeakSet();
/**
 * 键集合＝`required` **全在**，且**只许多出** `optional` 里的键（多别的键／缺必需的键都算错）。
 *
 * 〔W1 订正（2026-10-28）〕引入本函数只为一件事：给 `Detail`／`MemoryPoint` 加一个**可选**字段
 * `emotionTags`（情绪标签，见 `./emotion-tag.ts`）。旧状态文件里没有这个键 ⇒ **必须仍然读得进来**
 * （老库不许因为加了一个可选字段就整库读不出）；新写入的条目按有／无两种情况都合法。
 * 本函数**不放宽**任何必需键，也不接受「optional 里出现、但值不合法」——值另走 `assertTagListOf`。
 */
function assertKeysWithOptional(value, required, optional, where) {
    const actual = Object.keys(value);
    const allowed = new Set([...required, ...optional]);
    const extra = actual.filter((key) => !allowed.has(key));
    if (extra.length > 0)
        fail(`${where} 含不允许的键（可为 ${[...required, ...optional].sort().join(',')}）：${extra.sort().join(',')}`);
    const missing = required.filter((key) => !actual.includes(key));
    if (missing.length > 0)
        fail(`${where} 缺必需键：${missing.join(',')}`);
}
/**
 * `emotionTags` 的形状（W1）：**非空**字符串数组、项非空、**不许重复**。
 * 「几项」是写入侧的口径（`emotion-tag.ts` 的 1–2），本件只判形状（不在这里管 1–2，避免两处口径分叉）。
 */
function assertEmotionTagsOf(value, where) {
    if (!Array.isArray(value) || value.length === 0) {
        fail(`${where} 须为非空字符串数组（无标签就不写这个键）：${JSON.stringify(value)}`);
    }
    const seen = new Set();
    for (const tag of value) {
        if (typeof tag !== 'string' || tag.length === 0)
            fail(`${where} 项须为非空串：${JSON.stringify(tag)}`);
        if (seen.has(tag))
            fail(`${where} 含重复项：${JSON.stringify(tag)}`);
        seen.add(tag);
    }
    return value;
}
function assertText(value, where) {
    if (typeof value !== 'string' || value.length === 0)
        fail(`${where} 须为非空串：${JSON.stringify(value)}`);
    return value;
}
function assertFiniteNumber(value, where) {
    if (typeof value !== 'number' || !Number.isFinite(value))
        fail(`${where} 须为有限数：${JSON.stringify(value)}`);
    return value;
}
function assertInteger(value, where) {
    if (typeof value !== 'number' || !Number.isInteger(value))
        fail(`${where} 须为整数：${JSON.stringify(value)}`);
    return value;
}
function assertCount(value, where) {
    const n = assertInteger(value, where);
    if (n < 0)
        fail(`${where} 须为非负整数（计数）：${n}`);
    return n;
}
/** 非空串数组，**不允许重复**（集合语义由调用方保证顺序唯一）。 */
function assertTextList(value, where) {
    if (!Array.isArray(value))
        fail(`${where} 须为字符串数组：${JSON.stringify(value)}`);
    const seen = new Set();
    for (const item of value) {
        const text = assertText(item, `${where}[]`);
        if (seen.has(text))
            fail(`${where} 含重复项：${JSON.stringify(text)}`);
        seen.add(text);
    }
    return value;
}
function freezeList(items) {
    // 〔H154〕已冻结的数组**原样返回**（冻结不可逆 ⇒ 内容不会再变，复制没有意义）：
    // 新建 Store 壳时未改动的三个集合因此保持**同一个数组身份**，`assertStore` 的「整组已核」缓存才命中。
    if (Object.isFrozen(items))
        return items;
    return Object.freeze([...items]);
}
const SENSE_GROUP_KEYS = ['text', 'start', 'end', 'sentenceId', 't', 'f', 'scopes'];
/**
 * 断言一个值**确实是**意群，并检查两条硬不变式：
 * ① `0 ≤ start ≤ end` 且均为整数；② `end - start === text.length`（**原文即细节，不许重写、不许补字**）。
 */
export function assertSenseGroup(value) {
    if (!isRecord(value))
        fail(`意群不是对象：${JSON.stringify(value)}`);
    if (validatedGroups.has(value))
        return;
    assertKeys(value, SENSE_GROUP_KEYS, '意群');
    const text = assertText(value.text, '意群.text');
    const start = assertInteger(value.start, '意群.start');
    const end = assertInteger(value.end, '意群.end');
    if (start < 0 || end < start)
        fail(`意群偏移非法（须 0 ≤ start ≤ end）：start=${start} end=${end}`);
    if (end - start !== text.length) {
        fail(`意群偏移与原文不符（end-start 须等于 text.length）：end-start=${end - start} text.length=${text.length}`);
    }
    assertText(value.sentenceId, '意群.sentenceId');
    assertFiniteNumber(value.t, '意群.t');
    const f = assertFiniteNumber(value.f, '意群.f');
    if (f < 0 || f > 1)
        fail(`意群.f 须在 0–1（比例）：${f}`);
    assertTextList(value.scopes, '意群.scopes');
    deepFreeze(value);
    validatedGroups.add(value);
}
/**
 * 构造意群：校验通过后返回**冻结副本**（数组另拷贝，避免外部改到内部）。
 * 不合 ⇒ 抛；不补 `f`、不截断 `text`、不去重 `scopes`。
 */
export function makeSenseGroup(input) {
    assertSenseGroup(input);
    return Object.freeze({
        text: input.text,
        start: input.start,
        end: input.end,
        sentenceId: input.sentenceId,
        t: input.t,
        f: input.f,
        scopes: freezeList(input.scopes),
    });
}
/**
 * 〔H107·tm〕**已登记的唯一来源取值**：`thinking`（`team/spec-context-retrieval.md:93` 原样句
 * 「进记忆（来源＝thinking）」）。**不是**完整枚举——其余取值待所有者裁定（`spec-cognition-todo.md:18`）。
 */
export const DETAIL_SOURCE_THINKING = 'thinking';
const DETAIL_KEYS = ['id', 'text', 't', 'speaker', 'senseGroupIds'];
/** `Detail` 的可选键（见 `assertKeysWithOptional`；旧库没有它）。〔H107·tm〕`source` 列在这里＝旧库无此键仍读得进。 */
const DETAIL_OPTIONAL_KEYS = ['emotionTags', 'source', 'forgetting'];
/** 遗忘载荷的严格键集（多一键／缺一键即抛）。 */
const FORGETTING_KEYS = ['weight', 'shock', 'consolidationLevel'];
/**
 * 〔H91·fw〕`Detail.forgetting` 的形状：严格键集、`weight` 有限、`shock` 布尔、级别走既有三值校验。
 * 不合法 ⇒ 抛并**点名哪一项**（不补默认值：缺 `consolidationLevel` 不许顶成「普通」）。
 */
function assertForgettingFieldsOf(value, where) {
    if (!isRecord(value))
        fail(`${where} 须为对象（weight／shock／consolidationLevel）：${JSON.stringify(value)}`);
    assertKeys(value, FORGETTING_KEYS, where);
    assertFiniteNumber(value['weight'], `${where}.weight`);
    if (typeof value['shock'] !== 'boolean')
        fail(`${where}.shock 须为布尔：${JSON.stringify(value['shock'])}`);
    if (typeof value['consolidationLevel'] !== 'string' || requireConsolidationLevel(value['consolidationLevel']) === undefined) {
        fail(`${where}.consolidationLevel 缺字段或非法（巩固级别只有 普通／重要／核心，资产 L216）：${JSON.stringify(value['consolidationLevel'])}`);
    }
}
/** 冻结一份遗忘载荷（校验后；字段顺序＝键集顺序，便于落盘逐字对账）。 */
function freezeForgettingFields(value) {
    return Object.freeze({
        weight: value.weight,
        shock: value.shock,
        consolidationLevel: value.consolidationLevel,
    });
}
/** 断言一个值确实是细节（键齐、`text` 非空、`senseGroupIds` 无重复）。 */
export function assertDetail(value) {
    if (!isRecord(value))
        fail(`细节不是对象：${JSON.stringify(value)}`);
    if (validatedDetails.has(value))
        return;
    assertKeysWithOptional(value, DETAIL_KEYS, DETAIL_OPTIONAL_KEYS, '细节');
    assertText(value.id, '细节.id');
    assertText(value.text, '细节.text');
    assertFiniteNumber(value.t, '细节.t');
    assertText(value.speaker, '细节.speaker');
    assertTextList(value.senseGroupIds, '细节.senseGroupIds');
    if ('emotionTags' in value)
        assertEmotionTagsOf(value['emotionTags'], '细节.emotionTags');
    // 〔H107·tm〕来源格：只判「非空串」（取值域未载，不封闭枚举——见文件头该段）。
    if ('source' in value)
        assertText(value['source'], '细节.source');
    if ('forgetting' in value)
        assertForgettingFieldsOf(value['forgetting'], '细节.forgetting');
    deepFreeze(value);
    validatedDetails.add(value);
}
/** 构造细节：校验后冻结；不摘要、不切碎、不改写原文。 */
export function makeDetail(input) {
    assertDetail(input);
    return Object.freeze({
        id: input.id,
        text: input.text,
        t: input.t,
        speaker: input.speaker,
        senseGroupIds: freezeList(input.senseGroupIds),
        ...(input.emotionTags === undefined ? {} : { emotionTags: freezeList(input.emotionTags) }),
        ...(input.source === undefined ? {} : { source: input.source }),
        ...(input.forgetting === undefined ? {} : { forgetting: freezeForgettingFields(input.forgetting) }),
    });
}
const POINT_KEYS = [
    'id',
    'text',
    'level',
    'touchpoints',
    'bindings',
    'hitCount',
    'seenCount',
    'lastLitAt',
];
/** `MemoryPoint` 的可选键（见 `assertKeysWithOptional`；旧库没有它）。 */
const POINT_OPTIONAL_KEYS = ['emotionTags'];
const LEVELS = ['sense', 'sentence', 'concept'];
/** 绑定的去重键（同类同 id 视为同一条绑定）。 */
function bindingKey(binding) {
    return 'detailId' in binding ? `detail:${binding.detailId}` : `point:${binding.pointId}`;
}
function assertBinding(value, where) {
    if (!isRecord(value))
        fail(`${where} 须为对象：${JSON.stringify(value)}`);
    const keys = Object.keys(value).sort().join(',');
    if (keys === 'detailId') {
        assertText(value.detailId, `${where}.detailId`);
        return value;
    }
    if (keys === 'pointId') {
        assertText(value.pointId, `${where}.pointId`);
        return value;
    }
    fail(`${where} 须恰好是 {detailId} 或 {pointId}：${keys}`);
}
/**
 * 断言一个值确实是记忆点，并检查不变式：
 * `0 ≤ hitCount ≤ seenCount`（因为强度＝`hitCount ÷ seenCount`，是比例，必落在 0–1）。
 */
export function assertMemoryPoint(value) {
    if (!isRecord(value))
        fail(`记忆点不是对象：${JSON.stringify(value)}`);
    if (validatedPoints.has(value))
        return;
    assertKeysWithOptional(value, POINT_KEYS, POINT_OPTIONAL_KEYS, '记忆点');
    assertText(value.id, '记忆点.id');
    assertText(value.text, '记忆点.text');
    if (typeof value.level !== 'string' || !LEVELS.includes(value.level)) {
        fail(`记忆点.level 须为 sense/sentence/concept：${JSON.stringify(value.level)}`);
    }
    assertTextList(value.touchpoints, '记忆点.touchpoints');
    if (!Array.isArray(value.bindings))
        fail(`记忆点.bindings 须为数组：${JSON.stringify(value.bindings)}`);
    const seen = new Set();
    for (const binding of value.bindings) {
        const key = bindingKey(assertBinding(binding, '记忆点.bindings[]'));
        if (seen.has(key))
            fail(`记忆点.bindings 含重复绑定：${key}`);
        seen.add(key);
    }
    const hitCount = assertCount(value.hitCount, '记忆点.hitCount');
    const seenCount = assertCount(value.seenCount, '记忆点.seenCount');
    if (hitCount > seenCount)
        fail(`记忆点 hitCount 不得大于 seenCount：${hitCount} > ${seenCount}`);
    if (value.lastLitAt !== null)
        assertFiniteNumber(value.lastLitAt, '记忆点.lastLitAt（未点亮请给 null）');
    if ('emotionTags' in value)
        assertEmotionTagsOf(value['emotionTags'], '记忆点.emotionTags');
    deepFreeze(value);
    validatedPoints.add(value);
}
/** 构造记忆点：校验后冻结；不补触点、不推强度、不动 `lastLitAt`。 */
export function makeMemoryPoint(input) {
    assertMemoryPoint(input);
    return Object.freeze({
        id: input.id,
        text: input.text,
        level: input.level,
        touchpoints: freezeList(input.touchpoints),
        bindings: freezeList(input.bindings.map((b) => Object.freeze({ ...b }))),
        hitCount: input.hitCount,
        seenCount: input.seenCount,
        lastLitAt: input.lastLitAt,
        ...(input.emotionTags === undefined ? {} : { emotionTags: freezeList(input.emotionTags) }),
    });
}
const SCENE_KEYS = ['id', 'opensAt', 'marks', 'detailIds'];
/** 断言一个值确实是情景（键齐、标记与细节 id 均无重复）。 */
export function assertScene(value) {
    if (!isRecord(value))
        fail(`情景不是对象：${JSON.stringify(value)}`);
    if (validatedScenes.has(value))
        return;
    assertKeys(value, SCENE_KEYS, '情景');
    assertText(value.id, '情景.id');
    assertFiniteNumber(value.opensAt, '情景.opensAt');
    assertTextList(value.marks, '情景.marks');
    assertTextList(value.detailIds, '情景.detailIds');
    deepFreeze(value);
    validatedScenes.add(value);
}
/** 构造情景：校验后冻结；不算相关性、不判中断（那是 S3 的事）。 */
export function makeScene(input) {
    assertScene(input);
    return Object.freeze({
        id: input.id,
        opensAt: input.opensAt,
        marks: freezeList(input.marks),
        detailIds: freezeList(input.detailIds),
    });
}
const TOPIC_KEYS = ['id', 'name', 'aliases', 'eventPointIds', 'firstAt', 'lastAt', 'hits', 'state'];
/** `Topic` 的可选键（旧话题没有 `weak`／`expectationIds`／`gists`／`eventIds` ⇒ 仍读得进）。 */
const TOPIC_OPTIONAL_KEYS = ['weak', 'expectationIds', 'gists', 'eventIds'];
const TOPIC_STATES = ['open', 'closed'];
const validatedTopics = new WeakSet();
/** 断言一个值确实是话题（键齐、名/别名/指向非空串且去重、时刻有限、`state` 闭集、可选 `weak` 为布尔）。 */
export function assertTopic(value) {
    if (!isRecord(value))
        fail(`话题不是对象：${JSON.stringify(value)}`);
    if (validatedTopics.has(value))
        return;
    assertKeysWithOptional(value, TOPIC_KEYS, TOPIC_OPTIONAL_KEYS, '话题');
    assertText(value.id, '话题.id');
    assertText(value.name, '话题.name');
    assertTextList(value.aliases, '话题.aliases');
    assertTextList(value.eventPointIds, '话题.eventPointIds');
    assertFiniteNumber(value.firstAt, '话题.firstAt');
    assertFiniteNumber(value.lastAt, '话题.lastAt');
    assertCount(value.hits, '话题.hits');
    if (typeof value.state !== 'string' || !TOPIC_STATES.includes(value.state)) {
        fail(`话题.state 须为 open／closed：${JSON.stringify(value.state)}`);
    }
    if (value.weak !== undefined && typeof value.weak !== 'boolean') {
        fail(`话题.weak 须为布尔（缺键＝不是弱话题）：${JSON.stringify(value.weak)}`);
    }
    if (value.expectationIds !== undefined)
        assertTextList(value.expectationIds, '话题.expectationIds');
    if (value.gists !== undefined)
        assertTextList(value.gists, '话题.gists');
    if (value.eventIds !== undefined)
        assertTextList(value.eventIds, '话题.eventIds');
    deepFreeze(value);
    validatedTopics.add(value);
}
/** 构造话题：校验后冻结；不补名、不并别名、不排序指向；`weak` 只在给定时落键。 */
export function makeTopic(input) {
    assertTopic(input);
    return Object.freeze({
        id: input.id,
        name: input.name,
        aliases: freezeList(input.aliases),
        eventPointIds: freezeList(input.eventPointIds),
        firstAt: input.firstAt,
        lastAt: input.lastAt,
        hits: input.hits,
        state: input.state,
        ...(input.weak === undefined ? {} : { weak: input.weak }),
        ...(input.expectationIds === undefined ? {} : { expectationIds: freezeList(input.expectationIds) }),
        ...(input.gists === undefined ? {} : { gists: freezeList(input.gists) }),
        ...(input.eventIds === undefined ? {} : { eventIds: freezeList(input.eventIds) }),
    });
}
const EVENT_KEYS = ['id', 'sentenceIds', 'state', 'startAt', 'endAt', 'topicKey'];
/**
 * `Event` 的可选键：
 * - `daypartKey`（H274 新形状）与 `sceneId`（H176 旧形状）**二选一必居其一**；
 * - `gist`（H274 新形状）可缺——旧事件没有主旨，读盘不抛（重放时全量替换）。
 */
const EVENT_OPTIONAL_KEYS = ['daypartKey', 'sceneId', 'gist'];
const EVENT_STATES = ['open', 'closed'];
/**
 * 断言一个值确实是事件。`daypartKeyOf` 给了就**逐句**核对「这句属于本事件的时段」（跨时段即抛）；
 * 不给则只验形状（读旧库路径不强制，避免调用方为了读盘去准备映射）。
 *
 * 〔H274〕旧形状（只有 `sceneId`）仍接受：事件表是派生结构，重放会全量换新；
 * 但新写入（`makeEvent`）只产 `daypartKey`，不再写 `sceneId`。
 */
export function assertEvent(value, daypartKeyOf) {
    if (!isRecord(value))
        fail(`事件不是对象：${JSON.stringify(value)}`);
    assertKeysWithOptional(value, EVENT_KEYS, EVENT_OPTIONAL_KEYS, '事件');
    assertText(value.id, '事件.id');
    const hasDaypart = 'daypartKey' in value;
    const hasScene = 'sceneId' in value;
    if (hasDaypart && hasScene)
        fail(`事件不许同时带 daypartKey 与 sceneId（H274 起片段落是时段键）：${JSON.stringify(value.id)}`);
    if (!hasDaypart && !hasScene)
        fail(`事件缺时段键（daypartKey；旧库可为 sceneId）：${JSON.stringify(value.id)}`);
    const scopeKey = hasDaypart ? value.daypartKey : value.sceneId;
    assertText(scopeKey, hasDaypart ? '事件.daypartKey' : '事件.sceneId');
    assertTextList(value.sentenceIds, '事件.sentenceIds');
    if (typeof value.state !== 'string' || !EVENT_STATES.includes(value.state)) {
        fail(`事件.state 须为 open／closed：${JSON.stringify(value.state)}`);
    }
    assertFiniteNumber(value.startAt, '事件.startAt');
    assertFiniteNumber(value.endAt, '事件.endAt');
    if (value.topicKey !== null)
        assertText(value.topicKey, '事件.topicKey');
    if (value.gist !== undefined)
        assertText(value.gist, '事件.gist');
    if (daypartKeyOf !== undefined) {
        for (const sentenceId of value.sentenceIds) {
            const daypartOfSentence = daypartKeyOf(sentenceId);
            if (daypartOfSentence !== scopeKey) {
                fail(hasDaypart
                    ? `事件跨时段（daypartKey=${scopeKey}）：句子 ${sentenceId} 属于时段 ${daypartOfSentence}`
                    : `事件跨情景（sceneId=${scopeKey}；旧形状读盘仍核这一条）：句子 ${sentenceId} 属于情景 ${daypartOfSentence}`);
            }
        }
    }
}
/**
 * 构造事件：校验（含可选的逐句时段核对）后冻结；不排序句子、不补话题键、不改写主旨。
 * 新写入只产 `daypartKey`＋`gist`；旧调用方若仍用 `{sceneId}`（H176 旧自检），按旧形状原样构造，
 * **不落 `daypartKey: undefined`**（否则 `storeWithEvents` 会把空键当新形状读）。
 */
export function makeEvent(input, daypartKeyOf) {
    assertEvent(input, daypartKeyOf);
    const record = input;
    const legacySceneId = input.daypartKey === undefined && typeof record['sceneId'] === 'string' ? record['sceneId'] : null;
    return Object.freeze({
        id: input.id,
        ...(legacySceneId === null ? { daypartKey: input.daypartKey } : { sceneId: legacySceneId }),
        sentenceIds: freezeList(input.sentenceIds),
        state: input.state,
        startAt: input.startAt,
        endAt: input.endAt,
        topicKey: input.topicKey,
        ...(input.gist === undefined ? {} : { gist: input.gist }),
    });
}
const EXPECTATION_KEYS = ['id', 'eventId', 'topicId', 'text', 'sentenceIds', 'at'];
/** 断言一个值确实是期待（形状；挂载关系由切分器保证）。 */
export function assertExpectation(value) {
    if (!isRecord(value))
        fail(`期待不是对象：${JSON.stringify(value)}`);
    assertKeys(value, EXPECTATION_KEYS, '期待');
    assertText(value.id, '期待.id');
    assertText(value.eventId, '期待.eventId');
    if (value.topicId !== null)
        assertText(value.topicId, '期待.topicId');
    assertText(value.text, '期待.text');
    assertTextList(value.sentenceIds, '期待.sentenceIds');
    assertFiniteNumber(value.at, '期待.at');
}
/** 构造期待：校验后冻结。 */
export function makeExpectation(input) {
    assertExpectation(input);
    return Object.freeze({
        id: input.id,
        eventId: input.eventId,
        topicId: input.topicId,
        text: input.text,
        sentenceIds: freezeList(input.sentenceIds),
        at: input.at,
    });
}
const STORE_KEYS = ['details', 'senseGroups', 'points', 'scenes'];
/** `Store` 的可选键：旧库没有 `topics`／`events`／`expectations` ⇒ 仍读得进（缺键＝没有，不是坏库）。 */
const STORE_OPTIONAL_KEYS = ['topics', 'events', 'expectations'];
/** 空话题表的**唯一实例**（旧库缺 `topics` 时归一到它，不每次新分配）。 */
const NO_TOPICS = Object.freeze([]);
/** 空事件／期待表的唯一实例（同上：缺键归一，不每次新分配）。 */
const NO_EVENTS = Object.freeze([]);
const NO_EXPECTATIONS = Object.freeze([]);
function frozenStore(store) {
    // `events`／`expectations` **缺键就仍缺**（不凭空补键）：旧库回写后的 JSON 形状与改前逐字相同，
    // 只有真的写过事件才落这两个键。`topics` 沿用 H172 的既有行为（恒落键），一行不改。
    return Object.freeze({
        details: freezeList(store.details),
        senseGroups: freezeList(store.senseGroups),
        points: freezeList(store.points),
        scenes: freezeList(store.scenes),
        topics: freezeList(store.topics ?? NO_TOPICS),
        ...(store.events === undefined ? {} : { events: freezeList(store.events) }),
        ...(store.expectations === undefined ? {} : { expectations: freezeList(store.expectations) }),
    });
}
/** 空 Store（唯一合法的起点；不内建任何默认条目）。 */
export function createStore() {
    return frozenStore({ details: [], senseGroups: [], points: [], scenes: [], topics: NO_TOPICS });
}
/** 取事件表：旧库缺 `events` ⇒ 空数组（查询路径 O(1)，不在这里做全库校验）。 */
export function storeEvents(store) {
    return store.events ?? NO_EVENTS;
}
/** 取期待表：旧库缺 `expectations` ⇒ 空数组。 */
export function storeExpectations(store) {
    return store.expectations ?? NO_EXPECTATIONS;
}
/** 取话题表：旧库缺 `topics` ⇒ 空数组（**不在这里做全库校验**：查询路径要 O(1)）。 */
export function storeTopics(store) {
    return store.topics ?? NO_TOPICS;
}
/** 换一整张话题表（逐条校验＋唯一 id＋冻结；原 Store 不动）。 */
export function storeWithTopics(store, topics) {
    assertStore(store);
    for (const topic of topics)
        assertTopic(topic);
    assertUniqueKeys(topics, (topic) => topic.id, 'Store.topics');
    return frozenStore({ ...store, topics });
}
/**
 * 换一整张事件表（逐条校验＋唯一 id＋冻结；原 Store 不动）。
 * `sceneIdOf` 给了就**逐句**核对「事件不跨情景」（本件的硬校验落点之一）。
 */
export function storeWithEvents(store, events, sceneIdOf) {
    assertStore(store);
    for (const event of events)
        assertEvent(event, sceneIdOf);
    assertUniqueKeys(events, (event) => event.id, 'Store.events');
    return frozenStore({ ...store, events });
}
/** 换一整张期待表（逐条校验＋唯一 id＋冻结；原 Store 不动）。 */
export function storeWithExpectations(store, expectations) {
    assertStore(store);
    for (const expectation of expectations)
        assertExpectation(expectation);
    assertUniqueKeys(expectations, (expectation) => expectation.id, 'Store.expectations');
    return frozenStore({ ...store, expectations });
}
/**
 * 〔H154·刀1〕**整组已核过**的集合数组（键唯一 ＋ 每条元素都已校验且已冻结）。
 *
 * 为什么可以按数组身份缓存：`Store` 的四个集合都是冻结数组（`frozenStore` 造），冻结不可逆
 * ⇒ 数组内容此后不会再变；而「键唯一」与「每条元素已校验」都是**内容**的性质 ⇒ 结论不会失效。
 * 只缓存**已冻结**的数组（下面的登记点就在 `deepFreeze` 之后，四个数组此时必为冻结）。
 * 未冻结的数组永不进本表 ⇒ 每次照旧逐条校验（判据不降）。
 */
const validatedCollections = new WeakMap();
/**
 * 断言一个值确实是 Store：四集合齐全 ＋ 可选话题表，且各自**逐条**通过对应断言。
 *
 * 〔H172·tp〕`topics` 走**可选键**：旧库（四键）仍读得进；缺键时按空表校验（不补键、不改对象）。
 */
export function assertStore(value) {
    if (!isRecord(value))
        fail(`Store 不是对象：${JSON.stringify(value)}`);
    if (validatedStores.has(value))
        return;
    assertKeysWithOptional(value, STORE_KEYS, STORE_OPTIONAL_KEYS, 'Store');
    const topicItems = value.topics === undefined ? NO_TOPICS : value.topics;
    const eventItems = value.events === undefined ? NO_EVENTS : value.events;
    const expectationItems = value.expectations === undefined ? NO_EXPECTATIONS : value.expectations;
    const rules = [
        { key: 'details', items: value.details, assertOne: assertDetail, keyOf: ((d) => d.id) },
        { key: 'senseGroups', items: value.senseGroups, assertOne: assertSenseGroup, keyOf: senseGroupKey },
        { key: 'points', items: value.points, assertOne: assertMemoryPoint, keyOf: ((p) => p.id) },
        { key: 'scenes', items: value.scenes, assertOne: assertScene, keyOf: ((s) => s.id) },
        { key: 'topics', items: topicItems, assertOne: assertTopic, keyOf: ((t) => t.id) },
        { key: 'events', items: eventItems, assertOne: assertEvent, keyOf: ((e) => e.id) },
        {
            key: 'expectations',
            items: expectationItems,
            assertOne: assertExpectation,
            keyOf: ((x) => x.id),
        },
    ];
    // 第一趟：形状（键＝数组）——与改前同一句错文、同一顺序。
    let allFrozen = Object.isFrozen(value);
    const pending = [];
    for (const rule of rules) {
        if (!Array.isArray(rule.items))
            fail(`Store.${rule.key} 须为数组：${JSON.stringify(rule.items)}`);
        if (!Object.isFrozen(rule.items))
            allFrozen = false;
        // 整组已核过 ⇒ 这一组的「逐条＋唯一键」都不必再走（内容不可变，结论不变）。
        if (!validatedCollections.has(rule.items))
            pending.push(rule);
    }
    // 第二趟：逐条（顺序＝details→senseGroups→points→scenes，与改前一致）。
    for (const rule of pending) {
        for (const item of rule.items) {
            rule.assertOne(item);
            if (typeof item === 'object' && item !== null && !Object.isFrozen(item))
                allFrozen = false;
        }
    }
    // 第三趟：唯一键（顺序同改前）。
    for (const rule of pending)
        assertUniqueKeys(rule.items, rule.keyOf, `Store.${rule.key}`);
    // 〔H151〕全量校验已过 ⇒ 深度冻结（四个数组与每个元素），随后记「已校验」；此后的 `assertStore` O(1) 返回。
    if (!allFrozen)
        deepFreeze(value);
    for (const detail of value.details)
        if (isRecord(detail))
            validatedDetails.add(detail);
    for (const point of value.points)
        if (isRecord(point))
            validatedPoints.add(point);
    // 〔H154〕走到这里：四个数组都已冻结（要么本来就冻着，要么刚被 `deepFreeze` 冻上），
    // 且各自「逐条 ＋ 唯一键」都已过 ⇒ 记为整组已核（此后只付一次 WeakMap 查表）。
    for (const rule of rules)
        validatedCollections.set(rule.items, true);
    validatedStores.add(value);
}
function assertUniqueKeys(items, keyOf, where) {
    const seen = new Set();
    for (const item of items) {
        const key = keyOf(item);
        if (seen.has(key))
            fail(`${where} 含重复键：${JSON.stringify(key)}`);
        seen.add(key);
    }
}
/** 意群的唯一键：意群**没有独立 id**（简报字段表里没有），同句内以 `start` 为身份。 */
function senseGroupKey(group) {
    return `${group.sentenceId}@${group.start}`;
}
/** 追加一条细节（新对象；原 Store 不动）。**id 已存在 ⇒ 抛**（不覆盖、不合并）。 */
export function storeAddDetail(store, detail) {
    assertStore(store);
    assertDetail(detail);
    if (store.details.some((d) => d.id === detail.id))
        fail(`细节 id 已存在：${JSON.stringify(detail.id)}`);
    return frozenStore({ ...store, details: [...store.details, detail] });
}
/** 追加一个意群。`id` 已存在 ⇒ 抛；意群的 `sentenceId` 不在此校验是否已入库（由调用方定序）。 */
export function storeAddSenseGroup(store, group) {
    assertStore(store);
    assertSenseGroup(group);
    const exists = store.senseGroups.some((g) => g.sentenceId === group.sentenceId && g.start === group.start);
    if (exists)
        fail(`意群已存在（同句同起点）：sentenceId=${group.sentenceId} start=${group.start}`);
    return frozenStore({ ...store, senseGroups: [...store.senseGroups, group] });
}
/** 追加一个记忆点。`id` 已存在 ⇒ 抛。 */
export function storeAddPoint(store, point) {
    assertStore(store);
    assertMemoryPoint(point);
    if (store.points.some((p) => p.id === point.id))
        fail(`记忆点 id 已存在：${JSON.stringify(point.id)}`);
    return frozenStore({ ...store, points: [...store.points, point] });
}
/** 追加一个情景。`id` 已存在 ⇒ 抛。 */
export function storeAddScene(store, scene) {
    assertStore(store);
    assertScene(scene);
    if (store.scenes.some((s) => s.id === scene.id))
        fail(`情景 id 已存在：${JSON.stringify(scene.id)}`);
    return frozenStore({ ...store, scenes: [...store.scenes, scene] });
}
/**
 * 把一条细节吸进某个情景（返回新 Store；原 Store 与其情景对象都不动）。
 * - 情景不在 ⇒ 抛；
 * - 已在里面 ⇒ **原样返回**（幂等：重复入库不产生重复条目，也不报错——重复调用是调用方的正常重试形态）；
 * - 不校验该细节是否已在本 Store 的 `details` 里（入库与成云的先后由 S3 定，本件不替它定序）。
 */
export function storeAttachDetailToScene(store, sceneId, detailId) {
    assertStore(store);
    assertText(sceneId, 'storeAttachDetailToScene.sceneId');
    assertText(detailId, 'storeAttachDetailToScene.detailId');
    const index = store.scenes.findIndex((s) => s.id === sceneId);
    if (index < 0)
        fail(`情景 id 不存在：${JSON.stringify(sceneId)}`);
    const scene = store.scenes[index];
    if (scene.detailIds.includes(detailId))
        return frozenStore(store);
    const next = makeScene({ ...scene, detailIds: [...scene.detailIds, detailId] });
    const scenes = [...store.scenes];
    scenes[index] = next;
    return frozenStore({ ...store, scenes });
}
/** 取一条细节（只读查；不存在 ⇒ `undefined`，不抛）。 */
export function storeFindDetail(store, id) {
    return store.details.find((d) => d.id === id);
}
/** 取一个情景（只读查；不存在 ⇒ `undefined`，不抛）。 */
export function storeFindScene(store, id) {
    return store.scenes.find((s) => s.id === id);
}
/** 取某句切出的意群（按 `start` 升序；不入库的句子 ⇒ 空数组）。 */
export function storeSenseGroupsOf(store, sentenceId) {
    return store.senseGroups.filter((g) => g.sentenceId === sentenceId).sort((a, b) => a.start - b.start);
}
//# sourceMappingURL=model.js.map