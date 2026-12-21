/**
 * 「未见211·世界（第五组）」C 条：§4.2 外景**四类**、可见但不可达。
 *
 * 出处（逐字，`世界系统.md` §4.2 L372–L390）：
 * - `:372`「## 4.2 外景:可见但不可达」
 * - `:376`「| 远景 | 远处地形(**具体见下方示例**) |」
 * - `:377`「| 水面 | 潮汐、波浪、反光(**具体见下方示例**) |」
 * - `:378`「| 天空 | 昼夜、月亮、星星、云层 |」
 * - `:379`「| 开阔地面 | 住所下方延伸至水边的开阔地面 |」
 * - `:381`「> 【示例】以下属于某个具体角色的实例,不是理论的一部分。」
 * - `:390`「**外景是纯环境。** 它不呼应她的情绪——**呼应发生在感知层,而不是在世界里。**」
 *
 * 本件只落**景观名单与「纯环境」禁令**：零 import、零数值、零写路径；
 * `:385–388` 的【示例】（山／海／沙滩…）**不是理论的一部分** ⇒ 一律**不落**。
 */
/** 外景四类（`:376–379` 第一列，**逐字同序**）。 */
export declare const OUTDOOR_KINDS: readonly ["远景", "水面", "天空", "开阔地面"];
/** 景观名（字面量联合，防 `string` 宽化）。 */
export type OutdoorKind = (typeof OUTDOOR_KINDS)[number];
/** 四类（`:376–379` 表格恰四行）。 */
export declare const OUTDOOR_KIND_COUNT: 4;
/** 纯环境 ＋ 呼应归感知层（`:390` 逐字）。 */
export declare const PURE_ENVIRONMENT_RULE = "\u5916\u666F\u662F\u7EAF\u73AF\u5883\u3002\u5B83\u4E0D\u547C\u5E94\u5979\u7684\u60C5\u7EEA\u2014\u2014\u547C\u5E94\u53D1\u751F\u5728\u611F\u77E5\u5C42,\u800C\u4E0D\u662F\u5728\u4E16\u754C\u91CC\u3002";
/** 实例与理论的界线（`:381` 逐字）＝实例名不得入册。 */
export declare const OUTDOOR_EXAMPLE_DISCLAIMER = "\u3010\u793A\u4F8B\u3011\u4EE5\u4E0B\u5C5E\u4E8E\u67D0\u4E2A\u5177\u4F53\u89D2\u8272\u7684\u5B9E\u4F8B,\u4E0D\u662F\u7406\u8BBA\u7684\u4E00\u90E8\u5206\u3002";
/** 归属校验的唯一失败通道（消息即原因）。 */
export declare class OutdoorsError extends Error {
    constructor(message: string);
}
/** 景观名必须是四类之一（`:376–379`）；实例名（山／海／沙滩…）⇒ 真抛（`:381`）。 */
export declare function assertOutdoorKind(kind: string): void;
/** 外景是**纯环境**：出现情绪呼应字段 ⇒ 真抛（`:390`「呼应发生在感知层,而不是在世界里」）。 */
export declare function assertPureEnvironment(fields: Record<string, unknown>): void;
