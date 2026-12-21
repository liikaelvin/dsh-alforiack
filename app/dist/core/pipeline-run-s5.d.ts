/**
 * core/pipeline-run-s5.ts —— **评价段读数装配**：s5 的 value（七数来源＋act 档各格＋三段覆盖读数）与 missing；
 * 环境染色段（`tuning`）留到 s11 之后由本段再写一次（同一引用，非复制）。
 */
import type { PipelineDeps } from './pipeline-types-input.js';
import type { PipelineSnapshot } from './pipeline-types-result.js';
import type { PipelineRunState } from './pipeline-run-state.js';
export declare function s5Step(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
export declare function s5ValueOf(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): Readonly<Record<string, unknown>> | undefined;
