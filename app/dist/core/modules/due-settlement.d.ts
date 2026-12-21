/**
 * core/modules/due-settlement.ts —— **到期结算**（`h27` S2；补 `h26` 审计的 P0-1）
 *
 * ## 本件补的是什么（改前的事实，来自 `app/reports/h26-due.md`，不是自证）
 * `h26` A4：main 内**没有**「到期结算」这一环——六步里 5 步不在 main（跨日／日记正文／巩固／合并／侵蚀），
 * `adapters/ui-api-wired.ts:441` 把 `jobRunners` 传成空表 ⇒ `core/scheduler.ts` 排出的跨日作业全 `unrun`，
 * `main.jobs.timer()`／`jobs.tick()`（〔H39·FA〕后者已改名 `jobs.beat`）在 `app/src/**` 内零调用方
 * ⇒ 「无论跑多少轮 `/turn`，到期结算都不会发生」。
 *
 * ## 本件补的五件事（＝S2 的五个 runner，各自独立、可单测、可失败、读数分开）
 * | runner id | 这一步做什么 | 依据（既有件） |
 * |---|---|---|
 * | `diary-write` | 每跨过一天 ⇒ **产出一篇该日的日记条目**（一天一篇，同日不写第二篇） | `core/diary/library.ts:inferGaps`（三态：未到场＝`断档`／`系统`／`inferred`） |
 * | `consolidate` | 读记忆库逐条判「巩固三触发」，报判定读数（**不代判级别、不写上限**） | `core/memory/consolidation-triggers.ts:judgeConsolidationTriggers` |
 * | `merge` | 对潜意识库跑**延迟合并判据**（只在中断时合、活跃场次一点不合），报步数与活跃场次 | `core/subconscious/merge.ts:mergeInterruptedScenes` |
 * | `erosion` | ~~日界结算：`idle += 跨过天数` ⇒ 重算侵蚀比例 ⇒ 写回状态文件~~〔H96·sd〕**已退役**：日界不再驱动结算，本格恒 `skipped`（见下「〔H96·sd〕」段） | `core/subconscious/erode-settle.ts:settleDayBoundaryFile`（**不再调用**） |
 * | `hibernate` | 离线满 `offlineHibernateDays`（`app/data/lifecycle-params.json`）⇒ 记入睡；再见到新的「最后在场」⇒ 记复苏 | `core/hibernate.ts:shouldHibernate`／`fallAsleepAtOf`／`offlineDuration` |
 *
 * ## 〔H96·sd〕结算触发＝**长睡眠事件**（日界退出结算轴）
 * 所有者裁定（run H96）：「睡眠替代日切」必须落到**产品行为**上，不能只停在「代码里另有一条结算轴」
 * （h95 核验 §1-E1：`PRODUCT_WIRE_SLEEP===null` ⇒ 产品链上睡眠结算一次都不会发生）。本段改两件事：
 * 1. **新增第 6 个 runner `sleep-settle`**（排在 `hibernate` **之后**）：事件源＝`hibernate` 刚刚写进
 *    结算账本的 `state.sleep`（`wokeAt`＋`fallAsleepAt`）；判据＝`wokeAt − fallAsleepAt` 达
 *    `sleepParams.rhythm.longSleepSeconds` 才算长睡眠（判据唯一份 `sleep-rhythm.ts`）；
 *    实现体由装配注入（`DueSettlementOptions.settleSleepFile` ⇒ `core/subconscious/sleep-settle-file.ts`，
 *    L-R2：模块不得值 import 潜意识库）。幂等键＝`sleepSettledWokeAt`（同一次唤醒只结算一次）。
 * 2. **退役日界驱动的侵蚀**：`erosion` runner 不再调 `settleDayBoundaryFile`、不再用 `days.length` 当日界数，
 *    改为一律 `skipped` ＋具名原因「日界不再驱动结算」。`settleDayBoundaryFile` 注入格**保留但不再使用**
 *    （装配九格契约不动），见文件末「已载的短板」的**死注入**登记。
 * 口径边界（照实写，不扩大）：`diary-write`／`consolidate`／`merge` 三格**没有**换轴，仍按日界跑（见报告「未做」）。
 *
 * ## 挂载点（口径：**每个信号处理之前**先跑一遍到期结算）
 * `core/main.ts:createMain` 的 `pump()` 在**派发本条信号之前**调 `deps.beforeSignal(signal, now)`；
 * `createWiredMain({settlement})` 把 `DueSettlement.run(now)` 接到这个钩子上。于是每条信号（含 `/tick`（外部路由名，本单未改）、
 * `app.open`）之前都先结一次账；结算本身按**日键幂等**（`state.lastSettledDay`），同一日重跑不重复出日记。
 *
 * ## 数值纪律（本件不自定任何数）
 * - 日切口径：**由装配方注入**（`DueSettlementOptions.dayCut`；〔H33·A2 订正〕改前「否则读 `app/data/refresh-config.json`」已删——本件不读配置文件，缺注入 ⇒ 抛并点名）；
 * - 入睡阈值：`lifecycleParams.offlineHibernateDays`（**数据件算好的对象**由装配注入；〔H33·A2 订正〕改前是 `loadLifecycleParams()` 自己读数据件——缺注入 ⇒ 抛并点名）；
 * - 巩固三触发的 8／3 轮／`//记住`：`consolidation-triggers.ts` 照抄资产，本件不重复；
 * - 跨过几天：`core/scheduler.ts:dayKeysBetween`（与 `timer` 的跨天口径**同一份**，本件不另写一份日历算术）。
 *
 * ## 〔H33·A2〕依赖全部注入（缺 ⇒ 抛，点名缺哪一格；一个默认值都不留）
 * 所有者裁定（run H33）：「模块禁止自己找依赖（不许自己读配置文件、不许自己拼默认值、不许自己 new 依赖）」。
 * 本件的依赖清单与注入缝（`DueSettlementOptions`）：
 * | 依赖 | 注入键 | 缺注入时的抛点 |
 * |---|---|---|
 * | 日切口径 | `dayCut` | 第一次算日键时（`dayCutOf`） |
 * | 记忆库路径 | `memoryFile` | `writeDayCutDiary`／`writeBlankDay`／`consolidate` |
 * | 潜意识状态路径 | `subconsciousFile` | `merge`／`erosion` runner |
 * | 日记正文落点 | `diaryDir` | `writeDayCutDiary`／`writeBlankDay` |
 * | 缓存片区根 | `cacheRoot` | `hibernate`（读 `lifecycle` 片区的最后在场） |
 * | 生命周期参数（对象） | `lifecycleParams` | `hibernate` |
 * | 合并实现 | `mergeInterruptedScenes` | `merge` runner |
 * | 日界结算实现 | `settleDayBoundaryFile` | `erosion` runner |
 * | 〔H36·T2〕落盘口 | `io` | 任一写盘（状态／步骤／账本／空白日／记忆库） |
 * 〔H33·A2 订正 2026-10-29 二轮〕**缺注入一律真抛，五个 runner 一个不折**（判据原文「缺注入 ⇒ 抛错」）：
 * 改前 `stepRunner` 的 `try/catch` 把缺注入折成 `skipped`＋`gaps` 读数 ⇒ 装配缺项在读数上「像跑过但没跑成」，
 * 与「抛」不是一回事。现在 `requireInjected` 抛的是**带标记的** `MissingInjectionError`，
 * `stepRunner`／`runChain`／`runDriver` 的 `catch` 见到它就**原样再抛**（其余真失败仍折成该步读数，
 * 因为那是「这一步跑不成」，不是「装配少给了一格」）。所以 `run()` 与 `runChain`／`stepRunner(id)` 对**缺注入**
 * 的行为一致：都抛、都点名；`core/main.ts:pump()` 折成「本条信号不派发」（要跑通就由装配方注入）。
 * **`root`（结算账本根）已改成必注入**（〔H33·A2〕二轮）：`DEFAULT_SETTLEMENT_ROOT` 常量已从本件删除，
 * 缺 `root` ⇒ 建库即抛并点名。装配侧（`adapters/ui-api-wired.ts`，**不在本单写域**）须补注入
 * `settlementRoot`，补丁见 `_tmp/h33i/assembly.patch`／报告 `app/reports/h33-inject.md`。
 *
 * ## 本件**不做**的
 * - 不产日记正文（要模型口；本 runner 只落**三态条目**，正文写出仍归 `core/memory/diary-write.ts:writeDiary`）；
 * - 不发世界提示（入睡／复苏的世界消息仍归 `hibernate` 模块，本件只记**结算侧账本**，不重复发）；
 * - 不写巩固上限（级别由调用方给，`consolidation.ts` 的口径）——只判定并报数；
 * - 不改 `core/scheduler.ts`／`core/pipeline.ts`（不在本单写域）。
 *
 * ## 失败口径
 * - 单个 runner 抛错 ⇒ 折成 `status:'skipped'`＋`gaps`（点名原因），**不打断整条链**，但读数留在 `steps.jsonl`；
 * - 缺注入／日切写不成 ⇒ `run()` **真抛**（本轮信号不派发）；〔H33·A2 订正〕不再折成 `error` 读数。
 *
 * ## h31／E2 追加（所有者裁定 2：**日记必须在日切那一刻写完（阻塞）**；旧段一字未删）
 * 改前的两件事（照实登记，不是自证）：
 * 1. `diary-write` runner 只写**结算账本**（`root/diary/<day>.json` 的三态「断档」条目），**不产正文、不进记忆**
 *    ⇒ 日切过了，`memory.json` 的 `entries[]` 里**没有**当天的日记条目，白天自主行动「无料可提」；
 * 2. 日记正文那条路只有「事后补写」（`core/diary/trigger.ts` 的 `app.open`／空闲复查，靠 `writeDiary` 端口），
 *    **不在日切那一刻**。
 *
 * 改后（本段就是要改的东西）：
 * - **日切点名**：`runDayCut(now)` ＝ 先跨日集合（`daysAt`）⇒ **当场逐日写日记**（`writeDayCutDiary`：读当天材料 →
 *   模型口 → `app/runtime/diary/<day>.md` → `memory.json.entries[]` 追加一条 `kind='diary'`）⇒ 再跑其余四步。
 * - **阻塞**：`run(now)` 改为返回 `Promise`，且**等日记真落盘**才返回；写不成（缺模型口／缺记忆库／无材料／不合规／
 *   模型或写盘抛错）**当场抛** ⇒ `core/main.ts:pump()` 的 `await deps.beforeSignal(...)` 把这条信号折成
 *   `stopped='error'`（本条信号不派发）。**不折成 `skipped` 回头再补**——这就是「事后补写」那条路，被本段关掉。
 * - **账本仍留痕**：`root/diary/<day>.json` 照旧写（它是**结算账本**，不是日记正文），由 `diaryLedger` 产出。
 * - **模型口由装配注入**（`DueSettlementOptions.diaryModel`）：本件不造默认路由、不写默认模型名（RULES §11 密钥纪律；
 *   缺 ⇒ 抛，不静默换本地）。装配方（`adapters/ui-api-wired.ts`）**不在本单写域** ⇒ 见文件末「已载的短板」。
 * - **同步链 `runChain` 口径不变**（调度器作业走它）：它仍只写账本，**不冒充**「日记已写」。
 *
 * ## h31／E2 修正（核验判 REJECT 后，按三处读数改；上面两段一字未删）
 * 核验读数（核验方自写仪器，`_tmp/h31/verify/e2-check.mjs`）：T3 在真日切时刻三次全红——
 * `runDayCut` reject「日切写 **2026-10-28** 的日记未写成：2026-10-28 无事…」，`lastSettledDay` 卡在 2026-10-27。
 * 三处成因与改法：
 * 1. **写错了日子**（`daysAt` 给的是刚**开头**的那一天）⇒ 前移一天：新增 `diaryDaysAt(now)`＝`daysAt(now).map(previousDay)`
 *    （复用 `core/diary/trigger-ledger.ts:previousDay` 的纯日键算术）。日键 `D` 覆盖 `[startOf(D), startOf(D+1))`，
 *    故 `D` 的日切那一刻要写的是 `previousDay(D)`。`crossedDays`（日界刻度，供 `erosion`／`merge` 数天数）照旧；
 *    报告新增 `diaryDays` 一格，两件事分开报。
 * 2. **真日切时刻必抛、且把整轮打死**（此刻「当天」窗口刚开 0 秒，材料必空 ⇒ `written:false` ⇒ 抛 ⇒ 游标不推进
 *    ⇒ 每条信号重试同一天并再次失败）⇒ 「这一天本来没事」从失败里摘出来：`writeBlankDay` 落**空白日占位条目**
 *    （`日记系统.md` §八.8「不强行生成有内容的日记,但强制生成日记条目本身」）、游标照常推进、**不抛**。
 *    失败抛错只留四种：**缺记忆库／有材料却缺模型口／模型输出不合规／模型或写盘抛错**。
 * 3. **条目 `when` 落在未来**（正午写出当天 23:59）⇒ 由 (1) 消除；另加守卫 `assertDayEndInPast`：
 *    `when` 不在过去就**拒写**（不夹断成 now——那会把「写错日子」掩盖成一次合法写入）。
 *
 * ⚠️ 仍未接线（**阻塞项**，非「未决」）：`adapters/ui-api-wired.ts` 建 `createDueSettlement` 时**没传** `diaryModel`
 * ⇒ 真盘上「有材料的日」在日切那一刻仍会抛（空白日不会）。该文件不在本单写域，需装配方／所有者裁定。
 *
 * ## 〔H36·T2〕落盘收口（模块不再自己写盘；main 是唯一落盘手）
 * 改前本件有 **5 个直写点**（逐点读数，不是估计；Lead 的临时扫描器已删，见 h36-verify）：
 * `:532 writeJsonAtomic(state.json)`／`:538 appendFileSync(steps.jsonl)`／`:561 writeJsonAtomic(diary/<day>.json)`／
 * `:603 writeFileSync(<diaryDir>/<day>.md)`／`:616 writeJsonAtomic(memory.json)`。
 * 改后这 5 处全部走**注入的写口** `DueSettlementOptions.io`（`SettlementIo.writeText`；装配点交 `main.io.writeText`）：
 * | 原写点 | 现写法 | kind |
 * |---|---|---|
 * | `writeJsonAtomic(stateFile, …)` | `ioOf().writeText('state', stateFile, jsonText(…))` | `state` |
 * | `appendFileSync(stepsFile, 一行, 'utf8')` | `ioOf().writeText('step', stepsFile, 一行, 'append')` | `step` |
 * | `writeJsonAtomic(diary/<day>.json, …)` | `ioOf().writeText('diary', file, jsonText(…))` | `diary` |
 * | `writeFileSync(<day>.md, BLANK_DAY_MARK…)` | `ioOf().writeText('diary', path, 同一段原文)` | `diary` |
 * | `writeJsonAtomic(memoryFile, …)` | `ioOf().writeText('memory', memoryFile, jsonText(…))` | `memory` |
 * 三点口径：
 * 1. **原文不变**：`jsonText` 与 `cache/atomic.ts:writeJsonAtomic` 逐字同形（两空格缩进＋行尾 `\n`）；
 *    `steps.jsonl` 仍是「`JSON.stringify(step)` ＋ `\n`」一行一步。
 * 2. **追加语义不变**：写口的 `mode='append'` 是「读旧文 → 接上这一段 → 整份原子重写」（`main.ts:appendRawAtomic`），
 *    与 `main.io.appendStep` 同一手法；旧行逐字保留，本件不另立追加实现、也不再自己 `mkdirSync`。
 * 3. **缺注入 ⇒ 抛并点名**：`ioOf()` 走 `requireInjected(options.io, 'DueSettlementOptions.io')`，
 *    抛的是带标记的 `MissingInjectionError`；不兜底、不读配置、不回退本模块直写。
 * ⚠️ 欠账（见报告「待裁」）：`memory` 这个 kind 在 `core/main.ts` 的注释里指的是**潜意识层状态文件**，
 *    本件用它落 `memory.json`（记忆库）——分类名与用途不完全对应，归架构口径裁定，本件不自行改名／新增分类。
 *
 * ## 〔H37〕第 6 个写点：`backupDiaryFile` → **备份端口**（H36 唯一遗留的「模块侧间接真写」）
 * 改前 `writeBlankDay` 里有一句 `backupDiaryFile(path)`（`:670`）→ `core/memory/diary-write.ts:fsWriteText`
 * （`mkdirSync`／`writeFileSync`／`renameSync`）⇒ 真落盘 `<day>.md.bak`。H36 核验方判「直接 0／**间接 1**」就是这一处。
 * 改后：同一个位置改成 `backupOf().append(diaryBackupRecordOf({...}))` ——备份是**独立目录里的加密只追加操作日志**
 * （端口 `ports/diary-backup.ts`，实现体 `adapters/diary-vault.ts` 由装配点注入），模块侧**零 fs 写调用**。
 * 缺这一格 ⇒ 走到空白日那一笔时抛并点名 `DueSettlementOptions.backup`（**不在装配侧必填九格里**：
 * 缺备份不该让四入口启动就红；缺**钥匙**则在 append 那一刻抛，见 `MissingVaultKeyError`）。
 */
