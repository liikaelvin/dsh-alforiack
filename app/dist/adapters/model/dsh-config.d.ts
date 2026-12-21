/**
 * adapters/model/dsh-config.ts —— **模型配置的唯一读口：依赖 DSH，不写死端点与模型名**（`R23`）
 *
 * ## 所有者裁定（逐字）
 * 「模型配置依赖dsh得了」 ⇒ 改前三处写死的 `http://127.0.0.1:8089/v1/chat/completions`
 * （`adapters/model/routes.ts` 的缺省路由、`adapters/snapshot-entry.ts` 的 `LOCAL_MEMORY_MODEL_ENDPOINT`、
 * `cli/product-model.ts` 的 `PRODUCT_MODEL_ENDPOINT`）**不再当真实端点**，一律经本件在运行时取。
 *
 * ## 优先级（**顺序即口径**）
 * 1. **env**：`DSH_LLM_BASE_URL`（baseUrl）／`DSH_LLM_MODEL`（模型 id）——有就用。
 *    兼容旧读点：模型名另认 `DSH_LOCAL_MODEL_GGUF`（`cli/turn-local.ts`／`adapters/snapshot-entry.ts`
 *    改前既有读点，**排在 `DSH_LLM_MODEL` 之后**）；baseUrl 另认 `DSH_LLM_ENDPOINT` 之外的
 *    `DSH_LLM_BASE_URL`（不认别的变量，避免与云端路由 `DSH_LLM_ENDPOINT` 混用）。
 * 2. **DSH profile**：`<home>/.dsh/profiles/<name>/cordis.yml` 里 `local-dsh` 这个 provider 的
 *    `baseURL` 与 `models[].id`。`DSH_PROFILE` 指定单个 profile（**指定了就只看它**，不存在即 gap＋抛错）；
 *    未指定 ⇒ 按目录名排序扫，取**第一个**解析出 `local-dsh` 的 profile。
 *    解析失败（文件缺／没有 `local-dsh`／没有 `baseURL`／`models` 空）⇒ **记 gap、不猜**，继续下一个；
 *    一个都没有 ⇒ 抛错并**点名缺什么**。
 * 3. **都没有 ⇒ 抛 `DshConfigError`**（`code='dsh-model-config-missing'`）。
 *    **绝不静默回退 8089**：本件里没有任何 `8089` 字面量，也不读路由表的 `endpoint` 兜底。
 *
 * ## 只读
 * 本件**只读** DSH profile（`readFileSync`），**不写、不改** DSH 配置，不建文件、不起进程。
 *
 * ## 〔R38〕模型改走云端：**本件也是云端 key 的唯一读口**
 * 所有者裁定：「以后就不走本地了，7B 属实不够用。」「我觉得可以。」（采纳 A：走 DSH 已有凭据）
 *
 * - **开关**：`PRODUCT_MODEL_TARGET=cloud|local`（**缺省 cloud**）。`cloud` ⇒ 本件取云端 provider
 *   （`deepseek`）的 baseURL／model／key；`local` ⇒ 走上面那套 `local-dsh` 老路（无 key）。
 * - **云端 baseURL／model**：env（`DSH_LLM_BASE_URL`／`DSH_LLM_MODEL`）→ DSH profile 的
 *   `agent-default-model` 那条（`config.provider` 以 `deepseek` 开头时取其 `model`）→ **内置常量**
 *   （`https://api.deepseek.com/v1` ＋ `deepseek-flash`）。**模型名不发明**：内置常量就是 DSH 的
 *   默认目录首项（`/v1/models` 实探 200，`deepseek-flash`＝DeepSeek-V4.1-Flash）。
 *   ⚠️ 内置常量给的是 **OpenAI 兼容根 `/v1`**（本产品说的是 `POST /v1/chat/completions`）；
 *   DSH 官方 Messages 根是 `https://api.deepseek.com/anthropic`（`dsh-llm-deepseek` 的 `PUBLIC_BASE_URL`），
 *   协议不同，本件**不用**它（见 `_tmp/r38/probe.md`）。
 * - **云端 key**：env `DSH_LLM_API_KEY` → `<home>/.dsh/.credentials.yaml` 的
 *   `refs.DEEPSEEK_API_KEY`（DSH 的 `dsh-credentials-local` 把 refs 存成**明文标量**，无解密层；
 *   另认 `records` 里 `kind: api-key` 的 `key:` 字段）→ **抛 `dsh-model-key-missing`**（点名缺什么）。
 *   **缺 key 就抛，绝不静默回退本地**（`PRODUCT_MODEL_TARGET` 只有显式 `local` 才走 8089）。
 * - **key 的三不**：不进 `DshModelConfig`、不进任何读数（`dshModelReading`／`dshModelReadingJson`）、
 *   不进错误消息。取 key 只有一个出口 `readDshModelApiKey()`，调用方只许把它写进 `authorization` 头。
 * - 只读：本件对 `.credentials.yaml` **只读**（`readFileSync`），不写、不备份、不改权限。
 *
 * ## 不做的事（如实登记）
 * - 不解析 `cordis.patch.yml`（那是补丁面，含 `!!js` 表达式）：只读主配置 `cordis.yml`。
 * - 不校验端点可达性（连不通由 `adapters/model-local-endpoint.ts` 的报错可见）。
 * - 一个 profile 里 `models` 有多条时：优先取与 `DSH_LOCAL_MODEL_GGUF` 同名（basename 相同）的那条，
 *   否则取**第一条**，并把「共 N 条、取了第 1 条」写进 `gaps`（**不静默挑**）。
 * - 不解析 DSH 的 `records` 里 `kind: grant`（那是 `deepseek-account` 的登录 grant，不是 API key，
 *   它走 `x-dsh-auth-token`＋Messages 协议，本产品的 OpenAI 兼容路用不了）：遇到只记 gap，不拿它顶。
 */
