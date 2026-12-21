/**
 * core/memory/topic-store.ts —— 〔H311〕**话题库的磁盘形状（纯函数，零 I/O）**
 *
 * ## 为什么有这个文件
 * H310 自报的问题属实：tidy 库（桩结点 ＋ 未成条池 ＋ 待定池）原先只在
 * `daypart-close-tidy.ts:tidyDaypartSegments` 的**局部变量／返回值**里存活，
 * 进程重启即丢（调查见 `_tmp/h311/persistence-audit.md`）。本件只给**形状与校验**：
 * ```
 * toDiskShape(store)          ⇒ 可序列化对象（含 version）
 * fromDiskShape(json, pegIds) ⇒ store（校验版本／字段／桩 id；旧版本迁移）
 * ```
 * **读写在适配层**：`app/src/adapters/topic-store-file.ts`（磁盘读写、原子落盘、坏文件不静默清空）。
 * 本件不 import `node:fs`，不读盘、不写盘、不读时钟 —— 纯进纯出。
 *
 * ## 磁盘形状（`app/runtime/topic-store.json`；路径由 `app/data/topic-store-file.json` 给，可配）
 * 〔memory-v2 覆盖版·§7〕**v8**：`blocks[]` 换成块 v8（`id/level/seg/entries[{ref,at,text,tokens,level}]/prevHash/hash/mergedFrom[]`）；
 * 块里不再有 `types/peg/score`（那些进 `memory-index`，按 `ref` 指回块）；**旧 v6／v7 库不读、不迁移**。
 * 〔H317〕v5：`core` 追加**信念本体** `creedIds`（≤5；每条必须是对应 `creeds.items` 里 status='standing' 的 id）。
 * 〔H316〕v4：追加**信念池** `creeds`（`{ items, guesses, updatedAt }`；形状与校验在 `creed-store.ts`）。
 * 〔H314〕v3：追加**核心记忆集合** `core`（`{ entryIds ≤5, pegIds 派生, updatedAt }`）。
 * 〔H312〕v2：待定池（`pendingPool`）→ 太泛池（`tooGenericPool`）。
 * ```json
 * {
 *   "kind": "topic-store",
 *   "version": "topic-store/v5",
 *   "pegs": [{ "peg": "F01-P1", "topic": "…", "entries": [
 *     { "segmentId": "A#1", "summary": "…", "sentences": [1,2], "at": 1700000000000, "ties": 0 } ] }],
 *   "unpegged": { "items": [{ "segmentId", "summary", "sentences", "at" }], "expireAt": 0 },
 *   "tooGenericPool": { "items": [{ "segmentId", "groupKey", "summary", "sentences", "at", "expireAt",
 *                                   "runs": [{ "face", "peg", "ties" }] }] },
 *   "core": { "creedIds": ["creed:F08-P3#1"], "entryIds": ["A#1#3,4"], "pegIds": ["F01-P1"],
 *             "updatedAt": 1700000000000 },
 *   "creeds": { "items": [{ "id": "creed:F08-P3#1", "peg": "F08-P3", "claim": "…", "supports": ["A#1#3,4"],
 *                           "counters": [], "status": "standing", "since": 1700000000000,
 *                           "omen": { "kind": "表态", "at": 1700000000000, "segmentId": "A#1" },
 *                           "history": [] }],
 *               "guesses": [{ "peg": "F07-P1", "claim": "…", "votes": [{ "id": "…", "vote": "支持" }], "at": 0 }],
 *               "updatedAt": 1700000000000 }
 * }
 * ```
 * 运行时形状的唯一事实源仍是 `topic-agent.ts:TidyStore` 与 `app/data/topic-store-schema.json`；
 * 本件是它的一份**可序列化镜像**（字段逐项同形，不新增、不改名）。
 * 〔H314〕`core` 是**本件独有的形状**（TidyStore 类型暂未扩；见「未接线」）：条目在库里没有
 * `id` 字段，所以 `entryIds` 的条目身份＝`entryIdOf(peg, entry)` 的派生键 `segmentId#句序号`；
 * `pegIds` **不独立存两份真相**——由 `entryIds` 派生，读盘时重算并与文件比对，不一致即抛。
 *
 * ## 读旧写新（H314 迁移口径，逐条）
 * - v2（带 `tooGenericPool`、无 `core`）与 v1（带 `pendingPool`，另按 H312 迁进太泛池）都能**读**：
 *   读出来时 `core` **自动补空集**（`{ creedIds: [], entryIds: [], pegIds: [], updatedAt: 0 }`）——旧文件里没有核心集，
 *   补空是「没有核心」的如实表达，不是编造（`_tmp/h314/migrate.md` 有往返读数）。
 * - 〔H317〕v4 文件（`core` 没有 `creedIds`）读入时 `core.creedIds` **自动补空数组**——v4 的核心集只记了撑住断言的
 *   条目、没记信念本体，补空＝如实表达「这份文件里没有被当作核心的信念」（`_tmp/h317/migrate.md` 有往返读数）。
 * - 写出去一律 v5（带 `creeds` ＋ `core.creedIds`）。v5 文件缺 `core`／`core.creedIds`／`creeds` ⇒ 抛（形状不符；
 *   不静默补空，免得把「丢了核心」「丢了信念本体」当正常）。〔H316〕v3 及更旧的文件读入时 `creeds` **自动补空池**。
 * - 本件只管形状：`toDiskShape`／`fromDiskShape`／`setCore` 都是纯函数，I/O 在适配层
 *   `app/src/adapters/topic-store-file.ts`。
 *
 * ## 未接线（如实登记）
 * 本单只给 `core` 的形状、`setCore` 与校验，**没有产品调用点**：`topic-agent.ts` 的
 * `applyTidySegment`／`appendTooGeneric` 返回的新库仍不带 `core`（扩那两个纯函数＝下一单）。
 * 在那之前，整理链写出的是**空 core**；`toDiskShape` 不因此抛（抛会把整条整理链打断），
 * 但会在报告里标明这条缺口——不是「已经保住核心集」。
 *
 * ## 读旧写新（H312 待定池 → 太泛池；v1 专用）
 * - 认得 `version='topic-store/v1'`（带 `pendingPool`）：读出来时把每条待定池条目**迁进太泛池**
 *   ```
 *   { segmentId, groupKey, summary:'', sentences:[],
 *     at, expireAt: at + LEGACY_PENDING_TTL_MS（1 小时，最短档）,
 *     runs: [{ face, peg, ties }] }        // 旧 runId 不再落库，票面留着
 *   ```
 *   旧条目没存摘要与句序号（H308 的待定池形状本来就没有），迁移后这两个字段为空串／空数组——
 *   **不编造摘要**；`expireAt` 按 H312 最短档给 1 小时（旧待定池没有 DDL，从迁移时刻起算）。
 * - 写出去一律是 v2（`tooGenericPool`），**不再写 `pendingPool`**。
 * - v2 文件里若同时出现 `pendingPool`：忽略它（写新不写旧；旧字段只是读兼容）。
 *
 * ## 校验纪律（坏文件不静默清空）
 * `fromDiskShape` 只抛不修：
 * - 版本不符（既不是当前 v5 也不在旧版本白名单）⇒ 抛，并在消息里给恢复建议（**不**当空库继续，**不**覆盖原文件）；
 * - 字段缺／类型不对 ⇒ 抛，点名到字段路径（如 `tooGenericPool.items[0].runs[1].ties`）；
 * - 桩 id 不在 `motifs.json`（调用方传 `pegIds`）⇒ 抛，点名那个 id。
 */
