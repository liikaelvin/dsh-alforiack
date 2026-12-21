/** 登记行的类型标记（简报原文 `kind=diary`）。 */
export declare const DIARY_ENTRY_KIND: "diary";
/**
 * **补写前要求的最小空闲时长（秒）＝180＝3 分钟**。
 * 数值出处：简报「日切欠账 + 空闲（`idle ≥ 3 分钟`）补写」——**不是我方自定**。
 */
export declare const DIARY_IDLE_LIMIT_SECONDS = 180;
/** 日切口径（偏移小时＋墙切点小时）；**必须由调用方声明**，本件不设默认值。 */
export interface DiaryDayCut {
    readonly offsetHours: number;
    readonly splitHour: number;
}
/** 一条登记行：写没写、为什么、欠了几天、写了哪些文件。 */
export interface DiaryRecord {
    readonly kind: typeof DIARY_ENTRY_KIND;
    /** 这条登记的钟（epoch 秒）。 */
    readonly atEpochSeconds: number;
    /** 这一条所属的**今天**（日键）。 */
    readonly date: string;
    /** `ok`＝本次真写了；`skipped`＝本次没写（原因在 `reason`）。 */
    readonly outcome: 'ok' | 'skipped';
    /** `outcome === 'ok'` 的布尔镜像（简报「`ok=true`（本次写了）」）。 */
    readonly ok: boolean;
    readonly reason: string;
    /** 本次判出的欠账日（日键，升序）；无欠账 ⇒ `[]`。 */
    readonly owedDates: readonly string[];
    /** 本次实写的日（一次补一天，故 ≤1 项；无欠账／未写 ⇒ `[]`）。 */
    readonly writtenDates: readonly string[];
    /** 空闲读数（秒）；判不出 ⇒ `null`（不按 0 顶）。 */
    readonly idleSeconds: number | null;
    /** 写入体交回的日记文件路径（无则 `[]`）。 */
    readonly files: readonly string[];
    /** **D1**：本次没补的**更早欠账日**（一次只补一天 ⇒ 其余在这里逐日记 gap；无则不出现这个键）。 */
    readonly gaps?: readonly string[];
    /** 补写失败时的原错（没失败就不出现这个键）。 */
    readonly error?: string;
}
/** 台账：片区数据 `{ records, lastReason }`。 */
export interface DiaryLedger {
    readonly records: readonly DiaryRecord[];
}
/** 片区数据读成形状（`records` 判据同旧；`lastActivityAt` 缺／非数 ⇒ `null`＝判不出，不按 0 顶）。 */
export interface DiarySlice {
    readonly ledger: DiaryLedger;
    /** 最后一次「有人在」的时刻（`app.open` 或 `user.said` 落进来）；判不出 ⇒ `null`。 */
    readonly lastActivityAt: number | null;
    /** 上一条记录的理由（人读；缺 ⇒ `null`）。 */
    readonly lastReason: string | null;
}
/** 一次判定的读数（纯函数产出；模块照它写登记行）。 */
export interface DiaryDecision {
    readonly today: string;
    readonly owedDates: readonly string[];
    /** 本次要补的那一天（`null`＝不补）。 */
    readonly dueDate: string | null;
    readonly idleSeconds: number | null;
    readonly due: boolean;
    readonly reason: string;
}
/** 日键 → UTC 零点的毫秒（日键必须形如 `YYYY-MM-DD`，不猜）。 */
export declare function dayKeyMillis(date: string): number;
/** 后一天（纯日键算术，不碰时区／墙钟）。 */
export declare function nextDay(date: string): string;
/** 前一天。 */
export declare function previousDay(date: string): string;
/** `from..to` 的闭区间日键（`from > to` ⇒ 空）。 */
export declare function datesBetween(from: string, to: string): readonly string[];
/** 台账数据 → 台账（坏形状 ⇒ 抛，不静默当空台账把别人的片区覆掉）。 */
export declare function readDiaryLedger(data: Readonly<Record<string, unknown>> | null): DiaryLedger;
/**
 * 片区数据 → `{records, lastActivityAt, lastReason}`（`records` 面的判据与 `readDiaryLedger` 逐字相同，
 * 坏形状照样抛；`lastActivityAt` 只认有限数，其余一律 `null`＝判不出）。
 */
export declare function readDiarySlice(data: Readonly<Record<string, unknown>> | null): DiarySlice;
/** 台账里已经写过的日子（`outcome='ok'` 时登记的那一天）。 */
export declare function writtenDatesOf(ledger: DiaryLedger): readonly string[];
/**
 * **该不该补写**（纯函数；读数与理由一起交回，不替调用方下结论）。
 *
 * 欠账日＝**并集**：
 * - **台账区间**：从「台账首个观测日」到**昨天**之间、**没有 ok 登记**的日子（改前口径，原样保留）；
 * - **有记忆的日子**（`memoryDates`）：`≤ 昨天`且**没有 ok 日记**的日子 —— 这是简报「昨天有记忆但没有 ok 日记 ⇒ 记一笔欠账」
 *   的落法。**只按「有记忆的那几天」算**，不折成区间：记忆里的时刻是**分散的事实**（真盘记忆库的时间戳横跨一年），
 *   折成区间会把「根本没有记忆的日子」也算成欠账（D1 自验时实测到 381 天，见 `app/reports/d1-diary-trigger.md`）。
 *   台账为空时，这条就是把「昨天有记忆、没日记」判出来的唯一来源。
 * - 空闲：`lastActivityAt === null` ⇒ `idleSeconds: null`（判不出，不按 0 顶）；空闲负数（钟回拨）⇒ 抛。
 * - `due`＝**有欠账 且 空闲 ≥ 门槛**；`dueDate`＝欠账里**最近的一天**（一次补一天，同 `trigger24h` 的边界写法）。
 */
export declare function diaryDecision(input: {
    readonly now: number;
    readonly dayCut: DiaryDayCut;
    readonly ledger: DiaryLedger;
    readonly alreadyWritten?: readonly string[];
    /** **D1**：记忆库里「有记忆」的日键（只作欠账日来源；不折成区间）。 */
    readonly memoryDates?: readonly string[];
    readonly lastActivityAt: number | null;
    readonly idleLimitSeconds?: number;
}): DiaryDecision;
/** 一拍登记行（`outcome` 与 `ok` 成对；`reason` 必带）。 */
export declare function diaryRecordOf(input: {
    readonly decision: DiaryDecision;
    readonly atEpochSeconds: number;
    readonly writtenDates: readonly string[];
    readonly files: readonly string[];
    readonly reason?: string;
    readonly gaps?: readonly string[];
    readonly error?: string;
}): DiaryRecord;
/** 「更早的欠账」逐日记 gap（一次只补一天 ⇒ 其余不无声吞掉）。 */
export declare function earlierGapsOf(decision: DiaryDecision): readonly string[];
