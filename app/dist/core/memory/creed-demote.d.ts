/**
 * core/memory/creed-demote.ts —— 〔H318〕**下降：核心也会掉**（纯函数，零 I/O）
 *
 * ## 口径
 * ```
 * 触发   core.creedIds 里某条 creed 的 lastUsedAt + 30 天 ≤ now
 * 动作   从 core.creedIds 移除；creed 本身仍 standing（不删、不 retiring），记 demotedAt 与 why
 * 校验   core.creedIds 里的 id 必须存在（信念池里查无此条 ⇒ 抛，并点名那个 id）
 * ```
 * 「被用到」的三种口径（与遗忘续命同一把尺）：
 * ```
 * ① 被检索命中并带进对话   （kind='检索命中'）
 * ② 被其他信念／事实引用   （kind='被引用'）
 * ③ 被模型主动问起         （kind='主动问起'）
 * ```
 * 三者都落在同一个字段 `creed.lastUsedAt` 上：`touchCreed` 是唯一写它的口子（本单只给口子与判据，
 * 三个调用点是否接线见报告「未接线」）。
 *
 * ## 为什么核心也会掉
 * 核心集是「被事实顶住够久的那句断言」的**当前**名单，不是终身制：一条信念 30 天没被用到，
 * 说明它此刻不再参与对话与其他信念的联结 ⇒ 让位，但**信念本身仍立着**（status 仍是 standing），
 * 下次被用到、再攒够三条门槛，仍可重新升上来。
 *
 * ## 纪律
 * - 纯函数：不读文件／环境／时钟／随机；`now` 由调用方给，入参不动，返回冻结新对象。
 * - 不删信念：`demoteCore` 只把 id 从 `core.creedIds` 摘掉，并在信念上记 `demotedAt`／`demotedWhy`；
 *   `status` 一个字都不改。
 * - 不静默补 id：核心集引用了信念池里没有的 id ⇒ 抛（不当作「已经掉了」跳过）。
 */
import type { CreedPool, CreedRecord } from './creed-store.js';
/** 「被用到」的三种（逐字取自派单 ②）。 */
export declare const CREED_USED_KINDS: readonly ["检索命中", "被引用", "主动问起"];
export type CreedUsedKind = (typeof CREED_USED_KINDS)[number];
/** 降级的可调判据（`app/data/creed.json:params.demote`；`idleMs` 由「天数 × daySeconds × 1000」算好）。 */
export interface DemoteParams {
    readonly idleMs: number;
}
/** 核心集的最小形状（`topic-store.ts:TopicStoreCore` 结构上满足）。 */
export interface DemoteCoreInput {
    readonly creedIds: readonly string[];
    readonly entryIds: readonly string[];
    readonly pegIds: readonly string[];
    readonly updatedAt: number;
}
/** 掉下来的一条的读数。 */
export interface DemotedItem {
    readonly creedId: string;
    readonly peg: string;
    /** 判据用的「最后用到」时刻（`lastUsedAt`，缺省回落到 `since`）。 */
    readonly lastUsedAt: number;
    /** 距 now 多久没用（毫秒）——与 `idleMs` 同一把尺，便于核对边界。 */
    readonly idleMs: number;
    readonly why: string;
}
/** `demoteCore` 的请求。 */
export interface DemoteCoreRequest {
    readonly core: DemoteCoreInput;
    readonly creeds: CreedPool;
    readonly now: number;
    /** 「多久没用到就掉核心」的毫秒数（30 天＝30×86400×1000；由调用方从参数件算好传入）。 */
    readonly idleMs: number;
}
/** `demoteCore` 的读数（`core`／`creeds` 都是新对象，入参不动）。 */
export interface DemoteCoreReading {
    readonly core: DemoteCoreInput;
    /** 记上 `demotedAt`／`demotedWhy` 之后的信念池（status 不变，仍是 standing）。 */
    readonly creeds: CreedPool;
    readonly demoted: readonly DemotedItem[];
}
/** 一条信念「最后被用到」的时刻：`lastUsedAt`，从没记过就回落到 `since`（立住那一刻用过一次）。 */
export declare function lastUsedAtOf(creed: Pick<CreedRecord, 'lastUsedAt' | 'since'>): number;
/**
 * **核心降级**（纯函数）：`lastUsedAt + idleMs ≤ now` 的核心信念掉出核心集。
 *
 * - 只摘 `core.creedIds`；`core.entryIds` 里**只撑这条信念**的条目同时摘掉（撑住别的核心信念的留下；
 *   挂不进任何核心信念的旧条目也留下——它们是 H314 起就有的兼容读数）；
 * - 信念上记 `demotedAt=now`、`demotedWhy`（含最后用到时刻与阈值），`status` 不改；
 * - `core.updatedAt` 只有真掉了才更新；
 * - 核心集引用的 id 在信念池里查无此条 ⇒ **抛**（不静默当作「已经掉了」）。
 *
 * @throws `core`／`creeds` 形状不对、`now`／`idleMs` 非有限数或 `idleMs ≤ 0`、核心集引用了不存在的 id
 */
export declare function demoteCore(request: DemoteCoreRequest): DemoteCoreReading;
/** `touchCreed` 的读数：`creed` 是记上 `lastUsedAt` 的新信念。 */
export interface TouchCreedReading {
    readonly pool: CreedPool;
    readonly creed: CreedRecord;
}
/**
 * **记一次「被用到」**（纯函数）：把 `creed.lastUsedAt` 写成 `now`（三种口径都走这里）。
 *
 * 时间只往后走：给的 `now` 早于现值 ⇒ 抛（不许把「用到」记成过去的时刻，否则降级判据会被倒填）。
 *
 * @throws 信念池里查无此 `creedId`、`kind` 不在三种里、`now` 早于现值
 */
export declare function touchCreed(pool: CreedPool, request: {
    readonly creedId: string;
    readonly now: number;
    readonly kind: CreedUsedKind;
}): TouchCreedReading;
