import type { HandlerContext, TriggerModuleSpec } from '../main.js';
import { type DiaryDayCut } from './trigger-ledger.js';
/** 模块 id ＝ 它的缓存片区名（`patch.owner` 必须是它）。 */
export declare const DIARY_TRIGGER_MODULE_ID = "diary";
/** 说话＝活动（`user.said` 是触发器名，`core/main.ts:TRIGGER_CARRIER` 折到 `turn.open`）。 */
export declare const DIARY_ACTIVITY_SIGNAL = "user.said";
/** 空闲复查的承载信号：产品入口 `GET /tick` 折到这里（`adapters/ui-api-wired.ts:EVENT_SIGNALS`）。 */
export declare const DIARY_IDLE_SIGNAL = "s14.time";
/**
 * 本件监听的名字（触发器名或承载信号 id；登记时由 `core/main.ts` 折到承载信号）：
 * `app.open`（开门判一次）／`user.said`（说话刷新活动时刻）／`s14.time`（页面开着时每拍复查空闲）。
 */
export declare const DIARY_TRIGGER_SIGNALS: readonly string[];
/** 写入体：把某一日的日记真写出去（正文生成与落盘归它；本件不产正文、不写盘）。 */
export type DiaryWritePort = (input: {
    readonly date: string;
    readonly now: number;
}) => Promise<{
    readonly path: string;
}> | {
    readonly path: string;
};
/** 注入项（都可缺省；缺省值都不发明数值，缺的按「判不出／写不了」如实登记）。 */
export interface DiaryTriggerOptions {
    /** 日切口径；省略 ⇒ 读 `app/data/refresh-config.json` 的 `dayCut`（`parseRefreshConfig` 严格读）。 */
    readonly dayCut?: DiaryDayCut | null;
    /** 正文写入体；省略 ⇒ 欠账也写不了（`skipped`＋reason 点名缺它，不假装写了）。 */
    readonly writeDiary?: DiaryWritePort | null;
    /** 空闲门槛（秒）；省略 ⇒ `DIARY_IDLE_LIMIT_SECONDS`（简报 180）。 */
    readonly idleLimitSeconds?: number;
    /** 已写日期的额外来源（持久记忆里 `kind='diary'` 的日期）；省略 ⇒ 读记忆库文件（`memoryFile`）。 */
    readonly writtenDates?: (() => readonly string[]) | null;
    /** **D1**：「有记忆」的日期来源；省略 ⇒ 读记忆库文件（`memoryFile`）。给 `null` ⇒ 不认记忆（只按台账判）。 */
    readonly memoryDates?: (() => readonly string[]) | null;
    /** 记忆库文件路径（省略 ⇒ `DIARY_MEMORY_FILE`；只在上面两个来源没注入时用）。 */
    readonly memoryFile?: string;
    /** 配置文件路径（只在没注入 `dayCut` 时用；省略 ⇒ `REFRESH_CONFIG_FILE`）。 */
    readonly configFile?: string;
}
/** 读配置文件里的 `dayCut`（严格读；读不了／缺字段 ⇒ 抛，不补默认值）。 */
export declare function loadDayCut(file?: string): DiaryDayCut;
/** 这一拍是哪一类（`open`＝开门判一次／`activity`＝说话刷新活动时刻／`idle`＝页面开着的一拍复查）。 */
export type DiaryEventKind = 'open' | 'activity' | 'idle';
/**
 * 信号 → 本件的事件类别：
 * - `payload.event === 'app.open'`（或 `trace.trigger === 'app.open'` 且无 `payload.event`）⇒ `open`；
 * - `payload.event === 'user.said'` ⇒ `activity`（**只刷活动时刻，不判欠账**）；
 * - 承载信号是 `s14.time`（`GET /tick`）⇒ `idle`（页面开着 ⇒ 每拍复查空闲）；
 * - 其余（`agent.said` 等折到 `turn.open` 的名字）⇒ `null`（不归本件，静默返回空 patch）。
 */
export declare function diaryEventOf(context: HandlerContext): DiaryEventKind | null;
/**
 * 日记的触发＋登记模块：
 * - `app.open`：判欠账与空闲 → 补写 → **无论写没写都落一条 `kind=diary`**；
 * - `user.said`：**只把 `lastActivityAt` 刷成此刻**（说话＝不空闲），不落记录、不判欠账；
 * - `s14.time`（`GET /tick`，页面开着）：按持久化的 `lastActivityAt` 复查空闲；欠账＋空闲到点 ⇒ **补一天**并落一条记录，
 *   否则**静默**（不写台账）。
 */
export declare function createDiaryTriggerModule(options?: DiaryTriggerOptions): TriggerModuleSpec;
export { DIARY_ENTRY_KIND, DIARY_IDLE_LIMIT_SECONDS, datesBetween, dayKeyMillis, diaryDecision, diaryRecordOf, earlierGapsOf, nextDay, previousDay, readDiaryLedger, readDiarySlice, writtenDatesOf, } from './trigger-ledger.js';
export type { DiaryDayCut, DiaryDecision, DiaryLedger, DiaryRecord, DiarySlice, } from './trigger-ledger.js';
export { DIARY_MEMORY_FILE, scanMemoryFile, scanMemoryRows } from './trigger-memory.js';
export type { DiaryMemoryDates } from './trigger-memory.js';
