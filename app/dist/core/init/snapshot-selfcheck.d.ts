import type { MemoryLibraryReadIo } from './memory-library-io.js';
export interface SnapshotSelfcheckInput {
    readonly snapshotPath: string;
    readonly memoryPath: string;
}
/** 一条检查的结果：字段名 ＋ 读到的事实（报告与报错共用）。 */
export interface SelfcheckRow {
    readonly field: string;
    readonly detail: string;
}
/** 逐字段自检：全过 ⇒ 返回逐条读数；任一不过 ⇒ 抛（报错点名不过的字段与其实际内容）。
 *  〔deps-fix〕记忆库读口改为**显式注入**（`io.readMemoryLibrary`，产品实现＝`adapters/memory-store.ts`），
 *  本件不再 import 适配层；`memoryPath` 原文与读取时机不变（仍在同一行、同一顺序读一次）。 */
export declare function snapshotSelfcheck(input: SnapshotSelfcheckInput, io: MemoryLibraryReadIo): readonly SelfcheckRow[];
