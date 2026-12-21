/**
 * core/memory/daypart-close-tidy-peg.ts —— **整理之后那两步的纯函数**：挂桩 ⇒ 索引写单（`pegIndexWritesOf`），
 * 本段块条目 ⇒ 段点材料（`segmentLineFactsOf`）。只看数据、不碰块、不判「是不是事件」。
 */
/**
 * 桩上一条 entry 的**最小形状**（`topic-store.ts:TidyPegEntry` 的只读投影；本件不 import 那个模块）。
 */
export interface PegEntryProjection {
    readonly segmentId: string;
    readonly sentences: readonly number[];
}
/** 一个桩的**最小形状**（`topic-store.ts:TidyPegNode` 的只读投影）。 */
export interface PegNodeProjection {
    readonly peg: string;
    readonly entries: readonly PegEntryProjection[];
}
/** 块条目的**最小形状**（`blockchain.ts:MemoryBlockEntry` 的只读投影）。 */
export interface BlockEntryProjection {
    readonly ref: string;
    readonly at: number;
    readonly text: string;
}
/** 一条「把 ref 挂到桩上」的写单（喂 `index-store.ts:withPegOf`）。 */
export interface PegIndexWrite {
    readonly ref: string;
    readonly peg: string;
}
/** `pegIndexWritesOf` 的读数（**对不上的照实报**，不猜）。 */
export interface PegIndexWriteReading {
    readonly writes: readonly PegIndexWrite[];
    /** 桩上的句序号在块里找不到对应 ref 的（逐条点名；不静默丢）。 */
    readonly gaps: readonly string[];
}
/**
 * **R3 挂桩 ⇒ 只写索引**：把整理落下的桩，按 `ref` 折成索引写单。
 *
 * 口径（`docs/memory-v2.md` §1／R3）：
 * - 整理给的是「桩 ＋ 段键 ＋ 句序号」（`topic-store.ts` 的 entry 形状）；
 * - 块里一条条目的 ref 是 `raw#<seg>#<序号>`（`pack.ts` 的取料，序号＝该段内按时刻升序的位置，1 起）；
 * - 于是「句序号 n」对应 ref `raw#<seg>#n`——**只在这个 ref 真在块里时**才算数：
 *   块里没有这个 ref（句序号越界／段对不上）⇒ 进 `gaps`，**不猜、不补**。
 * - 本函数**不碰块**（块只追加不可改）：出的是索引写单，块哈希因此一字不变。
 */
export declare function pegIndexWritesOf(input: {
    readonly seg: string;
    readonly pegs: readonly PegNodeProjection[];
    readonly blockEntries: readonly BlockEntryProjection[];
}): PegIndexWriteReading;
/**
 * **R6 期待段点材料**：本段的块条目 ⇒ 判段点要的 `{ref, at, text}` 列表（按 `at` 升序）。
 *
 * 只搬数据，不判「是不是事件」（那是整理者的事，见 `adapters/expectation-chain-wire.ts`）。
 * 空块 ⇒ 空数组（不编一行去凑）。
 */
export declare function segmentLineFactsOf(blockEntries: readonly BlockEntryProjection[]): readonly {
    readonly ref: string;
    readonly at: number;
    readonly text: string;
}[];
