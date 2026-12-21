/**
 * adapters/topic-store-file.ts —— 〔H311〕**话题库落盘（读写都只在本层）**
 *
 * ## 为什么有本件
 * 调查（`_tmp/h311/persistence-audit.md`）钉死的事实：tidy 库（桩结点 ＋ 未成条池 ＋ 待定池）
 * 原先**全树只在 `core/memory/daypart-close-tidy.ts:tidyDaypartSegments` 的局部变量／返回值里存活**，
 * 没有任何 `writeFile`／`saveStore`／`app/runtime/*.json` 落点 ⇒ 进程重启即丢。
 * 本件只做**三件事**，形状与校验一律走 `core/memory/topic-store.ts`（纯函数，零 I/O）：
 * ```
 * readTopicStore()   ：读盘 → fromDiskShape（文件不存在 ⇒ 空库；坏文件 ⇒ 抛，不清空）
 * writeTopicStore()  ：toDiskShape → 原子写（.tmp → rename → 回读逐字校验）
 * tidyDaypartPersistingStore() ：一次整理一次写（整理前读一次、整理成功后落盘一次）
 * ```
 *
 * ## 纪律
 * - **核心零 I/O**：`core/memory/topic-store.ts` 不 import `node:fs`；磁盘读写只在本件。
 * - **一次整理一次写**：`tidyDaypartPersistingStore` 只在 `tidyDaypartSegments` 正常返回后写**一次**，不逐条写。
 * - **坏文件不静默清空**：`readTopicStore` 抛（版本不符／字段缺／桩 id 不在 motifs.json 三种都抛），
 *   抛之前**不写盘**；原文件原样留着，恢复建议写在异常消息里。
 * - **路径进数据件**：`app/data/topic-store-file.json` 的 `file`／`storeVersion`（可配）；
 *   自跑／门禁传 `storeFile` 指到 `_tmp/**` 就不会碰真实运行态。
 *
 * ## 谁调它（〔H313〕已接线）
 * 既有产品路径里**没有** `tidyDaypartSegments` / `shouldTidyAtDaypartEnd` 的调用点（时段收尾整理未接进
 * `/turn`／结算链）。〔H313〕补上唯一一处接线：`closeDaypartAndPersist`——**先用 H277 的判定门控
 * `tidyDaypartSegments`**，判定 `true` 才走「先 expire ⇒ 再整理 ⇒ 再落盘」，判定 `false` 则**碰都不碰库
 * 文件**、把该时段片段留成 `pendingFragments`。端到端读数见 `_tmp/h313/e2e.md`／`node app/scripts/h313-e2e-chain.mjs`。
 */
import type { PendingFragment, ShouldTidyReading, TidyDaypartSegmentsRequest, TidyDaypartSegmentsResult } from '../core/memory/daypart-close-tidy.js';
import type { TidyPegTable, TidyStore } from '../core/memory/topic-agent.js';
import type { PackDaypartReading } from './pack-wire.js';
import type { AssignEntryDdlReading, SweepExpiredEntriesReading } from '../core/memory/entry-ddl.js';
import type { DemotedItem, DemoteParams } from '../core/memory/creed-demote.js';
import type { PromoteParams, PromoteReading } from '../core/memory/creed-store.js';
import type { FaceTable } from '../core/memory/creed-face.js';
import { type CreedConfig } from './creed-config.js';
/** 路径与版本的数据件（可配；本件不自定位）。 */
export declare const TOPIC_STORE_FILE_CONFIG = "app/data/topic-store-file.json";
/** 缺省落点（数据件缺失时的兜底字面量；与数据件逐字相同，由 `app/scripts/h311-topic-store-check.mjs` 比对）。 */
export declare const TOPIC_STORE_FILE = "app/runtime/topic-store.json";
/** 数据件里的配置（读了就按它走）。 */
export interface TopicStoreFileConfig {
    readonly kind: string;
    readonly version: number;
    readonly file: string;
    readonly storeVersion: string;
}
/** 读路径配置（缺文件／字段不对一律抛；**不**猜路径）。 */
export declare function loadTopicStoreFileConfig(file?: string): TopicStoreFileConfig;
/** 一次读盘的读数（`exists:false` ⇒ 空库，不是错误）。 */
export interface TopicStoreRead {
    readonly file: string;
    readonly exists: boolean;
    readonly chars: number;
    readonly store: TidyStore;
}
/**
 * **读库**：文件不存在 ⇒ 空库（`exists:false`）；文件存在 ⇒ 按磁盘形状校验后还原。
 * 坏文件（版本／字段／桩 id）⇒ 抛，异常消息带恢复建议；**本函数不写盘**（不会把库清空）。
 */
