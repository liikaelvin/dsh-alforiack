/**
 * core/subconscious/daypart.ts —— 〔H274·dp〕**时段键**（纯函数：墙上时刻 → 「天 + 时段」）
 *
 * ## 口径（所有者裁定，H274 简报逐字）
 * 「一天分成几个时段。每个时段的对话内容就挂在时段里面。连情景都不要了。很合理：他上午说的，
 *  下午说的，睡前说的。熬夜说的。」
 *
 * 时段表（数据件＝`app/data/dayparts.json`，本件是它的运行时常量副本；`app/scripts/h274-daypart-check.mjs`
 * 逐项比对两边，防止两份走样）：
 * ```
 * 00–05 凌晨 ｜ 05–08 清晨 ｜ 08–11 上午 ｜ 11–14 中午 ｜ 14–17 下午 ｜ 17–19 傍晚 ｜ 19–22 夜晚 ｜ 22–24 深夜
 * ```
 * 〔所有者 2026-12-05〕「**按照世界氛围统一成 8 段**」——与 `core/world/daypart.ts` 的昼夜八段同名同界
 * （原来那套 7 段「清晨／上午／中午／下午／晚上／睡前／熬夜」与它并存，名字和边界都对不上）。
 * - **边界左闭右开**：`startHour ≤ h < endHour`；
 * - **避免「猜间隔」**：判定只吃时间戳，不看文本、不看说话人、不看前后间隔；
 * - **时区**：`Asia/Shanghai`＝UTC+8，与 `world/daypart.ts` 的 `DEFAULT_UTC_OFFSET_HOURS` 同一份
 *   （`世界系统.md` L517「默认 UTC+8」；`tick` 已删，睡眠结算的日界由调用方按同一本地日历给）。
 * - **零点跨日归属**：`22–02`（睡前）与 `02–05`（熬夜）跨零点，按**同一个逻辑日**处理；
 *   逻辑日以 `05:00` 起算 ⇒ 00:00–05:00 归**前一日**的睡前／熬夜。`dayKey` 因此不是自然日，
 *   而是「从清晨开始的一天」；`daypartKey = dayKey + '#' + daypart`。
 *
 * ## 纪律
 * 纯函数：不读时钟／环境／随机／文件；同一时刻逐字同一结果。空串／非有限数一律抛（不兜底）。
 */
/** 时段名（逐字、按表序；数据件 `app/data/dayparts.json` 的 `dayparts[].name`）。 */
export declare const DAYPART_NAMES: readonly ["凌晨", "清晨", "上午", "中午", "下午", "傍晚", "夜晚", "深夜"];
/**
 * **已退役的时段名**（旧七段在 2026-12-05 统一成八段时退场：晚上／睡前／熬夜）。
 * 只用于**读旧记忆块**：那时候写下的块里就是这些名字，读到时按历史事实认，不当篡改；
 * 新块一律只用 {@link DAYPART_NAMES}。名单**以外**的名字仍然按「记忆被篡改」崩。
 */
export declare const RETIRED_DAYPART_NAMES: readonly ["晚上", "睡前", "熬夜"];
/** 时段名联合（防 `string` 宽化）。 */
export type DaypartName = (typeof DAYPART_NAMES)[number];
/** 一条时段：`[startHour, endHour)`；`crossMidnight` 只作读数（跨零点归属见文件头）。 */
export interface DaypartWindow {
    readonly name: DaypartName;
    readonly startHour: number;
    readonly endHour: number;
    readonly crossMidnight: boolean;
}
/**
 * 时段表运行时常量（与 `app/data/dayparts.json` 逐项相同；数据件是交付件，本表是运行入口）。
 * 表序＝`DAYPART_NAMES`；`22–02`／`02–05` 的 `endHour < startHour` 表示跨零点。
 */
export declare const DAYPART_WINDOWS: readonly DaypartWindow[];
/** 逻辑日切点：0（世界八段是自然日切分；旧七段的 05:00 逻辑日随它退场）。 */
export declare const DAY_START_HOUR = 0;
/** 数据件路径（只作指针；本件不读文件）。 */
export declare const DAYPART_TABLE_PATH = "app/data/dayparts.json";
/** 墙上小时（0–23；UTC+8，与 `world/daypart.ts` 同一偏移）。 */
export declare function wallHourOf(t: number, utcOffsetHours?: number): number;
/** 时刻 → 时段名（左闭右开；跨零点窗口按 `h ≥ start || h < end`）。 */
export declare function daypartOf(t: number, utcOffsetHours?: number): DaypartName;
/**
 * 逻辑日键（`YYYY-MM-DD`）：**自然日**（本地 `00:00` 起，UTC+8）——与世界八段的段界一致
 * （凌晨 00–05 属于当天）。
 */
export declare function dayKeyOf(t: number, utcOffsetHours?: number): string;
/** 时段键读数：`dayKey`／`daypart`／`key`（`key = dayKey#daypart`）。 */
export interface DaypartKey {
    readonly dayKey: string;
    readonly daypart: DaypartName;
    readonly key: string;
}
/** 时刻 → 时段键（`dayKey#daypart`；事件切分器只认这个键，不再有情景 id）。 */
export declare function daypartKeyOf(t: number, utcOffsetHours?: number): DaypartKey;
