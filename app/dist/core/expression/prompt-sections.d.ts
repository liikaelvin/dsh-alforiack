/**
 * core/expression/prompt-sections.ts —— **表达层两段的拼装口**（run R18「把表达层接进回复提示词」）
 *
 * ## 干什么
 * 渲染器两件（`state-matrix.ts:renderMatrix` ＝第一族、`family2.ts:renderFamily2` ＝第二族＋第一族合成）都已经是
 * 纯函数、都**不进产品接线**（各件文件头写着「原型件／不改产品接线」）。本件是**唯一**把它们拼成
 * 「回复提示词里的那两段」的地方：
 *
 * ```
 * 她此刻
 * <第一族整段>
 *
 * 她和他之间
 * <第二族那一句>          ← 静息时这一整块不出现
 * ```
 *
 * 段名逐字取自 `team/spec-expression-final.md` §二（「第一段 · 她此刻」「第二段 · 她和他之间」）。
 * 本件**不产一个字的文案**：句子全部来自渲染器（＝`expression.json`＋两张文案表）。
 *
 * ## 入参出处（谁给、缺了怎么办）
 * ```
 * levels          必填：十维当前值（`s6.levels` ＋ 当轮 `instantSurprise`，由调用方给）
 * restingLevels   必填：十维静息值（`restingOf` 那一份；缺 `emo_relief` 由 `withReliefResting` 按数据件补）
 * prevLevels      可选：上轮十维（缺 ⇒ 渲染器按「首轮」处理，一律涌动版，不许说「还是」）
 * deltas          可选：本轮 Δ；**不给就由 `prevLevels` 现算**（`本轮值 − 上轮值`，即 `_tmp/r14/gen.mjs:prevOf` 的反面）
 * overridden      可选：覆盖标记（`true` ⇒ 该维即使同档也走涌动版）
 * affection       可选：感情五维（＋`aff_longing` 暂缺）。**当前渲染器不读它**——第二族的四项
 *                 （趋近／疏离／接纳／舒缓）在十维里（`emo_*`），感情的六维是它们的**上游**，不是渲染输入。
 *                 本件收下只为在缺口读数里点名它的到场／缺席，不拿它拼字。
 * ```
 *
 * ## 纪律
 * ① **提示词里不出现数字与维度名**：拼好的两段再过一遍 `assertCleanSection`（数字／`emo_`／`d_`／
 *    情绪维中文名／未替换占位 任一命中即抛）——渲染器已保证，这里是接线后的**第二道**断言。
 * ② **静息时第二段不出现**：静息判定只认渲染器（`renderMatrix` 的 `resting`），本件不自己判。
 * ③ 段名固定为「她此刻」「她和他之间」。
 * ④ **抛错不阻断回复**：本件**不 catch**（缺 `restingLevels` ⇒ 渲染器抛）；由调用方 `core/reply.ts`
 *    catch 后把该段留空、把原因记进 `expressionGap` —— 表达层出错不许让人不说话。
 *
 * 纯函数：无 I/O、无时钟、无随机；同输入逐字同输出。
 */
