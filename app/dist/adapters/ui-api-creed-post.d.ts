/**
 * `ui-api-creed-post.ts` —— **creed.post 信念链那一拍**（每拍最多 1 个桩；整理只置标记）。
 */
import { type SignalModulePorts, type SignalModuleSpec } from './ui-api-wired.js';
import type { TurnPostPlan } from './ui-api-turn-types.js';
import type { UiWriteApiConfig } from './ui-api-config.js';
/**
 * 〔creed.post〕**一个桩最多几次模型调用**（成本闸）。
 *
 * 数字来自信念链自己的形状（`team/spec-creed-induction.md` §二）：②推荐 1 次、③选举 1 次、
 * ⑥成长 1 次 = **3 次**。超了就不再发（推荐／选举自带重试，重试次数由 `app/data/creed.json` 的
 * `maxAttempts` 管；本闸只保证「一个桩不会在后台无限打模型」）。
 */
export declare const CREED_POST_MODEL_CALLS_PER_PEG = 3;
/**
 * 〔creed.post〕**一拍信念链**：读标记 ⇒ 取**最多 1 个桩** ⇒ 跑完整链（①②③④⑤⑥）⇒ 更新标记与读数。
 *
 * ## 判据与算式一行未改
 * 链本体仍只有 `runCreedInduction` 一个实现（`adapters/creed-induction-wire.ts`）：`detectOmen`／
 * `recommendClaim`／`electClaim`／`applyElection`／`promoteCore`／`growCreedOnAscension` 的调用顺序与
 * 参数、阈值、计票、升核心门槛全部照旧；本函数只负责**从哪一拍出发、跑哪个桩、跑完记账**。
 *
 * ## 输入从哪来（不重读、不猜）
 * 整理那一拍登记标记时把那一拍才有的读数**随标记带走**：`pushes`（s5 推动量）／`initParams`
 * （`affectionBase`／`axes`／`axisValues`）／`baseBefore`（R68 写前对账用的基座块）／`budgetSeconds`。
 * 本函数只用标记里的这几格——不重算 s5、也不发明默认值（缺项按缺项走，链自己会点名）。
 *
 * ## 成本与写盘
 * - 每桩最多 {@link CREED_POST_MODEL_CALLS_PER_PEG} 次模型调用（超了抛给链的调用点，链记 error 读数继续）；
 * - 模型口仍是 `gatedLlm(config.llm, 'post')`：全局并发 2、前台优先、后台自上限 1（既有机制，未改）；
 * - 底色／13 轴回写（`writeBaseBack`／`writeAxesBack`＋R68／R109 的两道闸）随这一拍走——
 *   原来它们就跟着信念链在后台跑，拆链后跟着走才不丢成长结果；
 * - 无论成／败，该桩都从 `pending` 挪进 `done`（失败原文进 `gap`）：**不自动重跑**同一个桩
 *   （否则一个坏桩会把后台拍永远占住）。
 */
export declare function creedTick(config: UiWriteApiConfig, context: {
    readonly now: number;
    readonly ports: SignalModulePorts;
}): Promise<Record<string, unknown>>;
/**
 * 〔creed.post〕**入口登记的信念链模块**（`on:['creed.post']`）。
 *
 * `matches` 只认自己那一条（载荷 `kind === 'creed-tick'`）；没拿到标记写口（自跑直连 `createWiredMain`）
 * ⇒ 当场抛，不静默跳过（跑完一个桩却没记账＝下一拍会重跑它）。
 * 整段套在 {@link withCreedSlot} 里：**全进程同一时刻只跑一个桩**（成本闸那一条）。
 */
export declare function creedPostModuleSpec(config: UiWriteApiConfig): SignalModuleSpec;
/**
 * 〔creed.post〕**整理这一拍只置标记**：把「本次整理动到过的桩」登记进 `state/creed-pending.json`。
 *
 * ## 为什么是标记而不是直接跑
 * 信念链（①②③④⑤⑥）一轮要几次模型调用；跟整理挤在同一拍里 ⇒ 一拍有多长全看信念链。
 * 现在整理只写这份标记（纯数据、不调模型），信念链交给独立后台任务 `creed.post`（{@link creedTick}）。
 *
 * ## 标记怎么写（幂等）
 * - 上一拍**还没跑完**的桩原样保留（它们的输入在标记里，不能凭空重造）；
 * - 本次登记到的桩**覆盖**同名旧项（用这一拍最新的 `pushes`／`initParams`／`baseBefore`）；
 * - `pegs` 是累计登记过的桩（去重、保序），`done` 是已跑完的，`pending` 是还没跑的。
 *
 * @throws 标记件坏形状（`readCreedPending` 抛）⇒ 抛给调用方（不静默覆盖一份读不动的标记）
 */
export declare function registerCreedPending(input: {
    readonly plan: TurnPostPlan;
    /** 这一拍的时刻（epoch 毫秒）。 */
    readonly at: number;
    /** 本次整理动到的桩（可为空：空 ⇒ 不写标记，只记一行读数）。 */
    readonly pegs: readonly string[];
    readonly write: (text: string) => {
        readonly chars: number;
    };
    readonly log: (line: string) => void;
}): {
    readonly registered: readonly string[];
    readonly pending: number;
    readonly chars: number;
};
