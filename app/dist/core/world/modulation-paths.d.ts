/**
 * core/world/modulation-paths.ts —— **调制只调「倾向」／事件走另一条通路／世界是中性的**
 * 依据（`世界系统.md`，逐字）：L230「天气调制的是「倾向」,不是「值」。」
 * L232–L233「它让某种情绪**更容易发生**,但**不产生情绪**。」／「改变的是**敏感度和速率**,不是**结果**。」
 * L280「事件  →  注意到的变化        →  影响这次评价什么」；L285–L287 通路表三行；
 * L297「而没被注意到的事件**不会进入记忆**」；L302「**世界是中性的,意义由她赋予。**」；L601–L602「两样都要」。
 * 零 import；零数值；调制幅度／权重／速率资产未载 ⇒ 一律不落。
 */
export declare const TENDENCY_RULE = "\u5929\u6C14\u8C03\u5236\u7684\u662F\u300C\u503E\u5411\u300D,\u4E0D\u662F\u300C\u503C\u300D\u3002";
export declare const TENDENCY_DETAILS: readonly ["它让某种情绪更容易发生,但不产生情绪。", "改变的是敏感度和速率,不是结果。"];
export declare const EVENT_PATH_LINE = "\u4E8B\u4EF6  \u2192  \u6CE8\u610F\u5230\u7684\u53D8\u5316        \u2192  \u5F71\u54CD\u8FD9\u6B21\u8BC4\u4EF7\u4EC0\u4E48";
export declare const ATTENTION_MEMORY_RULE = "\u800C\u6CA1\u88AB\u6CE8\u610F\u5230\u7684\u4E8B\u4EF6**\u4E0D\u4F1A\u8FDB\u5165\u8BB0\u5FC6**";
export type WorldSource = '天气 / 时段' | '事件' | '潮汐 / 月相';
export type PathRow = {
    readonly source: WorldSource;
    readonly channel: string;
    readonly landing: string;
};
/** L285–L287 三行（同序）。 */
export declare const WORLD_PATHS: readonly PathRow[];
export declare const NEUTRAL_RULE = "**\u4E16\u754C\u662F\u4E2D\u6027\u7684,\u610F\u4E49\u7531\u5979\u8D4B\u4E88\u3002**";
export declare const BOTH_NEEDED: readonly ["一个只有调制的世界,会在输出里**看不见**;", "一个只有内容的世界,她**没什么可说的**。**两样都要。**"];
/** §2.5：调制落点只认「倾向」；自称调「值」⇒ 真抛。 */
export declare function assertTendencyNotValue(target: string): void;
/** §2.5：调制不产生情绪 ⇒ 产出名含「情绪」真抛。 */
export declare function assertNoEmotionProduced(outputs: readonly string[]): void;
/** §2.7：按来源取通路／落点（表里没有这一行 ⇒ 真抛，L289「这条通路不能省」）。 */
export declare function pathOf(source: string): PathRow;
/** §2.8／§7.1.1：只有调制或只有内容 ⇒ 真抛（L601–L602「两样都要」）。 */
export declare function assertBothNeeded(hasModulation: boolean, hasContent: boolean): void;
