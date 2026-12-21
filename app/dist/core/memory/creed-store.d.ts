/**
 * core/memory/creed-store.ts —— 〔H316〕**计票 → 立住／猜想 → 改写 → 升核心（纯函数，零 I/O）**
 *
 * ## 口径
 * `team/spec-creed-induction.md` §二④ §四 §五 §六：
 * ```
 * ④ 计票   支持 > 反对 ⇒ 立住，since = 征兆那一刻
 *          否则落选，记成「一次猜想」（留档，等下次再被推荐）
 * §五  creed { id, peg, claim, supports[], counters[], status, since, omen{kind,at,segmentId}, history[] }
 * §六  升核心：supports − counters ≥ 5 且 counters = 0 且 now − since ≥ 30 天 ⇒ 信念本体进 core.creedIds（≤5），
 *      撑住它的条目进 core.entryIds（兼容旧路径），其桩成为核心线；超 5 条 ⇒ 报错，不静默截断
 * 〔H317〕普适性：选举同时判「这句断言是一条规律，还是某一次的事」；判成某一次的事 ⇒ 整条 creed 不立，
 *      记「一次猜想」并写 reason='非规律'（计票结果照常留档）。
 * 〔R61b〕**核心信念＝面内选举**（所有者裁定逐字「不用管了：直接对应母题产生。12 条，也就不存在核心信念的缺失，
 *      只会产生看法的改变。这个改变要留痕就是了」「每个面一条，面内选举」）：
 *      核心位置＝15 个母题面（`app/data/motifs.json` 的 F01–F15），**每面 1 条**；`coreMax=5` 取消。
 *      面内选举的判据与程序在 `creed-face.ts`（本件只留数据结构与状态），换核时旧核转 `superseded`
 *      （不删），并写一条 `successions` 沿革记录。
 * ```
 * 同桩已有 standing 的 creed 时的三条（§四逐字）：
 * ```
 * 新事实支持 ⇒ 追加 supports
 * 新事实反对 ⇒ counters 追加，counters > 0 时 status = challenged
 * 新推荐出不同断言 ⇒ 旧 creed 进 history（改写），不并存
 * ```
 *
 * ## 两个池
 * ```
 * items   立住的（standing／challenged）与改写作废的（retired）信念，一桩最多一条非 retired
 * guesses 落选的「一次猜想」{peg, claim, votes, at}：留档，等下次再被推荐（不参与升核心、不进检索）
 * ```
 * 「不并存」的判法是**一桩最多一条 standing／challenged**；改写时旧记录落 `status:'retired'`（留痕，不删），
 * 同时在新 creed 的 `history` 里记一条 `{claim: 旧断言, changedAt, why}`（规格 §五 的 `history` 段就为这个）。
 *
 * ## 纪律
 * - 纯函数：不读文件／环境／时钟／随机；`now` 一律由调用方给。入参不动，返回冻结新对象。
 * - 不兜底：形状不对／同桩两条 standing／id 重复 ⇒ 抛并点名（不静默取第一条）。
 * - 不设门槛：一句话也能立（票数只看支持〉反对），本件不查「该桩下有几条事实」。
 */
import type { OmenKind } from './omen.js';
import { type CreedGenerality, type CreedVote, type CreedVoteKind } from './creed-elect.js';
/** 信念的状态（规格 §五逐字三个值 ＋〔R61b〕换核后的 `superseded`）。 */
export declare const CREED_STATUSES: readonly ["standing", "challenged", "retired", "superseded"];
export type CreedStatus = (typeof CREED_STATUSES)[number];
/**
 * 〔R61b〕**这条信念还在场上吗**：`retired`（改写作废）与 `superseded`（换核让位）都不在。
 * 「一桩最多一条在场上」与「够格候选」都按这条判。
 */
