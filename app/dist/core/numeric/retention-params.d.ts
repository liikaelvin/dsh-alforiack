/**
 * core/numeric/retention-params.ts —— **保留曲线参数件 loader**（`app/data/retention-params.json` 的唯一消费口）
 *
 * ## 出处（不新造口径）
 * - 数值全部落在参数件里（`RETENTION_PARAM_PENDING` 六项的点值＝H137 裁定①转录：A 组，团队构造·保底，
 *   待所有者裁；出处逐键写在该件的 `source`／`gap`，**本件一个数都不落**——同 `core/memory/growth.ts` 的纪律）；
 * - 〔H170·所有者裁定②〕**覆盖二分下界**：`coveredFloor`（＝0.50）／`uncoveredFloor`（＝0.20）两值同样只在本件取数，
 *   口径见 `retention-curve.ts:COVER_FLOOR_RULING`；`levelFloors` 字段保留但**不再影响 L**；
 * - loader 体例照抄 `core/memory/growth.ts:38-45` 的 `loadGrowthParams`：`readFileSync` ＋ 逐键拆 `value`
 *   ＋ 缺键／形状不符／非有限数 ⇒ **抛并点名键**，不兜底、不补默认值；
 * - **语义校验只有一份**：拆出各键后整包交 `core/numeric/retention-curve.ts:requireRetentionParams`
 *   （键集／单调下界／正负号／有限性都由它判，本件**不写第二份校验**）。
 *
 * ## 判据口径（照 H137 派单裁定②，只转录不改动）
 * 门＝RMSE ≤ 3.0pp（A 组实测 2.862pp）；A 组逐点残差 −2.63／+0.77／−5.00／−0.47 pp（20min／1h／1d／1w）
 * **如实列出、不作门**。
 */
import { type RetentionParams } from './retention-curve.js';
/** 参数件的缺省路径（相对工作区根；同 `growth.ts:GROWTH_PARAMS_FILE` 的体例）。 */
export declare const RETENTION_PARAMS_FILE = "app/data/retention-params.json";
/**
 * **读保留曲线参数件**（形状不符即抛；不补键、不补默认）：
 * - `file` 缺省＝`RETENTION_PARAMS_FILE`（与 `loadGrowthParams` 同款：相对工作区根的路径由调用方保证）；
 * - 逐键拆 `value` 后整包交 `requireRetentionParams` —— 键集与数值约束（`0 ≤ uncoveredFloor < coveredFloor < 1`、
 *   `t0Seconds>0`、`powerB>0`、`weightCoeff≥0`、`shockFactor≥1`、`emotionGain≥0`、三级 `levelFloors` 虽已退位仍校验）
 *   **只在那一处判**；缺哪项它点名哪个登记 id（`mem.retention_*`／`COVER_FLOOR_RULING.id`），本件只点名「参数件里缺哪一格」。
 */
export declare function loadRetentionParams(file?: string): RetentionParams;
