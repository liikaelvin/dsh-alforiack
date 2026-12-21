import type { AxisWriteBack } from './creed-induction-wire.js';
/** 落盘结果：没写就带原因（`written:false` 时 `reason` 非空）。 */
export interface AxisWritebackWrite {
    readonly written: boolean;
    readonly path: string | null;
    readonly key: string | null;
    readonly chars: number | null;
    readonly verified: boolean;
    readonly source: string;
    readonly reason: string | null;
}
/**
 * **来路闸 ＋ 按值闸**：写回前先认来路（`ascension`／`core-swap` 在册；其余抛），
 * 再核「要写的这一份」确实是 `rebaseAxes` 的前态＋增量算出来的（不是别人顺手的改动）。
 * @throws 来路不在 `BASE_WRITE_SOURCES`／后态与前态差量与 `write.rebase` 不符 ⇒ 抛
 */
export declare function assertAxisWritebackSource(write: AxisWriteBack): void;
/**
 * **落盘**：把 13 轴当前值写进断面顶层**既有**的 `initParams.axisValues`（`writeInitParams`：原子写＋写后逐位回读）。
 *
 * - 缺 `initParams` 块 ⇒ `{written:false, reason}`（不建第二份存储、不拿初始值顶）；
 * - 写失败 ⇒ **抛**（让入口如实报错，不静默跳过）；
 * - 其余字段（`axes`／`personaAxes`／`resting`／`affectionBase`／`classId`／`at`）原样抄回去，不重算。
 */
export declare function writeAxesBack(snapshotPath: string, write: AxisWriteBack): AxisWritebackWrite;
/** **只读**：断面里 13 轴的当前值（缺 `initParams` 块／缺 `axisValues` 格 ⇒ `null`，不拿初始值冒充当前值）。 */
export declare function axisValuesOfSnapshot(snapshotPath: string): Readonly<Record<string, number>> | null;
