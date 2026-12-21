/**
 * core/subconscious/event-points.ts —— 整句层＝事件点（规则连边＋**链即事件**＋模板成句）
 *
 * H168 首版把整句层从「成员原文拼接」改成事件点，但切口是三段窗口（每个「起」各自一个事件）⇒ 事件点 283 > 原整句层 225。
 * **H169 只改粒度**：同一朵云内按冻结规则连边后取**连通分量**，**一条链＝一个事件**（不再按三段窗口切）。链内分工：
 * 取链内**最早一条「起」**与**最末一条「合」**成句，中间「承」**只进成员集、不进模板句**（压缩不展开）。
 *
 * ## 这一件替代什么
 * H161 的整句层是「同一句里同时被点亮的两个意群点两两配对 ⇒ 一个新点」，文本＝成员原文**按出现序直接拼接**
 * （`layers.ts:mergeTextInAppearanceOrder`，无分隔符）。结果就是「连续 N 句：一／说／…」这种拼接串
 * （`merge.ts:MERGE_TEXT_HEADER_RE` 那一支）。本件把整句层改成**事件点**：在一朵云（情景）内按冻结规则连边，
 * 一条连通链出一个事件，**事件文本按模板成句**（不是拼接成员）。
 *
 * ## 口径（跑数前写定；跑后不回改）
 * - **规则表＝H163 冻结件逐字复制**：`_tmp/h163/rules.json`，`sha256=c7c5951cb5cf6840f68c1dc5423f1bf4390be2667622d064367e257646f847ab`
 *   （`app/reports/h163-causal-edges.md` 首屏登记同值）。运行时**不读** `_tmp/**`：表在下面写死；复制后视为冻结，
 *   看过读数再改表＝反向拟合。
 * - **连边只作切口依据，不落库**。边只在**同一朵云**内、按云内细节的 `(t, id)` 序、且**两侧说话人不同**时判
 *   （H163 的 `structures.ADJ`：「相邻轮对且 speaker 不同」——本件把「相邻轮」落到「云内相邻、说话人不同的下一条」）。
 * - **链＝云内连通分量**：云内细节按 `(t, id)` 全序；对每个 `i` 取其后**第一条说话人不同的**细节 `j`，若
 *   `edgeKindsOf(details[i], details[j])` 非空则 `union(i, j)`；并查集收集到的连通分量即一条因果链。
 *   **一条链＝一个事件**（H169 判据⑤：事件数与「含起链」数成双射，链集不重复）。
 * - **链内成分分工**：**起**＝链内位置最靠前且命中 `Q`（问）或 `PROMISE`（承诺）的细节；**合**＝链内位置
 *   在起之后、且其**入边**（`incoming[j]`）的结果类型（`resultOfKinds`）非空的最末一条 —— 入边命中
 *   `AGREE`／`SAME`（认同）、`NEG` 句首（冲突／反驳）、`BROKEN`（落空，须该边的前一条先命中 `PROMISE`）、
 *   `DONE`（兑现，同上）。中间成员（承）**只进成员集**、不写进模板句。
 * - **无起链不生事件**（链内一条「起」都没有 ⇒ 不出事件）：其成员作为**残留**并入本云**时间上最近的**前一个事件
 *   的成员集（没有则第一个事件），只做覆盖记账，不进模板句。
 * - **每云至多 `EVENT_MAX_PER_SCENE`＝5 个事件**（简报给的 N），超出按 `EVENT_RESULT_PRIORITY`
 *   「落空 > 冲突 > 兑现 > 日常」保留；**认同**未在简报的四类里 ⇒ 本件把它排在「兑现」之后、「日常」之前
 *   （团队构造·可调，见报告未决项）。被挤掉的**链**的成员并入其所在幸存事件的成员集（保覆盖），**不进模板句**。
 * - **未成事件的句子不生成事件点，但仍被事件点覆盖**：云内每一条细节最终都属于**恰好一个**事件的成员集
 *   （链成员 ＋ 残留归属 ＋ 被挤掉链的成员并入）。事件点只绑成员的**意群点**（`{pointId}`，
 *   `layers.ts:assertLayerBindings` 的硬约束：整句层只许绑意群层）。
 * - **每朵云至少一个事件**：**一条含起链都没有**的云出**日常兜底**事件（`origin='fallback'`），否则覆盖率会掉到
 *   含起信号的那 64.74%（`PLAN-run-mw98ijf8-j6aa.md` §4.3，算术证明）。这一条是保覆盖的**必选项**。
 * - 〔H170·所有者裁定①〕**单细节不建点**：候选事件只罩 **1 条细节**（成员集 < 2）⇒ **不建**，成员按既有残留路径
 *   并进本云幸存的多成员事件（规则同上一条「残留」）；整朵云没有多成员事件可承接时**保留 1 个**。
 *   实现位置＝`describeSceneEvents` 的规划末段（`keptEvents`），事件点生长与 `eventLayerStats` 共用同一份读数。
 *
 * ## 模板（骨架字固定；槽位只许填结构判定出的成分）
 * - 起＋合（问）：`{主体}问「{对象}」，{结果}`
 * - 起＋合（承诺）：`{主体}{触发词}{对象}，{结果}`
 * - 缺合（问）：`{主体}问「{对象}」`；缺合（承诺）：`{主体}{触发词}{对象}`
 *   （承诺触发词之后没有跨度 ⇒ 降级成 `{主体}说「{对象}」`，不给结论）
 * - 无起（日常兜底）：`{主体}说「{对象}」`
 * - **主体**＝`detail.speaker` 经 `SPEAKER_TO_SUBJECT` 映射（`her→她`／`user→用户`／其它原样）；
 *   **触发词**＝命中 `PROMISE` 的那一段原文本身（不改写、不扩同义）；
 *   **对象**＝触发词之后到最近标点的**原文跨度**（去掉句首人称代词、截断到 `OBJECT_MAX_CHARS`；
 *   问／日常取原句第一个从句、截断同上）；
 *   **结果**＝**闭集** `EVENT_RESULT_TAILS`（落空／冲突／兑现／认同，各一条固定尾句）。
 *   骨架里的固定字只有 `问`／`说`／`，`／`「」`——它们在**模板**里，不在槽位里；槽位一词不新造。
 *   〔未裁项 D-2：`问`／`说` 属骨架字，若所有者要求「槽位也只能是表内触发词」，这两处要改口径，见报告。〕
 *
 * ## 纪律
 * - 纯函数：不读时钟／环境／随机／文件；同输入逐字同输出（排序键全序：`(t, id)` 与码位序）；
 *   传入 `Store` 一个字段都不动，返回的全是新冻结对象。
 * - **不调模型**、不读 `_tmp/**`、不落盘。
 * - **不自证**：本件只产出判据与读数；「覆盖不降／文本通顺」由外部仪器（`verify` 任务）复算。
 *
 * ## 概念层
 * 概念层的**输入**按简报应改为「从事件点统计」。本单**只留接口**
 * （`eventLayerStats`），**未接线** `layers.ts:growCrossSceneConcepts`——改它的判据＝动概念层，与 run 纪律冲突。
 */
