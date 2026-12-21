/**
 * core/memory/daypart-close-tidy-guards.ts —— 时段收尾整理件的**入参小校验**（fail／isRecord／时间与文本校验）。
 *
 * 与拆前逐字相同：缺注入／形状不对一律抛（不兜底），错误文案一字未改。
 */
import type { EventSentence } from './theme-of-event.js';
import type { PosTable } from './fact-check.js';
export declare function fail(message: string): never;
export declare const isRecord: (value: unknown) => value is Record<string, unknown>;
export declare function requireTime(value: unknown, where: string): number;
export declare function requirePositiveInt(value: unknown, where: string): number;
export declare function requireText(value: unknown, where: string): string;
export declare function requireSentences(value: unknown, where: string): readonly EventSentence[];
export declare function requirePosTable(value: PosTable | undefined): PosTable;
/** 时刻校验（epoch 秒；不合 ⇒ 抛并点名，不兜底）。 */
export declare function requireAtOf(value: unknown): number;
