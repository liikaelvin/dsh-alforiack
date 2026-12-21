/**
 * core/expression/family2.ts —— **第二族三套措辞（R15）**
 *
 * 出处：`team/spec-expression-family2.md`（所有者逐字定稿）＋ run R15 派单。
 * 原型件：**不改产品接线**（不进 `/turn`、不进 prompt）。
 *
 * ## 所有者裁定（逐字，照抄，不许改措辞）
 * ```
 * 「趋近是感性的，疏离是理性的。依据：心理学上感性属于驱动力，而理性属于抑制。所以这两个维度不打架。」
 * 「（稍微有点，有点，很……）想靠近，（但是）理性告诉你（也许应该，应该，必须）拒绝。（同时出现的时候加上但是）」
 * 「接纳这样：完全不能~，大概不能~，无所谓（静默），大概能~，完全能~，想主动~」
 * 「舒缓这样：极度紧张，有点紧张，有点矜持，（静默），放松，完全放松了」
 * 「重切。」
 * ```
 *
 * ## 四件事（本件逐条落）
 * ```
 * ① 趋近（感性·驱动）／疏离（理性·抑制）是两个维度，可同时高；「但是」只在同时出现时加
 * ② 接纳六级：完全不能接受／大概不能接受／（静默）／大概能接受／完全能接受／想主动接受
 * ③ 舒缓六级：极度紧张／有点紧张／有点矜持／（静默）／放松／完全放松了
 * ④ 第二族用**自己的档**（数据件 `cuts` 的逐维切点），**不沿用第一族九档等宽梯度**；
 *    静息判定只走第一族（`state-matrix.ts:restOf`，沿用 R13／R14）；**静息时第二族一律不报**
 * ```
 *
 * ## 数值与用词一律来自数据件
 * `app/data/expression.json` 的 `cuts`（逐维 8 个切点、样本轮数）与 `family2`（模板、逐档用词、
 * 档→级映射）。**代码里不写死任何一个切点、任何一个措辞**：缺键／形状不对 ⇒ 装载即抛（不回车到默认）。
 * spec 只定了措辞，**没定「九档 → 五个词／六个级」的映射** ⇒ 映射是团队构造·可调，落在数据件里，
 * 逐档写明，要改只改数据件。
 *
 * ## 报不报
 * ```
 * 趋近／疏离  该维档位在数据件里给了词（档2 起）就报；档1 的词是 null ⇒ 不报（这一维没有）
 * 接纳／舒缓  档 → 级（`levelByBand`）；静默级（接纳 3／舒缓 4）的措辞是 null ⇒ 不报
 * 静息        整段只走第一族（`renderMatrix` 的静息支，R14 一字未改），第二族**一句都不出**
 * 第一族没句可报、第二族有句  ⇒ 整段由第二族独占（第一族的「情绪平静」不再占位）
 * ```
 *
 * ## 三处纪律
 * - 「但是」只在**同时出现**时加：单独趋近／单独疏离都不加（新违例①／②的判据见 `family2Violations`）；
 * - 静默级**不输出**任何措辞（新违例③）；
 * - 本件不改 `state-matrix.ts` 的既有判定：它只多认一个可选入参 `silentDims`（缺省行为与 R14 逐字相同）。
 */
