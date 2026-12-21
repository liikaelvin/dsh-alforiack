/**
 * adapters/charter-runtime-gate.ts —— 〔B4〕legacy／charter 二选一硬闸 ＋ 进程级常驻 runtime 句柄
 *
 * `memoryRuntimeGateOf(env)` 返回 `'legacy'` 或 `'charter'`；`MEMORY_RUNTIME=v2|charter` 与
 * `MEMORY_RUNTIME_LEGACY=1` **同时开 ⇒ 抛**（双跑即错，不静默选一个）。本件不建 runtime、不读台账。
 */
import type { CharterRuntime } from './charter-runtime-jobs.js';
/**
 * 新路径 flag 的两个字面量（与 B1／B2 **同一份**判据，本件不新造开关）。
 * - `'v2'`：`charter-wire.ts:CHARTER_RUNTIME_FLAG`（B0 的口径）；
 * - `'charter'`：B1／B2／B3 派单原文的字面量。
 * 其余任何值（含不设／`legacy`／`1`／`on`）一律 legacy。B4 的 legacy 闸也读这一个函数。
 */
export declare const CHARTER_RUNTIME_FLAG_VALUES: readonly string[];
/** 新路径开关（默认关；转调 B1 的判据，避免第三份「哪些值算开」的规则）。 */
export declare function charterRuntimeEnabledNow(envTable?: Readonly<Record<string, string | undefined>>): boolean;
/**
 * 〔B4〕**legacy 的显式开关名**（为了让「二选一硬闸」有一个可测的「两边都开」入口）。
 * 只认 `'1'`；不设／其它值 ⇒ 没开。它只在 `memoryRuntimeGateOf` 里用：**与 `MEMORY_RUNTIME=v2|charter`
 * 同时开 ⇒ 抛**（禁止双跑）。产品不设它。
 */
export declare const MEMORY_RUNTIME_LEGACY_SWITCH = "MEMORY_RUNTIME_LEGACY";
/** 〔B4〕这一次进程该走哪条路（**只有两种**；没有「都走」）。 */
export type MemoryRuntimeMode = 'legacy' | 'charter';
/** 〔B4〕硬闸读数（只报事实；判断过不了就抛，不返回第三种模式）。 */
export interface MemoryRuntimeGateReading {
    readonly mode: MemoryRuntimeMode;
    /** `MEMORY_RUNTIME` 的原文（未设 ⇒ `null`）。 */
    readonly flag: string | null;
    /** `MEMORY_RUNTIME_LEGACY` 的原文（未设 ⇒ `null`）。 */
    readonly legacySwitch: string | null;
}
/**
 * 〔B4〕**legacy／charter 二选一硬闸**。
 * - 只认 B1／B2 那一份判据（`charterRuntimeEnabledNow`）算 charter 是否开；
 * - `MEMORY_RUNTIME_LEGACY=1` 与它**同时开 ⇒ 抛**（消息点名两个变量：禁止双跑，不静默选一边）；
 * - 其余一律 `'legacy'`（默认路径，行为逐字不变）。
 */
export declare function memoryRuntimeGateOf(envTable?: Readonly<Record<string, string | undefined>>): MemoryRuntimeGateReading;
/** 〔B4〕只要模式（过不了硬闸就抛；`serve.ts` 与自检都调这一个）。 */
export declare function memoryRuntimeModeNow(envTable?: Readonly<Record<string, string | undefined>>): MemoryRuntimeMode;
export declare function installCharterRuntime(runtime: CharterRuntime | null): void;
/** 读常驻句柄（没装 ⇒ `null`：脚本／自检直接调 `ui-api` 时就不装，走原路）。 */
export declare function residentCharterRuntime(): CharterRuntime | null;
