/**
 * core/pipeline-run-input.ts —— **输入归一／感知与调制**：觉醒度与「听没听见」、s1／s2、段 4 感知（含缺依据抛），
 * 以及注意 ⇒ 调制的档×幅度（落点三处与 s3 之前的数值基线）。
 *
 * 顺序与判据照拆前逐字不变：s1／s2 → 世界形状 ⇒ 状态 → 段 4 → （缺 ⇒ 整轮抛）→ 调制 → 基线。
 */
import type { PipelineDeps } from './pipeline-types-input.js';
import type { PipelineSnapshot } from './pipeline-types-result.js';
import type { PipelineRunState } from './pipeline-run-state.js';
export declare function openStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
export declare function modulationStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
