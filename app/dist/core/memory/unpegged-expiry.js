/**
 * core/memory/unpegged-expiry.ts —— 〔H310·ddl〕**未成条池的 1 小时 DDL（真删除）**
 *
 * ## 为什么有这个件（前情）
 * `app/data/topic-store-schema.json` 的 `unpeggedPool.expireAt` 一直只**记**过期时刻，
 * H303 明文写「本单只记 expireAt，不实现定时删除」⇒ 池里条目只增不减，1 小时 DDL 是空文。
 * 本件把这条 DDL 落成**可执行判据 ＋ 真删**：过期的条目从池里**移除**（不再可查），不是打标记。
 *
 * ## 判据（简报逐字）
 * ```
 * expireUnpegged(store, now) ⇒ { kept, dropped, droppedIds }
 * 规则：at + 3600000(ms) <= now ⇒ dropped
 * ```
 * - `at`／`now` 单位＝epoch 毫秒（与 `entries.at`／`app/data/topic-store-schema.json:params.atUnit` 同一份）；
 * - TTL 从 `app/data/tidy-vote.json:params.unpeggedTtlMs` 读（团队构造·可调），本件的 `UNPEGGED_TTL_MS`
 *   只是它的缺省快照，由 `app/scripts/h308-tidy-vote-check.mjs` 之外的 `_tmp/h310/ddl-check.mjs` 逐值比对；
 * - **边界**：`at + ttl === now` 即到期 ⇒ 删（`<=`，简报逐字）；`now − 30min`／`now − 5min` 必须留（负控制）。
 *
 * ## 纯函数
 * 不读时钟／环境／文件／随机，不发请求；入参不动，返回冻结新对象；形状不对一律抛（不兜底）。
 * 只吃形状（`{ unpegged: { items, expireAt } }` 其余键原样带回），不 import `topic-agent.ts` 的实现。
 *
 * ## 〔H312·generic〕扩成 `expireGenericPools(store, now)`：未成条池 ＋ 太泛池都真删
 * 所有者裁定逐字「接不上就是太泛」⇒ 两个池同属「接不上」的一类，都用遗忘最短档（1 小时），
 * 但**各按各自的 expireAt 判**：
 * ```
 * 未成条池：item.at + unpeggedTtlMs <= now          ⇒ dropped（H310 的既有一刀，不改）
 * 太泛池  ：item.expireAt <= now                    ⇒ dropped（expireAt 进池即定＝at + tooGenericTtlMs）
 * ```
 * 返回两个池各自删完的新库 ＋ 各自读数（`dropped`／`kept`／`droppedIds`）。**真删，不是打标记**：
 * 删掉的条目不在返回的库里，之后既不参与检索也不影响桩（它们本来也不参与）。
 */
function fail(message) {
    throw new Error(`[memory] ${message}`);
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 参数件路径（本件不读文件；TTL 由调用方注入或走缺省常量）。 */
export const UNPEGGED_TTL_PARAMS_PATH = 'app/data/tidy-vote.json';
/** 未成条池的遗忘 DDL：1 小时（与 `tidy-vote.json:params.unpeggedTtlMs` 同值，团队构造·可调）。 */
export const UNPEGGED_TTL_MS = 60 * 60 * 1000;
/** 〔H312〕太泛池的遗忘 DDL：1 小时（与 `tidy-vote.json:params.tooGenericTtlMs` 同值，团队构造·可调）。 */
export const TOO_GENERIC_TTL_MS = 60 * 60 * 1000;
function requireTime(value, where) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        fail(`${where} 须为有限数（epoch 毫秒）：${JSON.stringify(value)}`);
    }
    return value;
}
function requireTtl(value, where) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
        fail(`${where} 须为 ≥1 的整数（毫秒）：${JSON.stringify(value)}`);
    }
    return value;
}
function itemIdOf(item) {
    return `${item.segmentId}@${String(item.at)}`;
}
function readItem(raw, where) {
    if (!isRecord(raw))
        fail(`${where} 须为对象：${JSON.stringify(raw)}`);
    const segmentId = raw.segmentId;
    if (typeof segmentId !== 'string' || segmentId === '') {
        fail(`${where}.segmentId 须为非空串：${JSON.stringify(segmentId)}`);
    }
    const summary = raw.summary;
    // v22 起整理摘要明示为空串；未成条池过期只用到 segmentId／sentences／at，不能拿摘要长度卡死整段 tidy。
    if (typeof summary !== 'string') {
        fail(`${where}.summary 须为字符串：${JSON.stringify(summary)}`);
    }
    const sentences = raw.sentences;
    if (!Array.isArray(sentences) || sentences.length === 0)
        fail(`${where}.sentences 须为非空整数数组`);
    for (const value of sentences) {
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
            fail(`${where}.sentences[] 须为 ≥1 的整数：${JSON.stringify(value)}`);
        }
    }
    const at = requireTime(raw.at, `${where}.at`);
    return Object.freeze({
        segmentId,
        summary,
        sentences: Object.freeze([...sentences]),
        at,
    });
}
/**
 * **未成条池 DDL**（纯函数）：`at + ttlMs <= now` 的条目**真删**（不在返回的库里），其余原样留。
 *
 * 池级 `expireAt` 按剩余条目重算（最近一条 `at` ＋ TTL；空池 ⇒ 0），
 * 这样「池级过期时刻」与新池自洽，不再留着已删条目的陈旧时刻。
 */
