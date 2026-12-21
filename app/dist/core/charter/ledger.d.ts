/**
 * core/charter/ledger.ts —— 〔B0〕**run 台账：`state.json` ＋ `steps.jsonl`（纯形状＋读写，路径可注入）**
 *
 * ## 出处
 * `docs/plan-memory-v2-mainline.md` §三.2：
 * - `charter-runs/<runId>/state.json`：这一轮跑到第几步、当前尝试、失败原因；
 * - `charter-runs/<runId>/steps.jsonl`：每成功一步追加一行（stepId、状态、产出文件、时间、尝试次数）；
 * - 重启时扫未完成的 run：从最后一条成功 step 的下一步接着跑。
 *
 * ## 三句话
 * 1. **只往后接**：`steps.jsonl` 一行一次尝试，永不改写、永不重排（改就重写整个文件了）。
 * 2. **`state.json` 是索引，`steps.jsonl` 是事实**：续跑位置**只**由最后一条 `ok` 行算出来，
 *    `state.json` 丢了也能续（读数里会标 `stateFromLedger`）。
 * 3. **路径全部注入**：`runsDir` 是参数，测试指 `_tmp/**`，产品指 `app/runtime/charter-runs`；
 *    本件不硬编码任何落点，也不取时钟（`at` 由调用方给）。
 *
 * ## 本件不做什么
 * 不判业务、不决定失败怎么办（那是章程的 `onError`，调度器只执行）、不重试。
 */
import type { CharterAtomicWrite, CharterIo } from './atomic.js';
/** 台账状态文件的版本（形状变化才动；与章程 `version` 无关）。 */
export declare const CHARTER_STATE_VERSION = 1;
/** `steps.jsonl` 行版本。 */
export declare const CHARTER_STEP_LINE_VERSION = 1;
/**
 * 一轮的状态（`state.json` 的全部内容）。
 * - `running`：这一轮还在走；
 * - `completed`：全部步骤 ok；
 * - `blocked`：某步失败停下（含**重试用尽**），等下一次 `run` 再试；
 * - `skipped-batch`：某步 `skip-batch` 跳过，整轮停下等下一批；
 * - `failed`：**契约破坏**（模块抛异常／回形状不对），不是业务失败。
 */
export type RunStatus = 'running' | 'completed' | 'blocked' | 'skipped-batch' | 'failed';
export interface RunState {
    readonly stateVersion: number;
    readonly runId: string;
    readonly charterId: string;
    readonly charterVersion: number;
    readonly params: Readonly<Record<string, unknown>>;
    readonly status: RunStatus;
    /** 当前（或最后）一步的 id；跑完 ⇒ `null`。 */
    readonly currentStepId: string | null;
    /** 当前步的下标（跑完 ＝ 步数）。 */
    readonly currentStepIndex: number;
    /** 当前步在本轮里已用掉的尝试次数（0 ＝ 还没发过请求）。 */
    readonly attempt: number;
    readonly lastErrorCode: string | null;
    readonly startedAt: number;
    readonly updatedAt: number;
}
/** 一行台账的状态：`ok` 成功／`failed` 用尽失败／`retry` 失败将重试／`skipped` 跳过等下一批。 */
export type StepLineStatus = 'ok' | 'failed' | 'retry' | 'skipped';
/** `steps.jsonl` 的一行（一次尝试）。 */
export interface StepLine {
    readonly lineVersion: number;
    readonly at: number;
    readonly runId: string;
    readonly stepId: string;
    readonly stepIndex: number;
    readonly attempt: number;
    readonly status: StepLineStatus;
    /** 这次尝试真正落盘的产出文件（`ok` 时非空）。 */
    readonly outputs: readonly string[];
    readonly errorCode: string | null;
}
/** 校验 `runId`（要拼路径，先挡住穿越与分隔符）。 */
export declare function assertRunId(runId: unknown): string;
/** 这一轮的台账目录（`<runsDir>/<runId>`）。 */
export declare function runDirOf(runsDir: string, runId: string): string;
export declare function stateFileOf(runDir: string): string;
export declare function stepsFileOf(runDir: string): string;
/** 造一份新状态（`start` 用；不读盘、不取时钟）。 */
export declare function newRunState(init: {
    readonly runId: string;
    readonly charterId: string;
    readonly charterVersion: number;
    readonly params: Readonly<Record<string, unknown>>;
    readonly at: number;
}): RunState;
/** 校验并冻住一份读到的状态（版本/字段不对 ⇒ 抛并点名文件）。 */
export declare function parseRunState(raw: unknown, source: string): RunState;
/** 读状态（缺文件 ⇒ `null`；坏文件 ⇒ 抛，不当空、不清空）。 */
export declare function readRunState(runDir: string, io?: CharterIo): RunState | null;
/** 原子写状态（`.tmp`→`rename`→回读逐字校验）。 */
export declare function writeRunState(runDir: string, state: RunState, io?: CharterIo): CharterAtomicWrite;
/** 追加一行台账（只往后接；写完 fsync）。 */
export declare function appendStepLine(runDir: string, line: StepLine, io?: CharterIo): StepLine;
/** 校验并冻住一行台账。 */
export declare function parseStepLine(raw: unknown, source: string): StepLine;
/** 读全部台账行（缺文件 ⇒ 空；坏行 ⇒ 抛并点行号，不跳过）。 */
export declare function readStepLines(runDir: string, io?: CharterIo): readonly StepLine[];
/** 续跑下标＝**最后一条 `ok` 行的下一步**（没有 `ok` ⇒ 0）。 */
export declare function resumeIndexOf(lines: readonly StepLine[]): number;
/** 某一步在本 run 里已经记过的尝试次数（`ok`／`failed`／`retry`／`skipped` 行都算一次尝试）。 */
export declare function attemptsOfStep(lines: readonly StepLine[], stepId: string): number;
/** 最后一条 `ok` 行的产出（`prev` 链的下钻起点；没有 ⇒ 空）。 */
export declare function lastOkOutputs(lines: readonly StepLine[]): readonly string[];
