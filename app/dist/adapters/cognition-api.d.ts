/**
 * adapters/cognition-api.ts —— 认知层的**两条产品路由**（她写便签 ＋ 一条读口）
 *
 * | 路由 | 谁用 | 落到 |
 * |---|---|---|
 * | `GET /cognition/read?part=` | **她**（查认知层） | `cognition-read.ts:cognitionViewOf`（整份／只取一块） |
 * | `POST /cognition/note` | **她**（贴／改／删／置顶便签） | `cognition-write.ts:her*` |
 *
 * ## 〔DECISIONS #81〕工作块摘出
 * 原来第三条 `POST /hand/work`（**手**写工作窗口）随工作块一并删除：没有手，也没有工作窗口。
 * 本件**不新增**任何写入口 —— 少了一条。
 *
 * ## 状态码（业务拒绝不是故障，同 `ui-api-r37.ts` 的口径）
 * 本件两条都**自持信封**（`raw:true` ＋ `responseOf`）：
 * - 成功 ⇒ `200` ＋ `{code:'ok', result:{…}}`；
 * - 参数错／缺项／写不进去 ⇒ `400` ＋ `{code, reason}`（**不是 500**）；
 * - 服务端真故障（例如盘上文件坏了）仍照抛 ⇒ `local-service` 的 500。
 *
 * ## 写入口纪律
 * `adapters/ui-api.ts:WRITE_ACTIONS` **一字未动**（仍恰 5 条，`selfcheck/check-code-health.mjs` 按它计数）；
 * 本件的写路由登记在下面的独立常量里（与 `ui-api-r37.ts:R37_WRITE_ACTIONS` 同形）。
 */
import type { ServiceRoute } from './local-service.js';
import type { ClockSource } from '../ports/clock.js';
/** 本件新增的写路由（**不并进 `WRITE_ACTIONS`**：既有门禁按恰 5 条计数）。 */
export declare const COGNITION_WRITE_ACTIONS: readonly string[];
/** 路由配置：钟与两个落点（都可由调用方覆盖 ⇒ 自测／门禁不碰真实运行态）。 */
export interface CognitionRouteConfig {
    readonly clock: ClockSource;
    /** 认知层槽位文件（缺省＝`app/runtime/cognition.json`）。 */
    readonly cognitionPath?: string;
    /** 认知层副状态文件（缺省＝`app/runtime/cognition-side.json`）。 */
    readonly sidePath?: string;
}
/**
 * **两条认知层路由**：读口（她）＋写口（她写便签）。
 *
 * `now` 一律取 `config.clock`（产品钟）；**不**在路由里造时刻——测试时钟由 `/dev/clock` 那套既有机制拨。
 */
export declare function buildCognitionRoutes(config: CognitionRouteConfig): readonly ServiceRoute[];
