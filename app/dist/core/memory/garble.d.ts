export declare const WORD_CLASS_FILE = "app/data/word-class.json";
/** §10 原字：被换上去的字符。 */ export declare const GARBLE_CHAR = "\u2593";
/** 派单原文「`fuzz≥0.9` 空串」。 */ export declare const GARBLE_EMPTY_AT = 0.9;
/** 派单原文「三张词表…各 ≥30 词」。 */ export declare const WORD_MIN = 30;
/** 替换顺序＝§10 原文四类先后（先烂的在前）。 */ export declare const GARBLE_ORDER: readonly ["function", "state", "event", "entity"];
export type WordClass = (typeof GARBLE_ORDER)[number];
export interface WordClassTable {
    readonly version: number;
    readonly words: Readonly<Record<WordClass, readonly string[]>>;
    /** 每张表的出处（写回 JSON 的 `source`，读不到不拦、只标注）。 */
    readonly sources: Readonly<Record<WordClass, string>>;
}
/** 读词表件（形状不符即抛：缺版本／缺表／表内非字符串／条数不足——不兜底、不内置默认词）。 */
export declare function loadWordClass(file?: string): WordClassTable;
/** 进程内表（首次读盘后缓存；供默认参数用，避免每条记忆重读盘）。 */
export declare function wordClassTable(): WordClassTable;
/** 逐码位定档：该位置起**最长命中**词所属档（0 功能／1 状态／2 普通实词／3 实体与人称代词）；都不中 ⇒ 2。 */
export declare function tiersOf(text: string, table?: WordClassTable): readonly number[];
/** 内容侵蚀：`fuzz`＝该条当前模糊度，替换比例同值；`fuzz=0` 逐字不变、`fuzz≥0.9` 空串；越界抛错（不静默夹断）。 */
export declare function garble(text: string, fuzz: number, table?: WordClassTable): string;
/** 一侧词元命中的**强事件词**（事件词表；命中＝词元含词或词含词元，折叠后比较）。 */
export declare function strongEvents(tokens: readonly string[], table?: WordClassTable): ReadonlySet<string>;
/** §9.11 合并判据用：两侧**强事件词交集非空**（两侧各取自己命中的强事件词再相交）。 */
export declare function hasStrongEvent(tokensA: readonly string[], tokensB: readonly string[], table?: WordClassTable): boolean;