import { type DriverSkip } from '../driver-skip.js';
import { type LifecycleParams } from '../hibernate.js';
import { type DiaryModel } from '../memory/diary-write.js';
import type { DiaryBackup } from '../../ports/diary-backup.js';
import type { DiaryPromptEnv } from '../diary/prompt-call.js';
import { type BeatInput, type DayCut, type JobCall, type JobId, type TimerInput } from '../scheduler.js';
import type { mergeInterruptedScenes as MergeInterruptedScenesImpl } from '../subconscious/merge.js';
import type { settleDayBoundaryFile as SettleDayBoundaryFileImpl } from '../subconscious/erode-settle.js';
import type { settleSleepFile as SettleSleepFileImpl } from '../subconscious/sleep-settle-file.js';
import type { SleepParams } from '../subconscious/sleep-params.js';
/**
 * 〔H36·T2〕`declare module 'node:fs'` 的两条写声明（`appendFileSync`／`writeFileSync`）随五个写点一起删了：
 * 本件不再发起任何写盘调用，「追加一行」与「整份原子写」的原文由注入写口落。
 */
/**
 * 六个 runner 的 id（顺序＝`SETTLEMENT_RUN_ORDER`）。
 * 〔H96·sd〕`sleep-settle` 追加在**末尾**：它必须排在 `hibernate` 之后——事件源就是 `hibernate` 刚写下的
 * `state.sleep`（`wokeAt`／`fallAsleepAt`），排前面就永远读不到这一次唤醒。
 */
