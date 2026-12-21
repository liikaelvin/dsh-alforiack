/**
 * core/memory/recall-emergence.ts —— 〔memory-v2 覆盖版·R13／R14／R15〕
 * **涌现三定位 ＋ 再记忆（只追加原文）＋ 串链**（纯函数，零 I/O）
 *
 * ## 它是什么（设计逐字）
 * `docs/memory-v2.md` §3：
 * - R13「**回忆只连线**：不增加分数（旧「被想起加分」作废）；命中**次数**仍记，供 R5 使用。」
 * - R14「**涌现**：内容重合→条目定位；与现有信念重合→链式定位；与活跃期待重合→期待链段点定位。」
 * - R15「**再记忆**：被回忆到的内容**原样追加**为新区块（回忆到什么写什么），带 `originRef`
 *   指向原条目；下次回忆沿链接串链。」
 * §4 默认值：「涌现：默认 token 重合（Jaccard）≥ 0.5 视为「高度重合」，**阈值进数据件**；
 * 触发时机＝每轮出话前的记忆装配。」／「再记忆：新区块 level=时段，内容原文；`originRef` 指回原条目。」
 * §8 验收：「回忆：主动／涌现三条定位；再记忆追加原文并带 `originRef`；串链可复现。」
 *
 * ## 三条纪律
 * 1. **不造值**：判不了重合（没给词元／没给词元抽取器）就记 `gaps` 并**跳过那一路**，不猜；
 * 2. **只追加原文**：再记忆走 T1 的 `pack.ts`（`packSegmentOf`）与 `blockchain.ts`（`appendBlock`），
 *    新块条目的 `text` 必须与原文**逐字相同**（本件在追加前自己核一遍：`recordLineTextOf(line) === 原文`，
 *    不等就跳过并记 gap——不摘要、不改写、不补字）；
 * 3. **可复现**：同输入同输出（排序键全部有确定值：相似度→时刻→种类→引用键）。
 *
 * ## 为什么 `originRef` 不在块里（**接口变更请求，写进报告**）
 * §1 的 Entry 形状是 `ref, at, text?, tokens, peg?, emotion?, mark?, recallCount, level`——**没有 `originRef`**；
 * `blockchain.ts:MemoryBlockEntry` 也只有 `ref/at/text/tokens/level`，且 `memoryBlockEntryOf` 会把多余字段丢掉。
 * 因此本件把「指回原条目」放在**链接账**（`recall-links`：`{originRef, ref, blockId, at}`）里，按 `ref` 指回块——
 * 与 §1「不可改的只有区块内容；可变数据放索引／账本，按 `ref` 指回区块」同一口径。
 * 若所有者要求 `originRef` 进块字段，需要改 T1 的 `blockchain.ts`（Entry 增字段）与 `pack.ts`（打包时带来源），
 * 那两件不在本任务写域 ⇒ 见交付报告「未做／接口变更」。
 *
 * ## 已知设计冲突（**不自作主张改口径，写进报告**）
 * `blockchain.ts:appendBlock` 规定「同一层级同一 `seg` 不许再追加一块」。再记忆块 `level=时段`、
 * `seg＝回忆发生时刻所属时段`；若该时段**已经**打过包（块已在链上），再记忆就追加不进去。
 * 本件不绕：这种情况返回 `reason:'seg-taken'` ＋ gap 点名，由调用方／所有者决定（改时段归属？还是允许同时段第二块？）。
 */
import { type MemoryBlock, type MemoryBlockLevel } from './blockchain.js';
import { type MemoryIndex } from './index-store.js';
import { type SourceLine } from './record.js';
import type { Belief } from './belief.js';
import type { ExpectationChain } from './expectation-chain.js';
/** 参数数据件的 kind／version（改形状必须改版本，不静默兼容旧形状）。 */
export declare const RECALL_EMERGENCE_KIND = "recall-emergence";
export declare const RECALL_EMERGENCE_VERSION = "recall-emergence/v1";
/** 涌现参数（纯函数只认入参；数值唯一出处＝数据件）。 */
export interface RecallEmergenceParams {
    /** token Jaccard ≥ 本值 ⇒ 视为「高度重合」（§4 默认 0.5；`0 < 值 ≤ 1`）。 */
    readonly jaccardThreshold: number;
    /** 一次涌现最多交几条命中（超出如实记 `droppedByBudget`，不静默丢）。 */
    readonly maxHits: number;
}
/** 缺省快照（与 `app/data/recall-emergence.json` 同值；自检逐项比对，漂移即红）。 */
export declare const RECALL_EMERGENCE_DEFAULTS: RecallEmergenceParams;
/**
 * 解析参数（纯函数；数据件／裸对象都认）：
 * - `{kind:'recall-emergence', version:…, params:{jaccardThreshold:{value}, maxHits:{value}}}`
 * - `{params:{jaccardThreshold:0.5, maxHits:8}}`
 * - `{jaccardThreshold:0.5, maxHits:8}`
 * 缺项／越界 ⇒ 抛（**不补默认**：阈值来源必须可查）。
 */
