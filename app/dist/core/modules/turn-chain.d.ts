/**
 * core/modules/turn-chain.ts —— **把 8 段挂进 main 的分派表**（S1）
 *
 * ## 这一层做什么
 * 把 `core/turn-segment-bodies.ts` 的 8 个段落体包成 main 能登记的模块（`on:['user.said']`，由 `wireTriggerModule`
 * 折到承载信号 `turn.open`），逐个 `main.register` —— 于是**分派表里看得见每一段**，`pump()` 的
 * `processed[].modules` 上就是 8 段的**真实执行序**（不是从别处的结论推的）。
 *
 * ## 三条硬口径（所有者裁定）
 * 1. **每段只做自己那段**：模块之间不直接调用，只经缓存片区交接
 *    （上游写 `cache/<段 id>.json`，下游只 `cache.read(<上游 id>)`）。
 * 2. **链断必报模块名**：第 n 段跑之前先看第 n−1 段**本信号 seq** 的记录；没有 ⇒ 当场抛
 *    `[turn-chain] 段「…」链断：上游模块「…」…`（点名，不静默跳过、不拿空对象顶）。
 * 3. **链尾有守卫**：每一段都写自己的片区，最后 `turn-chain` 模块核对 8 片齐全并复述顺序
 *    ⇒ **注销任一段（含最后一段）都会红，且报出缺的是哪个模块**。
 *
 * ## 本层不做什么
 * - 不写判定、不造数值、不碰落盘：段的入参来自信号载荷 `turnSegments.<段 id>`（调用方给）＋上游片区；
 *   段落体缺依据一律 `status:'missing'`（见 `turn-segments.ts`）。
 * - 不替 `turn`（入口模块）出话：说话段要的出话体由入口注入，不吃 `turn` 的内部实现。
 *
 * ## 〔H33·A2〕依赖只由装配方给：`ports` 缺注入的处置（试点后收窄，理由写在这里）
 * 本单先试过「`ports` 缺 ⇒ 段 handle 一进场就抛」。实测**不行**：产品 `/turn` 的 `user.said` 是经
 * `createWiredMain` 的段 handle 跑的（`adapters/ui-api-wired.ts` 的 `createSignalBridge` 不注入 `TurnChainPorts`），
 * 一抛就把 `POST /turn` 打成 500（`gate` S3 实测 `ROUTES FAIL 28/29`）。
 * 收窄后的口径：`ports` 缺 ⇒ 按**空能力集**处理，但**不是静默兜底**——每个要端口的段都以
 * `status:'missing'` 落自己的片区，`gaps` 里**逐字点名缺哪个端口**（`port:appraise`／`port:compose`／
 * `wallSemantic`）；守卫片区另有 `vacuous:true` 一格。⇒ 「缺注入」在读数里看得见，且不把整轮对话打死。
 * `TurnChainPorts` 里的某一格没给，与上面同一条口径（点名缺项，不发明实现）。
 */
import type { TriggerModuleSpec } from '../main.js';
import { type SegmentStatus, type TurnChainPorts, type TurnSegmentId } from '../turn-segment-bodies.js';
/** 每段片区记录的 `schema`（判据按它读，别按「有文件」算）。 */
export declare const TURN_SEGMENT_SCHEMA = "turn-segment/1";
/** 链尾守卫的模块 id 与片区名。 */
export declare const TURN_CHAIN_GUARD_ID = "turn-chain";
/**
 * 〔H39·FC〕**六片区**（C① 的判据面）：`h39-C.md:1` 的判据原文逐字
 * 「六片区（wall→appraisal→emotion→expression→speech→turn-write）每轮是否都 produced」。
 * ⚠️ 这六片**不含** `affection`（它是第 7 段）：名单照判据原文抄，不按 `TURN_SEGMENTS` 截前六段推。
 */
export declare const TURN_SIX_REGIONS: readonly TurnSegmentId[];
/** 链尾守卫片区记录的 `schema`。 */
export declare const TURN_CHAIN_SCHEMA = "turn-chain/1";
/**
 * 〔H35·F5〕**装配侧喂入参**：六段要的那一层入参（等价于信号载荷里的 `turnSegments.<段 id>`）
 * 由**装配点**按信号算好交进来。
 *
 * 为什么要有这一格：产品 `/turn` 的信号载荷只带 `sentence`／`who`／`messageId`／截止时刻，
 * 六段需要的断面数值（情绪逐维／静息／表达基线／记忆库…）载荷里没有 ⇒ 只能由装配点从数据件＋断面
 * 读出来喂；模块层不读盘、不自定位（铁律 3）。
 * 优先级：信号载荷 `turnSegments[id]`（调用方显式给）**优先**；载荷没给才用这里给的。
 * **缺这一格／返回 `null` ⇒ 与改前逐字相同**（该段记 `missing` 并点名缺哪一项，不发明值）。
 */
