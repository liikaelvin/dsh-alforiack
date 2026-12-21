/**
 * 「未见211·世界（第五组）」A 条：§3.2 交互更新**四类**及其世界侧动作。
 *
 * 出处（逐字，`世界系统.md` L337–L346）：
 * - `:337`「## 3.2 交互更新:次元壁触发」
 * - `:341`「| 生活用品添加 | 生活空间中生成对应物品 |」／`:342`「| 生活用品减少 | 移除对应物品 |」
 * - `:343`「| 投喂 | 生成食物 |」／`:344`「| 摸摸 | **不改变环境**,只产生触碰事件 |」
 * - `:346`「**过滤、拒绝、以及"该谁出面",全部见 §九。**」
 *
 * 本件只落**类型名与动作归属**：零 import、零数值、零写路径；
 * 「过滤／拒绝／该谁出面」的判据**归 §九**（`core/protection/`，不在本目录）⇒ **不落**。
 */
/** 交互类型（`世界系统.md:341–344` 第一列，**逐字同序**）。 */
export declare const INTERACTION_KINDS: readonly ["生活用品添加", "生活用品减少", "投喂", "摸摸"];
/** 类型名（字面量联合，防 `string` 宽化）。 */
export type InteractionKind = (typeof INTERACTION_KINDS)[number];
/** 四类（`:341–344` 表格恰四行）。 */
export declare const INTERACTION_KIND_COUNT: 4;
/** 世界侧更新（`:341–344` 第二列，**逐字同序**）。 */
export declare const INTERACTION_WORLD_UPDATES: readonly ["生活空间中生成对应物品", "移除对应物品", "生成食物", "不改变环境,只产生触碰事件"];
/** 唯一**不改变环境**的那一类（`:344` 加粗处）。 */
export declare const NO_ENV_CHANGE_KIND: InteractionKind;
/** 过滤／拒绝／该谁出面的归属（`:346` 逐字）＝§九，**不在世界侧**。 */
export declare const FILTER_OWNER_RULE = "**\u8FC7\u6EE4\u3001\u62D2\u7EDD\u3001\u4EE5\u53CA\"\u8BE5\u8C01\u51FA\u9762\",\u5168\u90E8\u89C1 \u00A7\u4E5D\u3002**";
/** 归属校验的唯一失败通道（消息即原因）。 */
export declare class InteractionUpdateError extends Error {
    constructor(message: string);
}
/** 交互类型必须是四类之一（`:341–344`）。 */
export declare function assertInteractionKind(kind: string): void;
/** 世界侧动作必须与该类型逐字对应（`:344` 摸摸＝**不改变环境**）。 */
export declare function assertWorldUpdate(kind: string, update: string): void;