export declare function recallEmergenceParamsOf(raw: unknown): RecallEmergenceParams;
/** 词元集合（去重；空串不进集合）。 */
export declare function tokenSetOf(tokens: readonly string[]): ReadonlySet<string>;
/**
 * **token Jaccard**：`|交| ÷ |并|`。
 * 任一侧为空 ⇒ `0`（「没有词元」不是「完全重合」，也不是「完全不重合」——0 是如实读数：无可比）。
 */
export declare function jaccardOf(left: readonly string[], right: readonly string[]): number;
/** 链接账的 kind／version。 */
export declare const RECALL_LINK_KIND = "recall-links";
export declare const RECALL_LINK_VERSION = "recall-links/v1";
/**
 * 一条再记忆链接（R15）：
 * `originRef`（原条目）←→ `ref`（新区块里的那条）；由本件在追加时同时写出，两边都可对账。
 */
export interface RecallMemoryLink {
    /** 原条目 ref（指回被回忆到的那条；非空）。 */
    readonly originRef: string;
    /** 新区块里那条的 ref（非空；不得等于 `originRef`）。 */
    readonly ref: string;
    /** 新区块的 id（`blk:…`）。 */
    readonly blockId: string;
    /** 追加时刻（epoch 秒）。 */
    readonly at: number;
}
/** 链接账（落盘件；形状见 `recallLinkStoreToDiskShape`）。 */
export interface RecallLinkStore {
    readonly kind: typeof RECALL_LINK_KIND;
    readonly version: string;
    readonly links: readonly RecallMemoryLink[];
}
/** 空账（没有再记忆＝空表，不是编造）。 */
export declare function emptyRecallLinkStore(): RecallLinkStore;
/** 一条链接的形状校验（返回冻结副本）。 */
export declare function recallLinkOf(raw: RecallMemoryLink): RecallMemoryLink;
/** 整份账的形状校验（`ref` 不许重复＝两份真相；返回冻结副本，不改入参）。 */
export declare function recallLinkStoreOf(raw: RecallLinkStore): RecallLinkStore;
/** 记一条链接（同 `ref` 已存在 ⇒ 原样返回，不重复记；不改入参）。 */
export declare function withRecallLinkOf(store: RecallLinkStore, link: RecallMemoryLink): RecallLinkStore;
/** 账 → 磁盘形状（纯函数；字段逐项抄，不排序、不去重）。 */
export declare function recallLinkStoreToDiskShape(store: RecallLinkStore): RecallLinkStore;
/** 磁盘形状 → 账（纯函数；版本不符 ⇒ 抛，不清空、不覆盖）。 */
export declare function fromRecallLinkDiskShape(raw: unknown, source?: string): RecallLinkStore;
/**
 * **串链**（R15 末句「下次回忆沿链接串链」）：
 * 从 `originRef` 起，沿链接账一路走到所有再记忆副本，返回**原条目在前**的 ref 序列。
 *
 * - 顺序＝「按 `at`／`ref` 排过序的链接账」的扩展顺序（确定性；同输入同输出）；
 * - 同一个 ref 只出现一次（环也不会死循环）；
 * - 没有链接 ⇒ 只返回 `[originRef]`（如实：这条没被再记忆过，不编副本）。
 */
export declare function recallChainOf(originRef: string, links: readonly RecallMemoryLink[]): readonly string[];
/**
 * **从任意一条出发串链**（R15「下次回忆沿链接串链」，命中可能是副本）：
 * 先沿链接**往回找根**（`link.ref === 当前` ⇒ 退到 `originRef`），再从根往前串。
 * 因此命中一条「再记忆副本」时，交出来的链仍是「原条目 → 各副本」（原条目在前）；环也不会死循环。
 */
