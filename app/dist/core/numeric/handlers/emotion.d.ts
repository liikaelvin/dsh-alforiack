import type { HandlerContext, HandlerOutput, RegisteredModule } from '../../main.js';
import type { SignalId } from '../../events.js';
/** 模块 id＝它的缓存片区名。 */
export declare const EMOTION_MODULE_ID = "emotion";
/** 只监听段 6（`PIPE_SEGMENTS` 的「情绪」）。 */
export declare const EMOTION_SIGNALS: readonly SignalId[];
/** 一维一步的入参（`s` 由推动量给；其余由装配层从断面／已批标量取）。 */
export interface EmotionStepInputs {
    readonly current: Readonly<Record<string, number>>;
    readonly resting: Readonly<Record<string, number>>;
    readonly bounds: Readonly<Record<string, readonly [number, number]>>;
    readonly beta: number;
    readonly gain: number;
    readonly decayRate: Readonly<Record<string, number>>;
}
/** 情绪：评价六维（＋注入的系数）→ 推动量；若同时给了「一步入参」⇒ 再走一步得本轮情绪值。 */
export declare function handleEmotion(context: HandlerContext): Promise<HandlerOutput>;
/** 契约（`requires`／`provides` 是结构标签；值域归 A1）。 */
export declare const emotionModule: RegisteredModule;
