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
// 〔H36·T2〕**只留读口**：本件的写全部经注入的 `DueSettlementOptions.io`（`main.io.writeText`），
// 一个 `node:fs` 写调用也不留（判据：核验方自写仪器的写点清单里本件为 0，见 `app/reports/h36-verify.md`）。
import { existsSync } from 'node:fs';
import { readJsonFile } from '../cache/atomic.js';
import { readPartition } from '../cache/partition.js';
import { advanceAnchor } from '../event/anchor.js';
import { requireClockSource } from '../clock-holder.js';
import { GAP_TRACE, inferGaps } from '../diary/library.js';
import { previousDay } from '../diary/trigger-ledger.js';
import { isDriverSkip } from '../driver-skip.js';
import { LIFECYCLE_MODULE_ID, readLifecycleState, } from '../lifecycle.js';
import { fallAsleepAtOf, offlineDuration, shouldHibernate, } from '../hibernate.js';
import { judgeConsolidationTriggers } from '../memory/consolidation-triggers.js';
import { DIARY_DAY_END_SECONDS, DIARY_KIND, DIARY_SOURCE_PREFIX, diaryBackupRecordOf, diaryDayBounds, diaryMaterialsOf, diaryPath, diarySummary, writeDiary, } from '../memory/diary-write.js';
import { dayKeyAt } from '../refresh.js';
import { dayKeysBetween } from '../scheduler.js';
/**
 * 〔H36·T2〕`declare module 'node:fs'` 的两条写声明（`appendFileSync`／`writeFileSync`）随五个写点一起删了：
 * 本件不再发起任何写盘调用，「追加一行」与「整份原子写」的原文由注入写口落。
 */
/* ── 常量：id／schema／落点（落点由调用方改，见 `DueSettlementOptions.root`）──────────────────── */
/**
 * 六个 runner 的 id（顺序＝`SETTLEMENT_RUN_ORDER`）。
 * 〔H96·sd〕`sleep-settle` 追加在**末尾**：它必须排在 `hibernate` 之后——事件源就是 `hibernate` 刚写下的
 * `state.sleep`（`wokeAt`／`fallAsleepAt`），排前面就永远读不到这一次唤醒。
 */
export const SETTLEMENT_RUNNER_IDS = ['diary-write', 'consolidate', 'merge', 'erosion', 'hibernate', 'sleep-settle'];
/** 结算链的执行序（〔H96·sd〕跨日→日记→巩固→合并→侵蚀（已退役）→入睡/复苏→**长睡眠结算**）。 */
export const SETTLEMENT_RUN_ORDER = SETTLEMENT_RUNNER_IDS;
export const SETTLEMENT_SCHEMA = 'due-settlement/1';
export const SETTLEMENT_DIARY_SCHEMA = 'due-settlement-diary/1';
// 〔H33·A2 二轮〕`DEFAULT_SETTLEMENT_ROOT`（曾经的「缺省根」）已删：本件不留任何落点默认值，
// 账本根由装配方经 `DueSettlementOptions.root` 注入；缺 ⇒ 建库即抛并点名。
/** 结算状态文件名（在 `root` 下）。 */
export const SETTLEMENT_STATE_FILE_NAME = 'state.json';
/** 逐步读数文件名（在 `root` 下；一行一步，追加写）。 */
export const SETTLEMENT_STEPS_FILE_NAME = 'steps.jsonl';
/** 日记条目目录名（在 `root` 下；一天一篇 `<YYYY-MM-DD>.json`）。 */
export const SETTLEMENT_DIARY_DIR = 'diary';
// 〔H33·A2 二轮〕`DEFAULT_MEMORY_FILE`（曾经的「记忆库缺省落点」）已删：本件不留任何落点默认值，
// 记忆库路径由装配方经 `DueSettlementOptions.memoryFile` 注入；缺 ⇒ 用到它的 runner 抛并点名。
/** 记忆库条目数组的两种键（仓内两种写法都出现过；两种都没有 ⇒ 抛，不当空库）。 */
const MEMORY_ARRAY_KEYS = ['entries', 'memories'];
/**
 * **h31／E2 修正②：空白日的占位正文**（「这一天本来没事」的确定结局）。
 *
 * 依据：`日记系统.md` §八.8 原样句「日记可以划掉、可以空白。**不强行生成有内容的日记,但强制生成日记条目本身**。」
 * ⇒ 没有材料的那一天：**不调模型、不编内容**，但条目本身必须生成、游标必须推进（否则日切卡死）。
 *
 * ⚠️ 这段字是**系统标记**，不是日记正文、不冒充「她写的」；具体措辞**缺原文依据**（团队构造），
 * 见本件文件头「h31／E2 修正」与 `app/reports/h31-diary.md` 的「未决」。
 */
export const BLANK_DAY_MARK = '（空白日：日切强制生成条目，这一天没有可作材料的记忆）';
/** 〔H39·FD·D-3〕结算状态里的**三个时间锚点**（只增；倒流的时刻不写成新基准）。 */
export const SETTLEMENT_ANCHOR_KEYS = ['lastRunAt', 'lastTimerAt', 'lastTickAt'];
export const EMPTY_SETTLEMENT_STATE = {
    schema: SETTLEMENT_SCHEMA,
    lastSettledDay: null,
    lastRunAt: null,
    lastTimerAt: null,
    lastTickAt: null,
    fired: {},
    heartbeat: null,
    sleep: null,
    sleepSettledWokeAt: null,
};
/** 「缺注入」的抛错标记（所有抛点同一条前缀，便于装配侧与判据逐字识别缺哪一格）。 */
const MISSING_INJECTION_MARK = '[due-settlement] 缺注入 ';
/**
 * 〔H33·A2 二轮〕**「缺注入」与「这一步跑不成」是两件事**，错误类型分开：
 * 前者是装配少给了一格（必须抛、必须点名、绝不折成读数），后者是该步真失败（折成读数、留 `gaps`）。
 * `stepRunner`／`runChain`／`runDriver` 只对前者**原样再抛**。
 */
export class MissingInjectionError extends Error {
    /** 缺的是哪一格（`DueSettlementOptions.<键>`）——只用于点名，不参与逻辑。 */
    field;
    constructor(message, field) {
        super(message);
        this.name = 'MissingInjectionError';
        this.field = field;
    }
}
/** 判「这条错是不是缺注入」（`instanceof` 之外再认标记前缀：跨模块包一层时也不至于认不出）。 */
const isMissingInjection = (error) => error instanceof MissingInjectionError
    || (error instanceof Error && error.message.includes(MISSING_INJECTION_MARK));
/**
 * 〔H33·A2〕**缺注入 ⇒ 抛，点名缺哪一格**（不兜底、不读配置文件、不拼默认值）。
 * `field` 只用于报错点名（缺的是哪一层的哪一格），不参与逻辑。
 */
function requireInjected(value, field) {
    if (value === undefined || value === null) {
        throw new MissingInjectionError(MISSING_INJECTION_MARK + field + '：本模块不自己找依赖（不读配置文件／不拼默认值／不 new 依赖）⇒ '
            + '必须由装配方（main 侧 createDueSettlement 的入参）注入；缺它这一步不跑半步（点名即止，不拿空值顶）', field);
    }
    return value;
}
/** 整份 JSON 的**待写原文**（与 `core/cache/atomic.ts:writeJsonAtomic` 逐字同形：两空格缩进 ＋ 行尾 `\n`）。 */
function jsonText(value) {
    return `${JSON.stringify(value, null, 2)}\n`;
}
/* ── 小工具（不猜、不顶）──────────────────────────────────────────────────────────── */
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
/**
 * 〔B-18〕一步的耗时（毫秒）。**不再自己读钟**：改前取系统墙钟差值，改后只读本进程那一只钟
 * （`core/clock-holder.ts`，由 `createMain` 装 `MainDeps.clock`）⇒ 秒分辨率，短步记 `0`。
 * 缺钟 ⇒ 抛并点名，不取系统时间。
 */
