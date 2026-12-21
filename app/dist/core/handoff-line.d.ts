import type { HandoffContent } from './handoff.js';
/** 送信端口（由 `adapters/handoff-wire.ts` 造；本件不读盘、不联网）。 */
export interface HandoffPort {
    readonly send: (sessionId: string, content: HandoffContent) => Promise<void>;
    readonly sessionId: string;
}
/** 一次「找人」执行的结果：剔掉标记行之后的台词 ＋ 真送出去几条 ＋ 缺口。 */
export interface HandoffDelivery {
    readonly line: string;
    readonly sent: number;
    readonly gap: string | null;
}
/** 一轮最多送几条「找人」（所有者 2026-11-29 定：只留这一条上限，别的开关都不要）。 */
export declare const HANDOFF_MAX_PER_TURN = 1;
/**
 * 把台词里的 `〔找人〕…` 送出去，并把它从那句台词里剔掉。
 *
 * - 端口没给 ⇒ 原样返回（**不解析**：那几行还是她的台词）；
 * - 解不出来的行（空正文等）⇒ 进 `gap`（第一条原因），台词里照旧剔掉；
 * - **一轮最多送 {@link HANDOFF_MAX_PER_TURN} 条**（多出来的行照样从台词里剔掉，并进 `gap` 说清）；
 * - 某条抛 ⇒ 记 `gap`，台词照说。
 */
export declare function deliverHandoffOf(port: HandoffPort | undefined, text: string): Promise<HandoffDelivery>;
/** 增量过滤器：`push` 喂模型增量，`flush` 在结束时补最后一段。 */
export interface HandoffDeltaFilter {
    readonly push: (delta: string) => void;
    readonly flush: () => void;
    /** 到现在为止**被吞掉**的行（读数／自检用；只收标记行原文）。 */
    readonly dropped: () => readonly string[];
}
/**
 * 〔流式〕逐字显示时**先把「找人」那行藏住**：不让用户看见协议标记，也不让它在页面上闪一下。
 *
 * 做法：只多留「有可能是标记行开头」的那一小段（`〔`、`〔找`、`〔找人`、`〔找人〕…`），其余立即放行；
 * 完整一行到齐（遇上换行）后再判：是标记行 ⇒ 丢掉，不是 ⇒ 原样放行。
 * 结束时 `flush`：剩下那段若不是标记行就放出去（否则台词最后一截会丢）。
 */
export declare function handoffDeltaFilterOf(emit: (delta: string) => void): HandoffDeltaFilter;
