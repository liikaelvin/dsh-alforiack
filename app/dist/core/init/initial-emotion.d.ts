/** 情绪十维的 id 前缀（`core/id-authority.ts`：情绪层 10 项 id 一律 `emo_` ＋ 英文维名）。 */
export declare const INITIAL_EMOTION_PREFIX = "emo_";
/** 初始情绪的产出：有值维（区间表顺序）／待定维（不填数）／缺项说明（逐条进断面 `gaps`）。 */
export interface InitialEmotion {
    readonly emotion: Readonly<Record<string, number>>;
    readonly pending: readonly string[];
    readonly gaps: readonly string[];
}
/** 情绪十维 id：**十维清单以 `core/emotion10.ts:EMOTION10` 为唯一事实源**（〔R44·G2〕根因修正）。
 *  改前从 `PARAM_RANGE_BANDS` 按 `emo_` 前缀取 ⇒ 该表只有九行（`emo_relief` 无区间桶，index 17 缺）⇒ 初始情绪少一维；
 *  而跨模块的十维口径本来就有两处声明（`core/proactive-rate.ts`〔H320〕按 `EMOTION10` 收面、
 *  `adapters/init-profile.ts:restingDimList()` ＝九维＋`emo_relief`）⇒ 本件与它们对齐，不另立第三份清单。 */
export declare function initialEmotionIds(): readonly string[];
/**
 * 确认时算初始情绪：逐维 `clamp(preset 值, [low, high])`。
 * - 待定项（`pending` 里点名）⇒ **不填数**，只记名（不以 0／0.5 冒充）；
 * - `preset` 缺该项或不是有限数值 ⇒ 同样**不代拟**，只记 `gaps`；
 * - 区间缺失的维（区间表无该行）⇒ 不填数（十维 id 本就取自区间表，正常不会走到）。
 *
 * 〔R44·G2〕**本函数只产「预设值派生」的那几维**：它的入参 `values`＝`presetOf(bits).values`，里面**没有** `emo_relief`
 * （该维不是轴直取项、也不是式子项）⇒ 第十维的值不从这里出，而出 `core/init/snapshot-emotion.ts:restingTenOf`
 * （端点表 baseFallback）。所以「确认」回执里的 `emotionDims` 比断面 `character.emotion` 少一维（断面＝本函数几维＋`emo_relief`），
 * 这是口径不是漏算；断面那一份以 `emotionInitOfBits(bits)` 为准。
 */
export declare function initialEmotion(values: Readonly<Record<string, number | string>>, pending: readonly string[]): InitialEmotion;
