/**
 * core/expression/address-frame.ts —— **称呼 v3：只存两样，渲三行**（R57）
 *
 * 唯一依据：`team/spec-address-frame.md` §七（v3 定稿更正，所有者逐字）。本件只做一件事：
 * 把**两样已存的东西**（用户的名字／希望她怎么称呼）＋**关系两侧**渲成**三行**：
 * ```
 * 一 关系句   他是你的主人；他认为你是他的女仆。／他是你的主人。／你们还不认识。
 * 二 候选句   他：陈默（姓名）／阿泽（昵称）／大肥鱼（昵称）
 *             这些是候选，你也可以用别的；都用不上就叫"你"。
 * 三 固定句   建议采用亲密度【X】、情绪化程度【Y】下的称呼。
 * ```
 *
 * ## 只存两样（本件只读，不另建库）
 * - **用户的名字** → 已有用户侧字段（`archive.user_name`；适配层取，见 `adapters/address-frame-wire.ts`）；
 * - **希望她怎么称呼** → 已有「你怎么称呼TA」标签（≤3 条，保留；适配层从档案里取）。
 * - 每条候选**标类型**：与其用户名字**完全相同** ⇒「姓名」；其余 ⇒「昵称」
 *   （无法区分昵称/外号时统一「昵称」——所有者口径，见数据件 `candidates.note`）。
 *
 * ## 9 档名只许既有那 9 个（不新造词）
 * X＝亲密档名（`aff_intimacy` 按声明区间归一化 → 9 档），Y＝情绪档名（十维里**当前最偏离静息那一维的偏离量** → 9 档）。
 * 档名与切点**都在数据件**（`app/data/address-frame.json`：`bandNames.values` ＋ `cuts.values`），
 * 切点逐字取 `team/spec-expression-banding.md` §三（:41-49）⇒ **不新增数值**。
 *
 * ## 不做的三件（所有者已否）
 * - **不建称呼库**：没有 x/y、没有 minX、没有 requires；
 * - **不做事后越界检查**：不判「她这句叫得合不合规」；
 * - **不写封闭句式**：候选句必带「你也可以用别的」（数据件里就是这句，装载期断言）。
 *
 * ## 措辞与档位**都在数据件**
 * 本件一个字都不产：句模板／档名／切点全从数据件读，装载即校验（缺键／档名不足 9 个／固定句缺占位 ⇒ 抛）。
 * 档名另与**既有**的 `core/expression/band-table.ts:BAND_LABELS`（表达层 9 档名，只作读数用）**逐字对齐**：
 * 两处漂移 ⇒ 装载即抛（不让「称呼的档名」与「表达层的档名」各说各话）。
 *
 * 纯函数：无 I/O（除导入期读一次数据件）、无时钟、无随机；同一入参逐字同输出。
 */
import { type Emotion10Dim } from '../emotion10.js';
/** 数据件（唯一措辞与档位来源）。 */
export declare const ADDRESS_FRAME_FILE = "app/data/address-frame.json";
export declare const ADDRESS_FRAME_SCHEMA = "address-frame/v2";
/** 数据件装载结果（装载期已校验；出口只用这一份）。 */
export interface AddressFrameData {
    readonly cuts: readonly number[];
    readonly bandNames: readonly string[];
    readonly relation: {
        readonly both: string;
        readonly taOnly: string;
        readonly meOnly: string;
        readonly none: string;
        readonly tagJoiner: string;
    };
    readonly candidates: {
        readonly label: string;
        readonly nameTag: string;
        readonly nickTag: string;
        readonly item: string;
        readonly joiner: string;
        readonly caveat: string;
    };
    readonly fixed: string;
    readonly intimacy: {
        readonly dim: string;
        readonly range: readonly [number, number];
        readonly weightsNote: string;
    };
    readonly emotion: {
        readonly deviationOf: string;
    };
}
/** 装载一次（导入期，只读）。 */
export declare const ADDRESS_FRAME: AddressFrameData;
/**
 * 值 → 档（1–9；左闭右开，0.85 及上为档9）。切点只有一份（数据件 `cuts.values`）。
 * 非有限数／越出 [0,1] ⇒ 抛（本件不替调用方猜档）。
 */
