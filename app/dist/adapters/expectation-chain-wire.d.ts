/**
 * adapters/expectation-chain-wire.ts —— 〔memory-v2 覆盖版·R6／R7／R8〕**期待链：段点判定的模型接管（组 prompt／解析／落盘）**
 *
 * ## 它是什么
 * `core/memory/expectation-chain.ts` 是纯函数（段点／闭合／过期／完整挂桩，零 I/O）；本件是它的 I/O 编排：
 * ```text
 * ① 读链文件 app/runtime/expectation-chains.json（坏形状抛，不清空不覆盖）
 * ② 组提示词：把这一段的行（带 ref／at／原文）交给**整理者**判「事件」段点（§4「整理者（模型）判」）
 * ③ 调一次模型（现有 `Llm` 端口；本件不自己拼 HTTP）
 * ④ 严格解析：{"points":[{"event","at?","refs":[]}],"closes":bool,"why"} —— 不合形状抛
 * ⑤ 段点 → withPointOf（同一主题串成链）；`closes:true` → closeChainOf（§3-R7）
 * ⑥ 落盘（原子写）；过期由 {@link expireChainsInStore} 按 R8 整条废弃
 * ```
 *
 * ## 纪律（逐条对应判据）
 * - **段点＝事件**（§1／§3-R6）：提示词只要「事件」，不要「承诺／时限／愿望」；
 * - **判的人记下来**（`judgedBy:'整理者'`）：模块判的还是代码落的，链上一眼可辨；
 * - **不静默失败**：模型／解析失败一律抛（本件不是后台轮，是一段整理的一部分；吞掉会让「段点为什么没落」无从查）；
 * - **不越界**：本件只读写链文件；「完整挂桩」交给 T2／T4 用 `fullPegRefsOf` 取，「信念请求条件」交给
 *   `beliefConditionsOf`（两处都不需要本件写索引）；
 * - **不读时钟**：`at`／`now` 一律由调用方给。
 *
 * ## 自检怎么跑（不真调模型）
 * `app/scripts/check-memory-belief-expectation.mjs` 注入桩 `Llm`（`complete()` 回一段固定 JSON），
 * 段点／闭合／串链／过期的判据全部离线可判。
 */
import { type BeliefConditionReading, type ChainParams, type ExpectationChain, type ExpectationChainStore, type ExpectationPoint } from '../core/memory/expectation-chain.js';
import type { Llm } from '../ports/llm.js';
import type { LlmMessage } from '../types/llm.js';
import type { Timestamp } from '../types/time.js';
/** 链文件落点（产品路径；自检／门禁可换路径，不碰真实运行态）。 */
export declare const EXPECTATION_CHAIN_STORE_FILE = "app/runtime/expectation-chains.json";
/** 读链文件（缺文件 ⇒ 空链表；坏形状 ⇒ 抛，不静默丢坏链）。 */
export declare function readExpectationChainStore(params: ChainParams, file?: string): ExpectationChainStore;
/** 写链文件（原子写：先写 `.tmp` 再 rename；临时名用注入的 `at`，不读系统钟）。 */
export declare function writeExpectationChainStore(file: string, store: ExpectationChainStore, at: number, params: ChainParams): ExpectationChainStore;
/** 提示词里要判的那一行（整理者看到的材料：带 ref／at／原文）。 */
export interface SegmentLineFact {
    readonly ref: string;
    readonly at: number;
    readonly text: string;
}
/** 模型交出的一个段点（`at` 可省 ⇒ 落到本段时刻；`refs` 指这段里的行）。 */
export interface ParsedPoint {
    readonly event: string;
    readonly at: number | null;
    readonly entryRefs: readonly string[];
}
/** 模型交出的一次段点判定。 */
export interface ParsedPointAnswer {
    readonly points: readonly ParsedPoint[];
    /** 这一段之后这条链闭合了吗（§3-R7）。 */
    readonly closes: boolean;
    readonly why: string;
}
/**
 * **段点提示词**（§3-R6「整理者判『事件』」）：
 * 判的是**事件**，不是承诺／愿望／时限；同一主题串成链；有结论（兑现／落空／结束）就 `closes:true`。
 */
