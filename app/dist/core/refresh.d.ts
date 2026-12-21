/**
 * core/refresh.ts —— **结算核心：区间内事件回放**（纯函数 · 不调模型 · 不读钟）
 *
 * 口径 `team/spec-refresh.md`：结算面＝`[lastRefreshAt, now]`；动作＝在区间内**求出每个事件的触发时刻**再按时间序回放，
 * 事件带**真实时间戳**；跳过面＝Δt < 阈值且区间内无事件 ⇒ `prepared:false` 且 `lastRefreshAt` 不推进；
 * 幂等＝`now <= lastRefreshAt` ⇒ no-op；任何阈值／周期**全部来自 `config`**（`app/data/refresh-config.json`），
 * 本文件无默认数值、不 import 任何 Llm 端口；未载数值的判据为 `null` ⇒ 不产该类事件并写进 `reason`（不代填）。
 * 「求触发时刻」＝**数值二分（1s 分辨率）**：`firstAt` 在 `[last, now]` 上取 `hit(t)` 的第一个真点。
 */
import { type ProactiveAxes, type ProactiveRateConfig, type RateMemory } from './proactive-rate.js';
import type { Snapshot } from './snapshot.js';
/** 五类事件（v1，照 spec §2 表）。 */
export declare const REFRESH_EVENT_KINDS: readonly ["day_rollover", "memory_recall_drop", "consolidation", "proactive_cross", "emotion_settle"];
export type RefreshEventKind = (typeof REFRESH_EVENT_KINDS)[number];
/** 一条回放出来的事件：`at`＝**真实时刻**（epoch 秒），`deliver`＝是否需送达（spec §3 甲案）。 */
export interface RefreshEvent {
    readonly kind: RefreshEventKind;
    readonly at: number;
    readonly deliver: boolean;
    readonly detail: string;
}
/** 断面内的结算状态（落 `character.refresh`；`snapshot.ts` 的 `ordered()` 尚未搬该键＝写域外，见报告）。 */
export interface RefreshState {
    readonly lastRefreshAt: number;
    readonly pendingEvents: readonly RefreshEvent[];
    readonly dayRollovers: readonly string[];
    readonly consolidations: number;
}
export interface RefreshSnapshot extends Snapshot {
    readonly refresh?: RefreshState;
}
/** 配置：全部由调用方注入（本文件不读文件、不读钟）。 */
export interface RefreshConfig {
    readonly rate: ProactiveRateConfig;
    readonly memory: readonly RateMemory[];
    readonly dayCut: {
        readonly offsetHours: number;
        readonly splitHour: number;
    };
    readonly skip: {
        readonly minElapsedSeconds: number;
    };
    readonly consolidation: {
        readonly periodSeconds: number;
    };
    /** 主动表达率的穿越阈值；未载 ⇒ `null`（不产 `proactive_cross`）。 */
    readonly proactiveCrossThreshold: number | null;
}
/** 结算结果：新断面、是否真的结算了、回放出的全部事件（时间序）、依据说明。 */
export interface SettleResult {
    readonly snapshot: RefreshSnapshot;
    readonly prepared: boolean;
    readonly events: readonly RefreshEvent[];
    readonly reason: string;
}
/** 时刻 → 日键（与 `dayKeyOf` 同式；导出给写侧用同一份口径，不另写一套）。 */
export declare function dayKeyAt(at: number, cut: RefreshConfig['dayCut']): string;
/** 日键 → **该日的切点**（epoch 秒）＝`dayKeyOf` 的逆运算：`at` 满足 `dayKeyOf(at)===dayKey ∧ at` 是切点本身。
 *  形不符 ⇒ **抛**（不猜、不拿 0 顶）。 */
export declare function dayStartOf(dayKey: string, cut: RefreshConfig['dayCut']): number;
/** 一次「跨日」判定：`prevAt` 与 `now` 的日键是否不同（`prevAt` 缺 ⇒ 判不出，`rolled:false`＝不据此巩固）。 */
export interface DayRoll {
    readonly rolled: boolean;
    readonly prevDayKey: string | null;
    readonly dayKey: string;
    /** 本日切点／次日切点（epoch 秒，闭开区间 `[dayStart, dayEnd)`）。 */
    readonly dayStart: number;
    readonly dayEnd: number;
    /** **上一日**（`prevDayKey`）的切点；`prevAt` 缺 ⇒ `null`（M-06「当天被取过的」＝上一日窗口，写侧据此取条目）。 */
    readonly prevDayStart: number | null;
}
/** 跨日判定（纯函数 · 不读钟）：写侧「日切巩固」的**唯一**判据入口。 */
export declare function dayRolledOver(prevAt: number | null, now: number, cut: RefreshConfig['dayCut']): DayRoll;
/** **结算**：`settle(断面, now, config, axes) → { snapshot', prepared, events, reason }`（纯函数：同一入参同一输出，不调模型）。 */
export declare function settle(snapshot: RefreshSnapshot, now: number, config: RefreshConfig, axes: ProactiveAxes): SettleResult;
/** 上一轮缓存（读侧解析后的产物）：`turn`＝轮号；`at`＝该轮时刻，缺 ⇒ `null`（不当 0）。 */
export interface LastTurnRef {
    readonly turn: number;
    readonly at: number | null;
}
/** 打开时的两步：`settle`＝补结算，`read-cache`＝读上一轮缓存。 */
export type OpenStep = 'settle' | 'read-cache';
export interface OpenOrder {
    readonly steps: readonly OpenStep[];
    readonly settleFirst: boolean;
    readonly condition: string;
    readonly log: readonly string[];
}
/** 一轮缓存里的时刻：出生基线看顶层 `at`，普通回合看 `input.atEpochSeconds`；都没有 ⇒ `null`。 */
export declare function turnAtOf(raw: unknown): number | null;
/** 目录里**最新的一轮**（按 turn 取最大；无文件 ⇒ `null`＝无上一轮）。 */
export declare function latestTurnRef(entries: readonly {
    readonly turn: number;
    readonly raw: unknown;
}[]): LastTurnRef | null;
/**
 * **打开顺序判定**（纯函数 · 不读文件不读钟）：`lastRefreshAt` **早于**最后一轮缓存时刻 ⇒ 先补结算、再读缓存；否则先读缓存、再结算。
 * 任一侧时刻缺 ⇒ 走 `settle` 先行（本件只定「早于」这一条；缺值时不声称缓存已新），`condition` 写明缺什么。
 */
export declare function planOpenOrder(lastRefreshAt: number | null, lastTurn: LastTurnRef | null, now: number): OpenOrder;
