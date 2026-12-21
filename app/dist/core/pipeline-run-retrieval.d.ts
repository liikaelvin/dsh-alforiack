/**
 * core/pipeline-run-retrieval.ts —— **记忆读侧**：段 9 的检索（先算，理论顺序「记忆在评价之前」）、W3 影子读取（回合首）、
 * 涌现材料、`arousalNow` 与读侧材料（〔H268〕默认不组）。只读，不写状态、不改台账。
 */
import type { PipelineDeps } from './pipeline-types-input.js';
import type { PipelineSnapshot } from './pipeline-types-result.js';
import type { PipelineRunState } from './pipeline-run-state.js';
export declare function retrievalStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
