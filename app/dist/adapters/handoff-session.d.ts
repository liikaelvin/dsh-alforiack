import { type HandoffContent, type HandoffRequest } from '../core/handoff.js';
/** 通道缺口的错误码（给用户面只显示这一句，内部 reason 另存）。 */
export declare const HANDOFF_TRANSPORT_MISSING = "handoff-transport-missing";
/** 把一句话送进那个会话，返回他的原话（空串＝他没说话，由 `handoffReplyMessageOf` 判成「没有回话」）。 */
export type HandoffSend = (sessionId: string, content: HandoffContent) => Promise<void>;
/** 通道缺口（没给 `send` 时抛出；用户面只该看到一句话）。 */
export declare class HandoffTransportError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
/** 取通道：给了就用给的；没给 ⇒ 抛 `handoff-transport-missing`（不返回空实现）。 */
export declare function handoffSendOf(send: HandoffSend | undefined): HandoffSend;
/**
 * 跑一次交接：**只送不等**（所有者 2026-11-28：回信不是取来的，是 DSH 那边处理完后直接推过来的）。
 *
 * - 送去的是「字 或 位置」（二选一，校验在 `core/handoff.ts:checkedContentOf`）；
 * - 通道抛错／缺口 ⇒ 原样抛（调用方按 `HandoffTransportError` 分流，不许当"已经送到了"）；
 * - **不返回回话**：回话从产品自己的消息入口推进来，由那一侧处理。
 */
export declare function relayHandoff(send: HandoffSend | undefined, request: HandoffRequest): Promise<{
    readonly sessionId: string;
    readonly content: HandoffContent;
}>;
/** 交接回话的落点（相对工作区根；与 `app/runtime/**` 其余件同口径）。 */
export declare const HANDOFF_SPILL_DIR = "app/runtime/handoff";
/**
 * 把一段太长的回话写到盘上，返回**路径**（给消息用）。
 *
 * - 原子写（`.tmp` ＋ `rename`）；目录不在 ⇒ 建；
 * - 文件名＝`<sessionId>-<毫秒>.md`（`sessionId` 里的非法字符换成 `-`，不取随机数 ⇒ 可复现）；
 * - 写失败 ⇒ 抛（不返回路径，免得消息说"在文件里"而文件并不存在）。
 */
export declare function spillHandoffReply(text: string, sessionId: string, options?: {
    readonly spillDir?: string;
    readonly nowMilliseconds?: () => number;
}): string;
