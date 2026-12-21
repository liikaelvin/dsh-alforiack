/**
 * core/world/combo-table.ts —— **十六种组合表**（成批推进 · world）
 *
 * 本批条目（`app/reports/design-code-pending-master.md` L81，WT 行）：
 * - `WT L264·L269~L286︱P｜§三 4×4＝16 全写（16 格，每格含「像哪＋日子性质」两列）｜/`
 * - `WT L271~L274︱P｜组合次序：文档每自然维下按 孤居→城市→乡镇→府邸｜/`
 *
 * 依据（逐字）：`世界标签库.md` L264「**四 × 四,全部写出来。**」；L266「**为什么值得写全:它的真正价值是校验。**」；
 * L267「**任何一格写不出人话,就说明那一对标签有问题 —— 而不是说明"这一格不重要"。**」；
 * L269 表头「| # | 自然 × 人文 | 它像哪 | 她的日子是什么性质 |」；L271–L286 十六行（下面逐行照抄，含原文半角逗号）。
 *
 * ⚠️ **名字的权威登记位＝`core/compile/world.ts`**（`WORLD_NATURE_TYPES`／`WORLD_CIV_TYPES`）；
 *    本文件只用这些名字作**组合键**，不另立名字枚举；四格／十六格的一致性由守卫的 `natures`／`civs` 入参把住。
 */
/** 一格＝组合表一行（`no`＝资产 `#` 列；`like`＝「它像哪」；`dayNature`＝「她的日子是什么性质」）。 */
export interface ComboCell {
    readonly no: number;
    readonly nature: string;
    readonly civ: string;
    readonly like: string;
    readonly dayNature: string;
}
/**
 * 每个自然维内部的**人文次序**（WT L271–L274 逐行序：孤居→城市→乡镇→府邸；
 * **注意**：与 `compile/world.ts` 的中文名枚举序不同 —— 本文件只落「组合表次序」，不改那边）。
 */
export declare const CIV_ORDER_PER_NATURE: readonly ["孤居", "城市", "乡镇", "府邸"];
/** 十六格（WT L271–L286 **逐行照抄**；序＝资产行序）。 */
export declare const COMBO_TABLE: readonly ComboCell[];
/**
 * **组合表全写守卫**（WT L264／L266／L267／L271–L274）：
 * ① 格数＝两维乘积（`natures.length × civs.length`，资产＝4×4）；② 每对标签**恰好一格**（全覆盖、不重复）；
 * ③ 每格两列**都写得出人话**（含中文、非空）；④ 每个自然维内的次序＝{@link CIV_ORDER_PER_NATURE}。
 * ⇒ 任何一格缺内容、任何一对漏格、次序被打乱，都**真抛**（「它的真正价值是校验」）。
 */
export declare function assertComboTableFull(table: readonly ComboCell[], dims: {
    readonly natures: readonly string[];
    readonly civs: readonly string[];
}): void;
/** 按组合键取格（没有就**真抛**，不返回 undefined 兜底）。 */
export declare function comboOf(nature: string, civ: string): ComboCell;