export declare function isAliveStatus(status: CreedStatus): boolean;
/** 一条 creed 的征兆留档（规格 §五 `omen` 段）。 */
export interface CreedOmen {
    readonly kind: OmenKind;
    readonly at: number;
    readonly segmentId: string;
}
/** 改写的留痕（规格 §五 `history` 段：旧断言、何时、为什么）。 */
export interface CreedHistoryItem {
    readonly claim: string;
    readonly changedAt: number;
    readonly why: string;
}
/** 一条信念（规格 §五 逐项同形；`supports`／`counters` 存条目 id，见 `topic-store.ts:entryIdOf`）。 */
export interface CreedRecord {
    readonly id: string;
    readonly peg: string;
    readonly claim: string;
    readonly supports: readonly string[];
    readonly counters: readonly string[];
    readonly status: CreedStatus;
    /** 立住的时刻＝征兆那一刻（规格 §二④）。 */
    readonly since: number;
    readonly omen: CreedOmen;
    readonly history: readonly CreedHistoryItem[];
    /**
     * 〔H318〕**最后一次被用到的时刻**（三种：检索命中并带进对话／被其他信念或事实引用／被模型主动问起）。
     * 缺省＝从未记过 ⇒ 降级判据用 `since`（立住那一刻用过一次）；本字段只在被用到时写。
     */
    readonly lastUsedAt?: number;
    /** 〔H318〕升核心那一次成长评价给出的六维推动（`{aff_xxx: -0.3..0.3}`，只记非零维）。
     *  〔H319〕它只是**留档**：感情底色由 `creed-growth.ts:recomputeAffection` 从基座 ＋ 当前核心集现算，
     *  本字段不在任何「应用一次」的账上（本件不写、不读「已应用」标记）。 */
    readonly affectionPush?: Readonly<Record<string, number>>;
    /** 〔H318〕成长评价的一句话说明（why）。 */
    readonly growthWhy?: string;
    /** 〔H318〕掉出核心集的时刻（降级只掉核心身份：`status` 仍是 standing，不删、不作废）。 */
    readonly demotedAt?: number;
    /** 〔H318〕降级的原因（人话，含最后用到时刻与阈值）。 */
    readonly demotedWhy?: string;
    /**
     * 〔R61b〕**换核让位的时刻**（原核被同面更强的信念顶掉时写；`status` 同时转 `superseded`）。
     * 旧核**不删**：`since`／`supports`／`counters` 原样留档，一查就知道它当年靠什么立住。
     */
    readonly supersededAt?: number;
    /** 〔R61b〕让位给谁（顶掉它的那条 creed id）。 */
    readonly supersededBy?: string;
}
/**
 * 〔R61b〕**沿革记录**：一次换核（同面原核被顶掉）一条，逐字取所有者裁定的「留痕」。
 * `why` 必须带上「把它顶掉的那些支持条目 id」（见 `creed-face.ts:electCoresByFace`）。
 */
