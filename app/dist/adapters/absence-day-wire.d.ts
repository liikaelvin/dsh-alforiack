import type { DayCut } from '../core/scheduler.js';
import { type AbsenceSpan } from '../core/absence/day.js';
/** 扫描配置（全部有产品缺省；测试可换落点）。 */
export interface AbsenceScanConfig {
    readonly turnsDir?: string;
    readonly chatLogFile?: string;
    readonly memoryFile?: string;
    /** 活动日账本（只增不删的抗清理摘要；缺省＝`app/runtime/absence-activity-days.json`）。 */
    readonly activityDaysFile?: string;
    /** 日切点（数据件 `refresh-config.json:dayCut`；缺省读它）。 */
    readonly cut?: DayCut;
}
/** 一次扫描的读数（机读；写不进去只进 gaps，不抛穿这一拍）。 */
export interface AbsenceScanReading {
    readonly from: string;
    readonly to: string;
    /** 判过的整天数（不含今天）。 */
    readonly judged: number;
    /** 其中零事件的天数。 */
    readonly absentDays: number;
    /** 合并后写出的记录（含已存在 ⇒ `landed:'exists'`）。 */
    readonly spans: readonly {
        readonly id: string;
        readonly from: string;
        readonly to: string;
        readonly days: number;
        readonly landed: 'added' | 'exists';
    }[];
    readonly gaps: readonly string[];
}
/** 读事件时刻（三处来源；读不到只记 gap，不猜）。 */
export declare function readActivityTimes(config?: AbsenceScanConfig): {
    readonly times: readonly number[];
    readonly gaps: readonly string[];
};
/** 已覆盖的缺勤区间（`[start, end)`，epoch 秒）：来自既有缺勤记录（含旧逐天形）。 */
export declare function readAbsenceCoverage(config?: AbsenceScanConfig): readonly {
    readonly start: number;
    readonly end: number;
}[];
/** 写一条合并记录（走既有 `writeMemoryEntries`；幂等：同 id 已在 ⇒ `exists`，不改盘）。 */
export declare function appendAbsenceSpan(span: AbsenceSpan, memoryFile?: string): {
    readonly id: string;
    readonly landed: 'added' | 'exists';
};
/** 缺省日切点（数据件 `app/data/refresh-config.json:dayCut`；缺／坏 ⇒ 抛，不猜）。 */
export declare function dayCutFromFile(file?: string): DayCut;
/**
 * **记一次回合活动**（给写盘那条路用）：把这一轮的时刻记进活动日账本。
 * 账本写不进去**不许**让这一轮说话失败 ⇒ 只回 `{ ok, gap }`，由调用方把 gap 留在自己的回执里。
 * 日切点按数据件现读（与缺勤扫描同一份 `refresh-config.json`，不另发明边界）。
 */
export declare function noteTurnActivity(at: number): {
    readonly ok: boolean;
    readonly dayKey: string | null;
    readonly gap: string | null;
};
/**
 * **扫描并补齐缺勤记录**（幂等：已覆盖的日跳过；同一段重算同 id）。
 * 判定窗口＝[最早事件日 + 1, 昨天]（首日不判：角色/软件可能尚未开始；今天不判：还没过完）。
 * 「事件日」＝三处来源读到的事件 **并上** 活动日账本里的日子（账本抗清理，见文件头）。
 */
export declare function scanAbsenceDays(input?: {
    readonly now: number;
    readonly config?: AbsenceScanConfig;
}): AbsenceScanReading;