import type { Detail, MemoryPoint, Store } from './model.js';
/** 规则表出处与指纹（运行时只读本文件里的常量，不读 `_tmp/**`）。 */
export declare const EVENT_RULE_SOURCE: Readonly<{
    version: "h163-rules-v1-frozen";
    path: "_tmp/h163/rules.json";
    sha256: "c7c5951cb5cf6840f68c1dc5423f1bf4390be2667622d064367e257646f847ab";
    note: "H163 冻结表逐字复制（表串见 EVENT_EDGE_TABLES）；复制后视为冻结。";
}>;
/**
 * 冻结表的**正则源串**（与 `_tmp/h163/rules.json` 的 `tables` 逐字相同；`Q`／`NEG`／`AGREE`／`SAME`／
 * `PROMISE`／`BROKEN`／`DONE` 七张，事件切口只用这七张）。`CONN`／`RESULT`／`REF` 是 H163 的边表，
 * 本件不用（事件不需要它们），故不复制。
 */
export declare const EVENT_EDGE_TABLES: Readonly<{
    Q: "([？?]|吗|么|怎么|为什么|哪儿|谁|多少|什么)";
    NEG: "^(不|没|不是|别|也不是|没有|不会|不行)";
    AGREE: "^(对|是|嗯|行|好|就是|是的|对啊|没错)";
    SAME: "(也是|一样|确实|同样)";
    PROMISE: "(答应|说好|保证|会|明天|回头|等下|等我|一定|约好)";
    BROKEN: "^(没|忘)|(迟到|晚|拖|改口|算了|取消|又不)";
    DONE: "(给了|到了|发了|做了|好了|办完|搞定|送来|解决|成了|结束|完事)";
}>;
/**
 * 〔H273·修2〕**提事框架表**（`TOPIC_OPEN`）：不提问、不承诺，但把**下一件事抬出来**的句子。
 * 它是「启」的**第三类**（前两类＝`Q`／`PROMISE`），只用于**切事件的启判据**，不进 `EVENT_EDGE_TABLES`
 * （那七张是 H163 冻结表，见 `EVENT_RULE_SOURCE`，本单不动）。
 *
 * 依据：`app/reports/h272-event-boundaries.md`（三段真实对话逐句实录）§四问-1——A 句 29「还有一件。…」、
 * B 句 22「我还想过更不切实际的。…」、C 句 22「前两天你要的那两句，我今天补上。」三句是真实换事句，而
 * `Q/PROMISE/AGREE/SAME/NEG/DONE` 一张都没命中（`触发标记`＝`—`、动作＝`append`）⇒ 边界只能由疑问/承诺词
 * 随机触发。逐词依据（原文出处都在这三段里，`另外` 除外）：
 * - `还有一件`：A 句 29「还有一件。这四十天里…」——句面直接宣告"再开一件"（全语料 5 句，5 句都是框架用法）；
 * - `有件事`：A 句 1「有件事，先说。」——同一宣告式（全语料 8 句；**裸子串会误命中 1 句领有结构**，见下）；
 * - `先说`：A 句 1「…先说。」——宣告"下面这句是新事的开头"（全语料 40 句，**裸子串误命中面最大**，见下）；
 * - `补上`：C 句 22「…我今天补上。」——把先前欠的事抬出来另办（全语料 11 句，本表**唯一不加位置约束**的词项）；
 * - `我还想过`：B 句 22「我还想过更不切实际的。」——她的提事框架（全语料 2 句）；
 * - `另外`：**本表唯一的非实测词项**（两处语料实例「不适应的是另外一件事」「挑出来一个，另外几个…」都是定语
 *   用法，不是提事框架；句首实例 0）⇒ 按句首框架收、实测 0 命中，登记为**待所有者裁**，见报告「本单没做的事」。
 *
 * **两条词表设计规则**（不是样例特例，是按命中面实测定的通用口径；读数是全语料计数）：
 * 1. `有件事` 加**否定后顾** `(?<![得没不要能会可])`：`得/没/不/要/能/会/可 + 有件事` 是**领有结构**
 *    （「等着的时候手上得有件事」＝A 句 16），不是提事框架。实测：去掉这条约束，A 句 16 会被判成提事句并在
 *    同一件事中间切开（见报告「负控制」）。
 * 2. `先说` 要求**从句首起**（行首或标点后）：裸子串 40 句里绝大多数是「你先说这个」「能先说一句为什么」这类
 *    句内用法（不是换事宣告）；收到从句首后全语料 3 句。
 * `补上` 不加约束：它的框架用法落在句中（C 句 22「我今天补上。」），加位置锚就取不到；代价是 11 句命中里
 * 多数是普通补语（「拖完能补上」），这是本表已知的误判面，只在负控制里读数，不在样例上调。
 */
