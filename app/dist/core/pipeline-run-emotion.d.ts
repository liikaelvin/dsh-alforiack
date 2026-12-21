/**
 * core/pipeline-run-emotion.ts —— **情绪与情感**：s6 十维推进（含动力学回落／趋近疏离）、s6 读数与回合对象写回、
 * s7 感情一步（回归／漂移／驱动／期待／沉淀／行为推动腿 ＋ 腿二矩阵位移）。
 *
 * 算式唯一份仍在 `emotion10.ts`／`segments/steps.ts`／`numeric/**`；本件只装配入参与读数，顺序照拆前。
 */
import type { PipelineDeps } from './pipeline-types-input.js';
import type { PipelineSnapshot } from './pipeline-types-result.js';
import type { PipelineRunState } from './pipeline-run-state.js';
export declare function emotionStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
export declare function relationStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
export declare function emotionRecordStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
export declare function affectionInputsStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
export declare function affectionStep(S: PipelineRunState, deps: PipelineDeps, snap: PipelineSnapshot): void;
