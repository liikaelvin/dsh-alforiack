/**
 * adapters/ui-api-wx.ts —— **现实同步的读数口**（`/app/open`／`/tick` 的 `weatherReality` 块由它产出）
 *
 * ## 它做什么（三件，都不抛）
 * 1. 读上一条记录（`<cacheRoot>/wx-reality.json`，见 `./weather-reality-store.ts`）；
 * 2. 按 TTL 判该不该抓（`planRefresh`：空或距上次 ≥900 秒）；该抓就 `syncOnce`（失败自动降级 `source='推算'`）；
 * 3. 抓完**写回**该记录，并把一份**读数**交给入口（`source`／`observedAt`／`weather`／`temperatureC`／`location`／
 *    `code`／`stale`／`reason`／`path`）。
 *
 * ## 为什么入口不能 500
 * `app/scripts/check-routes.mjs` 的 R4 是「零 500」；而网络是外部面（可能断、可能慢）⇒ 本件**任何分支都返读数**：
 * 读不到记录 ⇒ 照抓（抓不到就是 `推算`）；写盘失败 ⇒ 读数里带 `writeError`，不把 `/app/open` 带崩。
 *
 * ## 数值登记（**不自定**）
 * - 15 分钟＝`app/data/wx-refresh.json` 的 `weatherTtlSeconds`（〔R80〕**只来自数据件**；
 *   读口 `./wx-refresh-config.ts:loadWxRefreshTtl`；`weather-reality.ts:REFRESH_INTERVAL_SECONDS` 已不参与判定）；
 * - HTTP 超时 `PRODUCT_HTTP_TIMEOUT_MS`：**简报与仓库都没有给数**（`此处缺依据`）⇒ 本件给一个**产品暂定值**并在
 *   `app/reports/h74-weather-sync.md` §五 登记为「团队暂定·待所有者裁定」；调用方可经 `timeoutMs` 覆盖。
 *
 * ## H75 惯性裁决（断网回退走马尔可夫）／H76 恢复判据＋同步开关
 * `syncOnce` 之后加了一段**读数侧裁决**（不改 `./weather-reality.ts`：H74 的 C3 静态扫描它、C1b/C5 逐字比记录）：
 * - 抓到现实 ⇒ `absorbRealFetch`：稳态／冷启动**直接落地现实**（不变）；从推算回来按**矩阵可达性**判
 *   —— `p(现实|当前)` 不低于阈值 ⇒ **同一拍直接切**；概率极低 ⇒ 沿矩阵最短路径**分几步过渡**
 *   （记录改写为 `推算`＋链上天气，读数带 `recovery{remaining,realWeather}`、`reason` 写「分步过渡…还需 n 步」）；
 * - 没抓到（含定位失败）⇒ `applyOffline`：**不再把种子结果当落地值**，链以「最后一次真实天气」为初始态推进
 *   （无则退回种子天气；全无则 `weather:null`，不猜）。
 * 矩阵与阈值全仓只在一处：`./weather-inertia.ts`（**团队构造·文档未载·保底**）。
 *
 * ## 〔H76〕用户开关 `weatherSync`（默认**开**）
 * - `true`／缺省 ⇒ 现行为（照 `planRefresh`／`syncOnce` 走真网络）；
 * - `false` ⇒ **整条 `syncOnce` 不调用**、`planRefresh` 也不调 ⇒ IP／天气端点**一次都不发**，
 *   全走本地（马尔可夫／种子），落地记录强制 `source='推算'`、`code`／`temperatureC` 置 `null`，
 *   `reason` 以「同步关闭（本地推算）」开头，读数 `source='推算'`。
 * - 与装配开关 `weatherRealityEnabled`（`./ui-api-all.ts`，缺省**不挂** ⇒ 读数块整块不出现）是**两级门**，互不替代。
 */
import type { WeatherName } from '../core/shared/weather.js';
import type { ClockSource } from '../ports/clock.js';
import { type WxFallback, type WxFetchText, type WxLocation, type WxSource } from './weather-reality.js';
/**
 * 入口一次取数的在途超时（毫秒）。**此处缺依据**：简报未给数，取值为团队暂定。
 * 〔2026-12-08〕4s → 8s：实测冷 TLS 握手＋换网络（关 VPN 后重连）常常超过 4s，
 * 会让天气那一次被判「断网」⇒ 界面显示「（推算）」。天气不是实时交互，等久一点比误报推算好。
 */
