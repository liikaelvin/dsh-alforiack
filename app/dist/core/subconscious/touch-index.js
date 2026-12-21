/** 一段文本的全部连续 `gramChars` 字片段（不足 `gramChars` 字 ⇒ 空数组）。 */
export function touchGramsOf(text, gramChars) {
    const grams = [];
    for (let at = 0; at + gramChars <= text.length; at += 1)
        grams.push(text.slice(at, at + gramChars));
    return grams;
}
/** 把 `id` 追加到 `list`（同值只留首次出现；顺序＝首次出现序）。 */
function pushUnique(list, value) {
    if (!list.includes(value))
        list.push(value);
}
/** 建一张点侧倒排表（**无缓存**；给「重建 vs 缓存」的比对用）。 */
export function buildTouchPointIndex(points, gramChars) {
    if (!Array.isArray(points))
        throw new Error(`[subconscious] 倒排索引.points 须为数组：${JSON.stringify(points)}`);
    if (!Number.isInteger(gramChars) || gramChars < 1) {
        throw new Error(`[subconscious] 倒排索引.gramChars 须为正整数：${JSON.stringify(gramChars)}`);
    }
    const grams = new Map();
    const shorts = new Map();
    let sayingCount = 0;
    for (const point of points) {
        if (point === null || typeof point !== 'object') {
            throw new Error(`[subconscious] 倒排索引.points[] 须为对象：${JSON.stringify(point)}`);
        }
        if (typeof point.id !== 'string' || point.id.length === 0) {
            throw new Error(`[subconscious] 倒排索引.points[].id 须为非空串：${JSON.stringify(point.id)}`);
        }
        if (!Array.isArray(point.touchpoints)) {
            throw new Error(`[subconscious] 倒排索引.points[].touchpoints 须为数组：${JSON.stringify(point.touchpoints)}`);
        }
        for (const saying of point.touchpoints) {
            if (typeof saying !== 'string' || saying.length === 0) {
                throw new Error(`[subconscious] 倒排索引的触点串须为非空串：${JSON.stringify(saying)}`);
            }
            sayingCount += 1;
            if (saying.length < gramChars) {
                let ids = shorts.get(saying);
                if (ids === undefined)
                    shorts.set(saying, (ids = []));
                pushUnique(ids, point.id);
                continue;
            }
            for (const gram of touchGramsOf(saying, gramChars)) {
                let ids = grams.get(gram);
                if (ids === undefined)
                    grams.set(gram, (ids = []));
                pushUnique(ids, point.id);
            }
        }
    }
    return Object.freeze({
        gramChars,
        grams: Object.freeze(grams),
        shorts: Object.freeze(shorts),
        sourceCount: points.length,
        sayingCount,
    });
}
/** 点侧倒排表的缓存（键＝**点数组的对象身份**；`Store.points` 是新对象时自动换一份）。 */
const pointIndexes = new WeakMap();
/**
 * 取（或建）点数组的倒排表。同一数组对象只建一次。
 *
 * **调用前提**：同一个数组对象**不得原地改**（原地改 ⇒ 缓存表与内容不符）。仓内调用点要么传冻结的
 * `Store.points`，要么传每次新建的数组（`point.ts` 的 `candidatePoints`、`recall.ts` 的分层数组、
 * `layers.ts:touchpointsIntersect` 的 `sources`）⇒ 不会命中这个前提。
 */
export function touchPointIndexOf(points, gramChars) {
    const cached = pointIndexes.get(points);
    if (cached !== undefined && cached.gramChars === gramChars)
        return cached;
    const built = buildTouchPointIndex(points, gramChars);
    pointIndexes.set(points, built);
    return built;
}
/**
 * **`text` 的候选点 id 集**（精确命中集的**超集**；口径见文件头）。
 * 返回的集合只用于「要不要对这个点跑原判据」，不参与排序 —— 命中顺序仍由 `touch.ts` 的比较器全序决定。
 */
