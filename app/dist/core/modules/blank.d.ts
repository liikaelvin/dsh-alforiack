import type { LifecycleParams } from '../hibernate.js';
import type { RegisteredModule } from '../main.js';
/** 本模块的片区名（＝模块 id）。 */
export declare const BLANK_MODULE_ID = "blank";
/** 片区数据 schema。 */
export declare const BLANK_STATE_SCHEMA = "blank/v1";
/** 两条通知的 `id`（**同值**由 `core/absence/blank-settle.ts:BLANK_SIGNALS` 给，本件不另写一份字面）。 */
export declare const BLANK_ON: readonly ["world.blank.begin", "world.blank.end"];
/**
 * 〔TASK-ABSENCE-DAY-COLLAPSE〕**零事件日扫描的回执**（写口给的；本件只搬，不解释）。
 * 判定是「整日历日零事件」，合并由 `core/absence/day.ts` 做；写口在 `adapters/absence-day-wire.ts`。
 */
export interface AbsenceScanReceipt {
    readonly judged: number;
    readonly absentDays: number;
    readonly spans: readonly {
        readonly id: string;
        readonly from: string;
        readonly to: string;
        readonly days: number;
        readonly landed: 'added' | 'exists';
    }[];
    readonly gaps: readonly string[];
}
/** 一次结算的读数（片区里那份；只搬 `settleBlank` 的产出与写口回执，不加工）。 */
export interface BlankSettlementReading {
    readonly fingerprint: string;
    readonly mode: '空窗';
    readonly from: number;
    readonly to: number;
    readonly seconds: number;
    readonly days: number;
    readonly thresholdDays: number;
    readonly notes: readonly string[];
    /** 这次结算窗口里判过的整天数 ／ 其中零事件的天数（扫描回执）。 */
    readonly judgedDays: number;
    readonly absentDays: number;
    /** 合并后写出的记录（写口回执原文）。 */
    readonly spans: AbsenceScanReceipt['spans'];
}
/** 片区数据（两条通知的攒法 ＋ 最近一次结算）。 */
export interface BlankPartitionData {
    readonly schema: typeof BLANK_STATE_SCHEMA;
    readonly pending: {
        readonly begin: number | null;
        readonly end: number | null;
    };
    readonly arrival: readonly string[];
    readonly received: number;
    readonly lastSettlement: BlankSettlementReading | null;
    readonly skipped: {
        readonly reason: string;
        readonly gaps: readonly string[];
    } | null;
}
/** 注入面。 */
export interface BlankModuleDeps {
    /** 生命周期参数（`core/hibernate.ts:loadLifecycleParams()` 的产出；`blankGapCoarsenDays`／`daySeconds` 在里面）。**必给**。 */
    readonly params: LifecycleParams;
    /** 写口：**零事件日扫描＋连续合并**（产品实现＝`adapters/blank-wire.ts` → `absence-day-wire.scanAbsenceDays`）。**必给**。 */
    readonly scanAbsence: (window: {
        readonly from: number;
        readonly to: number;
    }) => AbsenceScanReceipt;
}
/** 片区空态（没有历史）。 */
export declare const EMPTY_BLANK_DATA: BlankPartitionData;
/** 片区数据读回（坏形状 ⇒ 从空态起，不猜）。 */
export declare function readBlankData(raw: Readonly<Record<string, unknown>> | null): BlankPartitionData;
/**
 * **造空白结算模块**（登记进 main 的 `specs`：`on:['world.blank.begin','world.blank.end']`）。
 * @throws 缺 `params`／`recordDay`（建库当场抛，不带半套登记跑）
 */
export declare function createBlankModule(deps: BlankModuleDeps): RegisteredModule;
