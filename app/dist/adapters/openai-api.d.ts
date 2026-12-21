/**
 * adapters/openai-api.ts —— **把既有对话链包成 OpenAI 兼容端点**（run R24；适配层）
 *
 * ## 为什么有本件（所有者裁定逐字）
 * 「该落实到产品的要落实。同时这一轮你想办法在dsh里面构建出相应的部分。」
 * ⇒ 产品已有的那条链（`POST /turn` → `createSignalBridge` → `main.pump()` → `runTurnRound`：装状态
 * 〔断面＋感情＋记忆〕→ 表达层渲染两段 → 调底层模型 → 写回轮档/断面）**原样**对外提供成 OpenAI 形状，
 * 让 DSH 能把它当**一个 provider / 一个模型**用。
 *
 * ## 纪律（逐条落地，不是口号）
 * - **不新写一套说话逻辑**：本文件**零**说话实现——`turn` 是调用方注入的**同一个** `turnForOpenAi`
 *   （`adapters/ui-api.ts` 里对 `turnHandler` 的一层收窄），与 `POST /turn` 同一条链、同一份读数。
 * - **不改表达层与判据**：两段提示词仍由 `core/reply.ts`＋`core/expression/**` 渲染；本件只**回读**它们
 *   （`readings.reply.expressionPrompt`／`expressionGap`，R24 新加的两格只读读数）。
 * - **不发明截止时刻**：OpenAI 请求里没有"预算"这一格 ⇒ 由**宿主**（`cli/serve.ts`）给
 *   `deadlineSeconds`，本件只用它算绝对时刻（与 `/turn` 的 `deadlineEpochSeconds` 同口径）。
 * - **只读模型身份**：底层模型是谁从 `adapters/model/dsh-config.ts` 现读（读不到就如实写进读数，不猜）。
 *
 * ## 两条路由（本件唯一新增的 HTTP 面）
 * | 路由 | 作用 | 形状 |
 * |---|---|---|
 * | `GET /v1/models` | 列出本产品这一个模型 id | OpenAI `{object:'list', data:[{id, object:'model', …}]}` |
 * | `POST /v1/chat/completions` | 收 OpenAI 形状 ⇒ 走既有链 ⇒ 回 OpenAI 形状 | `choices[0].message.content` |
 *
 * ## 鉴权（**不新增未鉴权面**）
 * 两条路由**都要 `Authorization: Bearer <sessionToken>`**（`adapters/local-service.ts` 的既有鉴权，
 * `UNAUTH_ROUTES` 一字未动）。DSH 侧把同一个 token 写进 provider 的 `headers.Authorization` 即可。
 *
 * ## 非标准扩展（只增不改）
 * 响应里多一个 `product` 只读块：这次用的**表达层两段**原文／缺口、底层模型（id／端点／来源）、耗时。
 * OpenAI 客户端忽略未知字段 ⇒ 不影响兼容性；它是本单「必交读数」的落点。
 */
import type { ClockSource } from '../ports/clock.js';
import type { ServiceRoute } from './local-service.js';
import type { OpenAiTurnReadout } from './ui-api.js';
/** 一轮对话的注入口（**唯一实现**由调用方给：`turnForOpenAi`）。 */
export type OpenAiTurnRunner = (input: {
    readonly sentence: string;
    readonly deadlineEpochSeconds: number;
}) => Promise<OpenAiTurnReadout>;
/** 造两条 OpenAI 兼容路由要什么（全部由宿主给，本件不兜默认值）。 */
export interface OpenAiRouteConfig {
    /** 本产品对外的模型 id（DSH provider 的 `models[].id`，由宿主定）。 */
    readonly modelId: string;
    /** 宿主给的每轮预算（秒）：绝对截止时刻＝读钟＋它（与 `/turn` 的 `deadlineEpochSeconds` 同口径）。 */
    readonly deadlineSeconds: number;
    readonly clock: ClockSource;
    /** **既有链**（`turnForOpenAi`）：本件不实现说话。 */
    readonly turn: OpenAiTurnRunner;
    /** 归属（OpenAI `owned_by`；可选，缺省＝`lan-anan`）。 */
    readonly ownedBy?: string;
}
/** 「用户这句话」＝`messages` 里**最后一条** `role:'user'` 的文本（OpenAI 形状的唯一口径；没有 ⇒ 抛）。 */
export declare function lastUserSentenceOf(body: unknown): string;
/**
 * 造两条 OpenAI 兼容路由（`GET /v1/models`、`POST /v1/chat/completions`）。
 *
 * ⚠️ 本函数**不挂**鉴权豁免：两条都要 Bearer（`local-service.ts` 的既有口径）。
 */
export declare function buildOpenAiRoutes(config: OpenAiRouteConfig): readonly ServiceRoute[];
