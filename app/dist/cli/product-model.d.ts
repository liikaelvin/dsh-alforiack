/**
 * cli/product-model.ts —— **产品模型口（真模型）**：端点与模型名**在运行时经 DSH 配置取**
 *
 * ## 它是什么
 * 给**产品入口**（`cli/ui-shell.ts`／`cli/mobile-client-smoke.ts`／`cli/debug-page.ts`／`cli/stage107.ts`／
 * `cli/turn-local.ts`）用的一个 `Llm`：**不注入桩**，直连**DSH 配置里那个**本地模型端点。
 *
 * ## 口径（本批：产品路径一律真模型；桩只出现在负控制脚本）
 * - 〔R23〕**端点不再写死**（所有者裁定「模型配置依赖dsh得了」）：一律经
 *   `adapters/model/dsh-config.ts` 在运行时取——env `DSH_LLM_BASE_URL`／`DSH_LLM_MODEL` →
 *   DSH profile 的 `local-dsh`（`~/.dsh/profiles/<profile>/cordis.yml`）→ **抛 `dsh-model-config-missing`**。
 *   下面那个 `PRODUCT_MODEL_ENDPOINT` 自此**只作缺省说明**（历史字面量，不是真实端点）；
 *   **读不到就抛，绝不静默回退 8089**。
 * - 〔R38〕**缺省改走云端**（`PRODUCT_MODEL_TARGET` 缺省 `cloud`）：云端 provider `deepseek`，
 *   baseURL／model 从 env → DSH profile → 内置常量取；key 从 DSH 凭据取（`readDshModelApiKey`），
 *   **只拼进 `authorization` 头**（绝不打印／落盘／进读数）。`PRODUCT_MODEL_TARGET=local` 才走 8089 老路。
 * - **模型名不发明**：显式入参 → `dsh-config`（env／profile）→ 都没有才第一次真调用时问端点的
 *   `GET /v1/models` **首项 id**（真名，取自模型服务自己的列表）；取不到 ⇒ 抛（可见失败），**不猜、不退回桩**。
 * - **懒**：构造时**不发任何请求、不读配置**；第一次 `complete()` 才解析配置并建内层 `Llm`
 *   （只读页面类入口根本不调模型 ⇒ 零网络、零配置依赖）。
 * - **不是桩**：不暴露 `received` 记录数组（`adapters/model-route.ts:assertProductLlm` 判的桩形状）；
 *   失败只有一种表示＝`Promise` reject。
 * - **毫秒源由宿主给**：本件不读真实钟，`nowMilliseconds` 一律由调用方注入（截止检查用）。
 */
import type { Llm } from '../ports/llm.js';
/** **缺省说明**（历史字面量；本件**不再拿它建 `Llm`**）：真实端点由 `adapters/model/dsh-config.ts` 运行时给。 */
export declare const PRODUCT_MODEL_ENDPOINT = "http://127.0.0.1:8089/v1/chat/completions";
/** 造产品模型口要什么（**只有宿主能给的三样**；端点／名字有省缺时才经 DSH 配置取）。 */
export interface ProductModelOptions {
    /** 端点（省缺＝`dsh-config` 的 `baseUrl + /chat/completions`；读不到 ⇒ 抛）。 */
    readonly endpoint?: string;
    /** 模型名（省缺＝`dsh-config` 的模型 id，再省缺＝端点的 `/v1/models` 首项）。 */
    readonly model?: string;
    /** 毫秒墙钟（截止检查用；宿主注入）。 */
    readonly nowMilliseconds: () => number;
}
/** 产品模型口：**懒建**的真模型 `Llm`（第一次 `complete()` 才解析 DSH 配置并连端点）。
 *
 *  〔B-14 之后·量速〕每次调用往 stderr 打一行读数 `[model-timing] #n elapsed=…ms prompt=… chars out=… chars`：
 *  一轮对话到底调了几次模型、每次多久，靠这一行看（`serve` 的 stderr 会被启动器收进 `state/logs/node.err.log`）。
 *  只加读数，不改调用语义。 */
export declare function createProductModel(options: ProductModelOptions): Llm;
/** 把思考等级套到一只 `Llm` 上：**只补缺省**（请求自己带了 `reasoningEffort` 就不覆盖）。 */
export declare function withReasoningEffort(model: Llm, effort: 'low' | 'medium' | 'high'): Llm;
/** 配置页的「思考等级」→ 请求里的 `reasoning_effort`；认不出／「默认」⇒ `undefined`（不带字段）。 */
export declare function reasoningEffortOf(raw: string | undefined): 'low' | 'medium' | 'high' | undefined;
