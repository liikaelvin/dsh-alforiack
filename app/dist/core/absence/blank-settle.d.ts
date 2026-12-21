/**
 * core/absence/blank-settle.ts —— **两条空白通知 ⇒ 一次「空窗记账」**（`DECISIONS #60`；〔TASK-OFFLINE-GAP-ABSENCE〕改）
 *
 * ## 所有者口径（2026-12-07 改主意，逐字）
 * 「去掉『补演』，软件下线再上线之间的这几天，记忆只记『当天没有对话内容，对方不在』。」
 * ⇒ 旧的两条分支（`补演`／`冬眠`）**都不再演**：本件只判空窗跨度并**按天**给出缺席记录。
 *
 * ## 落地的硬规矩
 * 1. **两条通知**：`world.blank.begin`（带 `t1`）与 `world.blank.end`（带 `t2`），载荷各带自己的 `at`；
 *    时长只读载荷（不看到达顺序、不看到达间隔）。
 * 2. **不补演**：不枚举空窗里的时刻、不补执行动作、不生成她的生活事件；`catchUpMaxDays`／`gapDays`／
 *    `catchupContentMinItems` 这三条旧补演参数**不再有消费点**（数据键留着，行为不用）。
 * 3. **记缺勤**：本件只给空窗跨度；「哪几天算缺勤、怎么合并」由 `core/absence/day.ts` ＋ 扫描器判（整日历日零事件）。
 * 4. **阈值只作读数**：`blankGapCoarsenDays` 仍读出来放进读数（谁都能照它解释这段空窗有多长），
 *    但**不再分流**——长短空窗一个处置：只记缺席、不演。
 */
import type { LifecycleParams } from '../hibernate.js';
/** 两条通知的信号 id（＝`core/events.ts:SIGNAL_IDS` 里那两条；同值由自测比对）。 */
export declare const BLANK_SIGNALS: Readonly<{
    readonly begin: "world.blank.begin";
    readonly end: "world.blank.end";
}>;
/** 载荷里唯一被认的键。 */
export declare const BLANK_AT_KEY = "at";
/** 一条世界通知（形状＝`main.ts` 的入队请求：`id` ＋ 载荷）。 */
export interface BlankNotification {
    readonly id: string;
    readonly payload: Readonly<Record<string, unknown>>;
}
/** 一条通知的载荷时刻（**只认 `at`**；缺／非数／非整数 ⇒ 抛，不按到达顺序或 0 顶）。 */
export declare function blankAtOf(notification: BlankNotification): number;
/** 空白跨度读数（按载荷时间戳排序后取差；到达顺序只作留档）。`mode` 恒「空窗」（旧两分支已退役）。 */
export interface BlankGapReading {
    readonly from: number;
    readonly to: number;
    readonly seconds: number;
    readonly days: number;
    readonly thresholdDays: number;
    readonly mode: '空窗';
    readonly reason: string;
    readonly arrivalMatchesPayload: boolean;
}
/**
 * **两条通知 ⇒ 空白跨度**（只读载荷；到达顺序对调结果逐位相同）。
 * @throws 通知条数 ≠ 2／缺时刻／时刻非整数／两条同一时刻（同刻无法定先后，不猜）
 */
export declare function blankGapOf(input: {
    readonly notifications: readonly BlankNotification[];
    readonly params: LifecycleParams;
}): BlankGapReading;
/** 一次空白结算的产物：跨度 ＋ 指纹（同一对通知重算逐位相同；缺勤判定在扫描器里）。 */
export interface BlankSettlement {
    readonly gap: BlankGapReading;
    readonly fingerprint: string;
    readonly notes: readonly string[];
}
/**
 * **两条通知 ⇒ 一次空窗记账**：不补演、不粗化、只给「该记哪几天」。
 * 到达顺序只进 `notes`（留档），不进任何判定。
 */
export declare function settleBlank(input: {
    readonly notifications: readonly BlankNotification[];
    readonly params: LifecycleParams;
}): BlankSettlement;