export declare const PRODUCT_HTTP_TIMEOUT_MS = 8000;
/** 读数口需要的配置（端点／取件／超时都可注入 ⇒ 判据不依赖真网络）。 */
export interface WeatherRealityConfig {
    readonly clock: ClockSource;
    /** 缓存根（产品传入 `MAIN_CACHE_ROOT`；判据指到 `_tmp/**`）。 */
    readonly cacheRoot: string;
    /** 状态文件路径（**只读**：仅用于断网时按本地种子推算天气）。 */
    readonly statePath: string;
    readonly timeoutMs?: number;
    readonly fetchText?: WxFetchText;
    readonly endpointGeo?: string;
    readonly endpointWx?: string;
    /**
     * 〔H76〕**用户开关**：是否同步现实天气。缺省 ⇒ {@link WEATHER_SYNC_DEFAULT}（＝开，见 {@link readWeatherSyncSetting}）。
     * `false` ⇒ 不调 `planRefresh`／`syncOnce`，IP／天气端点零请求，全走本地并标 `source='推算'`。
     * 非布尔值（配置写坏）⇒ 按缺省处理，并在读数 `reason` 里如实写明（不抛）。
     */
    readonly weatherSync?: boolean;
}
/**
 * 〔H76〕设置项 `weatherSync` 的**缺省值**：开（所有者口径「默认建议开」）。
 * 登记：本仓**没有设置子系统**（`app/src` 全树 `settings|Settings` 零命中），故「用户开关」落成
 * **配置字段**（先例＝装配期开关 `AllRoutesConfig.weatherRealityEnabled`）；「用户可持久编辑」不在本件能力内。
 */
export declare const WEATHER_SYNC_DEFAULT = true;
/** 〔H76〕设置项在配置里的键名（读数与文档共用这一处字面）。 */
export declare const WEATHER_SYNC_SETTING_KEY: "weatherSync";
/** 读 `weatherSync` 的结论：生效值 ＋ 来源（配置／缺省）＋ 写坏时的可读原因（不抛）。 */
export interface WeatherSyncSetting {
    readonly enabled: boolean;
    readonly source: 'config' | 'default';
    readonly reason: string | null;
}
/** 〔H76〕从配置读 `weatherSync`：布尔 ⇒ 照用；缺省／非布尔 ⇒ {@link WEATHER_SYNC_DEFAULT} ＋ 原因。 */
export declare function readWeatherSyncSetting(config: {
    readonly weatherSync?: unknown;
}): WeatherSyncSetting;
/** 分步过渡的读数（只在「概率极低 ⇒ 分几步」的过渡期出现；**不是**记录字段）。 */
export interface WeatherRecoveryView {
    /** 还需几步才切回现实（本拍之后）。 */
    readonly remaining: number;
    /** 正在过渡到的现实天气（这一拍抓到的那个）。 */
    readonly realWeather: WeatherName | null;
}
/** 交给入口的读数（键集固定；`null` ＝如实「没有」，不是 0／空串）。 */
export interface WeatherRealityReadout {
    readonly source: WxSource | null;
    /** **自己的钟**给的观测时刻（epoch 秒）；不是 open-meteo 的 `time`。 */
    readonly observedAt: number | null;
    readonly weather: WeatherName | null;
    readonly temperatureC: number | null;
    readonly location: WxLocation | null;
    readonly code: number | null;
    readonly stale: boolean;
    readonly refreshed: boolean;
    readonly reason: string | null;
    readonly path: string;
    readonly writeError?: string;
    /** 分步过渡进行中的读数（无过渡时不出现；`reason` 里的「还需 n 步」与它同源）。〔H76〕`k` 已废。 */
    readonly recovery?: WeatherRecoveryView | null;
}
/**
 * 回退口径：**本地种子** ⇒ `initialWeather(seed, 静态概率表)`。
 * 种子取自状态文件的 `world` 块（`readWorldShape`）；没有种子 ⇒ `weather:null` ＋ 可读原因（**不猜**）。
 * 权重用资产的**静态概率**表（`世界系统.md` L454–460 的常数；预设权重仍挂起 ⇒ 这里不发明预设值）。
 */
export declare function seedFallbackOf(statePath: string): () => WxFallback;
/** 读一次（**永不抛**）：需要就抓一次并落盘，然后给出读数。 */
export declare function readWeatherReality(config: WeatherRealityConfig): Promise<WeatherRealityReadout>;
/** 造一个可注入 `buildSignalRoutes` 的读数口（`/app/open`／`/tick` 的 `weatherReality` 块）。 */
export declare function createWeatherRealityReadout(config: WeatherRealityConfig): () => Promise<WeatherRealityReadout>;
/**
 * 〔2026-12-08 所有者〕**重新定位一次**：无视两个 TTL，重新 IP 定位并重抓天气。
 *
 * 为什么需要：定位记录被 `locationTtlSeconds`（1 小时）锁住，而「IP 从哪来」取决于用户此刻走哪条网络
 * （实测踩过：开着 VPN 点了同步 ⇒ 定位成香港 Kennedy Town；VPN 关掉后一小时内改不回来）。
 * 做法＝先删掉那条**派生缓存**（`wx-reality.json`）再走同一条读数链 ⇐ 不新增存储、不改 TTL 口径。
 */
export declare function createWeatherRealityRelocate(config: WeatherRealityConfig): () => Promise<WeatherRealityReadout>;
