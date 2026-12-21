/**
 * `ui-api-memory-v2-tidy.ts` —— 〔memory-v2〕**整理之后那一段**（R3 挂桩／R6 期待段点／R4–R5 信念／R7 结账）。
 */
import type { Llm } from '../ports/llm.js';
import type { Timestamp } from '../types/time.js';
/** 整理出来的一个桩（`topic-store.ts:TidyPegNode` 的只读投影）。 */
export interface MemoryV2PegNode {
    readonly peg: string;
    readonly topic: string;
    readonly entries: readonly {
        readonly segmentId: string;
        readonly sentences: readonly number[];
    }[];
}
/** 〔R3／R4／R6／R7〕「整理成功之后」那一段的入参。 */
export interface MemoryV2TidyWireInput {
    /** 本段时段键（`YYYY-MM-DD#时段`；块 `seg` 与桩 `entries[].segmentId` 是同一个键）。 */
    readonly seg: string;
    /** 本段时刻（epoch **秒**；只作写盘临时名与段点／信念的时刻，不读系统钟）。 */
    readonly at: number;
    readonly llm: Llm;
    readonly deadline: Timestamp;
    /** 本段整理出来的桩。 */
    readonly pegs: readonly MemoryV2PegNode[];
    readonly topicStoreFile?: string;
    readonly indexFile?: string;
    readonly paramsFile?: string;
    readonly beliefStoreFile?: string;
    readonly readingsFile?: string;
    readonly chainFile?: string;
    readonly log?: (line: string) => void;
}
/** 〔R3／R4／R6／R7〕那一段的读数（逐项读数，不概括）。 */
export interface MemoryV2TidyWireReading {
    readonly seg: string;
    readonly blockId: string | null;
    readonly blockHash: string | null;
    /** 落进索引的挂桩写单条数。 */
    readonly pegWrites: number;
    readonly indexWritten: boolean;
    readonly chains: {
        readonly topics: readonly string[];
        readonly points: number;
        readonly closed: readonly string[];
        readonly expired: readonly string[];
        readonly gaps: readonly string[];
    };
    readonly belief: {
        readonly calls: number;
        readonly created: readonly string[];
        readonly replaced: readonly string[];
        readonly kept: readonly string[];
        readonly settleChainIds: readonly string[];
        readonly errors: readonly string[];
    } | null;
    readonly settled: readonly string[];
    readonly gaps: readonly string[];
}
/** 缺省落点（与各 wire 的数据件同一份；本层不另立路径）。 */
export declare const MEMORY_V2_INDEX_FILE = "app/runtime/memory-index.json";
export declare const MEMORY_V2_LINK_FILE = "app/runtime/recall-links.json";
export declare const MEMORY_V2_EMERGENCE_PARAMS = "app/data/recall-emergence.json";
export declare const MEMORY_V2_BELIEF_PARAMS = "app/data/belief-params.json";
export declare const MEMORY_V2_BELIEF_FILE = "app/runtime/beliefs.json";
export declare function memoryV2TidyWireOf(input: MemoryV2TidyWireInput): Promise<MemoryV2TidyWireReading>;
