/**
 * core/cache/types.ts —— **共享缓存条目格式**（A2 新件；口径＝批任务 A2 简报）
 *
 * ## 出处
 * - 批任务 A2：「条目格式：`{ trace:{trigger,at,seq}, owner, created, data }`」——本件逐字照此定形状。
 * - `team/spec-snapshot.md` 与 `app/reports/d6-init-audit.md` §5：可重算者不落盘、真状态才进缓存片区。
 *
 * ## 本件补的是什么（口径：**团队构造**，非所有者原话）
 * 改前：仓内没有共享缓存层；每轮小抄落在 `app/runtime/memory.json`，回合缓存落在
 *   `app/runtime/turns/<n>.json`（`core/trace-store.ts`），两份各自有写入口、无统一的「谁写的」归属。
 * 现在：条目形状固定为四键，`trace` 记**为什么写**（触发者／触发时刻／同刻序号），`owner` 记**谁写的片区**，
 *   `created` 记条目生成时刻，`data` 为各片区自定义负载——缓存层本身不解释 `data`。
 *
 * ## 〔H39·FE〕幂等口径：**只比 `data`，不比 `created`**（本条与 `CacheEntry.created` 的字段注释同文）
 * 判据「同一 (上次锚点, now) 算两遍，`data` 指纹逐字相同」（`app/reports/h39-E.md`）比的是
 * `data` 去掉 `trace`／`created` 后的规范 JSON（仪器 `app/scripts/fingerprint.mjs` 的 `payload` 层）。
 * `created` 随钟走（活墙钟下逐轮不同），**整份文件哈希不是幂等依据**；「重算」怎么搭台见 `core/main.ts`
 * 文件头「重算口径」。本件只写字段语义，**不改任何落盘内容**。
 *
 * ## 数值纪律（RULES §1「自陈不算」）
 * 本文件**不含任何数值**：`trace.at`／`created` 一律取调用方给的数，本件只做**同单位差值比较**
 *   （过期判据 `now - created > maxAge`），**不换算单位、不取 `Date.now()`**；时刻单位由调用方统一。
 */
/** 条目格式的版本串（落盘文件顶层 `schema` 用；见 `partition.ts`）。 */
export const CACHE_ENTRY_SCHEMA = 'cache-entry/v1';
/** 片区文件的版本串（`partition.ts` 落盘用）。 */
export const CACHE_FILE_SCHEMA = 'cache-partition/v1';
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.length > 0;
/** 条目格式错误的统一抛法（同仓风格：`[cache] …`；不兜底、不补默认值）。 */
export function cacheFail(message) {
    throw new Error(`[cache] ${message}`);
}
/**
 * 断言一个值**确实是**条目：四键齐全、类型对、`seq` 为非负整数、`data` **键必须在**（值可为 `null`）。
 * 不合 ⇒ 抛；不静默补 `owner`／`created`／`trace`。
 */
export function assertEntry(value) {
    if (!isRecord(value))
        cacheFail(`条目不是对象：${JSON.stringify(value)}`);
    const keys = Object.keys(value).sort().join(',');
    if (keys !== 'created,data,owner,trace')
        cacheFail(`条目键不符（应为 trace/owner/created/data）：${keys}`);
    if (!isRecord(value.trace))
        cacheFail('条目缺 trace 对象');
    const traceKeys = Object.keys(value.trace).sort().join(',');
    if (traceKeys !== 'at,seq,trigger')
        cacheFail(`trace 键不符（应为 trigger/at/seq）：${traceKeys}`);
    const trace = value.trace;
    if (!isNonEmptyText(trace.trigger))
        cacheFail(`trace.trigger 须为非空串：${JSON.stringify(trace.trigger)}`);
    if (!isFiniteNumber(trace.at))
        cacheFail(`trace.at 须为有限数：${JSON.stringify(trace.at)}`);
    const seq = trace['seq'];
    if (!Number.isInteger(seq) || seq < 0)
        cacheFail(`trace.seq 须为非负整数：${JSON.stringify(seq)}`);
    if (!isNonEmptyText(value.owner))
        cacheFail(`owner 须为非空串：${JSON.stringify(value.owner)}`);
    if (!isFiniteNumber(value.created))
        cacheFail(`created 须为有限数：${JSON.stringify(value.created)}`);
}
/** 组一条条目并**当场校验**（越界写与否由 `partition.ts` 判，本函数只判形状）。 */
export function entryOf(input) {
    const entry = Object.freeze({
        trace: Object.freeze({ trigger: input.trigger, at: input.at, seq: input.seq ?? 0 }),
        owner: input.owner,
        created: input.created,
        data: input.data,
    });
    assertEntry(entry);
    return entry;
}
//# sourceMappingURL=types.js.map