/**
 * adapters/charter-runtime-pump.ts —— 队列泵：一件一件跑（不并发）、跑空即停、幂等起泵、等跑空
 *
 * 泵只从内存队列取活，交给 `runJob`（实现留在汇总出口：它要造调度器）；本件不造调度器、不读台账。
 */
import type { RuntimeState } from './charter-runtime-context.js';
import type { CharterRuntimeJob, CharterRuntimeOutcome } from './charter-runtime-jobs.js';
/** 跑一件活（实现见 `charter-runtime.ts:runJobOf`；泵只负责按顺序等它）。 */
export type RunJobOf = (state: RuntimeState, job: CharterRuntimeJob) => Promise<void>;
export declare function resolveIdleOf(state: RuntimeState): void;
export declare function ensurePumpOf(state: RuntimeState, runJob: RunJobOf): void;
export declare function whenIdleOf(state: RuntimeState): Promise<readonly CharterRuntimeOutcome[]>;
