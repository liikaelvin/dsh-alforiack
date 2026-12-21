/**
 * core/pipeline-helpers.ts —— **段装配用的小算式**：调制基线（唤醒静息）、表达六维、十维一步、记忆写、觉醒读数。
 *
 * 算式本身仍只有一份（真正的数值实现分别在 `segments/steps.ts`／`emotion10.ts`／`memory/**`／`numeric/**`）；
 * 本件只是拆前的同文件小工具，逐字搬出、行为不变。
 */
import type { ModTargets } from './numeric/modulation.js';
import type { ExpressionDerivationResult } from './expression-derivation.js';
import type { L4EmotionInput, L4MemoryInput } from './loop/l4-turn.js';
import type { Resolved } from '../types/numeric.js';
import type { PipelineAwarenessDeps, AwarenessWakeReading, AwarenessTurnReading } from './pipeline-types-input.js';
import type { PipelineSnapshot } from './pipeline-types-result.js';
/** ① 评价输入的愉悦性偏移 ——〔H179 v4〕**随旧六维评价一并停用**：七个数里没有 `appr_pleasantness` 这一维，
 *  故本函数在 v4 路径上**没有调用点**（保留算式只作 v3 对照；不删，避免顺手改动旧口径的可用性证据）。
 *  `landed`＝**实际落点**（值真变了才是 true）。 */
export declare function withPleasantness(dims: Readonly<Record<string, number>>, delta: number): {
    readonly dims: Readonly<Record<string, number>>;
    readonly landed: boolean;
};
/** ② 数值基线：唤醒静息基线（`derived.inputs.vad.resting`，与负载同源）；缺基线 ⇒ 不代填（唤醒行本就 undetermined）。
 *  `landed`＝**实际落点**（delta＝0 ⇒ 没落值，false；缺基线 ⇒ false）。 */
export declare function withArousalBaseline(derived: NonNullable<PipelineSnapshot['derived']>, delta: number): {
    readonly derived: NonNullable<PipelineSnapshot['derived']>;
    readonly landed: boolean;
};
/**
 * **段 3 的当前值驱动**（本轮全量；本件不补缺维、不按 0 顶）。
 *
 * 本轮当前值在管道入参里有**两条承载**，来自同一份断面状态块 `character.emotion`：
 * - `snap.emotion.current`＝**段 6 的入参腿**：入口按「静息／区间／速率齐全」的维过滤
 *   （`adapters/preset-feed.ts:presetParams` 的 `emotions`）⇒ 本副本实测 **9 维**（缺 `emo_surprise`：`preset.values` 里没有它）；
 * - `snap.affection.emotion`＝段 7 入参类型的 `emotion` 位（`core/turn.ts:79-81`，**「本轮情绪十维取值」**）；
 *   入口**原样给断面当前情绪**（`adapters/snapshot-entry.ts:206`）⇒ 本副本实测 **10 维**（含 `emo_surprise`）。
 * 三量的算式只吃**当前值**（不需要静息／区间／速率）⇒ 驱动取两者之并：`emotion.current` 已有的维**以它为准**
 * （调用方显式覆盖 `pipeline.emotion` 时不被盖掉），缺的维由 `affection.emotion` 补。
 * 两处都没有的维 ⇒ 由算式逐条点名（`numeric/vad.ts:mass`／`arousalWithBaseline`），本件不代拟、不按 0 顶。
 * 注：`character.emotion` 是**状态**（每轮由段 6 写回），不是断面派生块。
 */
export declare function currentValuesOf(snap: PipelineSnapshot): Readonly<Record<string, number>> | undefined;
/** ③ 表达六维：句长区间 ×scale、三个标量 +Δ，全部钳到硬界 `[0,1]`（`变量定义` §3.1–3.6）。
 *  `landed`＝**实际落点**（四维里有任一项钳前钳后真不同；全 0 档＋scale=1 ⇒ false）。 */
export declare function withExpressionTuning(result: ExpressionDerivationResult, steps: ModTargets['expression']): {
    readonly result: ExpressionDerivationResult;
    readonly landed: boolean;
};
/**
 * **`headroom_d`（冲击判据 `r_d = push_d ÷ headroom_d` 的分母）**：`bounds[1] − current`＝到区间上界的余量。
 * ⚠️ **口径仓内无出处**（`c2` 报 §5-1；`b1`／`e1` 同记；全仓理论件 0 命中）：本件取这一式并标为**候选口径**
 * （与 `b1`／`c2`／`e1` 的探针同式），三条候选的读数差异见 `app/reports/f2-headroom.md` §6；口径方裁定后**只改这一处**。
 * 区间由调用方给（`preset-feed.ts` 从 `app/data` 的区间表读出）⇒ 本件不自造数值、不设默认值。
 */
export declare function headroomOfDimension(bounds: readonly [number, number], current: number): number;
/** 6 情绪：**5 的推动量**逐维一步（公式在 `segments/steps.ts:emotionDimStep`，本件只装配入参与缺项登记）。
 *  **F2**：同一维的中间量 `headroom／g／Δ` 与合成值一起交出（`g`／`Δ` 取 `layerContinuousStepDetail` 那一份，不重算）。 */
export declare function stepEmotion(input: Omit<L4EmotionInput, 'push' | 'coefficients'>, push: Readonly<Record<string, Resolved<number>>>): {
    push: Readonly<Record<string, Resolved<number>>>;
    values: Record<string, number>;
    undetermined: string[];
    intermediates: Record<string, {
        readonly headroom: number | null;
        readonly g: number | null;
        readonly delta: number | null;
    }>;
    intermediatesGaps: string[];
};
/** 8 记忆写：三输入 → 编码权重／初始激活（数值全由快照给）→ 条目追加进库；产不出条目即抛。 */
export declare function writeEntry(environment: string, importance: number, memory: L4MemoryInput, sentence: string): {
    entry: import("../types/memory.js").MemoryEntry;
    library: readonly import("../types/memory.js").MemoryEntry[];
    encodingWeight: number;
    initialActivation: number;
};
/** 唤醒入参 → 读数（缺 ⇒ `null`：**不造名字、不自造 N、不自造跨轮计数**）。坏值 ⇒ 抛（契约违例不是缺项）。 */
export declare function wakeReadingOf(deps: PipelineAwarenessDeps | undefined): AwarenessWakeReading;
/**
 * **〔H45〕觉醒度的带外读数**（`runPipeline` 每轮算一次）：算式全在 `core/numeric/awareness.ts`（纯函数），
 * 本件**不做判定、不加偏移、不补 0**，只把 `Resolved` 三态搬出来：
 * 未注入 ⇒ `not-injected`；注入但测量值缺项 ⇒ `undetermined`（`reason` 点名缺哪一项）；算出 ⇒ `resolved`。
 */
export declare function awarenessReadingOf(deps: PipelineAwarenessDeps | undefined): AwarenessTurnReading;
