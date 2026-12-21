/**
 * adapters/charter-memory-tidy-wire-expectation.ts —— 期待独立链（`memory.expectation.continue`）的能力实现与接线
 *
 * 只读块原文（本段＋回源原文库）判续接／闭合／新事件；不读索引、不读桩、不读摘要（params 里也没有这些格）。
 */
import type { MemoryExpectationCharterInput } from '../core/charter/memory-expectation.js';
import type { CharterWire } from './charter-wire.js';
import type { CharterHandlerOf, MemoryTidyHandlerOptions, MemoryTidyWireOptions } from './charter-memory-tidy-wire-shared.js';
/**
 * **造一个「期待独立链」能力实现**（`memory.expectation.continue`）。
 *
 * 固定顺序：读块原文（本段 ＋ 回源原文库）→ R8 过期 → B5a 判续接／闭合／新事件 → 落链 → 封套。
 * **不读索引、不读桩、不读摘要**：`params` 里没有 `indexFile`／`pegs`（章程那一侧也没有）。
 */
export declare function createMemoryExpectationHandlers(options?: MemoryTidyHandlerOptions): Readonly<Record<string, CharterHandlerOf>>;
/** 往一套 wire 里注册「期待独立链」能力。 */
export declare function registerMemoryExpectationCapabilities(wire: CharterWire, options?: MemoryTidyHandlerOptions): CharterWire;
/** 组装「期待独立链」的 wire。 */
export declare function createMemoryExpectationWire(options?: MemoryTidyWireOptions): CharterWire;
/** 注册一本 `charter.memory-expectation` 实例。 */
export declare function registerMemoryExpectationCharter(wire: CharterWire, input: MemoryExpectationCharterInput): CharterWire;