import type { CreedPool } from './creed-store.js';
import type { TidyStore } from './topic-agent.js';
import { type MemoryBlock } from './blockchain.js';
/**
 * 磁盘形状的版本号（改形状必须改它，并写迁移；不静默兼容）。
 * 〔memory-v2 覆盖版·§7〕v7 → **v8**：块形状换成 v8（`id/level/seg/entries[{ref,at,text,tokens,level}]/prevHash/hash/mergedFrom[]`）。
 * **旧 v6／v7 文件不读、不迁移**（`docs/memory-v2.md` §6「旧块…按新格式重来」；`docs/plan-memory-v2-override.md` §二）。
 */
export declare const TOPIC_STORE_VERSION = "topic-store/v8";
/**
 * 还能**读**的旧版本：**空**（旧数据作废）。
 * `docs/memory-v2.md` §6：「旧数据迁移：无时刻的旧 `records`、旧块（旧的不沿用，按新格式重来）」；
 * `docs/plan-memory-v2-override.md` §二：「旧 `product/archives/**`、`app/runtime/**`、v6/v7 库：**不读、不迁移、不转换**」。
 * ⇒ v7 及更旧的库文件一律按「版本不符」拒读（不静默清空、不自动迁移、原文件原样留着）。
 */
export declare const TOPIC_STORE_LEGACY_VERSIONS: readonly [];
/** 旧待定池条目迁移时的 DDL：最短档 1 小时（与 `tidy-vote.json:params.tooGenericTtlMs` 同值）。 */
export declare const LEGACY_PENDING_TTL_MS: number;
/**
 * 核心集里**信念本体**的槽位数（〔R61b〕口径：核心位置＝15 个母题面，每面 1 条）。
 * 旧口径「核心记忆 ≤5，超了报错」已由所有者裁定取消（「每个面一条，面内选举」）；
 * 面内唯一性由 `creed-face.ts:electCoresByFace` 保证，本件只判「不超 15 个槽」。
 * 条目侧（`entryIds`）不再设固定条数上限：它是核心信念支撑条目的派生读数，条数随核心信念走。
 */
