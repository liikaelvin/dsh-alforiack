/**
 * `ui-api-memory-v2-emergence.ts` —— 〔memory-v2〕**出话之前的涌现＝再记忆**（R14／R15／R13）。
 */
import { type RecallEmergenceReading } from '../core/memory/recall-emergence.js';
/** 〔R14／R15／R13〕出话前那一段的入参。 */
export interface MemoryV2EmergenceWireInput {
    /** 她这一轮要回的那句话（用户这一轮说的话）。 */
    readonly queryText: string;
    /** 本轮时刻（epoch **秒**）。 */
    readonly at: number;
    /** 查询词元（tokenizer 的产物；缺省由本层用 `extractTokens` 现抽）。 */
    readonly tokens?: readonly string[];
    readonly topicStoreFile?: string;
    readonly indexFile?: string;
    readonly paramsFile?: string;
    readonly beliefStoreFile?: string;
    readonly chainFile?: string;
    readonly linkFile?: string;
    readonly emergenceParamsFile?: string;
    readonly log?: (line: string) => void;
}
/** 〔R14／R15／R13〕出话前那一段的读数。 */
export interface MemoryV2EmergenceWireReading {
    readonly emergence: RecallEmergenceReading;
    readonly rememberAgain: {
        readonly appended: boolean;
        readonly reason: string;
        readonly seg: string;
        readonly blockId: string | null;
        readonly packedRefs: readonly string[];
        readonly gaps: readonly string[];
    } | null;
    /** 记了一次被回忆的条目条数（R13：只记次数，不加分）。 */
    readonly recallHits: number;
    readonly linkFile: string;
    readonly indexWritten: boolean;
    readonly gaps: readonly string[];
}
/**
 * 〔B3〕**charter 路线的涌现 ＝ 再记忆**（`MEMORY_RUNTIME=v2|charter` 才走这里；legacy 走
 * `memoryV2EmergenceWireOf`，一个字不变）。
 *
 * 分工写死：
 * - **读侧全在 `core/memory/read-support.ts`**（`emergenceRecallOf`：投影 → 三定位 → 可见命中 →
 *   可再记忆命中 → `rememberAgainOf` 纯读数 → 该记哪些次数）；本函数不重算任何重合／遗忘判据；
 * - **写侧仍是同一套 adapter 写口**（`writeTopicStore`／`writeMemoryIndex`／`writeRecallLinkFile`；
 *   索引改动用 `index-store.ts:withChainRefOf`／`withRecallHitOf`）——写口只有一套，算法零重复；
 * - 落盘顺序与 legacy 那条逐字同序：先追加块与链引用（R15），再写链接账，最后记次数（R13）。
 *
 * 失败**不吞**：读不到参数件／块链坏 ⇒ 抛给调用方（`/turn` 里那圈 `try/catch` 记 `gap`，这一轮照旧出话）。
 */
export declare function applyCharterEmergenceRecallOf(input: {
    readonly queryText: string;
    readonly at: number;
    readonly log: (line: string) => void;
}): MemoryV2EmergenceWireReading;
export declare function memoryV2EmergenceWireOf(input: MemoryV2EmergenceWireInput): MemoryV2EmergenceWireReading;