export type TurnChainInputs = Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>;
export type TurnChainInputsOf = (context: {
    readonly seq: number;
    readonly now: number;
    readonly payload: Readonly<Record<string, unknown>>;
}) => TurnChainInputs | null;
/** 一条「本段读了哪个上游片区」的读数（写进本段片区＝下游从片区读的**物证**）。 */
export interface SegmentRead {
    readonly segment: TurnSegmentId;
    readonly status: SegmentStatus;
    /** 上游那一条 `out` 的键（`null` 的 `out` ⇒ 空表），供判据看「读到的是内容还是空」 */
    readonly outKeys: readonly string[];
}
/**
 * 〔H39·FB·B5〕**读到但没读成的那一条**（写进本段片区）：`upstreamOf` 对所有非相邻上游是 `continue` 的，
 * 改前这一跳**不留任何读数**（审计 `h39-B.md:50`：唯一的静默退化路径）。改后每次跳过都记一行：
 * 哪个上游、为什么（片区不在／还停在旧 seq／形状不符），带原样读数。
 */
export interface SegmentReadSkip {
    readonly segment: TurnSegmentId;
    /** 跳过的三型（与链断三型同一套词）。 */
    readonly kind: 'absent' | 'stale' | 'shape';
    /** 原样读数（例：`seq=99（本轮 103）`／`schema="turn-segment/0"≠"turn-segment/1"`）。 */
    readonly detail: string;
}
/** `turn-chain` 的挂载选项（生产＝装配方给齐；判据用 `omit` 做负控制，不必改 dist）。 */
export interface TurnChainOptions {
    /**
     * 需要模型口／语义过滤的段走这里注入。**缺 ⇒ 按空能力集处理**：每个要端口的段落 `status:'missing'`
     * 并逐字点名缺哪个端口（不是静默兜底，见文件头「〔H33·A2〕」那一段）。
     */
    readonly ports?: TurnChainPorts;
    /**
     * 〔H35·F5〕六段入参的**装配侧来源**（见 `TurnChainInputsOf`）。缺 ⇒ 与改前逐字相同（记 `missing`）。
     * 本层不读盘、不自定位、不补默认值：装配给什么就用什么，没给就点名缺哪一项。
     */
    readonly inputs?: TurnChainInputsOf;
    /**
     * 故意**不登记**的段 id（**只给判据做负控制**：注销一段 ⇒ 链必须在下一段／守卫处真报错并点名）。
     * 生产路径不传。
     */
    readonly omit?: readonly string[];
}
/** 一段片区里的记录（落 `app/runtime/cache/<段 id>.json`）。 */
export interface TurnSegmentRecord {
    readonly schema: typeof TURN_SEGMENT_SCHEMA;
    readonly segment: TurnSegmentId;
    readonly label: string;
    readonly seq: number;
    readonly at: number;
    readonly status: SegmentStatus;
    readonly out: Readonly<Record<string, unknown>> | null;
    readonly gaps: readonly string[];
    /** 〔H35·F5〕本段**实际从上游片区读到的**那几条（按链序；空表＝它是链首或上游未跑）。 */
    readonly reads: readonly SegmentRead[];
    /** 〔H39·FB·B5〕本段**读到但没读成**的前序段（空表＝前面每段都读到了本轮记录）。 */
    readonly unread: readonly SegmentReadSkip[];
}
/**
 * 〔H39·FB·B5〕**链断分三型**（审计 `h39-B.md` B5：改前「旧 seq／片区不存在／形状坏」全压成一个 `null`，
 * `turn-chain.ts:113` ＋ `:110-111`，于是 R3a（旧 seq=99）与 R3b（片区不存在）回交**逐字相同**的话）：
 * - `absent`：片区不存在或片区里没有条目（读侧回 `null`）；
 * - `stale`：片区有记录，但 `seq` 不是本轮（**原样报出读到的是哪个 seq／at**）；
 * - `shape`：记录在、`seq` 也对，但 `schema`／`segment`／`status` 不符（点名哪一格不符）。
 * 三型的处置相同（都不放行、都不跨轮复用），差别只在校验与**回交原文**——判据不必再靠猜。
 */
export type SegmentRecordRead = {
    readonly kind: 'ok';
    readonly record: TurnSegmentRecord;
} | {
    readonly kind: 'absent';
    readonly detail: string;
} | {
    readonly kind: 'stale';
    readonly seq: number | null;
    readonly at: number | null;
    readonly detail: string;
} | {
    readonly kind: 'shape';
    readonly detail: string;
};
/**
 * 造 `turn-chain` 这批模块（8 段 ＋ 1 个链尾守卫），按链序返回。
 * `createWiredMain` 在 `diary` 之后、入口 `turn`（`triggers.extra`）之前逐个 `register`。
 */
export declare function createTurnChainSpecs(options?: TurnChainOptions): readonly TriggerModuleSpec[];
/** 链的读法（判据／报告用）：从 `pump()` 的 `processed[].modules` 里读 8 段的**实际出现序**。 */
export declare function turnChainOrderIn(modules: readonly string[]): {
    /** 实际出现过的段（按出现先后，不按声明序）。 */
    readonly seen: readonly string[];
    /** 缺哪几段（声明了但这条信号上没跑）。 */
    readonly missing: readonly TurnSegmentId[];
    /** 出现序是否与链序一致（含"缺段"时为 false）。 */
    readonly inOrder: boolean;
};