export declare const TOPIC_STORE_CORE_MAX = 15;
/** 磁盘形状的 kind（与 version 一起作双重指纹：防止别的 JSON 被当成本库）。 */ export declare const TOPIC_STORE_KIND = "topic-store";
/**
 * 〔R70〕条目级遗忘 DDL 的磁盘形状（与 `topic-agent.ts:TidyEntryDdl` 逐项同形）。
 * 五个字段全是读数：`expiresAt`＝落桩时刻 ＋ `ttlMs`，`tierId`／`tierLabel` 引用
 * `app/data/forget-ddl.json:ladder` 的档位，`why` 是「为什么这档」那一句。
 */
export interface TopicStoreDiskEntryDdl {
    readonly expiresAt: number;
    readonly ttlMs: number;
    readonly tierId: string;
    readonly tierLabel: string;
    readonly why: string;
}
/** 一条桩上 entry 的磁盘形状（与 `TidyPegEntry` 逐项同形）。 */
export interface TopicStoreDiskEntry {
    readonly segmentId: string;
    readonly summary: string;
    readonly sentences: readonly number[];
    readonly at: number;
    readonly ties: number;
    /** 〔R70〕可选：缺席＝还没算过 DDL（旧文件／旧条目）；有 ⇒ 到期由整理链末尾的扫除真删。 */
    readonly ddl?: TopicStoreDiskEntryDdl;
}
/** 一个桩结点的磁盘形状（与 `TidyPegNode` 逐项同形）。 */
export interface TopicStoreDiskPeg {
    readonly peg: string;
    readonly topic: string;
    readonly entries: readonly TopicStoreDiskEntry[];
}
/** 未成条池一条的磁盘形状（与 `TidyUnpeggedItem` 逐项同形；`at` 供 DDL 判断）。 */
export interface TopicStoreDiskUnpeggedItem {
    readonly segmentId: string;
    readonly summary: string;
    readonly sentences: readonly number[];
    readonly at: number;
    /** 〔R70〕可选：无桩 ⇒ 定档走最短档（1 小时）；缺席＝还没算过。 */
    readonly ddl?: TopicStoreDiskEntryDdl;
}
/** 太泛池里一跑的磁盘形状（与 `TidyGenericRun` 逐项同形）。 */
export interface TopicStoreDiskGenericRun {
    readonly face: string;
    readonly peg: string;
    readonly ties: number;
}
/** 太泛池一条的磁盘形状（与 `TidyGenericItem` 逐项同形；`expireAt` 供 DDL 判断）。 */
export interface TopicStoreDiskGenericItem {
    readonly segmentId: string;
    readonly groupKey: string;
    readonly summary: string;
    readonly sentences: readonly number[];
    readonly at: number;
    readonly expireAt: number;
    readonly runs: readonly TopicStoreDiskGenericRun[];
}
/**
 * 〔H314〕**核心记忆集合**：核心信念的入集 ＋ 由它们派生的核心线（桩）。
 * 〔H317〕追加 `creedIds`：**信念本体进核心集**（每条都必须是对应信念池里 status='standing' 的那条）。
 * 〔R61b〕容量口径改「按面 15 槽」：核心位置＝15 个母题面每面 1 条（`≤15`），`≤5` 已取消。
 * ```
 * { creedIds: [≤15], entryIds: [不限条数，派生], pegIds: [派生，指含核心条目的桩], updatedAt }
 * ```
 * 合计口径（写清，免得两处口径打架）：
 * - `creedIds` 是**主路径**：核心记忆的语义是「被事实顶住够久的那句断言」，所以核心集里放的是 creed id；
 * - `entryIds` 是**兼容旧路径**：仍记撑住那些断言的条目身份键（H314 起的核心条目，供旧消费者与关联级沿用）；
 * - `creedIds` 按 15 个槽校验（`TOPIC_STORE_CORE_MAX`）；「一面对一条」由选举保证
 *   （`creed-face.ts:electCoresByFace`），本件不重算面。
 * 纪律：`pegIds` **不独立存两份真相**（由 `entryIds` 派生）；条目 id 由 `entryIdOf` 派生
 * （库里的 entry 没有 `id` 字段，见文件头）；超槽报错，不静默截断。
 */
