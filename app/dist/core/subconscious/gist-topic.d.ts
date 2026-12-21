/**
 * core/subconscious/gist-topic.ts —— 〔H274·dp〕**主旨归并话题**（流式；不全局聚类、不回改历史）
 *
 * ## 口径（H274 简报逐字）
 * 「事件成型后提炼**主旨**（一句），用主旨归并话题：**流式**，新主旨只与**已存在话题的主旨集合**比较，
 *  像则挂、不像则新建。**不许做全局聚类、不许回改历史。**」
 *
 * 实现：
 * - 输入＝**按时间序**的事件（`Event.gist` 已由切分器提炼好：提事句首个分句原文片段，不调模型）；
 * - 逐事件推进：把新主旨与该话题**已存在**的 `gists` 逐一比，`similarity = 字面二元组 Jaccard`；
 *   最高分 ≥ `GIST_SIMILARITY_MIN` ⇒ 挂到该话题（追加 `gist`／`eventIds`，`hits+1`，`lastAt` 更新）；
 *   否则新建话题；
 * - **只追加、不回改**：已入话题的主旨不被重写、不被迁移；比较面只含「当时已经存在」的话题；
 * - 不调模型、不读文件、不取随机；相同事件序 ⇒ 逐字相同的话题表。
 *
 * ## 话题命名空间
 * 本件产出的话题 id 前缀 `gt:`（gist-topic），与既有「事件点话题」（`tp:`，`topic-index.ts`）**分表共存**：
 * 调用方只替换 `gt:` 这一段，`tp:` 话题原样保留。`eventPointIds` 为空数组（本件不绑事件点），
 * 指向事件走 `eventIds`（H274 新增可选键）。
 */
import { type Event, type Store, type Topic } from './model.js';
/** 本件产出的话题 id 前缀。 */
export declare const GIST_TOPIC_PREFIX = "gt:";
/** 字面相似度阈值（二元组 Jaccard；团队构造·可调，见报告「本单没做的事」）。 */
export declare const GIST_SIMILARITY_MIN = 0.5;
/** 一条归并决策（供读数与逐例举证）。 */
export interface GistTopicDecision {
    readonly eventId: string;
    readonly gist: string;
    readonly outcome: 'attached' | 'created';
    readonly topicId: string;
}
/** 归并结果：`gt:` 话题全表 ＋ 逐事件决策。 */
export interface GistTopicResult {
    readonly topics: readonly Topic[];
    readonly decisions: readonly GistTopicDecision[];
}
/** Jaccard 相似度（两集合都空 ⇒ 0；都不为空时取交并比）。 */
export declare function gistSimilarity(a: string, b: string): number;
/**
 * 流式归并：事件序进、话题表出。**新主旨只与已存在话题的主旨集合比较**（`existingTopics` 的原样比较面）；
 * 不做全局聚类、不回改已入表的主旨。
 */
export declare function mergeTopicsByGist(events: readonly Event[]): GistTopicResult;
/** 从 `Store` 里摘掉 `gt:` 话题（其余话题原样；供重放时替换本段，不碰 `tp:`）。 */
export declare function withoutGistTopics(store: Store): readonly Topic[];
