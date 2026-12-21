import { affectionWindowStatOf } from '../core/numeric/window-lines.js';
import type { WindowDimVerdict, WindowLineSet } from '../core/numeric/window-lines.js';
/** 四根线的接线读数（给了什么、缺什么、从哪个字段读的）。 */
export interface WindowLineWireReading {
    readonly set: WindowLineSet | null;
    readonly reason: string | null;
    readonly sources: {
        readonly commitment: number | null;
        readonly volatility: number | null;
        readonly recoverySpeed: number | null;
        readonly restingDims: number;
        readonly restingSource: 'initParams.resting' | 'character.emotionResting' | null;
        readonly commitmentPath: string;
    };
}
/**
 * **从断面算四根线**（`/turn` 的两处调用点共用这一份：`turn-feed` 的窗口步、`ui-api` 的窗口读数）。
 * @param snapshotRaw 原始断面（`readSnapshotRaw` 的产出；`null` ＝没有断面）
 */
export declare function windowLinesOfSnapshot(snapshotRaw: Record<string, unknown> | null): WindowLineWireReading;
/** 感情维区间（`compile/param-ranges.ts:PARAM_RANGE_BANDS`，逐维；缺行 ⇒ 该维不出现，不代拟）。 */
export declare function affectionBoundsOf(): Readonly<Record<string, readonly [number, number]>>;
/**
 * **窗口判定 ⇒ 逐感情维的「窗口统计值」**（§9.3 偏移量腿的输入；映射口径见
 * `core/numeric/window-lines.ts:affectionWindowStatOf` 的「团队构造映射（待裁定）」）。
 * @param verdicts 既有四量判出来的逐维两条件（`windowReadings.verdicts`）
 * @param affectionCurrent 断面 `character.affection`（她此刻的感情六维）
 */
export declare function affectionWindowStatOfSnapshot(verdicts: readonly WindowDimVerdict[] | null, affectionCurrent: Readonly<Record<string, number>> | null): {
    readonly stat: Readonly<Record<string, number>> | null;
    readonly reading: ReturnType<typeof affectionWindowStatOf> | null;
    readonly reason: string | null;
};
