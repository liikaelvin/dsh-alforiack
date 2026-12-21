/**
 * adapters/charter-memory-tidy-wire-readings.ts —— 给 `ui-api.ts:postTurnWork` 用的读数投影（只搬数、不重算）
 *
 * 每个字段都来自某条链某一步的**产出封套**（落过盘的因果）；形状与 legacy 分支逐项相同。
 */
import type { CharterIo } from '../core/charter/index.js';
import type { MemoryMaintainRunReading, MemoryThreeChainsRunReading } from './charter-memory-tidy-wire-runs.js';
import type { MergeLevelSummary } from './merge-wire.js';
/** `ui-api.ts:MemoryV2TidyWireReading` 的同形投影（错一个字段名就编不过：结构类型在编译期对账）。 */
export interface MemoryTidyReadingProjection {
    readonly seg: string;
    readonly blockId: string | null;
    readonly blockHash: string | null;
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
/**
 * 把一轮三条链的读数折成 `ui-api.ts` 原来那个形状（`memoryV2TidyWireOf` 的返回值同形）。
 * 只搬数、不重算：每个字段都来自某条链某一步的**产出封套**（落过盘的因果）。
 */
export declare function memoryTidyReadingOf(run: MemoryThreeChainsRunReading): MemoryTidyReadingProjection;
/**
 * 入队读数 → 页面形状（charter 模式且装常驻 runtime 时用）。
 * 三条链各自异步落盘，这一拍没有同步读数：只报「已入队哪三条 run」＋缺口，**不编 0 当结果**。
 */
export declare function memoryTidyEnqueuedReadingOf(input: {
    readonly seg: string;
    readonly runIds: {
        readonly peg: string;
        readonly expectation: string;
        readonly belief: string | null;
    };
}): MemoryTidyReadingProjection;
/** `ui-api.ts:mergePreviousPeriods` 读数（`MergePreviousPeriodsReading`）的同形投影。 */
export interface MemoryMaintainMergeProjection {
    readonly now: number;
    readonly merged: number;
    readonly levels: readonly MergeLevelSummary[];
}
/** 从一轮 maintain 的读数里取合并那一半（没跑成／读不出 ⇒ `null`，调用方按 legacy 的 `ran:false` 报）。 */
export declare function memoryMaintainMergeReadingOf(run: MemoryMaintainRunReading): MemoryMaintainMergeProjection | null;
/** 读一个 JSON 文件（自检与读数用；缺文件 ⇒ `null`，坏 JSON ⇒ 抛）。 */
export declare function readTidyJson(file: string, io?: CharterIo): unknown;
