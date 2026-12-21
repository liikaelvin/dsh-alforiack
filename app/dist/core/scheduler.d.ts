import { type RefreshConfig } from './refresh.js';
import { type HeartbeatConfig, type HeartbeatResult, type HeartbeatState } from './heartbeat.js';
/** 日历切点：与 `core/refresh.ts` 的 `RefreshConfig['dayCut']` **同一形状**（不另立一份口径）。 */
export type DayCut = RefreshConfig['dayCut'];
/** 后台作业清单（`main` 自己跑的四件；见文件头映射表）。 */
export declare const JOB_IDS: readonly ["settle", "compress", "diary"];
export type JobId = (typeof JOB_IDS)[number];
/** 触发原因（留档＋决定 `main` 把它当哪一类时点看；不改作业本身）。 */
export declare const JOB_CAUSES: readonly ["heartbeat", "day-rollover", "week-rollover", "month-rollover", "birthday", "festival", "debt-due"];
export type JobCause = (typeof JOB_CAUSES)[number];
/** 触发 → 作业 的唯一映射（表在文件头；这里落成常量，`main` 不用再手抄一份）。 */
export declare const JOB_OF_CAUSE: Readonly<Record<JobCause, JobId>>;
/** 一条**作业调用**（不是信号）：跑哪个作业、拿什么去重、本该在何时发生、因何而来。 */
export interface JobCall {
    readonly job: JobId;
    /** 幂等键：同一事件再算一次必得同一键（跨天＝日期），写入 `SchedulerState.fired` 后不再重复出。 */
    readonly idempotencyKey: string;
    /** 该事件的**真实时刻**（epoch 秒；不是「现在」——补出来的作业保留原时点，同 spec-refresh §2）。 */
    readonly dueAt: number;
    readonly cause: JobCause;
    /** 人读留档（带键与时刻，便于对账；不参与判定）。 */
    readonly detail: string;
}
/** 定时器的持久状态：已触发的幂等键 → 首次触发时刻（epoch 秒）。由调用方落盘／回灌。 */
export interface SchedulerState {
    readonly fired: Readonly<Record<string, number>>;
}
/** 空状态（没跑过任何定时）。 */
export declare const EMPTY_SCHEDULER_STATE: SchedulerState;
/** 每年固定日期（生日／年节）：`month` 1–12、`day` 1–31（日历事实，不是可调参数）。 */
export interface AnnualDate {
    readonly name: string;
    readonly month: number;
    readonly day: number;
}
/** 生日表＋年节表（**必须由调用方给**，本件没有内置节日；空数组＝确实没有）。 */
export interface CalendarDates {
    readonly birthdays: readonly AnnualDate[];
    readonly festivals: readonly AnnualDate[];
}
/** 一笔欠账：到期时刻（epoch 秒）。`id` 是幂等键的一部分（同一笔只触发一次）。 */
export interface Debt {
    readonly id: string;
    readonly dueAt: number;
}
/** 日历切点校验：两字段都必须显式给；`splitHour` 为 0–23 的整数（小时的定义域）。 */
export declare function assertDayCut(cut: DayCut): void;
/** 周起始校验：`0`＝周日 … `6`＝周六（`Date.getUTCDay` 口径；不是可调数值）。 */
export declare function assertWeekStartDay(weekStartDay: number): void;
/** 日期表校验：名非空、月 1–12、日 1–31、同名不许重复（重复会让幂等键撞车，故拒收）。 */
export declare function assertCalendar(calendar: CalendarDates): void;
/** 日键（墙切点由 `cut` 声明）：**直接复用** `core/refresh.ts` 的同一份口径，不另写一套。 */
export declare function dayKeyOf(now: number, cut: DayCut): string;
/** 周键＝**该周起始日**的日键（`weekStartDay` 声明的星期几；同日历周内所有日子同键）。 */
export declare function weekKeyOf(dayKey: string, weekStartDay: number): string;
/** 月键＝日键前 7 位（`YYYY-MM`）。 */
export declare function monthKeyOf(dayKey: string): string;
/**
 * 日键区间 `(from, to]` 的逐日清单（**不含 from、含 to**；`from` 与 `to` 同一天 ⇒ 空）。
 * `from === null`（没有上一拍）⇒ 空：不把「开天辟地以来」全补一遍。
 */
