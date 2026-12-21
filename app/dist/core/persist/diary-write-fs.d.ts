import type { DiaryWrites } from '../memory/diary-write.js';
/** 造这个实现体要什么：落点＋记忆库路径＋**日键→路径的判据**（`pathOf`，由 core 的 `diaryPath` 给）。 */
export interface FsDiaryWritesOptions {
    readonly diaryDir: string;
    readonly memoryFile: string;
    /** 日键→日记文件路径（判据在 `core/memory/diary-write.ts:diaryPath`，本件不另立一份）。 */
    readonly pathOf: (dir: string, dayKey: string) => string;
}
/**
 * **兼容实现体**：把 `DiaryWrites` 两口落成真盘（旧版 `.bak` 那一口已删——
 * 备份改走独立加密操作日志 `adapters/diary-vault.ts`，不再是同目录副本）。
 */
export declare function createFsDiaryWrites(options: FsDiaryWritesOptions): DiaryWrites;
