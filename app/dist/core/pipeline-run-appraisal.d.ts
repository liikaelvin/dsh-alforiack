/**
 * core/pipeline-run-appraisal.ts —— **评价七数的三档来源**（act／local／cloud）＋ act 档内的**三段覆盖**
 * （认知层 → 感受 → 增益 → 期待；顺序由 `overlay-order.ts` 的顺序闸在运行时就红）。
 *
 * 拆前是 `runPipeline` 里最长的一段；分支、判据、错误文案、读数形状一字未改。
 */
import type { PipelineDeps } from './pipeline-types-input.js';
import type { PipelineSnapshot } from './pipeline-types-result.js';
import type { PipelineRunState } from './pipeline-run-state.js';
export declare function resolveAppraisalDelta(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): Promise<void>;
export declare function actJudgeStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): Promise<void>;
export declare function actCognitionStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
export declare function actFeelStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
export declare function actGainExpectationStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
