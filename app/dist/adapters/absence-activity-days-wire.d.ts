import type { DayCut } from '../core/scheduler.js';
import { type ActivityDayLedger } from '../core/absence/activity-days.js';
/** 缺省落点（产品运行态；不进仓）。 */
export declare const ABSENCE_ACTIVITY_DAYS_FILE = "app/runtime/absence-activity-days.json";
/** 读结果：`exists:false` ⇒ 还没有账本（不是错）。 */
export interface ActivityDayLedgerRead {
    readonly ledger: ActivityDayLedger;
    readonly exists: boolean;
    readonly problems: readonly string[];
}
/** 读账本（缺文件 ⇒ 空账本；坏文件 ⇒ 空账本 ＋ problems，**不动盘**）。 */
export declare function readActivityDayLedger(file?: string): ActivityDayLedgerRead;
/** 写账本（原子：tmp → rename；空账本也照写，形状稳定）。 */
export declare function writeActivityDayLedger(ledger: ActivityDayLedger, file?: string): void;
/**
 * **记一次活动**（把一个事件时刻换算成日键，合并进账本）。
 * 严格版：读盘／写盘出错就抛（缺勤扫描侧接住后记进 gap，不静默当写成了）。
 * @returns 这次记的是哪一天
 */
export declare function recordActivityAt(input: {
    readonly at: number;
    readonly cut: DayCut;
    readonly file?: string;
}): {
    readonly dayKey: string;
    readonly written: boolean;
};
/**
 * **记一次活动（不打断调用方）**：给回合写盘这条路用 —— 账本写不进去不该让这一轮说话失败。
 * 失败只回 `{ ok:false, gap }`，由调用方按自己的方式留痕（回合回执里看得见）。
 */
export declare function recordActivityAtBestEffort(input: {
    readonly at: number;
    readonly cut: DayCut;
    readonly file?: string;
}): {
    readonly ok: boolean;
    readonly dayKey: string | null;
    readonly gap: string | null;
};
