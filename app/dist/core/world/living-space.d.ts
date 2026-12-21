/**
 * 「未见211·世界（第五组）」B 条：§4.1 生活空间＝**一个整体**、位置不追踪。
 *
 * 出处（逐字，`世界系统.md` §4.1 L352–L370）：
 * - `:352`「## 4.1 生活空间:一个整体(**不细分位置**)」
 * - `:356`「| **屋内** | 室内分区(**具体有哪些房间见下方示例**) |」
 * - `:357`「| **过渡空间** | 连接屋内与外景的**过渡空间**,带固定家具(**具体见下方示例**) |」
 * - `:359`「> 【示例】以下属于某个具体角色的实例,不是理论的一部分。」
 * - `:368`「> **一处住所加一个过渡空间就是全部生活空间。她不能离开住所走到外面去。**」
 * - `:370`「**住所是一个整体空间。物品可以增减,位置不追踪。**」
 *
 * 本件只落**区域名单与两条禁令**：零 import、零数值、零写路径；
 * `:359` 的【示例】（洋房／卧室／阳台／吊椅…）**不是理论的一部分** ⇒ 一律**不落**。
 */
/** 理论侧区域名（`:356`／`:357` 第一列，**逐字同序**，去加粗标记）。 */
export declare const LIVING_ZONES: readonly ["屋内", "过渡空间"];
/** 区域名（字面量联合，防 `string` 宽化）。 */
export type LivingZone = (typeof LIVING_ZONES)[number];
/** 全部生活空间＝一处住所 ＋ 一个过渡空间（`:368` 逐字）。 */
export declare const ALL_SPACE_RULE = "\u4E00\u5904\u4F4F\u6240\u52A0\u4E00\u4E2A\u8FC7\u6E21\u7A7A\u95F4\u5C31\u662F\u5168\u90E8\u751F\u6D3B\u7A7A\u95F4\u3002\u5979\u4E0D\u80FD\u79BB\u5F00\u4F4F\u6240\u8D70\u5230\u5916\u9762\u53BB\u3002";
/** 整体性 ＋ 位置不追踪（`:370` 逐字）。 */
export declare const WHOLE_SPACE_RULE = "\u4F4F\u6240\u662F\u4E00\u4E2A\u6574\u4F53\u7A7A\u95F4\u3002\u7269\u54C1\u53EF\u4EE5\u589E\u51CF,\u4F4D\u7F6E\u4E0D\u8FFD\u8E2A\u3002";
/** 实例与理论的界线（`:359` 逐字）＝实例名不得入册。 */
export declare const EXAMPLE_DISCLAIMER = "\u3010\u793A\u4F8B\u3011\u4EE5\u4E0B\u5C5E\u4E8E\u67D0\u4E2A\u5177\u4F53\u89D2\u8272\u7684\u5B9E\u4F8B,\u4E0D\u662F\u7406\u8BBA\u7684\u4E00\u90E8\u5206\u3002";
/** 归属校验的唯一失败通道（消息即原因）。 */
export declare class LivingSpaceError extends Error {
    constructor(message: string);
}
/** 区域名必须是理论侧两项（`:356`／`:357`）；实例名（卧室／阳台…）⇒ 真抛（`:359`）。 */
export declare function assertLivingZone(zone: string): void;
/** 生活空间**不得带位置**（`:352`「不细分位置」／`:370`「位置不追踪」）。 */
export declare function assertNoPositionTracking(space: Record<string, unknown>): void;
