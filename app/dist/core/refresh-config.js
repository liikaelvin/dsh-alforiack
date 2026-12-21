/** 配置文件名（`rateConfigFile`／`memoryFile` 指向 `app/data/proactive-config.json` 与 `app/runtime/memory.json`）。 */
export const REFRESH_CONFIG_FILE = 'app/data/refresh-config.json';
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** 取一个**必须存在**的有限数（缺键／非数／NaN／Infinity ⇒ 抛，抛出的消息带字段路径）。 */
function num(raw, path) {
    const keys = path.split('.');
    let at = raw;
    for (const key of keys) {
        if (!isObj(at) || !(key in at))
            throw new Error(`refresh-config 缺字段：${path}（不补默认值，见 app/data/refresh-config.json）`);
        at = at[key];
    }
    if (typeof at !== 'number' || !Number.isFinite(at))
        throw new Error(`refresh-config 字段非数：${path}=${JSON.stringify(at) ?? 'undefined'}`);
    return at;
}
/** 取一个**可空**字段：键必须在，值必须是 `null` 或有限数（漏键 ⇒ 抛）。 */
function numOrNull(raw, key) {
    if (!(key in raw))
        throw new Error(`refresh-config 缺字段：${key}（未载就显式写 null，不删键）`);
    const at = raw[key];
    if (at === null)
        return null;
    if (typeof at !== 'number' || !Number.isFinite(at))
        throw new Error(`refresh-config 字段非数且非 null：${key}=${JSON.stringify(at) ?? 'undefined'}`);
    return at;
}
/** 取一个**必须存在**的非空字符串（指针文件路径）。 */
function str(raw, key) {
    const at = raw[key];
    if (typeof at !== 'string' || at.length === 0)
        throw new Error(`refresh-config 缺字段或非串：${key}`);
    return at;
}
/** 把 `app/data/refresh-config.json` 的解析结果验成结算数值面（**缺字段⇒抛**；周期必须 >0，否则回放死循环）。 */
export function parseRefreshConfig(raw) {
    if (!isObj(raw))
        throw new Error('refresh-config 顶层不是对象');
    const periodSeconds = num(raw, 'consolidation.periodSeconds');
    if (!(periodSeconds > 0))
        throw new Error(`refresh-config consolidation.periodSeconds 必须 >0（现值 ${String(periodSeconds)}：≤0 会让巩固回放死循环）`);
    return {
        numbers: {
            skip: { minElapsedSeconds: num(raw, 'skip.minElapsedSeconds') },
            dayCut: { offsetHours: num(raw, 'dayCut.offsetHours'), splitHour: num(raw, 'dayCut.splitHour') },
            consolidation: { periodSeconds },
            proactiveCrossThreshold: numOrNull(raw, 'proactiveCrossThreshold'),
        },
        rateConfigFile: str(raw, 'rateConfigFile'),
        memoryFile: str(raw, 'memoryFile'),
        emotionSettleTolerance: numOrNull(raw, 'emotionSettleTolerance'),
    };
}
//# sourceMappingURL=refresh-config.js.map