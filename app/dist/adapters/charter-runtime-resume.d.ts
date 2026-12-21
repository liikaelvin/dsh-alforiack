/**
 * adapters/charter-runtime-resume.ts —— 〔B4／B5e〕断电续跑：扫 `runsDir` 捞 `running` 台账、补缺的前置台账、按依赖账排队
 *
 * 只做「读台账 → 造回活 → 排队」：不跑活（跑在 `runJob`）、不写数据件（只补写台账）。
 */
import type { RuntimeState } from './charter-runtime-context.js';
/**
 * 〔B4／B6〕**扫台账捞未完成的 run**（断电续跑）：捞 `state.status === 'running'` 的——
 * 带 `params.job` 的按 `params.job` 重建（B1 写链）；缺 `params.job` 的（tidy／maintain 直跑路径）
 * 按章程从 `state.params` ＋ 计划件重建（`resumeJobFromLedgerState`）。
 * 已经在队列里／正在飞的跳过（不重复排）；重建不出来／`job.runId` 与目录名对不上 ⇒ 记 `resumeSkipped`（不静默清）。
 * `blocked`／`skipped-batch` 一律不动：那要等显式 `run`，本件不发明策略。
 */
export declare function resumeFromJournalOf(state: RuntimeState): {
    readonly queued: readonly string[];
    readonly skipped: readonly string[];
};
