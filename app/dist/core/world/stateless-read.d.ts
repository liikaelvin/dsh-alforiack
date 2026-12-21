/**
 * 「感知层无状态」与「它需要一个游标」**同时成立**的形状守卫（C 条）。
 *
 * 出处（逐字，`世界系统.md` §2.6）：
 * - `:244`「感知层读 cache_world_cursor(上次读到的序号)」
 * - `:248`「└─ 写回 cache_world_cursor = 当前最大序号」
 * - `:251`「| 名 | 位置 | 谁写 |」`|:253|`「| **`cache_world_cursor`** | **缓存数据(她这一侧)** | **感知层**读取时更新 |」
 * - `:255`「### 它是感知层**唯一的写**,而它写的位置**不在感知层里**」
 * - `:260`「| **存放处** | 缓存数据——**她的意识场**,不是感知层的内部状态 |」
 * - `:263`「**所以"感知层无状态"与"它需要一个游标"同时成立**:」
 * - `:264`「无状态说的是**它不持有任何量**,而游标是**缓存的一部分**,」
 *
 * ⚠️ 本件只落**形状与归属**：`cache_world_cursor` 的**更新动作**归感知层（不在本目录），
 * 本件**不落任何写路径**，也不落任何数值。
 */
/** 游标名（`世界系统.md:244` 逐字）。 */
export declare const WORLD_CURSOR_FIELD = "cache_world_cursor";
/** 感知层**唯一的写**（`世界系统.md:255`）。 */
export declare const SOLE_WRITE = "cache_world_cursor";
/** 存放处＝缓存数据／她的意识场，**不是**感知层的内部状态（`:253`／`:260`）。 */
export declare const CURSOR_HOME = "\u7F13\u5B58\u6570\u636E\u2014\u2014\u5979\u7684\u610F\u8BC6\u573A";
/** 无状态的含义（`:264` 逐字）。 */
export declare const STATELESS_RULE = "\u65E0\u72B6\u6001\u8BF4\u7684\u662F\u5B83\u4E0D\u6301\u6709\u4EFB\u4F55\u91CF,\u800C\u6E38\u6807\u662F\u7F13\u5B58\u7684\u4E00\u90E8\u5206";
/** 同时成立那句（`:263` 逐字）。 */
export declare const BOTH_HOLD_RULE = "\u6240\u4EE5\"\u611F\u77E5\u5C42\u65E0\u72B6\u6001\"\u4E0E\"\u5B83\u9700\u8981\u4E00\u4E2A\u6E38\u6807\"\u540C\u65F6\u6210\u7ACB:";
/** 归属校验的唯一失败通道（消息即原因）。 */
export declare class StatelessReaderError extends Error {
    constructor(message: string);
}
/** 读游标的**界面**：感知层的输入面只有「读缓存游标」这一项。 */
export interface StatelessReader {
    /** 读上次读到的序号；无历史时为 `null`（`世界系统.md:244`「上次读到的序号」）。 */
    readonly readCursor: () => number | null;
}
/**
 * 守卫：① 读面**只有** `readCursor` 一项（多一个持有量 ⇒ 真抛）；
 * ② 不许出现「持有量」形状（数组／Map／Set／可变计数器字段）⇒ 真抛。
 */
export declare function assertStatelessReader(reader: Record<string, unknown>): void;