export interface TopicStoreCore {
    /** 〔H317〕进核心的信念（creed id）；≤15（按面 15 槽），每条必须在信念池里 status='standing'。 */
    readonly creedIds: readonly string[];
    readonly entryIds: readonly string[];
    readonly pegIds: readonly string[];
    readonly updatedAt: number;
}
/** 带核心集的库（`fromDiskShape` 与 `setCore` 的返回类型；仍可当 `TidyStore` 用）。 */
export type TidyStoreWithCore = TidyStore & {
    readonly core: TopicStoreCore;
};
/**
 * 〔H316〕带**信念池**的库：`creeds`（`{items, guesses, updatedAt}`，形状与校验在 `creed-store.ts`）。
 * `fromDiskShape` 返回它；`setCore`／`setCreeds` 都保留另一个字段（互不覆盖）。
 */
export type TidyStoreWithCreeds = TidyStoreWithCore & {
    readonly creeds: CreedPool;
};
/** 核心集在磁盘上的形状（与 `TopicStoreCore` 逐项同形；v5 起必带 `creedIds`）。 */
export interface TopicStoreDiskCore {
    readonly creedIds: readonly string[];
    readonly entryIds: readonly string[];
    readonly pegIds: readonly string[];
    readonly updatedAt: number;
}
/** 〔H330〕原始记录里一句的磁盘形状（与 `TidyRawSentence` 逐项同形）。 */
export interface TopicStoreDiskRawSentence {
    readonly idx: number;
    readonly speaker: string;
    readonly text: string;
    readonly t: number | null;
    readonly at: number;
    readonly referencedBy: readonly string[];
}
/** 〔H330〕一段原始记录的磁盘形状（与 `TidyRawRecord` 逐项同形）。 */
export interface TopicStoreDiskRawRecord {
    readonly segmentId: string;
    readonly sentences: readonly TopicStoreDiskRawSentence[];
}
/** 整库的磁盘形状。 */
export interface TopicStoreDisk {
    readonly kind: typeof TOPIC_STORE_KIND;
    readonly version: string;
    readonly pegs: readonly TopicStoreDiskPeg[];
    readonly unpegged: {
        readonly items: readonly TopicStoreDiskUnpeggedItem[];
        readonly expireAt: number;
    };
    readonly tooGenericPool: {
        readonly items: readonly TopicStoreDiskGenericItem[];
    };
    /** 〔H314〕核心记忆集合（v3 起必有；旧文件读入时补空集；〔H317〕v5 起必带 `creedIds`）。 */
    readonly core: TopicStoreDiskCore;
    /** 〔H316〕信念池（v4 起必有；v3 及更旧的文件读入时补空池）。 */
    readonly creeds: CreedPool;
    /** 〔H330〕原始记录（v6 起必有；v5 及更旧的文件读入时补空数组）。 */
    readonly rawRecords: readonly TopicStoreDiskRawRecord[];
    /** 〔memory-v2 覆盖版·§7〕记忆块链（v8 起必有；块形状 v8，见 `blockchain.ts`）。 */
    readonly blocks: readonly MemoryBlock[];
}
/**
 * **库 → 磁盘形状**（纯函数）：字段逐项抄，不排序、不去重、不补默认值（顺序即库的现状）。
 * 返回的对象既可直接 `JSON.stringify` 落盘，也可原样回喂 `fromDiskShape` 做往返比对。
 * 〔H312〕写 `tooGenericPool`（**不写** `pendingPool`）。〔H314〕写 `core`（库缺该字段 ⇒ 空集，见文件头「未接线」）。
 */