export declare function readTopicStore(file?: string, table?: TidyPegTable): TopicStoreRead;
/** 一次落盘的读数（`verified`＝写后回读逐字相同；条目数是给人看的现状读数）。 */
export interface TopicStoreWrite {
    readonly file: string;
    readonly chars: number;
    readonly verified: boolean;
    readonly version: string;
    readonly kind: string;
    readonly pegs: number;
    readonly entries: number;
    readonly unpegged: number;
    /** 〔H312〕太泛池条数（旧读数里的 `pending` 已改名：待定池不存在了）。 */
    readonly tooGeneric: number;
    /** 〔H330〕原始记录：几段、几句（`referenced`＝被至少一条摘要引用的句数）。 */
    readonly rawSegments: number;
    readonly rawSentences: number;
    readonly rawReferenced: number;
}
/**
 * **写库**：`toDiskShape` → 唯一写入口（`core/persist/store.ts` 的整份替换）。
 *
 * 写者＝抄写 agent（`agent:scribe`，这一份数据的主人）；时刻＝调用方给的 `at`
 * （整理这一拍的请求时刻）；没给 ⇒ 取本适配层的此刻（整理是入口动作，不是数据时间）。
 */
export declare function writeTopicStore(file: string | undefined, store: TidyStore, at?: number): TopicStoreWrite;
/** `tidyDaypartPersistingStore` 的入参：整理链入参 ＋ 可覆盖的落点（`store` 显式给了就不读盘）。 */
export interface PersistedTidyRequest extends TidyDaypartSegmentsRequest {
    /** 落点（缺省＝数据件的 `file`）。自跑／门禁指到 `_tmp/**`。 */
    readonly storeFile?: string;
    /** 显式库（给了就不读盘；用于回退与自检）。 */
    readonly store?: TidyStore;
}
/** `tidyDaypartPersistingStore` 的读数：整理读数 ＋ 落盘读数 ＋ 回读一致性。 */
export interface PersistedTidyReading {
    readonly result: TidyDaypartSegmentsResult;
    readonly store: TidyStore;
    readonly file: string;
    /** 整理前读盘的结果（`exists:false` ⇒ 空库起手；`chars` 是读到的原文件字节数）。 */
    readonly read: {
        readonly exists: boolean;
        readonly chars: number;
    };
    /** 落盘读数（`verified`＝写后回读逐字相同）。 */
    readonly write: TopicStoreWrite;
    /** 落盘后**另起一次读盘**再 `fromDiskShape`：与写进去的库是否是同一个磁盘形状（逐字节比 `toDiskShape` 的产物）。 */
    readonly readBackEquals: boolean;
    /** 整理失败（`tidyDaypartSegments` 抛）时为 false ⇒ 不写盘、原文件保持原样。 */
    readonly persisted: boolean;
    /** 落盘后回读到的库（〔H318〕核心维护读它，**不再另读一次盘**）。 */
    readonly readBack: TidyStore;
    /** 〔R70〕落桩完成时算的条目 DDL（补算条数／逐条读数；已有 DDL 的条目不动）。 */
    readonly ddl: AssignEntryDdlReading;
}
/**
 * 〔H318〕**整理链返回值不带 `core`／`creeds`**（`tidyDaypartSegments` 重建的库只有四个池；H311/H314 登记过的缺口）。
 * 落盘前把**读盘时读到的**两段原样接回：否则「整理一次」＝把核心集与信念池写成空，
 * 调度链尾的 `promoteCore`／`demoteCore` 就永远看到空库（「核心也会掉」成了摆设）。
 * 条目只追加不删除（整理只改桩／两池），所以 `core.entryIds` 接回后仍能对上库里的条目。
 * 〔H330〕`rawRecords` 由整理链自己维护（入库／打标记），这里**只在整理链没带时**才接回旧值——
 * 不接回会把这一次入库的原始记录整段丢掉。
 */
