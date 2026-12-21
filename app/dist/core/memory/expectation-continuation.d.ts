/**
 * core/memory/expectation-continuation.ts —— 〔memory-v2·B5a〕**期待独立链：原文阅读理解（纯函数，零 I/O）**
 *
 * ## 它是什么
 * `docs/plan-memory-v2-mainline.md` §十一（修订口径，**权威**）＋ `docs/memory-v2.md` §3-R6／R7／R8：
 * ```text
 * | 期待 | 块原文/记录（不读桩） | 事件段点、闭合状态 | expectation-chains | 时段打包完成，独立 |
 * 判据：是不是同一件事的后续发展；材料当客观事实；闭合＝原文里能体现「角色被满足」。
 * 输入＝新段原始条目（ref/at/说话人/text）＋每条开链的段点 refs（回块取原文）＋事件标签（只作索引，不当事实）
 * 输出＝每条开链续不续、闭合不闭合、新事件；段点带 entryRefs，闭合带原文证据 refs
 * ```
 *
 * ⇒ 本件做四件事，**都不碰桩、不碰索引、不碰摘要**：
 * 1. **材料**：新段原始条目 ＋ 每条开链的段点 refs **回块取原文**（`library`）＋ 事件标签（明写「只作索引」）；
 * 2. **提示词装配**：角色正文来自 `prompts/expectation-continuation.v1.md`（注入，本件不内联规则）；
 * 3. **严格解析**：`{chains:[{chainId, continues, closes, event?, refs, why}], newEvents:[…], why}`，
 *    不合形状 ⇒ 抛并点名（不猜、不兜底）；
 * 4. **落链**：续 ⇒ `withPointOf`；闭合 ⇒ `closeChainOf`；新事件 ⇒ `expectationChainOf`；
 *    过期 ⇒ `expireChainsOf`（**复用 `core/memory/expectation-chain.ts` 的链结构，不重写**）。
 *
 * ## 三条所有者判据在代码里的落点
 * - **「是不是同一件事的后续发展」** ⇒ `continues`（模型判；本件只校验证据 refs 真在材料里）；
 * - **「闭合＝原文里能体现角色被满足」** ⇒ `closes` 必须带 `refs`（原文证据 refs），否则解析抛；
 * - **「材料当客观事实、不补写不推测」** ⇒ 材料只由 `library` 的原文（`text`）拼出，代码不生成任何描述；
 *   模型给出的 refs 必须落在「本段条目 ∪ 该链已有段点的条目」里，落到别处 ⇒ 抛（证据必须可回源）。
 *
 * ## 与「旧期待路」的关系
 * - `core/memory/expectation-window.ts`：承诺→兑现→渴望那本账（**另一件事**，互不改写）；
 * - `core/memory/expectation-chain.ts`：链结构／段点／闭合／过期（**本件复用，不复制**）；
 * - `adapters/expectation-chain-wire.ts`：按**桩主题**逐条判段点的旧编排（B2 五步串行的一步）。
 *   本件是**独立链**：只按「开着的链」判，一次判一批，**不读 peg／不读摘要**（§11.3）。
 *
 * ## 幂等（§11.2 最后一条；〔B5e·RED-3〕只用「本段」判据）
 * 同一段只判一次：段点时刻只认「本段证据的最晚 at」（本段无证据 ⇒ 本段 `segment.at`），幂等键只查
 * 「本段 refs 是否已出现在某段点」或「该段 `segment.at` 是否已有段点」——**不拿链上旧证据的 at 当幂等键**。
 * 记进 `skipped`、**不再接段点**（断电重跑不会重复加段）。新建链同 id 且同段已落 ⇒ 同样跳过。
 *
 * ## 纪律
 * - **纯函数**：不读文件／环境／时钟／随机；`at`／`now`／`ChainParams` 一律由调用方给；
 * - **不兜底**：不合形状／引用不存在的链／证据 refs 不在原文里 ⇒ 抛并点名（`[memory-expectation-continuation]` 前缀）；
 * - **不写别的件**：本件不改块、不改索引、不写摘要；链的落盘在 `adapters/expectation-continuation-wire.ts`。
 */
import { type ChainParams, type ExpectationChain } from './expectation-chain.js';
/**
 * 一条原文（块条目 / 记录行的只读投影）：
 * `ref`＝块条目 ref（`raw#<seg>#<n>`）、`at`＝该行时刻、`speaker`＝行首的「谁」（`用户`／`角色`…）、
 * `text`＝**原文**（本件不改写、不概括）。
 */
