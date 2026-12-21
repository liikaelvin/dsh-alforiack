/**
 * core/subconscious/model.ts —— 记忆 v2「心云」数据模型（第一批／S1；口径＝批任务 S1 简报）
 *
 * ## 出处（不新造口径）
 * - `team/memory-v2-structure.md` §一：保存单位＝原文，计量单位＝意群；§四：情景＝一次相处，成云＝共享情境标记＋无中断；
 *   §五：记忆点＝最小单位是一个意群，分 `sense`／`sentence`／`concept` 三层，带触点集／绑定／强度（＝比例）／最近点亮时刻；
 *   §三：绝对时间只用于算遗忘；§七：侵蚀按每条细节自己的 Δt（`f` 为 0–1 比例）。
 * - 批任务 S1 简报：五个类型（`SenseGroup`／`Detail`／`MemoryPoint`／`Scene`／`Store`）＋构造函数；
 *   **本阶段不落盘**；纯函数、零副作用。
 *
 * ## 本件只做形状与构造（不实现逻辑）
 * 本件**不含**：切分（S2 的 `sense-group.ts`）、入库与成云（S3 的 `ingest.ts`）、落盘、读盘、
 * 读系统时钟、读环境变量、调模型。构造与校验以外的运算一律在本件之外。
 *
 * ## 数值纪律（RULES §0.1「单一事实源」／§1「自陈不算」）
 * - 本件**不出现任何拍的常数**：`f` 的取值域 `0–1`、`hitCount ÷ seenCount` 的「比例」口径均来自上引设计件；
 *   校验里出现的 `0`／`1` 是**区间端点**，不是阈值。
 * - 时刻 `t`／`opensAt`／`lastLitAt` 一律**由调用方给**（绝对时刻，单位由调用方统一），本件不取 `Date.now()`。
 * - 「强度」不在此计算（它是派生比例，不存成字段；字段只有 `hitCount`／`seenCount` 两个计数）。
 *
 * ## 校验口径
 * 构造 = **先校验再冻结**：键必须**逐字齐全且不多键**（同仓 `core/cache/types.ts` 风格），
 * 不合法则抛 `[subconscious] …`，**不兜底、不补默认值、不静默去重**（重复项视同错误，交由调用方说清）。
 *
 * ## 〔H107·tm〕新增可选键：`Detail.source`（第三条可选键）
 * `team/spec-context-retrieval.md:93`「一条链：**思考 → 一句结论 → 进记忆（来源＝thinking）**」⇒ 细节需要一个
 * **来源**格。原提案「记忆细节来源字段加一个 `thinking` 值」在本仓**没有现成字段可加**（`DETAIL_KEYS` 里没有来源格）
 * ⇒ 按 W1 加 `emotionTags` 的同一手法**新增可选键**：旧库没有这个键**必须仍读得进**（进 `DETAIL_OPTIONAL_KEYS`）。
 * - **取值域本件不封闭**：`team/spec-cognition-todo.md:18` 明写「来源有哪几种……**未获确认**」⇒ 本件只校验
 *   「非空串」，并把**已登记的那一个值**放在常量 `DETAIL_SOURCE_THINKING`；其余取值待所有者裁定（不改判据）。
 * - 缺这个键 ＝ 这条细节**没有来源记录**（旧库／写入侧没给）⇒ **不带、不补默认值**（不拿 `'user'` 之类顶上）。
 *
 * ## 〔H91·fw〕第二个可选键：`Detail.forgetting`
 * `team/spec-forgetting.md:12`「算在每个细节上，不写在每个意群上」⇒ 遗忘载荷挂在 `Detail` 上，
 * 与 W1 的 `emotionTags` **同一手法**（可选键、旧库照读、`assertKeysWithOptional`）：
 * - 三个字段：`weight`／`shock`／`consolidationLevel`（**没有数值口径**：巩固级别走既有
 *   `core/memory/consolidation-level.ts` 的三值校验，`weight` 只判有限数，**不设上下界**）；
 * - 情绪标签**不在这里**（在 `emotionTags`，由写入侧的 H19 路径写；本件不代拟「无情绪」）；
 * - 缺这个键 ＝ 这条细节还没有载荷（旧库／写入侧没注入）⇒ **不带、不补默认值**。
 *
 * ## 〔H172·tp〕第五个集合：`Store.topics`（派生结构，不占 schema 版本）
 * 话题＝**一条记录＋指向**（所有者口径）；旧库（四键）没有这个键 ⇒ `assertStore` 走 `assertKeysWithOptional`
 * 放行、`storeTopics` 归一到空表；写入一律走 `storeWithTopics`（校验＋冻结）。事件登记与指向判定在
 * `./topic-index.ts`，本件只提供形状、构造与两个 Store 级操作。
 */
