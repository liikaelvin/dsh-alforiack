/**
 * core/memory/entry-ddl.ts —— 〔R70·wire〕**条目级遗忘 DDL：算 ＋ 扫**
 *
 * ## 为什么有这个件
 * `team/spec-forgetting-ddl.md` 的四档（1 小时／1 个时段／5 天／30 天）在代码里已经有两件：
 * `forget-ddl.ts:forgetDdlOf`（定档表）与 `association-rank.ts:forgetDdlOfEntry`（关联级 → 档位，纯函数）。
 * 但 `forgetDdlOfEntry` 一直 **0 调用点**，`app/data/forget-ddl.json` 只是张表：条目落桩后**没有人给它算过期时刻**，
 * 更没有人在到点时把它删掉。本件把这两步落成纯函数，接线（取料口／写口／时钟）在
 * `adapters/topic-store-file.ts`：
 * ```
 * 算：landedEntryDdlOf(...)      ⇒ expiresAt = 落桩时刻 + ttlMs（ttl 由 forgetDdlOfEntry 给，不改算式）
 *     assignEntryDdl(store, ...) ⇒ 给**还没算过**的条目逐条落 ddl（已在的**一律不动**，不续命）
 * 扫：sweepExpiredEntries(store, now) ⇒ 删 ddl.expiresAt <= now 的条目（真删，不是打标记）
 * ```
 *
 * ## 四档与判据（一个字都不改，全部转交既有纯函数）
 * ```
 * 同桩（桩 ∈ 核心线）   ⇒ 30 天     同面 ⇒ 5 天     异面 ⇒ 1 个时段
 * 无桩（太泛／不成条）   ⇒ 1 小时     ties 压过关联级（ties=1 ⇒ 1 个时段；ties≥2 ⇒ 1 小时）
 * ```
 * 档位与 `why`（为什么这档）逐字来自 `forgetDdlOfEntry` 返回的 `ddl.rowId`／`ddl.label`／`ddl.basis`
 * 与 `association-rank.ts` 的 `basis`（同桩／同面／异面／无桩）：本件**不重写**任何一条规则。
 *
 * ## 纪律
 * - 纯函数：不读盘／不读时钟／不用随机；`now` 由调用方给（`store`／`at` 一律 epoch 毫秒）。
 * - **缺表即抛，不兜底**：`pegTable` 或 `ddlTable` 没给（空／`null`）⇒ 抛并点名字段，**绝不**退回「1 小时」默认。
 * - **不续命**：已有 `ddl` 的条目在 `assignEntryDdl` 里原样保留（重算会每次整理都往后推，等于永不遗忘）。
 * - **只删条目**：`sweepExpiredEntries` 不动桩结点、不动摘要以外的字段、不动信念本体；
 *   被核心集引用的条目**不阻断删除**（给读数），核心集的 `entryIds` 里那几条派生读数一并摘掉
 *   （`topic-store.ts:toDiskShape` 会拒绝「核心集引用库外条目」，不摘就写不出去），按 `setCore` 重算 `pegIds`。
 */
import type { EntryDdlReading } from './association-rank.js';
import type { ForgetDdlTable } from './forget-ddl.js';
import type { TidyEntryDdl, TidyPegTable, TidyStore } from './topic-agent.js';
import type { TopicStoreCore } from './topic-store.js';
/** `landedEntryDdlOf` 的入参：一条刚落桩的条目 ＋ 两张表 ＋ 核心线集合。 */
export interface LandedEntryDdlRequest {
    /** 条目所属桩；`null`／空串＝无桩（不成条／太泛）。 */
    readonly peg?: string | null;
    /** 同泛化并列条数（模型自报，`TidyPegEntry.ties`）。 */
    readonly ties: number;
    /** 落桩时刻（epoch 毫秒）＝ `expiresAt − ttlMs`。 */
    readonly landedAt: number;
    /** 核心线集合（`topic-store.ts:TopicStoreCore`；本件只用到 `pegIds`）。 */
    readonly core: Pick<TopicStoreCore, 'pegIds'>;
    /** 桩表（`topic-agent.ts:loadTidyPegTable()` 的产物）。 */
    readonly pegTable: TidyPegTable;
    /** 定档表（`forget-ddl.ts:loadForgetDdlTable()` 的产物）。 */
    readonly ddlTable: ForgetDdlTable;
}
/** 一次「算」的读数：落库的那一段 ＋ 定档全文（rank／basis／generalization／rowId 都能回溯到表）。 */
export interface LandedEntryDdlResult {
    readonly ddl: TidyEntryDdl;
    readonly reading: EntryDdlReading;
}
/**
 * **一条落桩条目的 DDL**（纯函数）：`expiresAt = landedAt + ttlMs`，`ttlMs` 由
 * `association-rank.ts:forgetDdlOfEntry` 按「关联级 ＋ ties」定（四档不改判据、不改算式）。
 *
 * @throws 缺 `pegTable`／`ddlTable` ⇒ 抛并点名字段；桩 id 不在桩表 ⇒ 由 `forgetDdlOfEntry` 抛（不猜面）。
 */
