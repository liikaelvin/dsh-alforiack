/**
 * core/memory/topic-stream.ts —— **话题流式归并**（只比主旨；不聚类、不回改）｜H275
 *
 * ## 口径（H275 简报逐字）
 * 「话题形状：`{ id, 主旨集合[], 首次/最近, 命中次数, 状态 }`。归并规则（**只比主旨，不比名词**）：
 *  ① 新主旨与某话题的**任一**已有主旨：字二元组重叠 ≥ θ 或 云端判"同一件事"（离线演示用）；
 *  ② 命中就挂上去；否则新建话题（该主旨为首条）。
 *  **严格流式**：只与**已存在**话题比较；**不许回改历史、不许全局聚类**。
 *  计数与时间：挂上去时更新 `最近` 与 `命中次数`。」
 *
 * ## 实现要点
 * - **只比主旨**：本件不读词性表、不取名词、不看事件触点——比较面只有 `theme` 字符串；
 * - **严格流式**：主循环里 `topics` 是从空数组逐条长出来的，比较只扫**当前已存在**的话题；
 *   挂载是「追加主旨 + 加命中 + 推最近」，新建是「以该主旨为首条」；已入表的主旨不重写、不迁移；
 * - **θ 必填**：不设隐藏默认值（数值与依据在 `app/data/topic-merge.json`；h275 自检 T1 比对）；
 * - **云端判同一件事**是**可选注入**（`sameEventJudge`）：运行时**不传**（零云端），
 *   只在离线 demo 里传一个由云端判定的回调，用来演示「字面不像、云端判同」这一路；
 * - **不取时钟**：`at` 由调用方给；同一输入序 ⇒ 逐字相同的输出（无随机、无文件、无环境）。
 */
/** 话题 id 前缀（与 `tp:` 事件点话题、`gt:` H274 主旨话题分表共存）。 */
export declare const TOPIC_STREAM_ID_PREFIX = "ts:";
/** 一条进入流式归并的主旨。 */
export interface StreamThemeInput {
    readonly eventId: string;
    readonly theme: string;
    /** 事件开始时刻（epoch ms）；本件不取钟。 */
    readonly at: number;
    /** 生成方式（只作读数；运行时应为 `'rule'`）。 */
    readonly source?: 'rule' | 'cloud';
}
/** 一个流式话题：形状逐字照简报。 */
export interface StreamTopic {
    readonly id: string;
    /** 本话题收集到的主旨集合（按挂载序；只追加、不回改）。 */
    readonly themes: readonly string[];
    /** 首次命中时刻（第一条主旨的时刻）。 */
    readonly firstAt: number;
    /** 最近命中时刻（最后一次挂载的时刻）。 */
    readonly lastAt: number;
    /** 命中次数（新建＝1；每次挂上 +1）。 */
    readonly hits: number;
    /** 状态：流式侧只写 `open`（`closed` 归睡眠侧，本件不做）。 */
    readonly state: 'open' | 'closed';
}
/** 一条归并决策（逐条举证用）。 */
export interface StreamDecision {
    readonly eventId: string;
    readonly theme: string;
    readonly outcome: 'attached' | 'created';
    readonly topicId: string;
    /** 最高字二元组相似度（未命中时也记，便于看离 θ 多远）。 */
    readonly bestScore: number;
    /** 取得最高分的那条已存在主旨（新建时为 null）。 */
    readonly bestTheme: string | null;
    /** 命中所依据的路。 */
    readonly by: 'bigram' | 'same-event-judge' | 'none';
}
/** 归并选项。 */
export interface TopicStreamOptions {
    /** θ（字二元组 Jaccard 下限）；**必填**，不设默认值。 */
    readonly theta: number;
    /**
     * 「云端判同一件事」（**离线演示用**）：`(a, b) => boolean`。
     * 运行时**不传**；传了也只在该话题字面未过 θ 时才问，命中即挂（`by:'same-event-judge'`）。
     */
    readonly sameEventJudge?: ((left: string, right: string) => boolean) | null;
    /** id 前缀（默认 `ts:`；主要给自检用）。 */
    readonly idPrefix?: string;
}
/** 归并结果。 */
export interface TopicStreamResult {
    readonly topics: readonly StreamTopic[];
    readonly decisions: readonly StreamDecision[];
    /** 本批事件用了多少条主旨（被拒／空主旨不进来，由调用方另登记）。 */
    readonly themeCount: number;
}
/**
 * 两条主旨的**字二元组 Jaccard 相似度**（交/并；任一为空 ⇒ 0）。
 * 与 `theme-of-event.ts` 的 `bigramsOf` 同一归一化口径（两份实现，h275 自检 T6 对齐）。
 */
export declare function themeSimilarity(left: string, right: string): number;
/**
 * **流式归并**：主旨按时间序进，话题表出。
 *
 * 每条新主旨：
 * 1. 扫**已存在**话题的**每一条**已有主旨，取最高字二元组相似度；
 * 2. 最高分 ≥ θ ⇒ 挂到该话题（追加主旨、`hits+1`、`lastAt` 更新，`firstAt` 取更早）；
 * 3. 未过 θ 且注入了 `sameEventJudge` ⇒ 按话题创建序问「同一件事」，第一个判是 ⇒ 挂；
 * 4. 都不中 ⇒ 新建话题（该主旨为首条，`hits:1`，`state:'open'`）。
 *
 * **不做的**：不重排、不重算、不合并已有话题、不看未来主旨、不做全局聚类。
 */
export declare function mergeThemeStream(inputs: readonly StreamThemeInput[], options: TopicStreamOptions): TopicStreamResult;
/** 读数汇总：话题数、挂载／新建计数、单条话题最大命中数（抽查用）。 */
export interface TopicStreamReading {
    readonly topicCount: number;
    readonly attached: number;
    readonly created: number;
    readonly maxHits: number;
    /** 只含 1 条主旨的话题数（「散成碎片」的读数）。 */
    readonly singletonCount: number;
}
export declare function readingOf(result: TopicStreamResult): TopicStreamReading;
