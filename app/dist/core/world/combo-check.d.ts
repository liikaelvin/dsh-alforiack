/**
 * core/world/combo-check.ts —— **十六种组合表的价值＝校验**（`世界标签库.md` §三 L264／L266–L267／L269；零 import）
 *
 * 依据（逐字）：
 * - `世界标签库.md` L264「**四 × 四,全部写出来。**」
 * - `世界标签库.md` L266「> **为什么值得写全:它的真正价值是校验。**」
 * - `世界标签库.md` L267「> **任何一格写不出人话,就说明那一对标签有问题 —— 而不是说明"这一格不重要"。**」
 * - `世界标签库.md` L269「| # | 自然 × 人文 | 它像哪 | 她的日子是什么性质 |」
 *
 * 只落**用途句 ＋ 两列列名 ＋ 一格守卫**。**不落**十六格的内容（属库正文）、不落任何数值；
 * 组合的**内容**由库给，本件只提供"写不出来就该报"这一条判据的形式。
 */
/** L266 逐字（剥 `>` 与 `**` 后即此句）。 */
export declare const COMBO_TABLE_PURPOSE_RULE = "\u4E3A\u4EC0\u4E48\u503C\u5F97\u5199\u5168:\u5B83\u7684\u771F\u6B63\u4EF7\u503C\u662F\u6821\u9A8C\u3002";
/** L267 逐字片段（前半句）。 */
export declare const COMBO_CELL_RULE = "\u4EFB\u4F55\u4E00\u683C\u5199\u4E0D\u51FA\u4EBA\u8BDD,\u5C31\u8BF4\u660E\u90A3\u4E00\u5BF9\u6807\u7B7E\u6709\u95EE\u9898";
/** L264 逐字（全写的数量口径，来自"四 × 四"本身）。 */
export declare const COMBO_TABLE_FULL_RULE = "\u56DB \u00D7 \u56DB,\u5168\u90E8\u5199\u51FA\u6765\u3002";
/** L269 表头两个内容列的列名（逐字同序）。 */
export declare const COMBO_CELL_COLUMNS: readonly ["它像哪", "她的日子是什么性质"];
/** 一个内容列的列名。 */
export type ComboCellColumn = (typeof COMBO_CELL_COLUMNS)[number];
/** 一格写不出人话时抛的错。 */
export declare class ComboCellError extends Error {
}
/**
 * **一格守卫**（L267）：两列都必须有**非空**文字；任一列空／纯空白／纯记号 ⇒ **真抛**。
 * ⚠️「写不出人话」的判定面＝**空**（本件**我方收窄口径**）：资产只给判据句、未给字面判定表 ⇒ 不发明。
 */
export declare function assertComboCellSpeakable(cell: Readonly<Record<ComboCellColumn, string>>): void;
