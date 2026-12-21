/**
 * `ui-api-post-turn.ts` —— **turn.post 整理那一拍**（时段收尾＋整理后的记忆 v2 段）。
 *
 * 后台不写断面：结果收进边界件，由前台下一轮并进唯一一次 snapshot 写。
 */
import { type SignalModulePorts, type SignalModuleSpec } from './ui-api-wired.js';
import type { UiWriteApiConfig } from './ui-api-config.js';
import type { TurnPostPlan } from './ui-api-turn-types.js';
/**
 * 〔turn.post〕**「回合之后」那一拍：原来排在 `/turn` `return` 之前的 ③④ 两段，原样搬到这里跑。**
 *
 * ## 搬了什么（一行算式都没改）
 * - ③ 时段收尾整理：仍调 `closeDaypartOnBoundary`（它内部是 `closeDaypartAndPersist` → `tidyDaypartSegments`，
 *   两条链的逻辑行一个字没动）；区别只有两处：
 *   ① `now` 用**这一拍**的时刻（`context.now`＝main 的 `roundAt`），不再是上一轮的入口钟；
 *   ② 〔双泵·v2〕`persist:false` ⇒ **边界标记／缺口不再写断面**：本函数把它们收进
 *   `state/tidy-boundary.json`（`ports.writeTidyBoundary`，仍走 `main.io`）。
 * - ④ 信念链：**已拆成独立后台任务 `creed.post`**（〔拆链〕）。本函数只把「本次整理动到的桩」登记进
 *   `state/creed-pending.json`（纯数据，不调信念模型）；完整链（①②③④⑤⑥）由 `creedTick` 每拍跑 1 个桩。
 * - 底色／13 轴回写：仍用 `applyBaseWriteback`／`writeBaseBack`／`writeAxesBack`，写前仍过
 *   `assertSnapshotBaseUnchanged` ＋ `assertBaseUnchanged` 那两道闸（R68／R109 的同一套，不是第二套）。
 * - 期待链的**摘要那一腿**：跟着摘要一起搬过来（摘要这一拍才存在）；原话那一腿仍在 `/turn` 里。
 *
 * ## 〔双泵·单写者〕为什么后台一个字都不写断面
 * 断面只有前台一个写者（`docs/plan-call-chain.md` v2 §2.2 第 3 条）。原来后台经 `writeSnapshot` 改断面，
 * 现在改成「记进边界件、由前台并进下一轮那一次 snapshot 写」：
 * - `character.lastTidyAt`／`lastTidyGap`（边界与缺口）⇒ 边界件 `patch.character`；
 * - `initParams`（成长那轮的新基座／13 轴当前值）⇒ 边界件 `patch.initParams`，前台用
 *   `writeInitParams` 并在同一轮（**紧接断面写之后、前台自己那两条回写之前**）落盘。
 * ⚠️ **仍留在后台的一处如实登记**：`writeBaseBack`／`writeAxesBack` 写的是断面文件的
 * `initParams` 块（`core/init/init-params.ts:writeInitParams` 的原子写），**不是** `writeSnapshot` 这条写口；
 * 它们与前台 `/turn` 用的是同一套（R68／R109 的闸不变），本单不改这条口径。
 *
 * ## 幂等与失败（照旧）
 * - 同一时段重复跑 ⇒ 先读边界件：`daypartKey` 相等即跳过（`skipped`，一次模型调用都不发）；
 *   `closeDaypartOnBoundary` 自己那道（断面 `character.lastTidyAt.daypartKey`）照旧跑，两闸独立；
 * - 整理抛错 ⇒ 边界件落 `gap`（`时段收尾失败：<原因>`）＋ 补丁 `character.lastTidyGap`，
 *   **标记不动**，未整理段原样留着；
 * - 本函数的错误**不吞**：抛出去由 main 折成 `stopped='error'`，后台泵把 `postError` 记进日志。
 *
 * ## 阶段反馈
 * `markTurnPhase('tidying', …, 'post')` ⇒ 页面上她「在整理记忆」（页面显示逻辑不变）；
 * 跑完**只在阶段仍属于后台时**回到 `idle`（前台若已经开跑，不抢它的阶段）。
 */
export declare function postTurnWork(config: UiWriteApiConfig, plan: TurnPostPlan, context: {
    readonly now: number;
    readonly ports: SignalModulePorts;
}): Promise<Record<string, unknown>>;
/** 进程级整理段闸：拿不到就排队；`body` 抛错也一定归还（不会把后面的整理段永远卡住）。 */
export declare function withTidySlot<T>(log: (line: string) => void, body: () => Promise<T>): Promise<T>;
/**
 * 〔turn.post〕**入口登记的整理模块**（`on:['turn.post']`）。
 *
 * `matches` 沿用既有手法只认自己那一条：载荷 `kind === 'daypart-tidy'` 才跑（别的「回合之后」活计
 * 将来挂在同一个信号上也不会被这里顺手跑掉）。没拿到写口（自跑直连 `createWiredMain`）⇒ 当场抛，
 * 不静默跳过（断面标记该落却没落，比抛错更难查）。
 *
 * 〔双泵·后台单段〕整段套在 {@link withTidySlot} 里：**全进程同一时刻只有一个整理段**（理由见该件注释）。
 */
export declare function turnPostModuleSpec(config: UiWriteApiConfig): SignalModuleSpec;
