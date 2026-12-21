/**
 * core/memory/unpegged-expiry.ts —— 〔H310·ddl〕**未成条池的 1 小时 DDL（真删除）**
 *
 * ## 为什么有这个件（前情）
 * `app/data/topic-store-schema.json` 的 `unpeggedPool.expireAt` 一直只**记**过期时刻，
 * H303 明文写「本单只记 expireAt，不实现定时删除」⇒ 池里条目只增不减，1 小时 DDL 是空文。
 * 本件把这条 DDL 落成**可执行判据 ＋ 真删**：过期的条目从池里**移除**（不再可查），不是打标记。
 *
 * ## 判据（简报逐字）
 * ```
 * expireUnpegged(store, now) ⇒ { kept, dropped, droppedIds }
 * 规则：at + 3600000(ms) <= now ⇒ dropped
 * ```
 * - `at`／`now` 单位＝epoch 毫秒（与 `entries.at`／`app/data/topic-store-schema.json:params.atUnit` 同一份）；
 * - TTL 从 `app/data/tidy-vote.json:params.unpeggedTtlMs` 读（团队构造·可调），本件的 `UNPEGGED_TTL_MS`
 *   只是它的缺省快照，由 `app/scripts/h308-tidy-vote-check.mjs` 之外的 `_tmp/h310/ddl-check.mjs` 逐值比对；
 * - **边界**：`at + ttl === now` 即到期 ⇒ 删（`<=`，简报逐字）；`now − 30min`／`now − 5min` 必须留（负控制）。
 *
 * ## 纯函数
 * 不读时钟／环境／文件／随机，不发请求；入参不动，返回冻结新对象；形状不对一律抛（不兜底）。
 * 只吃形状（`{ unpegged: { items, expireAt } }` 其余键原样带回），不 import `topic-agent.ts` 的实现。
 *
 * ## 〔H312·generic〕扩成 `expireGenericPools(store, now)`：未成条池 ＋ 太泛池都真删
 * 所有者裁定逐字「接不上就是太泛」⇒ 两个池同属「接不上」的一类，都用遗忘最短档（1 小时），
 * 但**各按各自的 expireAt 判**：
 * ```
 * 未成条池：item.at + unpeggedTtlMs <= now          ⇒ dropped（H310 的既有一刀，不改）
 * 太泛池  ：item.expireAt <= now                    ⇒ dropped（expireAt 进池即定＝at + tooGenericTtlMs）
 * ```
 * 返回两个池各自删完的新库 ＋ 各自读数（`dropped`／`kept`／`droppedIds`）。**真删，不是打标记**：
 * 删掉的条目不在返回的库里，之后既不参与检索也不影响桩（它们本来也不参与）。
 */