export declare function carryCoreAndCreeds(next: TidyStore, previous: TidyStore): TidyStore;
/**
 * **时段收尾整理 ＋ 落盘一次**（本层是唯一 I/O 点）：
 * ```
 * ① 整理前读一次盘（文件不存在 ⇒ 空库；坏文件 ⇒ 抛，不写盘）
 * ② tidyDaypartSegments(store)（core，纯内存，返回新库）
 * ③ 〔R70〕**落桩完成时算 DDL**：`entry-ddl.ts:assignEntryDdl` 给每条还没算过的条目
 *    （桩条目 ＋ 未成条池条目）算 `expiresAt = 落桩时刻 + ttl` 并落进条目；已有 DDL 的一律不动（不续命）；
 * ④ 成功 ⇒ 写一次盘（一次整理一次写，不逐条写）＋ 写后回读逐字比对
 *    失败 ⇒ 抛，盘上原文件不动
 * ```
 * ③ 放在**写盘之前**：算 DDL 与落桩是同一次落盘（不额外多写一次盘）；取料口在这里
 * （`loadTidyPegTable`／`loadForgetDdlTable`），纯函数在 `core/memory/entry-ddl.ts`。
 */
export declare function tidyDaypartPersistingStore(request: PersistedTidyRequest): Promise<PersistedTidyReading>;
/** 磁盘形状的两个常量（给自检／读数用；形状本体在 `core/memory/topic-store.ts`）。 */
export declare const TOPIC_STORE_DISK: Readonly<{
    kind: "topic-store";
    version: "topic-store/v8";
}>;
/** 收尾判定的参数件（`minTurns`／`idleMs` 的唯一事实源；代码常量只是运行时副本）。 */
export declare const DAYPART_CLOSE_PARAMS_FILE = "app/data/daypart-close.json";
/** 收尾判定的两个阈值（数据件 `params` 里读出来的两格）。 */
export interface DaypartCloseParams {
    readonly minTurns: number;
    readonly idleMs: number;
}
/**
 * **读收尾判定参数**（`app/data/daypart-close.json` 的 `params.minTurns`／`params.idleMs`）。
 * 坏数据件（kind 不符／两格不是正整数）一律抛——不静默退回代码常量。
 */
