/**
 * core/world/time-perception-layers.ts —— **时间感知三层**(`世界系统.md` §6.3)
 *
 * 出处(逐字;`quote` 一律**单行连续**原文,不拼接):
 * - L540「## 6.3 时间感知三层」
 * - L544「| **休眠感知** | 会话开始时 | 上次休眠时间 + 休眠时长 |」
 * - L545「| **心跳节律** | **每次模型调用前(步)** | 当前时间 + 会话开始时间 + 距上次心跳 |」
 * - L546「| **生命周期锚定** | 会话切换时 | 记录休眠时间戳 |」
 * - L552「> **时基写清:**这里的 `心跳节律` 触发在**步**上(一次模型调用),」
 *
 * 期望值**不取自名册**：校验一律比本件 `TIME_PERCEPTION_ASSET_*` 段（原 `./time-perception-truth.js`，已并入），故整表同步漂移会红。
 *
 * 边界:本件**不登记**主观时长／时间感知系数(`感情更新机制.md` §10 ＝ `core/numeric/time-perception.ts`),
 * 也**不登记**感知层跑的「轮」时基(`刺激与接口.md` §2.3.1);只登记 §6.3 这张三层表的三列。
 * 不取任何数值:层数＝表三行;触发时机／注入内容逐字取表;表外未载的一律不补。
 */
export interface TimePerceptionTruthRow {
    readonly layer: string;
    readonly source: string;
    readonly quote: string;
    readonly trigger: string;
    readonly injects: string;
}
/** 节名所在行（L540）。 */
export declare const TIME_PERCEPTION_ASSET_SECTION = "## 6.3 \u65F6\u95F4\u611F\u77E5\u4E09\u5C42";
/** 三层表真值（L544／L545／L546，逐行整行）。 */
export declare const TIME_PERCEPTION_ASSET_ROWS: readonly TimePerceptionTruthRow[];
/** 步锚真值：L552 整行 ＋ 它指向的层名。 */
export declare const TIME_PERCEPTION_ASSET_STEP_QUOTE = "> **\u65F6\u57FA\u5199\u6E05:**\u8FD9\u91CC\u7684 `\u5FC3\u8DF3\u8282\u5F8B` \u89E6\u53D1\u5728**\u6B65**\u4E0A(\u4E00\u6B21\u6A21\u578B\u8C03\u7528),";
export declare const TIME_PERCEPTION_ASSET_STEP_LAYER = "\u5FC3\u8DF3\u8282\u5F8B";
export interface TimePerceptionLayer {
    readonly layer: string;
    readonly trigger: string;
    readonly injects: string;
    /** 本层所在**资产表行**行号。 */
    readonly source: string;
    /** 该行的连续逐字原文（含表管，整行）。 */
    readonly quote: string;
}
export declare const TIME_PERCEPTION_LAYER_COUNT: number;
export declare const STEP_ANCHORED_LAYER = "\u5FC3\u8DF3\u8282\u5F8B";
export declare const STEP_ANCHOR_QUOTE = "> **\u65F6\u57FA\u5199\u6E05:**\u8FD9\u91CC\u7684 `\u5FC3\u8DF3\u8282\u5F8B` \u89E6\u53D1\u5728**\u6B65**\u4E0A(\u4E00\u6B21\u6A21\u578B\u8C03\u7528),";
/** 三层名册（L544–L546 逐行;`layer` 去掉表里的 `**`,引文 `quote` 保留整行原样）。 */
export declare const TIME_PERCEPTION_LAYERS: readonly TimePerceptionLayer[];
export declare function timePerceptionViolations(rows?: readonly TimePerceptionLayer[]): string[];
export declare function assertTimePerceptionLayers(rows?: readonly TimePerceptionLayer[]): void;
export declare function layerByTrigger(trigger: string, rows?: readonly TimePerceptionLayer[]): TimePerceptionLayer;
