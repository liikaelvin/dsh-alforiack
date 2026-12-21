/**
 * core/cognition-dictionary.ts —— **认知层字典式条目 v2**（纯函数：形状／校验／沿革／派生）
 *
 * ## 它是什么（口径：`docs/cognition-writeback.md` v2 §〇／§七／§九）
 * - 一条 = **一组等价说法**（`forms`，等价说法的整组）＋ **几句沿革读法**（`readings[{read,basis,at}]`）
 *   ＋ `kind`（沿用 `core/cognition-store.ts:COGNITION_KINDS`，不自立第二套）＋ `triggers`；
 * - **沿革只追加**：同一词形再出现 ⇒ `revise` 往 `readings` 末尾追一条，旧读法逐字不动；
 * - **多说法并存、允许矛盾**：本件不做择一、不做冲突消解、不按 `read` 去重（所有者口径）；
 * - **赋义派生**：`assignedFormsOf` 取「私人约定／典故/文学／热梗」三类条目的**整组词形**，并把
 *   `{a|b}` 通配**展开成字面**——`tierOf` 对 form 做**全等**比较（`core/memory/token-two-tier.ts:634`），
 *   带 `{` 的词形永远不会命中，直接写进去等于"读数变正、档位不动"。
 *
 * ## 位置说明（必须如实登记的一处偏离）
 * 规格 v2 §一的要求是「抄写轮只写 `core/cognition-store.ts`，`core/cognition/**` 不碰」。
 * 本件落在 `core/cognition-dictionary.ts`（与 `cognition-store.ts` 同级）：规格 §一 要求**不碰 `core/cognition/**`**（H78 四层结构），
 * 与规格的位置口径不一致；本件因此**只做纯函数**（不读写盘、不建第二份存储、不 import
 * `core/cognition/index.ts` 的四层结构），v1 的 `CognitionEntry` 字段一字不改，`patch`／`lookup`／
 * `validateState` 的行为不受影响。落盘仍走既有唯一入口 `adapters/lexicon-store.ts`
 * （`app/runtime/cognition-lexicon.json`，seed 为 `app/data/cognition-seed.json`）。
 *
 * ## 为什么**不**往 `app/runtime/cognition.json` 加 `dictionary` 键
 * 该文件由 `adapters/init-render.ts:352-353` 用 `{schema:'cognition-store/v1', slots}` **整份**
 * `writeJsonAtomic` 重写，未知键会被下一次 init 擦掉（`adapters/cognition-side-store.ts:33-37` 同结论）
 * ⇒ 写进去也"永不成立"。真值口就是上面那一个 `cognition-lexicon.json`。
 *
 * ## 纪律
 * - 纯函数：不读盘、不写盘、不看时钟、不取随机数；入参不动，返回新对象；
 * - 不静默：形状坏了**抛并点名**（`认知层字典：…`），派生时跳过的词形逐条进 `skipped`（带原因）；
 * - 不编：`at` 由调用方给；本件不替任何条目补时间、补 basis、补读法。
 */
import { type CognitionEntry, type CognitionState } from './cognition-store.js';
import type { PersonalLexicon } from './memory/token-two-tier.js';
/** `read` 的字数上限（规格 v2 §四／§七：≤120 字）。 */
export declare const READING_READ_MAX_CHARS = 120;
/** 算「赋义词」的 kind（规格 v2 §五：私人约定／典故/文学／热梗）。 */
export declare const ASSIGNED_KINDS: readonly ["私人约定", "典故/文学", "热梗"];
export type AssignedKind = (typeof ASSIGNED_KINDS)[number];
/** 一条沿革读法（只追加，允许多条并存、允许互相矛盾）。 */
export interface CognitionReading {
    /** 他这么说时是什么意思、该怎么接（不写语义解释，spec §二）。 */
    readonly read: string;
    /** 依据（必须指向给定材料，非空）。 */
    readonly basis: string;
    /** 写入时刻（epoch 秒，由调用方给；本件不读钟）。 */
    readonly at: number;
}
/**
 * 字典式条目：v1 `CognitionEntry` 的**兼容扩展**——v1 字段逐字保留，
 * 新增 `forms?`（等价说法整组；缺省＝`triggers[].form` 的整组）与 `readings?`（沿革）。
 * v1 条目（seed 10 条）没有 `readings` ⇒ 装载与 `lookup` 一字不改。
 */
export interface DictionaryEntry extends CognitionEntry {
    readonly forms?: readonly string[];
    readonly readings?: readonly CognitionReading[];
}
/**
 * **一条读法**的校验：`read` 非空、≤{@link READING_READ_MAX_CHARS} 字、**单行**（含 `\n`／`\r` 即拒）；
 * `basis` 非空；`at` 为有限非负数。坏了抛并点名（带 `where` 定位）。
 */