import type { ConsolidationLevel } from './detail-forgetting-payload.js';
/**
 * 一个意群。**只用来量**（烂度／注意力份额），不承担存储与检索（设计件 §一）。
 * - `text`：意群原文（**不得改写**；见下 `start/end` 不变式）；
 * - `start`／`end`：它在所属 `Detail.text` 里的**字符偏移**，左闭右开；
 * - `sentenceId`：所属句子（＝`Detail.id`）；
 * - `t`：绝对时刻（调用方给，单位由调用方统一）；
 * - `f`：烂度，`0–1` 比例（设计件 §七「侵蚀」，端点来自设计件，本件不设阈值）；
 * - `scopes`：该意群自带的情景标记集（谁在场／在哪儿／在做什么／天光如何；设计件 §四）。
 */
export interface SenseGroup {
    readonly text: string;
    readonly start: number;
    readonly end: number;
    readonly sentenceId: string;
    readonly t: number;
    readonly f: number;
    readonly scopes: readonly string[];
}
/**
 * 断言一个值**确实是**意群，并检查两条硬不变式：
 * ① `0 ≤ start ≤ end` 且均为整数；② `end - start === text.length`（**原文即细节，不许重写、不许补字**）。
 */
export declare function assertSenseGroup(value: unknown): asserts value is SenseGroup;
/**
 * 构造意群：校验通过后返回**冻结副本**（数组另拷贝，避免外部改到内部）。
 * 不合 ⇒ 抛；不补 `f`、不截断 `text`、不去重 `scopes`。
 */
export declare function makeSenseGroup(input: SenseGroup): SenseGroup;
/**
 * 一条细节＝**一句话的原文**（设计件 §〇-1「所有细节都收进空间」：不丢弃、不摘要）。
 * - `id`：句子 id（同时是意群的 `sentenceId`）；
 * - `text`：整句原文；
 * - `t`：绝对时刻（调用方给）；
 * - `speaker`：谁说的（「她」／「世界」／具体人）；标签取值由调用方给，本件不造枚举；
 * - `senseGroupIds`：这句切出的意群 id 集（顺序＝切分顺序）；
 * - `emotionTags`：**这一句写下时的情绪标签**（W1；1–2 个中文维名，无情绪时是标记串 `无情绪标签`）。
 *   **可选**：没有这个键＝这条细节还没有情绪记录（老库、或写入侧没给当时情绪）；**只存标签、不存数值**。
 */
export interface Detail {
    readonly id: string;
    readonly text: string;
    readonly t: number;
    readonly speaker: string;
    readonly senseGroupIds: readonly string[];
    readonly emotionTags?: readonly string[];
    /**
     * 〔H107·tm〕**来源**（可选；取值域未载，见文件头该段）。
     * 已登记的值：`DETAIL_SOURCE_THINKING`（＝`'thinking'`，思考结论，`team/spec-context-retrieval.md:92-93`）。
     */
    readonly source?: string;
    readonly forgetting?: DetailForgettingFields;
}
/**
 * 〔H107·tm〕**已登记的唯一来源取值**：`thinking`（`team/spec-context-retrieval.md:93` 原样句
 * 「进记忆（来源＝thinking）」）。**不是**完整枚举——其余取值待所有者裁定（`spec-cognition-todo.md:18`）。
 */