export function candidatePointIdsOf(index, text) {
    const candidates = new Set();
    for (const gram of touchGramsOf(text, index.gramChars)) {
        const ids = index.grams.get(gram);
        if (ids === undefined)
            continue;
        for (const id of ids)
            candidates.add(id);
    }
    for (const [short, ids] of index.shorts) {
        if (!text.includes(short))
            continue;
        for (const id of ids)
            candidates.add(id);
    }
    return candidates;
}
/** 建一张细节侧倒排表（**无缓存**）。 */
export function buildTouchDetailIndex(details, gramChars) {
    if (!Array.isArray(details)) {
        throw new Error(`[subconscious] 细节倒排.details 须为数组：${JSON.stringify(details)}`);
    }
    if (!Number.isInteger(gramChars) || gramChars < 1) {
        throw new Error(`[subconscious] 细节倒排.gramChars 须为正整数：${JSON.stringify(gramChars)}`);
    }
    const grams = new Map();
    const units = new Map();
    const texts = [];
    details.forEach((detail, at) => {
        if (detail === null || typeof detail !== 'object' || typeof detail.text !== 'string') {
            throw new Error(`[subconscious] 细节倒排.details[].text 须为字符串：${JSON.stringify(detail)}`);
        }
        texts.push(detail.text);
        for (const gram of new Set(touchGramsOf(detail.text, gramChars))) {
            let positions = grams.get(gram);
            if (positions === undefined)
                grams.set(gram, (positions = []));
            positions.push(at);
        }
        for (const unit of new Set([...detail.text])) {
            let positions = units.get(unit);
            if (positions === undefined)
                units.set(unit, (positions = []));
            positions.push(at);
        }
    });
    return Object.freeze({
        gramChars,
        grams: Object.freeze(grams),
        units: Object.freeze(units),
        shortAt: new Map(),
        texts: Object.freeze(texts),
        sourceCount: details.length,
    });
}
/** 细节侧倒排表的缓存（键＝**细节数组的对象身份**：`Store.details` 合并前后是同一对象 ⇒ 复用）。 */
const detailIndexes = new WeakMap();
/** 取（或建）细节数组的倒排表。 */
export function touchDetailIndexOf(details, gramChars) {
    const cached = detailIndexes.get(details);
    if (cached !== undefined && cached.gramChars === gramChars)
        return cached;
    const built = buildTouchDetailIndex(details, gramChars);
    detailIndexes.set(details, built);
    return built;
}
/** 一个短串（`len < gramChars`）在哪些细节里出现（`len === 1` 走单字表，其余懒算后缓存）。 */
function shortPositionsOf(index, short) {
    if (short.length === 1)
        return index.units.get(short) ?? [];
    const cached = index.shortAt.get(short);
    if (cached !== undefined)
        return cached;
    const positions = [];
    index.texts.forEach((text, at) => {
        if (text.includes(short))
            positions.push(at);
    });
    const frozen = Object.freeze(positions);
    index.shortAt.set(short, frozen);
    return frozen;
}
/**
 * **某组触点的候选细节位置**（升序，＝`Store.details` 出现序；精确覆盖集的**超集**）。
 * 口径与 `candidatePointIdsOf` 同一条论证，只是方向反过来（细节文本 → 触点）。
 */
export function candidateDetailPositionsOf(index, sayings) {
    const marked = new Set();
    for (const saying of sayings) {
        if (typeof saying !== 'string' || saying.length === 0) {
            throw new Error(`[subconscious] 细节倒排的触点串须为非空串：${JSON.stringify(saying)}`);
        }
        if (saying.length < index.gramChars) {
            for (const at of shortPositionsOf(index, saying))
                marked.add(at);
            continue;
        }
        for (const gram of touchGramsOf(saying, index.gramChars)) {
            const positions = index.grams.get(gram);
            if (positions === undefined)
                continue;
            for (const at of positions)
                marked.add(at);
        }
    }
    return Object.freeze([...marked].sort((left, right) => left - right));
}
//# sourceMappingURL=touch-index.js.map