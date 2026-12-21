/**
 * core/world/weather-markov.ts —— **不同步时的天气：seed ＋ 一阶马尔可夫链**（纯函数；零 `Math.random`）
 *
 * ## 出处（口径不在本件）
 * - `team/DECISIONS-xinyun.md` §41（所有者裁定逐字）：
 *   「世界简化到：存在性剥离。我们不虚构身体，不创造存在。她能知道自己当前的位置和天气还有时间段就足够了。」
 *   「如果用户选择不，就直接种子加马尔可夫链随机天气就好。」
 * - 数据件 `app/data/weather-markov.json`：状态集＝`./weather.ts:WEATHER_NAMES`（**不许新造名字**）、
 *   一阶转移表 7×7、`_meta.status:'团队构造·待所有者确认'`、每行一句理由。
 * - 时间步：**一时段一步**（与 `./daypart.ts` 的八段边界对齐）；时段本身**永远＝现实时段**，本件不产时段。
 *
 * ## 三条纪律
 * 1. **态名只认七名**：装载期先跑 `assertWeatherVocabulary` 那一套同义检查（本件自带，因为要按 7×7 逐格核）。
 * 2. **装载期真抛、点名**：缺行／多行／格缺／格为负／行和不归一（≠100）／`_meta.status` 丢了 ⇒ **抛并点名到行**
 *    （**不许默认均分**、不许「容错跳过坏行」）。
 * 3. **确定性**：同一 `(seed, 时段序号)` ⇒ 逐位相同（`createPrngForStep(seed, step, 'wx-markov-daypart')`）。
 *    冷启动按**平稳分布**抽样（power iteration 现算，见 `_meta.coldStartNote`）。
 *
 * ## 与 `adapters/weather-inertia.ts` 的关系（别读成两个真相）
 * H75 那份 7×7（断网回退惯性＋矩阵可达性）是**同一组数值**的硬编码版本；本件把它落成**数据件**并按「时段」推进。
 * 两者必须逐格相同——判据：`app/scripts/r77-world-strip.mjs` ⑦（对不上就红，不靠注释对齐）。
 */
import { type WeatherName } from '../shared/weather.js';
/** 数据件路径（相对仓根；与 `core/prompt/budget.ts:MODEL_LIMITS_FILE` 同一写法）。 */
export declare const WEATHER_MARKOV_FILE = "app/data/weather-markov.json";
/** `_meta.status` 的**唯一合法值**：丢了这一格 ⇒ 装载期抛（表是团队构造的，不许冒充已确认）。 */
export declare const MARKOV_STATUS = "\u56E2\u961F\u6784\u9020\u00B7\u5F85\u6240\u6709\u8005\u786E\u8BA4";
/** 本件用的 PRNG 域（与 `w₀` 的 `'wx'`、H75 的 `'wx-markov'` **都不同域**，见 `prng.ts:76` 的键合成）。 */
export declare const DAYPART_MARKOV_DOMAIN: "wx-markov-daypart";
/** 一格转移（百分比刻度，与数据件同刻度）。 */
export interface MarkovTable {
    /** 行＝当前天气；列＝下一时段天气。 */
    readonly rows: Readonly<Record<WeatherName, Readonly<Record<WeatherName, number>>>>;
    /** 每行理由（数据件原文；装载期核「七行都有非空理由」）。 */
    readonly why: Readonly<Record<WeatherName, string>>;
    /** 数据件原文的 `_meta.status`（恒＝{@link MARKOV_STATUS}）。 */
    readonly status: string;
    /** 数据件路径（读数用）。 */
    readonly file: string;
}
/**
 * **装载并校验**转移表（缺行／行不归一／态名不在七名内／状态标记丢失 ⇒ **真抛并点名**）。
 * `file` 缺省＝{@link WEATHER_MARKOV_FILE}（判据可注入别的路径做负控）。
 */
export declare function loadWeatherMarkov(file?: string): MarkovTable;
/** 一次「按累计权重选一格」（`uniform` 越界／行缺失 ⇒ 真抛）。 */
export declare function pickNextWeather(table: MarkovTable, current: WeatherName, uniform: number): WeatherName;
/**
 * **平稳分布**（power iteration；初值＝均匀分布）。
 * 判据：两次迭代的 L1 差 < `1e-13` 或到 `10000` 次为止（七格链，收敛极快；到上限仍不收敛 ⇒ 真抛，不悄悄给个近似）。
 * 返回**归一化后的概率**（和为 1，误差 < 1e-12）。
 */
export declare function stationaryDistribution(table: MarkovTable): Readonly<Record<WeatherName, number>>;
/**
 * **时段序号**（绝对、单调、一时段一步）：本地日序号 × 8 ＋ 该时刻落在八段里的第几段。
 *
 * 依据：`./daypart.ts` 的八段边界（`DAYPART_START_HOURS`）；跨过任一边界 ⇒ 序号恰 +1
 * （一天末段 7 → 次晨凌晨 8×日+0＝+1）。**时段本身**仍由 `daypartOf` 给，本函数只给链的步号。
 */
export declare function daypartStepOf(epochSeconds: number, utcOffsetHours?: number): number;
/** 冷启动首格：按平稳分布抽样（同一 `seed` ⇒ 同一格）。 */
export declare function coldStartWeather(table: MarkovTable, seed: string): WeatherName;
/** 第 `step` 步的天气（步号＝{@link daypartStepOf} 的产出；`step<0` ⇒ 真抛）。 */
export declare function weatherAtStep(table: MarkovTable, seed: string, step: number): WeatherName;
/** 一段连续时段的天气序列 `[fromStep … fromStep+count-1]`（判据用；确定性）。 */
export declare function weatherSequenceAt(table: MarkovTable, seed: string, fromStep: number, count: number): readonly WeatherName[];
/** 读数的形状（`/turn`／判据共用；只报事实，不报结论）。 */
export interface MarkovWeatherReading {
    readonly weather: WeatherName;
    readonly step: number;
    readonly seed: string;
    readonly file: string;
    readonly status: string;
}
/** 现实的时刻 ＋ 种子 ⇒ 这一时段的天气（`/turn` 的不同步分支用这一个出口）。 */
export declare function markovWeatherAt(table: MarkovTable, seed: string, epochSeconds: number, utcOffsetHours?: number): MarkovWeatherReading;