export function expireUnpegged(store, now, ttlMs = UNPEGGED_TTL_MS) {
    if (!isRecord(store))
        fail(`expireUnpegged.store 须为库：${JSON.stringify(store)}`);
    const pool = store.unpegged;
    if (!isRecord(pool) || !Array.isArray(pool.items)) {
        fail(`expireUnpegged.store.unpegged 须为 {items, expireAt}：${JSON.stringify(pool)}`);
    }
    const nowValue = requireTime(now, 'expireUnpegged.now');
    const ttl = requireTtl(ttlMs, 'expireUnpegged.ttlMs');
    const kept = [];
    const droppedIds = [];
    const keptIds = [];
    for (const [index, raw] of pool.items.entries()) {
        const item = readItem(raw, `expireUnpegged.store.unpegged.items[${String(index)}]`);
        if (item.at + ttl <= nowValue) {
            droppedIds.push(itemIdOf(item));
            continue;
        }
        kept.push(item);
        keptIds.push(itemIdOf(item));
    }
    const expireAt = kept.length === 0
        ? 0
        : kept.reduce((max, item) => Math.max(max, item.at), 0) + ttl;
    const nextStore = { ...store };
    nextStore.unpegged = Object.freeze({ items: Object.freeze(kept), expireAt });
    return Object.freeze({
        store: Object.freeze(nextStore),
        kept: kept.length,
        dropped: droppedIds.length,
        droppedIds: Object.freeze(droppedIds),
        keptIds: Object.freeze(keptIds),
        expireAt,
        now: nowValue,
        ttlMs: ttl,
    });
}
function readRawSentence(raw, where) {
    if (!isRecord(raw))
        fail(`${where} 须为对象：${JSON.stringify(raw)}`);
    if (typeof raw.idx !== 'number' || !Number.isInteger(raw.idx) || raw.idx < 1) {
        fail(`${where}.idx 须为 ≥1 的整数：${JSON.stringify(raw.idx)}`);
    }
    if (typeof raw.speaker !== 'string')
        fail(`${where}.speaker 须为字符串（可空）：${JSON.stringify(raw.speaker)}`);
    if (typeof raw.text !== 'string' || raw.text === '')
        fail(`${where}.text 须为非空串：${JSON.stringify(raw.text)}`);
    if (raw.t !== null && (typeof raw.t !== 'number' || !Number.isFinite(raw.t))) {
        fail(`${where}.t 须为有限数或 null：${JSON.stringify(raw.t)}`);
    }
    const at = requireTime(raw.at, `${where}.at`);
    if (!Array.isArray(raw.referencedBy))
        fail(`${where}.referencedBy 须为数组：${JSON.stringify(raw.referencedBy)}`);
    for (const [index, id] of raw.referencedBy.entries()) {
        if (typeof id !== 'string' || id === '')
            fail(`${where}.referencedBy[${String(index)}] 须为非空串：${JSON.stringify(id)}`);
    }
    return Object.freeze({
        idx: raw.idx,
        speaker: raw.speaker,
        text: raw.text,
        t: raw.t,
        at,
        referencedBy: Object.freeze([...raw.referencedBy]),
    });
}
/**
 * **原始记录 DDL**（〔H330〕纯函数）：`referencedBy` 为空且 `at + ttlMs <= now` 的句子**真删**。
 *
 * - 被任何摘要引用过（`referencedBy.length > 0`）的句子**一律不删**——不管多老（负控制：删多了就是错）；
 * - 段内句子全删光 ⇒ 整条记录删掉（不留空壳）；
 * - 库没有 `rawRecords` 字段（旧库）⇒ 当空数组（读旧库兼容，不抛）。
 */
