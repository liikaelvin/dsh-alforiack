/**
 * adapters/charter-runtime-ledger.ts —— 台账与读数：入队即写台账、失败点名、状态读数、跑完记账（依赖账）
 *
 * 本件只动台账／内存读数：不跑活、不从台账续跑（续跑见 `charter-runtime-resume.ts`）。
 */
import type { RunOutcome } from '../core/charter/index.js';
import type { MemoryMaintainCharterInput } from '../core/charter/memory-maintain.js';
import type { MemoryBeliefCharterInput } from '../core/charter/memory-belief.js';
import type { MemoryExpectationCharterInput } from '../core/charter/memory-expectation.js';
import type { MemoryTidyCharterInput } from '../core/charter/memory-tidy.js';
import type { MemoryWriteCharterInput } from '../core/charter/memory-write.js';
import type { RuntimeState } from './charter-runtime-context.js';
import type { CharterRoundBlockReading, CharterRuntimeBeliefJob, CharterRuntimeExpectationJob, CharterRuntimeJob, CharterRuntimeMaintainJob, CharterRuntimeOutcome, CharterRuntimeStatus, CharterRuntimeTidyJob, CharterRuntimeTidyRoundInput, CharterRuntimeWriteJob } from './charter-runtime-jobs.js';
/** 常驻能力表里**现取**的能力名（换件新挂的能力这就能看见，不另存一份会发霉的快照）。 */
export declare function capabilitiesOf(state: RuntimeState): readonly string[];
/**
 * 一件活 → 那本内建章程的实例入参（**唯一出处**：`runJob` 与「入队即写台账」都用这几个，
 * 免得台账里的 `params` 与实际起跑用的入参分成两份写法、日后各走各的）。
 */
declare const inputOfMemoryWrite: (state: RuntimeState, job: CharterRuntimeWriteJob) => MemoryWriteCharterInput;
declare const inputOfTidy: (state: RuntimeState, job: CharterRuntimeTidyJob) => MemoryTidyCharterInput;
declare const inputOfExpectation: (state: RuntimeState, job: CharterRuntimeExpectationJob) => MemoryExpectationCharterInput;
declare const inputOfBelief: (state: RuntimeState, job: CharterRuntimeBeliefJob) => MemoryBeliefCharterInput;
declare const inputOfMaintain: (state: RuntimeState, job: CharterRuntimeMaintainJob) => MemoryMaintainCharterInput;
export { inputOfMemoryWrite, inputOfTidy, inputOfExpectation, inputOfBelief, inputOfMaintain };
/** 一轮三条链的 runId 与三件活（`enqueueTidyRound` 与续跑重建共用这一份口径）。 */
export declare function tidyRoundJobsOf(state: RuntimeState, input: CharterRuntimeTidyRoundInput): {
    readonly runIds: {
        readonly peg: string;
        readonly expectation: string;
        readonly belief: string;
    };
    readonly peg: CharterRuntimeTidyJob;
    readonly expectation: CharterRuntimeExpectationJob;
    readonly belief: CharterRuntimeBeliefJob;
};
/** 台账 `params` 里**章程自己那几格**（与改前逐字相同；`params.job` 由 `journaledParamsOf` 另加）。 */
export declare function charterParamsOf(state: RuntimeState, job: CharterRuntimeJob): Readonly<Record<string, unknown>>;
/** 台账 `params` ＝ 章程那几格 ＋ **这件活的 JSON 副本**（〔B4〕续跑凭 `params.job` 把活重新造出来）。 */
export declare function journaledParamsOf(state: RuntimeState, job: CharterRuntimeJob): Readonly<Record<string, unknown>>;
/**
 * 〔B5c．N-1〕**入队即写台账**：把这件活先落成一份 `state.json`（`status:'running'`、`currentStepIndex:0`、
 * `params.job`），再让它进队列。这样「已入队、还没起跑」这段被断电／停服切断时，重启能按台账捞回来。
 *
 * 已经有台账（真跑过／上次断点）⇒ **不覆盖**：续跑位置仍由最后一条 `ok` 行算，绝不用「待跑」状态盖掉进度。
 */
export declare function journalPendingJob(state: RuntimeState, job: CharterRuntimeJob, extraParams?: Readonly<Record<string, unknown>>): void;
/**
 * 〔B5c．N-1〕一件活**一步都没起跑**就失败（章程拒收／未知能力／写盘失败）⇒ 把那份「入队即写」的台账
 * 从 `running` 改成 `failed` 并点名原因。为什么不留着 `running`：那会让重启后的续跑无限重排一件
 * 根本跑不起来的活，把真问题藏起来（点名、不猜重试、不无限重排）。
 * 已经跑过一步（`currentStepId` 非空／下标非 0）⇒ **不动**：进度归调度器，本件不覆盖。
 */
export declare function markNotStartedFailed(state: RuntimeState, job: CharterRuntimeJob, detail: string): void;
export declare function statusOf(state: RuntimeState): CharterRuntimeStatus;
/**
 * 〔B6·YEL-1／YEL-6〕**为什么没跑信念／没续跑**的点名表（`runId:状态` 去重，只留事实与原因）。
 * 不加判断、不重试：这里记下来的每一条都在告诉人「哪一份台账没完成、欠账还留着」。
 */
export declare function noteRoundBlock(state: RuntimeState, reading: CharterRoundBlockReading): void;
export declare function recordOutcome(state: RuntimeState, outcome: CharterRuntimeOutcome): void;
export declare function outcomeOf(kind: CharterRuntimeJob['kind'], runId: string, outcome: RunOutcome): CharterRuntimeOutcome;