/** 参数件路径（本件不读文件；TTL 由调用方注入或走缺省常量）。 */
export declare const UNPEGGED_TTL_PARAMS_PATH = "app/data/tidy-vote.json";
/** 未成条池的遗忘 DDL：1 小时（与 `tidy-vote.json:params.unpeggedTtlMs` 同值，团队构造·可调）。 */
export declare const UNPEGGED_TTL_MS: number;
/** 〔H312〕太泛池的遗忘 DDL：1 小时（与 `tidy-vote.json:params.tooGenericTtlMs` 同值，团队构造·可调）。 */
export declare const TOO_GENERIC_TTL_MS: number;
/** 池里的一条（与 `topic-agent.ts:TidyUnpeggedItem` 同形；本件只吃形状）。 */
export interface UnpeggedItemLike {
    readonly segmentId: string;
    readonly summary: string;
    readonly sentences: readonly number[];
    readonly at: number;
}
/** 未成条池（`expireAt`＝池级过期时刻：池内最近一条的 `at` ＋ TTL）。 */
export interface UnpeggedPoolLike {
    readonly items: readonly UnpeggedItemLike[];
    readonly expireAt: number;
}
/** 落库形状的最小子集：只要求带 `unpegged`；其余键（`pegs`／`tooGenericPool`）原样带回。 */
export interface UnpeggedStoreLike {
    readonly unpegged: UnpeggedPoolLike;
}
/** 一次 DDL 的读数（`store` 是删完之后的新库；`kept`／`dropped` 是条目数）。 */
export interface UnpeggedExpiryReading {
    /** 删完之后的库（真删：过期条目不在 `unpegged.items` 里）。 */
    readonly store: UnpeggedStoreLike;
    /** 留下的条数。 */
    readonly kept: number;
    /** 删掉的条数。 */
    readonly dropped: number;
    /** 删掉的 `segmentId@at` 清单（顺序与池内顺序一致；读数与审计用）。 */
    readonly droppedIds: readonly string[];
    /** 留下条目的 `segmentId@at` 清单。 */
    readonly keptIds: readonly string[];
    /** 删完后的池级 `expireAt`＝剩余最近一条 `at` ＋ TTL；池空 ⇒ 0。 */
    readonly expireAt: number;
    /** 判据用的 `now`（epoch 毫秒）。 */
    readonly now: number;
    /** 判据用的 TTL（毫秒）。 */
    readonly ttlMs: number;
}
/**
 * **未成条池 DDL**（纯函数）：`at + ttlMs <= now` 的条目**真删**（不在返回的库里），其余原样留。
 *
 * 池级 `expireAt` 按剩余条目重算（最近一条 `at` ＋ TTL；空池 ⇒ 0），
 * 这样「池级过期时刻」与新池自洽，不再留着已删条目的陈旧时刻。
 */