export function expireRawRecords(store, now, ttlMs = UNPEGGED_TTL_MS) {
    if (!isRecord(store))
        fail(`expireRawRecords.store 须为库：${JSON.stringify(store)}`);
    const nowValue = requireTime(now, 'expireRawRecords.now');
    const ttl = requireTtl(ttlMs, 'expireRawRecords.ttlMs');
    const raw = store.rawRecords;
    if (raw !== undefined && !Array.isArray(raw)) {
        fail(`expireRawRecords.store.rawRecords 须为数组或缺省：${JSON.stringify(raw)}`);
    }
    const records = (raw === undefined ? [] : raw);
    const keptRecords = [];
    const droppedIds = [];
    const keptIds = [];
    const droppedSegments = [];
    let keptReferenced = 0;
    for (const [recordIndex, rawRecord] of records.entries()) {
        const where = `expireRawRecords.store.rawRecords[${String(recordIndex)}]`;
        if (!isRecord(rawRecord))
            fail(`${where} 须为对象：${JSON.stringify(rawRecord)}`);
        const segmentId = rawRecord.segmentId;
        if (typeof segmentId !== 'string' || segmentId === '') {
            fail(`${where}.segmentId 须为非空串：${JSON.stringify(segmentId)}`);
        }
        if (!Array.isArray(rawRecord.sentences))
            fail(`${where}.sentences 须为数组：${JSON.stringify(rawRecord.sentences)}`);
        const kept = [];
        for (const [index, rawSentence] of rawRecord.sentences.entries()) {
            const sentence = readRawSentence(rawSentence, `${where}.sentences[${String(index)}]`);
            const id = `${segmentId}#${String(sentence.idx)}`;
            if (sentence.referencedBy.length === 0 && sentence.at + ttl <= nowValue) {
                droppedIds.push(id);
                continue;
            }
            if (sentence.referencedBy.length > 0)
                keptReferenced += 1;
            kept.push(sentence);
            keptIds.push(id);
        }
        if (kept.length === 0) {
            droppedSegments.push(segmentId);
            continue;
        }
        keptRecords.push(Object.freeze({ segmentId, sentences: Object.freeze(kept) }));
    }
    const nextStore = { ...store };
    nextStore.rawRecords = Object.freeze(keptRecords);
    return Object.freeze({
        store: Object.freeze(nextStore),
        reading: Object.freeze({
            kept: keptIds.length,
            dropped: droppedIds.length,
            keptReferenced,
            droppedIds: Object.freeze(droppedIds),
            keptIds: Object.freeze(keptIds),
            droppedSegments: Object.freeze(droppedSegments),
        }),
        now: nowValue,
        ttlMs: ttl,
    });
}
function readGenericItem(raw, where) {
    if (!isRecord(raw))
        fail(`${where} 须为对象：${JSON.stringify(raw)}`);
    if (typeof raw.segmentId !== 'string' || raw.segmentId === '') {
        fail(`${where}.segmentId 须为非空串：${JSON.stringify(raw.segmentId)}`);
    }
    if (typeof raw.groupKey !== 'string' || raw.groupKey === '') {
        fail(`${where}.groupKey 须为非空串：${JSON.stringify(raw.groupKey)}`);
    }
    if (typeof raw.summary !== 'string')
        fail(`${where}.summary 须为字符串（可空）：${JSON.stringify(raw.summary)}`);
    const sentences = raw.sentences;
    if (!Array.isArray(sentences))
        fail(`${where}.sentences 须为数组：${JSON.stringify(sentences)}`);
    for (const value of sentences) {
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
            fail(`${where}.sentences[] 须为 ≥1 的整数：${JSON.stringify(value)}`);
        }
    }
    const at = requireTime(raw.at, `${where}.at`);
    const expireAt = requireTime(raw.expireAt, `${where}.expireAt`);
    if (expireAt <= at)
        fail(`${where}.expireAt 须晚于 at：at=${String(at)} expireAt=${String(expireAt)}`);
    if (!Array.isArray(raw.runs))
        fail(`${where}.runs 须为数组：${JSON.stringify(raw.runs)}`);
    const runs = raw.runs.map((run, index) => {
        if (!isRecord(run))
            fail(`${where}.runs[${String(index)}] 须为对象：${JSON.stringify(run)}`);
        if (typeof run.face !== 'string')
            fail(`${where}.runs[${String(index)}].face 须为字符串：${JSON.stringify(run.face)}`);
        if (typeof run.peg !== 'string')
            fail(`${where}.runs[${String(index)}].peg 须为字符串：${JSON.stringify(run.peg)}`);
        if (typeof run.ties !== 'number' || !Number.isInteger(run.ties) || run.ties < 0) {
            fail(`${where}.runs[${String(index)}].ties 须为 ≥0 的整数：${JSON.stringify(run.ties)}`);
        }
        return Object.freeze({ face: run.face, peg: run.peg, ties: run.ties });
    });
    return Object.freeze({
        segmentId: raw.segmentId,
        groupKey: raw.groupKey,
        summary: raw.summary,
        sentences: Object.freeze([...sentences]),
        at,
        expireAt,
        runs: Object.freeze(runs),
    });
}
/**
 * **太泛池 DDL**（纯函数）：`item.expireAt <= now` ⇒ 真删（不在返回的池里），其余原样留。
 * 只处理太泛池；未成条池仍走 `expireUnpegged`（H310 的既有一刀不改）。
 */
