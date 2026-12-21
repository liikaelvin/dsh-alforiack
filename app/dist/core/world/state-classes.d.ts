/**
 * 世界状态**读四类** ＋ 「事件类必须带序号」的守卫（B 条）。
 *
 * 出处（逐字）：
 * - `世界系统.md:106`「**它只读两样东西:时钟 + 世界状态。** 世界状态里它只用**天气、时段、潮汐 / 月相、事件(含序号)**四类;」
 * - `世界系统.md:120~123` 表体四类：
 *   「| 当前**天气** | **调制信号**(见 2.4) |」
 *   「| 当前**时段**(昼夜八段) | **环境描述**(一段可读文本)+ **调制信号**(见 2.4 · 6.2) |」
 *   「| **潮汐 / 月相** | 只进**环境描述**——**不调制**(见 7.1.1) |」
 *   「| 正在发生的**事件** | 一条**可被注意到的变化**(若无则空) |」
 * - `世界系统.md:126`「| **事件序号** | 配合 `cache_world_cursor` 判断哪些是新的(见 2.6) |」
 * - `世界系统.md:241`「世界事件带「单调递增序号」world_seq」
 *
 * ⚠️ 本件**只落类别名与「事件带序号」这一条**；潮汐／月相**取值**（`世界系统.md:568~572`
 * 的周期数）**一律不落** —— 周期量属取值类，本件不含任何数值常量。
 */
/** 恰好四类，**同序**（`世界系统.md:106`／`:120~123`）。 */
export declare const WORLD_STATE_CLASSES: readonly string[];
/** 类别计数（`世界系统.md:106` 的「四类」）。 */
export declare const WORLD_STATE_CLASS_COUNT = 4;
/** 带序号的类别名（`世界系统.md:106` 的「事件(含序号)」）。 */
export declare const SEQUENCED_CLASS = "\u4E8B\u4EF6";
/** 序号字段名（`世界系统.md:241` 逐字）。 */
export declare const WORLD_SEQ_FIELD = "world_seq";
/** 序号要求（`世界系统.md:241` 逐字）。 */
export declare const SEQ_RULE = "\u4E16\u754C\u4E8B\u4EF6\u5E26\u300C\u5355\u8C03\u9012\u589E\u5E8F\u53F7\u300Dworld_seq";
/** 类别名逐字比对的唯一失败通道（消息即原因）。 */
export declare class WorldStateClassError extends Error {
    constructor(message: string);
}
/** 四类逐字同序、等条数；多／少／次序颠倒／改名 ⇒ 真抛。 */
export declare function assertWorldStateClasses(classes: readonly string[]): void;
/** 事件类缺序号字段（或序号非整数）⇒ 真抛（`世界系统.md:106`／`:241`）。 */
export declare function assertSequencedEvent(event: Record<string, unknown>): void;
