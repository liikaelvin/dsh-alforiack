/**
 * adapters/daypart-tidy-wire.ts —— 〔R58〕**把「时段收尾整理」这条链接上产品路径**
 *
 * ## 病根（改前的事实）
 * `adapters/topic-store-file.ts:closeDaypartAndPersist`（时段收尾 ⇒ 整理 ⇒ 落桩 ⇒ 清未成条池 ⇒ 遗忘 DDL
 * ⇒ 链尾核心维护）在产品侧**0 调用点**：只有脚本（`scripts/h313-e2e-chain.mjs`／`h318-*`）调它。
 * 所有者裁定：「整理是已经定好了的不是吗」⇒ 缺的**不是**实现，是**入口没被调用**。
 *
 * ## 本件做三件事（链内逻辑一行未改）
 * 1. **判定「时段结束」**：`daypartKeyOf(now)`（H274 纯函数）与断面里那一格 `character.lastTidyAt.daypartKey`
 *    不是同一个时段 ⇒ 上一段已经结束 ⇒ 调 `closeDaypartAndPersist`（它里面的 H277 门控照旧自己再判一次：
 *    跨时段 ＋ 空闲 ≥ idleMs ＋ 该段轮数 ≥ minTurns）；
 * 2. **落边界标记**：整理成功 ⇒ 断面 `character.lastTidyAt = {at, atEpochSeconds, daypartKey}`
 *    （`window-boundary.ts:tidyMarkerOf`）⇒ 下一轮窗口样本从这个时刻之后算（未整理段清了、边界生效）；
 * 3. **失败留缺口（不许静默）**：整理链抛错 ⇒ 断面落 `character.lastTidyGap = {at, gap}`，
 *    缺口原文＝`时段收尾失败：<原因>`；**标记不动**（未整理段原样保留，下一时段继续尝试）。
 *
 * ## 幂等（简报 ②-③）
 * 同一时段重复触发 ⇒ **同一时段键第二次直接跳过**（`skipped:'同一时段已整理'`，一次模型调用都不发）。
 * 即便跳过这一层，链内还有身份键（`alreadyTidied`／落桩去重 `dedupe`，H324／H325）——
 * 二者是两道独立的闸，本函数的跳过只是省一次无用的模型调用。
 *
 * ## 不做的事
 * - 不改 `closeDaypartAndPersist`／`tidyDaypartSegments`／`writeTopicStore` 的任何一行；
 * - 不自己判「跨时段／空闲多久／几轮」（那是 H277 的 `shouldTidyAtDaypartEnd`，链里会判）；
 * - 不读时钟（`now` 由调用方给）。
 */
