/**
 * core/expression/translate.ts —— **把情绪读数翻译成一段连贯的话**
 *
 * ## 为什么要有这一层（所有者 2026-12-05）
 * 「描写情绪的时候想想：什么时候侧重情绪有哪些，什么时候侧重情绪有多强烈。
 *   选择性的渲染，能更有效地翻译。用语言把那些信息描述出来的同时**不漏又不多嘴**。」
 *
 * 旧的渲染是「每个维度各出一句，再拼起来」：
 * ```
 * 极度害怕，极度难过，厌烦了。
 * 没有生气，有点高兴。极度紧张。
 * ```
 * —— 逐维拼接会同时犯两个错：**漏**（低档的维不报，信息丢了）与**多嘴**
 * （同一组的维各占一句、强度词重复、缺席句占位）。
 *
 * 本层把「组句」从「逐维」改成「按组组织」：
 * 1. **显著项全收**（离静息超过阈值的维，一个不丢）——「不漏」；
 * 2. **按组归类**（心境正向／心境负向／关系倾向／关系态度）——同组不重复说第二遍；
 * 3. **主次分明**：主导项带强度词，同组其余用「也有点…」轻描，不占句位；
 * 4. **矛盾用转折**：正负两组都显著时，主导在前、另一组用「但…也」；
 * 5. **缺席句只在解释矛盾时出现**（「一点难过的意思都没有」），否则不写。
 *
 * 纪律：纯函数；不读时钟／文件；入参不动；缺输入即抛（不猜、不补）。
 */
import type { Emotion10Dim } from '../emotion10.js';
/** 一句的素材：某维的现成句子与它的离静息距离（`restDistance` 由渲染器算好）。 */
export interface TranslateItem {
    readonly dim: Emotion10Dim;
    /** 已算好的句子（含强度词，可能带「没有…」的缺席形）。 */
    readonly sentence: string;
    /** 离静息的距离（越大越显著）。 */
    readonly restDistance: number;
    /** 档位（1–9；冲击判定要高档才有意义）。 */
    readonly band: number;
    /** 与上一轮的变化量（缺 ⇒ 只说明这一维没有上轮数据）。 */
    readonly delta: number | null;
}
/**
 * 〔所有者 2026-12-05〕**情绪状态**——渲染的辅助判据（不是新的数据字段，只在这里用来决定「侧重什么」）。
 *
 * - `resting`：静息（角色底色）——几乎不报，一句「很平静」；
 * - `calm`：平静（日常对话多半在这里）——侧重**有哪些**（种类），强度平缓；
 * - `excited`：激发（有事引起注意）——侧重**多强烈**（主导项带强度，次要不多说）；
 * - `impact`：冲击（变化量相对阈值确认；覆盖性、时间短）——强调**突变**。
 */
export type EmotionState = 'resting' | 'calm' | 'excited' | 'impact';
/** 冲击阈值：沿用渲染器的 `IMPACT_THRESHOLD` 口径（变化量超过它就算冲击）。 */
export declare const IMPACT_DELTA = 0.15;
/** 判定本轮情绪状态（纯函数；静止不静息由调用方给，因为静息判据在渲染器里）。 */
export declare function emotionStateOf(items: readonly TranslateItem[], resting: boolean): EmotionState;
/** 剥强度词，得到裸词（用于「也有点…」）：`极度害怕` → `害怕`；`没有难过` → 缺席（返回 null）。 */
export declare function bareWordOf(sentence: string): string | null;
/** 一段话的素材（分组后）。 */
export interface TranslateGroups {
    readonly pos: readonly TranslateItem[];
    readonly neg: readonly TranslateItem[];
    readonly approach: readonly TranslateItem[];
    readonly distance: readonly TranslateItem[];
    readonly acceptance: readonly TranslateItem[];
}
/** 按组归类（组内按显著度降序；空组是空数组）。 */
export declare function groupItems(items: readonly TranslateItem[]): TranslateGroups;
/**
 * **翻译成一段话**（主入口）。
 *
 * 输出规则（逐条可测）：
 * - 心境两组：只有一组 ⇒ 一句；两组都有 ⇒ 主导在前，另一组用「但…」；
 * - 关系：倾向（趋近／疏离）与态度（接纳度）合成一段（两句以内）；
 * - 全空 ⇒ 空串（调用方决定要不要写平句）。
 */
export interface TranslatedSections {
    /** 心境（**状态**）：「你很害怕，但也很高兴。」 */
    readonly mood: string;
    /** 关系状态（**状态**）：接不接受眼前的相处。 */
    readonly relationState: string;
    /** 关系建议（**表达建议**）：该靠近还是该退开——它决定怎么说，不是她此刻是什么。 */
    readonly relationAdvice: string;
}
export declare function translateEmotions(items: readonly TranslateItem[], state?: EmotionState): TranslatedSections;
