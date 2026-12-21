/**
 * core/memory/blockchain.ts —— 〔memory-v2·V2 覆盖版〕**记忆块 v8 ＋ 哈希链（纯函数，零 I/O）**
 *
 * ## 它是什么
 * 设计唯一权威 `docs/memory-v2.md`（覆盖版）§1／§3-R1／R16／§7：
 * ```
 * Block：id, level(时段/天/周/月/年), seg, entries[], prevHash, hash, mergedFrom[]
 * Entry：ref, at, text?, tokens, level        ← 块里**只有**这些字段
 * ```
 * 「不可改的只有区块内容。**挂桩、情绪、主动标记、回忆次数、链引用都放索引／账本，按 `ref` 指回区块**」
 * ⇒ 块里**没有** `peg`／`score`／`emotion`／`mark`／`recallCount`：那些在 `memory-index`（`core/memory/index-store.ts`）。
 * 这是「合并不改变区块内容」与「只追加」的前提。
 *
 * ## 与旧形状（v7）的关系
 * 旧块形状（`seg/types/entries[{ref,peg,score,tokens}]`）**作废**：`docs/plan-memory-v2-override.md` §二
 * 「旧数据不读、不迁移」，`[memory-chain]` 不再认没有 `id/level/mergedFrom` 的块（`verifyChain` 必红）。
 *
 * ## 哈希口径（本件的实现选择，文档未规定算法）
 * - **规范化序列化**：对象键排序、数组保持原序、数字用 `String(n)` ⇒「同样的内容、不同的键插入顺序」
 *   得到**同一串**，于是同一块永远同一个 hash；
 * - `hash = sha256(canonical(块体))`，块体＝`{level, seg, entries, prevHash, mergedFrom}`（**含 `prevHash`**，
 *   所以改上一块必然改到下一块）；
 * - `id` **由 hash 派生**（`blk:` ＋ hash 前 16 位）：id 不进块体（否则自指），但「同一块永远同一个 id」，
 *   合并且 `mergedFrom[]` 引用旧块 id 时不受插入顺序影响；
 * - **创世**：第一块的 `prevHash` ＝ 64 个 `0`（`GENESIS_PREV_HASH`）。
 *
 * ## 纪律
 * - **本件不读盘、不写盘、不读时钟**（形状与算术归 core；I/O 归 `adapters/topic-store-file.ts`）；
 * - **不兜底**：不合形状一律抛（带 `[memory-chain]` 前缀），不静默修、不补默认；
 * - **追加不可改**：`appendBlock` 只接在链尾；**同一层级**的 `seg` 必须严格大于链尾（同一 seg 再追加 ⇒ 抛）；
 *   要粗块（天／周／月／年）时 `seg` 变成更短的日键，所以「严格递增」只对**同层级**成立；
 * - `verifyChain` 对「改了一个字」「断链」「`mergedFrom` 指向链上不存在的块」「id 与 hash 不符」都必须报红。
 */
