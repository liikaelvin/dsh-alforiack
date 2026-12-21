/** 行号清单落点（相对工作区根；生成器 `app/scripts/gen-source-lines.mjs` 写同一路径）。 */
export declare const SOURCE_LINES_FILE = "app/data/source-lines.json";
/** 源码不在、清单也不在 ⇒ 行号 `null` 的原因（brief B-42 逐字）。 */
export declare const LINE_WHY_NO_SOURCE = "\u4EA7\u54C1\u7248\u65E0\u6E90\u7801\u4E14\u65E0\u6E05\u5355";
/** 清单在，但这条签名串没登记（或登记的不是正整数）⇒ 行号 `null` 的原因（不编行号）。 */
export declare const LINE_WHY_NOT_LISTED = "\u4EA7\u54C1\u7248\u65E0\u6E90\u7801\uFF0C\u6E05\u5355\u91CC\u4E5F\u6CA1\u767B\u8BB0\u8FD9\u4E00\u6761\u7B7E\u540D\u4E32\uFF08\u4E0D\u7F16\u884C\u53F7\uFF09";
/** 一条来源行号：`line` 为 `null` 时 `why` 说明为什么；`from` 标明这条是现查源码还是从清单来的。 */
export interface SourceLine {
    readonly line: number | null;
    readonly from: '源码' | '清单' | null;
    readonly why?: string;
}
/**
 * `SourceLine` **摊平进读数**后的那几格（`init-profile.ts` 的 `lineFieldsOf` 就返回它）。
 * `lineWhy` 只在 `line === null` 时出现；`lineFrom` 只在**来自清单**时出现
 * ⇒ 开发期（源码现查）响应里一个新字段都不多，与改前逐字相同。
 */
export interface LineFields {
    readonly line: number | null;
    readonly lineWhy?: string;
    readonly lineFrom?: '清单';
}
/** 清单：`{ "<file>": { "<needle>": <line> } }`（元字段已剔除）。 */
export type SourceLineManifest = Readonly<Record<string, Readonly<Record<string, number>>>>;
/**
 * 行号清单；清单文件不在／不是合法 JSON／顶层不是对象 ⇒ `null`（调用方按「没有清单」处理）。
 * 只认**正整数**行号：其余条目当没登记（宁可 `null`，不拿坏数顶）。
 */
export declare function sourceLineManifest(): SourceLineManifest | null;
/**
 * `file` 里 `needle` 第一次出现的**行号**（1 起；公式与改前逐字相同：`text.slice(0, at).split('\n').length`）。
 * - 源码在 ⇒ 现查（签名串不在 ⇒ **抛**，开发期改名不许悄悄换成清单里的旧行号）；
 * - 源码不在 ⇒ 查清单（清单不在／没登记 ⇒ `line:null` ＋ `why`）。
 */
export declare function functionLineOf(file: string, needle: string): SourceLine;