export function expireTooGeneric(store, now) {
    if (!isRecord(store))
        fail(`expireTooGeneric.store 须为库：${JSON.stringify(store)}`);
    const pool = store.tooGenericPool;
    if (!isRecord(pool) || !Array.isArray(pool.items)) {
        fail(`expireTooGeneric.store.tooGenericPool 须为 {items}：${JSON.stringify(pool)}`);
    }
    const nowValue = requireTime(now, 'expireTooGeneric.now');
    const kept = [];
    const droppedIds = [];
    const keptIds = [];
    for (const [index, raw] of pool.items.entries()) {
        const item = readGenericItem(raw, `expireTooGeneric.store.tooGenericPool.items[${String(index)}]`);
        const id = `${item.segmentId}@${String(item.at)}`;
        if (item.expireAt <= nowValue) {
            droppedIds.push(id);
            continue;
        }
        kept.push(item);
        keptIds.push(id);
    }
    const expireAt = kept.length === 0 ? 0 : kept.reduce((max, item) => Math.max(max, item.expireAt), 0);
    const nextStore = { ...store };
    nextStore.tooGenericPool = Object.freeze({ items: Object.freeze(kept) });
    return Object.freeze({
        store: Object.freeze(nextStore),
        reading: Object.freeze({
            kept: kept.length,
            dropped: droppedIds.length,
            droppedIds: Object.freeze(droppedIds),
            keptIds: Object.freeze(keptIds),
            expireAt,
        }),
        now: nowValue,
    });
}
/**
 * **两个池一起过 DDL**（纯函数，H312；〔H330〕加上原始记录）：未成条池按 `at + unpeggedTtlMs <= now`、
 * 太泛池按 `expireAt <= now` 各自**真删**；原始记录里**没有任何摘要引用**的句子按 `at + rawTtlMs <= now` 真删
 * （`rawTtlMs` 缺省＝未成条池同档 1 小时）。被引用的句子**不删**（负控制）。
 *
 * 顺序：先未成条池（H310 的既有判据），再太泛池（H312），最后原始记录（H330）；三者互不影响。
 */
export function expireGenericPools(store, now, unpeggedTtlMs = UNPEGGED_TTL_MS, tooGenericTtlMs = TOO_GENERIC_TTL_MS, rawTtlMs = UNPEGGED_TTL_MS) {
    if (!isRecord(store))
        fail(`expireGenericPools.store 须为库：${JSON.stringify(store)}`);
    if (!isRecord(store.unpegged) || !Array.isArray(store.unpegged.items)) {
        fail(`expireGenericPools.store.unpegged 须为 {items, expireAt}：${JSON.stringify(store.unpegged)}`);
    }
    if (!isRecord(store.tooGenericPool) || !Array.isArray(store.tooGenericPool.items)) {
        fail(`expireGenericPools.store.tooGenericPool 须为 {items}：${JSON.stringify(store.tooGenericPool)}`);
    }
    const nowValue = requireTime(now, 'expireGenericPools.now');
    const unpeggedTtl = requireTtl(unpeggedTtlMs, 'expireGenericPools.unpeggedTtlMs');
    const genericTtl = requireTtl(tooGenericTtlMs, 'expireGenericPools.tooGenericTtlMs');
    const rawTtl = requireTtl(rawTtlMs, 'expireGenericPools.rawTtlMs');
    const afterUnpegged = expireUnpegged(store, nowValue, unpeggedTtl);
    const afterGeneric = expireTooGeneric(afterUnpegged.store, nowValue);
    const afterRaw = expireRawRecords(afterGeneric.store, nowValue, rawTtl);
    return Object.freeze({
        store: afterRaw.store,
        unpegged: Object.freeze({
            kept: afterUnpegged.kept,
            dropped: afterUnpegged.dropped,
            droppedIds: afterUnpegged.droppedIds,
            keptIds: afterUnpegged.keptIds,
            expireAt: afterUnpegged.expireAt,
        }),
        tooGeneric: afterGeneric.reading,
        raw: afterRaw.reading,
        now: nowValue,
        unpeggedTtlMs: unpeggedTtl,
        tooGenericTtlMs: genericTtl,
        rawTtlMs: rawTtl,
    });
}
//# sourceMappingURL=unpegged-expiry.js.map