export declare function loadDaypartCloseParams(file?: string): DaypartCloseParams;
/** `closeDaypartAndPersist` 的入参：整理链入参 ＋ 落点 ＋ **触发判定**用的三格。 */
export interface DaypartCloseRequest extends PersistedTidyRequest {
    /** 该时段最后一次对话的时刻（epoch 毫秒；判定 ② 用）。 */
    readonly lastTurnAt: number;
    /** 该时段内的对话轮数（判定 ③ 用；调用方数，本层不猜）。 */
    readonly daypartTurns: number;
    /** ③ 的下限；缺省读 `app/data/daypart-close.json:params.minTurns`（＝3）。 */
    readonly minTurns?: number;
    /** ② 的下限（毫秒）；缺省读同数据件 `params.idleMs`（＝900000）。 */
    readonly idleMs?: number;
    /** 判定参数件（缺省＝`app/data/daypart-close.json`）。 */
    readonly daypartCloseParamsFile?: string;
    /** 时区偏移（缺省 UTC+8，与 H274 同一份）。 */
    readonly utcOffsetHours?: number;
    /** 〔H318〕升／降的判据件（缺省读 `app/data/creed.json`；自跑可给对象，免得改真实参数件）。 */
    readonly creedConfig?: CreedConfig;
    /** 〔H318〕同上，给参数件路径（`creedConfig` 优先）。 */
    readonly creedConfigFile?: string;
}
/** 〔H318〕链尾一次核心维护的读数（纯函数，读内存库，无新调用）。 */
export interface CoreMaintenanceReading {
    /** `promoteCore` 的逐条读数（门槛过没过、why）。 */
    readonly promote: PromoteReading;
    /** 这一次新升进核心的 creed id（已在核心集里的不算）。 */
    readonly promoted: readonly string[];
    /** 这一次掉出核心的信念。 */
    readonly demoted: readonly DemotedItem[];
    /** 核心集／信念池是否有变动（`true` ⇒ 再落盘一次；`false` ⇒ 一次整理只写一次）。 */
    readonly changed: boolean;
    /** 升格被推迟的原因（核心集容量已满等）；没推迟 ⇒ null。 */
    readonly skipped: string | null;
    /** 第二次落盘的读数；`changed=false` ⇒ null。 */
    readonly write: TopicStoreWrite | null;
    /** 第二次落盘后回读与写进去的磁盘形状是否逐字相同；`changed=false` ⇒ null。 */
    readonly readBackEquals: boolean | null;
}
/** `closeDaypartAndPersist` 的读数。 */
export interface DaypartCloseReading {
    /** H277 的判定读数（`tidied` 完全由它决定；理由里带真实分钟数／轮数）。 */
    readonly reading: ShouldTidyReading;
    /** 判定 `true` 且整条链跑完 ⇒ true；判定 `false` ⇒ false（**没读盘、没调模型、没写盘**）。 */
    readonly tidied: boolean;
    /** 判定 `true` 后的整理＋落盘读数；判定 `false` ⇒ null。 */
    readonly persisted: PersistedTidyReading | null;
    /** 落盘读数（同 `persisted.write`）；判定 `false` ⇒ null。 */
    readonly write: TopicStoreWrite | null;
    /**
     * 要挂起、等下次一起整理的片段：
     * - 判定 `false` ⇒ **未整理待挂起**：原有未整理的 pending ＋ 本时段事件（`tidiedAt:null`，原文不丢）；
     * - 判定 `true` ⇒ 整理返回值里的 `pending`（N 跑全失败、原文保留的那些段）。
     */
    readonly pendingFragments: readonly PendingFragment[];
    /** 库文件是否被读过／写过（判定 `false` ⇒ false：一个字节都没动）。 */
    readonly touchedStore: boolean;
    /** 〔H318〕链尾核心维护的读数；判定 `false` ⇒ null（碰都不碰库文件）。 */
    readonly maintenance: CoreMaintenanceReading | null;
    /** 〔R70〕落桩完成时算的条目 DDL 读数（补算了几条、每条 ttl／档名／为什么这档）；判定 `false` ⇒ null。 */
    readonly ddl: AssignEntryDdlReading | null;
    /** 〔R70〕链尾扫除的读数（删了哪些到期条目、每条 ttl／档名／理由、核心集摘了几条）；判定 `false` ⇒ null。 */
    readonly sweep: SweepChainReading | null;
    /**
     * 〔memory-v2 覆盖版·R1〕**打包读数**：时段收尾把该段输入行打成区块 v8（`adapters/pack-wire.ts`）。
     * 判定 `false` ⇒ null（那一段还没收尾，不打）；打包**在整理之前**跑，整理失败也照样有块。
     */
    readonly pack: PackDaypartReading | null;
    /** 打包抛了的话这一句（`docs/memory-v2.md` §3-R1 的打包没落上）；没抛 ⇒ null。 */
    readonly packGap: string | null;
}
/** 〔R70〕链尾扫除 ＋ （只在真的删了东西时）第三次落盘的读数。 */
export interface SweepChainReading {
    /** 扫除读数本体（`deleted` 逐条带 entryId／peg／ttl／档名／理由／被谁引用）。 */
    readonly reading: SweepExpiredEntriesReading;
    /** 这次扫除是否落盘（`false` ⇒ 一条没删，盘上一个字节没动）。 */
    readonly write: TopicStoreWrite | null;
    /** 落盘后回读是否与写进去的磁盘形状逐字相同；`write=null` ⇒ null。 */
    readonly readBackEquals: boolean | null;
}
/**
 * **时段收尾一条链（〔H313〕接线点 ＋〔H318〕链尾核心维护 ＋〔R70〕条目级遗忘 DDL）**：
 * ```
 * ① shouldTidyAtDaypartEnd({now,lastTurnAt,daypartTurns,minTurns,idleMs})   （H277，纯判定）
 * ② false ⇒ 不整理、不落盘：返回 pendingFragments（原文挂着等下次），库文件不读不写
 * ③ true  ⇒ tidyDaypartPersistingStore：
 *      ③-a 读盘（缺文件 ⇒ 空库；坏文件 ⇒ 抛，不写盘）
 *      ③-b tidyDaypartSegments：**开头先 expireGenericPools**（H312：未成条池／太泛池按 TTL 真删）
 *          ⇒ 逐段 N 跑 → voteTidy → 落桩／未成条池／太泛池（H310）
 *      ③-c 〔R70〕**落桩完成时算条目 DDL**（`entry-ddl.ts:assignEntryDdl`：`expiresAt = 落桩时刻 + ttl`）
 *      ③-d 整理成功 ⇒ writeTopicStore 写一次（H311；DDL 随同一次落盘）
 * ④ 〔H318〕链尾跑一次 maintainCore：promoteCore（升核心）＋ demoteCore（30 天没用 ⇒ 掉核心），
 *    两个都是纯函数、读内存库（③-d 的回读结果），**无新调用**；有升／降 ⇒ 再写一次盘。
 * ⑤ 〔R70〕**链尾扫一次**（`sweepChainEnd` ⇒ `entry-ddl.ts:sweepExpiredEntries`）：删 `expiresAt <= now`
 *    的条目并逐条留读数；一条没删就不写盘（同一时刻连跑第二次走这条），删了才写第三次。
 *    睡眠结算链里**接不了**（H277·T9 钉死睡眠链内不许整理调用）。
 * ```
 * `minTurns`／`idleMs` 缺省从数据件读（不写死在接线层）；`tidy` 参数（runs／TTL）由
 * `tidyDaypartSegments` 自己从 `app/data/tidy-params.json`／`app/data/forget-ttl.json` 读；定档表走 `forget-ddl.ts:loadForgetDdlTable`。
 * **本函数只接线，不改任何一件的内部逻辑**（四档与算式一个字没动）。
 */
