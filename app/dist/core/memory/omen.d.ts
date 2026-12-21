/**
 * core/memory/omen.ts —— 〔H316〕**征兆检测（纯函数，零 I/O）**
 *
 * ## 口径
 * `team/spec-creed-induction.md` §一「信念立起来之前通常是有征兆的」／§三 三种征兆：
 * ```
 * ① 情绪冲击    本轮某维 |push| ≥ impactTheta（与心云工具的 θ 同源：0.9）
 * ② 表态式话语  该段摘要或原文命中 PROMISE 表（沿用事件层的表，值 import 不复制）或表态词表
 * ③ 对方强情绪  对方那一轮的推动量或情绪水平 ≥ otherHighTheta
 * ```
 * 三种**任一命中即算**；同时命中时按 ①＞②＞③ 取第一个（＝规格表里的行序），只回一条 Omen。
 *
 * ## 输入形状（与简报逐项对应）
 * ```
 * detectOmen({ peg, entries, pushes, promiseHits, config, segmentId? }) ⇒ Omen | null
 * ```
 * - `entries`：该桩下的段落（每段带 `segmentId`／`summary`／逐句原文／`at`）。★ 一段都没有 ⇒ `null`（没有可判的段落，
 *   不是「没有征兆」的结论——读数里 `why` 不编）。
 * - `pushes`：**这一轮的推动量集合**，三格：`self`（自己，逐维）／`other`（对方，逐维）／`otherLevels`（对方情绪水平）。
 *   为什么不写成一张扁平 `Record<string, number>`：①与③都要判「是谁的推动量」，扁平表里两边同维会撞键
 *   ⇒ 必须分格，否则③用的就是自己的数（那种实现会在自检 A2 被抓）。
 * - `promiseHits`：调用方**已经**判为承诺的原文片段（事件层 `PROMISE` 的命中，如「答应了」「明天」）。
 *   给了就一起算命中；没给就用 `config.promiseTable` 自己扫。两种来源都只当作「有没有命中」用。
 * - `config`：全部阈值与词表（`app/data/omen.json`，装载口在 `adapters/creed-config.ts`）。缺项／非法一律抛（不兜底）。
 * - `segmentId`：要判的是哪一段；缺省＝`at` 最大的那一段（本轮新落的段）。
 *
 * ## 判定细节（可核）
 * - 「原文」只扫**每句前 `sentenceMaxChars` 字**（句长上限，见数据件）：长句尾部偶然出现的「会」「想」不算表态。
 * - 「摘要」不打窗口（摘要本身 ≤30 字，见 `app/data/topic-store-schema.json:params.summaryMaxChars`）。
 * - 表态先扫摘要再扫原文；同一条目里第一个命中即为 `why` 的依据，句序号用**原文句号**（1 起）。
 * - ②扫的条目顺序＝`at` 升序的**倒序**（新的先看）：征兆取最近的一次表态。
 *
 * ## 纪律
 * - 纯函数：不读文件／环境／时钟／随机；入参不动，返回冻结新对象。
 * - 不兜底：`config` 缺阈值、词表不是数组、`pushes` 里有非有限数 ⇒ 抛并点名。
 * - 不解释语义：只回「哪一维／哪一句命中／命中哪个词」。征兆之后要不要立信念，是 `creed-recommend.ts` 的事。
 */
/** 三种征兆（规格 §五 `omen.kind` 的三个取值，逐字）。 */
export declare const OMEN_KINDS: readonly ["情绪冲击", "表态", "对方强情绪"];
export type OmenKind = (typeof OMEN_KINDS)[number];
/** 一段的原文句（`no`＝段内句号，1 起，与 `TidyPegEntry.sentences` 同一口径）。 */
export interface OmenSentence {
    readonly no: number;
    readonly text: string;
}
/** 该桩下的一段（供判征兆；`summary` 与句号口径同 `topic-agent.ts:TidyPegEntry`）。 */
export interface OmenEntry {
    readonly segmentId: string;
    readonly summary: string;
    readonly sentences: readonly OmenSentence[];
    readonly at: number;
}
/** 这一轮的推动量集合（三格，见文件头「为什么不写扁平表」）。 */
export interface OmenPushSet {
    /** 自己：逐维推动量（键＝情绪维 id，如 `emo_surprise`）。 */
    readonly self: Readonly<Record<string, number>>;
    /** 对方：逐维推动量（缺＝没有这一项读数，不按 0 顶）。 */
    readonly other?: Readonly<Record<string, number>>;
    /** 对方：逐维情绪水平（缺＝没有这一项读数）。 */
    readonly otherLevels?: Readonly<Record<string, number>>;
}
/** 表态词表（承诺沿用 `PROMISE` 表；这里只放表白与划界两张）。 */
export interface OmenStatementWords {
    readonly declaration: readonly string[];
    readonly boundary: readonly string[];
}
/** 征兆判据的全部参数（`app/data/omen.json` 的 params 段）。 */
export interface OmenConfig {
    readonly impactTheta: number;
    readonly otherHighTheta: number;
    /** `PROMISE` 表的**正则源串**（由适配层从 `subconscious/event-points.ts:EVENT_EDGE_TABLES.PROMISE` 取，不复制）。 */
    readonly promiseTable: string;
    readonly statementWords: OmenStatementWords;
    /** 原文判定窗口：只扫每句前这么多字。 */
    readonly sentenceMaxChars: number;
}
/** 一次征兆（规格 §五 `omen` 段；`why` 是一句话理由）。 */
export interface Omen {
    readonly kind: OmenKind;
    readonly peg: string;
    readonly segmentId: string;
    /** 征兆时刻（epoch 毫秒；＝那一段的 `at`）。 */
    readonly at: number;
    /** 一句话：哪一维推了多少／哪一句命中哪个词。 */
    readonly why: string;
}
/** `detectOmen` 的入参。 */
export interface DetectOmenInput {
    readonly peg: string;
    readonly entries: readonly OmenEntry[];
    readonly pushes: OmenPushSet;
    readonly promiseHits?: readonly string[];
    readonly config: OmenConfig;
    /** 要判哪一段；缺省＝`at` 最大的一段。 */
    readonly segmentId?: string;
}
/**
 * **判征兆**（纯函数）。三种任一命中 ⇒ 一条 `Omen`；一条都没有 ⇒ `null`（＝这一段没有「事情要发生了」的信号）。
 *
 * @throws 入参形状不对／config 缺项／`pushes` 里有非有限数 —— 一律点名抛，不兜底。
 */
export declare function detectOmen(input: DetectOmenInput): Omen | null;
