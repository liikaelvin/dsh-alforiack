/**
 * adapters/charter-runtime-journal.ts —— 台账 `params.job` 的形状：内建章程的 kind／版本表、入账副本、从台账把活造回来
 *
 * 只做「活 ⇄ 台账 JSON」的翻译：入队写 `state.json` 用 `journalSpecOf`／`roundSpecOf`，
 * 断电续跑用 `charterRuntimeJobFromJournal`（带 `params.job`）／`resumeJobFromLedgerState`（直跑路径）。
 */
import type { CharterIo, RunState } from '../core/charter/index.js';
import type { CharterRuntimeJob, CharterRuntimeTidyRoundInput } from './charter-runtime-jobs.js';
/** 章程 id → 活的 kind（`custom` 不在内建表里 ⇒ `null`：它的版本随活落盘）。 */
declare const KIND_OF_CHARTER_ID: Readonly<Record<string, Exclude<CharterRuntimeJob['kind'], 'custom'>>>;
/** 认得的 `kind`（`custom` 是换件入口，不是内建章程）。 */
export declare const KNOWN_KINDS: readonly CharterRuntimeJob['kind'][];
/** 一件活用哪本内建章程（`custom` ⇒ 用它自己带的那本）。 */
export declare const charterIdOf: (job: CharterRuntimeJob) => string;
/**
 * 〔B6·YEL-6〕**章程 id → 代码里的当前版本**（续跑扫台账时用来认「旧版本台账」）。
 * 表里只放内建章程；`custom` 没有代码侧的版本可对（它的版本随 `job.charter` 一起落盘）。
 */
declare const CHARTER_VERSION_OF_ID: Readonly<Record<string, number>>;
/** 一件活用哪一本章程的版本号（`custom` ⇒ 它自带的那本；内建 ⇒ 章程模块导出的常量）。 */
export declare const charterVersionOf: (job: CharterRuntimeJob) => number;
export { KIND_OF_CHARTER_ID, CHARTER_VERSION_OF_ID };
/** `params.job` 的一份 JSON 副本（台账是 JSON 文件 ⇒ 只存可序列化的字段，不存函数／类）。 */
export declare function journalSpecOf(job: CharterRuntimeJob): Readonly<Record<string, unknown>>;
/** 一轮三条链入参的一份 JSON 副本（随三份台账各自落盘，续跑重建用）。 */
export declare function roundSpecOf(input: CharterRuntimeTidyRoundInput): Readonly<Record<string, unknown>>;
/**
 * 从台账 `params.job` 把那一件活重新造出来（**校验形状**：不对 ⇒ `null`，由调用方记 `resumeSkipped`）。
 * 只认 `KNOWN_KINDS`；只还原 JSON 里存过的字段（路径／时刻／行文本／悬挂桩／参数）。
 */
export declare function charterRuntimeJobFromJournal(raw: unknown): CharterRuntimeJob | null;
/**
 * 〔B6〕续跑时给「还要调模型的那几步」重发的单枪预算（秒）。
 * tidy 的 `deadlineEpochSeconds` 是原始请求那一刻的墙钟预算（`ui-api.ts` 里 `Date.now()/1000 + perCallSeconds`），
 * 台账 `params` 里没存（直跑只写 `{seg, atEpochSeconds}`）、计划件里也没有 ⇒ 追不回；
 * 续跑等于**此刻**重新发模型请求，所以按「单枪预算」的上限（`ui-api.ts` 的 `Math.min(120, …)`）给 120s——
 * 这不是业务默认值，只是给重发的模型请求一个超时上限，不决定任何章程步骤。
 */
export declare const RESUME_LLM_BUDGET_SECONDS = 120;
/**
 * 〔B6〕从**缺 `params.job` 的直跑台账**把活重建出来（认 tidy／expectation／belief／maintain 四本；其余 ⇒ `null`）。
 * B1 的写链走常驻 runtime 的 `enqueue`，台账里带 `params.job`，用不到这里；其余几本是 `ui-api.ts`
 * 直跑（`runMemoryTidyThreeChains`／`runMemoryMaintainCharter`）写下的台账，只写自己的那几格
 * （tidy＝`{seg, atEpochSeconds}`，expectation＝`{seg, atEpochSeconds}`，belief＝`{atEpochSeconds}`，
 * maintain＝`{nowEpochSeconds}`）。这里按章程从「台账参数 ＋ 计划件」把活找回来：
 * - maintain：`nowEpochSeconds` 就在 `state.params` 里，直接重建（落点用产品缺省，与直跑调用一致）；
 * - tidy：`seg`／`atEpochSeconds` 在 `state.params` 里，`pegs` 从计划件 `outputs/tidy.plan.json` 的 body 读回；
 * - expectation／belief：参数够了就能重建；要模型的截止时刻此刻重发（见 `RESUME_LLM_BUDGET_SECONDS`）。
 * 找不回（参数缺／计划件坏）⇒ 返回 `null`，由调用方记 `resumeSkipped`（点名，不静默清、不猜）。
 */
export declare function resumeJobFromLedgerState(name: string, state: RunState, runsDir: string, io: CharterIo, now: () => number): CharterRuntimeJob | null;