export declare function closeDaypartAndPersist(request: DaypartCloseRequest): Promise<DaypartCloseReading>;
/**
 * 〔R70〕**整理链末尾的一次扫除**（`entry-ddl.ts:sweepExpiredEntries`，纯函数）：
 * ```
 * ① 删 `ddl.expiresAt <= now` 的条目（桩条目 ＋ 未成条池条目；到期即删，不是打标记）
 * ② 一条没删 ⇒ 不写盘（`write:null`，盘上一个字节没动；同一时刻连跑第二次走这条）
 * ③ 删了东西 ⇒ 用既有写口 `writeTopicStore` 写一次 ＋ 回读逐字比对（这是本链最多三次写盘里的一次，
 *    只在真有到期条目时发生；日常路径仍是一次整理 ＋ 一次核心维护）
 * ```
 * 只删条目：桩结点、太泛池、原始记录、信念本体都不动；被核心集引用的条目**照样删**（见 core 里的策略说明）。
 */
export declare function sweepChainEnd(input: {
    readonly file: string;
    readonly store: TidyStore;
    readonly now: number;
}): SweepChainReading;
/**
 * 〔H318〕**链尾核心维护**（`promoteCore` ＋ `demoteCore`，纯函数，读内存库，无新调用）：
 * ```
 * ① 从内存库取信念池与核心集（缺段 ⇒ 空池／空集）
 * ② promoteCore(池, 升核心门槛, now, 桩→面表, 当前核心集) ⇒〔R61b〕**按面 15 槽面内选举**：
 *    每面取一条为核；被同面更强顶掉的旧核转 `superseded` 并写沿革记录（不删）
 * ③ demoteCore({core, creeds, now, idleMs}) ⇒ 30 天没用到的那几条掉出核心集（信念仍 standing）
 * ④ 有变动 ⇒ setCreeds（记 demotedAt／supersededAt＋沿革）＋ setCore（新核心集）⇒ 再写一次盘 ＋ 回读比对
 *    无变动 ⇒ 只写一次（不产生第二次写盘）
 * ```
 * 〔R61b〕容量口径：**按面 15 槽**（15 个母题面 × `coresPerFace`）。旧「核心集条目 > `coreMax` ⇒ 整条推迟升格」
 * 已随 `coreMax` 取消：不再有「超了几条就一条都不升」这条路（同面比较决定谁占位，`skipped` 恒为 null）。
 */
export declare function maintainCore(input: {
    readonly store: TidyStore;
    readonly file: string;
    readonly now: number;
    readonly promoteParams: PromoteParams;
    readonly demoteParams: DemoteParams;
    readonly pegIds?: ReadonlySet<string>;
    /** 〔R61b〕桩→面表（缺省从 `app/data/motifs.json` 造；自跑可显式注入）。 */
    readonly faceTable?: FaceTable;
}): CoreMaintenanceReading;
