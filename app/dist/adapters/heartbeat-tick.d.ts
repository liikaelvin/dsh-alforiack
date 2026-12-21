import type { ClockSource } from '../ports/clock.js';
import type { Llm } from '../ports/llm.js';
import type { Timestamp } from '../types/time.js';
import type { EntrySettleRun } from './entry-pipeline.js';
/** 读一次分档入参要的依赖：**本次的时钟读数**＋钟端口（派生读口要用）＋可换路径（只给自跑／测试）。 */
export interface HeartbeatBeatDeps {
    readonly clock: ClockSource;
    /** 本次节拍的时钟读数（epoch 秒）。**由调用方读一次**交进来：本件不再自己读钟（同拍同源）。 */
    readonly at: number;
    readonly snapshotFile?: string;
    readonly refreshConfigFile?: string;
    readonly heartbeatConfigFile?: string;
    readonly memoryFile?: string;
}
/** 心跳分档用的两个输入：唤醒（`character.derived.arousal`）与率（`core/proactive-rate.ts`）。 */
export interface HeartbeatReading {
    readonly now: number;
    readonly arousal: number;
    readonly rate: number;
}
/** 读一次（唤醒 ＋ 率），供 `nextIntervalMs(唤醒, 率, 配置)` 定下一拍；时刻取调用方给的 `deps.at`（不另读钟）。 */
export declare function readHeartbeatReading(deps: HeartbeatBeatDeps): HeartbeatReading;
/** 开口那一路要的料（缺任一项 ⇒ 如实不开口，不编）。 */
export interface OpenOnCrossDeps {
    readonly llm?: Llm;
    readonly persona?: string;
    readonly memoryFile?: string;
    /** 开口那一次模型调用的截止时刻（宿主给；缺 ⇒ 如实不开口，不代填）。 */
    readonly deadline?: Timestamp;
}
/**
 * 有穿越才走这一支：缺料／缺模型／缺时刻 ⇒ 如实记「不开口」，**不抛也不编**。
 *
 * 〔H42·V4〕从 `runHeartbeatBeat` 里拆出来的**唯一调模型处**：现在由 `createHeartbeatBeatSpec` 经端口
 * （`HeartbeatBeatPorts.open`）调用，因此模型调用发生在 **main 的 pump 里**（这一拍有 `seq`）。
 */
export declare function openOnCross(run: EntrySettleRun, deps: OpenOnCrossDeps, at: number): Promise<{
    readonly lines: readonly {
        readonly at: number;
        readonly text: string;
        readonly memoryId?: string;
    }[];
    readonly note: string;
}>;
