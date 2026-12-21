import type { AddressFormChoice } from '../../types/expression.js';
/** 缺项的字段名（与四行一一对应）。 */
export type ArchiveViewField = 'identity' | 'appearance' | 'traits' | 'address';
/** 一项缺依据：**哪个字段** ＋ **确切原因**（原因由本件写死在这里，渲染方原样转述、不改写）。 */
export interface ArchiveViewMissing {
    readonly field: ArchiveViewField;
    readonly reason: string;
}
/** 四段材料（`persona` 之外的四行；`''`／`[]` ＝ 该字段没有来源或来源为空，原因见 `missing`）。 */
export interface ArchiveView {
    /** 现算出的 persona（`live-persona.ts:personaOfArchive` 的产出；非空，空则那里已抛）。 */
    readonly persona: string;
    /** `身份`：`blocks.identity` 原文整段（`''`＝该区块缺正文）。 */
    readonly identity: string;
    /** `外貌`：`identity` 区块里的「外貌=」行取值（`''`＝没有这一行／区块为空）。 */
    readonly appearance: string;
    /** `性格`：`blocks.trait` 原文整段；空 ⇒ `[]`（不切分、不改写）。 */
    readonly traits: readonly string[];
    /** `她可以怎么叫他`：**候选清单**（档案原序，档案未标路名）；词表缺失 ⇒ `''`。 */
    readonly address: string;
    /** 档案称呼词表（`blocks.address_terms` 原序；供渲染候选清单用；空 ⇒ `[]`）。 */
    readonly addressTerms: readonly string[];
    /**
     * 档（`s11` 的 `addressForm`）——**状态读数**，〔R54·G9 作废〕后**不进提示词**：
     * 称呼由模型按语义决定（DECISIONS #39），这里不再输出「判成哪一档」给人看以外的用途。
     */
    readonly addressForm: AddressFormChoice | null;
    /** 缺项清单（顺序＝四行顺序；**不写「档案未提供」**，只写确切来路）。 */
    readonly missing: readonly ArchiveViewMissing[];
    /** 档案实际形状（自验/报告读数）：`blocks`／`six-fields`（由 `personaOfArchive` 判）。 */
    readonly source: 'blocks' | 'six-fields';
    /** `你的名字`（只在档案**确实带**这一格时给；`{blocks}` 形状没有这一格 ⇒ `undefined`，不从 `blocks.user` 猜）。 */
    readonly userName: string | undefined;
}
/**
 * **档案 → 四段材料**（`{blocks}` 或六字段形状都收；形状由 `personaOfArchive` 判）。
 * 缺 `blocks`（六字段形状）时四段**全部点名缺**：六字段表单（`app/data/archive-form.json` 6 项）本来就不含这四段
 * ——如实点名，不拿六字段之外的任何东西冒充。
 */
export declare function archiveViewOf(archive: unknown, options?: {
    readonly addressForm?: AddressFormChoice;
}): ArchiveView;
