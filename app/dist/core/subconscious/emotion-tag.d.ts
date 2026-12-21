/**
 * core/subconscious/emotion-tag.ts —— W1「把**当时的情绪**作为**标签**写进这一轮的细节与点」
 * （纯函数·零模型·零时钟·**不存数值**）
 *
 * ## 口径出处（不新造）
 * - 批任务 W1 简报：「每轮写入时，把**当时情绪**作为标签写进该轮的细节与点：取**情绪十维里最强的 1–2 维**，
 *   翻成中文名（复用 `emotion-dimensions.json`），**不存数值**」；「负控制：情绪全为 0 ⇒ 写『无情绪标签』
 *   并按规矩记 gap（不许编）」。
 * - 翻译表**只有一份**：`app/data/emotion-dimensions.json`（生成物，见 `core/prompt/render.ts:LOADER`）。
 *   本件**不写死任何维名**、**不自己解析该文件**——复用 `prompt/render.ts:loadEmotionDimensions`
 *   （判据不复制第二份；缺件／缺名／重 id ⇒ 那边真抛）。
 *   〔H33·A2 订正〕翻译表**只认注入**（`emotionTagsOf(current, dimensions)`）；**没给 ⇒ 抛并点名**
 *   （改前「没给就自己读数据件」已删——那就是模块自己找依赖，不许留默认值兜底）。
 * - 「最强」的**序**：按值降序；**并列按十维次序**（＝翻译表的行序＝`EMOTION_DIMENSIONS` 的次序）。
 *
 * ## 数值纪律（RULES §0.1／§1）
 * - **落盘零数值**：本件产出的是**中文维名字符串**（`喜悦`／`悲伤`…）或标记串 `无情绪标签`；
 *   入参的十维取值**只用于排序**，不进 `Detail`／`MemoryPoint`（读数里也不回吐数值）。
 * - **不设阈值**：「最强」需要一条正／非正的界；本件只用 `> 0`——`emo_*` 的取值域是 0–1 比例
 *   （`numeric/appraisal-emotion.ts:clamp01`），`0` 就是「这一维没有」的端点，**不是拍的阈值**。
 * - **维数上限＝2**：简报原文「最强的 1–2 维」⇒ `EMOTION_TAG_LIMIT = 2`；只有一个维 `> 0` 时就写 1 个（不凑满）。
 * - **未载≠0**：某一维没有给值（`undefined`／非有限数）记进 `unrecordedDims` 读数，**不按 0 顶**、
 *   也不当「没有情绪」（全维未载时 gap 里写明「未载」而不是「全为 0」）。
 *
 * ## 与旧记忆系统的关系
 * 本件不 import 任何 `core/memory/**` 件，不读写旧记忆库（简报「旧件一行不改」）。
 */
import type { EmotionDimension } from '../prompt/render.js';
/** 翻译表一行（`{id,name}`）：原样转出，供调用方注入自己的表（判据仍只有一份）。 */
export type { EmotionDimension };
/**
 * 情绪十维翻译表的**产品落点**（字符串常量，只作装配侧的取值提示与文档；本件不读它）。
 * 〔H33·A2 订正〕本件**不再自己读**这个文件（DEBT B-3 已清）：表必须由装配方注入，缺 ⇒ 抛并点名。
 */
