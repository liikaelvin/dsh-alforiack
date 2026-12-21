import type { WeatherTransitionWeights } from './segment.js';
/** **一行锚点** `(k₀, h₀, w₀)`（L423 逐字三字段；不含任何其它字段）。 */
export interface SegmentAnchor {
    /** 段序号 `k₀`（`世界预设库.md` L132「常数 0」）。 */
    readonly k0: number;
    /** 起始小时 `h₀`（L133：用户选的起始时刻 ＋ `season_hint` 共同定 ⇒ 由调用方给）。 */
    readonly startHour: number;
    /** 段天气 `w₀`（L134：`PRNG(种子, 0, "wx")` 在 `climate` 权重下抽 ⇒ 由 `initialWeather` 给）。 */
    readonly w0: string;
}
/** 重建出来的一段（序号 ＋ 起始小时 ＋ 该段时长 ＋ 该段天气）。 */
export interface RebuiltSegment {
    readonly k: number;
    readonly startHour: number;
    readonly hours: number;
    readonly weather: string;
}
/** 重建的输入（`rowFor`/`maxIterations`/`hoursAhead` 都由调用方给；本件不设默认值）。 */
export interface RebuildInput {
    readonly anchor: SegmentAnchor;
    readonly seed: string;
    /** 从锚点向前推的**小时数**（墙钟 → 增量的折算属事件入口／调用方，锚点不带日期）。 */
    readonly hoursAhead: number;
    /** 取「上一段那一行」转移权重；**矩阵 `#62` 无值** ⇒ 传 `null` 即真抛。 */
    readonly rowFor: ((previous: string) => WeatherTransitionWeights) | null;
    /** 迭代上限（L424「最多几十次迭代」的具体数**未载** ⇒ 由调用方给，不在此发明）。 */
    readonly maxIterations: number;
}
/** 校验锚点三字段（`k₀` 只认 L132 的常数 0；`w₀` 只认七名）。 */
export declare function assertSegmentAnchor(anchor: SegmentAnchor): void;
/** **重建**（L424）：从 `(k₀, h₀, w₀)` 逐段向前推，直到覆盖 `h₀ + hoursAhead`。 */
export declare function rebuildSegments(input: RebuildInput): readonly RebuiltSegment[];
