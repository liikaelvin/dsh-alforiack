/**
 * core/memory/creed-face.ts —— 〔R61b〕**核心信念＝面内选举**（纯函数，零 I/O）
 *
 * ## 口径（所有者裁定逐字）
 * ```
 * 「不用管了：直接对应母题产生。12 条，也就不存在核心信念的缺失，只会产生看法的改变。这个改变要留痕就是了」
 * 「每个面一条，面内选举，懂？」
 * ```
 * 据此：
 * ```
 * 核心位置 ＝ 15 个母题面（app/data/motifs.json 的 F01–F15），每面 1 条（coresPerFace）
 * 面内选举 ＝ 同一个面里，凡「够格」的信念互相比较，取一为核
 *             （不是先到先得，也不是后到就替换）
 * 比较依据（沿用既有判据，一行未改）
 *   ① supports−counters 高者胜
 *   ② 同分 ⇒ counters 少者胜
 *   ③ 再同 ⇒ since 早者胜
 * 够格门槛（规格 §六，未改）
 *   supports−counters ≥ 5 且 counters = 0 且 now − since ≥ 30 天
 * 该面只有一条够格 ⇒ 直接为核；一条都不够格 ⇒ 该面空着（空着是正常的，不报错）
 * coreMax=5 取消：容量口径＝按面 15 槽，超了不再是「报错」，而是「同面比较后的胜者占位」
 * ```
 *
 * ## 换核（原核被同面更强的顶掉）
 * ```
 * 旧核  status:'superseded' ＋ supersededAt ＋ supersededBy（不删：supports／counters／since 原样留档）
 * 沿革  写一条 {at, face, oldId, oldClaim, oldSupports, oldCounters, newId, newClaim, why}
 *       其中 why 必须带「把它顶掉的那些支持条目 id」（新核 supports 里旧核没有的那些）
 * ```
 *
 * ## 纪律
 * - 纯函数：不读文件／环境／时钟／随机；`now` 与桩→面表都由调用方给；入参不动，返回冻结新对象。
 * - 不猜：桩映射不到面 ⇒ 抛并点名；核心集引用的信念在池里查无此条 ⇒ 抛并点名。
 * - 同面够格者前 N 名边界上三条比较依据全同（判不出胜负）⇒ **不发明新判据**：只按 creed id 排序取一，
 *   并在读数 `tiedAtBoundary` 与 `why` 里点名（登记为待裁），不许悄悄挑一条。
 * - 面空着不算错：`emptyFaces` 只是读数。
 * - 没换核 ⇒ `pool` 就是入参那个对象（不凭空造新池）。
 */
import { type CreedPool, type CreedRecord, type CreedSuccession, type PromoteParams, type PromoteReading, type PromoteReadingItem, type FaceElectionReading } from './creed-store.js';
/** 母题面的个数（`app/data/motifs.json:counts.faces`；核心位置＝这 15 个面）。 */
export declare const CORE_FACE_COUNT = 15;
/** 比较依据（读数与报告引用同一份文字）。 */
export declare const FACE_ELECT_CRITERIA = "supports\u2212counters \u9AD8\u8005\u80DC \u2192 counters \u5C11\u8005\u80DC \u2192 since \u65E9\u8005\u80DC";
/** 桩表里的一个面（只取判据要用的两样：id 与它下面的桩）。 */
export interface FaceRow {
    readonly id: string;
    readonly name: string;
    readonly pegIds: readonly string[];
}
/** 桩 → 面表（由调用方从 `app/data/motifs.json` 造好注入；本件零 I/O）。 */
export interface FaceTable {
    readonly faces: readonly FaceRow[];
    readonly faceOfPeg: ReadonlyMap<string, string>;
}
/**
 * **造桩→面表**（纯函数）：吃 `app/data/motifs.json` 的 `faces` 数组（`{id, name, pegs: [{id}]}`）。
 * 形状不认识就抛：15 个面、面 id 与桩 id 唯一、每面至少一个桩。
 */
export declare function buildFaceTable(raw: unknown): FaceTable;
/**
 * **桩 → 面**：映射不到 ⇒ **抛并点名**（不猜、不归 default）。
 *
 * @throws `peg` 非空串以外、或该桩不在 `app/data/motifs.json` 的 15 面里
 */