/** 失败码（调用方只需认这一个常量）。 */
export declare const DSH_CONFIG_MISSING = "dsh-model-config-missing";
/** 〔R38〕云端 key 取不到的失败码（**只有这一种表示**：抛，不回退本地）。 */
export declare const DSH_KEY_MISSING = "dsh-model-key-missing";
/** 〔R38〕`PRODUCT_MODEL_TARGET` 给了不认识的值。 */
export declare const DSH_TARGET_INVALID = "dsh-model-target-invalid";
/** 「配置读不到」的唯一错误类型：`missing` 是**缺哪一项**，`gaps` 是**扫过的每一处为什么不行**。 */
export declare class DshConfigError extends Error {
    readonly missing: readonly string[];
    readonly gaps: readonly string[];
    readonly code = "dsh-model-config-missing";
    constructor(message: string, missing: readonly string[], gaps: readonly string[]);
}
/** 〔R38〕云端的 key 取不到（**消息里只有键名与文件路径，绝无 key 内容**）。 */
export declare class DshKeyError extends Error {
    readonly gaps: readonly string[];
    readonly code = "dsh-model-key-missing";
    constructor(message: string, gaps: readonly string[]);
}
/** 〔R38〕`PRODUCT_MODEL_TARGET` 不是 `cloud`／`local`。 */
export declare class DshTargetError extends Error {
    readonly code = "dsh-model-target-invalid";
    constructor(message: string);
}
/** 一项配置从哪来（读数用）。〔R38〕多一个 `builtin`＝本件里的内置常量（只在云端缺省时用）。 */
export type DshSource = 'env' | 'profile' | 'builtin';
/** 〔R38〕产品模型的目标：`cloud`（缺省，DSH 凭据）／`local`（本机 8089，旧路）。 */
export type ModelTarget = 'cloud' | 'local';
/** 解析结果（**不含任何密钥**；只给 key 的来源与「在不在」，值另走 `readDshModelApiKey`）。 */
export interface DshModelConfig {
    /** 〔R38〕目标（`cloud`｜`local`；缺省 `cloud`）。 */
    readonly target: ModelTarget;
    /** 〔R38〕provider：云端＝`deepseek`；本地＝`local-dsh`。 */
    readonly provider: string;
    /** 归一过的 baseUrl（去尾 `/`；云端如 `https://api.deepseek.com/v1`）。 */
    readonly baseUrl: string;
    /** OpenAI 兼容对话端点＝`baseUrl + '/chat/completions'`。 */
    readonly endpoint: string;
    readonly baseUrlSource: DshSource;
    /** 模型 id（本地**原样**透出：profile 里是权重完整路径，本件不改写；云端是云端模型 id）。 */
    readonly model: string;
    readonly modelSource: DshSource;
    /** 用到的 profile 配置文件（env／builtin 来源时为 `null`）。 */
    readonly profileFile: string | null;
    /** 〔R38〕key 从哪来（本地路恒 `null`）。**值不在这里**。 */
    readonly keySource: 'env' | 'dsh-credentials' | null;
    /** 〔R38〕key 在不在（云端路解析成功 ⇒ 恒 `true`；本地路恒 `false`）。 */
    readonly keyPresent: boolean;
    /** 〔R38〕读过的凭据文件路径（云端路才非 `null`；只是路径）。 */
    readonly credentialsFile: string | null;
    /** 扫过但不用的每一处为什么不行（如实登记）。 */
    readonly gaps: readonly string[];
}
/** 读口入参（负控制／联调可注入）。 */
export interface DshConfigOptions {
    /**
     * **不读** `DSH_LLM_API_KEY` 环境变量（产品侧一律 `true`）。
     *
     * 所有者 2026-12-05：「把这个系统环境变量删掉：不该用。」
     * 隐式入口最坑：系统里一个失效的旧 Key 会静默盖掉有效凭据，表现成「世界拒绝/她不出声」，
     * 而产品配置页里看不出来。所以产品只认两条：**页面里填的**（`state/preferences.json`）
     * 与 **DSH 凭据文件**；系统环境变量不再参与。
     */
    readonly ignoreEnvKey?: boolean;
    /** 读环境变量（缺省＝`process.env`）。 */
    readonly readEnv?: (name: string) => string | undefined;
    /** profiles 根目录（缺省＝`DSH_PROFILES_DIR`，再缺省＝`<home>/.dsh/profiles`）。 */
    readonly profilesRoot?: string;
    /** 用户主目录（缺省＝`USERPROFILE`／`HOME`；两者都缺 ⇒ gap＋抛错，不猜）。 */
    readonly home?: string;
    /** 〔R38〕凭据文件（缺省＝`DSH_CREDENTIALS_FILE`，再缺省＝`<dshHome>/.credentials.yaml`）。 */
    readonly credentialsFile?: string;
}
/** 目标开关（`cloud` 缺省｜`local`）。 */
export declare const MODEL_TARGET_ENV = "PRODUCT_MODEL_TARGET";
/** 云端 key 的 env（优先于 DSH 凭据）。 */
export declare const CLOUD_KEY_ENV = "DSH_LLM_API_KEY";
/** DSH 凭据里这条 ref 的名字（`dsh-credentials-local` 的 refs 是明文标量）。 */
export declare const CLOUD_KEY_REF = "DEEPSEEK_API_KEY";
/** 云端 provider 名（读数用；DSH profile 里 `deepseek-account`／`deepseek-official` 都归这一个）。 */
export declare const CLOUD_PROVIDER_ID = "deepseek";
/** 云端 OpenAI 兼容根（DSH 的 `/v1/models` 实探 200，见 `_tmp/r38/probe.md`）。 */
export declare const CLOUD_BASE_URL_BUILTIN = "https://api.deepseek.com/v1";
/** 云端缺省模型＝DSH 默认目录首项（`deepseek-flash`；profile 的 `agent-default-model.model` 也是它）。 */
export declare const CLOUD_MODEL_BUILTIN = "deepseek-flash";
/** baseUrl 归一：去尾 `/`；若给的是整条对话端点，取前面的 base 部分。 */
export declare function normalizeBaseUrl(raw: string): string;
/** baseUrl → OpenAI 兼容对话端点（已是整条端点就原样）。 */
export declare function endpointOf(baseUrl: string): string;
/** 配置读数一行（**不抛**；读不到就把抛错原文写进来）。**不含 key 任何片段／长度**。 */
export declare function dshModelReading(options?: DshConfigOptions): string;
/** 〔R38〕结构化读数（任务口径：`{ target, provider, baseURL, model, keySource, keyPresent }`）——**零密钥**。 */
export interface DshModelReading {
    readonly target: string;
    readonly provider: string | null;
    readonly baseURL: string | null;
    readonly model: string | null;
    readonly keySource: 'env' | 'dsh-credentials' | null;
    readonly keyPresent: boolean;
    readonly error: string | null;
}
/** 结构化读数（**不含 key**；读不到就把 `error` 填上，不抛）。 */
export declare function dshModelReadingObject(options?: DshConfigOptions): DshModelReading;
/** 启动时记一条读数（写出交给调用方：stdout／日志都行）。 */
export declare function writeDshModelReading(write: (line: string) => void, options?: DshConfigOptions): string;
/** 目标开关（缺省 `cloud`；不认识的值 ⇒ `DshTargetError`，不猜）。 */
export declare function targetOf(readEnv: (name: string) => string | undefined): ModelTarget;
/**
 * 解析模型配置。**读不到就抛**（`DshConfigError`／`DshKeyError`），不返回 `null`、不给默认值。
 * - `PRODUCT_MODEL_TARGET=local` ⇒ env → profile 的 `local-dsh` → 抛错（R23 老路）。
 * - 否则（缺省 `cloud`）⇒ env → profile 的 `agent-default-model` → 内置常量；**key 取不到即抛**。
 */
export declare function resolveDshModelConfig(options?: DshConfigOptions): DshModelConfig;
/** 〔R38〕**key 的唯一出口**：env `DSH_LLM_API_KEY` → DSH 凭据 → 抛 `dsh-model-key-missing`。
 *  调用方只许把它写进 `authorization` 头；**不许打印、不许写读数、不许放进错误消息**。 */
export declare function readDshModelApiKey(options?: DshConfigOptions): {
    readonly key: string;
    readonly source: 'env' | 'dsh-credentials';
};
