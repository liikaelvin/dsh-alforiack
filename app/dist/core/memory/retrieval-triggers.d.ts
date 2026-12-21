/**
 * core/memory/retrieval-triggers.ts —— **检索的四种触发条件**(资产 `记忆系统.md` L281–291 §4.4)
 *
 * ## 本条补的是什么(C 类 · 不必新取值)
 * 改前:`design-diff-memory.md` **#3**／`design-code-pending-master.md` MEM 片
 *   「L280~L290︱N｜四种触发条件:情境匹配／情感共鸣／主动联想／显式请求｜/」——落点栏是 `/`,即**无任何代码落点**;
 *   检索只有 `library.ts` 的 `retrieve()`(「激活值 > 阈值」一条门)。
 * 现在:四条 Trigger **各自有判定函数**,名字与表内四行同字面(不新造名称、不合并成一条)。
 *
 * ## 数值纪律(R9):本文件**不含任何数值**
 * - 「重合」(一)与「共振」(二)的**匹配度形式**文档未载(L285 只说「重合」、L286 只说「共振」)
 *   ⇒ 一律由调用方传入判定回函数;**缺 ⇒ `undetermined`**,**不代拟算法、不补 0**;
 * - 「情感强度」(L210 `0–10`)本文件**只判在场**,不取任何阈值;
 * - **主动联想**是资产 L290「唯一一个由模型而非代码触发」的入口 ⇒ 本文件**只做保真透传**,
 *   绝不自行判定「该不该想起」(否则代码就替模型做了决定)。
 */
import type { Resolved } from '../../types/numeric.js';
/** 四条触发条件的**名称**(原样取自资产 L283–288 的行首字面)。 */
export declare const RETRIEVAL_TRIGGERS: readonly ["情境匹配", "情感共鸣", "主动联想", "显式请求"];
export type RetrievalTrigger = (typeof RETRIEVAL_TRIGGERS)[number];
/** 四点之一的详情(留档用;`modelOnly` 标出「由模型触发」这一条特征)。 */
export interface TriggerSpec {
    readonly trigger: RetrievalTrigger;
    readonly mechanism: string;
    readonly modelOnly: boolean;
}
/**
 * 四条触发条件表(资产 L283–288)。
 * 只有「主动联想」的 `modelOnly` 为 `true` —— 依据 L290–291
 * 「第三种是唯一一个**由模型而非代码触发**的检索入口」。
 */
export declare const RETRIEVAL_TRIGGER_SPECS: readonly TriggerSpec[];
/** 对照用:哪些条目**没有**「关联标签」/「情感标签」⇒ 该条触发函数无从判定(如实列名,不按 false 处理)。 */
export interface MissingFieldList {
    readonly without: readonly string[];
}
/** 「情境匹配」的判定输入(形式未载 ⇒ 全部由调用方给)。 */
export interface ContextMatchInput {
    /** 当前触发检索的**输入关键词**(L285「当前输入」)。 */
    readonly inputKeywords: readonly string[];
    /** 「重合」的**判定回函数**(形式文档未载 ⇒ 不代拟);缺 ⇒ `undetermined`。 */
    readonly overlaps?: (memoryTags: readonly string[], inputKeywords: readonly string[]) => boolean;
}
/** 「情境匹配」结果:命中条目 ＋ 因**无关联标签**而无法判定的条目(两类分开,不混)。 */
export interface ContextMatchOutcome extends MissingFieldList {
    readonly triggered: readonly string[];
}
/**
 * **一 · 情境匹配**(L285「当前输入与记忆的『关联标签』重合」)。
 *
 * - 无「关联标签」的条目 ⇒ 进 `without`(它**不是**「不匹配」,是**无从判定**);
 * - `overlaps` 缺 ⇒ 整个函数返回 `undetermined`(`mem_context_overlap`)——「重合」的形式未载。
 */
