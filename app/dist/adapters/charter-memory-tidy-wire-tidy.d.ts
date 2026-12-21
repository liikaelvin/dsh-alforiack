/**
 * adapters/charter-memory-tidy-wire-tidy.ts —— 整理挂桩链（`memory.tidy.plan` → `memory.peg.index`）的能力实现与接线
 *
 * 只做两件事：把块链＋桩表折成计划件，再把计划件里的桩写进索引 `pegs`。不产摘要、不判期待、不判信念。
 */
import type { MemoryTidyCharterInput } from '../core/charter/memory-tidy.js';
import type { CharterWire } from './charter-wire.js';
import type { CharterHandlerOf, MemoryTidyHandlerOptions, MemoryTidyWireOptions } from './charter-memory-tidy-wire-shared.js';
/**
 * **造两个「整理挂桩」能力实现**（不注册；注册交给 `registerMemoryTidyCapabilities`）。
 * 只有 `tidy.plan`（落计划件）与 `peg.index`（把指定条目挂到桩上）；
 * **不产摘要、不判期待、不判信念**（§11.1／§11.4 B5b）。
 */
export declare function createMemoryTidyHandlers(options?: MemoryTidyHandlerOptions): Readonly<Record<string, CharterHandlerOf>>;
/** 往一套 wire 里注册两个「整理挂桩」能力（重名 ⇒ 抛：不静默覆盖）。 */
export declare function registerMemoryTidyCapabilities(wire: CharterWire, options?: MemoryTidyHandlerOptions): CharterWire;
/** 组装一条链的 wire：空能力表 ＋ 调度器 → 注册该链的能力（章程按 run 注册）。 */
export declare function createMemoryTidyWire(options?: MemoryTidyWireOptions): CharterWire;
/** 注册一本 `charter.daypart-tidy` 实例（同一 wire 只注册一次；换 run 就换一套 wire）。 */
export declare function registerMemoryTidyCharter(wire: CharterWire, input: MemoryTidyCharterInput): CharterWire;