const msSince = (startEpochSeconds) => (requireClockSource('due-settlement：一步的耗时').now().epochSeconds - startEpochSeconds) * 1000;
/** 一步的起点（同一只钟；`msSince` 与它是同一把尺）。 */
const stepStartSeconds = () => requireClockSource('due-settlement：一步的起点').now().epochSeconds;
function fail(message) { throw new Error(message); }
/**
 * **h31／E2 修正①的守卫**：日切写的日记，`when`（该日 23:59）必须是**过去时**。
 * 依据：裁定「日切结算里当场写完**昨天**的日记」⇒ 一个还没到的时间不许被当成日记日期。
 * 不成立 ⇒ 抛（不夹断、不改成 now——那会把「写错日子」掩盖成一次合法的写入）。
 */
function assertDayEndInPast(day, when, now) {
    if (!(when < now)) {
        fail(`日切写 ${day} 的日记：条目时刻 ${String(when)} 不在过去（now=${String(now)}）⇒ 拒写（日切写的必须是刚结束的那一天；条目时刻取该日 23:59）`);
    }
}
/** 读状态文件：缺文件 ⇒ 空状态（没跑过，不是错误）；坏 JSON／坏 schema ⇒ 抛（不静默当新状态）。 */
function readSettlementState(file) {
    const raw = readJsonFile(file);
    if (raw === null)
        return EMPTY_SETTLEMENT_STATE;
    if (!isRecord(raw))
        fail(`结算状态不是 JSON 对象（${file}）`);
    if (raw['schema'] !== SETTLEMENT_SCHEMA)
        fail(`结算状态 schema 不符（${file}）：${JSON.stringify(raw['schema'])}`);
    const day = raw['lastSettledDay'];
    if (!(day === null || (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(day)))) {
        fail(`结算状态 lastSettledDay 必须是 null 或日键 YYYY-MM-DD（${file}）：${JSON.stringify(day)}`);
    }
    const optionalEpoch = (key) => {
        const value = raw[key];
        if (value === null)
            return null;
        if (!finite(value))
            fail(`结算状态 ${key} 必须是有限数或 null（${file}）：${JSON.stringify(value)}`);
        return value;
    };
    const firedRaw = raw['fired'];
    if (!isRecord(firedRaw))
        fail(`结算状态 fired 必须是对象（${file}）`);
    const fired = {};
    for (const [key, value] of Object.entries(firedRaw)) {
        if (!finite(value))
            fail(`结算状态 fired["${key}"] 必须是有限数（${file}）：${JSON.stringify(value)}`);
        fired[key] = value;
    }
    const sleepRaw = raw['sleep'];
    if (!(sleepRaw === null || isRecord(sleepRaw)))
        fail(`结算状态 sleep 必须是对象或 null（${file}）`);
    // 〔H96·sd〕新增格：盘上没有（旧账本）或 `null` ⇒ `null`（＝还没结算过任何一次唤醒，不是「结算过」）；非法 ⇒ 抛。
    const settledRaw = raw['sleepSettledWokeAt'];
    if (!(settledRaw === undefined || settledRaw === null || finite(settledRaw))) {
        fail(`结算状态 sleepSettledWokeAt 必须是有限数或 null（${file}）：${JSON.stringify(settledRaw)}`);
    }
    const sleepSettledWokeAt = settledRaw === undefined || settledRaw === null ? null : settledRaw;
    const heartbeatRaw = raw['heartbeat'] === undefined ? null : raw['heartbeat'];
    if (!(heartbeatRaw === null || isRecord(heartbeatRaw)))
        fail(`结算状态 heartbeat 必须是对象或 null（${file}）`);
    const heartbeat = heartbeatRaw === null
        ? null
        : {
            intervalMs: finite(heartbeatRaw['intervalMs'])
                ? heartbeatRaw['intervalMs']
                : fail(`结算状态 heartbeat.intervalMs 必须是有限数（${file}）`),
            changedAt: finite(heartbeatRaw['changedAt'])
                ? heartbeatRaw['changedAt']
                : fail(`结算状态 heartbeat.changedAt 必须是有限数（${file}）`),
        };
    return {
        schema: SETTLEMENT_SCHEMA,
        lastSettledDay: day,
        lastRunAt: optionalEpoch('lastRunAt'),
        lastTimerAt: optionalEpoch('lastTimerAt'),
        lastTickAt: optionalEpoch('lastTickAt'),
        fired,
        heartbeat,
        sleep: sleepRaw === null ? null : sleepRaw,
        sleepSettledWokeAt,
    };
}
/** 读一次「最后在场」（缓存片区 `lifecycle` 的最新一条；没有该片区 ⇒ `null`，不拿 0 顶）。 */
function lastSeenAtOf(cacheRoot) {
    const entries = readPartition(cacheRoot, LIFECYCLE_MODULE_ID);
    const last = entries.length === 0 ? null : entries[entries.length - 1];
    if (last === null)
        return null;
    return readLifecycleState(last.data).lastSeenAt;
}
/** 记忆库条目（缺文件 ⇒ `null`；有文件但认不出条目数组 ⇒ 抛，不当空库）。 */
function readMemoryRows(file) {
    const raw = readJsonFile(file);
    if (raw === null)
        return null;
    if (!isRecord(raw))
        fail(`记忆库不是 JSON 对象（${file}）`);
    const key = MEMORY_ARRAY_KEYS.find((name) => Array.isArray(raw[name]));
    if (key === undefined)
        fail(`记忆库认不出条目数组（${file} 的键＝${Object.keys(raw).join('／')}；认 ${MEMORY_ARRAY_KEYS.join('／')}）`);
    return raw[key].filter(isRecord);
}
/* ── 造一个到期结算 ─────────────────────────────────────────────────────────────────── */
export function createDueSettlement(options = {}) {
    // 〔H33·A2 二轮〕账本根**必注入**：缺 ⇒ 建库即抛并点名（不再有 `DEFAULT_SETTLEMENT_ROOT` 兜底）。
    // 后果照实登记：装配侧没注入时 `/tick`／`/app/open`／`/app/close`／`/turn` 都会 500——这是「缺 ⇒ 抛」的
    // 应有读数，不是判据的毛病；装配补丁见 `_tmp/h33i/assembly.patch`。
    const root = requireInjected(options.root, 'DueSettlementOptions.root');
    const stateFile = `${root}/${SETTLEMENT_STATE_FILE_NAME}`;
    const stepsFile = `${root}/${SETTLEMENT_STEPS_FILE_NAME}`;
    const diaryDir = `${root}/${SETTLEMENT_DIARY_DIR}`;
    /**
     * 〔H33·A2〕其余依赖**一律按「用时注入」取**：建库只为拿读数时不抛（`root` 除外），
     * 一到真正用得着的地方就抛并点名缺哪一格——`requireInjected` 是唯一取值口，没有第二个默认值。
     */
    const cacheRootOf = () => requireInjected(options.cacheRoot, 'DueSettlementOptions.cacheRoot');
    const memoryFileOf = () => requireInjected(options.memoryFile, 'DueSettlementOptions.memoryFile');
    const subconsciousFileOf = () => requireInjected(options.subconsciousFile, 'DueSettlementOptions.subconsciousFile');
    const diaryDirOf = () => requireInjected(options.diaryDir, 'DueSettlementOptions.diaryDir');
    const paramsOf = () => requireInjected(options.lifecycleParams, 'DueSettlementOptions.lifecycleParams');
    const mergeFnOf = () => requireInjected(options.mergeInterruptedScenes, 'DueSettlementOptions.mergeInterruptedScenes');
    /**
     * ⚠️〔H96·sd〕**原来的「日界结算实现」取值器已删**：`erosion` runner 退役后本件再没有调用点。
     * 注入格 `DueSettlementOptions.settleDayBoundaryFile` 仍在（装配九格契约不动），但已是**死注入**：
     * 没有任何一步会取它（登记见文件末「已载的短板」）。
     */
    /**
     * 〔H96·sd〕睡眠结算的两格（实现体＋参数）：**只认注入**，缺 ⇒ 抛并点名（与上面七格同一条口径）。
     */
    const settleSleepFnOf = () => requireInjected(options.settleSleepFile, 'DueSettlementOptions.settleSleepFile');
    const sleepParamsOf = () => requireInjected(options.sleepParams, 'DueSettlementOptions.sleepParams');
    /** 〔H36·T2〕落盘口**只认注入**（缺 ⇒ 抛并点名；本件零 `node:fs` 写调用）。 */
    const ioOf = () => requireInjected(options.io, 'DueSettlementOptions.io');
    /**
     * 〔H37〕备份端口**只认注入**（缺 ⇒ 抛并点名 `DueSettlementOptions.backup`）。
     * 与其余七格同一口径（用时注入：建库不抛，走到真要留痕那一步才抛），但**不在装配侧必填九格里**
     * （理由见 `DueSettlementOptions.backup` 的注释：缺备份不该让四入口启动就红）。
     */
    const backupOf = () => requireInjected(options.backup, 'DueSettlementOptions.backup');
    /** 日切口径：**只认注入**（本件不再读 `app/data/refresh-config.json`；缺 ⇒ 抛并点名）。 */
    const dayCutOf = () => requireInjected(options.dayCut, 'DueSettlementOptions.dayCut');
    let state = readSettlementState(stateFile);
    let seq = 0;
    const steps = [];
    const driverSteps = [];
    let lastRun = null;
    let jobs = null;
    const writeState = (next) => {
        state = next;
        ioOf().writeText('state', stateFile, jsonText(next));
    };
    /**
     * 〔H39·FD·D-3〕**三个时间锚点的「只前进」守卫**（`lastRunAt`／`lastTimerAt`／`lastTickAt`＝心跳档，键名沿用见字段注）。
     *
     * 改前：三处写口一律 `{ lastRunAt: now }` / `{ lastTimerAt: now }` / `{ lastTickAt: now }`——倒流的 `now` 被写成新基准
     *   （审计 `h39-D.md` D-3：`:1074`／`:1125`／`:1166`；且 `:1000` 的 fallback 会把倒流后的 `lastRunAt` 当「下一次推进的基准」）。
     * 改后：一律过这里；语义**逐字对齐** `core/event/anchor.ts:33-35` 的 `advanceAnchor`
     *   （`now ≥ previous ⇒ now`，否则**原样返回 `previous`**）——不另写一份比较。
     * 倒流不是静默的：留一条 {@link SettlementAnchorRollback} 读数（`anchorRollbacks()` 回交），锚点保留旧值。
     */
    const rollbacks = [];
    const advanceTimeAnchor = (key, previous, requested) => {
        const requestedAt = { __kind: 'timestamp', epochSeconds: requested };
        if (previous === null)
            return advanceAnchor(requestedAt, requestedAt).epochSeconds;
        const kept = advanceAnchor({ __kind: 'timestamp', epochSeconds: previous }, requestedAt).epochSeconds;
        if (kept !== requested)
            rollbacks.push({ key, previous, requested, kept, reason: '时间只前进：倒流的时刻不写成新基准（判据④）' });
        return kept;
    };
    /**
     * 一步落一行（**追加**；一行一步，不丢旧行）。
     * 〔H36·T2〕原文拼装照旧（`JSON.stringify(step)` ＋ 行尾 `\n`），真写交注入写口的 `mode='append'`：
     * 与 `core/main.ts:MainIo.appendStep` 同一手法（读旧文 → 接上这一段 → 整份原子重写），旧行字节不变。
     * 父目录（账本根）由 main 的原子写按需建，本件不再自己 `mkdirSync`。
     */
    const appendStep = (step) => {
        ioOf().writeText('step', stepsFile, `${JSON.stringify(step)}\n`, 'append');
    };
    /* ── 五个 runner 的执行体 ─────────────────────────────────────────────────────── */
    /**
     * 日记**结算账本**：每跨过一天留一篇三态条目（`root/diary/<day>.json`）。
     * **h31／E2 起它不再冒充「日记已写」**：正文本体由 `writeDayCutDiary` 在日切当场写进
     * `app/runtime/diary/<day>.md` ＋ `memory.json.entries[]`；本件只留结算侧痕迹。
     */
    const diaryLedger = (input) => {
        if (input.days.length === 0) {
            return { status: 'skipped', produced: { days: [], dir: diaryDir }, gaps: [], reason: '本次没有跨过的日（同一日重跑）⇒ 不写日记（一天一篇，同日不写第二篇）' };
        }
        const written = [];
        const existing = [];
        for (const day of input.days) {
            const file = `${diaryDir}/${day}.json`;
            if (existsSync(file)) {
                existing.push(day);
                continue;
            }
            // 三态里的「断档」由既有件产出（`inferGaps`：作者＝系统、inferred=true、trace 保留）；
            // 本 runner 不产正文（要模型口），也不把「没到场」写成「她写了空白日」。
            const entries = inferGaps([], [day]);
            const entry = entries.length === 0 ? fail(`inferGaps 没产出 ${day} 的条目（不该发生：空库＋一天必得一条）`) : entries[0];
            ioOf().writeText('diary', file, jsonText({
                schema: SETTLEMENT_DIARY_SCHEMA,
                day,
                entry,
                at: input.now,
                by: 'due-settlement/diary-write',
                note: '到期结算产出的一天一篇；正文写出归 core/memory/diary-write.ts:writeDiary（本 runner 不产正文）',
            }));
            written.push(day);
        }
        return {
            status: 'produced',
            produced: { dir: diaryDir, written, alreadyThere: existing, count: written.length },
            gaps: [],
            reason: `跨过 ${String(input.days.length)} 天 ⇒ 写出 ${String(written.length)} 篇（已有 ${String(existing.length)} 篇，不重写）`,
        };
    };
    /**
     * **空白日占位**（h31／E2 修正②）：「这一天本来没事」＝**确定结局**，不是失败。
     *
     * 做三件（依据 `日记系统.md` §八.8「强制生成日记条目本身」）：
     * ① 落 `<diaryDir>/<day>.md`（正文＝`BLANK_DAY_MARK` 这一行系统标记）；**落盘前先给备份端口留一条
     *    `event:'write'` 的全文快照**（〔H37〕改前是「旧版先写同目录 `.bak`」，那条路已删）；
     * ② `memory.json` 追加一条 `kind='diary'`／`tier='long'`／`source='diary:<day>'`／`when`＝该日 23:59（**过去时**）／
     *    `state='空白日'`（三态词取自 `core/diary/library.ts`）；**按 id 幂等**（同一天不追加第二条）；
     * ③ 返回读数（`added`／`exists`），由调用方折进步骤账本。
     *
     * ⚠️ **本件因此多了一个 `memory.json` 写入者**（`writeDiary` 之外，只写空白日占位）：`writeDiary` 对「无材料」
     * 的既有口径是「不写」（`core/memory/diary-write.ts` 文件头），它**没有**「强制生成条目」这条路；
     * 而那个文件不在本单写域 ⇒ 只能在本件按**同一份条目形状**补上；〔H36·T2〕落盘改走注入写口
     * （`ioOf().writeText('memory', …)`，整份原子写由 `core/main.ts:writeTextAtomic` 做），本件不再自己写盘。
     * 代价照实登记在文件末「已载的短板」。
     */
    const writeBlankDay = (day, now) => {
        // 〔H33·A2〕三个依赖用完即取：缺注入 ⇒ 抛并点名（这里在阻塞链上，抛＝本轮信号不派发）。
        const diaryDir = diaryDirOf();
        const memoryFile = memoryFileOf();
        const bounds = diaryDayBounds(day, dayCutOf());
        const when = bounds.start + DIARY_DAY_END_SECONDS;
        assertDayEndInPast(day, when, now);
        const path = diaryPath(diaryDir, day);
        // 〔H37〕改前这里是 `backupDiaryFile(path)`：经 `core/memory/diary-write.ts:fsWriteText` 写同目录 `<day>.md.bak`，
        // 是 H36 唯一遗留的「模块侧间接真写」。改后：备份＝**独立目录里的加密只追加操作日志**（端口 `DiaryBackup`），
        // 模块侧不再有任何 fs 写调用（判据①）。顺序同 `writeDiary`：**先留痕迹、再动活体**；
        // 备份写失败（含缺钥匙）⇒ 真抛 —— 代价是这一笔空白日写不成（不兜底、不降级成明文）。
        backupOf().append(diaryBackupRecordOf({ at: now, event: 'write', dayKey: day, content: `${BLANK_DAY_MARK}\n` }));
        // 〔H36·T2〕正文原文不变（`BLANK_DAY_MARK` ＋ 行尾 `\n`；改前 `writeFileSync(path, …, 'utf8')` 逐字相同）；
        // 落盘交注入写口（父目录由 main 的原子写建，本件不再 `mkdirSync`）。
        ioOf().writeText('diary', path, `${BLANK_DAY_MARK}\n`);
        const raw = readJsonFile(memoryFile);
        if (raw === null)
            fail(`日切写 ${day} 的空白日条目缺记忆库（${memoryFile}）：读不到就不写（阻塞），不新建一份空库`);
        if (!isRecord(raw))
            fail(`记忆库不是 JSON 对象（${memoryFile}）`);
        const key = MEMORY_ARRAY_KEYS.find((name) => Array.isArray(raw[name]));
        if (key === undefined)
            fail(`记忆库认不出条目数组（${memoryFile} 的键＝${Object.keys(raw).join('／')}；认 ${MEMORY_ARRAY_KEYS.join('／')}）`);
        const rows = raw[key];
        const entryId = `diary-${day}`;
        if (rows.some((row) => isRecord(row) && row['id'] === entryId)) {
            return { day, path, entryId, added: 'exists', when };
        }
        const summary = diarySummary(BLANK_DAY_MARK);
        ioOf().writeText('memory', memoryFile, jsonText({
            ...raw,
            [key]: [...rows, {
                    id: entryId,
                    kind: DIARY_KIND,
                    tier: 'long',
                    when,
                    what: summary.what,
                    source: `${DIARY_SOURCE_PREFIX}${day}`,
                    tokens: [],
                    state: '空白日',
                }],
        }));
        return { day, path, entryId, added: 'added', when };
    };
    /**
     * **日切当场写日记**（h31／E2；阻塞）：跨过的每一天逐日
     * ①读当天材料（`diaryMaterialsOf`：`lastAt` 落在该日 ⇒ `taken`；`at` 落在该日 ⇒ `fresh`）
     * ②**有材料** ⇒ 模型口（`writeDiary`；模型名/地址/预算归装配）→ 落 `app/runtime/diary/<day>.md`
     *   → `memory.json.entries[]` 追加一条 `kind='diary'`（`source='diary:<day>'`、`tier='long'`、`when`＝当日 23:59）
     *   → 顺带调巩固（`consolidateOnDiary`，`writeDiary` 内部口径不变）；
     * ③**没材料** ⇒ `writeBlankDay` 落空白日占位条目（不调模型、不编内容），**不抛**；
     * ④`days` 必须是**刚结束的那一天**（`diaryDaysAt` 给）：`when` 落在过去，`assertDayEndInPast` 兜住。
     *
     * **失败抛错只覆盖**：缺记忆库／缺模型口（有材料却没模型，写不成）／模型输出不合规／写盘抛错。
     * 「这一天本来没事」**不在**失败之列——否则日切那一刻窗口刚开、材料必空，游标永远推不动，
     * 每条信号都重启一次同样的失败（这正是 E2 要消灭的「白天无料可提」＋「白天全都 error」）。
     * 这里**没有**「折成 skipped 等整轮结束再补」的分支：那条路（`core/diary/trigger.ts` 的事后补写）不是日切这条时序。
     */
    const writeDayCutDiary = async (now, days) => {
        if (days.length === 0) {
            return { status: 'skipped', produced: { days: [] }, gaps: [], reason: '本次没有「刚结束的日」可写（同一日重跑／还没跨日界）⇒ 不写（一天一篇，同日不写第二篇）' };
        }
        // 〔H33·A2〕三个依赖用完即取：缺注入 ⇒ 抛并点名（阻塞链：抛＝本轮信号不派发）。
        const memoryFile = memoryFileOf();
        const diaryDir = diaryDirOf();
        const dayCut = dayCutOf();
        const rows = readMemoryRows(memoryFile);
        if (rows === null)
            fail(`日切写日记缺记忆库（${memoryFile}）：分不出「有材料」与「本来没事」⇒ 不写（阻塞）`);
        const wrote = [];
        let blankCount = 0;
        for (const day of days) {
            const bounds = diaryDayBounds(day, dayCut);
            const when = bounds.start + DIARY_DAY_END_SECONDS;
            assertDayEndInPast(day, when, now);
            const materials = diaryMaterialsOf(rows, bounds);
            if (materials.taken.length === 0 && materials.fresh.length === 0) {
                // 「这一天本来没事」⇒ 确定结局：落空白日占位条目（不调模型、不编内容），游标照常推进。
                const blank = writeBlankDay(day, now);
                blankCount += 1;
                wrote.push({ day, blank: true, path: blank.path, entryId: blank.entryId, added: blank.added, when: blank.when, ground: '日记系统.md §八.8：不强行生成内容，但强制生成条目本身' });
                continue;
            }
            const model = options.diaryModel;
            if (model === undefined) {
                fail(`日切写日记缺模型口（DueSettlementOptions.diaryModel 未给；${day} 有材料 ${String(materials.taken.length + materials.fresh.length)} 条）⇒ 阻塞：日切这一刻写不完日记就不往下走（禁止整轮结束后补写）`);
            }
            const run = await writeDiary({
                dayKey: day,
                taken: materials.taken,
                fresh: materials.fresh,
                dayEndSeconds: when,
                memoryFile,
                model,
                diaryDir,
                ...(options.diaryPrompts === undefined ? {} : { prompts: options.diaryPrompts }),
            });
            if (!run.written || run.entryId === null) {
                fail(`日切写 ${day} 的日记未写成：${run.reason}${run.gaps.length === 0 ? '' : `：${run.gaps.join('；')}`}（阻塞：不许跑完再补）`);
            }
            wrote.push({
                day,
                blank: false,
                path: run.path,
                entryId: run.entryId,
                what: run.what,
                tokens: run.tokens.length,
                consolidated: run.consolidated.length,
                taken: materials.taken.length,
                fresh: materials.fresh.length,
                when,
            });
        }
        // 结算侧留痕（`root/diary/<day>.json`）仍照旧写：它是结算账本，不是日记正文。
        const ledger = diaryLedger({ now, days });
        return {
            status: 'produced',
            produced: { memoryFile, dir: diaryDir, at: now, wrote, blankDays: blankCount, ledger: ledger.produced },
            gaps: [...ledger.gaps],
            reason: `日切当场写日记：${String(wrote.length)} 篇已落盘并进记忆（模型写 ${String(wrote.length - blankCount)} 篇／空白日占位 ${String(blankCount)} 篇；写完才往下走）`,
        };
    };
    /** 巩固：逐条判三触发（判定归既有件；级别／上限写点不归本 runner）。 */
    const consolidate = (input) => {
        // 〔H33·A2〕记忆库路径必注入（缺 ⇒ 抛并点名；本 runner 由 `stepRunner` 折成该步 gaps 里那句原话）。
        const memoryFile = memoryFileOf();
        const rows = readMemoryRows(memoryFile);
        if (rows === null) {
            return { status: 'missing', produced: { memoryFile }, gaps: [`记忆库文件不在（${memoryFile}）⇒ 没有可判的条目`], reason: '缺记忆库：巩固无从判定（不拿空库冒充「没有要巩固的」）' };
        }
        const judged = [];
        const triggered = [];
        const unjudgedIds = [];
        for (const row of rows) {
            const id = row['id'];
            if (typeof id !== 'string' || id === '')
                continue;
            // 只认**同名键**：情感强度／连续检索轮数／显式标记（不按别的字段猜，缺就记「未判」）。
            const signals = {
                ...(finite(row['emotionalIntensity']) ? { emotionalIntensity: row['emotionalIntensity'] } : {}),
                ...(Number.isInteger(row['consecutiveRetrievalRounds']) ? { consecutiveRetrievalRounds: row['consecutiveRetrievalRounds'] } : {}),
                ...(row['explicitMark'] === '//记住' ? { explicitMark: '//记住' } : {}),
            };
            const outcome = judgeConsolidationTriggers(signals);
            judged.push(id);
            if (outcome.triggered)
                triggered.push(id);
            else
                unjudgedIds.push(id);
        }
        return {
            status: 'produced',
            produced: { memoryFile, rows: rows.length, judged: judged.length, triggered, unjudged: unjudgedIds.length, applied: 0, at: input.now },
            gaps: triggered.length === 0
                ? []
                : ['巩固写点未执行：级别（普通／重要／核心）归调用方判（`core/memory/consolidation.ts` 文件头「三级门槛不在本函数里判定」）⇒ 本 runner 只判定、不代填级别、不写 `retentionCeiling`'],
            reason: `判定 ${String(judged.length)} 条：触发 ${String(triggered.length)} 条（判据＝consolidation-triggers.ts 三条件）`,
        };
    };
    /** 合并：只在「中断」时合（判据归 `merge.ts`）；结算这一步只跑判据并报数。 */
    const merge = (input) => {
        if (input.days.length === 0) {
            return { status: 'skipped', produced: { days: [] }, gaps: [], reason: '本次没有跨过的日 ⇒ 不做合并（合并是到期结算的一步）' };
        }
        // 〔H33·A2〕两个依赖用完即取：缺注入 ⇒ 抛并点名（由 `stepRunner` 折成该步 gaps 里那句原话）。
        const subconsciousFile = subconsciousFileOf();
        const mergeInterruptedScenes = mergeFnOf();
        if (!existsSync(subconsciousFile)) {
            return { status: 'skipped', produced: { subconsciousFile }, gaps: [`潜意识状态文件不在（${subconsciousFile}）⇒ 没有可合的场次`], reason: '没有潜意识库：合并无从谈起（不新建一份空库冒充合过）' };
        }
        const raw = readJsonFile(subconsciousFile);
        if (!isRecord(raw) || !isRecord(raw['store']))
            fail(`潜意识状态形状不符（${subconsciousFile}）：缺 store`);
        const store = raw['store'];
        const result = mergeInterruptedScenes(store, { interrupted: true });
        return {
            status: 'produced',
            produced: { subconsciousFile, attempted: result.attempted, steps: result.steps.length, activeSceneId: result.activeSceneId, at: input.now },
            gaps: ['合并结果未落盘：潜意识库的唯一原子写入口是回合末写入（`core/subconscious/turn-write.ts`）⇒ 本 runner 只跑判据并报数，不新增第二写入口'],
            reason: result.attempted ? `跑了延迟合并：${String(result.steps.length)} 步（活跃场次 ${String(result.activeSceneId)} 一点不合）` : '没有已中断的场次 ⇒ 一步都不合（口径：只在中断时合）',
        };
    };
    /**
     * 侵蚀：〔H96·sd〕**已退役**——日界不再驱动结算。
     *
     * 改前（逐字）：`days.length === 0` ⇒ `skipped`；否则 `settleDayBoundaryFile(subconsciousFile, {dayBoundariesCrossed: days.length})`，
     * `idle += 跨过天数` ⇒ 重算侵蚀比例 ⇒ 写回状态文件（h95 实测：回拨 `lastSettledDay` 3 天 ⇒ `crossed=3`、`idle` Δ=42）。
     * 改后：无论 `days` 多长，**一律 `skipped`** 并具名写明「日界不再驱动结算（H96：结算触发＝长睡眠事件）」；
     * 读数里仍回交 `days`／`dayBoundariesCrossed`＝`0`（它只是「本次跨过了几天」这个事实，**不再是**结算依据）。
     * 依据：所有者裁定「睡眠替代日切」＋ `app/reports/h95-verify.md` §1-E1（产品行为上从未替代）。
     * `settleDayBoundaryFile` 注入格保留但**不再使用**（装配九格契约不动，见文件末「已载的短板」的死注入登记）。
     */
    const erosion = (input) => {
        return {
            status: 'skipped',
            produced: {
                days: [...input.days],
                dayBoundariesCrossed: 0,
                retiredBy: 'H96·sd',
                note: '本步不再结算：日界已退出结算轴（触发＝长睡眠事件，见 sleep-settle）',
            },
            gaps: [],
            reason: '日界不再驱动结算（H96：结算触发＝长睡眠事件）⇒ 本步整段不发生；跨过的日只作为事实回交，不用于结算',
        };
    };
    /**
     * 〔H96·sd〕**长睡眠结算**：事件源＝结算账本里的 `state.sleep`（`hibernate` 刚写下的 `wokeAt`＋`fallAsleepAt`）。
     *
     * 四道判断（顺序即语义）：
     * 1. 账本里没有睡眠记录／仍在睡着（`hibernating:true`）／`wokeAt === null` ⇒ `skipped`（**没有已确认的唤醒事件**）；
     * 2. `sleepSettledWokeAt === sleep.wokeAt` ⇒ `skipped`（**幂等**：同一次唤醒只结算一次）；
     * 3. `fallAsleepAt === null` 或 `wokeAt < fallAsleepAt` ⇒ 抛（坏状态，不猜睡了多久）；缺 `fallAsleepAt` 时 `stepRunner` 折成 `skipped`＋`gaps`；
     * 4. 其余 ⇒ `settleSleepFile(subconsciousFile, {now, asleepSeconds, inject: sleepParams})`，
     *    把这次睡眠按五步跑完（①清理 ②一轮 ③二轮 ④三层 ⑤推进一个时间单位），
     *    然后**无论够不够长**都把 `sleepSettledWokeAt = wokeAt` 写进账本（不够长也要标记已消费，否则同一 wake 每拍重算）。
     *
     * 「多长算长睡眠」不在本件：`asleepSeconds` 与判据的比较在 `sleep-rhythm.ts:isLongSleep`（经 `settleSleep`）。
     */
    const sleepSettle = (input) => {
        const sleep = state.sleep;
        if (sleep === null || sleep === undefined) {
            return {
                status: 'skipped',
                produced: { sleep: null },
                gaps: [],
                reason: '没有已确认的睡眠事件（结算账本 state.sleep 为 null）⇒ 本步不发生',
            };
        }
        if (sleep.hibernating) {
            return {
                status: 'skipped',
                produced: { hibernating: true, fallAsleepAt: sleep.fallAsleepAt },
                gaps: [],
                reason: '仍在睡着（hibernating=true）⇒ 没有已确认的唤醒事件，本步不发生',
            };
        }
        if (sleep.wokeAt === null || sleep.wokeAt === undefined) {
            return {
                status: 'skipped',
                produced: { hibernating: false, wokeAt: null },
                gaps: [],
                reason: '没有已确认的唤醒事件（state.sleep.wokeAt 为 null）⇒ 本步不发生',
            };
        }
        const wokeAt = sleep.wokeAt;
        if (state.sleepSettledWokeAt === wokeAt) {
            return {
                status: 'skipped',
                produced: { wokeAt, sleepSettledWokeAt: state.sleepSettledWokeAt },
                gaps: [],
                reason: `该次唤醒已结算过（幂等键 sleepSettledWokeAt=${String(wokeAt)}）⇒ 同一次唤醒不结算第二遍`,
            };
        }
        if (sleep.fallAsleepAt === null || sleep.fallAsleepAt === undefined) {
            fail('结算账本说已唤醒但缺 fallAsleepAt：坏状态，不猜睡了多久（不垫 0）');
        }
        if (wokeAt < sleep.fallAsleepAt) {
            fail(`唤醒时刻 ${String(wokeAt)} 早于入睡时刻 ${String(sleep.fallAsleepAt)}：坏状态，不猜`);
        }
        // 两格依赖用完即取：缺注入 ⇒ 抛并点名（由 `stepRunner` 原样再抛，不折成读数）。
        const subconsciousFile = subconsciousFileOf();
        const settleSleepFile = settleSleepFnOf();
        const params = sleepParamsOf();
        const asleepSeconds = wokeAt - sleep.fallAsleepAt;
        const result = settleSleepFile(subconsciousFile, {
            now: input.now,
            asleepSeconds,
            inject: { rhythm: params.rhythm, thirdLayer: params.thirdLayer },
        });
        // 幂等键落账本：不够长也写（否则同一 wake 每拍重算一次）。
        writeState({ ...state, sleepSettledWokeAt: wokeAt });
        const reading = result.reading;
        return {
            status: 'produced',
            produced: {
                subconsciousFile,
                wokeAt,
                fallAsleepAt: sleep.fallAsleepAt,
                asleepSeconds,
                longSleepSeconds: reading.longSleepSeconds,
                isLongSleep: reading.isLongSleep,
                segment: reading.segment,
                steps: reading.steps,
                prune: reading.prune,
                countsBefore: reading.countsBefore,
                countsAfter: reading.countsAfter,
                sameScene: reading.sameScene,
                crossScene: reading.crossScene,
                thirdLayerCreatedCount: reading.thirdLayer.createdCount,
                settle: reading.settle,
                sleepSettledWokeAt: wokeAt,
            },
            gaps: reading.isLongSleep
                ? []
                : [`本次睡眠 ${String(asleepSeconds)} 秒未达长睡眠判据 ${String(reading.longSleepSeconds)} 秒 ⇒ 五步整段不发生（已按幂等键记下这次唤醒，不重复尝试）`],
            reason: reading.isLongSleep
                ? `长睡眠结算：删意群 ${String(reading.prune.deletedSenseGroupCount)}／删整句 ${String(reading.prune.deletedDetailCount)}／沉点 ${String(reading.prune.retiredPointCount)}；细节 ${String(reading.countsBefore.details)}→${String(reading.countsAfter.details)}；时间单位 ${String(reading.settle.timeUnits)}`
                : `唤醒已确认但睡眠不够长（${String(asleepSeconds)} 秒 < ${String(reading.longSleepSeconds)} 秒）⇒ 五步 skiped-not-long-sleep`,
        };
    };
    /** 入睡／复苏（判定归 `hibernate.ts`；世界提示归 `hibernate` 模块，本 runner 只记账）。 */
    const hibernate = (input) => {
        // 〔H33·A2〕两份依赖用完即取：缺注入 ⇒ 抛并点名（由 `stepRunner` 折成该步 gaps 里那句原话）。
        const p = paramsOf();
        const cacheRoot = cacheRootOf();
        let lastSeenAt;
        try {
            lastSeenAt = lastSeenAtOf(cacheRoot);
        }
        catch (error) {
            return { status: 'missing', produced: { cacheRoot }, gaps: [`读不到 lifecycle 片区的最后在场：${error instanceof Error ? error.message : String(error)}`], reason: '缺「最后在场」⇒ 离线时长无依据，不判入睡（不按 0 顶）' };
        }
        if (lastSeenAt === null) {
            return { status: 'missing', produced: { cacheRoot, thresholdDays: p.offlineHibernateDays }, gaps: ['`lifecycle` 片区还没有 lastSeenAt（没打开过／台账被清）⇒ 离线时长无依据'], reason: '缺最后在场时刻：不判入睡、不判复苏（不猜）' };
        }
        const offline = offlineDuration(lastSeenAt, input.now, p);
        const asleep = state.sleep?.hibernating === true;
        if (!asleep) {
            const decision = shouldHibernate({ lastSeenAt, now: input.now, params: p });
            if (!decision.hibernate) {
                return { status: 'skipped', produced: { offlineDays: offline.days, thresholdDays: decision.thresholdDays }, gaps: [], reason: decision.reason };
            }
            const fallAsleepAt = fallAsleepAtOf(lastSeenAt, p);
            const record = {
                hibernating: true,
                fallAsleepAt,
                wokeAt: null,
                offlineDays: offline.days,
                thresholdDays: decision.thresholdDays,
                lastSeenAtAtSleep: lastSeenAt,
                reason: decision.reason,
                at: input.now,
            };
            writeState({ ...state, sleep: record });
            return { status: 'produced', produced: { ...record, memoryClock: '睡着期间记忆不推进（`hibernate.ts:memoryTimeAt` 口径）' }, gaps: [], reason: `入睡：${decision.reason}` };
        }
        const prior = state.sleep;
        // 「回来了」＝读到的最后在场**晚于**入睡那一刻记下的那个（她真的又出现了），且离线时长已不足阈值。
        const cameBack = prior.lastSeenAtAtSleep !== null && lastSeenAt > prior.lastSeenAtAtSleep;
        if (!cameBack) {
            return { status: 'skipped', produced: { hibernating: true, offlineDays: offline.days, fallAsleepAt: prior.fallAsleepAt }, gaps: [], reason: `仍在睡着（离线 ${offline.days.toFixed(3)} 天；最后在场没有更新到入睡之后）⇒ 不复苏` };
        }
        if (prior.fallAsleepAt === null)
            fail('结算状态说在睡着但缺 fallAsleepAt：坏状态，不猜入睡时刻');
        if (input.now < prior.fallAsleepAt)
            fail(`复苏时刻 ${String(input.now)} 早于入睡时刻 ${String(prior.fallAsleepAt)}`);
        const sleptSeconds = input.now - prior.fallAsleepAt;
        const record = {
            hibernating: false,
            fallAsleepAt: prior.fallAsleepAt,
            wokeAt: input.now,
            offlineDays: offline.days,
            thresholdDays: prior.thresholdDays,
            lastSeenAtAtSleep: lastSeenAt,
            reason: `复苏：她回来了（最后在场 ${String(lastSeenAt)} > 入睡时的 ${String(prior.lastSeenAtAtSleep)}）；冬眠 ${(sleptSeconds / p.daySeconds).toFixed(3)} 天`,
            at: input.now,
        };
        writeState({ ...state, sleep: record });
        return { status: 'produced', produced: { ...record, sleptSeconds }, gaps: ['复苏的世界提示未由本 runner 发：归 `hibernate` 模块（本件只记结算侧账本，不重复发消息）'], reason: record.reason };
    };
    /* ── runner 表（顺序即结算序）────────────────────────────────────────────────────── */
    /**
     * **同步链**的执行体。`diary-write` 这一格在同步链里＝**结算账本**（`diaryLedger`）：
     * 日记正文的阻塞写不在这张表里（它要 `await` 模型口），见 `writeDayCutDiary`／`runDayCut`。
     * 〔H96·sd〕`sleep-settle` 在**末尾**（必须排在 `hibernate` 之后读它刚写下的唤醒）。
     */
    const runners = {
        'diary-write': (now, days) => diaryLedger({ now, days }),
        consolidate: (now) => consolidate({ now }),
        merge: (now, days) => merge({ now, days }),
        erosion: (now, days) => erosion({ now, days }),
        hibernate: (now) => hibernate({ now }),
        'sleep-settle': (now) => sleepSettle({ now }),
    };
    const callOf = (id, now, day) => ({
        job: id,
        idempotencyKey: `due-settlement:${id}:${day}`,
        dueAt: now,
        cause: 'due-settlement',
        detail: `到期结算：${day} 的「${id}」`,
    });
    /** 一步落账（同步链与阻塞链共用）：`seq` 递增、进内存表、追加 `steps.jsonl`。 */
    const recordStep = (id, at, call, outcome, startedMs) => {
        const day = state.lastSettledDay ?? '';
        seq += 1;
        const step = {
            seq,
            runner: id,
            status: outcome.status,
            at,
            idempotencyKey: call?.idempotencyKey ?? `due-settlement:${id}:${day}`,
            dueAt: call?.dueAt ?? at,
            ms: msSince(startedMs),
            produced: outcome.produced,
            gaps: [...outcome.gaps],
            reason: outcome.reason,
        };
        steps.push(step);
        appendStep(step);
        return step;
    };
    /**
     * 单跑一个 runner（同步链：**真失败**折成读数；**缺注入原样再抛**）。
     * 〔H33·A2 二轮〕改前这里把「缺注入」也折成 `skipped`＋`gaps` ⇒ 装配缺项在读数上被吃掉。
     */
    const stepRunner = (id, call, days) => {
        // 〔H39·FD·D-3〕没有 `dueAt` 时按 `lastRunAt` 起算；`lastRunAt` 现在**过只前进守卫**（见 `advanceTimeAnchor`）
        // ⇒ 这个基准不会低于盘上锚点（审计 `h39-D.md` D-3 末段那条「倒流后的 lastRunAt 当基准」已不成立）。
        const at = call?.dueAt ?? state.lastRunAt ?? 0;
        const started = stepStartSeconds();
        let outcome;
        try {
            outcome = runners[id](at, days ?? []);
        }
        catch (error) {
            // 缺注入＝装配少给一格 ⇒ 抛（点名原话已在错误里），不折成「这一步跳过了」的读数。
            if (isMissingInjection(error))
                throw error;
            outcome = {
                status: 'skipped',
                produced: {},
                gaps: [`runner「${id}」抛错：${error instanceof Error ? error.message : String(error)}`],
                reason: `runner「${id}」失败（不跳过、不假装跑过；原因见 gaps）`,
            };
        }
        return recordStep(id, at, call, outcome, started);
    };
    /**
     * **阻塞跑一步**（h31／E2 的日切日记）：失败时**先落一行读数**（原因看得见），再把错**真抛**出去
     * ——不折成 `skipped`，也不留「回头再补」的口子。
     */
    const stepRunnerBlocking = async (id, call, days, body) => {
        const started = stepStartSeconds();
        let outcome;
        try {
            outcome = await body(call.dueAt, days);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            recordStep(id, call.dueAt, call, {
                status: 'skipped',
                produced: {},
                gaps: [`runner「${id}」抛错：${message}`],
                reason: `runner「${id}」失败：日切这一刻写不完 ⇒ 阻塞（不折成成功后补写）`,
            }, started);
            throw error instanceof Error ? error : new Error(message);
        }
        return recordStep(id, call.dueAt, call, outcome, started);
    };
    /* ── 驱动步：`jobs.timer`（日历档）／`jobs.beat`（心跳档）的唯一调用方 ─────────────── */
    const runDriver = (kind, now) => {
        const started = stepStartSeconds();
        const build = kind === 'timer' ? options.drivers?.timer : options.drivers?.beat;
        if (build === undefined) {
            return { at: now, driver: kind, status: 'missing', calls: [], receipts: [], reason: `没有 ${kind} 的入参装配（调用方未给）⇒ 本拍不调 jobs.${kind}（不发明依据）`, ms: msSince(started) };
        }
        if (jobs === null) {
            return { at: now, driver: kind, status: 'missing', calls: [], receipts: [], reason: 'jobs 未接（bindJobs 没调）⇒ 本拍不调', ms: msSince(started) };
        }
        try {
            const input = kind === 'timer' ? options.drivers.timer(now, state) : options.drivers.beat(now, state);
            if (isDriverSkip(input))
                return { at: now, driver: kind, status: 'missing', calls: [], receipts: [], reason: input.skipReason, ms: msSince(started) };
            const result = kind === 'timer' ? jobs.timer(input) : jobs.beat(input);
            const calls = result.calls.map((call) => `${call.job}@${call.cause}/${call.idempotencyKey}`);
            const receipts = result.receipts.map((receipt) => `${receipt.job}:${receipt.status}`);
            const fired = { ...state.fired };
            for (const call of result.calls)
                if (fired[call.idempotencyKey] === undefined)
                    fired[call.idempotencyKey] = now;
            // `jobs.beat` 回灌的档位落盘（否则每拍都被当首拍，升／降档冷却形同不存在）
            const heartbeat = kind === 'beat'
                ? (result.heartbeat?.state)
                : undefined;
            const nextHeartbeat = heartbeat !== undefined && finite(heartbeat.intervalMs) && finite(heartbeat.changedAt)
                ? { intervalMs: heartbeat.intervalMs, changedAt: heartbeat.changedAt }
                : state.heartbeat;
            writeState({
                ...state,
                fired,
                heartbeat: nextHeartbeat,
                // 〔H39·FD·D-3〕驱动拍的锚点走「只前进」守卫（倒流不写成新基准）
                ...(kind === 'timer'
                    ? { lastTimerAt: advanceTimeAnchor('lastTimerAt', state.lastTimerAt, now) }
                    : { lastTickAt: advanceTimeAnchor('lastTickAt', state.lastTickAt, now) }),
            });
            return { at: now, driver: kind, status: 'run', calls, receipts, reason: `jobs.${kind} 真调：排出 ${String(result.calls.length)} 条作业，收据 ${String(result.receipts.length)} 条`, ms: msSince(started) };
        }
        catch (error) {
            // 〔H33·A2 二轮〕入参装配缺一格（如 `timer` 里的 `settlementRun.dayCut`）⇒ 抛，不折成 `status:'error'` 读数。
            if (isMissingInjection(error))
                throw error;
            return { at: now, driver: kind, status: 'error', calls: [], receipts: [], reason: `jobs.${kind} 调用失败：${error instanceof Error ? error.message : String(error)}`, ms: msSince(started) };
        }
    };
    /* ── 一次到期结算（挂载点）────────────────────────────────────────────────────────── */
    /** 本次**跨过的日界**（＝开张的日；同一份算术：`run()` 与 `jobRunners` 被作业调起时都用它）。 */
    const daysAt = (now) => {
        if (state.lastSettledDay === null)
            return [];
        const dayCut = dayCutOf(); // 〔H33·A2〕日切口径必注入（缺 ⇒ 抛并点名）
        const day = dayKeyAt(now, dayCut);
        // 回放**旧时刻**（作业的 `dueAt` 常常早于「已结算到的最后一天」）⇒ 不反算区间：
        // `dayKeysBetween` 只接受正向区间（反向即抛），而「补写历史日」不归本 runner（不假装能重算过去）。
        if (day <= state.lastSettledDay)
            return [];
        return dayKeysBetween(state.lastSettledDay, day, dayCut);
    };
    /**
     * **h31／E2 修正①**：本次**该写日记**的日＝刚结束的那一天。
     *
     * 日键 `D` 覆盖 `[startOf(D), startOf(D+1))`（`core/refresh.ts:dayKeyAt` 的逆）。于是：
     * - `startOf(D)` 那一刻 `dayKeyAt(now) === D` ⇒ 窗口刚关掉的是 **`previousDay(D)`**；
     * - `daysAt` 给的是**开张的日**（用作「跨了几个日界」的刻度，`erosion`／`merge` 都按它数）；
     *   整体前移一天 ⇒ 区间内**窗口关掉的那些日**，与「游标推进到 `D`」恰好互补，一天不多一天不少。
     *
     * 前移用既有件 `core/diary/trigger-ledger.ts:previousDay`（纯日键算术），本件**不另写一份**。
     */
    const diaryDaysAt = (now) => daysAt(now).map((day) => previousDay(day));
    const runChain = (now) => {
        const day = dayKeyAt(now, dayCutOf()); // 〔H33·A2〕日切口径必注入（缺 ⇒ 抛并点名，不猜切点）
        const crossedDays = daysAt(now);
        const diaryDays = diaryDaysAt(now);
        const chainSteps = [];
        let error = null;
        try {
            // 跨日 → 日记 → 巩固 → 合并 → 侵蚀；离线满阈值 → 入睡/复苏。
            // 注意：这一条链**不写日记正文**（`diary-write` 这一步在此只落结算账本）；日记的阻塞写归 `runDayCut`。
            for (const id of SETTLEMENT_RUN_ORDER) {
                chainSteps.push(stepRunner(id, callOf(id, now, day), id === 'diary-write' ? diaryDays : crossedDays));
            }
            const nextDay = crossedDays.length > 0
                ? crossedDays[crossedDays.length - 1]
                // 回放旧时刻（`dueAt` 早于已结算日）⇒ 游标**只前进**，不被历史作业拉回去。
                : (state.lastSettledDay !== null && state.lastSettledDay > day ? state.lastSettledDay : day);
            writeState({ ...state, lastSettledDay: nextDay, lastRunAt: advanceTimeAnchor('lastRunAt', state.lastRunAt, now) });
        }
        catch (caught) {
            // 〔H33·A2 二轮〕缺注入**不折成 `report.error` 读数**：与 `run()` 同一条口径，原样再抛并点名。
            if (isMissingInjection(caught))
                throw caught;
            error = caught instanceof Error ? caught.message : String(caught);
        }
        const report = {
            at: now,
            day,
            crossedDays: [...crossedDays],
            diaryDays: [...diaryDays],
            steps: chainSteps,
            drivers: [],
            error,
        };
        lastRun = report;
        return report;
    };
    /**
     * **日切结算（阻塞，h31／E2）**：挂载点的真正执行体。
     * ① 日切当场写完**刚结束那一天**的日记（`writeDayCutDiary`，逐日 `await`；含模型调用；无事日→空白日占位）；
     * ② 再跑其余四步（巩固／合并／侵蚀／入睡）；
     * ③ 推进 `lastSettledDay`，然后才把报告交回去。
     * 日记那一步**失败即抛**（读数是先落一行再抛）——本条 `now` 的结算不成立，信号不派发。
     */
    const runDayCut = async (now) => {
        const day = dayKeyAt(now, dayCutOf()); // 〔H33·A2〕日切口径必注入（缺 ⇒ 抛并点名，不猜切点）
        const crossedDays = daysAt(now);
        const diaryDays = diaryDaysAt(now);
        const chainSteps = [];
        // ① 日记：跨日就当场写（阻塞在 `await` 上；写不成 ⇒ 抛）
        // 〔动作反馈〕真去写日记了 ⇒ 报一次「在写日记」；写完（成或败）回「在想」。
        options.onDiaryPhase?.('diarizing');
        try {
            chainSteps.push(await stepRunnerBlocking('diary-write', callOf('diary-write', now, day), diaryDays, writeDayCutDiary));
        }
        finally {
            options.onDiaryPhase?.('thinking');
        }
        // ② 其余四步（口径与同步链同一份）
        for (const id of SETTLEMENT_RUN_ORDER) {
            if (id === 'diary-write')
                continue;
            chainSteps.push(stepRunner(id, callOf(id, now, day), crossedDays));
        }
        const nextDay = crossedDays.length > 0
            ? crossedDays[crossedDays.length - 1]
            : (state.lastSettledDay !== null && state.lastSettledDay > day ? state.lastSettledDay : day);
        writeState({ ...state, lastSettledDay: nextDay, lastRunAt: advanceTimeAnchor('lastRunAt', state.lastRunAt, now) });
        const report = {
            at: now,
            day,
            crossedDays: [...crossedDays],
            diaryDays: [...diaryDays],
            steps: chainSteps,
            drivers: [],
            error: null,
        };
        lastRun = report;
        return report;
    };
    const run = async (now) => {
        // 先结账（日切阻塞写日记 ⇒ 其余四步），再调驱动：驱动的作业收据会经 `jobRunners` 再进一次链
        // （那次按日幂等 ⇒ 全是 `skipped`）。日记写不成 ⇒ 这里 reject，驱动不再跑。
        // 〔H33·A2 订正〕**缺注入一律真抛**（不再折成 `error` 读数）：判据原文「缺注入 ⇒ 抛错（点名缺哪个）」。
        // 装配缺项 ⇒ 本条信号不派发（`core/main.ts:pump()` 折 `stopped='error'`）；要产品跑通就由装配方注入，
        // 不是让模块把缺项咽下去。见 `app/reports/h33-inject.md`「装配侧补丁」。
        const chained = await runDayCut(now);
        const driverReadouts = [];
        // 驱动：把 `jobs.timer`（日历档）／`jobs.beat`（心跳档）真调一次（它们的收据里有 `unrun` 就说明执行体没接上）。
        for (const kind of ['timer', 'beat']) {
            const readout = runDriver(kind, now);
            driverReadouts.push(readout);
            driverSteps.push(readout);
        }
        const report = { ...chained, drivers: driverReadouts };
        lastRun = report;
        return report;
    };
    const jobRunners = {
        'diary-write': (call) => { stepRunner('diary-write', call, diaryDaysAt(call.dueAt)); },
        consolidate: (call) => { stepRunner('consolidate', call, daysAt(call.dueAt)); },
        merge: (call) => { stepRunner('merge', call, daysAt(call.dueAt)); },
        erosion: (call) => { stepRunner('erosion', call, daysAt(call.dueAt)); },
        hibernate: (call) => { stepRunner('hibernate', call, daysAt(call.dueAt)); },
        // 〔H96·sd〕长睡眠结算：不看日界（`days` 传空——它的依据是账本里的 `state.sleep`，不是跨过几天）。
        'sleep-settle': (call) => { stepRunner('sleep-settle', call, []); },
    };
    return {
        run,
        runDayCut,
        runChain,
        jobRunners,
        stepRunner: (id, call) => {
            const at = call?.dueAt ?? state.lastRunAt ?? 0;
            // 〔H96·sd〕`sleep-settle` 不看日界（依据＝账本里的唤醒事件）⇒ 不为此去算日键（缺 `dayCut` 也不该挡它）。
            if (id === 'sleep-settle')
                return stepRunner(id, call, []);
            return stepRunner(id, call, id === 'diary-write' ? diaryDaysAt(at) : daysAt(at));
        },
        bindJobs: (port) => { jobs = port; },
        steps: () => [...steps],
        drivers: () => [...driverSteps],
        lastRun: () => lastRun,
        state: () => state,
        anchorRollbacks: () => [...rollbacks],
        root,
        stateFile,
        /** 〔H33·A2〕日切口径以取值器交出去（缺注入 ⇒ 读它就抛并点名，不返回一个编出来的切点）。 */
        get dayCut() {
            return dayCutOf();
        },
    };
}
/** 日记三态里的「断档」痕迹文本（随条目回交，便于核验一眼认出这是系统事后推断，不是她写的）。 */
export const SETTLEMENT_DIARY_TRACE = GAP_TRACE;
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
//# sourceMappingURL=due-settlement.js.map