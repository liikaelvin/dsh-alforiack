/**
 * core/request-dispatch.ts —— **请求调度器**：单队列 ＋ 依赖版本对齐等待 ＋ 幂等 ＋ 审计
 *
 * ## 口径（所有者 2026-12-07）
 * 「版本冲突**由调度器等待依赖版本对齐**避免，不用 `ifVersion`／文件锁」。
 * - 请求一条一条过（单队列）⇒ 本机永远只有一个写手，不需要锁；
 * - 步骤可以声明 `requires`（文件／段／版本）⇒ 调度器等这些版本**到齐/更新到所需版本**再执行；
 * - 等不到（过 deadline）⇒ `dependency-timeout`，点名哪几个键没到、现在是多少；
 * - 幂等键：同一个 `idempotencyKey` 再来 ⇒ 直接返回第一次的结果（不重复执行，审计里记 `idempotent: true`）；
 * - 审计：每次派发一行（谁、什么 id、什么动作、成没成、等了多久）；注入的 sink 收，纯数据、不写盘。
 *
 * ## 纪律
 * - **零 I/O、零时钟**：`now`／`sleep`／版本源／执行器全部注入（产品侧接 `setTimeout` 与 `seq`／游标／文件 hash）；
 * - **不忙轮询**：等待是「读一次版本 → 不对就 `sleep(退避)` → 再读」，退避从 5ms 起、翻倍到 100ms 封顶；
 * - **不抛**：失败折成 `ExternalResponse.error`（与协议件同一个失败形状）；执行器抛 ⇒ `internal`（没被吞）。
 */
import { type ExternalRequest, type ExternalResponse, type RequestErrorCode } from './request-protocol.js';
import type { ToolCall } from './tools/model-tools.js';
/** 版本源：给一个键，回它现在的版本号（`null` ＝还没有这一版）。 */
export interface VersionSource {
    readonly versionOf: (key: string) => number | null;
}
/** 执行器：把翻好的工具调用或只读请求变成 `{data, receipt}`；拒绝就抛带 `code` 的错。 */
export interface RequestExecutorResult {
    readonly data: unknown;
    readonly receipt: string;
    readonly versions?: Readonly<Record<string, number>>;
}
export interface RequestExecutor {
    readonly execute: (request: ExternalRequest, call: ToolCall | null, versions: Readonly<Record<string, number>>) => Promise<RequestExecutorResult> | RequestExecutorResult;
}
/** 审计一行（R5；字段够核「谁发的、成没成、等了多久、是不是重复」）。 */
export interface RequestAuditEntry {
    readonly at: number;
    readonly id: string;
    readonly actor: ExternalRequest['actor'];
    readonly op: string;
    readonly target: string;
    readonly ok: boolean;
    readonly code: RequestErrorCode | null;
    readonly idempotent: boolean;
    readonly waitedMs: number;
    readonly durationMs: number;
    readonly unmet: readonly string[];
}
export interface RequestDispatcherOptions {
    /** 版本源（每次等待重新取一次 ⇒ 能看见刚落盘的版本）。 */
    readonly versions: () => VersionSource;
    /** 当前时刻（epoch 秒，小数允许）。 */
    readonly now: () => number;
    /** 睡一下（产品侧＝`setTimeout`；测试侧＝可控）。 */
    readonly sleep: (milliseconds: number) => Promise<void>;
    readonly executor: RequestExecutor;
    /** 审计 sink（缺省：不留）；不抛。 */
    readonly audit?: (entry: RequestAuditEntry) => void;
    /** 请求没给 deadline 时的补时（秒）。缺省 30。 */
    readonly defaultDeadlineSeconds?: number;
    /** 依赖等待的退避（毫秒）。缺省 5 → 100。 */
    readonly backoff?: {
        readonly firstMs?: number;
        readonly maxMs?: number;
    };
}
export interface RequestDispatcher {
    /** 派一条请求（内部串行；永不 reject）。 */
    readonly dispatch: (raw: unknown) => Promise<ExternalResponse>;
    /** 只等依赖、不执行（提示词渲染那条路用：等情绪／情感／记忆／信念对齐）。 */
    readonly waitFor: (requires: readonly {
        readonly key: string;
        readonly minVersion?: number;
    }[], deadline: number) => Promise<{
        readonly ok: boolean;
        readonly versions: Readonly<Record<string, number>>;
        readonly unmet: readonly string[];
    }>;
    /** 审计快照（只读；最近 200 条）。 */
    readonly auditLog: () => readonly RequestAuditEntry[];
    /** 队列里还剩几件（读数）。 */
    readonly pending: () => number;
}
/**
 * 造一个调度器。**同一实例内串行**：`dispatch` 一个接一个（版本等待也在队列里，
 * 所以「前一件写完、后一件看见新版本」是自然结果，不需要锁）。
 */
export declare function createRequestDispatcher(options: RequestDispatcherOptions): RequestDispatcher;
