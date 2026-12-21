/**
 * cli/ui-shell-readings.ts —— PC 端壳留档里的 **V1–V8 必答项 ＋ `readings` ＋ `confirmPage`**（自 `cli/ui-shell.ts` 按职责分出；纯函数）
 *
 * 拆分口径（`fix-lines`，400 行红线）：把「把每一步实跑的 HTTP 读数记进留档」这件事搬出来 ——
 * **V1–V8 逐条读数**、逐条 HTTP 读数表、确认页三件。壳只把**已经跑出来的响应对象**传进来。
 * 返回对象与拆分前**逐键相同**（键序也相同）。本文件**不取数、不发请求、不改任何状态**：只做对象组装。
 */
import type { RequiredItem } from './ui-shell-view.js';
/** 一条 HTTP 读数的**最小形状**（壳的 `get`／`post` 的返回）。 */
interface HttpReading {
    readonly status: number;
    readonly body: unknown;
}
/** V1–V8 ＋ `readings` ＋ `confirmPage` 所需的**全部**读数（都是壳实跑出来的响应）。 */
export interface ReadingsInput {
    readonly archiveWrite: HttpReading;
    readonly compiled: HttpReading;
    readonly self: HttpReading;
    readonly plugins: HttpReading;
    readonly stateRead: HttpReading;
    readonly confirmed: HttpReading;
    readonly restartAfterConfirm: HttpReading;
    readonly turn: HttpReading;
    /** 会话里记下的编译产物指纹（未编译时为 `null`）。 */
    readonly compileFingerprint: unknown;
}
/** `buildReadings` 还要**确认时刻**（会话里的秒；未确认 `null`）；`buildRequiredItems` 不看它。 */
export type ReadingsWithConfirm = ReadingsInput & {
    readonly confirmedAtEpochSeconds: number | null;
};
/** 取一层 `result`（＝改写前壳里的 `body()`；**同一个口径**）。 */
export declare const resultOf: (reading: HttpReading) => Record<string, unknown>;
/** **V1–V8 逐条读数**（确认页必须给足信息）＋ 在场条数。 */
export declare function buildRequiredItems(input: ReadingsInput): {
    readonly requiredItems: readonly RequiredItem[];
    readonly requiredPresent: number;
};
/** `readings`（逐条 HTTP 读数；**原样一行**）＋ `confirmPage`（确认页三件＋不可逆提示；**原样一行**）。 */
export declare function buildReadings(input: ReadingsWithConfirm): {
    readonly confirmPage: unknown;
    readonly readings: unknown;
};
export {};