export declare function toDiskShape(store: TidyStore): TopicStoreDisk;
/**
 * **磁盘形状 → 库**（纯函数；校验只抛不修）。
 * 〔memory-v2 覆盖版〕只认当前形状 `topic-store/v8`：旧 v7 及更旧的库**不读、不迁移**
 * （`docs/plan-memory-v2-override.md` §二），版本不符 ⇒ 抛并给恢复建议（不清空、不覆盖）。
 *
 * @param raw   已 `JSON.parse` 出来的值（本件不读盘）
 * @param pegIds `app/data/motifs.json` 里的桩 id 集合（45 个）——桩 id 不在里面 ⇒ 抛
 * @param source 出错时点名的来源（缺省 `app/runtime/topic-store.json`）
 */
export declare function fromDiskShape(raw: unknown, pegIds: ReadonlySet<string>, source?: string): TidyStoreWithCore;
/** 库里的块链（缺 ⇒ 空数组；不改写、不排序）。 */
export declare function blocksOf(store: {
    readonly blocks?: readonly MemoryBlock[];
}): readonly MemoryBlock[];
/**
 * 一条桩上 entry 的**身份键**：`segmentId#句序号`（如 `A#1#3,4`）。
 *
 * 库里的 entry 没有 `id` 字段（`TidyPegEntry` 与 `app/data/topic-store-schema.json` 同形，本单不改那个形状），
 * 所以核心集用这个派生键指条目：同一段里同一群句子的条目唯一（句序号在同一段里不重叠），
 * 与「第几条」这种会随追加而漂的序号无关。
 * 〔H324〕公式本体在 `topic-agent.ts:tidyEntryIdentityOf`（落库去重与这里必须同一个键）；
 * 本函数只负责**校验并点名到字段**，再把公式交给它。
 */
export declare function entryIdOf(peg: string, entry: {
    readonly segmentId: string;
    readonly sentences: readonly number[];
}): string;
/** 空核心集（旧库迁移的落点：没有核心＝空集，不是编造一条核心）。 */
export declare function emptyCore(): TopicStoreCore;
/** 库里的核心集（内存库可能没有这个字段 ⇒ 空集：读旧库兼容；有 ⇒ 校验后返回）。 */
export declare function coreOf(store: unknown, source?: string): TopicStoreCore;
/** `setCore` 的读数（`store` 是新库，入参不动）。 */
export interface SetCoreReading {
    readonly store: TidyStoreWithCore;
    readonly core: TopicStoreCore;
}
/**
 * **设核心集**（纯函数）：`entryIds` 手工／模型指定，`creedIds` 由升核心的读数给，`now` 由调用方给。
 *
 * 五条纪律（任一条不满足 ⇒ 抛，不静默改）：
 * 1. `entryIds` 里的每个 id 必须能对上 store 桩 entries 里的条目（`entryIdOf` 派生键），否则点名到下标；
 * 2. `pegIds` 由 `entryIds` 派生（不独立存两份真相，调用方不给）；
 * 3. 上限 `TOPIC_STORE_CORE_MAX`＝15（〔R61b〕按面 15 槽）：`creedIds` 超 15 条报错，**不静默截断**；重复 id 同样报错；
 *    `entryIds` 不再设固定条数上限（它是核心信念支撑条目的派生读数，见 `readCoreEntryIds`）；
 * 4. 〔H317〕`creedIds` 每条必须是 store 的信念池里 status='standing' 的那条（非 standing／查无此条 ⇒ 抛）；
 * 5. `now` 必须是有限数（本件不读时钟）。
 * 不传 `creedIds` ⇒ 空数组（H314 起的旧调用只设条目，等价于「这次没有信念入核心」）。
 */
export declare function setCore(store: TidyStore | TidyStoreWithCore, entryIds: readonly string[], now: number, options?: {
    readonly creedIds?: readonly string[];
    readonly source?: string;
}): TidyStoreWithCore;
/**
 * **设信念池**（纯函数〔H316〕）：先按 `creed-store.ts:readCreedPool` 校验（桩 id 对桩表、一桩最多一条未作废、
 * id 不重复、支撑与反例不交叉），再整段写进库；`core` 原样保留（两个段互不覆盖）。
 *
 * @throws 池形状不对／桩 id 不在 `motifs.json`／同桩两条未作废 ⇒ 抛并点名（不静默丢弃坏的信念）
 */
export declare function setCreeds(store: TidyStore | TidyStoreWithCore | TidyStoreWithCreeds, creeds: unknown, now: number, options?: {
    readonly source?: string;
    readonly pegIds?: ReadonlySet<string>;
}): TidyStoreWithCreeds;
