/**
 * core/pipeline-run-tail.ts —— **收尾读数**：s12 世界／s13 日记／s14 时间／s15 安全／s16 飞升，回合末 W2 写回，
 * 以及 `PipelineResult` 的装配（带宽／情绪十维／两个出口／影子读数／涌现材料／注意力窗口）。
 */
import type { PipelineDeps } from './pipeline-types-input.js';
import type { PipelineSnapshot, PipelineResult } from './pipeline-types-result.js';
import type { PipelineRunState } from './pipeline-run-state.js';
export declare function worldStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): Promise<void>;
export declare function writebackStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
export declare function finishStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): PipelineResult;
