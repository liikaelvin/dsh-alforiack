/**
 * core/pipeline-run-derived.ts —— **派生量与冲击／舒缓读数**：激活推动量（舒缓不进）、逐维余量、冲击信号（全系统一次）、
 * 舒缓来路、十维原样（含当轮惊讶），以及段 3 派生量现算（`emo_arousal` 改由 `max(九维)` 供给）。
 */
import type { PipelineDeps } from './pipeline-types-input.js';
import type { PipelineSnapshot } from './pipeline-types-result.js';
import type { PipelineRunState } from './pipeline-run-state.js';
export declare function derivedStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