import { type DaypartCloseReading } from './topic-store-file.js';
import { type TidyBoundary } from './window-boundary.js';
import type { TidyEvent } from '../core/memory/daypart-close-tidy.js';
import type { TidyAskModel } from '../core/memory/topic-agent.js';
import type { PendingFragment } from '../core/memory/daypart-close-tidy.js';
import type { PosTable } from '../core/memory/fact-check.js';
import type { SnapshotTextWrite } from '../core/snapshot.js';
import type { TidyPegTable } from '../core/memory/topic-agent.js';
/** 触发判定要的那几个数（**不写死**：两个阈值仍从 `app/data/daypart-close.json` 读）。 */
export interface DaypartTidyWireInput {
    /** 断面文件（边界标记与缺口落在这里）。 */
    readonly snapshotPath: string;
    /** 本次触发的时刻（epoch 毫秒；调用方给，本件不读时钟）。 */
    readonly now: number;
    /** 上一段最后一次对话的时刻（epoch 毫秒；H277 的空闲判据用）。 */
    readonly lastTurnAt: number;
    /** 上一段的对话轮数（调用方数；本件不猜）。 */
    readonly daypartTurns: number;
    /** 上一段（要收尾的那一段）的时段键。 */
    readonly closingDaypartKey: string;
    /** 上一段的事件（句子原文；由调用方从回合档取，见 `eventsFromTurnRecords`）。 */
    readonly events: readonly TidyEvent[];
    /** 上次没整理成的片段（跨时段带过来；缺省空）。 */
    readonly pendingFragments?: readonly PendingFragment[];
    /** 模型口（注入；本件不发请求）。 */
    readonly askModel: TidyAskModel;
    /** 词性表（事实校验用，调用方注入）。 */
    readonly posOf: PosTable;
    /** v19 规则正文（`prompts/topic-merge.v19.md` 逐字）。 */
    readonly promptBody: string;
    /** 桩表（`app/data/motifs.json`）。 */
    readonly pegs: TidyPegTable;
    /** 话题库落点（缺省＝数据件的 `file`）。 */
    readonly storeFile?: string;
    /** 断面写口（给 ⇒ 走入口的原子写；不给 ⇒ `mergeSnapshot` 的默认写）。 */
    readonly write?: SnapshotTextWrite;
    /** 时区偏移（缺省 UTC+8，与 H274 同一份）。 */
    readonly utcOffsetHours?: number;
    /**
     * 标记／缺口**由本函数写盘**（缺省 `true`；独立入口＝脚本／evidence 用）。
     * 产品 `/turn` 传 `false`：只回 `patch`，由入口并进**本轮那一次**断面写（写入口仍只一处）。
     */
    readonly persist?: boolean;
}
/** 一次触发的读数（**失败也回读数**，缺口在 `gap` 里，绝不静默）。 */
export interface DaypartTidyWireReading {
    /** 这一次到底有没有调整理链。 */
    readonly called: boolean;
    /** 没调的原因（`null` ＝调了）。 */
    readonly skipped: string | null;
    /** 触发时刻落在哪个时段（H274 `daypartKeyOf`）。 */
    readonly nowKey: string;
    /** 边界标记（调之前的读数；`null` ＝一次都没整理过）。 */
    readonly boundaryBefore: TidyBoundary | null;
    /** 整理链返回值（没调 ⇒ `null`）。 */
    readonly chain: DaypartCloseReading | null;
    /** 整理成功（`chain.tidied === true` 且没有抛）。 */
    readonly tidied: boolean;
    /** 边界标记被更新到的那个时刻（`null` ＝没更新）。 */
    readonly markerAt: number | null;
    /** 缺口行原文（`时段收尾失败：<原因>`；成功／没调 ⇒ `null`）。 */
    readonly gap: string | null;
    /**
     * 要落进断面的 patch（`{character:{lastTidyAt}}`／`{character:{lastTidyGap}}`）。
     * 独立入口（脚本／evidence）用 `persist:true` 由本函数写盘；产品 `/turn` 用 `persist:false`
     * 把 patch 并进**本轮那一次**断面写（写入口仍只一处，不另开第二条写盘）。
     */
    readonly patch: Record<string, unknown> | null;
}
/** 读断面里的边界标记（坏形状抛；缺文件／没这一格 ⇒ `null`）。 */
export declare function boundaryOfSnapshot(snapshotPath: string): TidyBoundary | null;
/**
 * **时段边界触发点**：若「上一段已经结束」⇒ 调既有整理链；成功落边界标记，失败落缺口。
 *
 * 跳过判据（唯一一条，其余判据都在链里）：断面 `character.lastTidyAt.daypartKey` **等于**要收尾的时段键
 * ⇒ 这一段已经整理过（幂等），直接回 `skipped`，**不发一次模型调用**。
 */
export declare function closeDaypartOnBoundary(input: DaypartTidyWireInput): Promise<DaypartTidyWireReading>;
/**
 * **从回合档组事件**（`app/runtime/turns/<turn>.json`，`turn-assembly.ts` 每轮写一份、留 50 轮）：
 * 取 `input.atEpochSeconds` 落在该时段（同一 `daypartKey`）里的那些轮次，按时间序拼成一个事件
 * （`eventId` ＝ 时段键；句子＝`input.what`，说话人＝`input.who.speaker`）。
 *
 * 只读；缺文件／坏 JSON 抛（不静默当「这一段没有对话」）。目录里没有落在该时段的回合 ⇒ `null`。
 */
export declare function eventsFromTurnRecords(turnsDir: string, daypartKey: string, options?: {
    readonly utcOffsetHours?: number;
    readonly readTurnFile?: (path: string) => unknown;
}): {
    readonly eventId: string;
    readonly daypartKey: string;
    readonly sentences: readonly {
        readonly speaker: string;
        readonly text: string;
        readonly t: number;
    }[];
} | null;
