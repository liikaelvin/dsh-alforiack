/**
 * core/subconscious/topic-sleep.ts —— **睡眠整理话题**（H173：合并／闭合／概念候选／弱话题标记）
 *
 * ## 本件只做睡眠侧，实时侧一条判据都不改
 * 实时侧（`./topic-index.ts`，H172·tp）只做「登记＋指向三步」，一条话题＝一条记录＋一串事件点 id；
 * **归并放睡眠**（所有者口径）。本件是那一段：输入＝既有话题表 ＋「事件点 id → 结果类型」的**注入表**，
 * 输出＝新话题表 ＋ 逐条读数；`topic-index.ts` 的取名／指向／查询**一行不改**。
 *
 * ## 四条口径（逐条带出处，不自定数值）
 * | # | 做什么 | 出处（本 run 任务单原文） |
 * |---|---|---|
 * | ① 合并 | 名字相同或别名互通 ⇒ 合并为一条：事件指针合并去重、`hits` 相加、`firstAt` 取早 | 「合并重复：名字相同或别名互通 ⇒ 合并为一条（事件指针合并、hits 相加、firstAt 取早）」 |
 * | ② 闭合 | 话题下有「有结果的事件」（`result !== '日常'`）⇒ `closed`，否则 `open` | 「闭合判定：同一话题下出现'有结果的事件'（事件 result≠日常）⇒ state='closed'，否则 open」 |
 * | ③ 概念 | 事件数 **≥3** 且结果类型**一致**（全为同一种非日常结果）⇒ 一条概念候选 | 「统计出概念：同一话题下事件数 ≥3 且结果类型一致（如全为落空/全为兑现）⇒ 生成一条概念候选记录」 |
 * | ④ 弱话题 | 只指向 1 个事件且 `hits === 1` ⇒ 标记 `weak`（**不删**） | 「清理：只指向 1 个事件且 hits=1 的话题 ⇒ 标记 weak（不删）」 |
 *
 * 数字只有两个来源：任务单原文（`≥3`、`1` 个事件、`hits === 1`）与既有闭集
 * （`event-points.ts:EVENT_RESULT_PRIORITY` 的五类结果）。本件**不新增**阈值、不调模型、不读时钟／文件／环境。
 *
 * ## 结果类型从哪来（结构性说明，必读）
 * 事件点的 `MemoryPoint` **不带**结果类型（结果只在事件层 `describeSceneEvents`／`growSceneEvents` 的
 * `decisions` 里）。为了不改事件层判据，本件**不重算事件层**：结果类型由调用方注入
 * `resultByEventPointId: ReadonlyMap<string, EventResultKind>`（`sleep-settle.ts` 用第②步
 * 「整理一轮」的 `decisions` 现成读数填）。注入表里**没有**的事件 id ⇒ 该事件「结果未知」：
 * 不参与闭合、不参与概念（`skippedConcepts.reason === 'unresolved-event'`），**不猜**。
 *
 * ## 团队构造（可调；均在 `app/reports/h173-topic-sleep.md` 申报）
 * 1. **合并后保留哪条**：`firstAt` 最小者；同刻按话题 id 码位序取最小（确定性；不是语义判断）。
 * 2. **合并后的字段**：`name`＝保留条的 `name`；`aliases`＝组内所有 `name`／`aliases` 去重后
 *    **去掉保留条的 `name`**、按码位序排序；`eventPointIds`＝保留条在前、其余按原序并入并去重；
 *    `lastAt`／`hits`＝取最大／求和（任务单只点了 `hits`／`firstAt`，其余按「合并」的最保守读法）。
 * 3. **保留条的 `id` 不变**（不按名字重算 `tp:<name>`）⇒ 合并后 id 与 `tp:<name>` 规则可能分叉；
 *    改 id 会让已有指向失效，故不改（见报告未决项）。
 * 4. **`weak` 是派生标记**：每次睡眠重算；不成立时**不落键**（不是粘性标记，也不另开集合）。
 * 5. **概念候选只在读数里**（`{topicId, statement, basedOnEventIds, counts}` 逐字段照任务单）；
 *    **不落 Store、不新建集合**：任务单没说这些候选要不要持久化，属所有者口径（报告未决项）。
 * 6. **`statement` 模板**：`` `${name}：${结果类型} ${次数} 次` ``——`name` 是话题自己的名字（数据里就有），
 *    数字是 `counts` 里的真值；模板**不写**任何数据里没有的主语／谓语。
 *    〔口径冲突已上报〕任务单的例子「他答应的事：兑现 4 次，落空 3 次」是**两种结果类型混排**，
 *    与同一句的「结果类型一致」互斥；本件按**判据**（一致）实现，见报告未决项。
 *
 * ## 纪律
 * - 纯函数：`(Store, 注入表) → (新 Store, 新话题表, 读数)`；不读时钟／文件／环境／随机、不调模型；
 * - 入参 `Store` 一个字段都不改（只换 `topics`，走 `model.ts:storeWithTopics`）；
 * - 不静默：形状不符即抛并点名；空集写空集（`[]` 与 `0`，不省略键）。
 */
