import type { ServiceRoute } from './local-service.js';
import type { Llm } from '../ports/llm.js';
import type { ClockSource } from '../ports/clock.js';
import type { InitSession } from './ui-api-world-types.js';
/** 本单新增的写路由（**不并进 `WRITE_ACTIONS`**：既有门禁按恰 5 条计数，见文件头）。 */
export declare const R37_WRITE_ACTIONS: readonly string[];
export interface R37RouteConfig {
    /** 模型口（产品入口传 `createProductModel`：端点与模型名在运行时经 DSH 配置取）。 */
    readonly llm: Llm;
    readonly clock: ClockSource;
    /** 记忆库落点（缺省＝产品读口 `app/runtime/memory.json`）。 */
    readonly memoryPath?: string;
    /** 认知层落点（缺省＝`app/runtime/ cognition.json`：`init-render.ts` 的既有落点）。 */
    readonly cognitionPath?: string;
    /**
     * 〔R50〕初始化会话（**可选**；给了才把 `/init/profile` 当次算出的那一份存进 `session.initProfile`）。
     * 为什么存会话而不是落盘：`/init/profile` 现在就能被反复调（改滑条就重算），落盘点是**确认那一刻**
     * （`POST /init/confirm` 写断面 `initParams`，见 `core/init/init-params.ts`）——
     * 与「建档 → 确认」的既有次序一致（草稿在确认时提升为断面）。
     * 不给（既有调用方）⇒ 行为与改前逐字相同：只算、不留痕。
     */
    readonly session?: InitSession;
}
/** 造三条后端路由 ＋ 一条只读查回。 */
export declare function buildR37Routes(config: R37RouteConfig): readonly ServiceRoute[];
/**
 * `GET /init/profile` 的 query ⇒ 与 `POST` 同一份 body 形状（**适配层转换**）：
 * 嵌套字段（`axes`／`user`／`world`）收 JSON 串；`identityTags`／`callTags` 收逗号分隔或 JSON 串；
 * `ageAtBirth` 收数字串。**缺的字段一律不补**（缺就是缺，由 `profileOf` 点名拒）。
 */
export declare function bodyOfQuery(query: Readonly<Record<string, string>>): Record<string, unknown>;
/** 认知层落点（读数用：报告与页面读回都引这一格，不另抄字面量）。 */
export declare const R37_COGNITION_STORE_FILE = "app/runtime/cognition.json";