export declare function expireUnpegged(store: UnpeggedStoreLike | unknown, now: number, ttlMs?: number): UnpeggedExpiryReading;
/** 太泛池里的一跑原始票（与 `topic-agent.ts:TidyGenericRun` 同形）。 */
export interface GenericRunLike {
    readonly face: string;
    readonly peg: string;
    readonly ties: number;
}
/** 太泛池里的一条（与 `topic-agent.ts:TidyGenericItem` 同形；本件只吃形状）。 */
export interface GenericItemLike {
    readonly segmentId: string;
    readonly groupKey: string;
    readonly summary: string;
    readonly sentences: readonly number[];
    readonly at: number;
    readonly expireAt: number;
    readonly runs: readonly GenericRunLike[];
}
/** 太泛池（`expireAt` 是**每条各自的**到期时刻：进池即定 `at + tooGenericTtlMs`）。 */
export interface GenericPoolLike {
    readonly items: readonly GenericItemLike[];
}
/** 两个池都在的最小子集；其余键（`pegs` 等）原样带回。 */
export interface GenericPoolsStoreLike {
    readonly unpegged: UnpeggedPoolLike;
    readonly tooGenericPool: GenericPoolLike;
}
/** 一个池的删除读数（`kept`／`dropped`／两边 id 清单／删完的池级 expireAt）。 */
export interface PoolExpiryReading {
    readonly kept: number;
    readonly dropped: number;
    readonly droppedIds: readonly string[];
    readonly keptIds: readonly string[];
    /** 未成条池：剩余最近一条 `at` ＋ TTL（空池 0）；太泛池：剩余各条 `expireAt` 的最大值（空池 0）。 */
    readonly expireAt: number;
}
/** 两个池一起删的读数。 */
export interface GenericPoolsExpiryReading {
    /** 删完之后的库（两个池都已是删完的样子；真删）。 */
    readonly store: GenericPoolsStoreLike;
    /** 未成条池（`item.at + unpeggedTtlMs <= now` 删）。 */
    readonly unpegged: PoolExpiryReading;
    /** 太泛池（`item.expireAt <= now` 删）。 */
    readonly tooGeneric: PoolExpiryReading;
    /** 〔H330〕原始记录（未被引用的句子 `at + rawTtlMs <= now` 删；被引用的句子一律留）。 */
    readonly raw: RawRecordsExpiryReadingLight;
    readonly now: number;
    readonly unpeggedTtlMs: number;
    readonly tooGenericTtlMs: number;
    /** 〔H330〕原始记录的 DDL（毫秒；缺省与未成条池同档＝1 小时）。 */
    readonly rawTtlMs: number;
}
/** 原始记录里的一句（与 `topic-agent.ts:TidyRawSentence` 同形；本件只吃形状）。 */
export interface RawSentenceLike {
    readonly idx: number;
    readonly speaker: string;
    readonly text: string;
    readonly t: number | null;
    readonly at: number;
    readonly referencedBy: readonly string[];
}
/** 一段的原始记录（与 `topic-agent.ts:TidyRawRecord` 同形）。 */
export interface RawRecordLike {
    readonly segmentId: string;
    readonly sentences: readonly RawSentenceLike[];
}
/** 原始记录 DDL 的读数。 */
export interface RawRecordsExpiryReadingLight {
    /** 留下的句数（被引用的 ＋ 还没到期的）。 */
    readonly kept: number;
    /** 删掉的句数（未被引用且到期）。 */
    readonly dropped: number;
    /** 被引用而没有删的句数（负控制读数：这些句子一律不删）。 */
    readonly keptReferenced: number;
    /** 删掉的句子 id 清单（`segmentId#句号`）。 */
    readonly droppedIds: readonly string[];
    /** 留下的句子 id 清单。 */
    readonly keptIds: readonly string[];
    /** 这段 DDL 里被整条删掉的段（句全删光 ⇒ 记录不留空壳）。 */
    readonly droppedSegments: readonly string[];
}
/** `expireRawRecords` 的读数（多带删完的库）。 */
export interface RawRecordsExpiryReading {
    readonly store: GenericPoolsStoreLike;
    readonly reading: RawRecordsExpiryReadingLight;
    readonly now: number;
    readonly ttlMs: number;
}
/**
 * **原始记录 DDL**（〔H330〕纯函数）：`referencedBy` 为空且 `at + ttlMs <= now` 的句子**真删**。
 *
 * - 被任何摘要引用过（`referencedBy.length > 0`）的句子**一律不删**——不管多老（负控制：删多了就是错）；
 * - 段内句子全删光 ⇒ 整条记录删掉（不留空壳）；
 * - 库没有 `rawRecords` 字段（旧库）⇒ 当空数组（读旧库兼容，不抛）。
 */
export declare function expireRawRecords(store: unknown, now: number, ttlMs?: number): RawRecordsExpiryReading;
/**
 * **太泛池 DDL**（纯函数）：`item.expireAt <= now` ⇒ 真删（不在返回的池里），其余原样留。
 * 只处理太泛池；未成条池仍走 `expireUnpegged`（H310 的既有一刀不改）。
 */
export declare function expireTooGeneric(store: unknown, now: number): {
    readonly store: GenericPoolsStoreLike;
    readonly reading: PoolExpiryReading;
    readonly now: number;
};
/**
 * **两个池一起过 DDL**（纯函数，H312；〔H330〕加上原始记录）：未成条池按 `at + unpeggedTtlMs <= now`、
 * 太泛池按 `expireAt <= now` 各自**真删**；原始记录里**没有任何摘要引用**的句子按 `at + rawTtlMs <= now` 真删
 * （`rawTtlMs` 缺省＝未成条池同档 1 小时）。被引用的句子**不删**（负控制）。
 *
 * 顺序：先未成条池（H310 的既有判据），再太泛池（H312），最后原始记录（H330）；三者互不影响。
 */
export declare function expireGenericPools(store: GenericPoolsStoreLike | unknown, now: number, unpeggedTtlMs?: number, tooGenericTtlMs?: number, rawTtlMs?: number): GenericPoolsExpiryReading;
