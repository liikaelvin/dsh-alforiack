import type { StateRecord } from '../state.js';
import type { Timestamp } from '../../types/time.js';
/** 一行阶段对（L369：两者可以不一致）。 */
export interface StagePair {
    /** 当前分区：每轮按 aff 实时重算，**可以退回**。 */
    readonly current: number;
    /** 到达过的最高分区：只增不减，**单独持久化**（不可从 current 重算）。 */
    readonly reached: number;
}
/** 合法区间＝`[1, STAGE_NAMES.length]`（与 `stageFromAxes` 的 `1 + 已越过的轴数` 同源，非新数值）。 */
export declare const STAGE_RANGE: readonly [number, number];
/** 逐条判据（返空＝合法）。`history` 给了才判「不可重算」与「当前分区不棘轮」两条。 */
export declare function stagePairViolations(pair: StagePair, history?: readonly number[] | null): readonly string[];
/** 有违例 ⇒ 抛错（逐条具名）。 */
export declare function assertStagePair(pair: StagePair, history?: readonly number[] | null): void;
/** 每轮推进：`current` ← 本轮重算值（可退回）；`reached` ← 既有 `ratchetStage`（只增不减）。 */
export declare function advanceStagePair(previous: StagePair, recomputed: number): StagePair;
/** 「到达过」只能由历史求得：取**历史最高**（不是最后一项）。历史为空／有非法号 ⇒ 抛。 */
export declare function reachedFromHistory(history: readonly number[]): number;
/** 注入载荷：**两者都注入**（L283）；合成一个数 ⇒ 抛。 */
export declare function assertInjectionPair(payload: Readonly<Record<string, unknown>>): void;
/** 状态里「到达过」占的**单独**一格（不与当前分区同格）。 */
export declare const STAGE_REACHED_SLOT = "stageReached";
/** 持久化记录：`at` ＋ 一行阶段对（两份量都在，`state.ts` 形状）。 */
export type StageReachedRecord = StateRecord<StagePair>;
/** 写出：把一份合法的阶段对包成可落盘的记录（非法对 ⇒ 抛）。 */
export declare function toStageReachedRecord(pair: StagePair, at: Timestamp): StageReachedRecord;
/** 读回：没有记录／记录结构坏 ⇒ 抛（不得默认填 1 —— 那是把未定读成有值）。 */
export declare function fromStageReachedRecord(record: StageReachedRecord | null | undefined): StagePair;