export declare function dayKeysBetween(from: string | null, to: string, cut: DayCut): readonly string[];
/** 造一条作业调用（`job` **由 `cause` 查表定**，调用方不能改道）。 */
export declare function jobCallOf(input: {
    readonly cause: JobCause;
    readonly idempotencyKey: string;
    readonly dueAt: number;
    readonly detail: string;
}): JobCall;
/** `beat` 的入参：心跳节律的全部依据 ＋ 上一拍时刻。 */
export interface BeatInput {
    readonly now: number;
    /** 上一拍（`null`＝首拍：只定节律，不补历史拍）。 */
    readonly lastBeatAt: number | null;
    readonly arousal: number;
    readonly rate: number;
    readonly heartbeatConfig: HeartbeatConfig;
    readonly heartbeatState: HeartbeatState | null;
}
/** `beat` 的结果：该跑的作业 ＋ 本拍定下的节律（节律由 `core/heartbeat.ts` 判，本件不重算）。 */
export interface BeatResult {
    readonly calls: readonly JobCall[];
    readonly heartbeat: HeartbeatResult;
    readonly reason: string;
}
/**
 * **心跳档**（一拍）：`stepHeartbeat` 定间隔（升档立即／降档须冷却的口径不在本件），再按该间隔回填
 * `(lastBeatAt, now]` 内每个到点的拍子——每拍一条 `settle`，键＝`beat:<边界秒>`（同一 `now` 重算得同一组键）。
 *
 * - 首拍（`lastBeatAt === null`）⇒ 不出作业（没有区间）；
 * - `now <= lastBeatAt`（钟没走／回拨）⇒ 不出作业；
 * - 间隔变档时以**本拍定下的间隔**回填整个区间（不重算历史档位；如实写进 `reason`）。
 */
export declare function beat(input: BeatInput): BeatResult;
/** `timer` 的入参：全部依据由调用方注入（本件不读钟、不读文件）。 */
export interface TimerInput {
    readonly now: number;
    /** 上一次定时跑过的时刻（`null`＝首次：只认「今天」的生日／年节与已到期欠账，不补历史日切）。
     *  〔H39·FA〕字段名由 `lastTickAt` 改 `lastTimerAt`：这是**日历档**的上次跑点，与心跳档的 `lastBeatAt` 是两回事。 */
    readonly lastTimerAt: number | null;
    readonly cut: DayCut;
    /** 周起始（0＝周日 … 6＝周六；必须由调用方声明）。 */
    readonly weekStartDay: number;
    readonly calendar: CalendarDates;
    readonly debts: readonly Debt[];
    readonly state: SchedulerState;
}
/** `timer` 的结果：本次该跑的作业（已按 `dueAt` 升序）＋ 回灌用的新状态。 */
export interface TimerResult {
    readonly calls: readonly JobCall[];
    readonly state: SchedulerState;
    readonly reason: string;
}
/**
 * **日历定时**：日切／周／月／生日／年节／欠账到期。逐项判：
 * 1. 日切：`(lastDayKey, nowDayKey]` 逐日一条 `diary`（键＝日期，**跨天恰好一次**）；
 * 2. 周／月：区间内**首次跨过**的每个周／月各一条（键＝周首日／`YYYY-MM`）；
 * 3. 生日／年节：落在 `now` 当日（或区间内任一新日）的条目，一年一条（键含年份）；
 * 4. 欠账：`dueAt <= now` 且未触发过 ⇒ 一条（键＝`debt:<id>`）。
 * 任何一条若已在 `state.fired` 里 ⇒ **不再出**（同一 `now` 跑两遍，第二遍为空）。
 * 返回的新状态只**追加**触发记录（保持既有键，不清理——保留多久由调用方决定，本件不设期限）。
 */
export declare function timer(input: TimerInput): TimerResult;
/** 只读查询：某键是否已触发过（供调用方对账；不改状态）。 */
export declare function hasFired(state: SchedulerState, idempotencyKey: string): boolean;
