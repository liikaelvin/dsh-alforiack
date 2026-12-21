import { type ProactiveEvent, type ProactiveStamp } from '../core/proactive-refresh.js';
import { type Snapshot, type SnapshotWrite } from '../core/snapshot.js';
import { type ProactiveAxes, type RateMemory } from '../core/proactive-rate.js';
import type { ClockSource } from '../ports/clock.js';
/** 记忆库（产品读口；条目形状见 `readMemoryRows`）。 */
export declare const PROACTIVE_MEMORY_FILE = "app/runtime/memory.json";
/**
 * `R3`：记忆库里的**条目数组键**——产品口（`memory-library/v1`，`app/data/memory-schema.json` 的 `file` 指向本件）
 * 用 `entries`；原型期旧形状（`app/scripts/proactive.mjs`、`app/data/refresh-config.json` 的注记）用 `memories`。
 * **两种都认，`entries` 优先**。改前只读 `memories` ⇒ 真盘（键是 `entries`）恒判「记忆库为空」，
 * 于是主动判断/率的时间腿恒 0、「无料可提」是**读错键**造成的假象。
 */
export declare const MEMORY_ROWS_KEYS: readonly ["entries", "memories"];
/**
 * 记忆库里一条**长期记忆**（只取本层要用的四格；其余格原样不进内存）。
 *
 * 字段来源（`app/data/memory-schema.json` 的 `file`＝`app/runtime/memory.json`；`team/spec-memory.md` L35
 * 「演化占位：`forgetting`／`activation`／`recallCount`／`firstAt`／`lastAt`／`occurrences`」）：
 * - `id`：原样（去重键）；
 * - `text`：正文（缺则退回 `quote`，再缺给空串——本层只把它当「料」的标签，不造字）；
 * - `activation`：演化占位「当前激活值」，率的指数以它作**基点**（旧形状叫 `initialActivation`，同格同义）；
 * - `lastAt`：演化占位「上次提及的真实时刻」（旧形状叫 `lastMentionedAt`，同格同义；再缺退 `at`＝写入时刻）。
 * ⚠️ 这四处是**字段名映射**，不是新数值：本层不补 0、不补默认值。
 * ⚠️ 演化占位**还没标定的记忆**（建档链产出的条目就只有 `id`／`text`／`quote`）⇒ 两格如实记 `null`：
 *   - 它们**仍是料**（`id`＋正文可指认，`self-act` 可以拿它当话题）；
 *   - 但它们**进不了时间腿**（率需要两个数）——`readRateMemory` 只搬两格都是有限数的行。
 *   改前把「缺这两格」当读错库**抛错** ⇒ 建档链刚产出的断面跑一轮就 500（门禁 `S4b` 红在该抛错上），
 *   而「读错库」本来由「条目数组键都不在」单独判（那条仍抛）。
 */
export interface MemoryRow {
    readonly id: string;
    readonly text: string;
    /** 演化占位「当前激活值」；没标定 ⇒ `null`（不补 0）。 */
    readonly activation: number | null;
    /** 演化占位「上次提及时刻」（epoch 秒）；没标定 ⇒ `null`（不补 0）。 */
    readonly lastAt: number | null;
    /**
     * 〔B-39〕**这条记忆自己的巩固级别**（`普通`／`重要`／`核心`）；记录上没有该键（`core/memory/field-hosts.ts:70-72`
     * 已登记缺宿主）⇒ `null`，读口把它按「普通」计（方案 §0.2：今天所有记忆都还没分级）。
     */
    readonly level: '普通' | '重要' | '核心' | null;
    /** 〔B-39〕**这条记忆自己的情感强度** `s_i∈[0,1]`（`memory-schema.json` 的 `blocks.recall.arousal`）；缺 ⇒ `null`（不进时间腿，不补 0）。 */
    readonly intensity: number | null;
}
/** 率的判据与归一化上下界（`rate-core` 的单一事实源；代码内无默认值）。 */
export declare const PROACTIVE_CONFIG_FILE = "app/data/proactive-config.json";
/** 一次刷新要的依赖：钟（**每事件读一次**）＋三个文件的路径（只给自跑／测试换路径）。 */
export interface ProactiveRefreshDeps {
    readonly clock: ClockSource;
    readonly snapshotFile?: string;
    readonly memoryFile?: string;
    readonly configFile?: string;
}
/** 一次刷新的证据：算出的读数 ＋ 写回的断面 ＋ 落盘回执。 */
export interface ProactiveRefreshRun {
    readonly event: ProactiveEvent;
    readonly stamp: ProactiveStamp;
    readonly snapshot: Snapshot;
    readonly write: SnapshotWrite;
}
/**
 * 记忆库 → 条目行（`readRateMemory` 与「自主行动的料」共用**这一个**读口）。
 * - 空库（条目数组存在但 0 条）⇒ `[]`（如实「没有料」，不编）；
 * - 文件里两个条目键都没有 ⇒ **抛**（不静默当空库——这正是 `R3` 的病因）；
 * - 演化占位还没标定的条目（缺 `activation`／`lastAt`）⇒ **收下但两格记 `null`**：是料、不进时间腿（见 `MemoryRow`）；
 * - 有条目但一条都**没有 `id`** ⇒ **抛**（那是形状坏了，不当空库）。
 */
