/**
 * core/memory/expectation-chain.ts —— 〔memory-v2 覆盖版·R6／R7／R8〕**期待链：段点＝事件（纯函数，零 I/O）**
 *
 * ## 它是什么
 * 设计唯一权威 `docs/memory-v2.md`：
 * ```text
 * §1  ExpectationChain：id, points[{at, event, judgedBy}], status(open/closed), lastAt, expiresAt
 * §3-R6 期待段点：整理者判「事件」→ 新段点；同一主题串成链。
 * §3-R7 期待闭合：判定闭合 → 该链成为信念请求条件之一；链涉及的所有条目完整意义上按挂桩（影响信念与遗忘）。
 * §3-R8 期待过期：链 30 天无活动 → 整条链废弃。
 * §4    期待段点：整理者（模型）判；链 30 天无活动废弃；闭合后随信念产出一并结账。
 * ```
 *
 * ⇒ 本件只做四件事：
 * 1. **段点＝事件**（不是「承诺」也不是「时限」）：`points[]` 每条 `{at, event, judgedBy, entryRefs}`，
 *    判的人记在 `judgedBy` 上（`'整理者'`＝模型判的，`'代码'`＝纯代码落的一条，留痕用，不改判据）；
 * 2. **同一主题串成链**：链 id 由主题派生（`exp:` ＋ 主题哈希），同一主题再落段点＝往同一条链上接；
 * 3. **闭合**：`closeChainOf` ⇒ `status:'closed'`；`beliefConditionsOf` 交出**信念请求条件**，
 *    `fullPegRefsOf` 交出「完整意义上按挂桩」的条目 ref 集（供 T2 遗忘档与 T4 涌现用）；
 * 4. **过期**：`expireChainsOf` 把「open 且已到 `expiresAt`」的链**整条废弃**（`status:'abandoned'`）。
 *
 * ## 与旧 `expectation-window.ts` 的关系
 * 那本账是「承诺 → 兑现 → 渴望」（`app/runtime/expectations.json`，`core/memory/expectation-window.ts`），
 * 本件是「事件 → 段点 → 闭合／过期」。**两件事，互不改写**：详见交付报告的接口说明。
 *
 * ## 三处实现选择（文档未规定，写明出处，可改数据件不改代码）
 * 1. **废弃用第三个状态 `abandoned`**：§1 只列 `open/closed`，R8 要求「整条链废弃」。废弃不是删除
 *    （留痕、可核对），所以链上记 `status:'abandoned'` ＋ `abandonedAt`；`open/closed` 仍是活链的两个状态。
 * 2. **`expiresAt` 只对 `open` 链生效**：`lastAt`＝最近一个段点的时刻（＝「有活动」），`expiresAt ＝ lastAt ＋ expiryDays × daySeconds`；
 *    已闭合的链不再过期（闭合是定论，`settledAt` 记结账时刻）。
 * 3. **链 id 由主题派生**（`exp:` ＋ sha256(主题) 前 16 位）：同一主题天然串成一条链；换主题＝另一条链。
 *
 * ## 纪律
 * - **纯函数**：不读文件／环境／时钟／随机；`now`、`at`、阈值（`ChainParams`）一律由调用方给；
 * - **不兜底**：不合形状／对已闭合链再加段点／对没闭合的链结账 ⇒ 抛并点名（`[memory-expectation-chain]` 前缀），不静默修；
 * - **不改别的件**：本件不写索引、不改块；「完整挂桩」以 ref 集的形式交出（写进索引是 T2／T5 的接线）。
 */
/** 落盘件的 kind／version（双重指纹；改形状必须改版本，不静默兼容旧形状）。 */
export declare const EXPECTATION_CHAIN_KIND = "expectation-chain-store";
export declare const EXPECTATION_CHAIN_VERSION = "expectation-chain/v1";
/**
 * 链的状态（§1 列的活链两态 ＋§3-R8「整条链废弃」）。
 * - `open`　　　有段点、还没闭合（可能继续接段点）；
 * - `closed`　　已闭合：成为**信念请求条件**，链涉及条目「完整意义上按挂桩」；
 * - `abandoned` R8：30 天无活动 ⇒ 整条链废弃（留痕，不再参与信念／挂桩判定）。
 */