export declare function recallChainOfRef(ref: string, links: readonly RecallMemoryLink[]): readonly string[];
/** 三种定位（§3-R14 逐字三条）。 */
export declare const RECALL_LOCALIZATIONS: readonly ["entry", "chain", "point"];
/** 定位种类联合。 */
export type RecallLocalization = (typeof RECALL_LOCALIZATIONS)[number];
/** 查询（正文 ＋ 词元；词元缺省时用注入的 `tokensOf` 抽）。 */
export interface RecallQuery {
    readonly text: string;
    /** 词元（tokenizer 的产物）；给了就**优先用**，不再自己抽。 */
    readonly tokens?: readonly string[];
}
/** 一条涌现命中（三种定位同形；不适用的字段给空串／空数组，不省略）。 */
export interface RecallEmergenceHit {
    /** 哪一路定位：`entry`＝内容重合；`chain`＝与信念重合；`point`＝与活跃期待重合。 */
    readonly kind: RecallLocalization;
    /** token Jaccard（0..1）。 */
    readonly similarity: number;
    /** 命中时刻（entry／point＝条目／段点 `at`；chain＝信念 `at`）。 */
    readonly at: number;
    /** 落到的那一条（chain 定位 = 该桩下最相近的条目；没有 ⇒ `''`）。 */
    readonly entryRef: string;
    /** 这一路定位到的**原条目** ref（entry 一个；chain 该桩全部条目；point 段点 `entryRefs`）。 */
    readonly originRefs: readonly string[];
    /** 串链结果（原条目在前，沿再记忆链接往后；没有链接就一条）。 */
    readonly chainRefs: readonly string[];
    /** 条目原文（entry 定位有；chain／point 定位若落到条目也给）。 */
    readonly text: string;
    /** 挂桩（从索引读；空串＝未挂桩）。 */
    readonly peg: string;
    /** 被回忆次数（从索引读，R13「次数保留」）。 */
    readonly recallCount: number;
    /** 信念定位命中的信念 id（其它定位＝`''`）。 */
    readonly beliefId: string;
    /** 期待定位命中的链 id（其它定位＝`''`）。 */
    readonly chainId: string;
    /** 期待定位命中的段点事件原文（其它定位＝`''`）。 */
    readonly pointEvent: string;
}
/** 涌现读数。 */
export interface RecallEmergenceReading {
    readonly kind: typeof RECALL_EMERGENCE_KIND;
    readonly queryText: string;
    /** 本次用的阈值（读数：阈值来自数据件，写在这里便于对账）。 */
    readonly threshold: number;
    readonly hits: readonly RecallEmergenceHit[];
    /** 每种定位各几条（三路都能为 0：没有就是没有）。 */
    readonly counts: Readonly<Record<RecallLocalization, number>>;
    /** 被 `maxHits` 裁掉的条数（如实报，不静默丢）。 */
    readonly droppedByBudget: number;
    /** 缺口（判不了的原因；全绿 ⇒ 空数组）。 */
    readonly gaps: readonly string[];
}
/** 涌现入参。 */
export interface RecallEmergenceInput {
    readonly query: RecallQuery;
    /** 块链（`docs/memory-v2.md` §1 Block；条目里有 `text/tokens/at/ref`）。 */
    readonly blocks: readonly MemoryBlock[];
    /** 可变索引（挂桩／情绪／标记／次数；不给 ⇒ 空索引：一律未挂桩、0 次，不编）。 */
    readonly index?: MemoryIndex;
    /** 信念库里的信念（只取 `replacedBy === null` 的当前信念）。 */
    readonly beliefs?: readonly Belief[];
    /** 期待链（只取 `status === 'open'` 且未过期的）。 */
    readonly chains?: readonly ExpectationChain[];
    /** 再记忆链接账（串链用；不给 ⇒ 每条链只有原条目本身）。 */
    readonly links?: readonly RecallMemoryLink[];
    /** 参数（省略 ⇒ `RECALL_EMERGENCE_DEFAULTS`；生产接线从数据件读后传入）。 */
    readonly params?: RecallEmergenceParams;
    /** 词元抽取（信念／段点只有正文，没有词元字段 ⇒ 由调用方注入；缺 ⇒ 那两路记 gap，不猜）。 */
    readonly tokensOf?: (text: string) => readonly string[];
    /** 「现在」（判期待链是否过期；缺 ⇒ 只按 `status === 'open'` 判活跃，不编过期）。 */
    readonly now?: number;
}
/**
 * **涌现三定位**（R14；纯函数）：
 *
 * 1. `entry`＝**内容重合**：查询词元 vs 块里条目的 `tokens`，Jaccard ≥ 阈值 ⇒ 定位到该条目；
 * 2. `chain`＝**与现有信念重合**：查询词元 vs 当前信念正文的词元，≥ 阈值 ⇒ 定位到该信念，
 *    并把它桩下的条目作为「链式定位」的落点（`originRefs`），逐条串链；
 * 3. `point`＝**与活跃期待重合**：查询词元 vs 段点 `event` 的词元，≥ 阈值 ⇒ 定位到「期待链段点」。
 *
 * 判不了的路如实记 `gaps` 并跳过（不猜）；同一输入同一输出。
 */
