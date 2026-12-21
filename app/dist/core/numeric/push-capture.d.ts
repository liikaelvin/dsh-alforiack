import type { Resolved } from '../../types/numeric.js';
import type { TurnContext } from '../turn-context.js';
/** 一维一步的入参：与 `segments/steps.ts:emotionDimStep` 同形，另加 `headroom`（调用方给）。 */
export interface EmotionCaptureInput {
    readonly s: number;
    readonly current: number;
    readonly resting: number;
    readonly bounds: readonly [number, number];
    readonly beta: number;
    readonly gain: number;
    readonly rate: number;
    /** `headroom_d`：口径未定 ⇒ 由调用方给；缺 ⇒ 该格不写并记 gap。 */
    readonly headroom?: number | null;
}
/** 回交：合成值＋中间量＋已写格＋缺项（写盘侧只读 `ctx`，这里只为回执）。 */
export interface EmotionCaptureResult {
    readonly composed: Resolved<number>;
    readonly intermediates: Readonly<Record<string, number>>;
    readonly written: readonly string[];
    readonly gaps: readonly string[];
}
/** 算一维、写五格（同一份算式；不写门槛值、不判冲击）。 */
export declare function captureEmotionDimStep(ctx: TurnContext, dim: string, input: EmotionCaptureInput): EmotionCaptureResult;
/** 一段多维：逐维写；整段是否可判冲击由 `shock.ts:judgeAppraisalShock` 读同一份 `ctx`（本件不判）。 */
export declare function captureEmotionStep(ctx: TurnContext, perDim: Readonly<Record<string, EmotionCaptureInput>>): {
    readonly written: readonly string[];
    readonly gaps: readonly string[];
};
