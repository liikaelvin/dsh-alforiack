import { type DiaryDayCut } from './trigger-ledger.js';
/** 记忆库文件（与 `core/refresh-config.ts:REFRESH_CONFIG_FILE` 同一种相对路径口径；**只读**）。 */
export declare const DIARY_MEMORY_FILE = "app/runtime/memory.json";
/** 从记忆库两列（`entries[]`／`atoms[]`）读出的两个日期集（都是事实读出，不是判定）。 */
export interface DiaryMemoryDates {
    /** 有记忆的日键（任一时刻字段落在这一天）——**「昨天有记忆」的判据来源**。 */
    readonly memoryDates: readonly string[];
    /** `kind='diary'` 条目 `when` 落到的日键——**「已写过日记」**（台账过期也不丢锚点）。 */
    readonly writtenDates: readonly string[];
}
/** 记忆库行 → 两个日期集（纯函数；非对象行直接不理，不抛）。 */
export declare function scanMemoryRows(rows: readonly unknown[], dayCut: DiaryDayCut): DiaryMemoryDates;
/**
 * 从记忆库文件读两个日期集。**文件不存在 ⇒ 两集皆空**（＝还没有任何记忆，不是错）；
 * 文件在但读不了／不是对象／`entries`／`atoms` 都不是数组 ⇒ **抛**（不静默当空集）。
 */
export declare function scanMemoryFile(file: string, dayCut: DiaryDayCut): DiaryMemoryDates;