export declare function landedEntryDdlOf(request: LandedEntryDdlRequest): LandedEntryDdlResult;
/** `assignEntryDdl` 的入参：库 ＋ 此刻 ＋ 两张表（缺一即抛）。 */
export interface AssignEntryDdlRequest {
    readonly store: TidyStore;
    /** 本次落桩时刻（epoch 毫秒）：缺席 DDL 的条目一律按它起算（旧条目＝「从这一刻开始记」）。 */
    readonly now: number;
    readonly pegTable: TidyPegTable;
    readonly ddlTable: ForgetDdlTable;
    /** 核心线集合；不给 ⇒ 从库里读（`topic-store.ts:coreOf`，无核心集＝空集，不另造）。 */
    readonly core?: Pick<TopicStoreCore, 'pegIds'>;
}
/** 补算到的一条条目的读数。 */
export interface EntryDdlAssignedRow {
    /** 条目身份键（`segmentId#句序号`，与核心集同一个键）。 */
    readonly entryId: string;
    /** 所属桩；未成条池的条目标为 `''`（无桩）。 */
    readonly peg: string;
    readonly ties: number;
    readonly expiresAt: number;
    readonly ttlMs: number;
    readonly tierId: string;
    readonly tierLabel: string;
    readonly why: string;
}
/** 一次补算的读数。 */
export interface AssignEntryDdlReading {
    /** 补算的条数（本题只补缺席的）。 */
    readonly assigned: number;
    /** 本来就有 DDL、原样保留的条数（不续命）。 */
    readonly kept: number;
    /** 库里的条目总数（桩条目 ＋ 未成条池条数）。 */
    readonly entries: number;
    readonly readings: readonly EntryDdlAssignedRow[];
    /** 库是否变了（`false` ⇒ 调用方不必再写盘）。 */
    readonly changed: boolean;
    readonly store: TidyStore;
}
/**
 * **给库里的条目补算 DDL**（纯函数）：逐条走 `landedEntryDdlOf`，**只补 `ddl` 缺席的条目**。
 *
 * - 已有 `ddl` ⇒ 原样保留（`kept` 计数）：重算会把寿命一直往后推 ⇒ 永不遗忘，那是错的；
 * - 桩条目按自己的 `ties` 与所属桩算；未成条池的条目**无桩** ⇒ 走「太泛」最短档（1 小时）；
 * - 什么都不补 ⇒ 原样返回入参库（逐字节稳定：重跑同一批结果不动盘上任何一个字节）。
 *
 * @throws 缺 `pegTable`／`ddlTable`／`now` 非法 ⇒ 抛并点名字段（不兜底）。
 */
export declare function assignEntryDdl(request: AssignEntryDdlRequest): AssignEntryDdlReading;
/** `sweepExpiredEntries` 的入参。 */
export interface SweepExpiredEntriesRequest {
    readonly store: TidyStore;
    /** 扫除时刻（epoch 毫秒）：`ddl.expiresAt <= now` ⇒ 删（边界即到期）。 */
    readonly now: number;
}
/** 删掉的一条条目的读数（每条一行，报告与 `_tmp/r70/sweep.md` 直接引用）。 */
export interface EntrySweepDeletion {
    readonly entryId: string;
    /** 所属桩；无桩（未成条池）⇒ `''`。 */
    readonly peg: string;
    /** 这条原来在哪儿：桩条目／未成条池。 */
    readonly bucket: 'peg' | 'unpegged';
    readonly expiresAt: number;
    readonly ttlMs: number;
    readonly tierId: string;
    readonly tierLabel: string;
    readonly why: string;
    /** 删前有没有被核心集引用（`core.entryIds`）。 */
    readonly coreReferenced: boolean;
    /** 删前有没有被某条信念当支撑（`creeds.items[].supports`）——记读数，不拦删除。 */
    readonly creedIds: readonly string[];
}
/** 一次扫除的读数。 */
export interface SweepExpiredEntriesReading {
    readonly store: TidyStore;
    readonly deleted: readonly EntrySweepDeletion[];
    readonly deletedCount: number;
    /** 留下的条目数（桩条目 ＋ 未成条池；无 `ddl` 的也算留下——没算过 DDL 不等于到期）。 */
    readonly keptCount: number;
    /** 因为被删而摘掉的那些核心集条目读数（`core.entryIds`）。 */
    readonly corePrunedEntryIds: readonly string[];
    /** 核心集是否被改（`updatedAt` 一并刷新）。 */
    readonly coreChanged: boolean;
    /** 库是否变了（`false` ⇒ 调用方不必再写盘；同一时刻连跑第二次必是 false）。 */
    readonly changed: boolean;
}
/**
 * **扫除到期条目**（纯函数）：`ddl.expiresAt <= now` ⇒ 从库里**真删**（条目不再存在，不是打标记）。
 *
 * - 只删条目：桩结点、桩上的其它条目、太泛池、原始记录、信念本体一概不动；
 * - 没有 `ddl` 的条目**不删**（还没算过，不是「已经到期」）；
 * - 被核心集引用的条目**照样删**（遗忘是判据，不因被引用而豁免），删除读数里 `coreReferenced:true` ＋ `creedIds`；
 *   核心集的 `entryIds` 里那几条派生读数同时摘掉（不摘就写不出去：`toDiskShape` 拒绝引用库外条目），
 *   `pegIds` 按 `topic-store.ts:setCore` 重算；**信念本体（creeds）一字不动**——下一轮 `promoteCore`
 *   会按 `creed.supports` 重新派生核心条目（这是「保留引用」的写明策略）；
 * - 幂等：同一 `now` 连跑两次，第二次 `deletedCount=0`、`changed=false`。
 */
export declare function sweepExpiredEntries(request: SweepExpiredEntriesRequest): SweepExpiredEntriesReading;