export interface ContinuationEntry {
    readonly ref: string;
    readonly at: number;
    readonly speaker: string;
    readonly text: string;
}
/** 一条原文的形状校验（返回冻结副本）。 */
export declare function continuationEntryOf(raw: ContinuationEntry): ContinuationEntry;
/** 一批原文：逐条校验、按 `at` 升序（同刻保持原序），ref 不许重复（一条原文只有一个 ref）。 */
export declare function continuationEntriesOf(raw: readonly ContinuationEntry[]): readonly ContinuationEntry[];
/** 新段（待判的这一段）：`seg`＝段键，`at`＝段时刻（闭合时刻／缺省段点时刻），`entries`＝这一段原文。 */
export interface ContinuationSegment {
    readonly seg: string;
    readonly at: number;
    readonly entries: readonly ContinuationEntry[];
}
/** 新段的形状校验（返回冻结副本；`entries` 可空＝这一段没有可读材料）。 */
export declare function continuationSegmentOf(raw: ContinuationSegment): ContinuationSegment;
/** 事件标签：`ref` → 标签词（**只作索引，不当事实**：§11.2 输入口径）。 */
export interface ContinuationEventTag {
    readonly ref: string;
    readonly tags: readonly string[];
}
/** 事件标签的形状校验（返回冻结副本；标签逐条非空）。 */
export declare function continuationEventTagsOf(raw: readonly ContinuationEventTag[]): readonly ContinuationEventTag[];
/** 段点引到的一条原文（回块取到的**原文**，不是摘要、不是索引读数）。 */
export interface ContinuationCitedEntry {
    readonly ref: string;
    readonly at: number;
    readonly speaker: string;
    readonly text: string;
}
/** 一个段点 ＋ 它引到的原文（缺的照实报在 `missingRefs`，不补写）。 */
export interface ContinuationCitedPoint {
    readonly at: number;
    readonly event: string;
    readonly cites: readonly ContinuationCitedEntry[];
}
/** 一条开链的材料：主题 ＋ 已有段点逐条回原文。 */
export interface ContinuationChainMaterial {
    readonly chainId: string;
    readonly topic: string;
    readonly status: string;
    readonly lastAt: number;
    readonly points: readonly ContinuationCitedPoint[];
    /** 段点 refs 在 `library` 里找不到的（逐条点名；不静默丢、不编原文）。 */
    readonly missingRefs: readonly string[];
}
/**
 * **一条链的材料**：段点的 `entryRefs` 逐条回 `library` 取原文（§11.2「回块取原文」）。
 * 找不到的 ref 进 `missingRefs`（本件不编原文）；链形状先过 `expectation-chain.ts` 的校验（复用，不重写）。
 */
export declare function continuationChainMaterialOf(input: {
    readonly chain: ExpectationChain;
    readonly library: readonly ContinuationEntry[];
    readonly params: ChainParams;
}): ContinuationChainMaterial;
/**
 * **所有开着的链的材料**（只判 `open`：闭合是定论、废弃是整条作废 ⇒ 都不再判）。
 * 顺序＝`lastAt` 升序、同刻按链 id（确定性，便于重跑逐字相同）。
 */
export declare function openChainMaterialsOf(input: {
    readonly chains: readonly ExpectationChain[];
    readonly library: readonly ContinuationEntry[];
    readonly params: ChainParams;
}): readonly ContinuationChainMaterial[];
/** 材料文本的入参（材料只由原文拼出：代码不生成任何描述）。 */
export interface ContinuationMaterialInput {
    readonly segment: ContinuationSegment;
    readonly chains: readonly ContinuationChainMaterial[];
    readonly tags?: readonly ContinuationEventTag[];
}
/**
 * **材料文本**（模型看到的全部输入）：
 * 1. 本段原文（逐条 `[ref] at=… 谁：原文`）；
 * 2. 每条开着的链：主题 ＋ 已有段点（事件 ＋ 它引到的原文，缺原文照实写「缺原文」）；
 * 3. 事件标签（**明写只作索引、不当事实**）。
 *
 * 不写桩名、不写索引读数、不写摘要（§11.3「期待：无（连 peg 都不读）」）。
 */
export declare function renderContinuationMaterialOf(input: ContinuationMaterialInput): string;
/**
 * **提示词装配**：`system`＝`prompts/expectation-continuation.v1.md` 正文（逐字，本件不内联规则）；
 * `user`＝材料文本。角色固定是「阅读理解者」（正文里写死，本件不改写）。
 */
