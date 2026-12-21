import type { AddressThresholds, ExpressionDerivationResult } from '../expression-derivation.js';
import type { AffectionStepResult, ImpactFinding } from '../numeric/affection-impact.js';
import type { SkippedDim } from '../numeric/affection-state.js';
import type { Resolved } from '../../types/numeric.js';
/** 6 情绪：**一维一步**（已载连续式 `s·k·g(d) − d·r` → 已载合成式 `clamp(基线＋Σ染色)`）。 */
export declare function emotionDimStep(input: {
    readonly s: number;
    readonly current: number;
    readonly resting: number;
    readonly bounds: readonly [number, number];
    readonly beta: number;
    readonly gain: number;
    readonly rate: number;
}): Resolved<number>;
/** 7 感情：情绪出口 → 冲击检测 → 一步（`loadAffectionState` 定基线与 θ／C／β／k；缺项真抛，不按 0 顶）。
 *  〔R05〕**必填维＝基础五维**：暂缺维（数据件 `status:'pendingDriver'`，现为 `aff_longing`）缺值**不抛**，
 *  逐条进 `skipped`（带数据件原话理由）；**基础维缺值仍真抛**（不放松）。
 *  〔R49·二〕**`current`（可选）＝断面 `character.affection` 的当前值**：给了才把位移 `d = current − base` 交进
 *  `affectionStep`（回归量 `−d·r` 才有非零值）；**不给 ⇒ 与改前逐字相同**（`current` 取基线，位移恒 0）。
 *  〔R54·G12〕**`windowStat`（可选）＝逐感情维的「窗口统计值」**：给了才落**偏移量腿**
 *  `(窗口统计值 − 当前值) × 漂移系数`（系数取自已批 `aff.drift_coefficient` 0.03，经 `AffectionState` 带出）。
 *  **不给 ⇒ 漂移腿不发生**（`affectionStep` 读数 `drift.applied=false` ＋ 原话 gap），回归腿（#30 0.02）照旧。
 *  〔R60〕**`driverValues`（可选）＝驱动维的值**（现为 `aff_longing` ← 期待窗口「被满足比例」的两阶段函数）：
 *  驱动维**不走进式子**，值原样落 `after`；缺值（窗口里没有已定论样本）⇒ 该维进 `skipped`（理由「无可算输入」），
 *  **不按 0 顶、不拿当前值顶**。
 *  〔R71·#39〕**`impulse`（可选）＝幅度表换算好的一笔事件推动**（逐感情维，维单位，有符号）：
 *  给了 ⇒ 作为**又一条染色**落进同一份 `composeDimension`（读数 `step.impulse`）；**不给 ⇒ 该腿不发生**
 *  （缺口原话写进 `gaps`，不按 0 顶）。
 *  〔R87〕**`expectation`（可选）＝期待结账给的一笔信任位移**（现只有 `aff_trust`，有符号）：
 *  给了 ⇒ 再染一笔（读数 `step.expectation`）；**不给 ⇒ 该腿不发生**（「这一轮没有期待结账」，不按 0 顶）。
 *  〔R110·B-37／E-1〕**`settle`（可选）＝沉淀层给的逐维落点偏移**（感情六维，有符号，维单位）：
 *  给了 ⇒ 回归腿的目标由 `base` 改为 `base + settle_d`（读数 `step.settle`）；**不给 ⇒ 目标仍是 `base`
 *  （`base + 0 === base`），与改前逐位相同**。来源＝`adapters/sediment-wire.ts:sedimentWireOf`
 *  （`sedimentOf` 的产出；只六维、不含驱动维 `aff_longing`），`nowMs` 用本轮 `roundAt`（#67）。
 *  基座照旧一格不动（`settle` 只挪目标，不写 `base`／不写 13 轴；本函数末尾的 `assertBaseUnchanged` 是第二道闸）。 */
export declare function affectionOfEmotion(emotion: Readonly<Record<string, number>>, resting: Readonly<Record<string, number>>, paths?: {
    readonly s4?: string;
    readonly approved?: string;
    readonly weights?: string;
}, current?: Readonly<Record<string, number>> | null, windowStat?: Readonly<Record<string, number>> | null, driverValues?: Readonly<Record<string, number>> | null, impulse?: Readonly<Record<string, number>> | null, expectation?: Readonly<Record<string, number>> | null, settle?: Readonly<Record<string, number>> | null, 
/** 〔所有者 2026-12-05〕**本轮冲击信号**（评价层 `shock.ts` 的唯一出口）；给了 ⇒ 不再按「情绪 ≥ θ」自判。 */
shock?: {
    readonly shock: boolean;
    readonly basis: string;
} | null): {
    readonly classId: string;
    readonly current: Readonly<Record<string, number>>;
    readonly impact: ImpactFinding;
    readonly step: AffectionStepResult;
    readonly skipped: readonly SkippedDim[];
};
/** 11 表达：上游取值 → 六维（合成式不重写；权重缺省＝等分，情绪强度缺省＝十维最大值）。 */
export declare function expressionProfileOf(input: {
    readonly baseline: ExpressionDerivationResult['profile'];
    readonly upstream: Readonly<Record<string, number>>;
    readonly weights?: Readonly<Record<string, Readonly<Record<string, number>>>> | null;
    readonly apprImportance?: number;
    readonly perceptionLandingE?: boolean;
    readonly addressThresholds?: AddressThresholds;
    readonly emotionStrength?: number;
}): ExpressionDerivationResult;
