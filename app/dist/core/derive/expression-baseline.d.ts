import { type ExpressionBaselineResult } from '../expression-derivation.js';
import type { PresetValue } from '../init/preset-gen.js';
/** 现算依赖：VAD 唤醒基线（`_meta.baseline.arousal_resting`）。缺省⇒读同一数据件；显式给⇒零读盘。 */
export interface ExpressionBaselineDeps {
    readonly vadRestingArousal?: number;
}
/**
 * **表达基线现算**：`presetValues`（预设 26 值）＋`resting`（情绪静息 9 维）⇒ 五标量＋句长区间＋gaps＋pending。
 * 缺驱动源（效价质量算不出／缺键）⇒ **抛**（`mass` 的 undetermined 在此转成抛错，不默认、不按 0 顶）。
 */
export declare function expressionBaselineFrom(presetValues: Readonly<Record<string, PresetValue>>, resting: Readonly<Record<string, number>>, deps?: ExpressionBaselineDeps): ExpressionBaselineResult;
