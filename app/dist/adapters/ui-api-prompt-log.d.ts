/**
 * `ui-api-prompt-log.ts` —— **提示词里的对话日志块**（取料 ＋ 组装，排版在 core 纯函数里）。
 */
import { readChatLines } from './chat-log-wire.js';
import { readTopicStore } from './topic-store-file.js';
/** `buildPromptLogBlock` 的入参：产品路径只给 `nowSeconds`，两个 `file` 只给自验／夹具换盘用。 */
export interface PromptLogBlockInput {
    /** 当前时刻（epoch 秒）：当前时段的时段键由它算（不另读钟）。 */
    readonly nowSeconds: number;
    /** 聊天记录文件（缺省＝`chat-log-wire.ts:CHAT_LOG_FILE`，即 `app/runtime/chat-log.json`）。 */
    readonly chatFile?: string;
    /** 话题库文件（缺省＝`topic-store-file.ts:TOPIC_STORE_FILE`，与数据件 `app/data/topic-store-file.json:file` 同值）。 */
    readonly topicStoreFile?: string;
    /** 读失败时的可见落点（缺省静默；调用方可传 stderr）。 */
    readonly log?: (message: string) => void;
    /** 当前轮次（给了就在记忆区最后一行标出来；不给 ⇒ 不标）。 */
    readonly turn?: number;
    /** 剧本文档目录（缺省 `app/runtime/records`）：块头右半边的动作从这里的 `角色[工作：…]` 行推导。 */
    readonly recordsDir?: string;
    /** 显式动作标签（时段键 → 她做过的事）；给定时优先于剧本文本，不再读 records。 */
    readonly actionsBySeg?: ReadonlyMap<string, Iterable<string>>;
    /**
     * 〔所有者 2026-12-05〕**最后一条消息标注当前用户信息**：
     * 例 `（现在跟你说话的人：阿明）`；不知道名字就写「还没告诉你名字」。给了才印。
     */
    readonly userLine?: string;
}
/** 提示词读侧与插件共用的块显示名（span / 时段 / 天周月年）。 */
export declare function promptBlockLabelOf(block: Record<string, unknown>): string;
/**
 * 〔memory-v2·C1 修复〕**V2 块优先的日志块**：库里有 `blocks[]` 时，不再绕回旧
 * `pegs/unpegged/tooGenericPool` 的摘要（样本里 summary 为空会误判成「想不起来了」）。
 *
 * 只做两件事：
 * - 块头：`label｜level｜N 条`（同 level 只取最新一块，避免跨级重复占 token）；
 * - 当前时段原文：chat-log 里与 now 同一 daypart 的行。
 * 折叠区只给块头，正文仍需检索；这与 memory-v2 的展示口径一致。
 */
export declare function v2LogBlockOf(input: PromptLogBlockInput, store: ReturnType<typeof readTopicStore>['store'], rows: ReturnType<typeof readChatLines>['lines'], startedAtText: string): string | null;
/**
 *
 * ## 取料口（设计 `docs/proposal/prompt-log.md` §四·3「摘要行来源与取料口」的落地选择）
 * - **已整理时段**＝话题库（`app/runtime/topic-store.json`）：桩结点 `pegs[].entries`、
 *   未成条池 `unpegged.items`、太泛池 `tooGenericPool.items` **三池同形**（`segmentId`／`summary`／`at`），
 *   三条都读（摘要落在哪个池都是「还活着的摘要」；池里没有的，就是真没了 ⇒ 到时候靠时间差出断裂行）。
 * - **时段键是推导的**（库里没有这个字段，只有 `at`）：
 *   ① 先在 `rawRecords` 里按 `segmentId` 取该段**最早一句对话的时刻**（`sentences[].t`，epoch 秒）——
 *      这是「那段对话发生在什么时候」的唯一一手事实，`daypartKeyOf(t)` 直接给时段键；
 *   ② 该段没有原始记录（旧库／句子没带 `t`）⇒ 退回条目自带的 `at`（**整理时刻**，epoch 毫秒 ÷1000）；
 *      这一档只保证「大致那一天」，注释在此点明**是推导**，不是库里的字段。
 * - **当前时段**＝聊天记录里与 `nowSeconds` 同一个时段键的那些行（原文，不摘要）。
 *
 * ## 组装（三件纯函数都在 core）
 * `fillGaps`（断裂行算术：相邻存活记录之间差出整日 ⇒ `summary:null`）→ `foldToWindow`
 * （超过 16 行 ⇒ 折走最老的，`folded:true`）→ `buildPromptLog`（排版）。
 *
 * ## 纪律
 * - **读不到就整块不出现**（返回 `null`）：不编摘要、不摆空串、不打死这一轮（`/turn` 照常说话）；
 * - **无墓碑、不新增存储**：只读两个既有文件，断裂行全靠时间差算；
 * - **忘记必须明说**：没摘要的时段摆「想不起来了。」（`gapLineOf`），不许留空、不许编。
 */
export declare function buildPromptLogBlock(input: PromptLogBlockInput): string | null;