export declare function faceOfPeg(peg: string, table: FaceTable): string;
/** 面的名字（读数用；不在表里 ⇒ 抛）。 */
export declare function faceNameOf(face: string, table: FaceTable): string;
/** 一条信念在某一轮里的读数（够不够格、差在哪条门槛）。 */
export type FaceCandidate = PromoteReadingItem;
/** 一条信念的够格读数（三条门槛逐条点名 why）。 */
export declare function candidateOf(creed: CreedRecord, params: PromoteParams, now: number, table: FaceTable): FaceCandidate;
/** 一个面的一轮选举读数。 */
export interface FaceElection extends FaceElectionReading {
    /** 该面够格的 creed id（按比较依据排好序，第一即核）。 */
    readonly eligible: readonly string[];
}
/**
 * **面内选举**（纯函数）：`face` 里凡够格的信念按三条依据比较，取前 `coresPerFace` 条为核。
 *
 * **三条依据全同**（lead 同、counters 同 ⇒ supports 也同、since 同）：比较判不出胜负。此时本件**不发明新判据**，
 * 只用 creed id 的字典序作**排序稳定器**取一，并在读数 `why` 里点名「三条依据全同、按 id 取一，待裁」——
 * 这件事必须看得见（`tiedAtBoundary` 带 id），不许悄悄挑一条。
 */
export declare function electCoreOfFace(face: string, creeds: readonly CreedRecord[], params: PromoteParams, now: number, table: FaceTable): FaceElection;
/** `electCoresByFace` 的请求。 */
export interface ElectCoresRequest {
    readonly pool: CreedPool;
    readonly params: PromoteParams;
    readonly now: number;
    readonly table: FaceTable;
    /** 当前核心集里的 creed id（判「换核」用；缺省＝空集，即这一轮从零建核）。 */
    readonly currentCoreIds?: readonly string[];
    /** 只跑这些面（缺省＝表里的全部面）。 */
    readonly faceIds?: readonly string[];
}
/** 一条被顶掉的旧核。 */
export interface SupersededItem {
    readonly creedId: string;
    readonly by: string;
    readonly face: string;
}
/** `electCoresByFace` 的读数（`pool` 是换核之后的新池）。 */
export interface ElectCoresReading {
    readonly pool: CreedPool;
    readonly core: {
        readonly creedIds: readonly string[];
        readonly entryIds: readonly string[];
        readonly pegIds: readonly string[];
        readonly updatedAt: number;
    };
    readonly faces: readonly FaceElection[];
    readonly successions: readonly CreedSuccession[];
    readonly superseded: readonly SupersededItem[];
    readonly emptyFaces: readonly string[];
}
/**
 * **按面选核 ＋ 换核**（纯函数）：
 * ```
 * ① 逐面跑 `electCoreOfFace`（该面够格者按三条依据比较，取第一为核）
 * ② 该面没选出核 ⇒ 面空着（不撤既有核：撤核归 creed-demote 的「30 天没用」那条路）
 * ③ 该面选出的核与当前核不同 ⇒ 换核：旧核 status:'superseded'＋supersededAt／supersededBy（不删），
 *    并写一条沿革记录（why 带把它顶掉的那些支持条目 id）
 * ④ 核心集＝当前核里没被顶掉的那些 ＋ 各面新胜者（按面顺序）
 * ```
 *
 * @throws 池／参数形状不对、当前核心集引用了查无此条的信念、同面边界三条依据全同
 */
export declare function electCoresByFace(request: ElectCoresRequest): ElectCoresReading;
/**
 * **升核心（面内选举）**〔R61b〕：`electCoresByFace` 的读数形态（旧调用点的 `items`／`promoted`／`core` 照旧）。
 *
 * @throws 第 4 参缺（桩→面表是判「哪个面」的唯一来源）、或 ③ 里列的任何一条
 */
export declare function promoteCore(pool: CreedPool, params: PromoteParams, now: number, table?: FaceTable, currentCoreIds?: readonly string[]): PromoteReading;