export declare const DETAIL_SOURCE_THINKING = "thinking";
/**
 * 〔H91·fw〕一条细节的**遗忘载荷**（算 `m` 的输入，不是 `m` 的存储）：
 * - `weight`：权重（有限数即可；**不设上下界**——`memory-schema.json` 的 `weight` 是 `range: null`）；
 * - `shock`：冲击布尔（`τ` 是否乘冲击倍率）；
 * - `consolidationLevel`：巩固级别（决定曲线下界 `L`；三值口径在 `core/memory/consolidation-level.ts`）。
 *
 * 数值纪律：本件**不含任何取值**——三个字段一律由**入库调用方注入**（`IngestRequest.forgetting`），
 * 缺则不带（不造值、不留占位）。
 */
export interface DetailForgettingFields {
    readonly weight: number;
    readonly shock: boolean;
    readonly consolidationLevel: ConsolidationLevel;
}
/** 断言一个值确实是细节（键齐、`text` 非空、`senseGroupIds` 无重复）。 */
export declare function assertDetail(value: unknown): asserts value is Detail;
/** 构造细节：校验后冻结；不摘要、不切碎、不改写原文。 */
export declare function makeDetail(input: Detail): Detail;
/** 记忆点层级（设计件 §五「分层独立维护」；**层内不跨层合并**）。 */
export type MemoryLevel = 'sense' | 'sentence' | 'concept';
/**
 * 绑定目标：**只往下绑**（概念层→整句层→意群层→原文里的意群；设计件 §五「每层只向下一层负责」）。
 * - `{ detailId }`：绑到一条原文细节；
 * - `{ pointId }`：绑到下一层的记忆点。
 * 形状不同即种类不同（不另加 `kind` 字段，保证与简报逐字同形）。
 */
export type MemoryBinding = {
    readonly detailId: string;
} | {
    readonly pointId: string;
};
/**
 * 一个记忆点。
 * - `text`：它自己的文本（意群原文／合并后的多个意群原文拼接／概念认定；**拼接不重写**，设计件 §十二-2）；
 * - `level`：`sense`｜`sentence`｜`concept`；
 * - `touchpoints`：**字面**触点集（靠命中积累，不做同义词扩充；设计件 §五）；
 * - `bindings`：它绑着的那批细节／下层点；
 * - `hitCount`／`seenCount`：被点亮次数／被碰到次数——**强度＝hitCount ÷ seenCount**（派生，不存字段，不设衰减常数）；
 * - `lastLitAt`：最近点亮时刻（序）；**从未点亮**＝`null`（不发明哨兵数）；
 * - `emotionTags`：**这个点长出／被强化那一轮的情绪标签**（W1；1–2 个中文维名，无情绪时是 `无情绪标签`）。
 *   **可选**：没有这个键＝这个点还没有情绪记录（老库、或补标签那一步没跑到）；**只存标签、不存数值**。
 */
export interface MemoryPoint {
    readonly id: string;
    readonly text: string;
    readonly level: MemoryLevel;
    readonly touchpoints: readonly string[];
    readonly bindings: readonly MemoryBinding[];
    readonly hitCount: number;
    readonly seenCount: number;
    readonly lastLitAt: number | null;
    readonly emotionTags?: readonly string[];
}
/**
 * 断言一个值确实是记忆点，并检查不变式：
 * `0 ≤ hitCount ≤ seenCount`（因为强度＝`hitCount ÷ seenCount`，是比例，必落在 0–1）。
 */
export declare function assertMemoryPoint(value: unknown): asserts value is MemoryPoint;
/** 构造记忆点：校验后冻结；不补触点、不推强度、不动 `lastLitAt`。 */
export declare function makeMemoryPoint(input: MemoryPoint): MemoryPoint;
/**
 * 一个情景＝**一次相处**（设计件 §四：从她察觉你在起，到情境中断为止）。
 * 情景只做一件事：把细节吸成一朵云；云里谁留谁烂由细节自身与记忆点决定。
 * - `id`：情景 id；
 * - `opensAt`：这次相处的起始绝对时刻（调用方给；**不开区间**——结束时刻不在此记录，中断与否由调用方判）；
 * - `marks`：情境标记集（谁在场／在哪儿／在做什么／天光如何）；
 * - `detailIds`：吸进这朵云的细节（顺序＝入库顺序）。
 */
