import type { DiaryEntry } from '../types/memory.js';
/** 产品日记落点（与 `diary-port.ts` 缺省同值）。 */
export declare const DIARY_READ_DIR = "app/runtime/diary";
/** 读一趟日记库（缺目录 ⇒ 空；坏文件 ⇒ 抛）。 */
export declare function readDiarySource(dir?: string): {
    readonly entries: readonly DiaryEntry[];
    readonly sealedDates: readonly string[];
};
