import type { ServiceRoute } from './local-service.js';
import { type RequestDispatcher } from '../core/request-dispatch.js';
import type { ClockSource } from '../ports/clock.js';
export interface RequestRouteInput {
    readonly clock: ClockSource;
    /** 断面落点（`state` 命名空间的读取器用它）。 */
    readonly snapshotPath?: string;
    /** 片区根（缺省＝`MAIN_CACHE_ROOT`）。 */
    readonly cacheRoot?: string;
    /** 审计 sink（缺省写 stderr 一行；**不落盘、不带 payload**）。 */
    readonly audit?: (line: string) => void;
}
/** 造一个请求调度器（同一实例内串行；产品里每次 `buildAllRoutes` 建一个）。 */
export declare function createProductRequestDispatcher(input: RequestRouteInput): RequestDispatcher;
/** `POST /request`：请求面唯一入口（语义见 `core/request-protocol.ts`）。 */
export declare function buildRequestRoutes(input: RequestRouteInput): readonly ServiceRoute[];
/**
 * 〔R4／P1〕**提示词渲染实际读取的版本**：记忆库、断面（情绪/情感）、信念库。
 * 只列渲染真读的三份（别的库不在这里等）。
 */
export declare const PROMPT_RENDER_WAIT_KEYS: readonly ["file:memory.json", "file:snapshot.json", "file:beliefs.json"];
/**
 * 这一轮真正要等的键：信念库**不存在**时渲染不读它（懒建）⇒ 不列进去等（否则永远等不到）。
 * 其余两份是渲染必读，恒列。
 */
export declare function promptRenderWaitKeysOf(options: {
    readonly hasBeliefs: boolean;
}): readonly string[];
/** 守卫：等待集合必须覆盖 P1 的三份（只等 memory 的历史写法 ⇒ 当场抛；给自检当负控尺）。 */
export declare function assertPromptWaitKeys(keys: readonly string[]): void;
/** 〔P1/P2〕提示词渲染前的等待：等这三份对齐到 deadline；到点没对齐 ⇒ `ok:false`（调用方必须可见失败）。 */
export declare function waitForPromptRender(dispatcher: RequestDispatcher, deadlineEpochSeconds: number, options: {
    readonly hasBeliefs: boolean;
}): Promise<{
    readonly ok: boolean;
    readonly unmet: readonly string[];
    readonly keys: readonly string[];
}>;
/** 依赖版本对齐的等待口（给「提示词渲染等情绪/情感/记忆/信念落盘」这类内部步骤用）。 */
export declare function waitForRequestVersions(dispatcher: RequestDispatcher, keys: readonly string[], deadlineEpochSeconds: number): Promise<{
    readonly ok: boolean;
    readonly unmet: readonly string[];
}>;
/** 版本源里的一个常用键：片区文件（`app/runtime/cache/<owner>.json`）。 */
export declare const cacheVersionKeyOf: (owner: string) => string;
/** 运行期文件键（相对运行期根）。 */
export declare const fileVersionKeyOf: (relativePath: string) => string;
