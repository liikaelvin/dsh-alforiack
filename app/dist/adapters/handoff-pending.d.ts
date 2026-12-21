/** 落点（与 `handoffDir` 同一个目录；一档案一份＝靠运行时目录隔离）。 */
export declare const HANDOFF_PENDING_FILE: string;
/** 等多久算“没回话”（所有者 2026-11-29：只保留这一条超时保底；到期界面给一行提示、状态清掉）。 */
export declare const HANDOFF_PENDING_TIMEOUT_SECONDS = 180;
/** 这枚 pending 过期了吗（纯函数：给“界面提示一次、然后清掉”用）。 */
export declare function handoffPendingExpiredOf(pending: HandoffPending | null, nowSeconds: number, timeoutSeconds?: number): boolean;
/** 一枚 pending：谁在等、什么时候开始的。 */
export interface HandoffPending {
    readonly sessionId: string;
    readonly atEpochSeconds: number;
}
/** 写一枚（覆盖旧的：她同一时刻只可能在等一个人）。 */
export declare function writeHandoffPending(input: HandoffPending, file?: string): string;
/** 读一枚（不在／坏 ⇒ `null`；**不抛**，因为“没在等人”是常态）。 */
export declare function readHandoffPending(file?: string): HandoffPending | null;
/** 清掉（没有也不抛）。 */
export declare function clearHandoffPending(file?: string): void;
