/**
 * core/world/library-status.ts —— 世界标签库的**定位**与**角色无关**
 *
 * 出处（逐字，`世界标签库.md` §四 本文状态表 L295–L301）：
 * - `世界标签库.md` L297「| **它是什么** | **库** —— 自然四标签 + 人文四标签,字段填满;**十六种组合全写** |」
 * - `世界标签库.md` L298「| **它不是什么** | **不是规格** —— 规格见 [世界预设库](世界预设库.md) |」
 * - `世界标签库.md` L299「| **角色无关** | ✅ 全部条目与"她是谁"无关 |」
 * - L295／L296 表头；L300／L301「加权」「上游」「下游」三键（**取值不落**：1–5／civ_share 属数值面）
 * 只落**状态键与三条状态句**：库内条目文本一字不落。
 */
export declare const LIBRARY_STATUS_KEYS: readonly ["它是什么", "它不是什么", "角色无关", "加权", "上游", "下游"];
export type LibraryStatusKey = (typeof LIBRARY_STATUS_KEYS)[number];
export declare const LIBRARY_IS = "**\u5E93** \u2014\u2014 \u81EA\u7136\u56DB\u6807\u7B7E + \u4EBA\u6587\u56DB\u6807\u7B7E,\u5B57\u6BB5\u586B\u6EE1;**\u5341\u516D\u79CD\u7EC4\u5408\u5168\u5199**";
export declare const LIBRARY_IS_NOT = "**\u4E0D\u662F\u89C4\u683C** \u2014\u2014 \u89C4\u683C\u89C1 [\u4E16\u754C\u9884\u8BBE\u5E93](\u4E16\u754C\u9884\u8BBE\u5E93.md)";
export declare const IDENTITY_FREE = "\u2705 \u5168\u90E8\u6761\u76EE\u4E0E\"\u5979\u662F\u8C01\"\u65E0\u5173";
/** 状态表守卫：六键齐全、不得多、不得少；每值非空；「角色无关」须逐字为 L299 那一句。 */
export declare function assertLibraryStatus(status: Readonly<Record<string, unknown>>): void;
/** 角色无关守卫（L299）：条目文本含任何**调用方给的**身份标记 ⇒ 真抛（标记清单本件不发明）。 */
export declare function assertIdentityFree(entries: readonly string[], identityMarkers: readonly string[]): void;