export declare const TOPIC_OPEN_TABLE = "(\u8FD8\u6709\u4E00\u4EF6)|((?<![\u5F97\u6CA1\u4E0D\u8981\u80FD\u4F1A\u53EF])\u6709\u4EF6\u4E8B)|(^\u53E6\u5916)|((^|[\u3002\uFF0C\uFF01\uFF1F\uFF1B\uFF1A\u3001,.!?;:\\s])\u5148\u8BF4)|(\u6211\u8FD8\u60F3\u8FC7)|(\u8865\u4E0A)";
/**
 * 〔H273·修3①〕**单字应声**：只是应声，不是「合」。`AGREE` 表串 `^(对|是|嗯|行|好|…)` 会把「嗯。」「行。」
 * 这种单字片段判成认同，而 H272 实录里它们正是误合的来源（A 句 5「嗯。」、A 句 28「嗯。」、C 句 31「好。」）。
 * 判据：去掉句末标点／空白后**只剩一个字**、且该字在本表里 ⇒ 不算命中 `AGREE`（`对／是／行／好` 带后续内容时
 * 仍算完整应答，例如 C 句 29「是。不过我要的时候…」、C 句 31「好。碎的东西才像日子。」）。
 * 本表只用于**切事件的合判据**（`event-segmenter.ts:isHeSentence`），不改 `EVENT_EDGE_TABLES.AGREE`
 * 本身——那张表是 H163 冻结件，且 `edgeKindsOf` 的连边口径不属于本单改动范围。
 */
