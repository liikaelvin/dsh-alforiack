import type { AffectionStepResult, ImpactFinding } from '../numeric/affection-impact.js';
import type { EmotionKernelCoefficients } from '../numeric/appraisal-emotion.js';
import type { Llm } from '../../ports/llm.js';
import type { ExpressionProfile } from '../../types/expression.js';
import type { ArchiveInput, Injection } from '../../types/injection.js';
import type { MemoryEntry } from '../../types/memory.js';
import type { Timestamp } from '../../types/time.js';
import type { PerceptionObservation, WorldObservation } from '../../types/world.js';
export interface L4Appraisal {
    readonly dims: Readonly<Record<string, number>>;
    readonly importance: number;
}
export interface L4EmotionInput {
    readonly resting: Readonly<Record<string, number>>;
    readonly current: Readonly<Record<string, number>>;
    /** 推动量 `s`（按维）；**不给** ⇒ 由 `appraisal` 六维经 `emotionValues`（映射核 W／b／σ_k，系数取自 `app/data/eval-emo-coefficients.json`）产八维。 */
    /** 推动量 `s`（按维）。**产品主链路不再采信非空表**：推动量一律由 `appraisal` 六维经 `emotionValues`
     *  （映射核 W／b／σ_k，系数自读 `app/data/eval-emo-coefficients.json`）产八维；只有**显式空表** `{}`
     *  ＝「本轮声明无推动」（既有负控制口径）原样生效。 */
    readonly bounds: Readonly<Record<string, readonly [number, number]>>;
    readonly push?: Readonly<Record<string, number>>;
    /** 映射核系数；不给 ⇒ 由本件自读 `app/data/eval-emo-coefficients.json`（缺／坏 ⇒ 真抛，不用门控值顶替）。 */
    readonly coefficients?: EmotionKernelCoefficients;
    readonly decayRate: Readonly<Record<string, number>>;
    readonly beta: number;
    readonly gain: number;
}
export interface L4MemoryInput {
    readonly id: string;
    readonly atEpochSeconds: number;
    readonly emotionStrength: number;
    readonly cacheAttention: number;
    readonly aMin: number;
    readonly span: number;
    /** **上一轮结束时的库**（管道 8 的出／入口）。不给 ⇒ 空库（＝恰一条，与改前逐位一致）。
     * 给 ⇒ 本轮条目**追加在原库之后**，整库随结果回交 ⇒ 管道 9 可原样接住，不必调用方手拼库。 */
    readonly library?: readonly MemoryEntry[];
}
export interface L4Input {
    readonly sentence: string;
    readonly observation: WorldObservation;
    readonly appraisal: L4Appraisal;
    readonly emotion: L4EmotionInput;
    readonly expression: ExpressionProfile;
    readonly archive: ArchiveInput;
    readonly constraint: string;
    readonly deadline: Timestamp;
    readonly memory: L4MemoryInput;
}
export interface L4EmotionChange {
    readonly id: string;
    readonly before: number;
    readonly after: number;
    readonly delta: number;
}
/** **管道 7 的感情段读数**（p7c 接入；本文件的出口）：冲击＋六维一步＋巩固交接量。 */
export interface L4AffectionResult {
    readonly classId: string;
    readonly current: Readonly<Record<string, number>>;
    readonly after: Readonly<Record<string, number>>;
    readonly changed: readonly L4EmotionChange[];
    readonly impact: ImpactFinding;
    readonly deltas: Readonly<Record<string, number>>;
    readonly consolidation: AffectionStepResult['consolidation'];
    readonly gaps: readonly string[];
}
export interface L4TurnResult {
    readonly perception: PerceptionObservation;
    readonly emotionBefore: Readonly<Record<string, number>>;
    readonly emotionAfter: Readonly<Record<string, number>>;
    readonly changes: readonly L4EmotionChange[];
    readonly memory: MemoryEntry;
    readonly encodingWeight: number;
    readonly initialActivation: number;
    /** **本轮结束时的整库**（＝传入的 `memory.library` ＋ 本轮这条）；管道 9 的入口直接取它。 */
    readonly library: readonly MemoryEntry[];
    readonly expressionBlock: string;
    readonly injection: Injection;
    readonly reply: string;
    /** **管道 7 的感情段**（冲击检测 → 六维一步 → 上限/巩固）：由 `emotionAfter`（本轮情绪出口）驱动。 */
    readonly affection: L4AffectionResult;
}
/** 跑一轮：感知 →（评价由调用方给）→ 情绪更新 → 记忆写入 → 表达层渲染 → 模型端口回话。 */
export declare function runL4Turn(llm: Llm, input: L4Input): Promise<L4TurnResult>;
