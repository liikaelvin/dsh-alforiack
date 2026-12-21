/**
 * core/subconscious/sleep-params.ts —— H96·sd「睡眠参数」数据件的**唯一读数处**
 *
 * ## 它补的是什么
 * 睡眠结算（`sleep-settle.ts`）与节律判定（`sleep-rhythm.ts`）与第三层（`sleep-third-layer.ts`）都
 * **只认注入**、缺一格即抛；而产品侧此前**从来没有**这份注入（`product-wire.ts:PRODUCT_WIRE_SLEEP` 恒 `null` 的
 * 直接后果：产品链上睡眠结算一次都不会发生，见 `app/reports/h95-verify.md` §1-E1）。
 * 本件把 `app/data/sleep-params.json` 读成那三处要的对象，**一个数值都不落在代码里**。
 *
 * ## 口径（不新造）
 * - 数据件形状：每键 `{value, source|gap}`（同 `app/data/lifecycle-params.json`）；本件只认 `value`，
 *   `source`／`gap` 是给人看的出处，代码不解释（解释权在数据件本身）。
 * - 缺键／非有限数／非正秒数／`minMembers < 2` ⇒ **抛并点名键**：判据一律复用
 *   `sleep-rhythm.ts:assertSleepRhythmParams` 与 `sleep-third-layer.ts:assertThirdLayerParams`
 *   （本件不重写第二份阈值校验）。
 * - 读法照 `core/memory/growth.ts:38` 的既有 loader（`readFileSync` ＋ 逐键取 `.value` ＋ 不符即抛）。
 *
 * ## 未做（如实申报）
 * - 不做 `gap` 的自动发现／告警：带 `gap` 的键在本件看来与带 `source` 的键没有区别（都是数）。
 *   哪些键是占位值，写在数据件与本批报告 `app/reports/h96-sleep-drives.md` 里。
 * - 不缓存、不热更新：一次装配读一次（与 `loadLifecycleParams` 同）。
 */
import { type SleepRhythmParams } from './sleep-rhythm.js';
import { type ThirdLayerParams } from './sleep-third-layer.js';
/** 数据件默认落点（相对进程 cwd；同 `loadLifecycleParams` 的取法）。 */
export declare const SLEEP_PARAMS_FILE = "app/data/sleep-params.json";
/** 一份睡眠参数：节律（段表＋长睡眠判据）＋第三层（老资历／多个）。 */
export interface SleepParams {
    readonly rhythm: SleepRhythmParams;
    readonly thirdLayer: ThirdLayerParams;
}
/**
 * **读睡眠参数件**（`file` 缺省＝{@link SLEEP_PARAMS_FILE}）。
 *
 * 形状／取值校验全部交给既有断言（缺项／非法 ⇒ 抛并点名那一格），本件只做「`{value}` 拆包」。
 */
export declare function loadSleepParams(file?: string): SleepParams;
