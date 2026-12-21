/**
 * core/world/preset-fields.ts —— **世界预设库 §三／§四 的字段形态**（成批推进 · world）
 *
 * 本批条目（`app/reports/design-code-pending-master.md` L78，WP 行）：
 * - `WP L57︱P｜nature_id／name：标识符＋给用户看的名字｜/`
 * - `WP L83︱P｜dwell_id／name｜/`
 * - `WP L58︱P｜自然标签 climate＝七维权重向量（落天气状态机）｜core/world/weather.ts`
 * - `WP L63︱P｜events_nature 自然类事件清单｜/`
 * - `WP L87︱P｜events_civ 人文类事件清单｜/`
 * - `WP L133︱P｜h₀ ＝用户起始时刻 ＋ season_hint 共同定｜/`
 * 以及 `WT L12︱P`（climate 未归一化、使用时按行归一）与 `WT L14·L300︱P`（事件权重 1–5）。
 *
 * 依据（逐字）：`世界预设库.md` L57／L58／L63／L83／L87／L133；
 * `世界标签库.md` L12「`climate` 是七维权重(**未归一化,使用时按行归一**)」
 * ／L14「**事件带权重**(1–5),权重大的是**这一类地方最常见的事**」。
 *
 * ⚠️ 本文件**不登记**预设权重数值、不登记事件名／描述正文（＝资产内容，本批不落）；
 *    只落**形状与守卫**。八 slug／四中文名的权威登记位＝`core/compile/world.ts`，本文件只**引用**（由调用方传入）。
 * ⚠️ 本文件**不产生**任何 h₀ 的数值，也不折算季节倾向 —— 只核「两个输入都在」。
 */
import type { WeatherWeight } from '../shared/weather.js';
/** 自然标签字段行数（WP L53–L60 七行：一…七）。 */
export declare const NATURE_FIELD_COUNT = 7;
/** 人文标签字段行数（WP L79–L87 五行：一…五）。 */
export declare const CIV_FIELD_COUNT = 5;
/** WP L55–L60 第一列（字段名，逐字；`nature_id` 与 `name` 同属第一行）。 */
export declare const NATURE_FIELD_NAMES: readonly ["`nature_id` / `name`", "`climate`", "`distant`", "`water`", "`ground`", "`season_hint`", "`events_nature`"];
/** WP L81–L87 第一列（字段名，逐字；`dwell_id` 与 `name` 同属第一行）。 */
export declare const CIV_FIELD_NAMES: readonly ["`dwell_id` / `name`", "`rooms`", "`threshold`", "`threshold_fixtures`", "`events_civ`"];
/** WT L14 逐字区间两端（`事件带权重(1–5)`）——**区间取自资产，非本件自定**。 */
export declare const EVENT_WEIGHT_MIN = 1;
export declare const EVENT_WEIGHT_MAX = 5;
/** 一条预设事件（事件名 ＋ 一句描述 ＋ 权重；WP L63／L87「事件清单」项形状）。 */
export interface PresetEvent {
    readonly name: string;
    readonly desc: string;
    readonly weight: number;
}
/**
 * **事件条目守卫**（WT L14 区间）：名字与描述**非空**（描述须是人话、不是 slug）、
 * 权重为**有限数**且落在 {@link EVENT_WEIGHT_MIN}–{@link EVENT_WEIGHT_MAX} 闭区间。
 */
export declare function assertPresetEvent(entry: PresetEvent, label?: string): void;
/** **事件清单守卫**：非空、名字不重、逐条过 {@link assertPresetEvent}（`events_nature`／`events_civ` 共用）。 */
export declare function assertEventCatalog(list: readonly PresetEvent[], label?: string): void;
/**
 * **身份对守卫**（WP L57「标识符 + 给用户看的名字」／L83「标识符 + 名字」）：
 * `id` 须为**机器标识符**（小写 ASCII slug，且以维度前缀开头），`name` 须为**给人看的名字**（含中文）。
 * ⇒ 挡住「把中文名当 id」与「把 id 当 name」两种写法（`core/compile/world.ts` L13 同口径）。
 */
export declare function assertPresetIdentity(id: string, name: string, prefix: string): void;
/**
 * **climate 七维守卫**（WP L58「七维权重向量」＋ WT L12「未归一化」）：
 * ① 条数＝{@link WEATHER_SET_SIZE}（七）；② 名字与顺序＝`WEATHER_NAMES`（引用，不另立枚举）；
 * ③ 每个权重**非负有限**；④ **合计为正**；⑤ **不要求合计为 1**（未归一化是合法形态）。
 */
export declare function assertClimateWeights(weights: readonly WeatherWeight[]): void;
/** **按行归一**（WT L12「使用时按行归一」）：返回占比（合计＝1），**不修改入参**；入参零和则真抛。 */
export declare function normalizeClimateRow(weights: readonly WeatherWeight[]): readonly WeatherWeight[];
/**
 * **h₀ 双输入守卫**（WP L133「用户选的起始时刻 + `season_hint` 共同定」）：
 * 两个输入**缺一即抛**（无默认值、不兜底）；季节倾向走 `season-hints` 的四值守卫。
 * 本函数**不折算** h₀（资产未载折算面），只核「两件都在且合法」。
 */
export declare function assertH0Inputs(startEpochMs: number, seasonHint: string): void;