export interface CreedSuccession {
    /** 换核时刻（epoch 毫秒）。 */
    readonly at: number;
    /** 发生在哪个面（F01–F15）。 */
    readonly face: string;
    readonly oldId: string;
    readonly oldClaim: string;
    /** 旧核当选时的 supports−counters 与 counters（数，不抄条目 id；条目 id 在 `why` 里点名）。 */
    readonly oldSupports: number;
    readonly oldCounters: number;
    readonly newId: string;
    readonly newClaim: string;
    /** 人话：为什么换 ＋ 把它顶掉的那些支持条目 id。 */
    readonly why: string;
}
/** 一次猜想（落选留档；`peg` 是本件加的索引键，规格只写 `{claim, votes, at}`）。 */
export interface CreedGuess {
    readonly peg: string;
    readonly claim: string;
    readonly votes: readonly CreedVote[];
    readonly at: number;
    /**
     * 〔H317〕落选原因（只在「普适性判定＝某一次的事」时写，值逐字 `非规律`）。
     * 计票落选（支持 ≤ 反对）的猜想留空——两种落选的原因不同，别混成一个读数。
     */
    readonly reason?: string;
}
/** 两个池（写进 `topic-store` 的 `creeds` 段，见 `topic-store.ts` v4）。 */
export interface CreedPool {
    readonly items: readonly CreedRecord[];
    readonly guesses: readonly CreedGuess[];
    /** 〔R61b〕沿革记录（换核一条）；旧库没有这个键 ⇒ `undefined`（不补空数组，免得往旧文件里塞新键）。 */
    readonly successions?: readonly CreedSuccession[];
    readonly updatedAt: number;
}
/** 空池（新库／旧库迁移的落点：没有信念＝空池，不是编造一条）。 */
export declare function emptyCreedPool(): CreedPool;
/** creed 的 id（`creed:<桩>#<序号>`；序号＝该桩上已有记录数＋1，撞号往后顺延）。 */
export declare function creedIdOf(peg: string, seq: number): string;
/** 计票：三个票面各自的条目 id（顺序＝票的顺序，去重保序）。 */
export interface CreedTally {
    readonly supports: readonly string[];
    readonly counters: readonly string[];
    readonly irrelevant: readonly string[];
}
/** **计票**（纯函数）：支持／反对／无关三堆 id；同一 id 重复投票 ⇒ 抛（票面不唯一时不猜）。 */
export declare function tallyVotes(votes: readonly CreedVote[]): CreedTally;
/** 该桩上非 retired／superseded 的那一条（一桩最多一条；多了就是坏数据 ⇒ 抛）。 */
export declare function creedOf(pool: CreedPool, peg: string): CreedRecord | undefined;
/** `applyElection` 的请求。 */
export interface ApplyElectionRequest {
    readonly peg: string;
    readonly claim: string;
    /** 选举的票（每条事实一票，`id`＝条目 id）。 */
    readonly votes: readonly CreedVote[];
    /**
     * 〔H317〕选举里对**断言本身**的普适性判定（同一次模型调用给出）。
     * `某一次的事` ⇒ 整条 creed 不立，记「一次猜想」并写 `reason:'非规律'`（计票结果照常留档）。
     */
    readonly generality: CreedGenerality;
    /** 征兆（`since` 取它的 `at`）。 */
    readonly omen: {
        readonly kind: OmenKind;
        readonly at: number;
        readonly segmentId: string;
    };
    /** 落库时刻（本件不读时钟）。 */
    readonly now: number;
}
/** `applyElection` 的读数。 */
export interface ApplyElectionReading {
    /** `standing`＝立住（含追加到已有 creed）；`guess`＝落选（进「一次猜想」）。 */
    readonly status: 'standing' | 'guess';
    readonly tally: CreedTally;
    /** 立住的 creed id；`guess` 时 `null`。 */
    readonly creedId: string | null;
    /** 〔H317〕落选原因：`非规律`＝普适性判成「某一次的事」；`计票`＝支持 ≤ 反对；立住时 `null`。 */
    readonly reason: '非规律' | '计票' | null;
    /** 这次是否改写了旧断言（旧 creed 落 retired 并进 history）。 */
    readonly rewritten: boolean;
    /** 被改写作废的那条旧 creed id；没改写时 `null`。 */
    readonly retiredId: string | null;
}
/**
 * **计票与落库**（纯函数）：支持 > 反对 ⇒ 立住（since ＝ 征兆那一刻）；否则记一次猜想。
 *
 * 三种既有 creed 的处置（规格 §四）：
 * - 同桩同断言 ⇒ 追加 supports／counters（并集保序），counters > 0 ⇒ `challenged`；
 * - 同桩不同断言 ⇒ 旧 creed 落 `retired`，新 creed 的 `history` 记一条改写；
 * - 同桩无 creed ⇒ 新建。
 * 落选（支持 ≤ 反对，或普适性判成「某一次的事」）时**不动**既有 creed，只把这次猜想留档
 * （失败的猜想推翻不了已立住的信念）。两种落选的原因分开记：`reason='非规律'`／计票落选留空。
 */
export declare function applyElection(pool: CreedPool, request: ApplyElectionRequest): {
    readonly pool: CreedPool;
    readonly reading: ApplyElectionReading;
};
/**
 * **后续事实对既有信念的一票**（规格 §四前两条：新事实支持 ⇒ 追加 supports；反对 ⇒ counters 追加并 challenged）。
 *
 * @throws 该桩没有 standing／challenged 的 creed —— 抛（没有信念就谈不上「追加支持」，不静默新建）
 */
export declare function applyVote(pool: CreedPool, request: {
    readonly peg: string;
    readonly entryId: string;
    readonly vote: CreedVoteKind;
    readonly now: number;
}): {
    readonly pool: CreedPool;
    readonly creed: CreedRecord;
};
/**
 * 升核心的参数（`app/data/creed.json:params.promote`；规格 §六的 5／0／30 天）。
 *
 * 〔R61b〕`coreMax` **已取消**（所有者裁定「每个面一条，面内选举」）：容量口径改成「15 个面 × 每面
 * `coresPerFace` 槽」，一整轮的候选由 `creed-face.ts:electCoresByFace` 按面选，选完不再有「超了几条就报错」。
 */