export declare function matchByContext(library: readonly {
    readonly id: string;
    readonly associationTags?: readonly string[];
}[], input: ContextMatchInput): Resolved<ContextMatchOutcome>;
/** 「情感共鸣」的判定输入。 */
export interface EmotionalResonanceInput {
    /** 当前情绪的标签集合(10 维情绪指纹的**简写**命名;**至少一项**,否则共振无从谈起)。 */
    readonly currentEmotionLabels: readonly string[];
    /** 「共振」的**判定回函数**(形式文档未载 ⇒ 不代拟);缺 ⇒ `undetermined`。 */
    readonly resonates?: (memoryTag: string, currentEmotionLabels: readonly string[]) => boolean;
}
/** 「情感共鸣」结果:`0 维` 与 `1 维` 各自列名(与前批「没标签／强度为 0 不是同一件事」同纪律)。 */
export interface EmotionalResonanceOutcome extends MissingFieldList {
    readonly triggered: readonly string[];
}
/**
 * **二 · 情感共鸣**(L286「当前情绪与记忆的『情感标签』共振」)。
 *
 * - 无「情感标签」的条目 ⇒ 进 `without`;
 * - 当前情绪**空集** ⇒ `undetermined`(没有可共振的对象 —— 不是「没有共鸣」);
 * - `resonates` 缺 ⇒ `undetermined`。**本文件不代拟共振算法,也不引入任何阈值。**
 */
export declare function matchByEmotion(library: readonly {
    readonly id: string;
    readonly emotionalTag?: string;
}[], input: EmotionalResonanceInput): Resolved<EmotionalResonanceOutcome>;
/** 「主动联想」载荷:模型给出的条目 id ＋ 理由留档。 */
export interface ActiveAssociationPayload {
    readonly entryIds: readonly string[];
    readonly rationale: string;
}
/**
 * **三 · 主动联想**(L287「模型在推演时自行判断」)。
 *
 * ⚠️ 本函数**只做保真透传**:资产 L290 明写它是「唯一一个**由模型而非代码**触发」的入口
 * ⇒ 代码**不得**在此加任何 gating(加 gating ＝ 代码替模型判「该不该想起」)。
 * 两条拒收:`rationale` 空串(要留「为什么想起」的痕迹);`entryId` 空串或重复。
 */
export declare function matchByModel(payload: ActiveAssociationPayload): readonly string[];
/**
 * **四 · 显式请求**(L288「用户 明确提及过去的事」)。
 *
 * 判据＝用户消息里出现**时间指代词**(「过去／以前／上次／那天／当时／还记得／想起／那次」)
 * —— 该词表取自本条资产的**原样句**「明确提及**过去的事**」,是**词表**不是**数值**
 * (R9 数值纪律只管系数/阈值;此处不引入任何阈值,只做子串在场判定)。
 * ⚠️ 这是**必要条件的近似**:命中 ≠ 一定是显式请求 ⇒ 代码只**提出候选**,
 *   是否按显式请求检索**仍由调用方/模型裁**(与「不许替模型裁」同纪律)。
 */
export declare const PAST_REFERENCE_MARKERS: readonly ["过去", "以前", "上次", "那天", "当时", "还记得", "想起", "那次"];
export interface ExplicitRequestOutcome {
    readonly matched: boolean;
    readonly matchedMarkers: readonly string[];
    /** 本判据的定位声明(必须随产出报出:它是必要条件近似,不是判定)。 */
    readonly judgmentKind: string;
}
export declare const EXPLICIT_REQUEST_JUDGMENT_KIND = "\u5FC5\u8981\u6761\u4EF6\u8FD1\u4F3C(\u8BCD\u8868\u53D6\u81EA\u8D44\u4EA7 L288 \u539F\u6837\u53E5\u300C\u660E\u786E\u63D0\u53CA\u8FC7\u53BB\u7684\u4E8B\u300D);\u547D\u4E2D\u53EA\u4F5C\u5019\u9009,\u4E0D\u662F\u300C\u4E00\u5B9A\u6309\u663E\u5F0F\u8BF7\u6C42\u68C0\u7D22\u300D\u7684\u5224\u5B9A";
export declare function matchByExplicitRequest(userMessage: string): ExplicitRequestOutcome;