export declare function validateReading(value: unknown, where?: string): CognitionReading;
/** 一条条的读法序列校验（缺省／空数组**不**在这里判——v1 兼容；新条目由 {@link planEntry} 要求至少一条）。 */
export declare function validateReadings(value: unknown, where?: string): readonly CognitionReading[];
/**
 * **条目等价说法组**：`forms` 给了就用它，没给就用 `triggers[].form` 的整组（规格 §九「等价关系属于条目本身」）。
 * 只取形状，不做去重（去重在 {@link validateEntry} 里判红）。
 */
export declare function formsGroupOf(entry: Pick<DictionaryEntry, 'forms' | 'triggers'>): readonly string[];
/**
 * **一条字典式条目**的校验（v1 字段＋v2 字段）：
 * `kind` ∈ `COGNITION_KINDS`；`id` 非空；`triggers` 非空且每条 `form` 非空、`strength ∈ strong|weak`；
 * `forms`／triggers 整组至少一条、组内**不许完全重复**；`effect.emotion` 的键 ∈ `EMOTION_PUSH_DIMS`；
 * `readings` 若给了则逐条过 {@link validateReading}（**不**要求必须有——v1 seed 没有沿革）。
 */
export declare function validateEntry(value: unknown, where?: string): DictionaryEntry;
/** 整层校验（id 唯一 ＋ 逐条 {@link validateEntry}），供装载／抄写轮收活前调用。 */
export declare function validateDictionary(entries: readonly unknown[], where?: string): readonly DictionaryEntry[];
/**
 * **新条目的准入**（抄写轮 `propose_entry` 走这里）：在 {@link validateEntry} 之上再要求
 * **至少一条沿革读法**，并让 `read` 与**最新一条读法**一致（v2 条目 `read` 是镜像，避免两处说法打架）。
 * 返回同一对象（不改形状、不补字段）。
 */
export declare function planEntry(value: unknown, where?: string): DictionaryEntry;
/** `revise` 的入参：用 `id` 或 `form` 定位已有条目，追加一条读法。 */
export interface ReviseInput {
    readonly id?: string;
    readonly form?: string;
    readonly reading: unknown;
}
export interface ReviseResult {
    readonly state: CognitionState;
    readonly entry: DictionaryEntry;
    readonly index: number;
}
/**
 * **沿革（维护，不是新增一条）**：找到同一条目 ⇒ `readings` 末尾追一条、`read` 更新为最新读法；
 * **旧读法逐字不动、不择一、不消解矛盾**。找不到目标 ⇒ 抛并点名（不静默新建一条）。
 */
export declare function revise(state: CognitionState, input: ReviseInput): ReviseResult;
/** 一个说法展开失败／不可用于全等比较时的登记（**不静默丢**）。 */
export interface AssignedFormSkip {
    readonly entryId: string;
    readonly form: string;
    readonly reason: string;
}
/** 派生读数：字面词形（稳定序、去重）＋被跳过的说法（逐条带原因）。 */
export interface AssignedFormsPlan {
    readonly forms: readonly string[];
    readonly skipped: readonly AssignedFormSkip[];
    /** 参与派生的条目数（kind 属于 {@link ASSIGNED_KINDS}）。 */
    readonly entries: number;
}
/**
 * **赋义词派生**（规格 §五／§九）：`kind` 属于「私人约定／典故/文学／热梗」的条目 ⇒ 整组说法逐条展开成字面，
 * 去重、稳定序。**输出保证不含 `{`／`|`／`*`**（无法展开的逐条进 `skipped`，不静默丢）。
 */
export declare function assignedFormsOf(entries: readonly DictionaryEntry[]): readonly string[];
/** 派生 ＋ 跳过登记（读数用；`assignedFormsOf` 是它的 `forms`）。 */
export declare function assignedFormsPlanOf(entries: readonly DictionaryEntry[]): AssignedFormsPlan;
/**
 * **交给档位表的个性化库**（`core/memory/token-two-tier.ts:PersonalLexicon` 的形状，不自立第二套）：
 * `merged` 保持空（本件不写合并词），`assigned` ＝ `{form, evidenceIds}`，`evidenceIds` 非空（认知层条目 id）。
 *
 * 不校验冲突（同形既 merged 又 assigned）——那由 `makeTwoTierLexicon` 的既有断言抛并点名，本件不预先择一。
 */
export declare function personalOf(entries: readonly DictionaryEntry[]): PersonalLexicon;
