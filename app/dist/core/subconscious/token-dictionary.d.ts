/** 数据件默认落点（相对进程 cwd；同 `sleep-params.ts:24` 的取法）。 */
export declare const TOKEN_DICTIONARY_FILE = "app/data/token-dictionary.json";
/** `meta.source` 的期望值（所有者裁定给的口径串，逐字比对）。 */
export declare const TOKEN_DICTIONARY_SOURCE = "\u6765\u6E90 jieba 0.42.1 dict.txt\uFF0CMIT\uFF1B\u53D6\u8BCD\u9891\u524D 3 \u4E07";
/** `class` 的合法取值＝`app/data/word-class.json` 的四个类名（本件不新增类）。 */
export declare const TOKEN_DICTIONARY_CLASSES: readonly ["function", "state", "event", "entity"];
export type TokenDictionaryClass = (typeof TOKEN_DICTIONARY_CLASSES)[number];
/** 一个标准库词条：`pos` 是 jieba 自带的词性标签（切片器不解释，定档在 `core/salience-wire.ts`）。 */
export interface TokenDictionaryEntry {
    readonly w: string;
    readonly freq: number;
    readonly pos: string;
}
/** 一个合并词条：`pos` 可缺（jieba 全库无此词 ⇒ 不猜；`meta.mergedSource.mergedNoPos` 记数）。 */
export interface TokenDictionaryMergedEntry {
    readonly w: string;
    readonly freq: number;
    readonly pos?: string;
    readonly class?: TokenDictionaryClass;
}
/** 一份词表（`meta` 只收本件要用的几格，其余键原样保留给人看）。 */
export interface TokenDictionary {
    readonly words: readonly TokenDictionaryEntry[];
    readonly merged: readonly TokenDictionaryMergedEntry[];
    readonly meta: {
        readonly source: string;
        readonly posTags: readonly string[];
        readonly counts: {
            readonly standard: number;
            readonly merged: number;
            readonly total: number;
            readonly [key: string]: unknown;
        };
        readonly [key: string]: unknown;
    };
}
/**
 * 解析并**严格校验**一份词表（纯函数：不读盘）。
 * 不合即抛并点名是哪一条、哪一格——不给默认值。
 */
export declare function parseTokenDictionary(raw: unknown): TokenDictionary;
/** 读一份词表（`file` 缺省＝数据件默认落点；相对路径按进程 cwd 解析，同 `loadLifecycleParams`）。 */
export declare function loadTokenDictionary(file?: string): TokenDictionary;
/**
 * 供调用方拼 `lexicon` 的词形串：**标准词在前（频次序）、合并词在后**，去重；**含单字**。
 * 单字是否成「词」由切分件的 `singleCharWords` 开关决定（默认 false ⇒ 与 H143 行为逐字节相同）。
 */
export declare function dictionaryForms(dictionary: TokenDictionary): readonly string[];
/** 词形 → 词性（标准库与合并词合表；合并词无 `pos` 不登记，由调用方如实报出）。 */
export declare function posByForm(dictionary: TokenDictionary): ReadonlyMap<string, string>;