export interface Scene {
    readonly id: string;
    readonly opensAt: number;
    readonly marks: readonly string[];
    readonly detailIds: readonly string[];
}
/** 断言一个值确实是情景（键齐、标记与细节 id 均无重复）。 */
export declare function assertScene(value: unknown): asserts value is Scene;
/** 构造情景：校验后冻结；不算相关性、不判中断（那是 S3 的事）。 */
export declare function makeScene(input: Scene): Scene;
/**
 * 〔H172·tp〕一条话题＝**一条记录＋指向**（所有者口径：不搞归并算法，归并放睡眠）。
 *
 * 它是**派生结构**（事件点长出来之后才登记），**不占 schema 版本**；旧库没有 `Store.topics` 仍读得进。
 * - `name`：话题名（从事件触点的名词性成分里取第一枚；一枚都取不到 ⇒ 该事件不进话题层，不硬造）；
 * - `aliases`：同一事件取到的其余 1–2 枚名词（指向判定第②步用；**指向既有话题时不追加**——不做归并）；
 * - `eventPointIds`：指向这条话题的事件点 id（**主键列表**，按登记序）；
 * - `firstAt`／`lastAt`：首次／最近一次登记的时刻（由调用方给的 `now` 取 min／max；本件不取时钟）；
 * - `hits`：被登记次数（新建＝1；指向＝+1）；
 * - `state`：`open`＝实时侧仍在收；`closed`＝睡眠侧收口（本单实时侧只写 `open`）。
 * - `weak`（可选，H173 睡眠整理）：**弱话题标记**——「只指向 1 个事件且 `hits === 1`」⇒ 置 `true`（**不删**）。
 *   它是**派生的**（每次睡眠按当时判据重算，不是粘性标记）⇒ 不成立时**不写这个键**；实时侧产出的话题没有
 *   这个键仍必须读得进（走 `assertKeysWithOptional`，同 `emotionTags` 先例）。
 */
export type TopicState = 'open' | 'closed';
export interface Topic {
    readonly id: string;
    readonly name: string;
    readonly aliases: readonly string[];
    readonly eventPointIds: readonly string[];
    readonly firstAt: number;
    readonly lastAt: number;
    readonly hits: number;
    readonly state: TopicState;
    /** 〔H173〕弱话题标记（派生；不成立时缺键）。 */
    readonly weak?: boolean;
    /**
     * 〔H176·v3〕指向本话题的**期待** id（期望＝事件没见「合」就关了）；不成立时缺键。
     * 走可选键 ⇒ 旧话题（无此键）读盘不抛，见 `TOPIC_OPTIONAL_KEYS`。
     */
    readonly expectationIds?: readonly string[];
    /**
     * 〔H274·dp〕本话题收集到的**事件主旨**集合（流式归并的比较面；只追加、不回改历史）。
     * 旧话题没有这个键仍读得进。
     */
    readonly gists?: readonly string[];
    /** 〔H274·dp〕指向本话题的**事件 id**（H176 `Event`，时段内事件）；与 `eventPointIds` 是两套 id。 */
    readonly eventIds?: readonly string[];
}
/** 断言一个值确实是话题（键齐、名/别名/指向非空串且去重、时刻有限、`state` 闭集、可选 `weak` 为布尔）。 */
export declare function assertTopic(value: unknown): asserts value is Topic;
/** 构造话题：校验后冻结；不补名、不并别名、不排序指向；`weak` 只在给定时落键。 */
export declare function makeTopic(input: Topic): Topic;
/**
 * 事件的状态：`closed`＝期间见过「兑现」；`open`＝没见过（⇒ 关的时候要生成一条期待）。
 *
 * 所有者口径（H274 简报逐字）：「事件（时段内：提事开 · 兑现关）」
 * ⇒ **「兑现」只是状态标记，不是边界**；边界由下一个「提事」触发。
 */
