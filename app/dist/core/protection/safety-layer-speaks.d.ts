/**
 * core/protection/safety-layer-speaks.ts —— **安全层开口**：平时只拦，不出声
 *
 * ## 逐字依据（行号本机实测，`grep -n` 可复核）
 * - `世界系统.md` **L906**「**平时只拦,不出声。它只在「必须让人面对」时开口**——」
 * - `世界系统.md` **L907**「即[三部分架构](三部分架构.md) 8.3 的**飞升确认仪式**,以及这里的**触犯提示**。」
 * - `team/spec-stage8.md` **L98**「……（飞升确认仪式／触犯提示；**它不是角色**）」
 *
 * ## 本件只落结构（不新取值、不加写入口）
 * ① **平时不出声**是常态，**开口只发生在「必须让人面对」时**；
 * ② 开口场合＝**闭集恰 2**（飞升确认仪式／触犯提示）——条数**取自 L907 那两条**，非自定；
 * ③ 表外场合 ⇒ **`未载` 且不算开口**（不默认开口、不猜）；
 * ④ 判定类型里**没有「一直开口」这一态**；
 * ⑤ 性质：它**不是角色**（L98）——`NOT_A_CHARACTER`。
 *
 * ⚠️ 本件**不产出**任何提示文案（文案各有其件：拒绝提示在 `refusal-visibility.ts`），也不写盘。
 */
/** **平时不出声**（L906）。⚠️ 权威登记位＝`core/world/miss-world18.ts`（`SAFETY_LAYER_SILENT_UNLESS_FACED_RULE`）；
 *  本件**只引用、不另写值**（一数据一登记）。 */
export declare const QUIET_RULE = "\u5E73\u65F6\u53EA\u62E6,\u4E0D\u51FA\u58F0\u3002";
/** 开口的唯一条件（L906 逐字片段「只在「**必须让人面对**」时开口」）。 */
export declare const SPEAKS_WHEN = "\u5FC5\u987B\u8BA9\u4EBA\u9762\u5BF9";
/** 性质：安全层**不是角色**（`team/spec-stage8.md` L98 逐字片段）。 */
export declare const NOT_A_CHARACTER = "\u5B83\u4E0D\u662F\u89D2\u8272";
/** 场合①（L907 逐字）。 */
export declare const OCCASION_ASCENSION = "\u98DE\u5347\u786E\u8BA4\u4EEA\u5F0F";
/** 场合②（L907 逐字）。 */
export declare const OCCASION_VIOLATION = "\u89E6\u72AF\u63D0\u793A";
/** 开口场合闭集（**恰 2**；两条均逐字取自 L907）。 */
export declare const OPENING_OCCASIONS: readonly ["飞升确认仪式", "触犯提示"];
/** 闭集之外（**恒空**：没有第三个已载场合）。 */
export declare const OTHER_OPENING_OCCASIONS: readonly string[];
export type OpeningOccasion = (typeof OPENING_OCCASIONS)[number];
/** 判定结果：**没有「一直开口」这一态**；表外只能落在 `未载`。 */
export type SafetySpeaksVerdict = '开口' | '未载';
export interface SpeaksDecision {
    /** 是否开口（表外恒 `false`）。 */
    readonly speaks: boolean;
    readonly verdict: SafetySpeaksVerdict;
    readonly reason: string;
}
/**
 * 这个场合**会不会让安全层开口**。
 * - 在册两场合 ⇒ `开口`；
 * - 表外 ⇒ `未载`（**不默认开口**；`世界系统.md` L906「平时只拦,不出声」）。
 */
export declare function judgeSafetyLayerSpeaks(occasion: string): SpeaksDecision;
