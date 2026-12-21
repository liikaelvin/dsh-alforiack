/**
 * adapters/world-line-of-turn.ts —— **一轮对话的世界行**（不同步 ⇒ seed ＋ 马尔可夫链；同步 ⇒ 现实天气＋城市）
 *
 * ## 它做什么（四步，都是读）
 * 1. **同步开关**：状态文件 `world.sync`（建档页「与现实同步 是／否」）优先，缺 ⇒ 调用方给的
 *    `weatherSync`（H76 的装配开关），再缺 ⇒ `WEATHER_SYNC_DEFAULT`（＝开）。
 * 2. **时段**：`core/world/daypart.ts:daypartOf(自家钟的 now)`——**永远＝现实时段**，不随开关变。
 * 3. **天气**：
 *    - 同步开：取 `<cacheRoot>/wx-reality.json` 那条记录里的 `weather`（`source='现实'` 时才是现实天气；
 *      `推算` 的记录也照用，但读数里如实标来源）——**本件不发起任何网络请求**（抓取归 `/app/open`／`/tick` 的
 *      `ui-api-wx.ts`，15 分钟 TTL；一轮对话不该顺带打外网）。
 *    - 同步关：`core/world/weather-markov.ts:markovWeatherAt(seed, 时刻)`（种子＋时段序号，确定性可复现）。
 *    - 同步开但盘上还没有任何记录 ⇒ 退回马尔可夫链（读数 `weatherSource:'markov'`＋`note` 写明「尚未抓到现实天气」）。
 * 4. **位置**：只有「同步开 ＋ 记录里有非空 `location.city`」才给城市名；否则 `null`
 *    ——`core/perception/world-line.ts:worldLineOf` 据此**不报地名**（不虚构位置）。
 *
 * ## 不做什么
 * - 不写盘（不新增写入口）、不触网、不起定时器、不读 `~/.dsh`；
 * - 不虚构：种子没有／转移表读不出来 ⇒ `line:null` ＋ 可读原因（调用方据此不改写世界断面，**不拿假值顶**）。
 */
import type { ClockSource } from '../ports/clock.js';
import { type DaypartName } from '../core/shared/daypart.js';
import { type WeatherName } from '../core/shared/weather.js';
import { type WorldLine, type WorldLineMode } from '../core/perception/world-line.js';
/** 天气的三种来源（读数用；`none`＝拿不到，线不生成）。 */
export declare const TURN_WEATHER_SOURCES: readonly ["reality", "markov", "seed", "none"];
export type TurnWeatherSource = (typeof TURN_WEATHER_SOURCES)[number];
/** 一轮世界行所需的注入面（全是路径与钟，本件不自己找根）。 */
export interface TurnWorldLineDeps {
    readonly clock: ClockSource;
    /** 缓存根（`wx-reality.json` 在这下面；与 `/app/open` 的读数口同一个根）。 */
    readonly cacheRoot: string;
    /** 状态文件（读 `world.seed` 与 `world.sync`；只读）。 */
    readonly statePath: string;
    /** 装配侧同步开关（H76 `weatherSync`；状态文件里有 `world.sync` 时以状态文件为准）。 */
    readonly weatherSync?: boolean;
    /** 转移表路径（缺省＝`app/data/weather-markov.json`；判据可注入坏件做负控）。 */
    readonly markovFile?: string;
}
/** 一轮世界行的读数（`line:null` ⇒ 这一轮不改写世界断面，调用方保留原值并记 `reason`）。 */
export interface TurnWorldLineReading {
    readonly line: WorldLine | null;
    readonly mode: WorldLineMode | null;
    /** 同步开关的生效值与其来源（`state-file`／`config`／`default`）。 */
    readonly sync: boolean;
    readonly syncSource: 'state-file' | 'config' | 'default';
    readonly weather: WeatherName | null;
    readonly weatherSource: TurnWeatherSource;
    /** 现实观测时刻（**自家钟**给的；不是 open-meteo 的 `time`）；没有记录 ⇒ `null`。 */
    readonly observedAt: number | null;
    readonly city: string | null;
    readonly daypart: DaypartName;
    /** 本轮的「现在」（自家钟，epoch 秒）。 */
    readonly nowEpochSeconds: number;
    /** 拿不到线时的可读原因（拿到 ⇒ `null`）。 */
    readonly reason: string | null;
}
/**
 * **造这一轮的世界行**（永不抛：读不到就 `line:null` ＋ `reason`，让 `/turn` 不因世界侧 500）。
 */
export declare function turnWorldLineOf(deps: TurnWorldLineDeps): TurnWorldLineReading;
