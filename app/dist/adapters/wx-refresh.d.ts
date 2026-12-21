/**
 * adapters/wx-refresh.ts —— **抓取接在写入侧**：`/turn` 开头那一步 **refresh-if-stale**
 *
 * ## 为什么要有这个文件（R78 的病根）
 * R77 把 `/turn` 的世界行做成「每轮现算、只读盘、**不触网**」——呈现与抓取分离是对的，
 * 但分离之后**没有任何人负责抓**：`<cacheRoot>/wx-reality.json` 只有 `/app/open`／`/tick` 那条读数口会写，
 * 只跑 `/turn` 的产品实例上它永远是空的或停在旧值。本件把「写入侧的抓」补齐：
 *
 * ```
 * 读 wx-reality.json ⇒ 判两个 TTL ⇒（该抓才抓）⇒ syncOnce ⇒ writeWxRecord
 * ```
 *
 * ## 〔R80〕两个 TTL 分开（所有者裁定逐字：「天气15分钟，城市1小时。」）
 * R78 的判定是「天气过期（900 秒）**或**上一条没有 location」⇒ **一旦有 location 就永不再定位**
 * ⇒ 用户换城市后世界永远停在旧城市。R80 拆成两个**互相独立**的判定：
 *
 * | 判定 | 口径 | 阈值来源 |
 * |---|---|---|
 * | {@link shouldRefreshWeather} | 无记录／距上次观测 ≥ 天气 TTL | `app/data/wx-refresh.json:weatherTtlSeconds`（900） |
 * | {@link shouldRefreshLocation} | 无 location／距上次定位 ≥ 定位 TTL | `app/data/wx-refresh.json:locationTtlSeconds`（3600） |
 *
 * **两个数只来自数据件**（读口 `./wx-refresh-config.ts`）；本件与 `./weather-reality.ts` 里**没有**字面量 TTL。
 * 一次 `/turn` 可能只刷天气（不动 IP ⇒ 不打那个限速端点）、只刷定位、或两者都刷。
 * 注：**重新定位成功时天气一定跟着重抓一次**（天气是按经纬度取的，换了城市旧天气就不属于这个城市）；
 * 反过来「只刷天气、不动定位」才是常态（定位 1 小时、天气 15 分钟）。
 *
 * ## 〔R80〕城市变更当事件（不许静默改）
 * 新定位的 `city ≠ 旧 city` ⇒
 * a) 记录里写 `locationChangedAt` ＋ `previousCity`（`weather-reality.ts:WxRecord` 的新增可选键）；
 * b) **发一条事件** `{kind:'location-changed', from, to, at}` —— 走**既有事件入口**：
 *    入口的 `log` 事件流（`ui-api.ts` 的 `config.log ?? defaultSignalLog`，与 `createSignalBridge` 同一条），
 *    并原样回交读数 `readings.wxRefresh.event`（**事件原文**，不是转述）。
 *    为什么不塞进既有队列：`entry-pipeline.ts` 的甲案交付队列条目形状是 `{at,text,memoryId}`（没有 `kind`，
 *    且它由 `core/refresh.ts:settle` 在结算区间里产出，外部往队列里塞会改「结算」的语义）；
 *    `core/world/time-trace.ts` 的只增件是**固定五键**的链账本；`core/events.ts` 的信号清单是**19 条固定 id**。
 *    三者都不能装 `{kind,from,to,at}` 而不改它们的既有不变量 ⇒ 本单只用入口既有的 `log` 流，**不新造队列／文件／信号**。
 * c) 读数里出一格 `locationChanged = {from,to}`（窗口能看）。
 *
 * ## 〔R80〕定位失败**不覆盖**旧 location
 * `geolocateOnce` 返 `null` ⇒ 沿用上一条记录的 `location`（保留上次已知城市），只在读数 `gap`／记录的 `reason` 里留一行缺口。
 *
 * ## 口径（一律沿用既有件，本件一个数都不新造）
 * - **`observedAt` 只用自家钟**：`syncOnce` 取 `deps.clock.now().epochSeconds`，本件不碰；
 * - **失败永不抛**：`syncOnce` 本身不抛；写盘失败也只记 `writeError`／`gap`（`/turn` 不许 500）；
 * - **超时必填**：本件**不设默认值**（`weather-reality.ts` 文件头「数值纪律」第 3 条）——
 *   `refreshWxIfStale` 缺 `timeoutMs` 当场抛并点名；装配没给 ⇒ `/turn` 那一步记 gap、不抓（{@link refreshWxAtTurnStart}）。
 *
 * ## 分层（core 不触网）
 * 网络调用全在本目录（adapters）；`core/**` 里对这个文件**零 import**。
 */
