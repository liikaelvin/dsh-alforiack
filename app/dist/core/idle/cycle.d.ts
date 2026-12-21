/**
 * core/idle/cycle.ts —— **自主行动的循环**（回顾 → 候选清单 → 做一件 → 再问还没做的那几个）
 *
 * ## 所有者定稿
 * - `team/DECISIONS-xinyun.md` #65（逐字）：「日记和主动说话是同一个自动化触发器。空闲的时候触发，一个 loop，
 *   带有一个清单。主动发几条消息，写日记。非必须完成，用轮询。模型选了发消息，就进流程。完了之后继续返回问还要不要……」
 * - `#70②`（逐字）：「自主开口　改名「自主行动」，是**触发器**，下辖两个行为：发消息（一天可多次）／
 *   写日记（下午或晚上、每天最多一篇、模型确认材料足够才写）」
 * - `#70⑤`（逐字）：「循环上限　**有几个候选行为就问几次，问过的不再重复**（不再硬编码 4 次）」
 *
 * ## 本件的形状（spec `team/spec-idle-loop.md` §一 §二 §四 ＋ #70⑤）
 * ```
 * 候选      ＝ behaviorCandidatesOf(这一拍)：message（总在，除本轮已做）／diary（下午晚上＋今天没写＋本轮未做）
 * 迭代 1    提示词＝§一 逐字段（回顾认知/记忆/期待 ＋ 候选清单）＋ 已有材料 ＋「本轮还能做的」
 *           她回 {"action":"message|diary|none",…}
 *           none      ⇒ 本轮结束（**不追问**：清单不是任务）
 *           message   ⇒ 交 perform 真写盘（turns/，origin:'idle'）⇒ 把 message 从候选里划掉 ⇒ 再问
 *           diary     ⇒ 交 perform 走既有日记写口 ⇒ 把 diary 从候选里划掉 ⇒ 再问
 *           不在候选里的行为 ⇒ **不执行**，如实记 `stoppedBy:'not-a-candidate'`（例：上午她回 diary）
 * 上限      ＝**候选数**：候选都问完 ⇒ 不再问（`refused` 回执给读数；没有第二个上限常量）
 * ```
 *
 * ## 提示词＝总提示词，只换那一格〔B-28〕
 * 每次迭代先造"那一格"（§一／§二 ＋ 材料 ＋ 本轮还能做的），再交 `deps.speech(cell, index)` 装回**总提示词**
 * （`core/idle/prompt.ts:idleSpeechOf`，内部仍是 `renderPrompt(…,'speech',…)`）。
 *
 * ## 分工（本件不碰盘、不碰模型）
 * - `ask(prompt, speech?)`：一次模型调用；`perform(reply)`：执行她选的那一件；`lookup?(line)`：只读工具口。
 *
 * ## 数值纪律
 * 条数上限（3）、日记字数（200）在 `core/idle/limits.ts`；候选与上限在 `core/idle/behaviors.ts`
 * （上限＝候选数，**本件没有 4，也没有第二个上限**）。解析不合规 ⇒ 结束本轮并如实记，不重试、不替她改。
 */
