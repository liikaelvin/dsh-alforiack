/**
 * core/modules/idle-cycle.ts —— **自主行动的处理器**（`turn.open` 上的 `self-act` 请求）〔B-29 ③／B-33 改口〕
 *
 * ## 它在主链上的位置（所有者方案逐字）
 * ```
 * 触发器  唯一时间源：读钟 ⇒ 判该发什么请求 ⇒ 发带时间戳的请求      ← core/trigger/** ＋ adapters/trigger-wire.ts
 * 支持库  检查单                                                    ← core/checklist/**
 * main    机长：收请求 ⇒ 发 seq ⇒ 按分派表跑处理器 ⇒ 单写队列 ⇒ 游标前移
 * ```
 * 本件就是「按分派表跑」的那一格：触发器发来 `self-act` 请求（承载信号 `turn.open`，`payload.event='self-act'`）
 * ⇒ main 发 seq ⇒ 分派到本模块 ⇒ **这里**判时机、判候选、起循环。
 *
 * ## B-33 改了什么（`team/DECISIONS-xinyun.md` #70 ②③⑤）
 * - **时机**：不再用「空闲到多少秒」那套固定间隔（旧 `idleLimitSeconds`／`idleGate` 已从本模块摘掉，
 *   `#70③`「不要固定间隔」）⇒ 改由**状态腿**判：`deps.selfActGate(at)`（实现＝`core/self-act.ts:selfActLegsOf`，
 *   `max(时间腿, 情绪腿)` ＋ 闸门）。
 * - **做什么**：两个行为由 `core/idle/behaviors.ts` 判候选（日记三条件的前两条是硬条件，第三条由模型判），
 *   **上限＝候选数**（`#70⑤`），问过的不再重复 —— 由 `core/idle/cycle.ts` 执行。
 * - 片区数据里多两块读数：`legs`（时机两腿）＋ `behaviors`（这一拍的候选与为什么没有另一个）。
 *
 * ## 时间只有一处（不在本模块读钟）
 * - 判定用的「此刻」＝`signal.trace.at`（**触发器给的那个数**，不是处理时刻）；
 * - 「他最后一次活动的时刻」＝缓存片区 `lifecycle.lastSeenAt`（只用来判「软件开着」这一前提）；
 * - 于是本件一个 `clock.now()` 都没有。
 *
 * ## 模型口／写盘口（本件零 I/O）
 * `ask`／`perform`／`materials`／`lookup`／`selfActGate`／`diariesToday` 全是注入的端口（产品实现见 `adapters/idle-wire.ts`）。
 * **没注入 `ask` ⇒ 如实记 `status:'skipped'`＋原因**，不假装跑过、不编一句话。
 */
import { type BehaviorCandidates, type SelfActBehaviorConfig } from '../idle/behaviors.js';
import type { IdleReply } from '../idle/reply.js';
import type { IdleSpeechFrame } from '../idle/prompt.js';
import type { SelfActLegsReading } from '../self-act.js';
import type { RegisteredModule } from '../main.js';
/** 本模块的片区名（＝模块 id）。 */
export declare const IDLE_CYCLE_MODULE_ID = "idle";
/** 本模块认的触发名（触发器 `self-act` 任务的 id；**不新造**第二个名字；旧名 `self-initiate` 已改名）。 */
export declare const IDLE_CYCLE_EVENT = "self-act";
/** 注入面（全部由装配给；缺 `perform`／`selfActGate`／`behaviors`／`diariesToday` 即抛，缺 `ask` 记 skipped）。 */
export interface IdleCycleModuleDeps {
    /**
     * **时机**（状态腿）：给这一拍的「此刻」，回两腿读数与「到点没有」。
     * 产品实现＝`adapters/idle-wire.ts:selfActGateOf`（内部 `core/self-act.ts:selfActLegsOf`）。**必给**。
     */
    readonly selfActGate: (at: number) => SelfActLegsReading;
    /** 行为条件（`app/data/self-act-config.json`）：日记的「下午或晚上」「每天最多一篇」。**必给**。 */
    readonly behaviors: SelfActBehaviorConfig;
    /** **今天已经写过几篇日记**（当地日键；数不出来就抛，不按 0 顶）。**必给**。 */
    readonly diariesToday: (at: number) => number;
    /** 一次模型调用（`core/idle/cycle.ts:IdleCycleDeps.ask`）。不给 ⇒ 记 `skipped`＋原因。 */
    readonly ask?: (prompt: string, speech?: IdleSpeechFrame) => Promise<string> | string;
    /** 把"那一格"装回总提示词（可选；不给 ⇒ 留档 `system:null`）。 */
    readonly speech?: (cell: string, index: number) => IdleSpeechFrame;
    /** 执行她选的那一件（`message` ⇒ 既有轮档写口；`diary` ⇒ 既有日记写口）；**必给**。
     *  第二个参数是这一拍的「此刻」＝`signal.trace.at`（写盘口要用它当轮档时刻，不另读钟）。 */
    readonly perform: (reply: IdleReply, at: number) => Promise<void> | void;
    /** 迭代 1 的「已有材料」（回顾认知／心云／期待；可空）。 */
    readonly materials?: () => string | null;
    /** 只读工具口（`〔检索〕期待`）。 */
    readonly lookup?: (request: string) => string;
    /** 复查上限（缺省由 `core/idle/cycle.ts` 自己的常量给，本件不重写）。 */
    readonly maxReviewRounds?: number;
}
/** 片区里那一条的 `status`（读数面：跑了／没到点／没模型口／出错）。 */
export declare const IDLE_STATUSES: readonly ["ran", "not-due", "skipped", "error"];
export type IdleStatus = (typeof IDLE_STATUSES)[number];
/** 片区数据（一条 patch 的 `data`）。 */
export interface IdlePartitionData {
    readonly status: IdleStatus;
    /** 这一次判定用的「此刻」（＝`signal.trace.at`，触发器给的数）。 */
    readonly at: number | null;
    /** 时机读数（两条腿；旧字段 `idleSeconds` 已随固定间隔一起删）。 */
    readonly legs: SelfActLegsReading | {
        readonly due: false;
        readonly reason: string;
    };
    /** 行为候选读数（这一拍问哪几个、为什么没有另一个）。 */
    readonly behaviors: Pick<BehaviorCandidates, 'dayPart' | 'candidates' | 'cap' | 'reason'> | null;
    readonly reason: string;
    readonly cycle: null | {
        readonly stoppedBy: string;
        readonly messagesSent: number;
        readonly diariesWritten: number;
        readonly candidates: readonly string[];
        readonly iterations: readonly {
            readonly index: number;
            readonly promptKind: string;
            readonly raw: string;
            readonly action: string | null;
            readonly performed: boolean;
            readonly performError: string | null;
            readonly lookups: number;
        }[];
        readonly error: string | null;
    };
}
/**
 * **造自主行动的模块**（登记进 main 的 `specs`：`on:['turn.open']`）。
 * @throws 缺 `perform`／`selfActGate`／`behaviors`／`diariesToday`（建库当场抛，不带半套登记跑）
 */
export declare function createIdleCycleModule(deps: IdleCycleModuleDeps): RegisteredModule;