export type EventState = 'open' | 'closed';
/**
 * 〔H176·v3／H274·dp〕一个事件＝**时段内**由「提事」开启、由下一个「提事」（或时段断／收口）关闭的句子序列。
 *
 * **硬校验：事件不跨时段**——`daypartKey` 非空串，且 `sentenceIds` 里每一句的时段键都必须等于它
 * （用 `assertEvent(value, daypartKeyOf)` 逐句断言；切分器每次 `push` 都带着这条断言跑）。
 * 本件不生成 id、不取时钟（`startAt`／`endAt` 由调用方给）、不判提事／兑现（判据在 `./event-segmenter.ts`）。
 *
 * 〔H274·dp〕由「情景」改「时段」：`sceneId` → `daypartKey`（`dayKey#daypart`，见 `daypart.ts`）；
 * 新增 `gist`（事件主旨，一句：这里发生了什么）。旧库只有 `sceneId` 的事件仍**读得进**（见 `assertEvent`），
 * 下一次回合末重放会被新形状全量替换。
 */
export interface Event {
    readonly id: string;
    /** 时段键（`dayKey#daypart`；H274 取代 `sceneId`）。 */
    readonly daypartKey: string;
    readonly sentenceIds: readonly string[];
    readonly state: EventState;
    readonly startAt: number;
    readonly endAt: number;
    /** 话题键（事件首句首次取到的内容名词；取不到 ⇒ `null`）。 */
    readonly topicKey: string | null;
    /** 〔H274〕事件主旨：一句「这里发生了什么」（提事句首个分句的原文片段；不调模型、不改写）。 */
    readonly gist: string;
}
/**
 * 断言一个值确实是事件。`daypartKeyOf` 给了就**逐句**核对「这句属于本事件的时段」（跨时段即抛）；
 * 不给则只验形状（读旧库路径不强制，避免调用方为了读盘去准备映射）。
 *
 * 〔H274〕旧形状（只有 `sceneId`）仍接受：事件表是派生结构，重放会全量换新；
 * 但新写入（`makeEvent`）只产 `daypartKey`，不再写 `sceneId`。
 */
export declare function assertEvent(value: unknown, daypartKeyOf?: (sentenceId: string) => string): asserts value is Event;
/**
 * 构造事件：校验（含可选的逐句时段核对）后冻结；不排序句子、不补话题键、不改写主旨。
 * 新写入只产 `daypartKey`＋`gist`；旧调用方若仍用 `{sceneId}`（H176 旧自检），按旧形状原样构造，
 * **不落 `daypartKey: undefined`**（否则 `storeWithEvents` 会把空键当新形状读）。
 */
export declare function makeEvent(input: Event, daypartKeyOf?: (sentenceId: string) => string): Event;
/**
 * 〔H176·v3〕一条期待＝一个**没见「合」就关了**的事件留下的「等下文」。
 *
 * - `eventId`：产生它的那个事件（必填——「没合上」是事件的性质）；
 * - `topicId`：挂到的话题；**无话题时 `null`**（先挂事件，等话题层建成再牵线）；
 * - `text`：期待内容（由该事件的「启」句原文跨度取，不改写、不扩同义）；
 * - `sentenceIds`：依据句（事件内的句子；至少 1 句）。
 */
export interface Expectation {
    readonly id: string;
    readonly eventId: string;
    readonly topicId: string | null;
    readonly text: string;
    readonly sentenceIds: readonly string[];
    readonly at: number;
}
/** 断言一个值确实是期待（形状；挂载关系由切分器保证）。 */
export declare function assertExpectation(value: unknown): asserts value is Expectation;
/** 构造期待：校验后冻结。 */
export declare function makeExpectation(input: Expectation): Expectation;
/**
 * 内存态聚合根。四个集合各自按插入序存放（插入序即「出现顺序」，供 §十二-2「按出现顺序拼接」用）。
 *
 * **接口口径：只读 ＋ 返回新对象**（无 mutation、无副作用）；本阶段**不落盘、不读盘**。
 * 本件不生成 id（id 由调用方给），不判断成云、不算强度、不排序。
 *
 * 〔H172·tp〕`topics` 是第五个集合，但它是**派生结构**：旧库（`subconscious-state/v1`）没有这个键
 * ⇒ 读盘仍按空数组（`storeTopics` 归一化）；`assertStore` 走 `assertKeysWithOptional`，**不放宽**其余四个键。
 */