import { type SelfActBehavior } from './behaviors.js';
import type { IdleSpeechFrame } from './prompt.js';
import type { IdleReply } from './reply.js';
/** 一次迭代用的提示词种类：`instruction`＝迭代 1（§一逐字段），`follow-up`＝迭代 ≥2（§二逐字段）。 */
export type IdlePromptKind = 'instruction' | 'follow-up';
/** 提示词：`text` 是**逐字段**（迭代 1 或 ≥2）＋「已有材料」＋「本轮还能做的」。 */
export interface IdlePrompt {
    readonly index: number;
    readonly kind: IdlePromptKind;
    /** 送进模型"用户原话"那一格的完整文本。 */
    readonly text: string;
    /** 逐字段原文（判据核它是不是 spec 原件）。 */
    readonly base: string;
    /** 接在后面的材料（没有 ⇒ `''`）。 */
    readonly materials: string;
    /** 接在后面的「本轮还能做的」（由候选算出来；没有 ⇒ `''`）。 */
    readonly remaining: string;
}
/** 造一条提示词（纯函数）：迭代 1 ＝ §一，迭代 ≥2 ＝ §二；材料与「本轮还能做的」接在后面（空行分隔）。 */
export declare function idlePromptOf(input: {
    readonly index: number;
    readonly materials?: string | null;
    readonly candidates?: readonly SelfActBehavior[];
}): IdlePrompt;
/** 一次迭代的留档（`reply=null` 且 `parseError` 非空 ⇒ 那句不合规）。 */
export interface IdleIteration {
    readonly index: number;
    readonly promptKind: IdlePromptKind;
    /** 本次迭代真正发给模型的那一段（含查期待回执后再问的那一次，取**最后一次**）。 */
    readonly prompt: string;
    /** 总提示词全文（`deps.speech` 给了才有）。 */
    readonly system: string | null;
    /** 本轮这一迭代码开始时的候选（做完一个就少一个）。 */
    readonly candidates: readonly SelfActBehavior[];
    /** 模型原文（最后一次）。 */
    readonly raw: string;
    readonly reply: IdleReply | null;
    readonly parseError: string | null;
    /** 她这一轮查了几次只读工具（`查期待`）。 */
    readonly lookups: number;
    /** 这一件执行了没有。 */
    readonly performed: boolean;
    /** `perform` 抛出的错误原文（执行失败 ⇒ 如实记，不当成功）。 */
    readonly performError: string | null;
}
/** 候选问完时的拒绝回执（第几次被拒、本该发的那一段是什么）。 */
export interface IdleRefusal {
    readonly attempt: number;
    /** 本该作为提示词发出去的逐字段（§二）。 */
    readonly prompt: string;
    readonly text: string;
}
export type IdleStopReason = 'none' | 'cap' | 'unparsed' | 'error' | 'not-a-candidate';
/** 一轮循环的产物（全留档：每轮提示词／回话／执行结果／结束原因）。 */
export interface IdleCycleResult {
    readonly iterations: readonly IdleIteration[];
    readonly stoppedBy: IdleStopReason;
    readonly refused: IdleRefusal | null;
    /** 装配侧一步出错（`ask` 抛）⇒ 原文；此时 `stoppedBy:'error'`。 */
    readonly error: string | null;
    /** 这一轮开头的候选（上限＝它有几个，`#70⑤`）。 */
    readonly candidates: readonly SelfActBehavior[];
    /** 上限＝候选数（＝`candidates.length`；没有第二个上限常量）。 */
    readonly maxIterations: number;
    /** 她说 `message` 的一共几条（执行成功的那部分）。 */
    readonly messagesSent: number;
    /** 她写了几篇日记（执行成功的那部分）。 */
    readonly diariesWritten: number;
}
export interface IdleCycleDeps {
    /** 一次模型调用。`prompt`＝"用户原话"那一格的正文；`speech`＝装回总提示词后的那一份。 */
    readonly ask: (prompt: string, speech?: IdleSpeechFrame) => Promise<string> | string;
    /** 〔B-28〕把那一格装回**总提示词**（现成实现：`core/idle/prompt.ts:idleSpeechFactoryOf`）。 */
    readonly speech?: (cell: string, index: number) => IdleSpeechFrame;
    /** 执行她选的那一件（`message` ⇒ 真写盘 turns/；`diary` ⇒ 既有日记写口）。 */
    readonly perform: (reply: IdleReply) => Promise<void> | void;
    /** 迭代 1 的「已有材料」（回顾到的认知/记忆/期待原文；可空）。 */
    readonly materials?: string | null;
    /** 只读工具口（`〔检索〕期待` ⇒ 回执文本）。不给 ⇒ 收到请求时如实回「这个口没接」。 */
    readonly lookup?: (request: string) => string;
    /** 每次迭代可查几次工具（缺省 2；防无限查）。 */
    readonly maxReviewRounds?: number;
    /**
     * **这一轮的候选行为**（由调用方按行为条件算好，见 `core/idle/behaviors.ts`）。
     * 不给 ⇒ 两个候选都在（上限＝2，`#70⑤` 的通例）；给空表 ⇒ 抛（没候选就别起循环，调用方应当判 noop）。
     */
    readonly candidates?: readonly SelfActBehavior[];
}
/** 一次迭代里"查工具 → 回灌 → 再问"的上限缺省（团队构造：只是一轮里防死循环，不是产品参数）。 */
export declare const IDLE_MAX_REVIEW_ROUNDS = 2;
/**
 * 跑一轮循环（**纯编排**：模型口与写盘口都是注入的）。
 *
 * 次序（每一迭代）：造提示词（§一/§二 ＋ 材料 ＋ 本轮还能做的）→ `ask` → 解析
 * →（她要查工具 ⇒ 回灌、同一迭代再问，最多 `maxReviewRounds` 次）→ `none` 结束／
 * 不在候选里 ⇒ `not-a-candidate` 结束／否则 `perform` → 划掉这一件 → 下一迭代。
 * 候选问完 ⇒ 不再问（记 `refused`，**不调 `ask`**）。
 */
export declare function runIdleCycle(deps: IdleCycleDeps): Promise<IdleCycleResult>;
/** 一轮的读数摘要（报告与读数件用；不参与判定）。 */
export declare function idleCycleSummary(result: IdleCycleResult): string;
