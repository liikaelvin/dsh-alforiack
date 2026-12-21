/** 去重键：`task@到期点`。 */
export function dedupeKeyOf(task, slot) {
    if (!Number.isFinite(slot))
        throw new Error(`到期点必须是有限数：${String(slot)}（${task}）`);
    return `${task}@${String(slot)}`;
}
/** 这个到期点发过了没有（`seen` 里有没有这个键）。 */
export function alreadyFired(state, key) {
    return state.seen.includes(key);
}
/** 把键记进表尾（超过 `limit` 从头部丢最老的；`limit` 必须是正整数）。 */
export function remember(state, key, limit) {
    if (!Number.isInteger(limit) || limit <= 0)
        throw new Error(`seenLimit 必须是正整数：${String(limit)}`);
    const next = [...state.seen.filter((item) => item !== key), key];
    return next.length <= limit ? next : next.slice(next.length - limit);
}
//# sourceMappingURL=dedupe.js.map