import type { ClockSource } from '../ports/clock.js';
import type { WeatherName } from '../core/shared/weather.js';
import { type WxFetchText, type WxLocation, type WxRecord, type WxSource } from './weather-reality.js';
import { type WxRefreshTtl } from './wx-refresh-config.js';
/** 抓取的两类请求计数（判据靠它证明「这一轮到底抓没抓、抓了几次」）。 */
export interface WxFetchCounts {
    /** IP 定位（限速端点）被调了几次。 */
    readonly geo: number;
    /** 天气端点被调了几次。 */
    readonly weather: number;
    readonly total: number;
}
/** 〔R80〕城市变更事件原文（`kind`／`from`／`to`／`at` 逐字照简报）。 */
export interface WxLocationEvent {
    readonly kind: 'location-changed';
    readonly from: string;
    readonly to: string;
    /** 发现变更的那一拍（自家钟，epoch 秒）。 */
    readonly at: number;
}
/** 装配给 `/turn` 的抓取配置（**不给 ⇒ 不抓**：门禁／旧装配保持零外网）。 */
export interface WxRefreshAssembly {
    /** 在途超时（毫秒）。**必填**：缺 ⇒ {@link refreshWxIfStale} 抛并点名，本层不发明默认值。 */
    readonly timeoutMs?: number;
    readonly fetchText?: WxFetchText;
    readonly endpointGeo?: string;
    readonly endpointWx?: string;
    /** 〔R80〕两个 TTL 的数据件路径（缺省＝`app/data/wx-refresh.json`；判据用沙盒时换它）。 */
    readonly ttlFile?: string;
}
/** `refreshWxIfStale` 的全部外部面（路径／钟／超时全由调用方给）。 */
export interface WxRefreshConfig extends WxRefreshAssembly {
    readonly clock: ClockSource;
    readonly cacheRoot: string;
    /** 状态文件（**只读**：回退时按本地种子给天气）。 */
    readonly statePath: string;
    /** 〔H76〕同步开关（缺省＝开，判定在 `ui-api-wx.ts:readWeatherSyncSetting`）。`false` ⇒ 零外网。 */
    readonly weatherSync?: boolean;
    readonly timeoutMs: number;
    /** 〔R80〕**事件出口**（入口的 `log` 流）；不给 ⇒ 事件只回读数（读数里能看，不静默）。 */
    readonly emitEvent?: (event: WxLocationEvent) => void;
    /** 〔R80〕已经读好的两个 TTL（判据用；不给 ⇒ 按 `ttlFile` 现读数据件）。 */
    readonly ttl?: WxRefreshTtl;
}
/** 一步刷新的读数（**键集固定**；没抓也返读数，`skipped` 写明为什么）。 */
export interface WxRefreshReading {
    /** 本拍**没抓**的可读原因（抓了就 `null`）。 */
    readonly skipped: string | null;
    readonly refreshed: boolean;
    /** 抓之前的 `observedAt`（没有记录 ⇒ `null`）。 */
    readonly observedAtBefore: number | null;
    /** 抓之后的 `observedAt`（＝自家钟；没抓 ⇒ 沿用旧值）。 */
    readonly observedAt: number | null;
    readonly source: WxSource | null;
    readonly weather: WeatherName | null;
    readonly location: WxLocation | null;
    /** 这一拍的 `location` 是**新打的**还是沿用上一条记录的（`'kept'`／`'fetched'`／`null`＝没有）。 */
    readonly locationFrom: 'kept' | 'fetched' | null;
    /** 〔R80〕两个判定各自的结果（**互相独立**：只刷天气时 `location=false`）。`null`＝这一拍根本判不出（装配没给／配置不全）。 */
    readonly due: {
        readonly weather: boolean | null;
        readonly location: boolean | null;
    };
    /** 〔R80〕这一拍用的两个 TTL（值＋**来路**；读数里可核「不是写死的」）。`null`＝这一拍没读到数据件（不拿 0 顶）。 */
    readonly ttl: {
        readonly weatherSeconds: number | null;
        readonly locationSeconds: number | null;
        readonly path: string;
    };
    /** 〔R80〕城市变更的窗口格：无变更 ⇒ `null`。 */
    readonly locationChanged: {
        readonly from: string;
        readonly to: string;
    } | null;
    /** 〔R80〕发出去的那条事件原文（无变更 ⇒ `null`）。 */
    readonly event: WxLocationEvent | null;
    readonly fetches: WxFetchCounts;
    readonly path: string;
    /** 失败／回退的一行缺口（`/turn` 读数与日志都靠它）；没有 ⇒ `null`。 */
    readonly gap: string | null;
    readonly writeError: string | null;
    /** 记录自带的 `reason`（`source='推算'` 时的可读原因）。 */
    readonly reason: string | null;
}
/**
 * **超时必填**（本件唯一一处会抛的地方，且抛在动手之前）。
 * 「缺就报缺，不许设默认」——简报与仓库都没有给数（`weather-reality.ts` 文件头「数值纪律」）。
 */