export declare const SETTLEMENT_RUNNER_IDS: readonly ["diary-write", "consolidate", "merge", "erosion", "hibernate", "sleep-settle"];
export type SettlementRunnerId = (typeof SETTLEMENT_RUNNER_IDS)[number];
/** 结算链的执行序（〔H96·sd〕跨日→日记→巩固→合并→侵蚀（已退役）→入睡/复苏→**长睡眠结算**）。 */
export declare const SETTLEMENT_RUN_ORDER: readonly SettlementRunnerId[];
export declare const SETTLEMENT_SCHEMA = "due-settlement/1";
export declare const SETTLEMENT_DIARY_SCHEMA = "due-settlement-diary/1";
/** 结算状态文件名（在 `root` 下）。 */
export declare const SETTLEMENT_STATE_FILE_NAME = "state.json";
/** 逐步读数文件名（在 `root` 下；一行一步，追加写）。 */
export declare const SETTLEMENT_STEPS_FILE_NAME = "steps.jsonl";
/** 日记条目目录名（在 `root` 下；一天一篇 `<YYYY-MM-DD>.json`）。 */
export declare const SETTLEMENT_DIARY_DIR = "diary";
/**
 * **h31／E2 修正②：空白日的占位正文**（「这一天本来没事」的确定结局）。
 *
 * 依据：`日记系统.md` §八.8 原样句「日记可以划掉、可以空白。**不强行生成有内容的日记,但强制生成日记条目本身**。」
 * ⇒ 没有材料的那一天：**不调模型、不编内容**，但条目本身必须生成、游标必须推进（否则日切卡死）。
 *
 * ⚠️ 这段字是**系统标记**，不是日记正文、不冒充「她写的」；具体措辞**缺原文依据**（团队构造），
 * 见本件文件头「h31／E2 修正」与 `app/reports/h31-diary.md` 的「未决」。
 */
