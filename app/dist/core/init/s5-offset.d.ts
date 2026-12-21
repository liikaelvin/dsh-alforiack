/** 滑块刻度（源＝任务口径「0–10 刻度」）；中线 5 ⇒ f＝`BAND_FRACTION.M`，故不可选。 */
export declare const SLIDER_MIN = 0;
export declare const SLIDER_MAX = 10;
export declare const SLIDER_MID = 5;
/** 一项的输入面（取 `s4-defaults.json` 的 `rows[]`；挂起格的 `low/high/value` 为 `null`）。 */
export interface S5Item {
    readonly index: number;
    readonly paramId: string;
    readonly band: string;
    readonly status: string;
    readonly low: number | null;
    readonly high: number | null;
    readonly value: number | null;
}
/** 有值项：**方向＋幅度**（幅度＝相对该类基准值之差，带符号）。 */
export interface S5OffsetValue {
    readonly index: number;
    readonly paramId: string;
    readonly kind: 'value';
    readonly fraction: number;
    readonly base: number;
    readonly value: number;
    readonly direction: 'high' | 'low' | 'none';
    readonly offset: number;
    readonly clamped: boolean;
}
/** 挂起项（`forced`／`OWNER-n`／无区间）：**不给偏移**，只透传原因。 */
export interface S5OffsetHeld {
    readonly index: number;
    readonly paramId: string;
    readonly kind: 'held';
    readonly status: string;
    readonly reason: string;
}
export type S5OffsetRow = S5OffsetValue | S5OffsetHeld;
/** 刻度 → 区间内位置 f。越界／非整数刻度／中线 ⇒ 抛错（不静默兜底）。 */
export declare function sliderFraction(position: number): number;
/** 单项：刻度 ⇒ 偏移量。基准值＝该项 `value`（S4 查表结果）；区间＝`low/high`。 */
export declare function offsetForItem(item: S5Item, position: number): S5OffsetRow;
/** 全类：同一刻度 ⇒ 每项一行（顺序同输入；纯函数，同输入必得同结果）。 */
export declare function offsetsForClass(items: readonly S5Item[], position: number): readonly S5OffsetRow[];