import { type Emotion10Dim } from '../emotion10.js';
import type { Band } from './band-table.js';
import { type MatrixInput, type MatrixResult } from './state-matrix.js';
/** 第二族接手的四维（顺序即出句顺序：趋近／疏离 → 接纳 → 舒缓）。 */
export declare const SECOND_FAMILY_DIMS: readonly ["emo_approach", "emo_distance", "emo_acceptance", "emo_relief"];
export type SecondFamilyDim = (typeof SECOND_FAMILY_DIMS)[number];
/** 逐维九档切点（**唯一来路**：数据件 `cuts.dims[*].cuts`）。 */
export declare const F2_CUTS: Readonly<Record<Emotion10Dim, readonly number[]>>;
/** 每维切法（`quantile` ＝真实分位；`temporary-resting-band` ＝临时锚定）。 */
export declare const F2_CUT_METHODS: Readonly<Record<Emotion10Dim, string>>;
/** 落切点时用的样本轮数（报告要写它）。 */
export declare const F2_SAMPLE_ROUNDS: number;
/** 切点是否标注为临时（样本不足／无样本维）。 */
export declare const F2_TEMPORARY: boolean;
/** 整块切法名（`mixed-dim-quantile` 等）。 */
export declare const F2_CUT_METHOD: string;
/** `emo_relief` 的静息锚点（`restingOf` 没给这一维；数据件给，标注了出处）。 */
export declare const F2_RELIEF_RESTING: number;
/** 趋近逐档用词（下标 0–8 ＝ 档1–9；`null` ＝ 这一档不报）。 */
export declare const APPROACH_WORDS: readonly (string | null)[];
/** 疏离逐档用词（同上）。 */
export declare const DISTANCE_WORDS: readonly (string | null)[];
/** 接纳六级措辞（下标 0–5 ＝ 第 1–6 级；`null` ＝ 静默级）。 */
export declare const ACCEPTANCE_WORDS: readonly (string | null)[];
/** 舒缓六级措辞（同上）。 */
export declare const RELIEF_WORDS: readonly (string | null)[];
/** 模板（`{word}`／`{approach}`／`{distance}` 占位）。 */
export declare const F2_TEMPLATES: {
    readonly approach: string;
    readonly distance: string;
    readonly both: string;
};
/**
 * 某维某值 → 第二族的档（1–9，左闭右开，1.00 属档9）。
 * 切点可重复（样本同值并列）：值 ≥ 某切点 ⇒ 取**最高的那个同值切点**之后的档（同 `bandOf` 的走法）。
 */
export declare function cutBandOf(dim: Emotion10Dim, value: number): Band;
/** 趋近某档的措辞（`null` ⇒ 这一档不报）。 */
export declare function approachWordOf(band: Band): string | null;
/** 疏离某档的措辞（`null` ⇒ 这一档不报）。 */
export declare function distanceWordOf(band: Band): string | null;
/** 接纳某档 → 第几级（1–6）。 */
export declare function acceptanceLevelOf(band: Band): number;
/** 舒缓某档 → 第几级（1–6）。 */
export declare function reliefLevelOf(band: Band): number;
/** 接纳某档的措辞（静默级 ⇒ `''`）。 */
export declare function acceptanceSentenceOf(band: Band): string;
/** 舒缓某档的措辞（静默级 ⇒ `''`）。 */
export declare function reliefSentenceOf(band: Band): string;
/** 趋近句（模板来自数据件）。 */
export declare function approachSentenceOf(word: string): string;
/** 静息时关系段的平句（不给它，读者分不清「平静」与「漏渲染」）。 */
export declare const FAMILY2_REST_LINE = "\u4F60\u548C\u4ED6\u4E4B\u95F4\u6CA1\u6709\u8D77\u4F0F\u3002";
/** 疏离句（模板来自数据件；含「理性告诉你」）。 */
export declare function distanceSentenceOf(word: string): string;
/** 同时出现时的合句（模板来自数据件；「但是」只在这一支出现）。 */
export declare function bothSentenceOf(approachSentence: string, distanceSentence: string): string;
/** 第二族的一处输出（读数用；`sentence` 不带句末标点）。 */
export interface Family2Part {
    readonly kind: 'approach' | 'distance' | 'both' | 'acceptance' | 'relief';
    readonly band: Band;
    /** 该处落在第几级（六级那两族才有；趋近／疏离恒 `null`）。 */
    readonly level: number | null;
    /** 该处的措辞（不带句末标点）。 */
    readonly sentence: string;
    /** 该处的维（both 时给两维）。 */
    readonly dims: readonly Emotion10Dim[];
}
/** 渲染结果：第一族（＋舒缓）整段 ＋ 第二族那一句 ＋ 合并后的整段。 */
export interface Family2Result {
    /** 第一族（`renderMatrix`，四维已按 `silentDims` 不出句）。 */
    readonly base: MatrixResult;
    /** 第二族的各处输出（顺序：趋近／疏离 → 接纳 → 舒缓）。 */
    readonly parts: readonly Family2Part[];
    /** 「她此刻」那一列：第一族整段 ＋ 舒缓（放松那条）。 */
    readonly firstText: string;
    /** 合并后的整段（第一族＋舒缓＋第二族；报告与验收读它）。 */
    readonly paragraph: string;
    /** 「她和他之间」那一句（趋近／疏离／接纳；没有就是空串）。 */
    readonly family2Text: string;
    /** 本轮是否静息（静息判定只走第一族）。 */
    readonly resting: boolean;
    /** 第二族没报的逐条理由（读数用，不进文案）。 */
    readonly suppressed: readonly string[];
}
/** 交付方给自己传 `restingLevels` 用：九维来自 `restingOf`，`emo_relief` 由数据件补（缺维即抛在 `renderMatrix`）。 */
export declare function withReliefResting(restingLevels: Readonly<Partial<Record<Emotion10Dim, number>>>): Readonly<Partial<Record<Emotion10Dim, number>>>;
/**
 * 渲染：第一族（`renderMatrix`，四维经 `silentDims` 不出句）＋ 舒缓 →「她此刻」；趋近／疏离／接纳 →「她和他之间」。
 *
 * ```
 * 静息            ⇒ 第一族静息支 ＋ 舒缓；趋近／疏离／接纳不报
 * 非静息、有关系句 ⇒ 第一族＋舒缓 之后接关系那一句
 * 非静息、无关系句 ⇒ 整段 ＝ 第一族＋舒缓
 * ```
 * 纯函数：无随机、无时钟、不写盘；数据件在导入期读一次。
 */