export declare const BLANK_DAY_MARK = "\uFF08\u7A7A\u767D\u65E5\uFF1A\u65E5\u5207\u5F3A\u5236\u751F\u6210\u6761\u76EE\uFF0C\u8FD9\u4E00\u5929\u6CA1\u6709\u53EF\u4F5C\u6750\u6599\u7684\u8BB0\u5FC6\uFF09";
/**
 * 一次 runner 调用（**形状与 `core/scheduler.ts:JobCall` 兼容**：`cause` 取 `string`、`job` 取并集，
 * 故 `jobRunners` 既收调度器的作业调用、也收结算自己的 runner 调用，见 `core/main.ts:JobRunner`）。
 */
export interface SettlementCall {
    readonly job: SettlementRunnerId | JobId;
    readonly idempotencyKey: string;
    readonly dueAt: number;
    readonly cause: string;
    readonly detail: string;
}
/** 一个 runner 的执行体（`jobRunners` 里的值）。 */
export type SettlementRunner = (call: SettlementCall) => void;
/** 〔H39·FD·D-3〕结算状态里的**三个时间锚点**（只增；倒流的时刻不写成新基准）。 */
export declare const SETTLEMENT_ANCHOR_KEYS: readonly ["lastRunAt", "lastTimerAt", "lastTickAt"];
export type SettlementAnchorKey = (typeof SETTLEMENT_ANCHOR_KEYS)[number];
/**
 * 〔H39·FD·D-3〕**一次倒流被拒的读数**（不静默吞）：`requested` 是这次想写的时刻，`kept` 是留在锚点上的值。
 * 由 `anchorRollbacks()` 回交（本进程内累计，只记不裁定）。
 */
