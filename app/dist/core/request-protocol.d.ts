/**
 * core/request-protocol.ts —— **外部请求契约**（纯函数、零 I/O、零时钟）
 *
 * ## 口径（所有者 2026-12-07）
 * 「外部不直接动文件，只发标准请求；本机收到后按权限执行」。
 * - 外部（模型／UI／DSH 会话／插件）只交 `{id, actor, op, target, payload, requires?, idempotencyKey?, deadline?}`；
 * - **请求里没有文件路径**：`target` 是命名空间，`op` 是 read／write／list／delete；
 * - 权限在**本件**判一次：未知 target／op、只读目标被写、路径形状的 payload ⇒ 当场拒并点名（不回退、不猜）。
 *
 * ## 这一件不做什么
 * 不执行、不排队、不等待、不审计——那些在 `core/request-dispatch.ts`。
 * 本件只回答一个问题：**这条请求合不合法、翻成哪一次既有工具调用**。
 *
 * ## 为什么翻成「既有工具调用」
 * 模型四件工具（`edit_cognition`／`memory.recall`／`cognition.read`／`diary.read`）已经带权限表与
 * 「先读后写」；请求面若自己再写一套落盘，就是第二条写路（写入口会从 5 变 6）。所以写请求只允许翻成
 * `edit_cognition` 的那几个 type，读请求翻成三件只读工具——**权限仍由工具自己的表判**，这里只判范围。
 */
import type { ToolCall } from './tools/model-tools.js';
/** 谁在发请求（R5：审计里要能认出调用者）。 */
export declare const REQUEST_ACTORS: readonly ["model", "ui", "dsh", "plugin"];
export type RequestActor = (typeof REQUEST_ACTORS)[number];
/** 动作（R2）。 */
export declare const REQUEST_OPS: readonly ["read", "write", "list", "delete"];
export type RequestOp = (typeof REQUEST_OPS)[number];
/**
 * 命名空间（R2：**不是路径**）。`runtime`／`system` 之类**不在表里** ⇒ 任何请求都碰不到。
 *
 * `writable` 的口径（R3）：写只落既有工具写范围——认知层（`edit_cognition` 的 note／diary／self／user／
 * relation／… 那几个 type）；`memory`／`world`／`archive`／`settings`／`state` 只读。
 */
export declare const REQUEST_TARGETS: {
    readonly memory: {
        readonly ops: readonly ["read", "list"];
        readonly tool: "memory.recall";
        readonly writable: false;
    };
    readonly diary: {
        readonly ops: readonly ["read", "list"];
        readonly tool: "diary.read";
        readonly writable: false;
    };
    readonly cognition: {
        readonly ops: readonly ["read", "list", "write", "delete"];
        readonly tool: "cognition.read";
        readonly writable: true;
    };
    readonly world: {
        readonly ops: readonly ["read"];
        readonly tool: null;
        readonly writable: false;
    };
    readonly archive: {
        readonly ops: readonly ["read", "list"];
        readonly tool: null;
        readonly writable: false;
    };
    readonly settings: {
        readonly ops: readonly ["read"];
        readonly tool: null;
        readonly writable: false;
    };
    readonly state: {
        readonly ops: readonly ["read"];
        readonly tool: null;
        readonly writable: false;
    };
};
export type RequestTarget = keyof typeof REQUEST_TARGETS;
/** 失败码（R5：失败码可见）。 */
export declare const REQUEST_ERROR_CODES: readonly ["bad-request", "unknown-target", "unknown-op", "forbidden", "path-in-payload", "dependency-timeout", "executor-rejected", "internal"];
export type RequestErrorCode = (typeof REQUEST_ERROR_CODES)[number];
/** 依赖声明（R4：调度器等到这些版本**对齐**再执行）。 */
export interface RequestRequirement {
    /** 版本键：`cache:<owner>`／`file:<相对路径>`／`seq`／`cursor`（由版本源解释，见 dispatch）。 */
    readonly key: string;
    /** 至少到这一版（缺省 1）。 */
    readonly minVersion?: number;
}
/** 一条请求（R1）。 */
export interface ExternalRequest {
    readonly id: string;
    readonly actor: RequestActor;
    readonly op: RequestOp;
    readonly target: string;
    readonly payload?: Readonly<Record<string, unknown>>;
    readonly requires?: readonly RequestRequirement[];
    readonly idempotencyKey?: string;
    /** 绝对截止时刻（epoch 秒）；缺省由调度器给。 */
    readonly deadline?: number;
}
/** 响应（R1）。 */
export interface ExternalResponse {
    readonly ok: boolean;
    readonly data: unknown;
    readonly receipt: string;
    readonly versions?: Readonly<Record<string, number>>;
    readonly error?: {
        readonly code: RequestErrorCode;
        readonly message: string;
    };
}
/** 校验结论：合法 ⇒ 归一化请求＋它翻成的那次工具调用（只读目标 `tool:null` ⇒ 无执行器，由适配层答）。 */
export type RequestValidation = {
    readonly ok: true;
    readonly request: ExternalRequest;
    readonly call: ToolCall | null;
} | {
    readonly ok: false;
    readonly code: RequestErrorCode;
    readonly message: string;
};
/** 失败响应（唯一的失败形状）。 */
export declare function requestErrorOf(code: RequestErrorCode, message: string): ExternalResponse;
/** 成功响应（唯一的成功形状）。 */
export declare function requestOkOf(data: unknown, receipt: string, versions?: Readonly<Record<string, number>>): ExternalResponse;
export declare function pathLikeIn(value: unknown, key?: string): string | null;
/**
 * 校一条请求并翻成工具调用（R1／R2／R3／R8）。
 *
 * 翻法（**只翻、不猜**）：
 * - `memory` read/list ⇒ `memory.recall{keyword}`（payload.keyword 必填）；
 * - `diary` read/list ⇒ `diary.read{from,to,keyword}`（可选字段原样带）；
 * - `cognition` read/list ⇒ `cognition.read{part}`；
 * - `cognition` write/delete ⇒ `edit_cognition{type,action,...}`（type 必须是工具表里的那几栏；
 *   write ⇒ action=write／text；delete ⇒ action=delete／id；**先读后写仍由工具执行器判**）；
 * - `world`／`archive`／`settings`／`state` read ⇒ 没有工具可翻（`call:null`，由适配层只读作答）。
 */
export declare function validateRequest(raw: unknown): RequestValidation;
