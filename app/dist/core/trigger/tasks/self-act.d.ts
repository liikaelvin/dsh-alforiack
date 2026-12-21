import type { TriggerTaskSpec } from '../types.js';
/** 本任务的 id（信号名／数据键／读数同名；旧名 `self-initiate` 已改名，见文件头）。 */
export declare const SELF_ACT_TASK_ID: "self-act";
export declare function createSelfActTask(params: Readonly<Record<string, number>>): TriggerTaskSpec;