export declare const SINGLE_ACK_CHARS: readonly ["嗯", "对", "是", "行", "好", "哦", "喔"];
/** 句末标点／空白（判「单字片段」时先剥掉；只剥尾部，不动句内标点）。 */
export declare const ACK_TRAILING_RE: RegExp;
/** 判「单字应声」：去掉句末标点空白后只剩一个字，且该字在 `SINGLE_ACK_CHARS` 里。 */
export declare function isSingleAckSentence(text: string): boolean;
/** 结果类型（合的四类 ＋ 无合的日常）。 */
export type EventResultKind = '落空' | '冲突' | '兑现' | '认同' | '日常';
/** 每云事件上限（简报给的 N=5；不是调参值）。 */
export declare const EVENT_MAX_PER_SCENE = 5;
/** 超出上限时的保留序（先到先判；`认同` 未在简报四类里，本件排在「兑现」后、「日常」前）。 */
export declare const EVENT_RESULT_PRIORITY: readonly EventResultKind[];
/** 结果尾句（**闭集**；模板只许从这里取字）。 */
export declare const EVENT_RESULT_TAILS: Readonly<Record<Exclude<EventResultKind, '日常'>, string>>;
/** 说话人 → 主体代称（映射表写死；不在表里的人原样用 `speaker`——那也是结构事实）。 */
export declare const SPEAKER_TO_SUBJECT: Readonly<Record<string, string>>;
/** 对象槽的截断上限（字）。*无仓内依据，属本件自定的展示常量*，见报告未决项。 */
export declare const OBJECT_MAX_CHARS = 24;
/** 事件点 id 前缀（`<prefix>:<场景 id>:<成员细节 id 码位序>`；由成员派生 ⇒ 幂等）。 */
export declare const EVENT_POINT_ID_PREFIX = "evt";
/** 模板名（读数用；同一结果类型可对应不同模板）。 */
export type EventTemplateKind = 'ask-result' | 'promise-result' | 'ask' | 'promise' | 'daily';
/** 一个事件的槽位证据（每个槽都能回溯到结构来源；核验方逐条复算）。 */
export interface EventSlots {
    readonly subject: string;
    readonly action: string;
    readonly object: string;
    readonly result: EventResultKind;
}
/** 事件来源：`chain`＝一条含起链；`fallback`＝该云一条含起链都没有时的日常兜底。 */
export type EventOrigin = 'chain' | 'fallback';
/** 一个事件（纯描述，不含点 id；点由 `growSceneEvents` 装配）。 */
export interface SceneEvent {
    readonly sceneId: string;
    /** 起：本事件的锚句（链内最早一条「起」；兜底事件为云内首条）。 */
    readonly startDetailId: string;
    /** 事件成员集（链成员 ＋ 残留归属 ＋ 被挤掉链的成员）；覆盖记账只用它。 */
    readonly memberDetailIds: readonly string[];
    /** 该事件所对应的**链**的成员（连通分量；不含残留、不含被挤掉链）。判据⑤的双射证据。 */
    readonly chainDetailIds: readonly string[];
    readonly origin: EventOrigin;
    readonly result: EventResultKind;
    readonly template: EventTemplateKind;
    readonly text: string;
    readonly slots: EventSlots;
}
/**
 * **模板成句**（纯函数；槽位只有四类来源，骨架字固定）。
 * 返回 `{ text, template, slots }`；`result` 为 `'日常'` 时不加尾句。
 */
