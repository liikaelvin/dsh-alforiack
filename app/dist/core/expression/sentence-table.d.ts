/**
 * core/expression/sentence-table.ts —— **表达层 十维 × 9 档 × 两版文案表（R09 完整情绪名 ＋「还是」版）**
 *
 * 出处：run R09 派单「情绪名用完整常用词 ＋ 稳定"还是"版 ＋ 合成句真合成」＋
 * 文档 `team/spec-expression-matrix.md` §九（本节由 `_tmp/r09/gen.mjs` 从本件常量直接生成，逐字同源）。
 *
 * ## 范围（如实登记）
 * - **持续九维**（喜／悲／怒／怕／厌／接纳／舒缓／趋近／疏离）：9 档 × **涌动版／稳定版** ＝ 162 句；
 * - **瞬时维惊讶** `emo_surprise`：只一版（瞬时维没有"涌"与"稳"之分），9 句；
 * - 合计 **171 句**。旧（R07／R08）句子**一律作废**，本件不含旧句。
 *
 * ## 情绪名白名单（所有者定稿；只有这些词可以当 `xx`）
 * ```
 * 高兴 ／ 难过 ／ 生气 ／ 害怕 ／ 厌烦 ／ 放松 ／ 接纳 ／ 想凑近 ／ 想退开 ／ 惊讶
 * ```
 * 不许用「气」「怕」「烦」「闷」这类单字或残词。`EMOTION_NAME_WHITELIST` 是本表的唯一来源，
 * `DIM_WORDS[dim].name` **必须**在其中（`validateSentenceTable()` 逐句机器检查，不在白名单 ⇒ 报违例）。
 *
 * ## 强度梯度（六档固定词 ＋ 档1「没有」；唯一映射，不许自创）
 * ```
 * 档1  没有        档2  稍微有点     档3  有点        档4  有点＋"了"
 * 档5  ××了（强度由"了"承担）        档6  很           档7  很（＋一句处境）
 * 档8  非常        档9  极度
 * ```
 *
 * ## 两版措辞（唯一映射；稳定版**不是**另写一套）
 * ```
 * 涌动版（这一轮变了）  梯度词 ＋ 情绪名       档5 ＝「生气了」「高兴了」「难过了」「害怕了」
 * 稳定版（还是这一档）  「还是」＋ 涌动版去掉"了"
 *                      档5 ＝「还是生气」   档4 ＝「还是有点高兴」   档9 ＝「还是极度生气」
 *                      档1 ＝「还是没有高兴」（=「还是」＋涌动版去掉了）
 * ```
 * 两版**由同一模板生成**（`surgeSentenceOf` → `stableSentenceOf` 去"了"加"还是"），
 * 结构上不可能不同步；`validateSentenceTable()` 再逐句回判"稳定版＝还是＋涌动版去掉了"。
 *
 * ## 档1（所有者 R19 裁定：严格照梯度，不加字、不开特例）
 * 涌动版「没有＋情绪名。」（「没有高兴。」），稳定版「还是没有＋情绪名。」（「还是没有高兴。」）；
 * 各维一律同等处理，不给任何一维开特例。
 *
 * ## 三处不许出现的写法（`validateSentenceTable()` 机器判）
 * ① 表外强度词：「非常大／得很／压不住／忍不住／一点都不／一点都没／挺／还算／没什么／没了」；
 * ② 禁词「平／松／亮／沉」（**白名单名内部的字不算**：「放松」是所有者指定的情绪名，
 *    判禁词时先把白名单名整词剥掉再看剩下的字，否则会把"放松"当违例）；
 * ③ 比喻词「像／仿佛／好比／如同／宛如／似的」。
 *
 * ## R10 增补：合成句的短语（`synthPhraseOf`）
 * 合成句不再只取情绪名（R09 的「又生气又高兴」把强度丢了），改成**强度词＋情绪名**：
 * 「又非常生气，又有点高兴」。两边的强度词都从本表的 `BAND_HEAD` 取，**不另写一套**；
 * 该短语只用于档 ≥ 6（合成门），且不带处境。
 *
 * ## 纪律
 * 提示词里不出现数字、不出现维度名：`dim` 只在本件的键上（供代码读），**不进任何一句文案**。
 */
import type { Emotion10Dim } from '../emotion10.js';
import type { Band } from './band-table.js';
/** 维的价性（排序并列时的"负面优先"与合成的"一正一负"都读它）。 */
export type Valence10 = 'positive' | 'negative' | 'neutral';
/**
 * **情绪名白名单**（所有者定稿，逐字；只有这些词可以当 `xx`）。
 * 单字／残词（气／怕／烦／闷／嫌／舒坦／绷着／开心／伤心／吃惊…）**不在**白名单内。
 */