import { type Emotion10Dim } from '../emotion10.js';
import { type AddressFrameRelation } from './address-frame.js';
/** 第一段的段名（`team/spec-expression-final.md` §二逐字）。 */
export declare const FIRST_SECTION_TITLE = "\u5F53\u524D\u611F\u53D7";
/** 第二段的段名（同上）。 */
export declare const SECOND_SECTION_TITLE = "\u5173\u7CFB\u72B6\u6001";
/** 十维取值表（缺维＝没有这一维，不补 0、不补静息值）。 */
export type LevelMap = Readonly<Partial<Record<Emotion10Dim, number>>>;
/** 拼两段要的全部输入（出处见文件头「入参出处」）。 */
export interface ExpressionSectionsInput {
    readonly levels: LevelMap;
    readonly restingLevels: LevelMap;
    readonly prevLevels?: LevelMap;
    readonly deltas?: LevelMap;
    readonly overridden?: Readonly<Partial<Record<Emotion10Dim, boolean>>>;
    /** 感情五维＋`aff_longing`（暂缺）：当前渲染器不读，只作缺口读数（见文件头）。 */
    readonly affection?: Readonly<Partial<Record<string, number>>>;
    /**
     * 〔R22〕**断面里真实存在的维**（入口从断面文件取）。给了 ⇒ 只渲染这些维：
     * `levels` 里多出来的键（典型：动力学占位的 `emo_relief`）**不渲染**，读数里记 `skipped`。
     * 不给 ⇒ 不做过滤（老行为：`levels` 里有就渲染）。
     */
    readonly truthDims?: readonly Emotion10Dim[];
    /**
     * 〔R56〕**称呼的处境**（两栏：`taIsWho`＝档案区「TA是你的什么人」；`iAmWho`＝认知层那条里的词）。
     * 给了 ⇒ 四句描述渲进**第二段「她和他之间」**（不另开段，见 `team/spec-address-frame.md` §三）；
     * 不给 ⇒ 与改前逐字相同（这一段只有第二族那一句）。本件**不产称呼词**：只给处境。
     */
    readonly addressFrame?: AddressFrameRelation;
}
/** 拼装结果。 */
export interface ExpressionSections {
    /** 直接插进回复提示词的那一块（第二段不出现时只有第一段；第一段也没有时是空串）。 */
    readonly text: string;
    /** 第一段正文（不带段名；空串＝没有可说的话）。 */
    readonly first: string;
    /** 第二段正文（不带段名；空串＝这一段不出现）。〔R56〕含「称呼的处境」那四句（不另开段）。 */
    readonly second: string;
    /**
     * 〔所有者 2026-12-05〕**表达建议**（该靠近还是该退开）——它决定怎么说，
     * 不是「她此刻是什么」⇒ 不进状态层，由调用方放到提示词最后、贴着用户这一句。
     */
    readonly advice: string;
    /** 本轮是否静息（渲染器判的；静息时**第二族的句子**为空——〔R56〕处境句例外，照出）。 */
    readonly resting: boolean;
    /** 拼装读数（不进提示词：静息与否、第二族哪些没报、感情到场情况）。 */
    readonly notes: readonly string[];
    /**
     * 〔R22〕**`levels` 里没有这一维**（缺键）的维：一律不渲染，读数里记 `skipped`。
     * 改前 `emo_relief` 被上游按中位数顶成 0.5 ⇒ 这里不缺键 ⇒ 提示词凭空多一句「完全放松了」。
     */
    readonly skipped: readonly Emotion10Dim[];
}
/**
 * **两段里的每一行都过判据**：出现数字／维度 id／情绪维中文名／占位／「／」⇒ **抛**（fail-closed）。
 * 渲染器已保证过一遍；这里是接线后按派单逐条再断言一次（`_tmp/r18/digits.md` 的读数就是这个函数的输出）。
 *
 * 〔R57〕**「／」的例外**：称呼 v3 的候选句**逐字**用「／」作分隔（`他：陈默（姓名）／阿泽（昵称）`，所有者给的原文）。
 * 调用方给 `allowSolidus:true` 时跳过这一条判据（数字／维 id／维名／占位仍然照禁）。
 */
export declare function assertCleanSection(where: string, text: string, options?: {
    readonly allowSolidus?: boolean;
}): string;
/**
 * 拼「她此刻」＋「她和他之间」两段。
 *
 * - 渲染器抛（缺静息值／缺上轮数据以外的任何非法值）⇒ **本件抛**，调用方负责留空＋记 `expressionGap`；
 * - 第一段空（一个可说的维都没有）⇒ 整块空串（不写只有段名的空段）；
 * - 静息 ⇒ 只有第一段（`renderFamily2` 的 `resting` ＋ 空 `family2Text` 两条都成立才不写第二段标题）。
 */
export declare function expressionSectionsOf(input: ExpressionSectionsInput): ExpressionSections;