export declare function renderEventText(sceneId: string, start: Detail, result: EventResultKind, startKind: 'ask' | 'promise' | 'daily'): {
    readonly text: string;
    readonly template: EventTemplateKind;
    readonly slots: EventSlots;
};
/**
 * **一朵云的链→事件切分**（纯函数；不改 `Store`）。判据序见文件头，逐条可独立复算。
 * 云内细节按 `(t, id)` 全序；不在 `store.details` 里的悬空 id ⇒ **抛**（不猜）。
 * 链＝并查集连通分量（`edgeKindsOf` 非空的 `(i, j)` 连边）；每条**含起链**一个事件。
 */
export declare function describeSceneEvents(store: Store, sceneId: string): readonly SceneEvent[];
/** 事件点的稳定 id：场景 id ＋ 成员细节 id 码位序（同一批成员永远同一个 id ⇒ 幂等）。 */
export declare function eventPointIdOf(sceneId: string, memberDetailIds: readonly string[], prefix?: string): string;
/** 一次事件点的处置读数（外部仪器可复算：场景、链、成员、结果、模板、文本全在里面）。 */
export interface SceneEventDecision {
    readonly sceneId: string;
    readonly pointId: string;
    readonly memberDetailIds: readonly string[];
    /** 该事件对应的链成员（判据⑤：事件 ↔ 链双射的外部证据）。 */
    readonly chainDetailIds: readonly string[];
    readonly origin: EventOrigin;
    readonly result: EventResultKind;
    readonly template: EventTemplateKind;
    readonly text: string;
    readonly outcome: 'created' | 'exists' | 'replaced' | 'skipped-no-support';
}
/** 事件点生长请求（`now` 由调用方给；本件不读时钟）。 */
export interface SceneEventGrowRequest {
    readonly now: number;
    readonly idPrefix?: string;
}
/** 生长结果：新 `Store` ＋ 新长出的事件点 ＋ 逐事件读数（原 `Store` 不动）。 */
export interface SceneEventGrowResult {
    readonly store: Store;
    readonly created: readonly MemoryPoint[];
    readonly decisions: readonly SceneEventDecision[];
    /** 被退役的旧整句点（H168 之前 `lay:*` 那批；本件不静默删，读数里点名）。 */
    readonly retiredLegacyPointIds: readonly string[];
}
/**
 * **长出事件点**：把整句层重算成事件点（每云 ≤5，覆盖由成员集保）。
 * - 只绑成员的**意群点**（`{pointId}`）；成员的细节没有意群点 ⇒ 该事件**不建**（`skipped-no-support`，
 *   绑不到下层就覆盖不到，硬建出来只会被无贡献淘汰反复沉／建）；
 * - 旧 `lay:*` 整句点**一次性退役**（`sinkPoints`，上层只少支撑、不连带删）；
 * - 场景内事件 id 集不变 ⇒ 原样保留（`exists`，不重建、不动 `lastLitAt`）；
 * - 末了跑 `inheritLayerTouchpoints` ＋ `assertLayerBindings`（层约束落盘前自证）。
 */
export declare function growSceneEvents(store: Store, request: SceneEventGrowRequest): SceneEventGrowResult;
/** 事件层读数（**概念层输入的接口**：`growCrossSceneConcepts` **未接线**，本单只给出可复算的统计）。 */
export interface EventLayerStats {
    readonly eventPointCount: number;
    readonly sceneCount: number;
    readonly scenesWithEvents: number;
    readonly byResult: Readonly<Record<EventResultKind, number>>;
    readonly byTemplate: Readonly<Record<EventTemplateKind, number>>;
    readonly maxEventsPerScene: number;
    readonly medianEventsPerScene: number;
}
/**
 * **从事件点统计**（简报命题 4 的接口；**未**作为概念层判据的输入接线）。
 * 记忆点形状闭合（`model.ts:POINT_KEYS`：结果类型／模板不存字段）⇒ 从库里数不出来，必须**按纯函数复算**。
 */
export declare function eventLayerStats(store: Store): EventLayerStats;
