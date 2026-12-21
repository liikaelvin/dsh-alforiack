import type { MemoryLibraryIo } from './memory-library-io.js';
/** 一次落产品记忆库的读数（给报告与入口当证据）。 */
export interface InitProductMemory {
    /** 产品读口（`app/runtime/memory.json` 或调用方显式给的路径）。 */
    readonly path: string;
    /** 初始化那份的来源文件（`memory-library.json`）。 */
    readonly libraryPath: string;
    /** 产品读口**本来就在** ⇒ `true`，本次一个字节未写。 */
    readonly existed: boolean;
    /** 来源库的条目数（`null`＝来源库不存在）。 */
    readonly sourceEntries: number | null;
    /** 本次合并写的读数（已存在 ⇒ 两者皆 `null`）。 */
    readonly added: number | null;
    readonly merged: number | null;
}
/**
 * 把初始化那份记忆库搬进产品读口（**已存在 ⇒ 不写**）。
 * 来源库不存在 ⇒ 抛（`character.memory.count` 与 `memory.json` 都失去依据，不空档）。
 *
 * 〔deps-fix〕读／写盘改为**显式注入**（`io.readMemoryLibrary`／`io.writeMemoryEntries`，产品实现＝
 * `adapters/memory-store.ts` 的同名出口，由装配点 `adapters/ui-api.ts` 传）；本件不再 import 适配层。
 * 调用时序不变：`read` 一次 → `existsSync` 判在不在 → 不在才 `write` 一次。
 */
export declare function ensureInitProductMemory(input: {
    readonly snapshotPath: string;
    readonly productMemoryFile?: string;
    /** 这一拍的时刻（入口那只钟给；本件不读钟）。 */
    readonly atSeconds: number;
}, io: MemoryLibraryIo): InitProductMemory;
