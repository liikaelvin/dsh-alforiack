/**
 * adapters/ui-api-absence.ts —— **`GET /absence/traces`**（B-24；`DECISIONS #61`／`#63`／`#66`）
 *
 * ## 端点契约（简报逐字）
 * ```
 * GET /absence/traces?from=&to=
 *   ⇒ { kind:'normal'|'hibernate', traces:[{at, kind:'action'|'dialogue', text}] }
 * 只取 ②动作 ＋ ①里 origin='idle' 的对话；日记内容永不出现
 * kind='hibernate' ⇒ span ≥5 天（读 #60 阈值）；空 ⇒ traces:[]
 * ```
 *
 * ## 三条口径（不发明）
 * 1. **只读**：本路由不写盘、不改任何状态（写侧在 `adapters/absence-wire.ts:appendAbsenceAction`）。
 * 2. **两端缺省不发明**：`from`／`to` 不给 ⇒ 该侧不设界、结局 `normal` 并在读数里写明「判不了冬眠」；
 *    `to` 缺省时才用**注入的钟**（`config.now`，产品入口＝`buildAllRoutes` 那只钟），`from` 缺省时才用
 *    既有的 `lastSeenAt`（`cache/hibernate.json`，`core/hibernate.ts:readState`）——两样都**只搬既有事实**。
 * 3. **参数错 ⇒ 400 ＋ `{code, reason}`**（不是 500：调用方给错参数不是服务端故障；与 `ui-api-r37.ts` 同形）。
 *
 * ## 为什么它不是写入口
 * `WRITE_ACTIONS` 一字未动（仍恰 5 条）；本路由是 `GET`，不进写动作清单。
 */
import type { ServiceRoute } from './local-service.js';
/** 路由名（唯一来源：页面脚本与探测计划都用这一条）。 */
export declare const ABSENCE_TRACES_PATH = "/absence/traces";
/** 路由配置（全部可选；缺省＝产品落点）。 */
export interface AbsenceRouteConfig {
    /** 记忆库（动作记录所在；缺省 `app/runtime/memory.json`）。 */
    readonly memoryFile?: string;
    /** 轮档目录（她说的话所在；缺省 `app/runtime/turns`）。 */
    readonly turnsDir?: string;
    /** 缓存片区根（`lastSeenAt` 所在；缺省 `app/runtime/cache`）。 */
    readonly cacheRoot?: string;
    /** 数据件（冬眠阈值所在；缺省 `app/data/lifecycle-params.json`）。 */
    readonly paramsFile?: string;
    /** 现在是几刻（epoch 秒）：`to` 缺省时才用，缺了就**不用**（不取系统钟）。 */
    readonly now?: () => number;
}
/** **`GET /absence/traces`**（只读）。 */
export declare function buildAbsenceRoutes(config?: AbsenceRouteConfig): readonly ServiceRoute[];
