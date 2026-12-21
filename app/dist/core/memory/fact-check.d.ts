/** 数据件路径（相对 cwd；与 `core/memory/growth.ts` 同口径）。 */
export declare const FACT_CHECK_DATA_FILE = "app/data/fact-check.json";
/** 词性表（键＝词形，值＝jieba 词性标签；由调用方注入）。 */
export type PosTable = ReadonlyMap<string, string>;
/** 一组同义时间词（互相可以替换，不构成事实不符）。 */
export interface TimeSynonymGroup {
    readonly id: string;
    readonly members: readonly string[];
    /** 这组为什么算同义（登记依据；不写依据的组不许进数据件）。 */
    readonly basis: string;
}
/** 事实校验的数据件形状（`app/data/fact-check.json`）。 */
export interface FactCheckData {
    readonly timeSynonyms: readonly TimeSynonymGroup[];
    readonly measureUnits: readonly string[];
    /** 单位只当钟点用的（「十一点」是时间；单个「一点」是「少许」，不算数字事实）。 */
    readonly timeOnlyUnits: readonly string[];
    readonly genericObjects: readonly string[];
    readonly namePosPrefixes: readonly string[];
    /** 词性表**误标**成专名的形（如 jieba 把「天亮」标 nr）⇒ 判不了，放行。 */
    readonly nameExempt: readonly string[];
    readonly objectSkipPos: readonly string[];
    readonly verbPosPrefix: string;
    readonly nounPosPrefix: string;
    readonly numeralPosPrefix: string;
    /** 数词归一表：单字归一（廿＝20／卅＝30／俩＝2／仨＝3），代码里的十百千万之外只在这里登记。 */
    readonly numeralNorm: Readonly<Record<string, number>>;
    /** 序数前缀（「第一天」「第三句」不进数字这一判）。 */
    readonly ordinalPrefixes: readonly string[];
    /** 量词搭配的泛指单位（「一声」「两句」「一会儿」；只对数值 ≤2 生效，「三句」仍按数字查）。 */
    readonly genericQuantifierUnits: readonly string[];
    /** 抽象时间词（「那时候」「后来」「当时」不进时间这一判）。 */
    readonly abstractTimeWords: readonly string[];
}
/** 读数据件（形状不符即抛；不补键、不补默认值）。`file` 显式给了就按它读（离线对照用）。 */
export declare function loadFactCheckData(file?: string): FactCheckData;
/** 事实类别（`offenders` 只会是前三类；`对象` 只出现在 `undetermined` 里）。 */
export type FactKind = '数字' | '时间' | '专名' | '对象';
/** 一条判定（`why` 写清「为什么算事实不符／为什么放行」）。 */
export interface FactFinding {
    readonly kind: FactKind;
    /** 摘要里的那个值（原样）。 */
    readonly value: string;
    /** 为什么算事实不符（或为什么放行）。 */
    readonly why: string;
}
/** 事实性校验读数。 */
export interface FactFaithfulness {
    /** `offenders` 为空 ⇒ 通过（`undetermined` 不影响判定）。 */
    readonly ok: boolean;
    /** 事实不符（**只有数字／时间／专名三类的命中才算拦**）。 */
    readonly offenders: readonly FactFinding[];
    /** 判不了 ⇒ 放行（词性表缺词／宾语切不出／数值解析不出／宾语不在原文）。 */
    readonly undetermined: readonly FactFinding[];
    /** 逐条读数（`数字：40` 这种），便于对账。 */
    readonly checked: readonly string[];
    /** 整句字二元组覆盖率：**只作读数，不拦**（H284 起不参与判定）。 */
    readonly coverage: number;
}
interface Token {
    readonly w: string;
    readonly pos: string;
    readonly at: number;
    readonly end: number;
}
/** 词性表最长匹配切词；表里缺的字按单字 `(缺)` 切（缺词**不判**，进 `undetermined`）。 */
export declare function tokenize(text: string, posOf: PosTable): readonly Token[];
/**
 * 中文数字串 → 数值（「四十」⇒40、「十五」⇒15、「两」⇒2、「廿」⇒20）；解析不出 ⇒ null。
 * `norm`＝数词归一表（数据件 `numeralNorm`；缺省空表，便于单测只测十百千万亿）。
 */
export declare function chineseNumeralOf(raw: string, norm?: Readonly<Record<string, number>>): number | null;
/**
 * **事实性校验**：只查三类事实（数字／时间／专名）；宾语只作提示，不进拦截。
 *
 * @param summary 待校验的摘要（主线）
 * @param texts 该对话段**全部**句子原文（校验面不截断）
 * @param posOf 词性表（`topicPosOf`；由调用方注入，本件不读词表）
 * @param data 数据件（缺省读 `app/data/fact-check.json`；离线对照可显式传）
 */
export declare function checkFactFaithfulness(summary: string, texts: readonly string[], posOf: PosTable, data?: FactCheckData): FactFaithfulness;
export {};
