/**
 * core/pipeline-run-memory.ts —— **记忆写／读／遗忘段**：s8 编码写入（没听见 ⇒ 不写）、s9 检索读数、s10 遗忘读数。
 *
 * 写入口仍是库里那一处（`memory/library.ts:writeMemory`）；本件只装配入参与读数。
 */
import type { PipelineDeps } from './pipeline-types-input.js';
import type { PipelineSnapshot } from './pipeline-types-result.js';
import type { PipelineRunState } from './pipeline-run-state.js';
export declare function memoryStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
