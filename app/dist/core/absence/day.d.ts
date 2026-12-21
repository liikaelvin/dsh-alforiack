/** 一个缺勤日（`start`＝该日日切点，epoch 秒）。 */
export interface AbsentDay {
    readonly dayKey: string;
    readonly start: number;
}
/** 一条合并后的缺勤记录。 */
export interface AbsenceSpan {
    readonly id: string;
    readonly text: string;
    /** 首日切点（记录的 `when`）。 */
    readonly fromAt: number;
    /** 末日切点 ＋ 一天（记录的区间终点，半开）。 */
    readonly toAt: number;
    readonly from: string;
    readonly to: string;
    readonly days: number;
}
/** 记录的 id（1 天＝旧形，多天＝带天数；同一段重算逐位相同）。 */
export declare function absenceSpanIdOf(fromAt: number, days: number): string;
/**
 * 缺勤日清单 ⇒ 合并后的记录（输入须按 `start` 升序；相邻＝`start` 恰差一天）。
 * @throws 乱序／重复日／`daySeconds` 非正 ⇒ 抛（不猜、不排序掩盖调用方错）
 */
export declare function collapseAbsentDays(input: {
    readonly days: readonly AbsentDay[];
    readonly daySeconds: number;
}): readonly AbsenceSpan[];
