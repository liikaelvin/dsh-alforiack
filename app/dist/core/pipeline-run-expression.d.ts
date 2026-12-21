/**
 * core/pipeline-run-expression.ts —— **表达段与环境染色**：s11 表达六维（档×幅度、落点 E 只余时段），
 * 以及落点全算完后装配 `modulation` 段并回写 s5（同一引用，写第二次）。
 */
import type { PipelineDeps } from './pipeline-types-input.js';
import type { PipelineSnapshot } from './pipeline-types-result.js';
import type { PipelineRunState } from './pipeline-run-state.js';
export declare function expressionStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