export interface SettlementAnchorRollback {
    readonly key: SettlementAnchorKey;
    readonly previous: number;
    readonly requested: number;
    readonly kept: number;
    readonly reason: string;
}
/** 一步的读数（落 `steps.jsonl`，并随 `run()` 回交）。 */
export interface SettlementStep {
    readonly seq: number;
    readonly runner: SettlementRunnerId;
    /** `produced`＝这段真做了事；`skipped`＝没到点／缺依据（`reason` 点名）；`missing`＝缺入参（`gaps` 逐条）。 */
    readonly status: 'produced' | 'skipped' | 'missing';
    readonly at: number;
    readonly idempotencyKey: string;
    readonly dueAt: number;
    readonly ms: number;
    readonly produced: Readonly<Record<string, unknown>>;
    readonly gaps: readonly string[];
    readonly reason: string;
}
/** 驱动步（`jobs.timer`（日历档）／`jobs.beat`（心跳档）的调用读数）——「有没有人叫它们」在这一格看得见。 */
export interface SettlementDriverStep {
    readonly at: number;
    /** 〔H39·FA〕驱动名：`timer`＝日历定时（日切／周／月／生日／年节／欠账）；`beat`＝心跳档（时间节拍，**不是**定时器）。 */
    readonly driver: 'timer' | 'beat';
    readonly status: 'run' | 'missing' | 'error';
    readonly calls: readonly string[];
    readonly receipts: readonly string[];
    readonly reason: string;
    readonly ms: number;
}
/** 一次结算的读数。 */
export interface SettlementRunReport {
    readonly at: number;
    readonly day: string;
    /** 本次**开张**的日（跨过的日界；`昨天`→`今天` 记成 `今天`。空＝同一天重跑）。 */
    readonly crossedDays: readonly string[];
    /**
     * **h31／E2 修正①**：本次**该写日记**的日＝`crossedDays` 整体前移一天（**刚结束的那一天**）。
     * 日键 `D` 覆盖 `[startOf(D), startOf(D+1))`（`core/refresh.ts:dayKeyAt` 的逆），
     * 所以在 `D` 的日切那一刻，窗口刚关掉的是 `previousDay(D)`——日记写的必须是它。
     */
    readonly diaryDays: readonly string[];
    readonly steps: readonly SettlementStep[];
    readonly drivers: readonly SettlementDriverStep[];
    readonly error: string | null;
}
/** 入睡／复苏的结算侧账本（**只记结算这一步的判定**；世界提示归 `hibernate` 模块）。 */
export interface SleepRecord {
    readonly hibernating: boolean;
    readonly fallAsleepAt: number | null;
    readonly wokeAt: number | null;
    readonly offlineDays: number;
    readonly thresholdDays: number;
    /** 入睡那一刻读到的「最后在场」（判「她回来了没有」用它，不靠猜）。 */
    readonly lastSeenAtAtSleep: number | null;
    readonly reason: string;
    readonly at: number;
}
/** 结算状态（`root/state.json`；按日幂等靠 `lastSettledDay`）。 */
export interface SettlementState {
    readonly schema: typeof SETTLEMENT_SCHEMA;
    /** 已经结算到的**最后一天**（日键；`null`＝还没跑过，不补历史）。 */
    readonly lastSettledDay: string | null;
    readonly lastRunAt: number | null;
    readonly lastTimerAt: number | null;
    /** 心跳档上次驱动时刻。⚠️ 持久化键名仍是 `lastTickAt`：`app/scripts/soak.mjs:267-270` 直写该键跳过心跳补拍，
     *  该件在本单写域外 ⇒ 改名须与其同步（**待归属**，见报告 `h39-FA.md`）。 */
    readonly lastTickAt: number | null;
    /** `jobs.timer` 回灌的幂等键 → 首次触发时刻（与 `scheduler.ts:SchedulerState.fired` 同形）。 */
    readonly fired: Readonly<Record<string, number>>;
    /**
     * `jobs.beat` 回灌的心跳档位（`core/heartbeat.ts:HeartbeatState` 同形；`null`＝首拍）。
     * 不在这里存 ⇒ 每拍都会被当成首拍（节律永远重定，升／降档冷却形同不存在）。
     */
    readonly heartbeat: {
        readonly intervalMs: number;
        readonly changedAt: number;
    } | null;
    readonly sleep: SleepRecord | null;
    /**
     * 〔H96·sd〕**已经结算过的那一次唤醒**（`state.sleep.wokeAt` 的原值；`null`＝还没结算过任何一次唤醒）。
     *
     * 它只是**幂等键**，不是判据：同一次唤醒再进链 ⇒ `sleep-settle` 直接 `skipped`（不重算、不重删）。
     * 为什么放结算账本而不是潜意识状态文件：后者是**严格 4 键**（`state-file.ts:STATE_KEYS`），加键会读不了
     * 盘上现存的 4 键文件；账本读取是宽容的（本文件 `readSettlementState` 只校验 `schema` 与已知键）。
     * ⚠️ 残余风险（登记，不在本件解决）：账本被删而潜意识状态保留 ⇒ 同一次唤醒可能被重结算一次（无跨文件事务）。
     */
    readonly sleepSettledWokeAt: number | null;
}
export declare const EMPTY_SETTLEMENT_STATE: SettlementState;
/** 驱动入参的装配（由调用方给；缺一项就**不调**那一个 job，并在读数里点名缺什么——不发明数值）。 */
export interface SettlementDriverInputs {
    readonly timer?: (now: number, state: SettlementState) => TimerInput | DriverSkip;
    readonly beat?: (now: number, state: SettlementState) => BeatInput | DriverSkip;
}
/** `WiredMain.jobs` 的结构面（本件只按这个面调，不 import main 避免循环）。 */
export interface SettlementJobsPort {
    readonly timer: (input: TimerInput) => {
        readonly calls: readonly JobCall[];
        readonly receipts: readonly {
            readonly job: string;
            readonly status: string;
        }[];
    };
    readonly beat: (input: BeatInput) => {
        readonly calls: readonly JobCall[];
        readonly receipts: readonly {
            readonly job: string;
            readonly status: string;
        }[];
    };
}
/**
 * 〔H33·A2〕**注入的两份实现**（延迟合并／日界结算）：类型取自那两个既有件的签名，
 * 实现由装配方给（`import type` 只借签名，不把实现拉进本件——L-R2）。
 */