export declare function requireTimeoutMs(value: unknown): number;
/**
 * 〔R80〕**该不该刷天气**：无记录／距上次观测 ≥ 天气 TTL。
 * 阈值**必由调用方给**（唯一来路 `app/data/wx-refresh.json:weatherTtlSeconds`）⇒ 本函数只是 `planRefresh` 的具名别名，
 * 让「两个判定分开」在代码里各有一个名字（读数与报告都按这两个名字说话）。
 */
export declare function shouldRefreshWeather(prev: WxRecord | null, nowEpochSeconds: number, weatherTtlSeconds: number): boolean;
/**
 * 〔R80〕**上一次定位是什么时候**：优先 `locationAt`（R80 起写的）；旧记录没有这个键 ⇒ 退回 `observedAt`
 * （当时那一拍的观测时刻就是唯一能追到的定位时刻，不造新值）。没有 location ⇒ `null`。
 */
export declare function locationAtOf(prev: WxRecord | null): number | null;
/** 〔R80〕**该不该重新定位**：无 location／距上次定位 ≥ 定位 TTL。 */
export declare function shouldRefreshLocation(prev: WxRecord | null, nowEpochSeconds: number, locationTtlSeconds: number): boolean;
/**
 * 兼容口（R78 的读数脚本按这个名字断言「空／过期／无 location ⇒ 该抓」）：
 * ＝{@link shouldRefreshWeather} **或** {@link shouldRefreshLocation}。
 * `ttl` 不给 ⇒ 现读数据件（**不是**代码里的默认数）。
 */
export declare function needsRefresh(prev: WxRecord | null, nowEpochSeconds: number, ttl?: WxRefreshTtl): boolean;
/**
 * **抓一次（若该抓）**：读旧记录 → 判两个 TTL →（定位到点才打定位端点）→ `syncOnce` → 判城市变更 → 写回。
 *
 * - **永不因网络失败而抛**：`syncOnce` 自己降级成 `source='推算'`＋`reason`；写盘失败记 `writeError`／`gap`；
 * - **定位失败不覆盖旧位置**：`geolocateOnce` 返 `null` ⇒ 沿用上一条的 `location`，`gap` 留一行；
 * - **只在一处抛**：`timeoutMs` 缺／非法（{@link requireTimeoutMs}）与 TTL 数据件缺／坏（`loadWxRefreshTtl`），都在动手之前。
 */
export declare function refreshWxIfStale(config: WxRefreshConfig): Promise<WxRefreshReading>;
/** `/turn` 装配侧的入参（`wxRefresh` **不给 ⇒ 不抓**：既有门禁／脚本保持零外网）。 */
export interface WxTurnRefreshDeps {
    readonly clock: ClockSource;
    readonly cacheRoot: string;
    readonly statePath: string;
    readonly weatherSync?: boolean;
    readonly wxRefresh?: WxRefreshAssembly;
    /** 〔R80〕**既有事件入口**：入口的 `log` 流（`ui-api.ts` 的 `config.log ?? defaultSignalLog`）。 */
    readonly log?: (line: string) => void;
}
/**
 * **`/turn` 开头那一步**（本件的产品调用点）：**永不抛**——装配没给／超时没配／数据件缺／抓取失败都只进读数与 `gap`，
 * 一轮对话照常（`/turn` 不许因为世界侧的网而 500）。
 */
export declare function refreshWxAtTurnStart(deps: WxTurnRefreshDeps): Promise<WxRefreshReading>;
