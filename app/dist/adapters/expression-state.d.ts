/**
 * adapters/expression-state.ts —— **表达层两段的断面取数口**（run R18 接线件；适配层）
 *
 * ## 为什么要有这一件
 * `core/reply.ts` 拼「她此刻」「她和他之间」两段要的**静息值**与**上轮十维**都**不在 `readings` 里**：
 * - `s6` 只交 `levels`／`instantSurprise`／`nextState`…，静息值不随段产出；
 * - 静息值是**断面视图按 `classId` 现算**的那份（`preset-gen:restingOf`，`B2` 起不落盘），
 *   上轮十维＝**回合开始时**断面 `character.emotion` 的当前值。
 * ⇒ 取数只能发生在**入口**（这里），core 不许去读运行时的断面文件路径。
 *
 * ## 单一事实源（不另写第二套式子）
 * - 静息值：`adapters/preset-feed.ts:presetParams`（内部唯一调用 `preset-gen:restingOf`）；
 * - 上轮值：`core/snapshot.ts:readSnapshot` 的 `character.emotion`（**回合开始前**读；本件只搬数、不改数）。
 *
 * ## 读不出来怎么办（**不阻断回复**）
 * 缺 `classId`／`preset`／`restingOf` 抛（如预设待定维里有静息维）／断面坏 ⇒ **不抛给调用方**：
 * 返回 `{ gaps }`，`restingLevels` 缺席 ⇒ `core/reply.ts` 把两段留空并记 `expressionGap`，回复照常。
 */
import { type Emotion10Dim } from '../core/emotion10.js';
/** 取数结果：能取到的几样 ＋ 取不到时的原因（**都不是抛**，见文件头）。 */
export interface ExpressionStateReading {
    /** 十维静息值（`core/init/preset-gen.ts:restingOf` 那九维；〔R44〕断面侧十维静息的第十维 `emo_relief` 由
     *  `core/init/snapshot-emotion.ts:restingTenOf` 补，本件的取数口 `preset-feed` 只给矩阵那九维，不在这里编）。 */
    readonly restingLevels?: Readonly<Partial<Record<Emotion10Dim, number>>>;
    /** 上轮十维（回合开始时的断面当前值）。 */
    readonly prevLevels?: Readonly<Partial<Record<Emotion10Dim, number>>>;
    /**
     * 〔R22〕**断面里真实存在的维**（`character.emotion` 的数值键 ∩ 十维）。
     * 渲染侧只许渲染这些维：`levels`（s6 本轮值）里多出来的键——典型例子是动力学占位的
     * `emo_relief`——一律不渲染，读数里记 `skipped`。断面读不出 ⇒ 缺席（调用方不做过滤）。
     */
    readonly truthDims?: readonly Emotion10Dim[];
    /**
     * 〔R57〕**感情快照**（断面 `character.affection` 的数值键，原样搬）：称呼三行的固定句要「感情里的亲密」
     * （`aff_intimacy` → 9 档档名）。缺 ⇒ 缺席（固定句不写、读数点名；**不拿默认档顶**）。
     */
    readonly affection?: Readonly<Record<string, number>>;
    /** 取数缺口（逐条人话；调用方原样记进 `expressionGap`）。 */
    readonly gaps: readonly string[];
}
/**
 * 从**断面文件**取表达层要的两样数（回合开始前调一次；本件不写盘、不改断面）。
 *
 * @param file 断面文件路径（入口的 `config.snapshotPath ?? SNAPSHOT_FILE`）
 */
export declare function expressionStateOfSnapshot(file: string): ExpressionStateReading;