/** 创世块的 `prevHash`（第一块没有上一块）：64 个 `0`。 */
export declare const GENESIS_PREV_HASH: string;
/** 块层级（§1「level(时段/天/周/月/年)」；一字不改，不新增层级）。 */
export declare const MEMORY_BLOCK_LEVELS: readonly ["时段", "天", "周", "月", "年"];
/** 块层级联合。 */
export type MemoryBlockLevel = (typeof MEMORY_BLOCK_LEVELS)[number];
/** 追加时**省略 `level`** 的缺省值：R1「时段收尾 ⇒ 新区块（level=时段）」。 */
export declare const DEFAULT_BLOCK_LEVEL: MemoryBlockLevel;
/** 块内一条记忆（§1 Entry：块里只有 `ref/at/text/tokens/level`；别的都进索引）。 */
export interface MemoryBlockEntry {
    /** 引用键（指向输入行／索引；空串 ⇒ 抛）。 */
    readonly ref: string;
    /** 该条目发生时刻（epoch 秒，与 `SourceLine.at` 同一口径）。 */
    readonly at: number;
    /** 原文（空串 ⇒ 抛：不编空行）。 */
    readonly text: string;
    /** 高权词元（空数组合法：还没抽到词元，不编）。 */
    readonly tokens: readonly string[];
    /** 条目层级（随块；省略 ⇒ `'时段'`）。 */
    readonly level: MemoryBlockLevel;
}
/** 一个记忆块（§1 的形状 ＋ 链字段）。 */
export interface MemoryBlock {
    /** 块 id（`blk:` ＋ hash 前 16 位；由 hash 派生，不单独存真相）。 */
    readonly id: string;
    /** 层级（时段／天／周／月／年）。 */
    readonly level: MemoryBlockLevel;
    /** 时段键（`YYYY-MM-DD#时段名`，或粗块的日键 `YYYY-MM-DD`）。 */
    readonly seg: string;
    /** 块内条目（只追加、不可改）。 */
    readonly entries: readonly MemoryBlockEntry[];
    /** 上一块的 `hash`（第一块＝`GENESIS_PREV_HASH`）。 */
    readonly prevHash: string;
    /** 本块 hash（`sha256(canonical(块体))`）。 */
    readonly hash: string;
    /** 合并来源块 id（R16：新区块带 `mergedFrom`；非合并块＝空数组）。 */
    readonly mergedFrom: readonly string[];
}
/** `appendBlock` 的入参：块体（不含 id／hash／prevHash，那些由链算）。 */
export interface MemoryBlockDraft {
    readonly seg: string;
    /** 省略＝`'时段'`（R1）；合并且粗块由调用方显式给 `'天'` 等。 */
    readonly level?: MemoryBlockLevel;
    /** 条目：`level` 可省略（缺省随块层级）。 */
    readonly entries: readonly (MemoryBlockEntry | MemoryBlockEntryDraft)[];
    /** R16：合并来源块 id；省略＝空数组（不是合并块）。 */
    readonly mergedFrom?: readonly string[];
}
/** 条目的入参形状（`level` 可省略）。 */
export interface MemoryBlockEntryDraft {
    readonly ref: string;
    readonly at: number;
    readonly text: string;
    readonly tokens: readonly string[];
    readonly level?: MemoryBlockLevel;
}
/** `verifyChain` 的读数：哪一块坏了、为什么坏（全绿时 `red` 为空）。 */
export interface MemoryChainReading {
    readonly ok: boolean;
    /** 人读的判红理由（逐块逐条，不合并、不概括）。 */
    readonly red: readonly string[];
    /** 进校验的块数（空链 ⇒ 0 且 `ok:true`）。 */
    readonly blocks: number;
    /** 链尾 hash（空链 ⇒ `GENESIS_PREV_HASH`）。 */
    readonly headHash: string;
    /** 链上全部块 id（按链序；`mergedFrom` 的合法性按它判）。 */
    readonly ids: readonly string[];
}
/** 数字的稳定文本形式（含 `-0`；`NaN`／`±Infinity` 显式写出，不落进 JSON 的 `null`）。 */
export declare function canonicalNumber(value: number): string;
/**
 * **规范化 JSON**：对象键按码点排序，数组保原序，数字走 `canonicalNumber`。
 * 同一个内容、不同的键插入顺序 ⇒ 同一个串（于是同一个 hash）。
 */