export declare function renderExpectationPointPromptOf(input: {
    readonly topic: string;
    readonly chain: ExpectationChain | null;
    readonly lines: readonly SegmentLineFact[];
    readonly at: number;
}): {
    readonly system: string;
    readonly messages: readonly LlmMessage[];
};
/**
 * **解析段点判定**（严格；不合形状 ⇒ 抛并点名，不猜）：
 * - `points` 必须是数组（可以是空数组：这一段没有事件）；
 * - 每条 `event` 非空；`at` 可省（可空），给了必须是有限数；`refs` 可省（缺省空数组），给了必须是字符串数组；
 * - `closes` 必须是布尔（缺 ⇒ 抛：闭合是定论，不许默认）；
 * - `why` 可省（缺 ⇒ 记「模型未给理由」，读数照实）。
 */
export declare function parseExpectationPointAnswerOf(raw: string): ParsedPointAnswer;
/** `judgeExpectationPoints` 的读数（新链 ＋ 落了哪几段 ＋ 是否闭合 ＋ 模型原文）。 */
export interface PointJudgeReading {
    /** 新的链（`null`＝这一段判出 0 段点且未闭合：不建空链）。 */
    readonly chain: ExpectationChain | null;
    readonly points: readonly ExpectationPoint[];
    readonly closed: boolean;
    readonly raw: string;
    readonly why: string;
}
/** `judgeExpectationPoints` 的入参。 */
export interface PointJudgeInput {
    readonly llm: Llm;
    readonly deadline: Timestamp;
    /** 主题（同一主题串成同一条链）。 */
    readonly topic: string;
    /** 已有链（`null`＝这一段落第一条；没有段点就不建链）。 */
    readonly chain: ExpectationChain | null;
    /** 这一段的行（整理材料）。 */
    readonly lines: readonly SegmentLineFact[];
    /** 这一段时刻（模型没给 `at` 时用它，也是闭合时刻）。 */
    readonly at: number;
    readonly params: ChainParams;
}
/**
 * **判段点 → 接链 → （可选）闭合**（§3-R6／R7）：
 * - 模型判出 0 段 ⇒ 链原样（`points:[]`，不建空链）；
 * - 判出 n 段 ⇒ 逐段 `withPointOf`（同一主题接在已有链后）；
 * - `closes:true` ⇒ `closeChainOf`（闭合后：信念请求条件 ＋ 完整挂桩，由 core 交出去）。
 *
 * 失败（模型／解析／形状）一律抛：这是整理的一部分，吞掉会让「段点为什么没落」无从查。
 */
export declare function judgeExpectationPoints(input: PointJudgeInput): Promise<PointJudgeReading>;
/** 读数：过期这一拍废弃了哪几条链。 */
export interface ChainExpiryFileReading {
    readonly chains: readonly ExpectationChain[];
    readonly expired: readonly string[];
    readonly file: string;
    readonly written: boolean;
}
/**
 * **R8 过期（落盘）**：读链文件 → `expireChainsOf(now)` → 有废弃才写盘。
 * 没有废弃 ⇒ 一个字节都不写（`written:false`），读数里给 `expired:[]`。
 */
export declare function expireChainsInStore(input: {
    readonly now: number;
    readonly params: ChainParams;
    readonly file?: string;
    readonly at?: number;
}): ChainExpiryFileReading;
/**
 * **闭合后随信念产出一并结账**（§4；T5 拿 `belief-wire.ts:runBeliefRound` 读数的 `settleChainIds` 调本函数）：
 * 只结 `closed && settledAt === null` 的链；已结过的跳过（记账读数里如实给）。
 */
export declare function settleClosedChains(input: {
    readonly chainIds: readonly string[];
    readonly chains: readonly ExpectationChain[];
    readonly at: number;
    readonly params: ChainParams;
}): {
    readonly chains: readonly ExpectationChain[];
    readonly settled: readonly string[];
    readonly skipped: readonly string[];
};
/** 只读：交现在该请求信念的闭合链（§3-R7；与 `belief-wire.ts` 同一份 core 判据）。 */
export declare function beliefConditionsOfChains(chains: readonly ExpectationChain[]): BeliefConditionReading;
/** 只读：已闭合链涉及的条目 ref（「完整意义上按挂桩」；T2 遗忘档／T4 涌现用）。 */
export declare function fullPegRefsOfChains(chains: readonly ExpectationChain[]): readonly string[];
/** 只读：按主题找链（`null`＝这个主题还没链）。 */
export declare function chainOfTopicOf(chains: readonly ExpectationChain[], topic: string): ExpectationChain | null;