export declare const EMOTION_NAME_WHITELIST: readonly string[];
/** 白名单情绪名的字面类型（编译期就能挡住表外词）。 */
export type EmotionName = (typeof EMOTION_NAME_WHITELIST)[number];
/** 十维的读法（`label` 只给报告／断言用，**不进文案**）。 */
export interface DimWords {
    /** 报告里用的中文维名（如「喜」）。 */
    readonly label: string;
    /** 该维的白名单情绪名（**必须是 `EMOTION_NAME_WHITELIST` 里的一个**）。 */
    readonly name: EmotionName;
    readonly valence: Valence10;
    /** 档7 的处境句（一句，不写解释）。 */
    readonly clause: string;
    /** 接纳维：档6–8 写「很能接纳／非常能接纳」（"能"是情态助词，R08 起的豁免，逐句列在报告里）。 */
    readonly canAccept?: boolean;
    /** 接纳维：档2–3 写「稍微有点接纳不了／有点接纳不了」（正维低档用"缺"的写法）。 */
    readonly cannot?: boolean;
}
/** 十维读法表。顺序照 `core/emotion10.ts` 的 `EMOTION10`。 */
export declare const DIM_WORDS: Readonly<Record<Emotion10Dim, DimWords>>;
/**
 * 强度词（九档 → 前置词，**唯一映射**；`team/spec-expression-matrix.md` §九.1）。
 * 档5 没有前置词：强度由句末"了"承担。
 */
export declare const INTENSITY_WORDS: Readonly<Record<Band, readonly string[]>>;
/** 持续维（九维；惊讶是瞬时维，单列）。 */
export type Persistent10Dim = Exclude<Emotion10Dim, 'emo_surprise'>;
/** 一维的两版：下标 0–8 对应档 1–9。 */
export interface DimSentences {
    /** 稳定版 =「还是」＋涌动版去掉"了"（这一维一直在这个档）。 */
    readonly stable: readonly string[];
    /** 涌动版 = 梯度词＋情绪名（这一轮刚到这个档）。 */
    readonly surge: readonly string[];
}
/**
 * 持续九维 × 9 档 × 两版（模板生成，改模板即两版同步）。
 *
 * 〔涌动版」梯度词＋情绪名；〔稳定版」＝「还是」＋涌动版去掉了。
 */
export declare const SENTENCE_TABLE: Readonly<Record<Persistent10Dim, DimSentences>>;
/**
 * **瞬时维惊讶**（9 档，只一版）。
 * 派单：「surprise 是瞬时维，不参与稳定/涌动两版。」⇒ 走涌动版模板，**不加「还是」**。
 */
export declare const SURPRISE_SENTENCES: readonly string[];
/** 表规模（报告与断言都读它，免得"+1 句"这种错漏进报告）。 */
export declare const TABLE_SIZE: Readonly<{
    /** 持续维数（9）。 */
    dims: 9;
    /** 档数（9）。 */
    bands: 9;
    /** 瞬时维数（1）。 */
    instantDims: 1;
    /** 持续维句数 ＝ 9×9×2 ＝ 162。 */
    persistentSentences: number;
    /** 瞬时维句数 ＝ 1×9 ＝ 9。 */
    instantSentences: 9;
    /** 总句数 ＝ 171。 */
    total: number;
}>;
/** 该维的白名单情绪名（合成句用它拼"又…又…"，**不取整句**）。 */
export declare function emotionNameOf(dim: Emotion10Dim): EmotionName;
/**
 * **合成句里一维的短语：强度词 ＋（能）＋ 情绪名**（R10 起，合成句必须带强度）。
 *
 * ```
 * 档6／7 很生气    档8 非常生气    档9 极度生气     （接纳档6–8 照旧带「能」：很能接纳／非常能接纳）
 * ```
 * - 只接受**档 ≥ 6**（合成门 `SYNTH_MIN_BAND`）：档 < 6 抛错（合成句必须带强度）；
 * - 不带该维的**处境**（档7 的「压着／人往后收着」不进合成句——一句里塞两个处境就不是一句话了）。
 */
export declare function synthPhraseOf(dim: Emotion10Dim, band: Band): string;
/** 六个固定强度词（档1「没有」＋档2–4／档6–9 的前置词；判"合成句缺强度"时用它登记，**不含档5 的"了"**）。 */
export declare const SYNTH_INTENSITY_WORDS: readonly string[];
/** 取某持续维某档某版的一句（越界抛错，不返回空串）。 */
export declare function persistentSentence(dim: Persistent10Dim, band: Band, mode: 'stable' | 'surge'): string;
/** 取惊讶某档的一句。 */
export declare function surpriseSentence(band: Band): string;
/** 表外强度词（不许当强度词）。 */
export declare const EXTRA_INTENSITY_WORDS: readonly string[];
/** 禁词（比喻式的"平／松／亮／沉"；白名单名内部的字先剥掉再判）。 */
export declare const BANNED_WORDS: readonly string[];
/** 比喻词。 */
export declare const METAPHOR_WORDS: readonly string[];
/** 残词／单字情绪名（R08 及更早用过、R09 起一律不许）。 */
export declare const RESIDUAL_NAME_WORDS: readonly string[];
/** 一条违例（空数组 ＝ 全表过）。 */
export interface TableViolation {
    readonly dim: Emotion10Dim;
    readonly band: Band;
    readonly mode: 'stable' | 'surge' | 'instant';
    readonly text: string;
    readonly why: string;
}
/**
 * 逐句回判全表（171 句）：情绪名白名单／表外强度词／禁词／比喻词／两版映射。
 * 返回空数组 ＝ 无违例。**不许把"没查"当"查过了"**：这里是唯一判据，报告只抄它的计数。
 */
export declare function validateSentenceTable(): TableViolation[];
