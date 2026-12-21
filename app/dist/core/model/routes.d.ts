/**
 * core/model/routes.ts —— **模型路由表**（M1 路由配置化；纯校验＋纯解析）
 *
 * ## 是什么
 * `app/data/model-routes.json` 的**唯一读口**（结构校验、缺件点名报错），并把「路由 id × 用途」解析成
 * **一条可用的腿**（`local-8089`／`cloud-deepseek`／`hybrid` 的两条腿）。造 `Llm` 的活不在本件
 * （`adapters/model/routes.ts`）——本件**只读文件、不连网、不取墙钟、不碰环境变量**（除 `assertRouteKey` 读的是注入的读取器）。
 *
 * ## 三条硬口径（本批 · 任务简报 m1）
 * 1. **三条路由**：`local-8089`（缺省，值不变）／`cloud-deepseek`（`https://api.deepseek.com`，
 *    `apiKeyEnv: DSH_LLM_API_KEY`）／`hybrid`（对话云端／后台本地）。
 * 2. **缺密钥调云端 ⇒ 抛 `model-key-missing`，绝不回退本地**：`assertRouteKey` 是**抛错**，不返回布尔、不换路。
 * 3. **数值不自定**：`limits` 的**唯一事实源是 `app/data/model-limits.json`**；本件把路由表里的 `limits`
 *    当**副本**逐字比对，不等即红（`model-route-config-invalid`）。`timeoutMs`／`maxRetries` 全库无依据
 *    ⇒ 表里是 `null`（＝未载），本件**不补默认值**（`team/spec-stage1.md`：超时秒数「由宿主传入，不发明默认值」）。
 *
 * ## 失败码（字符串码，与 `adapters/world-refusal-code.ts` 同族：`Error.code` 带码）
 * - `model-key-missing`：云端腿的 `apiKeyEnv` 未设／为空。
 * - `model-route-config-invalid`：表结构坏、缺件、额度副本与档位表不等、hybrid 平坦字段与对话腿不等。
 * - `model-route-unknown`：路由 id 或用途不认识（不猜、不取第一个）。
 */
import type { ModelLimitsTable, ModelTier } from '../prompt/budget.js';
/** 路由表文件（仓根相对写法，与 `MODEL_LIMITS_FILE` 同形）。 */
export declare const MODEL_ROUTES_FILE = "app/data/model-routes.json";
/** 缺省路由：**本地**，与改前一致（简报「local-8089（默认不变）」）。 */
export declare const DEFAULT_ROUTE_ID = "local-8089";
/** 用途：对话（用户可见那条）／后台（日记、压缩等）。 */
export type ModelPurpose = 'chat' | 'background';
export declare const MODEL_PURPOSES: readonly ModelPurpose[];
/** 路由形态：本地一条腿／云端一条腿／composed 由两条腿拼。 */
export type ModelRouteKind = 'local' | 'cloud' | 'composed';
/** 失败码（**逐字**；不在别处另写一份取值）。 */
export declare const MODEL_KEY_MISSING = "model-key-missing";
export declare const MODEL_ROUTE_CONFIG_INVALID = "model-route-config-invalid";
export declare const MODEL_ROUTE_UNKNOWN = "model-route-unknown";
/** 模型名解析不出来（本地未设 `modelEnv` 且端点 `/v1/models` 给不出首项 id）时的码。 */
export declare const MODEL_NAME_MISSING = "model-name-missing";
/** 带失败码的错误（`code` 由服务层照抄进信封，与既有细分码同一用法）。 */
export declare class ModelRouteError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
/** 三处额度（字段名逐字取 `app/data/model-limits.json` 的档位字段）。 */
export interface RouteLimits {
    readonly inputBudgetChars: number;
    readonly reserveChars: number;
    readonly maxReplyChars: number;
}
/** 一条路由（表里的**原始声明**；composed 的平坦字段＝对话腿的副本）。 */
export interface ModelRoute {
    readonly id: string;
    readonly label: string;
    readonly kind: ModelRouteKind;
    /** 端点；composed 的平坦字段（＝对话腿）。 */
    readonly endpoint: string;
    /** 端点覆盖的环境变量名（用户自填入口：**环境变量优先**于表值）；`null` ⇒ 只用表值。 */
    readonly endpointEnv: string | null;
    /** 模型名；`null` ⇒ 取 `modelEnv`，再取端点 `/v1/models` 首项（本地）或点名报错。 */
    readonly model: string | null;
    readonly modelEnv: string | null;
    /** **只给变量名**；`null` ⇒ 本路不需要密钥。 */
    readonly apiKeyEnv: string | null;
    /** `null` ＝**未载**（不补默认值）。 */
    readonly timeoutMs: number | null;
    /** `null` ＝**未载**；loader 不重试。 */
    readonly maxRetries: number | null;
    readonly limits: RouteLimits;
    readonly limitsTier: ModelTier;
    /** 是否流式（M2 落实；本件只声明与透出）。 */
    readonly stream: boolean;
    readonly purposes: readonly ModelPurpose[];
    /** composed：用途 → 被组合路由 id；其余为 `null`。 */
    readonly compose: Readonly<Record<ModelPurpose, string> | null>;
    /** composed：用途 → 档位（额度按用途取自档位表）；其余为 `null`。 */
    readonly limitsByPurposeTier: Readonly<Partial<Record<ModelPurpose, ModelTier>> | null>;
    readonly notes: readonly string[];
}
/** 整张路由表（含档位表快照，校验副本用）。 */
export interface ModelRouteTable {
    readonly file: string;
    readonly limitsFile: string;
    readonly defaultRoute: string;
    readonly routes: Readonly<Record<string, ModelRoute>>;
    readonly gaps: readonly string[];
    readonly tiers: ModelLimitsTable;
}
/** 解析出的一条腿：`routeId` 是**表里真正拿来实现**的那条（composed 已落到被组合路由）。 */
export interface RouteLeg {
    readonly purpose: ModelPurpose;
    /** 调用方点的那个 id（可能是 composed）。 */
    readonly askedRouteId: string;
    /** 真正实现这条腿的路由 id。 */
    readonly routeId: string;
    readonly route: ModelRoute;
}
/**
 * **纯解析**：已解析的 JSON → 路由表（结构＋额度副本＋composed 平坦字段全校验）。
 * 负控制可直接喂坏表，不碰盘。
 */
