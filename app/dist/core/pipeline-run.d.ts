/**
 * core/pipeline-run.ts —— **公共编排 `runPipeline`**：只串各段（1→16），不取数、不写公式。
 *
 * 拆前本函数 989 行（`runPipeline` 一段到底）；现在它只按**原顺序**调用各段具名函数，
 * 段的内部实现／分支／文案／读数形状一字未改（见各 `pipeline-run-*.ts` 文件头）。
 */
import type { PipelineDeps } from './pipeline-types-input.js';
import type { PipelineSnapshot, PipelineResult } from './pipeline-types-result.js';
export declare function runPipeline(deps: PipelineDeps, snap: PipelineSnapshot): Promise<PipelineResult>;
