import { Index } from 'flexsearch';
import { type WordClassTable } from './garble.js';
export type TokenizeStrategy = 'strict' | 'forward' | 'reverse' | 'full';
export declare const ZH_TOKENIZE: TokenizeStrategy, LAT_TOKENIZE: TokenizeStrategy;
export type Lang = 'zh' | 'lat';
export type SynonymLang = 'zh' | 'en' | 'fr';
export type TokenDoc = {
    readonly id: string;
    readonly text: string;
};
export type TokenIndexes = {
    readonly zh: Index;
    readonly lat: Index;
};
export type SynonymGroup = {
    readonly id: string;
    readonly lang: string;
    readonly roots: readonly string[];
};
export type SynonymTable = {
    readonly version: number;
    readonly groups: readonly SynonymGroup[];
    readonly stopwords?: Readonly<Record<string, readonly string[]>>;
};
export declare const SYNONYMS_FILE = "app/data/synonyms.json";
/** 最小词元长度（§2.3「2–4 字片段」的下界）：现在只用于拉丁词最短长度与 `maxLen` 下界，CJK 侧不再据此切片。 */ export declare const FRAG_MIN = 2;
/** 取前 8（§2.3）；小抄侧上限另由尺子 `maxItems` 给。 */ export declare const TOKEN_TOP = 8;
/** 内容词表类别（`word-class.json`）：状态／事件／实体——不含 `function`（那是虚词，已在去虚词一步剔掉）。 */ export declare const CONTENT_CLASSES: readonly ["state", "event", "entity"];
export declare function createTokenIndexes(): TokenIndexes;
export declare function routeLang(text: string): Lang;
export declare function dispatch(text: string): Lang[];
export declare function addDocuments(indexes: TokenIndexes, docs: readonly TokenDoc[]): void;
export declare function searchBlock(indexes: TokenIndexes, query: string, lang?: Lang, limit?: number): string[];
export declare function fold(text: string): string;
/** 读词根表：缺文件／形状不符即抛（不兜底、不内置默认表）。 */
export declare function loadSynonymTable(file?: string): SynonymTable;
export declare function resolveSynonymLangs(query: string, table: SynonymTable, lang?: string): string[];
export declare function expandTerms(query: string, table: SynonymTable, lang?: string): string[];
export declare function searchWithSynonyms(indexes: TokenIndexes, query: string, table: SynonymTable): string[];
export declare function tokenIndexes(): TokenIndexes;
export declare function removeMemory(id: string): void;
export declare function addMemory(id: string, text: string): void;
export declare function search(query: string, k?: number): string[];
/** 一张「词形（`fold` 后）→ 规范形」表：词根表 `zh` 组归并到 `roots[0]`；内容词表（state／event／entity）原样＝自身。 */
export interface KeywordLexicon {
    readonly canon: ReadonlyMap<string, string>;
    readonly maxLen: number;
}
/** 建（并缓存）合并词表；词表件缺／形状不符 ⇒ `wordClassTable` 抛（不兜底、不内置默认词）。 */
export declare function keywordLexicon(table: SynonymTable, words?: WordClassTable): KeywordLexicon;
/** 词表命中的一个整词：`form`＝规范形，`at`＝在所在**连续内容跨度**内的首字下标，`size`＝吃掉的字数。 */
export interface AttestedWord {
    readonly form: string;
    readonly at: number;
    readonly size: number;
}
export interface ContentScan {
    readonly words: readonly AttestedWord[];
    readonly residual: readonly string[];
}
/** 一段原文按**被删虚词的位置**切成若干连续内容跨度：虚词是硬边界，跨度的匹配不跨越它（否则会拼出原文没有的跨虚词词）。 */
export declare function contentSpans(run: string, stopZh: ReadonlySet<string>): string[];
/** 词表分段后的整词序列（**只有词表证据的词元**；无证据残段不在这里出现）。 */
export declare function segmentContent(run: string, lex: KeywordLexicon): readonly AttestedWord[];
/** 同一段里**没有词表证据的残段**（原样整段返回，不切片、不进 `tokens`）：报告／诊断用，不参与抽取。 */
export declare function residualSpans(run: string, lex: KeywordLexicon): readonly string[];
/**
 * 抽关键词（F4）：按虚词切成**连续内容跨度** → 跨度内词表最长匹配（整词、不重叠、词根归并）→ 只留有词表证据的词元 → 排序取前 `top`。
 * 排序：档（上）→ 次数降序 → 词长降序 → 首现位置升序。**不补足**（抽到几条算几条，空数组合法）。
 * 无词表证据的残段**不输出**（`residualSpans` 可查），故不会产出「界检测到」「到用」这类跨词片段；
 * 匹配也不跨被删虚词（虚词是硬边界），故不会把 `风|很|大` 拼成 `风大 → 刮风`。
 */
export declare function extractTokens(text: string, table?: SynonymTable, top?: number, words?: WordClassTable): string[];