export declare const EXPECTATION_CHAIN_STATUSES: readonly ["open", "closed", "abandoned"];
export type ExpectationChainStatus = (typeof EXPECTATION_CHAIN_STATUSES)[number];
/** 段点是谁判的（§4「整理者（模型）判」；`代码`＝纯代码落的一条，只留痕，不放宽判据）。 */
export declare const EXPECTATION_POINT_JUDGES: readonly ["整理者", "代码"];
export type ExpectationPointJudge = (typeof EXPECTATION_POINT_JUDGES)[number];
/** 一个段点（§1 `points[{at, event, judgedBy}]` ＋ 该事件涉及的条目 ref（闭合时要按它们「完整挂桩」））。 */
export interface ExpectationPoint {
    /** 事件发生时刻（epoch 秒）。 */
    readonly at: number;
    /** 事件本身（一句人话；非空）。 */
    readonly event: string;
    /** 谁判的段点。 */
    readonly judgedBy: ExpectationPointJudge;
    /** 这个事件涉及的条目 ref（可空：事件可能还没对上具体条目；闭合并列时为空就不锁任何条目）。 */
    readonly entryRefs: readonly string[];
}
/** 一条期待链。 */
export interface ExpectationChain {
    /** 链 id（`exp:` ＋ 主题哈希前 16 位；同一主题同一 id）。 */
    readonly id: string;
    /** 主题（同一主题串成链；非空）。 */
    readonly topic: string;
    /** 段点序列（按 `at` 升序；至少一条）。 */
    readonly points: readonly ExpectationPoint[];
    /** 状态（见 {@link EXPECTATION_CHAIN_STATUSES}）。 */
    readonly status: ExpectationChainStatus;
    /** 最近一次活动的时刻（＝最后一个段点的 `at`）。 */
    readonly lastAt: number;
    /** 过期时刻（`lastAt ＋ expiryDays × daySeconds`；只对 `open` 链生效）。 */
    readonly expiresAt: number;
    /** 闭合时刻（`null` ＝没闭合）。 */
    readonly closedAt: number | null;
    /** 闭合后随信念产出结账的时刻（`null` ＝还没结账）。 */
    readonly settledAt: number | null;
    /** 废弃时刻（`null` ＝没废弃；R8 整条链废弃时记，留痕不删）。 */
    readonly abandonedAt: number | null;
}
/** 两个数值闸（从 `app/data/belief-params.json` 读，纯函数模块只认入参）。 */
export interface ChainParams {
    readonly daySeconds: number;
    readonly expiryDays: number;
}
/** 参数校验（缺项／越界 ⇒ 抛；不在代码里留默认值）。 */
export declare function chainParamsOf(raw: ChainParams): ChainParams;
/** 过期窗口（秒）＝`expiryDays × daySeconds`（§8「30 天＝30×24h」）。 */
export declare function expirySecondsOf(params: ChainParams): number;
/** 主题 → 链 id（`exp:` ＋ sha256(主题) 前 16 位；同一主题同一 id）。 */
export declare function chainIdOfTopic(topic: string): string;
/**
 * 主题 → 链 id 的**时间盐版**（`exp:` ＋ 主题哈希 ＋ `~<at>`）。
 * 同一主题的链闭合／废弃后，新的「同主题新事件」要再开一条链时用：id 不同、主题不变
 * （`expectationChainOf` 的 `id` 覆盖口）。`at` 是这条新链第一段点的时刻，重跑逐字相同 ⇒ 幂等。
 */
export declare function chainIdOfTopicAt(topic: string, at: number): string;
/** 一个段点的形状校验（返回冻结副本；`event` 空／`at` 非有限数 ⇒ 抛）。 */
export declare function expectationPointOf(raw: ExpectationPoint): ExpectationPoint;
/** `expectationChainOf` 的入参（形状；`status/closedAt/settledAt/abandonedAt` 可省略）。 */
export interface ExpectationChainDraft {
    readonly topic: string;
    readonly points: readonly ExpectationPoint[];
    /** 省略 ⇒ 由主题派生（`chainIdOfTopic`）；给 ⇒ 用给的（同主题闭合后重开新链的时间盐 id，`chainIdOfTopicAt`）。 */
    readonly id?: string;
    /** 省略 ⇒ `open`。 */
    readonly status?: ExpectationChainStatus;
    readonly closedAt?: number | null;
    readonly settledAt?: number | null;
    readonly abandonedAt?: number | null;
}
/**
 * **建／校验一条链**（纯函数）：
 * - `id` 由主题派生（同一主题同一 id）；
 * - `points` 至少一条（没有段点就没有链：不编空链）；
 * - 段点按 `at` 升序；`lastAt`／`expiresAt` 由最后一条段点算；
 * - 状态一致性：`closed` ⇒ `closedAt` 必填；`abandoned` ⇒ `abandonedAt` 必填；`open` ⇒ 两者都必须为 `null`。
 */
export declare function expectationChainOf(draft: ExpectationChainDraft, params: ChainParams): ExpectationChain;
/**
 * **加一个段点**（R6）：往同一条链上接一段；`lastAt`／`expiresAt` 跟着推到新段点。
 * 只有 `open` 链能接段点（闭合是定论、废弃是整条链作废 ⇒ 都不许再动），不满足 ⇒ 抛。
 */
export declare function withPointOf(chain: ExpectationChain, point: ExpectationPoint, params: ChainParams): ExpectationChain;
/**
 * **闭合**（R7）：`open → closed`，记 `closedAt`。
 * 闭合后：该链成为信念请求条件（`beliefConditionsOf`），链涉及条目「完整意义上按挂桩」（`fullPegRefsOf`）。
 */
export declare function closeChainOf(chain: ExpectationChain, at: number, params: ChainParams): ExpectationChain;
/**
 * **结账**（§4「闭合后随信念产出一并结账」）：`closed` 链记下这次信念产出的时刻。
 * 只有 `closed` 链能结账；重复结账 ⇒ 抛（一次闭合只结一次账）。
 */
