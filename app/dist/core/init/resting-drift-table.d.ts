import { type DriftTable } from '../resting-drift.js';
/** 数据件缺省路径（**相对工作区根**；同 `growth.ts:GROWTH_PARAMS_FILE` 的体例，cwd 由调用方保证）。 */
export declare const RESTING_DRIFT_FILE = "app/data/resting-drift.json";
/** 读静息成长染色表（缺文件／坏 JSON／形状不符 ⇒ 抛并点名；**不补默认值、不返回空表**）。 */
export declare function loadRestingDriftTable(file?: string): DriftTable;
