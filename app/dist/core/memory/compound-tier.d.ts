/**
 * core/memory/compound-tier.ts —— 〔H149·ct〕**合并词（修饰语＋名词）的中心名词定档**（纯函数）
 *
 * ## 它补的是什么
 * 常一起出现的词组（「蓝色大肥鱼」这类修饰语＋名词）在档表里**没有整组条目** ⇒ `tierOf` 取不到档
 * （实盘口径＝MISS，见 `h147-tier-map-check.mjs` 的基线读数）。所有者裁定：这类词组
 * **以名词为主体参与分级**——「蓝色大肥鱼」主体＝「鱼」⇒ 按名词定 `keyframe`；形容词／修饰成分**不进档**。
 *
 * ## 口径（逐条带出处）
 * - 〔所有者裁定·H149〕**合并词按中心名词定档**：修饰语＋名词 ⇒ 以名词为主体参与分级，修饰成分不进档。
 * - 〔所有者裁定·H149〕**赋义词 ⇒ `assigned`（唯一最高档）**：认知层存在**指向该整组**的赋义时，
 *   整组直接判 `assigned`（整组只匹配**全等词形**，不按局部猜赋义）。
 * - 〔所有者裁定·H149〕**专名（人名／地名）不特殊**：按名词走，仍是 `keyframe`；本件**不改判** `nr/ns/nt`——
 *   档位一律取自调用方给的档表（`posTierOf`，唯一生成处＝`core/salience-wire.ts:tierOfPosTag`），
 *   本件**不新增档、不改映射、不产生数值**。
 * - **中心名词的检索范围＝本件实现口径补充**（所有者只裁「以名词为主体」）：从右向左取**最长的、
 *   词性以 `n` 开头的已知词**作中心名词；不校验修饰成分的词性，也不给修饰成分定档。
 *   登记 pending `mem.compound_head_noun_scope`，待所有者裁（是否限定修饰成分范围／是否要求左邻为词）。
 *
 * ## 纪律
 * - **纯函数**：不读时钟／环境／随机；不 import `node:fs`；不写盘；入参不动；返回冻结新对象。
 * - **不静默**：入参形状不合／查不到中心名词 ⇒ 返回 `unresolved`（`tier: null`）并写明原因，
 *   **不兜底判档**（未登记 ≠ 虚词，也 ≠ 关键帧）。
 * - **不改判定序**：整组命中赋义 ⇒ `assigned`；整组本身是已知词 ⇒ 按整组档（原判定）；
 *   两者都不命中才走中心名词。**词性定档与档表生成不在本件**。
 */
import type { SalienceTier } from './token-significance.js';
/** 解析入参（全部由调用方给：本件不建词表、不判档）。 */
export interface CompoundTierRequest {
    /** 待解析的词组（意群文本／合并词形）。 */
    readonly form: string;
    /** 词形 → 档（调用方给的档表；本件只查不改）。 */
    readonly posTierOf: (form: string) => SalienceTier | undefined;
    /** 词形 → jieba 词性（标准库＋带词性的合并词；无词性的合并词不在表内 ⇒ 不猜名词）。 */
    readonly posOf: ReadonlyMap<string, string>;
    /** 认知层**指向整组**的赋义词形（全等匹配；空数组＝无赋义）。 */
    readonly assignedForms: readonly string[];
}
/** 解析结果的类别（`unresolved` ＝ 本件没证据，不判档）。 */
export type CompoundTierKind = 'assigned' | 'whole-form' | 'head-noun' | 'unresolved';
/** 一次解析的完整留痕（`steps` 是给人看的解析过程，不参与判定）。 */
export interface CompoundTierResolution {
    readonly form: string;
    readonly kind: CompoundTierKind;
    /** 判出的档（`unresolved` ⇒ `null`）。 */
    readonly tier: SalienceTier | null;
    /** 中心名词（非 `head-noun` ⇒ `null`）。 */
    readonly headNoun: string | null;
    /** 中心名词的词性标签（非 `head-noun` ⇒ `null`）。 */
    readonly headNounPos: string | null;
    /** 中心名词左侧的修饰成分原串（非 `head-noun` ⇒ `null`；**不进档**）。 */
    readonly modifiers: string | null;
    /** 解析过程（逐句，含命中依据）。 */
    readonly steps: readonly string[];
}
/** 本件的口径元数据（供核验方对账；不含任何自定数值）。 */
export declare const COMPOUND_TIER_RULE: Readonly<{
    id: "mem.compound_head_noun_tier";
    /** 所有者裁定逐字。 */
    headNounGoverns: "修饰语＋名词 ⇒ 以名词为主体参与分级；形容词／修饰成分不进档";
    /** 赋义＝唯一最高档（所有者裁定逐字）。 */
    assignedIsTop: "认知层指向该整组的赋义 ⇒ 整组 assigned";
    /** 专名不特殊（所有者裁定逐字）。 */
    properNounSpecial: false;
    /** 本件不产生的两类东西。 */
    producesNumeric: false;
    /** 中心名词检索范围（本件实现口径补充 ⇒ pending）。 */
    headNounSearch: "从右向左取最长的、词性以 n 开头的已知词；不校验修饰成分词性";
    pending: readonly ["mem.compound_head_noun_scope"];
}>;
/**
 * **中心名词定档**（纯函数；判定序＝赋义 → 整组档 → 中心名词 → 不判）。
 *
 * 判定序（先命中先返回）：
 * 1. `assignedForms` 含该词形（**全等**）⇒ `assigned`（赋义最高）；
 * 2. `posTierOf(form)` 有档 ⇒ 按整组档（整组本身就是一个已知词，无修饰语可剥）；
 * 3. 从右向左取**最长的**后缀，要求：在档表里有档 **且** `posOf` 词性以 `n` 开头 ⇒ 该后缀＝中心名词，
 *    整组档＝该后缀的档（**修饰成分不进档**）；
 * 4. 都不命中 ⇒ `unresolved`（`tier: null`，不猜档）。
 */
export declare function resolveCompoundTier(request: CompoundTierRequest): CompoundTierResolution;
