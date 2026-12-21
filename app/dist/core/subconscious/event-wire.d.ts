/**
 * core/subconscious/event-wire.ts —— 〔H274·dp〕**事件层接线**（时段键重放重建，不落第二份真相）
 *
 * ## 口径
 * 切分器 `event-segmenter.ts` 是**有状态**的（`cur`／`pending`／`seq`），但本单**不新增落盘字段**：
 * 切分器的内部状态**不存**。每次回合末，用**库里已有的句子**（`Store.details`，按入库序）**重放**一遍构造
 * 切分器，得到 `events`／`expectations` 全量写回 `store`。
 *
 * ## 两个输入的来源（**不猜**）
 * - `text`／`t`：`Detail.text`／`Detail.t`（入库时落的就是这两个值）；
 * - `daypartKey`：**只由 `Detail.t` 现算**（`daypart.ts:daypartKeyOf`，Asia/Shanghai＋逻辑日 05:00 起算）。
 *   〔H274〕不再读 `Store.scenes[].detailIds`——情景已从切分链路上摘除；时段判断只吃时间戳。
 *
 * ## 注入
 * `deps.nounsOf`（内容名词取法）**必须由调用方给**（复用既有词性表／词元库）。缺 ⇒ 抛并点名
 * `事件层.nounsOf`——**不自造空实现**（返回 `[]` 会让 `topicKey` 恒 `null`，等于改了语义）。
 *
 * ## 纪律
 * 本件**不改**切分器语义、不读时钟、不读文件、不取随机、不落盘；只做「重放 → 写回 Store」这一件事。
 *
 * ## 〔H274〕主旨归并话题
 * 事件成型后，`gist-topic.ts:mergeTopicsByGist` 按事件序流式归并 `gt:` 话题（只替换 `gt:` 这一段，
 * `tp:` 事件点话题原样保留）；重放幂等：同一 `details` ⇒ 逐字相同的事件／期待／`gt:` 话题。
 */
import { type Store } from './model.js';
/** 注入项（唯一一格：内容名词取法）。 */
export interface EventLayerDeps {
    readonly nounsOf: (text: string) => readonly string[];
}
/** 一次重放的读数（只报事实）。 */
export interface EventLayerReading {
    /** 真正喂进切分器的句子数（＝库里的细节数）。 */
    readonly replayedSentenceCount: number;
    /** 覆盖到的不同时段键数。 */
    readonly daypartCount: number;
    readonly eventCount: number;
    readonly expectationCount: number;
    /** 〔H274〕主旨归并出的 `gt:` 话题数（`tp:` 事件点话题不在此列）。 */
    readonly gistTopicCount: number;
}
/** 重放结果：新 `Store`（`events`／`expectations` 已**全量替换**）＋读数。 */
export interface EventLayerResult {
    readonly store: Store;
    readonly reading: EventLayerReading;
}
/**
 * **重放重建**：把 `store.details` 全量重放成 `events`／`expectations`，返回换过这两张表的 `Store`。
 * 纯函数（同一 `store` ＋ 同一 `deps` ⇒ 逐字相同的两张表）；不写盘、不改入参。
 */
export declare function rebuildEventLayer(store: Store, deps: EventLayerDeps): EventLayerResult;