export declare function canonicalJsonOf(value: unknown): string;
/** 一个值是不是合法层级。 */
export declare function isMemoryBlockLevel(value: unknown): value is MemoryBlockLevel;
/** 层级校验（不合⇒抛，点名）。 */
export declare function memoryBlockLevelOf(value: unknown, where: string): MemoryBlockLevel;
/** 一条条目的形状校验（返回冻结后的副本，不改入参）。 */
export declare function memoryBlockEntryOf(raw: MemoryBlockEntry | MemoryBlockEntryDraft): MemoryBlockEntry;
/** 校验过的块体（`level`／`mergedFrom` 已补成确定值；条目已冻结）。 */
export interface MemoryBlockShape {
    readonly seg: string;
    readonly level: MemoryBlockLevel;
    readonly entries: readonly MemoryBlockEntry[];
    readonly mergedFrom: readonly string[];
}
/** 块体的形状校验（`level`／`mergedFrom` 可省略；省略 `mergedFrom` ＝空数组）。 */
export declare function memoryBlockDraftOf(raw: MemoryBlockDraft): MemoryBlockShape;
/** 块体（要进哈希的那部分）：**不含 `hash` 自己、不含派生的 `id`**。 */
export interface MemoryBlockBody {
    readonly level: MemoryBlockLevel;
    readonly seg: string;
    readonly entries: readonly MemoryBlockEntry[];
    readonly mergedFrom: readonly string[];
    readonly prevHash: string;
}
/** `hash` 的取料：`sha256(canonical(块体))`，十六进制 64 位。 */
export declare function memoryBlockHashOf(body: MemoryBlockBody): string;
/** 块 id 的取料：`blk:` ＋ hash 前 16 位（由 hash 派生 ⇒ 同一块同一 id）。 */
export declare function blockIdOfHash(hash: string): string;
/** 链尾 hash（空链 ⇒ 创世值）。 */
export declare function headHashOf(chain: readonly MemoryBlock[]): string;
/** 链上有没有这个 `seg` 的块（同段只许一块；打包靠它判「这段已经打包过了」）。 */
export declare function blockOfSeg(chain: readonly MemoryBlock[], seg: string): MemoryBlock | null;
/** 链上全部块 id（`mergedFrom` 的合法性按它判）。 */
export declare function blockIdsOf(chain: readonly MemoryBlock[]): readonly string[];
/** `appendBlock` 的读数：新链 ＋ 新块（都不改入参）。 */
export interface MemoryChainAppend {
    readonly chain: readonly MemoryBlock[];
    readonly block: MemoryBlock;
}
/**
 * **追加一块**（照 §3-R1「时段收尾 ⇒ 新区块，追加链」）：
 * - `prevHash` 自动接链尾（空链 ⇒ 创世值）；`id` 由 hash 派生；
 * - **同一层级**的 `seg` 必须严格大于链尾同层级块的 `seg`（同一时段不许再追一块；旧块一个字都不许动）；
 *   粗块（`天/周/月/年`）的 `seg` 是更短的日键，所以「严格递增」只对同层级比较；
 * - `mergedFrom` 引用的块 id 必须**已经在链上**（合并只能引用既有的块，不许凭空造来源）；
 * - 返回**新数组**，入参链原样不动（冻结）。
 */
export declare function appendBlock(chain: readonly MemoryBlock[], draft: MemoryBlockDraft): MemoryChainAppend;
/** 从零建链（逐块追加；顺序错／形状错都抛）。 */
export declare function buildChainOf(drafts: readonly MemoryBlockDraft[]): readonly MemoryBlock[];
/**
 * **校验整条链**（§8「打包：块链断则抛」／「挂桩不改块内容（块哈希前后相同）」）：
 * 逐块查六件事，**不短路**（一处坏不代表后面没坏）：
 * 1. `prevHash` 是否等于前一块的 `hash`（第一块必须＝创世值）⇒ 断链；
 * 2. `hash` 是否等于重算值 ⇒ 改了内容没改 hash；
 * 3. `id` 是否等于 `blk:` ＋ hash 前 16 位 ⇒ id 被改过／搬过；
 * 4. 同层级 `seg` 是否严格递增 ⇒ 插入／换序；
 * 5. `mergedFrom` 是否都指向**本块之前**已出现的块 id ⇒ 凭空造来源／自引；
 * 6. 块体形状是否仍合法（条目／层级被改坏）。
 */
export declare function verifyChain(chain: readonly MemoryBlock[]): MemoryChainReading;
/** 块头行（§2 的渲染口径）：`2026-11-29 睡前 ｜ 时段 · 12 条`。 */
export declare function blockHeaderLineOf(block: Pick<MemoryBlock, 'seg' | 'level'> & {
    readonly entries: readonly unknown[];
}): string;
