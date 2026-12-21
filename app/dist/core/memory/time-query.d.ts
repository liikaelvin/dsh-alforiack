/**
 * core/memory/time-query.ts —— **按时间翻记忆**（时间索引的查询口；所有者 2026-11-25 定）
 *
 * ## 口径（所有者逐字）
 * 「输入粒度要全支持。搜日期，搜某个日期的下午都可以。最大搜一个周，最小精确到时段。」
 * 「时间，文字都可以用来翻找记忆。」
 *
 * ## 支持写法（全归一成 `{from, to}` epoch 秒，左闭右开）
 * | 写法 | 例 | 归一化 |
 * |---|---|---|
 * | 逻辑日 | `11月26日` / `2025-11-26` | 05:00 → 次日 05:00 |
 * | 日＋时段 | `11月26日·下午` / `11月26号下午` | 14:00–18:00 |
 * | 区间 | `11月24日到11月26日` / `11月24日~11月26日` | 两端逻辑日边界 |
 * | 更细 | `下午三点` | 归到所在时段（14:00–18:00） |
 *
 * 硬边界：最大 **7 天**；比时段更细的一律归到时段；超界**明说**，不静默截断。
 *
 * 纯函数：不读时钟／文件／环境（`now` 与时段表都由调用方给）。
 */
/** 时段表的一条（与 `app/data/dayparts.json:h274-v1` 同形；本件只消费，不另立口径）。 */
export interface DaypartWindow {
    readonly name: string;
    readonly startHour: number;
    readonly endHour: number;
    readonly crossMidnight: boolean;
}
/** 八段（`app/data/dayparts.json` h274-v2 的镜像；与世界氛围 `core/world/daypart.ts` 同名同界）。 */
export declare const DAYPART_WINDOWS: readonly DaypartWindow[];
/** 逻辑日从几点起算（`dayparts.json:dayStartHour`）。 */
export declare const LOGICAL_DAY_START_HOUR = 0;
/** 一次最多翻多久（秒）：一周。 */
export declare const TIME_QUERY_MAX_SECONDS: number;
/** 一条时间区间。 */
export interface TimeRange {
    readonly from: number;
    readonly to: number;
    /** 给人看的说明（回执与读数用，例：`11月26日·下午（14:00–18:00）`）。 */
    readonly label: string;
    /** 命中的时段名（`null`＝整天）。 */
    readonly daypart: string | null;
}
/** 解析结果：要么一个区间，要么一句**明说的拒绝**（不静默截断）。 */
export type TimeQueryResult = {
    readonly ok: true;
    readonly range: TimeRange;
} | {
    readonly ok: false;
    readonly reason: string;
    readonly code: 'unparsed' | 'too-wide' | 'empty';
};
/**
 * **解析一句时间查询**（人话 → 区间）。
 * 认不出日期 ⇒ `unparsed`；超一周 ⇒ `too-wide`（回执原话「一次最多翻一周，请分段查」）。
 */
export declare function parseTimeQuery(input: string, now: number): TimeQueryResult;
/** 一条记忆的时间格（`RecallInput` 的 `at`／`lastAt` 两格；本件只读）。 */
export interface TimedEntry {
    readonly at?: number;
    readonly lastAt?: number;
}
/**
 * **按区间筛条目**（左闭右开，按时刻升序；`at` 与 `lastAt` 都落在外面才算不相干）。
 * 只筛不排序语义：同一时刻的原序保留（稳定）。
 */
export declare function entriesInRange<T extends TimedEntry>(entries: readonly T[], range: TimeRange): readonly {
    readonly entry: T;
    readonly at: number;
}[];
/** 读数的字面（回执用）：`11月26日·下午（14:00–18:00）`。 */
export declare function rangeLabelWithHours(range: TimeRange): string;