import { type Store, type Topic, type TopicState } from './model.js';
import { type EventResultKind } from './event-points.js';
/** 概念的成立下限：同一话题下事件数 ≥3（任务单原文，不是本件自定阈值）。 */
export declare const TOPIC_CONCEPT_MIN_EVENTS = 3;
/** 「弱话题」的事件指向上限：1 个（任务单原文）。 */
export declare const TOPIC_WEAK_MAX_EVENTS = 1;
/** 一条合并的读数（外部仪器可复算：保留谁、并进谁、并完指向是什么）。 */
export interface TopicMergeRead {
    readonly keptId: string;
    readonly mergedIds: readonly string[];
    readonly eventPointIds: readonly string[];
    readonly hits: number;
    readonly firstAt: number;
    readonly lastAt: number;
}
/** 一条闭合的读数（`decidingEventPointIds` ＝ 判 closed 的那些「有结果的事件」）。 */
export interface TopicClosureRead {
    readonly topicId: string;
    readonly state: TopicState;
    readonly decidingEventPointIds: readonly string[];
}
/** 概念候选记录（字段逐字照任务单：`{topicId, statement, basedOnEventIds, counts}`）。 */
export interface ConceptCandidate {
    readonly topicId: string;
    readonly statement: string;
    readonly basedOnEventIds: readonly string[];
    readonly counts: Readonly<Record<EventResultKind, number>>;
}
/** 概念没成立的原因（只在事件数已达下限时才记，避免把「事件太少」写成噪声）。 */
export type ConceptSkipReason = 'unresolved-event' | 'no-result' | 'mixed-results';
export interface ConceptSkipRead {
    readonly topicId: string;
    readonly reason: ConceptSkipReason;
}
/** 一次睡眠整理话题的读数（空集写空集；每项都留名）。 */
export interface TopicSleepReading {
    readonly topicsBefore: number;
    readonly topicsAfter: number;
    readonly merges: readonly TopicMergeRead[];
    readonly closures: readonly TopicClosureRead[];
    readonly concepts: readonly ConceptCandidate[];
    readonly skippedConcepts: readonly ConceptSkipRead[];
    /** 被标 `weak` 的话题 id（**不删**，仍在 `topics` 里）。 */
    readonly weak: readonly string[];
}
/** 整理的结果：新 `Store` ＋ 新话题表 ＋ 读数（原 `Store` 不动）。 */
export interface TopicSleepResult {
    readonly store: Store;
    readonly topics: readonly Topic[];
    readonly reading: TopicSleepReading;
}
/** 注入：事件点 id → 结果类型（来源＝`growSceneEvents` 的 `decisions`；本件不重算事件层）。 */
export interface TopicSleepRequest {
    readonly resultByEventPointId: ReadonlyMap<string, EventResultKind>;
}
/**
 * **睡眠整理话题**：合并 → 闭合／概念／弱标记（顺序即依赖：先合并，后按合并后的指向判其余三条）。
 *
 * 结果类型只从注入表取；注入表里没有的事件 = 结果未知（不参与闭合与概念，读数里点名）。
 */
export declare function consolidateTopics(store: Store, request: TopicSleepRequest): TopicSleepResult;
/**
 * 未到长睡眠时的**空读数**（五步整段不发生 ⇒ 话题一条不动）：`topicsBefore === topicsAfter`，
 * 四张清单皆空。**不做任何判**（不扫话题、不猜状态），只如实报当前条数。
 */
export declare function noopTopicSleepReading(store: Store): TopicSleepReading;
