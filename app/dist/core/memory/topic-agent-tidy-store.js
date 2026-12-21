/**
 * core/memory/topic-agent-tidy-store.ts —— 落库形状：v19 库（桩结点／未成条池／太泛池／原始记录／块链）与两个只读取料口。
 */
import { fail, isRecord } from './topic-agent-shared.js';
/** 空库。 */
export function emptyTidyStore() {
    return Object.freeze({
        pegs: Object.freeze([]),
        unpegged: Object.freeze({ items: Object.freeze([]), expireAt: 0 }),
        tooGenericPool: Object.freeze({ items: Object.freeze([]) }),
        rawRecords: Object.freeze([]),
    });
}
/** 库里的原始记录（缺字段 ⇒ 空数组：读旧库兼容；新库一律带这个字段）。 */
export function rawRecordsOf(store) {
    if (!isRecord(store) || !Array.isArray(store.pegs))
        fail(`rawRecordsOf.store 须为库（含 pegs）：${JSON.stringify(store)}`);
    const records = store.rawRecords;
    if (records === undefined)
        return Object.freeze([]);
    if (!Array.isArray(records))
        fail(`rawRecordsOf.store.rawRecords 须为数组：${JSON.stringify(records)}`);
    return records;
}
/** 库里的太泛池（缺字段 ⇒ 空池：读旧库兼容；新库一律带这个字段）。 */
export function tooGenericPoolOf(store) {
    if (!isRecord(store))
        fail(`tooGenericPoolOf.store 须为库：${JSON.stringify(store)}`);
    const pool = store.tooGenericPool;
    if (pool === undefined)
        return Object.freeze({ items: Object.freeze([]) });
    if (!isRecord(pool) || !Array.isArray(pool.items))
        fail(`tooGenericPoolOf.store.tooGenericPool 须为 {items}：${JSON.stringify(pool)}`);
    return pool;
}
//# sourceMappingURL=topic-agent-tidy-store.js.map