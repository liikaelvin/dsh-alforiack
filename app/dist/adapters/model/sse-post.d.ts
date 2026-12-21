/**
 * adapters/model/sse-post.ts —— **能读 `text/event-stream` 的 HTTP POST**（新增适配器，不动既有 `HttpPost`）
 *
 * 卡片要求（`t-mww82cib-041bqn` 第 2 条）：既有 `HttpPost` 只回整段 body；流式要一个**新注入口**。
 *
 * 形状（OpenAI 兼容 `POST /v1/chat/completions` + `stream: true`）：
 * ```
 * data: {"choices":[{"delta":{"content":"你"}}]}
 * data: {"choices":[{"delta":{"content":"好"}}]}
 * data: [DONE]
 * ```
 * 本件只负责"把每个 `data:` 帧交出去"，不认业务字段、不拼文本（那是模型适配器的事）。
 *
 * 纪律：
 * - 失败（非 2xx／连接断／超时）一律 reject；`onData` 抛错也照抛（不吞）；
 * - 到 `deadline.epochSeconds` 主动断开并 reject（超时归适配器执行，core 不碰定时器）；
 * - **不改** `http-post.ts`：两套能力并存，调用方按需注入。
 *
 * 类型说明：本仓的 `node:http`／`node:https` 类型声明是**最小集**（没有 `setEncoding`／`destroy` 等），
 * 所以这里按"事件发射器"的窄形状自声明，避免为签名去改全局 node 类型。
 */
export interface SsePostInput {
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
    /** 截止时刻（epoch 秒；到点断开并 reject）。 */
    readonly deadlineEpochSeconds?: number;
    /** 每个 `data:` 载荷（已裁掉 `data:` 前缀与首尾空白；`[DONE]` 也照交，由调用方决定停止）。 */
    readonly onData: (payload: string) => void;
}
export type SsePost = (input: SsePostInput) => Promise<{
    readonly status: number;
}>;
/** 主机侧实现：node:http／https 直连（https 需要 TLS，本仓类型最小集里没有，故按需强转）。 */
export declare const createHostSsePost: () => SsePost;