export declare function settleChainOf(chain: ExpectationChain, at: number, params: ChainParams): ExpectationChain;
/** 这条链的过期时刻（只对 `open` 有意义；读 `expiresAt`）。 */
export declare function isChainExpiredOf(chain: ExpectationChain, now: number, params: ChainParams): boolean;
/** `expireChainsOf` 的读数：新链表 ＋ 这一拍废弃掉的链 id（逐条留，便于核对）。 */
export interface ChainExpiryReading {
    readonly chains: readonly ExpectationChain[];
    readonly expired: readonly string[];
}
/**
 * **R8 过期：30 天无活动 ⇒ 整条链废弃**。
 * - 只看 `open` 链（`closed` 是定论、已 `abandoned` 的不重复废弃）；
 * - 判据 `now >= expiresAt`（`expiresAt ＝ lastAt ＋ 30×24h`；到点即废，不等到下一天）；
 * - 废弃＝`status:'abandoned'` ＋ `abandonedAt:now`，**链和段点都留着**（留痕，不删）。
 */
export declare function expireChainsOf(chains: readonly ExpectationChain[], now: number, params: ChainParams): ChainExpiryReading;
/**
 * **R7 完整挂桩的条目 ref 集**（供 T2 遗忘档／T4 涌现）：
 * 已闭合（且未废弃）链上所有段点的 `entryRefs`，去重、按码点排序。
 * 为什么按「闭合」而不是「链存在」：§3-R7 逐字「闭合 → 链涉及的所有条目**完整意义上按挂桩**」。
 */
export declare function fullPegRefsOf(chains: readonly ExpectationChain[]): readonly string[];
/** 这条 ref 有没有被「完整挂桩」（`fullPegRefsOf` 的成员判定；T2／T4 的接入口）。 */
export declare function isFullPegOf(fullPegRefs: readonly string[], ref: string): boolean;
/** 信念请求条件（§3-R7：「该链成为信念请求条件之一」）。 */
export interface BeliefRequestCondition {
    readonly chainId: string;
    readonly topic: string;
    /** 闭合时刻。 */
    readonly closedAt: number;
    /** 段点（事件）序列（按 `at` 升序）。 */
    readonly points: readonly ExpectationPoint[];
    /** 这条链涉及的全部条目 ref（去重、排序）。 */
    readonly entryRefs: readonly string[];
}
/** `beliefConditionsOf` 的读数：闭合且**尚未随信念结账**的链（置信念门）＋ 还开着的链数（读数用）。 */
export interface BeliefConditionReading {
    readonly conditions: readonly BeliefRequestCondition[];
    /** 已闭合但已经结过账的链 id（不再请求）。 */
    readonly settled: readonly string[];
    readonly openChains: number;
}
/**
 * **闭合 ⇒ 信念请求条件**（R7 ＋ §4「闭合后随信念产出一并结账」）：
 * 交出 `closed && settledAt === null` 的链；结过账的进 `settled` 读数，不重复请求。
 */
export declare function beliefConditionsOf(chains: readonly ExpectationChain[]): BeliefConditionReading;
/** 链的轻量事实（`core/memory/belief.ts` 的汇总材料吃这一格；不把整条链塞进材料）。 */
export interface ExpectationChainFact {
    readonly id: string;
    readonly topic: string;
    readonly status: ExpectationChainStatus;
    /** 段点数。 */
    readonly points: number;
    /** 是否闭合（＝§3-R7 的「完成期待链」）。 */
    readonly completed: boolean;
    readonly closedAt: number | null;
    /** 这条链涉及的全部条目 ref（去重、排序）。 */
    readonly entryRefs: readonly string[];
}
/** 链 → 轻量事实（纯函数；供信念材料）。 */
export declare function expectationChainFactOf(chain: ExpectationChain): ExpectationChainFact;
/** 整份链表（落盘形状；读写＝`adapters/expectation-chain-wire.ts`）。 */
export interface ExpectationChainStore {
    readonly kind: typeof EXPECTATION_CHAIN_KIND;
    readonly version: string;
    readonly chains: readonly ExpectationChain[];
}
/** 空链表（旧文件缺失时的落点：没有链＝空表，不是编造）。 */
export declare function emptyExpectationChainStore(): ExpectationChainStore;
/** **链表 → 磁盘形状**（纯函数：逐条校验，不排序、不去重、不补默认值）。 */
export declare function expectationChainStoreToDiskShape(store: ExpectationChainStore, params: ChainParams): ExpectationChainStore;
/** **磁盘形状 → 链表**（纯函数；`kind`／`version` 不符或同一主题两条链 ⇒ 抛，不清空不覆盖）。 */
export declare function fromExpectationChainDiskShape(raw: unknown, params: ChainParams, source?: string): ExpectationChainStore;
/** 链表里找同一主题的那条链（没有 ⇒ `null`；「同一主题串成链」的入口）。 */
export declare function chainOfTopic(chains: readonly ExpectationChain[], topic: string): ExpectationChain | null;
/** 链的读数字面（自检／读数用；不含段点原文，简短）。 */
export declare function chainSummaryOf(chain: ExpectationChain): string;