export declare function bandOfValue(value: number): number;
/** 档 → 档名（数据件 `bandNames.values`；只许这 9 个）。 */
export declare function bandNameOf(band: number): string;
/** 亲密档名：`aff_intimacy` 按声明区间归一化 → 9 档 → 档名。 */
export declare function intimacyBandNameOf(value: number): {
    readonly band: number;
    readonly name: string;
};
/** 情绪档的输入面：当前十维 ＋ 静息十维（两侧都有的维才参与「偏离」）。 */
export interface EmotionBandReading {
    /** 1–9 的偏离档。 */
    readonly band: number;
    /** 档名（9 档名之一）。 */
    readonly name: string;
    /** 最偏离静息的那一维（**只进读数，不进提示词**）。 */
    readonly dim: Emotion10Dim;
    /** 该维的偏离量（原始数；**只进读数**）。 */
    readonly deviation: number;
}
/**
 * 情绪档名：取 **|当前值 − 静息值| 最大** 的那一维，该偏离量按同一套 9 档取档 → 档名。
 * 十维里没有任何一维两侧都有值 ⇒ 返回 `null`（调用方据此不写固定句，并在读数里点名）。
 */
export declare function emotionBandNameOf(levels: Readonly<Partial<Record<Emotion10Dim, number>>> | undefined, restingLevels: Readonly<Partial<Record<Emotion10Dim, number>>> | undefined): EmotionBandReading | null;
/** 关系两侧（都可空）＋ 只存的两样（都可空）。 */
export interface AddressFrameRelation {
    /** 「TA是你的什么人」（档案区，标签式 ≤3 条）。 */
    readonly taIsWho?: readonly string[] | undefined;
    /** 「你是TA的什么人」在认知层那条里那个词（形如「女仆」；条目原文是「他认为我是女仆」）。 */
    readonly iAmWho?: string | undefined;
    /** 用户的名字（已有用户侧字段；候选里与它**完全相同**的那条标「姓名」）。 */
    readonly userName?: string | undefined;
    /** 希望她怎么称呼（已有「你怎么称呼TA」标签，≤3 条）。 */
    readonly desiredAddresses?: readonly string[] | undefined;
}
/** 渲染结果：三行（各自可能为空串：空＝这一行不出现）。 */
export interface AddressFrameTexts {
    /** 一 关系句。 */
    readonly relation: string;
    /** 二 候选句（候选串 ＋ 换行 ＋「你也可以用别的」那句；两句一字不改）。 */
    readonly candidates: string;
    /** 三 固定句（`fixed` 模板填两个 9 档名）。 */
    readonly fixed: string;
    /** 三行拼成的整段（直接并进「她和他之间」那一段；都空 ⇒ 空串）。 */
    readonly text: string;
    /** 本轮填进固定句的两个档名（没有固定句 ⇒ `null`；只进读数/断面，不进提示词的字面之外）。 */
    readonly bands: {
        readonly intimacy: string;
        readonly emotion: string;
    } | null;
}
/** 渲染入参。 */
export interface AddressFrameInput extends AddressFrameRelation {
    readonly affection?: Readonly<Partial<Record<string, number>>> | undefined;
    readonly levels?: Readonly<Partial<Record<Emotion10Dim, number>>> | undefined;
    readonly restingLevels?: Readonly<Partial<Record<Emotion10Dim, number>>> | undefined;
}
/**
 * **渲三行**（纯函数）：
 * - 关系句：两侧都有 ⇒ `both`；单边 ⇒ 单边那句；都空 ⇒ `none`（归属与 v2 相同，spec §五）。
 * - 候选句：用户的名字＋「你怎么称呼TA」标签（各自标「姓名」／「昵称」）＋「你也可以用别的」那句；
 *   两样都空 ⇒ **这一行不出现**（不编候选、不写空「他：」）。
 * - 固定句：两个 9 档名都算得出才写（缺值 ⇒ 这一行不出现，读数点名；**不拿默认档顶**）。
 */
export declare function addressFrameTextsOf(input: AddressFrameInput): AddressFrameTexts;
/** 读数（只进报告／断面的一句话；数字与维名在这里可以出现）。 */
export declare function addressFrameNotesOf(input: AddressFrameInput): readonly string[];
