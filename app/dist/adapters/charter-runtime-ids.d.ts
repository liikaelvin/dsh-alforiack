/**
 * adapters/charter-runtime-ids.ts —— runId 的算法（写链内容哈希／一轮三条链的不撞号）与信号 → 活的翻译
 *
 * 本件只造 id、只翻译形状：不排队、不跑、不读台账（唯一读盘的是 `uniqueCharterRunIdOf` 要列 `runsDir`）。
 */
import type { CharterIo } from '../core/charter/index.js';
import type { CharterMemoryWriteSignal, CharterRuntime, CharterRuntimeJob, CharterRuntimeSignal, CharterSignalReading } from './charter-runtime-jobs.js';
/**
 * 〔B4〕把一条入口信号翻成队里的一件活（**runId 由内容算**：同一时刻同一批行 ⇒ 同一个 runId，
 * 于是「同一条信号被投两次」落到同一份台账上，由调度器／模块的幂等兜住，不会重复写）。
 */
export declare function memoryWriteRunIdOf(signal: CharterMemoryWriteSignal): string;
/**
 * 〔B5c．N-4〕**造一个不撞的 runId**：时刻 ＋ 台账里的最大序号 ＋（极端情况下的）随机后缀。
 *
 * 为什么不许用进程内计数器（review 记的 N-4）：`runSeq += 1` 一重启就从 1 重来，
 * 「同一秒里崩掉再起」⇒ 新的 `tr-<at>-1` 撞上盘上已经跑过的那一轮，台账／数据件被当续跑。
 * 这里只认三样东西：
 * - `atEpochSeconds`（时间）；
 * - `runsDir` 里 `<prefix>-<at>-<n>`（含 `-peg`／`-exp`／`-bel` 三条链）的**最大 n** ⇒ 下一个从 `n+1` 起；
 * - 还撞（比如另一个进程同时造）⇒ 末尾加随机十六进制，仍然不同。
 *
 * `prefix`／`atEpochSeconds` 都要能当目录名（`assertRunId` 同一套字符表）。
 */
export interface CharterRunIdSeed {
    /** 台账目录名的前缀（`tr`＝一轮三条链；`mt`＝维护章程）。 */
    readonly prefix: string;
    readonly atEpochSeconds: number;
    /** run 台账根目录（产品：`app/runtime/charter-runs`；自检：`_tmp/**`）。 */
    readonly runsDir: string;
    readonly io?: CharterIo;
    /** 还要额外避开的 id（调用方自己知道的占用；缺省空）。 */
    readonly taken?: readonly string[];
    /** 随机后缀的出处（自检注入确定性值；缺省 `Math.random`）。 */
    readonly random?: () => number;
}
/** 一轮三条链的 runId 后缀（与 `charter-memory-tidy-wire.ts:memoryTidyChainRunIdsOf` 同一份口径）。 */
export declare const TIDY_CHAIN_RUN_SUFFIXES: Readonly<{
    readonly peg: "-peg";
    readonly expectation: "-exp";
    readonly belief: "-bel";
}>;
export declare function uniqueCharterRunIdOf(seed: CharterRunIdSeed): string;
/** 信号 → 活（不排队、不跑：纯翻译）。 */
export declare function charterRuntimeJobOfSignal(signal: CharterRuntimeSignal): CharterRuntimeJob;
/**
 * 〔B4〕**入口信号 → 常驻 runtime 的队列**（`ui-api.ts` 在 charter 模式只调这一个：不写盘、不 await）。
 * 没装常驻 runtime ⇒ 抛并点名（不偷偷退回直跑写盘：那样就成了双路径）。
 */
export declare function enqueueCharterSignal(signal: CharterRuntimeSignal, runtime?: CharterRuntime | null): CharterSignalReading;
/** 从一条链的 runId 反推它属于哪一轮（不认识的后缀 ⇒ `null`）。 */
export declare function tidyRoundIdOfRunId(runId: string): string | null;
