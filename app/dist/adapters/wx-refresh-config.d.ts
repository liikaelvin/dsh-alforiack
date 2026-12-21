/**
 * adapters/wx-refresh-config.ts —— **两个 TTL 的唯一读取口**（`app/data/wx-refresh.json`）
 *
 * ## 为什么单独一个文件（R80）
 * 所有者裁定逐字：「天气15分钟，城市1小时。」⇒ 天气 TTL＝900 秒、定位 TTL＝3600 秒，**两个数分开**。
 * 简报纪律：「两个 TTL 都必须来自数据件，**不许写死在代码里**」。
 * - 放 `adapters/`：读盘是适配层的事（`core/**` 只收数，不读文件——`check-layers.mjs` 的分层口径）；
 * - **单独成件**（不塞进 `./wx-refresh.ts`）：`./ui-api-wx.ts` 也要同一个数，而 `wx-refresh.ts` 反过来 import 它
 *   ⇒ 塞在一起会成环。本件只 import 既有原子读口 `core/cache/atomic.ts:readJsonFile`，无任何反向依赖。
 *
 * ## 口径（与 `core/refresh-config.ts` 同一套「缺就报缺」）
 * - 文件不在／不是对象／某键缺／不是正整数 ⇒ **抛并点名**（不补默认值、不拿 900／3600 顶）；
 * - `_meta.ownerRuling` 必须非空：两个数都得能在数据件里追到所有者原话（本件核它）。
 */
/** 数据件的相对路径（产品默认；沙盒／判据可经 `loadWxRefreshTtl(file)` 换路径）。 */
export declare const WX_REFRESH_TTL_FILE = "app/data/wx-refresh.json";
/** 两个 TTL（秒）＋它们从哪个文件读出来的（读数里要能看见来路）。 */
export interface WxRefreshTtl {
    readonly weatherSeconds: number;
    readonly locationSeconds: number;
    /** 所有者裁定原文（逐字；读数引用它，不转述）。 */
    readonly ownerRuling: string;
    readonly path: string;
}
/**
 * 读并校验两个 TTL。**缺件／缺键／坏值 ⇒ 抛**（调用方决定：`/turn` 那一步降级成「本拍不抓」并点名）。
 */
export declare function loadWxRefreshTtl(file?: string): WxRefreshTtl;