export declare function parseModelRoutes(raw: unknown, tiers: ModelLimitsTable, file?: string): ModelRouteTable;
/** 读盘解析（缺文件即点名抛，不补默认表）。 */
export declare function loadModelRoutes(file?: string, limitsFile?: string): ModelRouteTable;
/** 取一条路由；id 缺省＝`defaultRoute`（**不取 routes 的第一个**）。 */
export declare function routeOf(table: ModelRouteTable, routeId?: string): ModelRoute;
/**
 * 把「路由 id × 用途」解析成一条腿：composed 按 `compose[purpose]` 落��被组合路由；
 * 非 composed 自己实现自己的全部 `purposes`；用途不在该路 `purposes` 里 ⇒ 抛（不猜另一条路）。
 */
export declare function legOf(table: ModelRouteTable, routeId: string | undefined, purpose: ModelPurpose): RouteLeg;
/** 一条腿的额度：composed 按 `limitsByPurposeTier[purpose]`（缺则按被组合路由自己的档），其余按自身档。 */
export declare function limitsOfLeg(table: ModelRouteTable, leg: RouteLeg): RouteLimits;
/** 读密钥的入参（**只读变量名**；默认 `process.env`，测试可注入）。 */
export type EnvReader = (name: string) => string | undefined;
/** 该腿需要的密钥变量名；`null` ⇒ 不需要（本地）。 */
export declare function keyEnvOf(leg: RouteLeg): string | null;
/**
 * **缺密钥即抛 `model-key-missing`（绝不回退本地）**。
 * - 不需要密钥的腿 ⇒ 直接返回（本地）。
 * - 云端腿缺 `apiKeyEnv` 名 ⇒ 配置坏（`model-route-config-invalid`）。
 * - 环境变量未设／为空 ⇒ `model-key-missing`；消息里**只有变量名**，不含密钥内容。
 */
export declare function assertRouteKey(leg: RouteLeg, readEnv: EnvReader): string | null;
/** 可打印的路由摘要（冒烟脚本／报告用；**不含密钥**）。 */
export interface ModelRouteSummary {
    readonly id: string;
    readonly kind: ModelRouteKind;
    readonly endpoint: string;
    readonly model: string | null;
    readonly apiKeyEnv: string | null;
    readonly timeoutMs: number | null;
    readonly maxRetries: number | null;
    readonly limits: RouteLimits;
    readonly limitsTier: ModelTier;
    readonly stream: boolean;
    readonly purposes: readonly ModelPurpose[];
    readonly compose: Readonly<Record<ModelPurpose, string>> | null;
}
/** 列出全部路由（排序稳定：按表内书写顺序）。 */
export declare function listModelRoutes(table: ModelRouteTable): readonly ModelRouteSummary[];