export interface PromoteParams {
    readonly supportsLead: number;
    readonly countersMax: number;
    readonly holdDays: number;
    /** 〔R61b〕每个面留几个核心槽位（所有者裁定＝1；槽位口径见 `creed-face.ts`）。 */
    readonly coresPerFace: number;
    readonly daySeconds: number;
}
/** 一条 creed 的升核心读数。 */
export interface PromoteReadingItem {
    readonly creedId: string;
    readonly peg: string;
    /** 〔R61b〕这条信念所属的面（`app/data/motifs.json` 的 peg→face；映射不到 ⇒ 抛，不猜）。 */
    readonly face: string;
    readonly supports: number;
    readonly counters: number;
    readonly lead: number;
    readonly heldDays: number;
    /** 〔R61b〕立住时刻（面内比较的第三条依据；读数要能复核 since 早者胜）。 */
    readonly since: number;
    readonly eligible: boolean;
    readonly why: string;
}
/** 一个面的选举读数（〔R61b〕面内选举的逐面账）。 */
export interface FaceElectionReading {
    readonly face: string;
    readonly faceName: string;
    /** 该面全部在场上信念的读数（够格与不够格都在里面，便于查「差在哪一条门槛」）。 */
    readonly items: readonly PromoteReadingItem[];
    /** 该面胜出的 creed id（`coresPerFace` 条；一条都不够格 ⇒ 空数组＝面空着，不报错）。 */
    readonly winners: readonly string[];
    /** 〔R61b〕该面够格的 creed id，按比较依据排好序（第一即核；读数用）。 */
    readonly eligible: readonly string[];
    /** 〔R61b〕槽位边界上「三条比较依据全同」的 id（判不出胜负的情形在这里点名；空数组＝没有这种情况）。 */
    readonly tiedAtBoundary: readonly string[];
    readonly why: string;
}
/** `promoteCore` 的读数（`core` 是**建议**落进 `topic-store.core` 的核心集；本件不写盘）。 */
export interface PromoteReading {
    readonly items: readonly PromoteReadingItem[];
    readonly promoted: readonly {
        readonly creedId: string;
        readonly peg: string;
        readonly face: string;
        readonly entryIds: readonly string[];
    }[];
    readonly core: {
        /** 〔H317〕信念本体进核心集：升上去的那几条 creed 的 id（`creedIds` 优先，`entryIds` 为兼容旧路径）。 */
        readonly creedIds: readonly string[];
        /** 撑住它们的条目身份键（兼容旧路径：核心记忆＝被事实顶住够久的那批）。 */
        readonly entryIds: readonly string[];
        readonly pegIds: readonly string[];
        readonly updatedAt: number;
    };
    /** 〔R61b〕逐面读数（15 个面各一条；面空着也算一条）。 */
    readonly faces: readonly FaceElectionReading[];
    /**
     * 〔R61b〕换核之后的信念池：原核 `status:'superseded'`＋`supersededAt`／`supersededBy`，
     * 并追加 `successions` 沿革记录。没有换核时与入参同一个池对象。
     */
    readonly pool: CreedPool;
    /** 〔R61b〕这一轮产生的沿革记录（一条换核一条）。 */
    readonly successions: readonly CreedSuccession[];
    /** 〔R61b〕被顶掉的旧核（id ＋ 让位给谁 ＋ 在哪个面）。 */
    readonly superseded: readonly {
        readonly creedId: string;
        readonly by: string;
        readonly face: string;
    }[];
    /** 〔R61b〕本轮没选出核的面（空着是正常状态，不报错；列出来只为读数）。 */
    readonly emptyFaces: readonly string[];
}
/**
 * **升核心（面内选举）**〔R61b〕：核心位置＝15 个母题面，每面 `coresPerFace` 条；同面够格的多条按
 * 「supports−counters 高者胜 → counters 少者胜 → since 早者胜」比较，取第一为核。
 *
 * 门槛一行未改（规格 §六）：`supports − counters ≥ 5`、`counters = 0`、`now − since ≥ 30 天`。
 * 实现与逐面读数在 `core/memory/creed-face.ts`（本文件只 re-export，保持旧 import 路径不断链）。
 */
export { promoteCore } from './creed-face.js';
/** **读 `creeds` 段**（磁盘 → 池；`topic-store.ts:fromDiskShape` 调用；只抛不修）。 */
export declare function readCreedPool(raw: unknown, source: string, pegIds?: ReadonlySet<string>): CreedPool;
/** **写 `creeds` 段**（池 → 磁盘；字段逐项抄，顺序即池的现状）。 */
export declare function writeCreedPool(pool: CreedPool): CreedPool;
