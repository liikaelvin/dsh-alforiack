import { type EndpointReading } from '../core/numeric/sediment.js';
import type { WindowSample } from '../types/emotion.js';
/** 一个被排除的窗口样本（读数原样，便于逐条核对；不参与计算）。 */
export interface SedimentExcludedSample {
    readonly atMs: number;
    readonly ageDays: number;
    readonly why: string;
}
/**
 * 一次沉淀腿的读数（`/turn` 的 `readings.sediment` 与快照 `affectionSettle` 都取这一份）。
 *
 * `settle === null` ＝**这条腿这一轮没有输入**（原因逐条在 `skipped`）⇒ 下游目标仍是 `base`；
 * 它与「窗口里一格占用都没有」不是同一件事：后者是**算出来的 0**（`settled.empty === true`），
 * 读数里分得开。
 */
export interface SedimentWireReading {
    /** 六维 settle（有符号，维单位）**减去驱动维**（驱动维的值由驱动源直接落 `after`，沉淀腿不给目标）；
     *  `null`＝没有输入／没有算出（**不是全 0**）。 */
    readonly settle: Readonly<Record<string, number>> | null;
    /** 没算的原因（逐条点名缺什么／坏在哪；`settle !== null` 时为空数组）。 */
    readonly skipped: readonly string[];
    /** 「现在」用的毫秒时刻（＝本轮 `roundAt`；读数里回显，便于对账）。 */
    readonly nowMs: number;
    /** 窗口天数（数据件 `settle-map.json:windowDays`；没读到 ⇒ `null`）。 */
    readonly windowDays: number | null;
    /** 窗口样本条数（断面 `character.windowHistory` 里那一份）。 */
    readonly windowSamples: number;
    /** 落在窗口内的轮次数。 */
    readonly included: number;
    /** 落在窗口外被整轮排除的样本与理由（与 `sediment.ts:occupancyOf` 的原话同源）。 */
    readonly excluded: readonly SedimentExcludedSample[];
    /** 十维占用（情绪单位 × 秒）；没算 ⇒ `null`。 */
    readonly occupancy: Readonly<Record<string, number>> | null;
    /** 十维占比；没算 ⇒ `null`。 */
    readonly shares: Readonly<Record<string, number>> | null;
    /** 十维偏离 `share − 1/N` 的通分形；没算 ⇒ `null`。 */
    readonly dev: Readonly<Record<string, number>> | null;
    /** 六维 `Σ_i w[d][i]·dev_i`（便于逐维核对）；没算 ⇒ `null`。 */
    readonly weightedDev: Readonly<Record<string, number>> | null;
    /** 六维端点读数（#39 表最重格；`why` 写来源行）；没算 ⇒ `null`。 */
    readonly endpoints: Readonly<Record<string, EndpointReading>> | null;
    /** 窗口里一格占用都没有（Σ占用 ＝ 0）⇒ settle 全 0 是**算出来的**，不是补的。 */
    readonly empty: boolean | null;
    /** 数据件来源（读数里写明，便于核验方按同一份重算）。 */
    readonly sources: {
        readonly settleMapFile: string;
        readonly impulseFile: string;
        readonly weightsFile: string;
    };
}
/** 本件可覆写的两个数据件路径（夹具／负控制用；产品不给 ⇒ 各件的既有缺省常量）。 */
export interface SedimentWireOptions {
    readonly settleMapFile?: string;
    readonly impulseFile?: string;
    /** 驱动维清单的数据件（`app/data/affection-weights.json`；行上的 `driver` 标记）。 */
    readonly weightsFile?: string;
}
/**
 * **一次算完沉淀腿**（`settle` 六维；缺件 ⇒ `settle:null` ＋ `skipped` 点名，不顶 0）。
 *
 * @param samples 窗口样本（`WindowSample`：`roundIndex`／`atEpochSeconds`／`values` 十维）；由调用方从
 *                断面 `character.windowHistory` 读来（与窗口读数同源）
 * @param nowMs   这一轮的「现在」（毫秒）＝**本轮 `roundAt`**（#67）
 * @param options 两个数据件路径（缺省＝各件常量；只为夹具／负控制开的口，产品不传）
 * @throws 只有「现在时刻不是有限数」这一种**契约违例**会抛（它不是数据缺失，是调用方传错）
 */
export declare function sedimentWireOf(samples: readonly WindowSample[], nowMs: number, options?: SedimentWireOptions): SedimentWireReading;
