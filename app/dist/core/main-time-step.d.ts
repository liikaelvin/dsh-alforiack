/**
 * core/main-time-step.ts —— `s14.time` 的时间步监听者（未注入端口时的 `unimplemented` 回执；不发明数值）。
 */
import type { TriggerModuleSpec } from './main-trigger-types.js';
export declare const TIME_STEP_MODULE_ID = "time-step";
/** 时间步**还缺**的入参（逐条点名；空＝本层已能真跑）。来源＝各自归属单，本层不替它们取值。
 *  〔H42·V4〕第一条（心跳档入参）在 `createWiredMain({ timeStep })` 注入端口时**已提供** ⇒ 那时的监听者是
 *  `heartbeat-beat` 模块（见 `core/modules/heartbeat-beat.ts`），本清单只用于**未注入**的回执。 */
export declare const TIME_STEP_MISSING_INPUTS: readonly ["心跳档一拍的能力：结算／开口／队列／交付／断面写口（归装配 `createWiredMain({ timeStep })` 注入；缺 ⇒ 本层只留回执，实现体见 core/modules/heartbeat-beat.ts）", "日历定时入参：dayCut／weekStartDay／calendar／debts／schedulerState（归 core/scheduler.ts:timer 的调用方）", "作业执行体：triggers.jobRunners 里的 settle／compress／diary（仓内只有类型、无实现体）"];
export declare function timeStepModule(): TriggerModuleSpec;