export declare function recallEmergenceOf(input: RecallEmergenceInput): RecallEmergenceReading;
/** 再记忆入参。 */
export interface RememberAgainInput {
    /** 现有块链（新块追加到链尾）。 */
    readonly chain: readonly MemoryBlock[];
    /** 这一轮命中（取它们的 `originRefs`／`entryRef`，从链上**取原文**；命中自带的 `text` 不参与——原文只认块）。 */
    readonly hits: readonly RecallEmergenceHit[];
    /** 追加时刻（epoch 秒；再记忆块的 `seg` 由它所属时段决定）。 */
    readonly at: number;
    /** 现有链接账（给了就把新链接接在后面）。 */
    readonly existingLinks?: readonly RecallMemoryLink[];
    /** 词元抽取（省略 ⇒ 沿用原条目的 `tokens`：原样追加，不重抽）。 */
    readonly tokensOf?: (line: SourceLine) => readonly string[];
}
/** `rememberAgainOf` 的读数。 */
export interface RememberAgainReading {
    readonly chain: readonly MemoryBlock[];
    readonly block: MemoryBlock | null;
    /** 新块（或将要落的块）的时段键。 */
    readonly seg: string;
    readonly appended: boolean;
    /** 为什么没追加：`''`＝追加了；`empty`＝没有可解析的命中；`seg-taken`＝该时段已有块（设计冲突）；`chain-reject`＝链拒收。 */
    readonly reason: '' | 'empty' | 'seg-taken' | 'chain-reject';
    /** 新区块里条目的 ref（下标与 `links` 一一对应）。 */
    readonly packedRefs: readonly string[];
    /** 链接账（含 `existingLinks`；每个新条目一条，`originRef` 指回原条目）。 */
    readonly links: RecallLinkStore;
    readonly gaps: readonly string[];
}
/**
 * **再记忆**（R15「被回忆到的内容原样追加为新区块，带 `originRef` 指向原条目」）：
 *
 * 1. 命中 → 原条目 ref（`originRefs`；`entryRef` 只作退路）→ 从**链上**取原文（不用命中自带的 text：
 *    原文只认块，避免把中间层的改写带进来）；
 * 2. 原文 → 输入行（`record.ts:sourceLineOfRecordText`），并自核 `recordLineTextOf(line) === 原文`
 *    ⇒ 不是逐字原文就跳过并记 gap（**不摘要、不改写**）；
 * 3. 走 T1 打包接口 `pack.ts:packSegmentOf`（`level=时段`）→ `blockchain.ts:appendBlock` 追加链尾；
 * 4. 同时写出链接账（每个新条目一条 `{originRef, ref, blockId, at}`）——即「带 `originRef`」；
 * 5. 下次回忆把这些链接交给 `recallEmergenceOf` 的 `links`，命中就会沿链接**串链**（可复现）。
 *
 * 不该追加的情况**不硬来**：该时段已有块（`appendBlock` 的「同一时段同一层级不许再追加一块」）⇒
 * `reason:'seg-taken'` ＋ gap 点名（见文件头的「已知设计冲突」）。
 */
export declare function rememberAgainOf(input: RememberAgainInput): RememberAgainReading;
/** 再记忆块的层级（R15／§4：「新区块 level=时段」）。 */
export declare const REMEMBER_AGAIN_LEVEL: MemoryBlockLevel;