export interface Store {
    readonly details: readonly Detail[];
    readonly senseGroups: readonly SenseGroup[];
    readonly points: readonly MemoryPoint[];
    readonly scenes: readonly Scene[];
    readonly topics: readonly Topic[];
    /** 〔H176·v3〕事件表（可选键；旧库没有这个键仍读得进）。 */
    readonly events?: readonly Event[];
    /** 〔H176·v3〕期待表（可选键；旧库没有这个键仍读得进）。 */
    readonly expectations?: readonly Expectation[];
}
/** 空 Store（唯一合法的起点；不内建任何默认条目）。 */
export declare function createStore(): Store;
/** 取事件表：旧库缺 `events` ⇒ 空数组（查询路径 O(1)，不在这里做全库校验）。 */
export declare function storeEvents(store: Store): readonly Event[];
/** 取期待表：旧库缺 `expectations` ⇒ 空数组。 */
export declare function storeExpectations(store: Store): readonly Expectation[];
/** 取话题表：旧库缺 `topics` ⇒ 空数组（**不在这里做全库校验**：查询路径要 O(1)）。 */
export declare function storeTopics(store: Store): readonly Topic[];
/** 换一整张话题表（逐条校验＋唯一 id＋冻结；原 Store 不动）。 */
export declare function storeWithTopics(store: Store, topics: readonly Topic[]): Store;
/**
 * 换一整张事件表（逐条校验＋唯一 id＋冻结；原 Store 不动）。
 * `sceneIdOf` 给了就**逐句**核对「事件不跨情景」（本件的硬校验落点之一）。
 */
export declare function storeWithEvents(store: Store, events: readonly Event[], sceneIdOf?: (sentenceId: string) => string): Store;
/** 换一整张期待表（逐条校验＋唯一 id＋冻结；原 Store 不动）。 */
export declare function storeWithExpectations(store: Store, expectations: readonly Expectation[]): Store;
/**
 * 断言一个值确实是 Store：四集合齐全 ＋ 可选话题表，且各自**逐条**通过对应断言。
 *
 * 〔H172·tp〕`topics` 走**可选键**：旧库（四键）仍读得进；缺键时按空表校验（不补键、不改对象）。
 */
export declare function assertStore(value: unknown): asserts value is Store;
/** 追加一条细节（新对象；原 Store 不动）。**id 已存在 ⇒ 抛**（不覆盖、不合并）。 */
export declare function storeAddDetail(store: Store, detail: Detail): Store;
/** 追加一个意群。`id` 已存在 ⇒ 抛；意群的 `sentenceId` 不在此校验是否已入库（由调用方定序）。 */
export declare function storeAddSenseGroup(store: Store, group: SenseGroup): Store;
/** 追加一个记忆点。`id` 已存在 ⇒ 抛。 */
export declare function storeAddPoint(store: Store, point: MemoryPoint): Store;
/** 追加一个情景。`id` 已存在 ⇒ 抛。 */
export declare function storeAddScene(store: Store, scene: Scene): Store;
/**
 * 把一条细节吸进某个情景（返回新 Store；原 Store 与其情景对象都不动）。
 * - 情景不在 ⇒ 抛；
 * - 已在里面 ⇒ **原样返回**（幂等：重复入库不产生重复条目，也不报错——重复调用是调用方的正常重试形态）；
 * - 不校验该细节是否已在本 Store 的 `details` 里（入库与成云的先后由 S3 定，本件不替它定序）。
 */
export declare function storeAttachDetailToScene(store: Store, sceneId: string, detailId: string): Store;
/** 取一条细节（只读查；不存在 ⇒ `undefined`，不抛）。 */
export declare function storeFindDetail(store: Store, id: string): Detail | undefined;
/** 取一个情景（只读查；不存在 ⇒ `undefined`，不抛）。 */
export declare function storeFindScene(store: Store, id: string): Scene | undefined;
/** 取某句切出的意群（按 `start` 升序；不入库的句子 ⇒ 空数组）。 */
export declare function storeSenseGroupsOf(store: Store, sentenceId: string): readonly SenseGroup[];
