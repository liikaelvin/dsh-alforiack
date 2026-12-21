/**
 * core/memory/merge.ts —— 〔memory-v2 覆盖版·R16〕**周期合并：把同层级块合成一个新区块（纯函数，零 I/O）**
 *
 * ## 它是什么
 * 设计 `docs/memory-v2.md` §3-R16 逐字：
 * > **合并**：周期收尾把同层级块合并成**新区块**（内容按时间顺序接在一起，不摘要、不改写）；
 * > 原块保留；新块带 `mergedFrom`；读取时同一时间段只取最粗一级，避免重复。
 * §0-5 逐字：「合并：产生**新区块**，内容按时间顺序接在一起（**不摘要、不改写**）；原块保留。」
 * §4 默认周期（逐字）：**日收尾并「时段→天」，周收尾「天→周」，月收尾「周→月」，年收尾「月→年」**。
 *
 * ## 命名与落点
 * `mergeBlocks(blocks, level)`：`blocks` ＝**块链**（`TidyStore.blocks`／`core/memory/blockchain.ts:MemoryBlock[]`），
 * `level` ＝本次合并产出的层级（`天/周/月/年`）。源块永远是**紧邻的更细一级**
 * （`天←时段`／`周←天`／`月←周`／`年←月`），与 §4 的周期表逐行对应。
 *
 * ## 三条纪律
 * 1. **原块一字不改**：只用 `blockchain.ts:appendBlock` 往链尾追加；入参链的每个块对象逐字不动
 *    （自检用「合并前后 `JSON.stringify` 逐字相同 ＋ `hash` 相同」证明，本件不自证）。
 * 2. **不摘要、不改写**：新块的条目＝源条目按 `at` 升序**原样**接起来——`ref/at/text/tokens` 四个内容字段
 *    逐字照抄；只有 `level` 按 `blockchain.ts` 的口径「条目层级（随块）」改盖成新块层级（形状字段，不是内容）。
 * 3. **只往时间后面追加**：`blockchain.ts:appendBlock` 管着「同层级 seg 严格递增」；合并更早的周期到已有更晚块之后
 *    ⇒ 由它抛（`[memory-chain]`），本件不兜底、不改写链序。
 *
 * ## 「读取时同一时间段只取最粗一级」
 * `readableBlocksOf(blocks)`：被任何块 `mergedFrom` 引用的块＝已经并进更粗的一级 ⇒ 不重复给。
 * 层与层是逐级合并的（`天` 被 `周` 吃掉、`周` 被 `月` 吃掉……），所以「按 id 被引用过」这一条就够了。
 *
 * ## I/O 在哪
 * 读写库在 `app/src/adapters/merge-wire.ts`（周期收尾调用）；本件不 import `node:fs`、不读钟。
 */
import { type MemoryBlock, type MemoryBlockLevel } from './blockchain.js';
/**
 * 源层级表（§4 周期表逐行）：`天←时段`／`周←天`／`月←周`／`年←月`。
 * `时段` 不是合并产出（R1 只在这一层打包），所以它没有源层级。
 */
export declare const MERGE_SOURCE_LEVEL: Readonly<Record<MemoryBlockLevel, MemoryBlockLevel | null>>;
/** 某层级的源层级（`时段` ⇒ null：不能再往下合）。 */
export declare function sourceLevelOf(level: MemoryBlockLevel): MemoryBlockLevel | null;
/**
 * **一个块归到哪一档粗时段**（纯函数）：`coarseSegOf('2026-11-29#睡前', '天') = '2026-11-29'`。
 * - `天`：日键（时段键去掉 `#时段名`；日键已是逻辑日 05:00 起算的口径，见 `subconscious/daypart.ts`）；
 * - `周`：该日所在周（**周一起算**）的周一日期键；
 * - `月`：该日所在月的 1 日日期键；
 * - `年`：该日所在年的 1 月 1 日日期键。
 *
 * 粗块的 `seg` 一律写成日期键（`YYYY-MM-DD`／`YYYY-MM-01`／`YYYY-01-01`）：
 * 与 `blockchain.ts` 的 `SEG_PATTERN`（只认日期键）同形，且同层级之间仍按字典序＝时间序比较。
 */
export declare function coarseSegOf(seg: string, level: MemoryBlockLevel): string;
/** `mergeBlocks` 的可选覆盖（自检与「按块清单合并」用；平常省略）。 */
export interface MergeOptions {
    /** 目标粗时段键（省略＝由源块里**最后一个**的粗键推；必须是日期键）。 */
    readonly seg?: string;
    /** 只合这几块（省略＝源层级里还没被合并过的全部块）。 */
    readonly blockIds?: readonly string[];
}
/** 一次合并的读数（逐项读数，不做判断）。 */
export interface MergeReading {
    /** 目标层级（`天/周/月/年`）。 */
    readonly level: MemoryBlockLevel;
    /** 源层级（`时段/天/周/月`）。 */
    readonly sourceLevel: MemoryBlockLevel;
    /** 目标粗时段键（日期键）。 */
    readonly seg: string;
    /** 参与合并的源块 id（顺序＝链序；新块的 `mergedFrom` 就是它）。 */
    readonly blockIds: readonly string[];
    /** 源条目数（＝新块条目数；合并不删不摘要）。 */
    readonly entryCount: number;
    /** 新块条目 `at` 是否升序（读数；永远 true，除非实现坏了）。 */
    readonly ordered: boolean;
    /** 新链（没合并时＝入参链的原样副本）。 */
    readonly chain: readonly MemoryBlock[];
    /** 新落下的块；没合（空组／已经合过）⇒ null。 */
    readonly block: MemoryBlock | null;
    /** 为什么没合：`''`＝合了；`empty`＝没有可合的源块；`already-merged`＝这一粗时段已经有块。 */
    readonly reason: '' | 'empty' | 'already-merged';
    /** 沿链下钻的读数：被新块吃掉的源块（人读对账用）。 */
    readonly sources: readonly MemoryBlock[];
}
/**
 * **把同层级块合并成新区块**（R16；纯函数，不改入参）。
 *
 * 1. 源块＝链上**紧邻更细一级**、且还没被任何块 `mergedFrom` 引用过的块（`options.blockIds` 可指定只合这几块）；
 * 2. 目标粗时段＝`options.seg`，省略则由源块里**最后一个**（链序最后）的粗键推；
 * 3. 同一粗时段里已经有一个该层级的块 ⇒ 不重复合（`reason:'already-merged'`，链原样返回）；
 * 4. 条目按 `at` 升序拼接（同刻保持链序／块内原序，稳定可复现），`text/tokens/ref/at` 逐字照抄；
 * 5. 用 `blockchain.ts:appendBlock` 追加到链尾（`prevHash` 接链尾、`id`/`hash` 由块体算），
 *    `mergedFrom` ＝源块 id；入参链的每个块原样不动。
 */
export declare function mergeBlocks(blocks: readonly MemoryBlock[], level: MemoryBlockLevel, options?: MergeOptions): MergeReading;
/**
 * **读取口径：同一时间段只取最粗一级**（R16 末句）。
 * 被任一块的 `mergedFrom` 引用过的块＝已经并进更粗的一级，读取时不再重复给。
 * 返回按链序的可见块（冻结副本；不改入参）。
 */
export declare function readableBlocksOf(blocks: readonly MemoryBlock[]): readonly MemoryBlock[];
