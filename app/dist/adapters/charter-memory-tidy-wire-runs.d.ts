/**
 * adapters/charter-memory-tidy-wire-runs.ts —— 四条直跑入口（整理挂桩／期待／信念／维护）与 runId 生成
 *
 * 每条链一个 `run*Charter`：造 wire → 注册该链章程 → `scheduler.start` → 把产出封套的 body 读回来。
 * 步骤顺序、失败处理全部来自章程（本件不判断、不选路）。
 */
import type { CharterIo, RunOutcome } from '../core/charter/index.js';
import type { MemoryMaintainFiles } from '../core/charter/memory-maintain.js';
import type { MemoryBeliefFiles } from '../core/charter/memory-belief.js';
import type { MemoryExpectationFiles } from '../core/charter/memory-expectation.js';
import type { MemoryTidyFiles, MemoryTidyPegNode } from '../core/charter/memory-tidy.js';
import type { Llm } from '../ports/llm.js';
/** 一轮「整理挂桩」的读数（两步的产出封套 `body` 都读回来给读数用）。 */
export interface MemoryTidyRunReading {
    readonly runId: string;
    readonly outcome: RunOutcome;
    readonly files: MemoryTidyFiles;
    readonly seg: string;
    readonly atEpochSeconds: number;
    readonly plan: unknown;
    readonly peg: unknown;
}
/** 一轮「期待独立链」的读数。 */
export interface MemoryExpectationRunReading {
    readonly runId: string;
    readonly outcome: RunOutcome;
    readonly files: MemoryExpectationFiles;
    readonly seg: string;
    readonly atEpochSeconds: number;
    readonly body: unknown;
}
/** 一轮「信念汇总」的读数。 */
export interface MemoryBeliefRunReading {
    readonly runId: string;
    readonly outcome: RunOutcome;
    readonly files: MemoryBeliefFiles;
    readonly atEpochSeconds: number;
    readonly round: unknown;
    readonly settle: unknown;
}
/** 三条链共用的路径／时刻入参（缺省＝产品落点；自检一律显式指到 `_tmp/**`）。 */
export interface MemoryThreeChainsPaths {
    readonly seg: string;
    readonly atEpochSeconds: number;
    readonly deadlineEpochSeconds: number;
    readonly llm: Llm;
    readonly topicStoreFile?: string;
    readonly indexFile?: string;
    readonly chainFile?: string;
    readonly beliefStoreFile?: string;
    readonly paramsFile?: string;
    readonly readingsFile?: string;
}
/** 跑一条链的入参（期待链／信念链用：**没有 `pegs`**）。 */
export interface MemoryChainRunInput extends MemoryThreeChainsPaths {
    readonly runId?: string;
    readonly runsDir?: string;
    readonly io?: CharterIo;
    readonly now?: () => number;
    readonly log?: (message: string) => void;
}
/** `runMemoryTidyCharter` 的入参（整理挂桩要桩表；`pegs` 只进这一条链）。 */
export interface MemoryTidyRunInput extends MemoryChainRunInput {
    readonly pegs: readonly MemoryTidyPegNode[];
}
/** 一轮 maintain 的读数。 */
export interface MemoryMaintainRunReading {
    readonly runId: string;
    readonly outcome: RunOutcome;
    readonly files: MemoryMaintainFiles;
    readonly nowEpochSeconds: number;
    readonly merge: unknown;
    readonly expire: unknown;
}
/** `runMemoryMaintainCharter` 的入参（路径缺省＝产品落点；自检显式指到 `_tmp/**`）。 */
export interface MemoryMaintainRunInput {
    readonly nowEpochSeconds: number;
    readonly runId?: string;
    readonly runsDir?: string;
    readonly topicStoreFile?: string;
    readonly chainFile?: string;
    readonly paramsFile?: string;
    readonly io?: CharterIo;
    readonly now?: () => number;
    readonly log?: (message: string) => void;
}
/** 一轮三条链的读数（`runMemoryTidyThreeChains` 的返回值）。 */
export interface MemoryThreeChainsRunReading {
    readonly roundId: string;
    readonly seg: string;
    readonly atEpochSeconds: number;
    readonly runIds: {
        readonly peg: string;
        readonly expectation: string;
        readonly belief: string;
    };
    readonly peg: MemoryTidyRunReading;
    readonly expectation: MemoryExpectationRunReading;
    readonly belief: MemoryBeliefRunReading;
}
/** 造一个能当台账目录名的 run id（不用随机：同一进程内单调，便于读数对齐）。 */
export declare function memoryTidyRunIdOf(atEpochSeconds: number): string;
/** 造一个「一轮三条链」的 roundId（三条 run 各带自己的后缀，互不覆盖台账）。 */
export declare function memoryTidyRoundIdOf(atEpochSeconds: number): string;
/** 一轮三条链各自的 runId（写死后缀；runtime 与直跑路径用同一份口径）。 */
export declare function memoryTidyChainRunIdsOf(roundId: string): {
    readonly peg: string;
    readonly expectation: string;
    readonly belief: string;
};
/** 造一个能当台账目录名的 run id。 */
export declare function memoryMaintainRunIdOf(nowEpochSeconds: number): string;
/**
 * **跑一轮「整理挂桩」**（两步：`tidy.plan` → `peg.index`；legacy 路径一个字都不碰本函数）。
 * 步骤顺序、失败处理全部来自章程（`core/charter/memory-tidy.ts`），本函数不判断、不选路。
 */
export declare function runMemoryTidyCharter(input: MemoryTidyRunInput): Promise<MemoryTidyRunReading>;
/** **跑一轮「期待独立链」**（一步：`expectation.continue`；不读桩）。 */
export declare function runMemoryExpectationCharter(input: MemoryChainRunInput): Promise<MemoryExpectationRunReading>;
/** **跑一轮「信念汇总」**（两步：`belief.round` → `chain.settle`）。 */
export declare function runMemoryBeliefCharter(input: MemoryChainRunInput): Promise<MemoryBeliefRunReading>;
/**
 * **直跑一轮三条链**（没有常驻 runtime 时用；顺序＝挂桩 → 期待 → 信念，与 runtime 的依赖口径一致）：
 * - 挂桩（`charter.daypart-tidy`）与期待（`charter.memory-expectation`）**各自一本章程、各自一次 run**，
 *   它们互不读对方的产物（期待连索引都不读）；
 * - 信念（`charter.memory-belief`）**在两条都到终态之后**才跑：它继承挂桩／索引与期待链的无损事实，
 *   细节回源块原文／tokens／索引读数。
 */
export declare function runMemoryTidyThreeChains(input: MemoryTidyRunInput & {
    readonly roundId?: string;
}): Promise<MemoryThreeChainsRunReading>;
/**
 * **跑一轮 `charter.memory-maintain`**（两步顺序、失败处理全部来自章程）。
 */
export declare function runMemoryMaintainCharter(input: MemoryMaintainRunInput): Promise<MemoryMaintainRunReading>;
