/**
 * `ui-api-post-turn-memory.ts` —— **turn.post 整理之后的记忆 v2 那一段**（R3 挂桩／R6 期待段点／R4–R5 信念／
 * R16 周期合并）。从 `postTurnWork` 里整段搬出（判据、落盘顺序、读数形状一字未改），只为单文件 ≤400 行。
 *
 * 失败只记读数（不吞整拍、不改边界标记）：这一段是**加**上去的，整理本身已经落完了。
 */
import { type MemoryV2TidyWireReading } from './ui-api-memory-v2-tidy.js';
import { type MergePreviousPeriodsReading } from './merge-wire.js';
import { gatedLlm } from './ui-api-wired.js';
import type { DaypartTidyWireReading } from './daypart-tidy-wire.js';
import type { TurnPostPlan } from './ui-api-turn-types.js';
/** 这一段要的入参（都是 `postTurnWork` 里已有的值，不另读盘、不另读钟）。 */
interface PostTurnMemoryStageInput {
    readonly plan: TurnPostPlan;
    readonly daypartTidy: DaypartTidyWireReading;
    readonly memoryCharter: boolean;
    readonly nowSeconds: number;
    readonly at: number;
    readonly perCallSeconds: number;
    readonly postLlm: ReturnType<typeof gatedLlm>;
    readonly log: (line: string) => void;
}
/** 这一段交出的四格读数（原样搬回 `postTurnWork` 的返回）。 */
interface PostTurnMemoryStageReading {
    readonly memoryV2Tidy: MemoryV2TidyWireReading | null;
    readonly memoryV2Gap: string | null;
    readonly memoryV2Merge: MergePreviousPeriodsReading | null;
    readonly memoryV2MergeGap: string | null;
}
export declare function postTurnMemoryV2Stage(input: PostTurnMemoryStageInput): Promise<PostTurnMemoryStageReading>;
export {};
