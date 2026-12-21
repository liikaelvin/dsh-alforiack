/**
 * core/charter/contract.ts —— 〔B0〕**章程契约：形状与校验（纯函数，零 I/O）**
 *
 * ## 出处
 * `docs/plan-memory-v2-mainline.md` §二（目标形状）／§三（断电保底）／§四（新支持库吃得下的条件）／§十 B0：
 * 「章程定义：id/version/steps，每步固定 {id, capability, params, inputs, outputs, onError}；无运行时决策」；
 * 「模块接口：registry capability → handler；请求 {runId,stepId,capability,params,inputs,outputs}；
 *   响应 {status,outputs,errorCode?,retryable?}；未知 capability／版本加载时抛并点名」。
 *
 * ## 三句话
 * 1. **章程是代码里的固定步骤表**：顺序、读哪些文件、写哪些文件、失败怎么办，全部写死；
 *    章程里没有「看情况」，也没有分支表达式 —— 调度器不做运行时决策（见 `scheduler.ts`）。
 * 2. **加载时就把错挑出来**：版本不受支持、步骤 id 重复、`retry` 没写 `maxAttempts`、
 *    用到没注册的能力 ⇒ 当场抛，并**点名**（章程 id／第几步／能力名），不静默跳过。
 * 3. **请求/响应形状固定**：模块之间不传对象、不互相调用；只收请求、写声明过的文件、回信号。
 *
 * ## 本件不做什么
 * 不读盘、不取时钟、不重试、不认识任何具体能力（`memory.pack` 之类只是字符串）。
 * 具体能力在 `registry.ts` 注册，I/O 在 `atomic.ts`／`ledger.ts`，执行在 `scheduler.ts`。
 */
/** 契约版本（形状变化才动；与章程自身的 `version` 是两件事）。 */
export declare const CHARTER_CONTRACT_VERSION = 1;
/**
 * 本代码认的章程版本（加载时逐条对；不在表里 ⇒ 抛并点名）。
 * 〔B6·YEL-6〕加 2：`charter.daypart-tidy` 从五步表变两步表（拆链）后版本升到 2；
 * 1 仍留着读/校验此前落盘的 v1 章程与台账（续跑是否真的能跑，由 `charter-runtime.ts` 的版本闸逐条判）。
 */
export declare const SUPPORTED_CHARTER_VERSIONS: readonly number[];
/** 章程写死的失败处理动作（`docs/plan-memory-v2-mainline.md` §三.5）。 */
export type CharterOnErrorAction = 'block' | 'retry' | 'silent-retry' | 'skip-batch';
/** 全部合法动作（校验用；顺序与文档一致）。 */
export declare const CHARTER_ON_ERROR_ACTIONS: readonly CharterOnErrorAction[];
/**
 * 一步的失败处理。
 * - `block`：失败即停，等下一次 `run`（人／下一批）再试；
 * - `retry`：重试，**每次失败都往 steps.jsonl 记一行 `retry`**（可复盘），用尽后仍按 `block` 停；
 * - `silent-retry`：同上，但**中间失败不记行**（只在 `state.json` 留当前尝试数），只记最终成败；
 * - `skip-batch`：失败即跳过这一步，整轮停下（`skipped-batch`），等下一批一起再试。
 */
export interface CharterOnError {
    readonly action: CharterOnErrorAction;
    /** `retry`／`silent-retry` 必填：总尝试次数（≥1；1 等于不重试）。 */
    readonly maxAttempts?: number;
    /** 两次尝试之间的等待毫秒（≥0；缺省 0）。 */
    readonly backoffMs?: number;
}
/** 章程的一步：能力名 ＋ 参数 ＋ 检查对象（读哪些／写哪些文件）＋ 失败处理。 */
export interface CharterStep {
    readonly id: string;
    readonly capability: string;
    readonly params: Readonly<Record<string, unknown>>;
    /** 声明要读的文件（路径原样交给模块；调度器不解析、不补全）。 */
    readonly inputs: readonly string[];
    /** 声明要写的文件（路径原样交给模块；产出带 `at/runId/stepId/prev`，见 `output.ts`）。 */
    readonly outputs: readonly string[];
    readonly onError: CharterOnError;
}
/** 一本章程：代码模块，不是 JSON/YAML（§九）。 */
export interface CharterDefinition {
    readonly id: string;
    readonly version: number;
    readonly steps: readonly CharterStep[];
}
/** 派给模块的请求（形状固定；多一个字段都不带，模块不许猜）。 */
export interface CharterRequest {
    readonly runId: string;
    readonly stepId: string;
    readonly capability: string;
    readonly params: Readonly<Record<string, unknown>>;
    readonly inputs: readonly string[];
    readonly outputs: readonly string[];
}
/** 模块回的信号状态。 */
export type CharterResponseStatus = 'ok' | 'failed';
/** 模块回的信号。失败**必须带** `errorCode`（台账要可判、可重试判断要有依据）。 */
export interface CharterResponse {
    readonly status: CharterResponseStatus;
    /** 本次真正落到盘上的产出文件（`ok` 时至少要含声明过的产出；`failed` 时可为空）。 */
    readonly outputs: readonly string[];
    readonly errorCode?: string;
    readonly retryable?: boolean;
}
/** 一步允许的总尝试次数（写死在章程里；`block`／`skip-batch` 恒为 1）。 */
export declare function maxAttemptsOf(onError: CharterOnError): number;
/**
 * 校验并冻结一本章程（`unknown` 进，`CharterDefinition` 出；错就抛）。
 *
 * 校验项：id 非空、version 在支持表里、steps 非空、步骤 id 不重复、
 * 每步 capability 非空、params 是对象、inputs/outputs 是字符串数组、
 * `retry`／`silent-retry` 写了 `maxAttempts`、`backoffMs` ≥0。
 */
export declare function validateCharter(input: unknown, source?: string): CharterDefinition;
/**
 * 加载时点名拒绝「章程用到系统没有的能力」（§四「未知项明确拒绝」）。
 * `isKnown` 由注册表给（`registry.ts`），本件不认识任何具体能力。
 */
export declare function assertKnownCapabilities(charter: CharterDefinition, isKnown: (capability: string) => boolean, knownNames?: readonly string[]): CharterDefinition;
/** 校验模块回的信号（形状错 ⇒ 抛；形状错不算业务失败，不当成可重试）。 */
export declare function validateResponse(input: unknown, where: string): CharterResponse;