export type MergeInterruptedScenesPort = typeof MergeInterruptedScenesImpl;
export type SettleDayBoundaryFilePort = typeof SettleDayBoundaryFileImpl;
/** 〔H96·sd〕睡眠结算的实现体签名（`core/subconscious/sleep-settle-file.ts`；实现由装配方注入）。 */
export type SettleSleepFilePort = typeof SettleSleepFileImpl;
/**
 * 〔H33·A2 二轮〕**「缺注入」与「这一步跑不成」是两件事**，错误类型分开：
 * 前者是装配少给了一格（必须抛、必须点名、绝不折成读数），后者是该步真失败（折成读数、留 `gaps`）。
 * `stepRunner`／`runChain`／`runDriver` 只对前者**原样再抛**。
 */
export declare class MissingInjectionError extends Error {
    /** 缺的是哪一格（`DueSettlementOptions.<键>`）——只用于点名，不参与逻辑。 */
    readonly field: string;
    constructor(message: string, field: string);
}
/**
 * 本件落盘用的**分类**（`core/main.ts:MainIoKind` 的子集；分类名与那边逐字相同，本件不新增分类）。
 * - `'state'`：`root/state.json`（结算状态，整份原子写）
 * - `'step'`：`root/steps.jsonl`（一行一步，**追加**语义）
 * - `'diary'`：`root/diary/<day>.json`（结算账本）与 `<diaryDir>/<day>.md`（空白日正文）
 * - `'memory'`：`memory.json`（空白日占位条目；**kind 的语义归属见报告「待裁」**）
 */
export type SettlementIoKind = 'state' | 'step' | 'diary' | 'memory';
/** 一次落盘的回执（`chars`＝落盘字符数；`seq`＝第几条信号，`null`＝非信号期）。 */
export interface SettlementIoReceipt {
    readonly kind: string;
    readonly path: string;
    readonly chars: number;
    readonly seq: number | null;
}
/**
 * 〔H36·T2〕**结算的落盘口**（`main.io.writeText` 结构上满足它；装配点：`adapters/ui-api-wired.ts`）。
 *
 * 口径（与 `core/subconscious/state-file.ts:SubconsciousIo` 同一条）：
 * - 模块只交「写到哪、写什么原文」，真写＝`core/main.ts:writeTextAtomic`（`.tmp` → `rename` → 回读逐字校验，**失败即抛**）；
 * - **同步**：写失败当场抛（调用方这一轮就报错），不排队等 `drain()`；
 * - `mode='append'`：一行一步地接在旧文之后（旧行逐字保留，末尾不额外补换行）；
 * - 缺注入 ⇒ 抛 `MissingInjectionError` 并点名 `DueSettlementOptions.io`（不兜底、不回退本模块直写）。
 */