export declare function renderContinuationPromptOf(input: {
    readonly promptBody: string;
    readonly material: string;
}): {
    readonly system: string;
    readonly messages: readonly {
        readonly role: 'user';
        readonly content: string;
    }[];
};
/** 模型对**一条开链**的判定。 */
export interface ContinuationVerdict {
    readonly chainId: string;
    /** 这一段是不是这条链（同一件事）的后续发展。 */
    readonly continues: boolean;
    /** 闭合不闭合（只在原文里能体现「角色被满足」时才 true）。 */
    readonly closes: boolean;
    /** 续上来的那个事件（`continues:true` 必填；否则可省）。 */
    readonly event: string | null;
    /** 原文证据 refs（`continues:true`／`closes:true` 都必须有）。 */
    readonly refs: readonly string[];
    readonly why: string;
}
/** 模型判出的一个新事件（＝新链）。 */
export interface ContinuationNewEvent {
    readonly event: string;
    /** `null` ＝ 没给（落盘时取原文证据的最晚时刻）。 */
    readonly at: number | null;
    readonly refs: readonly string[];
    /** `null` ＝ 没给主题（落盘时用事件本身当主题：一新事件一条链）。 */
    readonly topic: string | null;
}
/** 模型的一次判定（一批开链 ＋ 若干新事件）。 */
export interface ContinuationAnswer {
    readonly chains: readonly ContinuationVerdict[];
    readonly newEvents: readonly ContinuationNewEvent[];
    readonly why: string;
}
/**
 * **解析模型回答**（严格；不合形状 ⇒ 抛并点名，不猜）：
 * ```json
 * {"chains":[{"chainId":"exp:…","continues":true,"closes":false,"event":"…","refs":["raw#…"],"why":"…"}],
 *  "newEvents":[{"event":"…","refs":["raw#…"],"topic":"…","at":123}],"why":"…"}
 * ```
 * - `continues`／`closes` 必须是布尔（缺 ⇒ 抛：判据是定论，不许默认）；
 * - `continues:true` ⇒ `event` 非空、`refs` 非空（续接必须指得出原文）；
 * - `closes:true` ⇒ `refs` 非空（闭合必须带原文证据；「只是暗示／推测」没有证据就写不出来）；
 * - `chains`／`newEvents` 必须是数组（可以是空的：这一段什么都没发生）。
 */
export declare function parseContinuationAnswerOf(raw: string): ContinuationAnswer;
/** 接上去的一个段点（读数用）。 */
export interface ContinuationAddedPoint {
    readonly chainId: string;
    readonly at: number;
    readonly event: string;
    readonly entryRefs: readonly string[];
}
/** 一次判定的落链读数。 */
export interface ContinuationApplyReading {
    /** 判定后的全部链（顺序＝入参顺序，新建链追加在后）。 */
    readonly chains: readonly ExpectationChain[];
    /** 续上的段点（逐条）。 */
    readonly continued: readonly ContinuationAddedPoint[];
    /** 闭合的链 id。 */
    readonly closed: readonly string[];
    /** 新建的链 id（新事件）。 */
    readonly created: readonly string[];
    /** 幂等跳过的（这一段已经判过：不重复接段点）。 */
    readonly skipped: readonly string[];
    /** 判为「不续不闭合」的链 id（照实记，不改链）。 */
    readonly unchanged: readonly string[];
    /** 照实报的问题（缺原文等；不影响已落的段点）。 */
    readonly gaps: readonly string[];
}
/**
 * **落链**（§11.2 输出口径）：每条开链续不续（`withPointOf`）、闭合不闭合（`closeChainOf`）、
 * 新事件（`expectationChainOf` 新建链）。段点带 `entryRefs`，闭合带原文证据 refs（都在判定里）。
 *
 * 三条硬规矩（都抛，不静默）：
 * 1. 判定里的 `chainId` 必须是入参里的**开链**（给不存在的链／已闭合的链 ⇒ 抛）；
 * 2. 证据 refs 必须落在「本段原文 ∪ 该链已有段点的原文」里（`library` 里能找到，且不越出这两处）；
 * 3. 同一条链在一个回答里只能判一次（解析时已查，这里再查一次链状态）。
 *
 * 幂等（续接，见 {@link segmentAlreadyJudgedOf}）：只用「本段」判据，不拿旧证据的 at 当幂等键。
 * 新事件撞已存在链（〔B5e·RED-2〕）：同主题开链 ⇒ `withPointOf` 接上；闭合/废弃 ⇒ 时间盐新开链（`chainIdOfTopicAt`）。
 */
export declare function applyContinuationAnswerOf(input: {
    readonly answer: ContinuationAnswer;
    readonly chains: readonly ExpectationChain[];
    readonly segment: ContinuationSegment;
    readonly library: readonly ContinuationEntry[];
    readonly params: ChainParams;
}): ContinuationApplyReading;
/** 过期读数（这一步废弃了哪几条链）。 */
export interface ContinuationExpiryReading {
    readonly chains: readonly ExpectationChain[];
    readonly expired: readonly string[];
}
/**
 * **R8：30 天无活动 ⇒ 整条链废弃**（§11.2「复用 30 天过期」）。
 * 只是把 `expireChainsOf` 摆在期待独立链的入口上（读数形状与链文件一致），判据与阈值都在
 * `core/memory/expectation-chain.ts` ＋ `app/data/belief-params.json`，**本件不写第二个阈值**。
 */
export declare function expireContinuationChainsOf(input: {
    readonly chains: readonly ExpectationChain[];
    readonly now: number;
    readonly params: ChainParams;
}): ContinuationExpiryReading;
