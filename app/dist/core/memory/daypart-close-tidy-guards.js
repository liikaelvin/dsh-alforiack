/**
 * core/memory/daypart-close-tidy-guards.ts —— 时段收尾整理件的**入参小校验**（fail／isRecord／时间与文本校验）。
 *
 * 与拆前逐字相同：缺注入／形状不对一律抛（不兜底），错误文案一字未改。
 */
export function fail(message) {
    throw new Error(`[memory] ${message}`);
}
export const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
export function requireTime(value, where) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        fail(`${where} 须为有限数（epoch 毫秒）：${JSON.stringify(value)}`);
    }
    return value;
}
export function requirePositiveInt(value, where) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        fail(`${where} 须为非负整数：${JSON.stringify(value)}`);
    }
    return value;
}
export function requireText(value, where) {
    if (typeof value !== 'string' || value.length === 0)
        fail(`${where} 须为非空串：${JSON.stringify(value)}`);
    return value;
}
export function requireSentences(value, where) {
    if (!Array.isArray(value))
        fail(`${where} 须为数组：${JSON.stringify(value)}`);
    return value;
}
export function requirePosTable(value) {
    if (value === null || typeof value !== 'object' || typeof value.get !== 'function' || typeof value.keys !== 'function') {
        fail(`缺注入 posOf（事实校验的词性表，由调用方注入）：${JSON.stringify(value)}`);
    }
    return value;
}
/** 时刻校验（epoch 秒；不合 ⇒ 抛并点名，不兜底）。 */
export function requireAtOf(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        fail(`segmentLineFactsOf[].at 须为有限数（epoch 秒）：${JSON.stringify(value)}`);
    }
    return value;
}
//# sourceMappingURL=daypart-close-tidy-guards.js.map