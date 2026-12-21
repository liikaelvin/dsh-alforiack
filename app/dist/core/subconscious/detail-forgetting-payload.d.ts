/**
 * core/subconscious/detail-forgetting-payload.ts —— **细节遗忘载荷**（正文／weight／情绪两维／冲击／巩固级别）
 *
 * ## 出处（逐条）
 * - `team/spec-forgetting.md:12`「算在每个细节上，不写在每个意群上」⇒ 载荷挂在**细节**上，不挂在意群上；
 * - `:13-16` 式：`保留率 = 艾宾浩斯曲线(龄期) × 情绪调制 × 激活叠加`、`m = 1 − 保留率`（曲线本体在
 *   `core/numeric/retention-curve.ts`，本件**只承载输入字段**）；
 * - 简报逐字：「细节载荷结构：正文／weight／情绪标签两维／冲击布尔／巩固级别；τ 与 L 由参数常量算」；
 * - 情绪两维的上限用**既有常量** `EMOTION_TAG_LIMIT`（`./emotion-tag.ts:61-64`，＝2，「最强的 1–2 维」）；
 * - 巩固级别三值校验用**既有件** `core/memory/consolidation-level.ts:21-33` 的 `requireConsolidationLevel`。
 *
 * ## 为什么不加在 `Detail` 上
 * `Detail` 是落盘形状，`assertDetail` 用**严格键集**（`./model.ts:209-219`：`DETAIL_KEYS`／`DETAIL_OPTIONAL_KEYS`）
 * ⇒ 加字段等于改既有落盘形状。而 `weight`／`shock` 在仓里只属于**记忆库条目** `RecallEntry`
 * （`core/memory/evolution.ts:6-14`；尺子 `app/data/memory-schema.json` 的 `blocks.recall`）
 * ——两套结构。故本件做**独立纯数据结构**，与 `Detail` 的关系只是「同一个 `detailId`」。
 *
 * ## 数值纪律
 * 本件**不含任何数值取值**：`weight` 非有限即拒，**不设上下界**（`memory-schema.json` 的 `weight` 是 `range: null`）；
 *   情绪维数上限**只引用**既有常量；巩固级别的 L 点值与 τ 参数一概不在此（在 `retention-curve.ts` 的登记表里，
 *   且**只有 id／理由／出处，没有数**）。
 */
/** 巩固级别的三个合法值（**只作类型**；取值口径在 `core/memory/consolidation-level.ts`，本件不重写）。 */
export type ConsolidationLevel = '普通' | '重要' | '核心';
/**
 * 一个细节的**遗忘载荷**（纯数据；算 `m` 的输入，不是 `m` 的存储）。
 * - `detailId`：指向 `Detail.id`（本件不改 `Detail`、也不校验它是否已入库——定序归调用方）；
 * - `text`：该细节的**原文**（侵蚀的底；本件只存不改）；
 * - `weight`：该细节的权重（有限数即可；`τ = τ₀·(1+a·weight)·(冲击?k:1)` 里的 `weight`）；
 * - `emotionTags`：**情绪标签两维**（1–2 个中文维名；无情绪时用既有标记串 `无情绪标签`，空数组合法）；
 * - `emotionStrength`：**当时情绪强度**（有限数；`team/spec-forgetting.md:29`「当时情绪越强，整条曲线往右拉」的
 *   驱动量。H98 判 F-05「未实现」的直接原因是载荷只有标签、**没有强度** ⇒ 这一格是 F-05 的落点。
 *   **本件不给值域**：spec 只给方向，没给区间 ⇒ 只校验「有限」，不设上下界）；
 * - `shock`：冲击布尔（`true` ⇒ τ 乘 `k`）；
 * - `consolidationLevel`：巩固级别（决定曲线下界 `L`）。
 */
export interface DetailForgettingPayload {
    readonly detailId: string;
    readonly text: string;
    readonly weight: number;
    readonly emotionTags: readonly string[];
    /** 当时情绪强度（有限数；`1 + g·强度` 里的强度，见 `numeric/retention-curve.ts`）。 */
    readonly emotionStrength: number;
    readonly shock: boolean;
    readonly consolidationLevel: ConsolidationLevel;
}
/**
 * 构造并校验一份遗忘载荷：严格键集、`text` 非空、`weight` 有限（**不设上下界**）、
 * `shock` 为布尔、`consolidationLevel` 走既有 `requireConsolidationLevel`（缺字段不许顶成「普通」）。
 * 通过 ⇒ 返回**冻结副本**；任一不满足 ⇒ 抛并点名哪一项。
 */
export declare function makeDetailForgettingPayload(input: unknown): DetailForgettingPayload;
