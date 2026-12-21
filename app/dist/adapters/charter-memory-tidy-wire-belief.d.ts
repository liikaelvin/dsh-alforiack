/**
 * adapters/charter-memory-tidy-wire-belief.ts —— 信念汇总链（`memory.belief.round` → `memory.chain.settle`）的能力实现与接线
 *
 * 信念只继承挂桩／期待链的**无损事实**，细节回源块链与索引；结账只碰 `closed && settledAt===null` 的链。
 */
import type { MemoryBeliefCharterInput } from '../core/charter/memory-belief.js';
import type { CharterWire } from './charter-wire.js';
import type { CharterHandlerOf, MemoryTidyHandlerOptions, MemoryTidyWireOptions } from './charter-memory-tidy-wire-shared.js';
/** **造两个「信念汇总」能力实现**（`memory.belief.round`／`memory.chain.settle`）。 */
export declare function createMemoryBeliefHandlers(options?: MemoryTidyHandlerOptions): Readonly<Record<string, CharterHandlerOf>>;
/** 往一套 wire 里注册两个「信念汇总」能力。 */
export declare function registerMemoryBeliefCapabilities(wire: CharterWire, options?: MemoryTidyHandlerOptions): CharterWire;
/** 组装「信念汇总」的 wire。 */
export declare function createMemoryBeliefWire(options?: MemoryTidyWireOptions): CharterWire;
/** 注册一本 `charter.memory-belief` 实例。 */
export declare function registerMemoryBeliefCharter(wire: CharterWire, input: MemoryBeliefCharterInput): CharterWire;
