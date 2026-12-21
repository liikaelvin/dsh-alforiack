/**
 * adapters/charter-memory-tidy-wire-maintain.ts —— 维护章程（`memory.merge.periods` → `memory.chain.expire`）的能力实现与接线
 *
 * B2 原样：周期合并（补账在 `mergePreviousPeriods` 内部）＋ 期待链过期（R8）；不动任何口径。
 */
import type { CharterIo, CharterRequest, CharterResponse } from '../core/charter/index.js';
import type { MemoryMaintainCharterInput } from '../core/charter/memory-maintain.js';
import type { CharterWire, CharterWireOptions } from './charter-wire.js';
import type { MergeLevelSummary } from './merge-wire.js';
/** maintain 两个能力的注入项。 */
export interface MemoryMaintainHandlerOptions {
    readonly io?: CharterIo;
    readonly now?: () => number;
}
/** 周期合并读数（`merge-wire.ts:MergePreviousPeriodsReading` 的同形读数；只挑落盘的那几格）。 */
export interface MemoryMaintainMergeBody {
    readonly now: number;
    readonly merged: number;
    readonly levels: readonly MergeLevelSummary[];
}
/** **造两个 maintain 能力实现**（不注册；注册交给 `registerMemoryMaintainCapabilities`）。 */
export declare function createMemoryMaintainHandlers(options?: MemoryMaintainHandlerOptions): Readonly<Record<string, (request: CharterRequest) => CharterResponse>>;
/** 往一套 wire 里注册两个 maintain 能力（重名 ⇒ 抛）。 */
export declare function registerMemoryMaintainCapabilities(wire: CharterWire, options?: MemoryMaintainHandlerOptions): CharterWire;
/** 一份已经注册好「两个 maintain 能力」的 wire。 */
export interface MemoryMaintainWireOptions extends CharterWireOptions, MemoryMaintainHandlerOptions {
}
/** 组装 maintain：空能力表 ＋ 调度器 → 注册两能力 → 返回 wire。 */
export declare function createMemoryMaintainWire(options?: MemoryMaintainWireOptions): CharterWire;
/** 注册一本 `charter.memory-maintain` 实例。 */
export declare function registerMemoryMaintainCharter(wire: CharterWire, input: MemoryMaintainCharterInput): CharterWire;