export interface SettlementIo {
    readonly writeText: (kind: SettlementIoKind, path: string, text: string, mode?: 'overwrite' | 'append') => SettlementIoReceipt;
}
export interface DueSettlementOptions {
    /**
     * 结算账本根。**必注入**（〔H33·A2 二轮〕：本件不再有 `DEFAULT_SETTLEMENT_ROOT` 缺省；缺 ⇒ 建库即抛并点名）。
     * 类型上仍写 `?` 的唯一原因：装配方 `adapters/ui-api-wired.ts` 用「条件展开」传这一格
     * （`...(config.settlementRoot === undefined ? {} : { root: … })`），把类型改成必填会让 **tsc 红在那份不在本单写域的文件里**；
     * 运行期没有这条退路——`createDueSettlement` 第一句就 `requireInjected(options.root, 'DueSettlementOptions.root')`。
     */
    readonly root?: string;
    /** 缓存片区根（读 `lifecycle` 片区的「最后在场」）。〔H33·A2〕**必注入**；缺 ⇒ `hibernate` 步抛并点名。 */
    readonly cacheRoot?: string;
    /** 日切口径。〔H33·A2〕**必注入**（本件不再读 `app/data/refresh-config.json`）；缺 ⇒ 第一次算日键即抛。 */
    readonly dayCut?: DayCut | null;
    /** 生命周期参数（数据件算好的对象）。〔H33·A2〕**必注入**；缺 ⇒ `hibernate` 步抛并点名。 */
    readonly lifecycleParams?: LifecycleParams;
    /** 记忆库路径。〔H33·A2〕**必注入**；缺 ⇒ `consolidate`／日切写日记抛并点名。 */
    readonly memoryFile?: string;
    /** 潜意识状态文件。〔H33·A2〕**必注入**；缺 ⇒ `merge`／`erosion` 步抛并点名。 */
    readonly subconsciousFile?: string;
    /** 延迟合并的实现（`core/subconscious/merge.ts:mergeInterruptedScenes`）。〔H33·A2〕**必注入**。 */
    readonly mergeInterruptedScenes?: MergeInterruptedScenesPort;
    /** 日界结算的实现（`core/subconscious/erode-settle.ts:settleDayBoundaryFile`）。〔H33·A2〕**必注入**。
     *  ⚠️〔H96·sd〕**死注入**：`erosion` runner 已退役（日界不再驱动结算），本格保留只为不动装配九格契约；
     *  它仍然「缺 ⇒ 抛并点名」，但没有任何一步会调它。见文件末「已载的短板」。 */
    readonly settleDayBoundaryFile?: SettleDayBoundaryFilePort;
    /**
     * 〔H96·sd〕**长睡眠结算的实现**（`core/subconscious/sleep-settle-file.ts:settleSleepFile`）。
     * **必注入**（走到 `sleep-settle` 这一步才取值）：缺 ⇒ 抛并点名 `DueSettlementOptions.settleSleepFile`。
     */
    readonly settleSleepFile?: SettleSleepFilePort;
    /**
     * 〔H96·sd〕**睡眠参数**（`app/data/sleep-params.json` 读后的对象；段表＋长睡眠判据＋第三层两格）。
     * **必注入**（同上：走到那一步才取值）：缺 ⇒ 抛并点名 `DueSettlementOptions.sleepParams`。
     * 本件**不读数据件、不落任何阈值字面量**（RULES §0-1 单一事实源）。
     */
    readonly sleepParams?: SleepParams;
    readonly drivers?: SettlementDriverInputs;
    /**
     * **h31／E2**：日切写日记的**模型口**（`core/memory/diary-write.ts:DiaryModel`，只要求一个 `complete`）。
     * 地址／模型名／预算归装配（`DueSettlementOptions` 里不出现任何数值）；**不给 ⇒ 真跨日时抛**（阻塞），
     * 本件不发明默认路由、也不静默换本地腿（RULES §11「缺密钥调云端 ⇒ 抛，绝不回退本地」同向）。
     */
    readonly diaryModel?: DiaryModel;
    /** 日记正文落点。〔H33·A2〕**必注入**（本件不再取 `diary-write.ts:RUNTIME_DIARY_DIR` 缺省）。 */
    readonly diaryDir?: string;
    /** 日记走统一调用层的注入缝（`core/diary/prompt-call.ts:DiaryPromptEnv`；不给 ⇒ `writeDiary` 走它自己的原路）。 */
    readonly diaryPrompts?: DiaryPromptEnv;
    /**
     * 〔动作反馈〕**日切写日记时**报一次「在写日记」，写完（成或败）回到「在想」。
     * 只在这一段**真的调用**时发生；不给回调 ⇒ 一个都不报（行为不变）。
     * 阶段字符串归装配层解释（`adapters/ui-api-wired.ts` 接到 `turn-progress.ts`），本件不认识 UI。
     */
    readonly onDiaryPhase?: (phase: 'diarizing' | 'thinking') => void;
    /**
     * 〔H36·T2〕**落盘口**（`SettlementIo`；装配点给 `main.io.writeText` 的转交）。**必注入**：
     * 缺 ⇒ 第一次写盘（状态／步骤／账本／空白日／记忆库）时抛并点名——本件不再有任何 `node:fs` 写调用。
     */
    readonly io?: SettlementIo;
    /**
     * 〔H37〕**日记备份端口**（`ports/diary-backup.ts`；实现体＝`adapters/diary-vault.ts`，装配点注入）。
     * **故意不进**装配侧 `SETTLEMENT_INJECTION_KEYS` 的必填九格：备份缺格在**真要写备份那一刻**抛并点名
     * （缺一格就让四入口在启动时全红＝拿「备份没装」当启动错误，那不是这条判据的意思）。
     * 用到它的只有一个地方：`writeBlankDay` 的空白日正文（`:669-670`，改前走 `backupDiaryFile` → 同目录 `.bak`）。
     */
    readonly backup?: DiaryBackup;
}
export interface DueSettlement {
    /**
     * **挂载点**：每个信号处理之前跑一次（`createWiredMain` 的 `beforeSignal`）。
     * **h31／E2 起它不再「不抛」**：它等日切日记真落盘才 resolve；写不成 ⇒ reject（`main.ts:pump()` 的
     * `await deps.beforeSignal(...)` 把这条信号折成 `stopped='error'`，本条信号不派发）。
     */
    readonly run: (now: number) => Promise<SettlementRunReport>;
    /**
     * **日切结算（阻塞版）**：先当场写完跨过日的日记（含模型调用，逐日 `await`），再跑其余四步。
     * 日记写不成 ⇒ 记一步读数后**真抛**（`run()` 与它同一个体）。
     */
    readonly runDayCut: (now: number) => Promise<SettlementRunReport>;
    /** 只跑结算链（不调 `jobs.*`，**不写日记**）——调度器的作业执行体走这里，避免「驱动 → 作业 → 驱动」打转。 */
    readonly runChain: (now: number) => SettlementRunReport;
    /** 五个 runner（键＝`SETTLEMENT_RUNNER_IDS`；`jobRunners` 里非空就是这张表）。 */
    readonly jobRunners: Readonly<Partial<Record<SettlementRunnerId, SettlementRunner>>>;
    /** 单跑一个 runner（单测／仪器用；读数与 `run()` 里同形）。 */
    readonly stepRunner: (id: SettlementRunnerId, call?: SettlementCall) => SettlementStep;
    /** `createWiredMain` 造好之后把 `jobs` 接上（`jobs.timer`／`jobs.beat` 的**唯一调用方**就是这里）。 */
    readonly bindJobs: (jobs: SettlementJobsPort) => void;
    readonly steps: () => readonly SettlementStep[];
    readonly drivers: () => readonly SettlementDriverStep[];
    readonly lastRun: () => SettlementRunReport | null;
    readonly state: () => SettlementState;
    /**
     * 〔H39·FD·D-3〕**倒流被拒的读数**（本进程内累计；`requested` 想写的时刻、`kept` 留在锚点上的值）。
     * 一条都没有 ⇒ `[]`＝三个时间锚点一次都没被倒流撞过（不是「没检查」）。
     */
    readonly anchorRollbacks: () => readonly SettlementAnchorRollback[];
    readonly root: string;
    readonly stateFile: string;
    readonly dayCut: DayCut;
}
export declare function createDueSettlement(options?: DueSettlementOptions): DueSettlement;
/** 日记三态里的「断档」痕迹文本（随条目回交，便于核验一眼认出这是系统事后推断，不是她写的）。 */
export declare const SETTLEMENT_DIARY_TRACE = "\u65AD\u6863\u75D5\u8FF9:\u8BE5\u65E5\u5979\u6CA1\u6765,\u7531\u7CFB\u7EDF**\u4E8B\u540E\u63A8\u65AD**\u8865\u51FA(\u975E\u5B9E\u65F6\u8BB0\u5F55)";
/**
 * ## 已载的短板（h31／E2 修正后，照实登记，不当「已解决」）
 * - **【阻塞项｜H33·A2 二轮】装配侧还没注入**：本件已把 `root`／`dayCut`／`lifecycleParams`／`memoryFile`／
 *   `subconsciousFile`／`diaryDir`／`mergeInterruptedScenes`／`settleDayBoundaryFile` 全部改成「缺 ⇒ 抛」，
 *   而产品装配 `app/src/adapters/ui-api-wired.ts`（`createSignalBridge` 那段 `createDueSettlement({...})`）
 *   **一格都没传**，且该文件不在本单写域 ⇒ 真产品 `POST /turn`、`GET /tick`、`GET /app/open`、`GET /app/close`
 *   会 500 并点名缺哪一格。补丁（3 文件）在 `_tmp/h33i/assembly.patch`，需所有者／Lead 授权合入；
 *   合入前真树 `node app/scripts/gate.mjs` 必红（S3），这是「缺 ⇒ 抛」的应有读数。见 `app/reports/h33-inject.md`。
 * - **【阻塞项】模型口仍未接进产品装配**：`writeDayCutDiary`／`writeDiary` 走 `options.diaryModel`，而产品装配
 *   `app/src/adapters/ui-api-wired.ts`（第 477 行那段 `createDueSettlement({...})`）目前**没传**这一项
 *   （该文件不在 h31／E2 写域内）⇒ 真盘上「**有材料**的日」在日切那一刻会抛「日切写日记缺模型口」，
 *   本条信号被 `core/main.ts:pump()` 折成 `stopped='error'`。空白日不受影响（不走模型）。
 *   要么装配补注入（真写），要么所有者另裁，二者都不许退回「静默不写、白天无料可提」。**这是阻塞项，不是「未决」。**
 * - **`runChain`（调度器作业那条同步链）不写日记正文**：它走 `diaryLedger`，只落结算账本（日键＝`diaryDays`）。
 *   真要让「作业到点」也写日记，得把 `JobRunner` 改成可 `await`（`adapters/ui-api-wired.ts:chainRunner`），
 *   同样不在本单写域。
 * - **空白日占位是本件的第二个 `memory.json` 写入者**（`writeBlankDay`）：`writeDiary` 对「无材料」的既有口径是
 *   「不写」，而它所在的 `core/memory/diary-write.ts` 不在本单写域 ⇒ 只能按同一份条目形状补上。
 *   〔H36·T2〕**落盘口已收口**：本件不再自己写盘，这一条经注入的 `SettlementIo`（`main.io.writeText('memory', …)`）
 *   落；「`memory.json` 有两个写入者」这一点**没变**（写口只有一个，仍是 main）。
 *   将来若把 `writeDiary` 扩出「强制条目」参数，这段应合并回去（本件不自行扩写域外文件）。
 * - **空白日正文的措辞缺原文依据**：`BLANK_DAY_MARK` 这一行是系统标记（团队构造）；
 *   §八.8 只说「可以空白」＋「强制生成条目本身」，**没给**空白日的正文字样。
 * - **`when` 的「过去时」守卫只在日切这条路上**：`assertDayEndInPast` 挡住「写未来日」；事后补写那条路
 *   （`core/diary/trigger.ts`）不归本件。
 * - **【H96·sd】死注入登记**：`DueSettlementOptions.settleDayBoundaryFile` 仍在类型与装配九格里（契约不动），
 *   但 `erosion` runner 退役后**本件已没有任何调用点**——它是死注入，不是「缺了会抛」的活格。
 *   要清理须同改装配侧 `adapters/ui-api-wired.ts:SETTLEMENT_INJECTION_KEYS`（九格 → 十一格），属口径变更，本单不改。
 * - **【H96·sd】首次真实唤醒即生效**：`app/runtime/settlement/state.json` 现为 `hibernating:true`，
 *   所有者下次打开产品就会走 `hibernate`（写 `wokeAt`）→ `sleep-settle`（五步：①清理会**真删**记忆）。
 *   本件不自证「删得对」；`app/data/sleep-params.json` 里带 `gap` 的键是团队构造占位值，见报告 `h96-sleep-drives.md`。
 * - **【H96·sd】未换轴的三格**：`diary-write`／`consolidate`／`merge` 仍按日界跑（`days`），
 *   本单只换「侵蚀＋清理／整理」两段，口径边界见报告「未做」。
 */