export declare const EMOTION_TAG_DIMENSIONS_FILE = "app/data/emotion-dimensions.json";
/** **无情绪**时写进库里的标记串（简报原文「写『无情绪标签』」；不是维名，也不是数值）。 */
export declare const NO_EMOTION_TAG = "\u65E0\u60C5\u7EEA\u6807\u7B7E";
/** 标签维数上限（简报「最强的 **1–2** 维」；上限是口径，不是阈值）。 */
export declare const EMOTION_TAG_LIMIT = 2;
/** 取进来的一维（读数用：哪一维、什么中文名；**不回吐数值**的对外读数在 `EmotionTagReading.tags`）。 */
export interface EmotionTagTop {
    readonly id: string;
    readonly name: string;
    /** 排序用的原值（只在读数内部可见；**绝不落盘**到 `Detail`／`MemoryPoint`）。 */
    readonly value: number;
}
/** 一次「当时情绪 → 标签」的读数（只报事实）。 */
export interface EmotionTagReading {
    /** **要写进细节与点**的标签：1–2 个中文维名；无情绪时只有 `无情绪标签` 一项。 */
    readonly tags: readonly string[];
    /** 被取中的那 1–2 维（序＝值降序、并列按十维次序）。 */
    readonly strongest: readonly EmotionTagTop[];
    /** 十维里值为 `0`（或负）的维 id（读数）。 */
    readonly zeroDims: readonly string[];
    /** 十维里**没有给值**的维 id（未载≠0）。 */
    readonly unrecordedDims: readonly string[];
    /** 入参里不属于十维的键（读数：来源异常，不参与排序、不写成标签）。 */
    readonly ignoredIds: readonly string[];
    /** 无情绪时的 gap 文本（按规矩记 gap，**不许编**）；有情绪时为 `null`。 */
    readonly gap: string | null;
}
/**
 * **当时情绪（十维取值）→ 标签**。
 *
 * - 只认翻译表里的十维（次序＝表序）；不在表里的键进 `ignoredIds`，**不写成标签**；
 * - 逐维判：有限数 ⇒ 已记录（`> 0` 才算候选；`≤ 0` 进 `zeroDims`）；其余 ⇒ `unrecordedDims`（不按 0 顶）；
 * - 候选按值降序、并列按表序取前 `EMOTION_TAG_LIMIT` 个，翻成中文名 ⇒ `tags`；
 * - **一个候选都没有** ⇒ `tags = [NO_EMOTION_TAG]`，并给出 `gap`（全为 0／全未载／两者混杂，分三种写法）。
 *
 * `current` 必须是对象（`{}` ＝ 一个维都没给 ⇒ 全未载，照样出 `无情绪标签` ＋ gap）。
 *
 * 〔H33·A2 订正〕`dimensions` **必须由调用方注入**；没给 ⇒ 抛并点名 `情绪标签.dimensions`
 * （改前「不给自己读数据件」已删——模块不许自己找依赖，也不留默认值兜底）。
 */
export declare function emotionTagsOf(current: Readonly<Record<string, number>>, dimensions?: readonly EmotionDimension[]): EmotionTagReading;
/** 一条已带标签的细节／点（本件只碰这两个可选字段，其余字段原样透传）。 */
interface Tagged {
    readonly emotionTags?: readonly string[];
}
/** 给一条细节／点补标签（已有标签 ⇒ 原样返回，即「同一个库不重复写」）。 */
export declare function withEmotionTags<T extends Tagged>(item: T, tags: readonly string[]): T;
/** 落盘侧「打标签」的一次结果（只报事实）。 */
export interface EmotionTaggedCounts {
    /** 真写了标签的细节条数。 */
    readonly taggedDetailCount: number;
    /** 真写了标签的点条数。 */
    readonly taggedPointCount: number;
    /** 已经有标签、这次**没重写**的条数（细节＋点；「同一个库不重复写」）。 */
    readonly alreadyTaggedCount: number;
}
/** 本条判据只需要「细节的 `t` 与可选 `emotionTags`」这个形状（不 import `Store`，避免与 `model.ts` 成环）。 */
interface RoundTaggedDetail {
    readonly t: number;
    readonly emotionTags?: readonly string[];
}
/**
 * **同一轮已经落盘的标签**（供同一轮的第二笔写沿用；判据唯一份就是库本身）。
 *
 * 为什么需要它：产品 `/turn` 一轮写两笔——回合末（用户句，`core/pipeline.ts` 传情绪）与出话之后
 * （她的话，`adapters/ui-api.ts` 那一笔手里**没有**情绪格）。**一轮只有一份当时情绪**，两笔若各写一套，
 * 同一轮的细节就会一半带标签、一半不带。本函数只是把**已经写进库的**那一份取回来，不新算、不造值。
 *
 * - 只认**同一个 `now`**（同一轮的时刻；去重键 `(text,t,speaker)` 也用同一份时刻）；
 * - 库里同一 `now` 出现**两组不同**标签 ⇒ 抛（同一轮两份情绪＝数据不一致，不静默择一）；
 * - 一条带标签的都没有 ⇒ `null`（＝本轮没人给情绪，本件不冒充「无情绪」）。
 */
export declare function roundEmotionTagsOf(store: {
    readonly details: readonly RoundTaggedDetail[];
}, now: number): readonly string[] | null;
