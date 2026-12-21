/**
 * adapters/charter-memory-tidy-wire-shared.ts —— 三条记忆链共用的落点常量、开关、参数解析与封套小件（只此一份）
 *
 * 本件只放「三条链都要用、且只有一份」的小件：产品落点字面量、新路径开关、参数形状校验、
 * 一步的幂等命中／封套读取、计划件（`tidy.plan` 写、`peg.index` 读）的形状。链各自的算法不在这里。
 */
import type { CharterIo, CharterRequest, CharterResponse } from '../core/charter/index.js';
import type { MemoryTidyPegNode } from '../core/charter/memory-tidy.js';
import type { Llm } from '../ports/llm.js';
import type { CharterWireOptions } from './charter-wire.js';
/** 产品落点（与既有写口同一份字面量；自检一律显式指到 `_tmp/**`）。 */
export declare const MEMORY_TIDY_TOPIC_STORE_FILE = "app/runtime/topic-store.json";
export declare const MEMORY_TIDY_INDEX_FILE = "app/runtime/memory-index.json";
export declare const MEMORY_TIDY_CHAIN_FILE = "app/runtime/expectation-chains.json";
export declare const MEMORY_TIDY_BELIEF_STORE_FILE = "app/runtime/beliefs.json";
export declare const MEMORY_TIDY_PARAMS_FILE = "app/data/belief-params.json";
export declare const MEMORY_TIDY_BELIEF_READINGS_FILE = "app/runtime/readings/beliefs.jsonl";
export declare const MEMORY_MAINTAIN_TOPIC_STORE_FILE = "app/runtime/topic-store.json";
export declare const MEMORY_MAINTAIN_CHAIN_FILE = "app/runtime/expectation-chains.json";
export declare const MEMORY_MAINTAIN_PARAMS_FILE = "app/data/belief-params.json";
/**
 * 新路径 flag 的两个字面量（与 B1 同一份口径，本件不新造开关）。
 * - `'v2'`：`charter-wire.ts:CHARTER_RUNTIME_FLAG` 定的值（B0 的唯一口径）；
 * - `'charter'`：派单原文 `MEMORY_RUNTIME=charter` 的字面量。
 * 两个都开新路径；**其余任何值（含不设／`legacy`／`1`／`on`）一律走 legacy**。
 */
export declare const MEMORY_TIDY_FLAG_VALUES: readonly string[];
/** 新路径开关（默认关；与 B1 的 `memoryWriteCharterEnabled` 同一份判据，只在这里复用一次）。 */
export declare function memoryTidyCharterEnabled(envTable?: Readonly<Record<string, string | undefined>>): boolean;
/** 统一抛法（`function` 声明：`never` 返回能让 TS 在 `if (!x) fail(...)` 之后正确收窄）。 */
declare function fail(message: string): never;
declare const isPlainObject: (value: unknown) => value is Record<string, unknown>;
declare const stringParam: (params: Readonly<Record<string, unknown>>, key: string) => string;
declare const numberParam: (params: Readonly<Record<string, unknown>>, key: string) => number;
declare const optionalStringParam: (params: Readonly<Record<string, unknown>>, key: string) => string | null;
export { isPlainObject, stringParam, numberParam, optionalStringParam, fail };
/** 一步的幂等命中：产出封套已在且 `(runId, stepId)` 对（坏文件当作没有 ⇒ 该重写）。 */
declare function envelopeHolds(file: string, request: CharterRequest, io: CharterIo): boolean;
/** 读一个封套的 `body`（读不出 ⇒ 抛；调用方按「输入坏了」处理）。 */
declare function bodyOf(file: string, io: CharterIo): unknown;
/** 计划件的形状（`tidy.plan` 写、`peg.index` 读；唯一一份）。 */
interface TidyPlanBody {
    readonly seg: string;
    readonly atEpochSeconds: number;
    readonly blockId: string | null;
    readonly blockHash: string | null;
    readonly pegs: readonly MemoryTidyPegNode[];
    readonly pegWrites: readonly {
        readonly ref: string;
        readonly peg: string;
    }[];
    readonly gaps: readonly string[];
    readonly facts: readonly {
        readonly ref: string;
        readonly at: number;
        readonly text: string;
    }[];
}
declare const stringsOf: (raw: unknown, where: string) => readonly string[];
/** 把计划件的 `body` 读成 `TidyPlanBody`（形状不合 ⇒ 抛并点名，不猜）。 */
declare function planBodyOf(file: string, io: CharterIo): TidyPlanBody;
export { envelopeHolds, bodyOf, stringsOf, planBodyOf };
export type { TidyPlanBody };
/** 一步的 handler 形状（同步或异步：两个要模型的步骤是异步）。 */
type CharterHandlerOf = (request: CharterRequest) => CharterResponse | Promise<CharterResponse>;
export type { CharterHandlerOf };
/** 三个要模型的链条共用的注入项：`io`／`now`／`llm` 可注入（自检要模拟断电、确定性时钟与模型）。 */
export interface MemoryTidyHandlerOptions {
    readonly io?: CharterIo;
    readonly now?: () => number;
    /** 模型端口（`expectation.continue`／`belief.round` 用；不注入 ⇒ 这两步回失败，不假装成功）。 */
    readonly llm?: Llm;
}
/** 一份已经注册好一组能力的 wire。 */
export interface MemoryTidyWireOptions extends CharterWireOptions, MemoryTidyHandlerOptions {
}
