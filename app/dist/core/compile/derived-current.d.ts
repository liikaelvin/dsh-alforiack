/**
 * core/compile/derived-current.ts —— **L3「派生量去占位」：第 0 秒三组当前值**（骨架）
 * 口径：`初始化清单.md` L131「缓存的当前值 = 基线值」／L137–L139（感情六维←基础值、情绪十维←静息值、
 * 表达六维←表达基线）。只用**已载**公式：`clamp(基线 + Σ 染色)`（t0 染色项＝∅ ⇒ ＝基线，界＝槽 `low/high`）
 * 与 `(1−anx)(1−avo)`。VAD 三量**真调** `composeVad`（式子已载）；表达六维**真读驱动**（`derived-blockers.ts`）。
 *
 * 三量**值域**：净值 `[−1,1]`、矛盾度 `[0,1]`、唤醒 `[0,1]`（`numeric/vad.ts` 的 `VAD_VALUE_BOUNDS`）。原值越界 ⇒
 * **截到界内并把原值写进该行 `reason`**（不静默）。**本轮**实算入口＝`derivedThreeOfRound()`（缺项抛错点名）；
 * `deriveCurrentValues()` 仍是 t0／s3 的基线表。
 *
 * **算不出的不兜底**：每行带 `blocker`（= `core/numeric/undetermined.ts` 的登记 id）；登记 id 取不到即抛。
 * 本件**不取任何数值**（初值由调用方传入，无 IO）。
 */
import { type ArousalResting, type VadResult } from '../numeric/vad.js';
import { type AddressThresholds } from '../expression-derivation.js';
/**
 * **P/N 权重的构造缺省**（团队构造·可调，非批准值）：组内等分 `1/|组|`（正向 3 维／负向 4 维）。
 * - 依据（构造式，不是实值）：`app/data/eval-emo-coefficients.json` `_meta.derivation.weights`「W[d,f] = 1/|G_d|」同一把尺子；
 * - 可达性：`P ≤ 1`、`N ≤ 1` ⇒ 净值 ∈ [−1,1]、矛盾度 ∈ [0,1]（＝文档的 VAD 值域）；
 * - 换值纪律：所有者／参数表给出 `vad.pn_weights` 实值后由调用方传入覆盖，本文件不改。
 */
export declare const CONSTRUCTED_PN_WEIGHTS: Readonly<Record<string, number>>;
/** 一组初值槽（S4 槽／S6 行均可：有 `index/id/value`，有界就给 `low/high`）。 */
export interface DerivedSlot {
    readonly index: number;
    readonly id: string;
    readonly value: number | null;
    readonly low?: number | null;
    readonly high?: number | null;
    readonly reason?: string | null;
}
export type DerivedStatus = 'computed' | 'undetermined';
/** 表的一行：「算出几条／仍缺几条」都从这张表数出来；`blocker` 非空＝缺的东西**已登记**。 */
export interface DerivedCurrentRow {
    readonly group: string;
    readonly index: number | null;
    readonly id: string;
    readonly status: DerivedStatus;
    readonly value: number | null;
    readonly formula: string;
    readonly reason: string | null;
    readonly source: string;
    readonly blocker: string | null;
}
/** 调用方可显式传入的 VAD 输入（权重／负载＝`vad.pn_weights`／`vad.arousal_loads`）。
 *  `resting`＝唤醒静息基线，与 `loads` **同源**（`app/data/vad-loads.json`）；本件不写死任何数值。 */
export interface DerivedInputs {
    readonly vad?: {
        readonly weights?: Readonly<Record<string, number | null | undefined>> | null;
        readonly loads?: Readonly<Record<string, number | null | undefined>> | null;
        readonly resting?: ArousalResting | null;
    };
    /** 表达六维的上游选项（权重／阈值／重要度／落点 E／强度）；**全可省**，省了就走文档缺省并记 gap。 */
    readonly expression?: {
        readonly weights?: Readonly<Record<string, Readonly<Record<string, number>>>> | null;
        readonly apprImportance?: number;
        readonly perceptionLandingE?: boolean;
        readonly addressThresholds?: AddressThresholds;
        readonly emotionStrength?: number;
    };
}
/** 感情六维＝#1–#6；情绪十维＝#10–#19（参数表 `group` 字段）；#20／#21／#29 所有者待定。 */
export declare const AFFECTION_INDICES: readonly number[];
export declare const EMOTION_INDICES: readonly number[];
export declare const PENDING_INDICES: readonly number[];
/**
 * **本轮三量**（硬口径：本轮实算／缺项**抛错点名**／净值 ∈ `[−1,1]`）。
 * - 入参 `values` ＝本轮十维（第五对不进 P/N、也不进唤醒；缺维即抛，见 `composeVadOfRound`）；
 * - **权重**来源＝`inputs.vad.weights` ?? `CONSTRUCTED_PN_WEIGHTS`（组内等分，团队构造·可调；仓内**无**
 *   `vad.pn_weights` 数据件 ⇒ 缺实值依据，登记见 `undetermined.ts:99`）；
 * - **负载＋静息**来源＝`app/data/vad-loads.json` 经 `adapters/vad-loads.ts:readVadLoads()` 读入
 *   `inputs.vad.loads/resting`（本件无 IO，数值一律不从代码里取）。
 * 行形与 `deriveCurrentValues()` 的 VAD 三行一致 ⇒ `turn-assembly.ts` 可原样 `setDerived`（唤醒另有 `setArousal`）。
 */
export declare function derivedThreeOfRound(values: Readonly<Record<string, number>>, inputs?: DerivedInputs): {
    readonly rows: readonly DerivedCurrentRow[];
    readonly vad: VadResult;
};
/** 三组当前值 ＋ 依恋安全 ＋ 挂起参数 ＋ VAD／表达派生量 —— 一张表（顺序固定：可比、可 diff）。
 *  VAD 三量**先算**：表达六维的上游里 `emo_valence`／`emo_ambivalence`／`emo_arousal` 就是它们（`刺激与接口.md` L859–868）。 */
export declare function deriveCurrentValues(slots: readonly DerivedSlot[], inputs?: DerivedInputs): readonly DerivedCurrentRow[];
/** 计数（报告用），由表数出，不另写数。 */
export declare function derivedDigest(rows: readonly DerivedCurrentRow[]): {
    readonly computed: number;
    readonly undetermined: number;
};