export declare function renderFamily2(input: MatrixInput): Family2Result;
/** 结构化违例（每类都是字符串数组；空＝该类过）。 */
export interface Family2Violations {
    /** **新①** 趋近与疏离同时出现，却没有「，但是理性告诉你」这一支（应 0）。 */
    readonly missingBut: string[];
    /** **新②** 只有一边出现，却带了「但是」（应 0）。 */
    readonly strayBut: string[];
    /** **新③** 接纳／舒缓落在静默级却出了措辞（含"（静默）／无所谓／不报"这类占位）（应 0）。 */
    readonly silentLevel: string[];
}
/** 静默级**不许**出现在输出里的字面（占位符与"无所谓"这类写法都算）。 */
export declare const SILENT_MARKERS: readonly string[];
/** 「但是」的唯一形态（所有者逐字：「（趋近句），但是理性告诉你（疏离句）」）。 */
export declare const BOTH_MARKER = "\uFF0C\u4F46\u662F\u7406\u6027\u544A\u8BC9\u4F60";
/**
 * **只看输出文字**的回判（不读 `parts`；档位从 `base.entries` 的值现算——免得实现改坏分支后自证过去）：
 * ```
 * 新① 段里同时有「想靠近」和「理性告诉你」，却没有「，但是理性告诉你」  ⇒ 违例
 * 新② 段里有「但是」，却不是"两边都在"                                    ⇒ 违例
 * 新③ 接纳／舒缓的档落在静默级，段里却出现了该族的措辞（或"静默／无所谓／不报"占位）⇒ 违例
 * ```
 * 静息时第二族本该整段不出现：若静息却出现任何第二族措辞，也算新①／②／③ 里对应那条（见下）。
 */
export declare function family2Violations(result: Family2Result): Family2Violations;
/** 三个模板里的占位符都在不在（装载期自检的读数出口，报告用）。 */
export declare const F2_TEMPLATE_SLOTS: Readonly<{
    approach: boolean;
    distance: boolean;
    both: boolean;
}>;
/** 报告里要的维名（只用 `DIM_WORDS.label`，本件不另造中文名）。 */
export declare function dimLabelOf(dim: Emotion10Dim): string;