export declare function readMemoryRows(file?: string): readonly MemoryRow[];
/**
 * 记忆库 → `RateMemory[]`（只搬源里已有的数；`activation`／`lastAt`／`arousal` 缺任一 ⇒ 该条**不进时间腿**，
 * 不补 0、不改判据）。
 *
 * 〔B-39〕两格记忆分量的读法（**唯一一处**，读口是它们的宿主）：
 * - `level`：记录上有 `consolidationLevel` 且是三值之一 ⇒ 原样；**没有该键 ⇒ 按「普通」**。
 *   依据＝方案 §0.2「今天取 0 ⇒ 普通记忆＝24h 不动」（今天所有记忆都还没分级）
 *   ＋ `core/memory/field-hosts.ts:70-72` 已登记「存储记录上没有「巩固级别」键」。
 *   ⚠️ 这**不是**给人格轴顶 0.5：级别是记忆自己的事实，「未分级」在库里就等于普通级；分级键落宿主后本读口自动跟随。
 * - `intensity`：`arousal ∈[0,1]` 有 ⇒ 原样；缺 ⇒ 该条**不进时间腿**（没有情感强度这一事实 ⇒ 不拿 0 顶）。
 */
export declare function readRateMemory(file?: string): readonly RateMemory[];
/**
 * 〔B-39〕**从断面原文读四根人格轴**（主动行动五个派生量的自变量）。
 *
 * ```
 * 依恋焦虑／依恋回避   ← 断面 character.affection.{aff_attach_anx, aff_attach_avo}
 * 易感度 P1            ← 断面 initParams.personaAxes.P1（＝per_volatility）
 * 表达性 E1            ← 断面 initParams.expressionAxes.E1（＝exp_expressivity）
 * ```
 * **缺任何一根 ⇒ 抛并点名**（不按 0.5 顶、不退回「中位人」）。四根轴的量程与宿主在
 * `core/proactive-rate.ts:PROACTIVE_AXIS_SPECS`（唯一一份）。
 *
 * @param snapshotRaw 原始断面（`readSnapshotRaw` 的产出；`null` ＝没有断面文件）
 */
export declare function proactiveAxesOfSnapshot(snapshotRaw: Record<string, unknown> | null): ProactiveAxes;
/** 读轴的**两态**结果：`axes` 读全了；否则 `gap` 是那句点名缺谁的原文（**不抛**，供产品路径降级并如实记）。 */
export interface ProactiveAxesRead {
    readonly axes: ProactiveAxes | null;
    readonly gap: string | null;
}
/**
 * 〔B-39〕**不抛**版的读轴（只给「整轮不该因缺轴 500」的产品路径用：`/turn` 的 before-turn 打点、`GET /proactive`）。
 *
 * 它**不是**「按 0.5 顶」：读不全就交回 `axes: null` ＋ 原因，调用方**如实记一条缺口**、**不算率**（宁可不给，
 * 不给一个编出来的中位人）。纯函数口与断面口（`proactiveAxesOfSnapshot`）仍然**抛**——那是负/正控制的判据口。
 */
export declare function proactiveAxesOrGap(snapshotRaw: Record<string, unknown> | null): ProactiveAxesRead;
/** 刷新**一次**（**调用方就是事件本身**：每事件一行调用，没有自走路径）。 */
export declare function refreshProactive(event: ProactiveEvent, deps: ProactiveRefreshDeps): ProactiveRefreshRun;
