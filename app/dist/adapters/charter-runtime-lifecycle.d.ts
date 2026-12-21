/**
 * adapters/charter-runtime-lifecycle.ts —— 起停与入队：`start`／`stop`／`enqueue`／`enqueueTidyRound`／`registerCapability`
 *
 * 本件只编排：起泵与停机等在飞那一拍；入队即写台账（N-1）再进队列；一轮三条链拆三件活，信念等依赖账。
 */
import type { RuntimeState } from './charter-runtime-context.js';
import type { CharterRuntimeEnqueueReading, CharterRuntimeJob, CharterRuntimeStatus, CharterRuntimeTidyRoundInput } from './charter-runtime-jobs.js';
import type { CharterRuntimeTidyRoundReading } from './charter-runtime.js';
import type { CharterHandler } from '../core/charter/index.js';
import type { RunJobOf } from './charter-runtime-pump.js';
export declare function startOf(state: RuntimeState, runJob: RunJobOf): Promise<CharterRuntimeStatus>;
export declare function stopOf(state: RuntimeState): Promise<CharterRuntimeStatus>;
export declare function enqueueOf(state: RuntimeState, job: CharterRuntimeJob, runJob: RunJobOf): CharterRuntimeEnqueueReading;
/**
 * 〔B5b〕**打包完成后入队一轮三条链**：挂桩（`charter.daypart-tidy`）与期待（`charter.memory-expectation`）
 * **各自一件活、各自一本章程、各自一份台账**，顺序可换（`order`）；两条都**完成**后，
 * 由 `recordOutcome` 的记账**才**把信念（`charter.memory-belief`）入队。
 *
 * 信念活在这里就备好（`beliefJob`），但**不排队**：它只在依赖账清零时进队列。
 */
export declare function enqueueTidyRoundOf(state: RuntimeState, input: CharterRuntimeTidyRoundInput, runJob: RunJobOf): CharterRuntimeTidyRoundReading;
/** 〔B4〕换件：往常驻能力表里挂一个新能力（重名 ⇒ `registry.register` 抛，不静默覆盖）。 */
export declare function registerCapabilityOf(state: RuntimeState, name: string, handler: CharterHandler): void;
