import type { LevelMap } from './expression/prompt-sections.js';
import type { Emotion10Dim } from './emotion10.js';
import type { ArchiveView } from './derive/archive-view.js';
import type { PromptMaterialsSource, PromptRecordWriter, ModelTier } from './prompt/index.js';
import type { MillisecondSource } from '../types/model-wiring.js';
import type { MemoryMaterial } from './memory/inject.js';
import type { RetrievedBlock } from './retrieval-round.js';
import type { Reading } from './pipeline.js';
import type { Llm } from '../ports/llm.js';
import { type ToolStepExecutor } from './tool-steps.js';
import type { LlmRequest } from '../types/llm.js';
import { type HandoffPort } from './handoff-line.js';
/** 一节读数表（＝`PipelineResult['readings']`，逐字同形）。 */
export type ReplyReadings = Readonly<Record<string, Reading>>;
/**
 * ⚠️ **〔H54〕扁平四键的 `ArchiveMaterials` 已删**：它的键名（`identity`／`appearance`／`traits`／`address`）只存在于
 * 测试夹具 `app/data/fixtures/archive-complete.json`，而运行时递进来的档案是 **9 区块 `{ blocks }`** ⇒ 四行恒
 * 「（缺依据：档案未提供）」（`_tmp/h53/prompt/call-03.txt:43`–`:46`）。
 * 四段材料现在只有一个出口：`core/derive/archive-view.ts:archiveViewOf`（区块 → 四段）。
 */
export interface ReplyTurn {
    /**
     * 档案（**形状由现算入口判**，本类型不再假装它有 `persona`）：产品 `/turn` 给 `{ blocks }`（9 区块）、
     * 初始化那一路给六字段（死档案 `fields`／扁平 6 键）。旧写法把类型写成「必有 `persona: string`」，
     * 用 `as never` 压掉形状不符 ⇒ 到 `persona.trim()` 才炸成 `TypeError`（`app/reports/f-turn500.md` §0 B 段）。
     */
    readonly archive: unknown;
    readonly sentence: string;
    readonly constraint: string;
}
/** 读侧材料：`memoryMaterial` ＝ `assembleMemoryMaterial` 的产物（与评价**同一个对象**，同一轮只检索一次）。
 *  ⚠️〔H106〕**表达层已不读它**（记忆／涌现／认知一概不再从这份材料进说话提示词）；字段留着只为不改
 *  调用点签名，产品侧照旧把同一份对象交给评价层（`pipeline.ts`）。 */
export interface ReplyOptions {
    readonly memoryMaterial?: MemoryMaterial | null;
    /**
     * **〔H45〕觉醒度的带外读数**（`runPipeline` 的 `PipelineResult.awareness` 原样交进来）。
     * 给了 ⇒ 先判「回不回」：档 4–6 睡着 ⇒ **一个字不回、不调模型**；档 1–3 照常回（表达降级不在本单）。
     * **不给 ⇒ 与改前逐字相同**（不判觉醒度）。
     */
    readonly awareness?: ReplyAwarenessReading | null;
    /**
     * **〔H104·A-19〕带宽系数的输出组织面**（`core/numeric/bandwidth.ts` 的同一系数原样交进来）。
     * 给了 ⇒ 出话层把「句子组织」这一面算成读数（`ReplyComposition.faces.sentenceOrg`）；
     * **不给 ⇒ 该面读数记 `null` 并点名「未注入带宽系数」**（不按 1 顶、不假装没降级）。
     */
    readonly bandwidth?: ReplyBandwidthInput | null;
    /** **U2 统一调用层接线**（§3.6）。给了 ⇒ 说话走 `renderPrompt('speech')`＋`callModel`（记录落 `prompts` 片区）；
     *  **必填**（〔TASK-PROMPT-LEGACY-RETIRE〕旧四块已退役，不再有第二路）；缺 ⇒ 抛并点名。不造默认值：`model`／`clock`／`writer`
     *  三项在 `core/reply.ts` 无来源（模型名在适配层、墙钟在端口、缓存根在入口）⇒ 由装配侧注入，本文件写域外。 */
    readonly prompts?: SpeechPromptEnv;
    /**
     * 〔提示词分层·实验〕**system 覆盖**：给了 ⇒ 用这份 system 取代 `renderPrompt` 的 system；
     * `messages`（含用户原话）仍按原路生成。只用于 `PRODUCT_LAYERS_V1` 小范围验证；
     * 不给 ⇒ 与改前逐字相同。
     */
    readonly systemPrompt?: string;
    /** 〔提示词分层〕动态上下文（状态/动作/涌现）：作为首条 user 消息，不进稳定 system。 */
    readonly contextPrompt?: string;
    /**
     * **〔R18〕表达层两段的渲染输入**（静息值／上轮十维／覆盖标记／感情五维）。
     * 给了 ⇒ 组话时把「她此刻」「她和他之间」拼进【二 她此刻的情绪】段；
     * **不给或缺 `restingLevels` ⇒ 两段不出现、`gaps` 记 `expressionGap`，回复照常**（表达层不许阻断说话）。
     */
    readonly expression?: ReplyExpressionInput;
    /**
     * **〔H105〕检索式上下文的周期相位**（`team/spec-context-retrieval.md` §3／§8.1）。
     * - 给了 `{ phase: 'first' }` ⇒ 表达层第一轮**只给固定部分**（提示词 ＋ 状态断面）：`memory` 段材料
     *   （记忆／涌现／认知）**一概不进**——材料出口只有一个（`renderPrompt`）；
     * - 给了 `{ phase: 'after-retrieval', retrieved }` ⇒ 只把**她检索来的 ②**（`retrieved.items`）以记忆段命中条目进材料；
     *   ③ 工具产物不进（`§2` 分账、`§8.2` 工具产物不进记忆）；
     * - **不给 ⇒ 按第一轮处理**（〔H106〕密封：旧口径「不给 ⇒ 与改前逐字相同」＝读侧总装材料（记忆／涌现／认知）
     *   经默认路进说话提示词，那正是后门 ⇒ 本单改为 **fail-closed**；要让她「想起来」只能给
     *   `{ phase: 'after-retrieval', retrieved }`，即她**自己检索来的 ②**）。
     */
    readonly cycle?: ReplyCycleInput;
    /**
     * 〔R69〕**她的自我认知一行**（`core/cognition/self-view.ts` 的 `line` 原样；形如「你觉得自己是：…。」）。
     * - 给了（非空）⇒ 进 `speech` 提示词的第一块（新路与旧路同一个位置口径）；
     * - 不给／空 ⇒ **整行不渲染**（不写「未填」）；
     * - 本件不读盘：来源由装配侧（`adapters/ui-api.ts`）读 `app/runtime/cognition.json` 的 `slots.self` 给。
     */
    readonly selfView?: string | null;
    /**
     * 〔DECISIONS #81〕**找人**的送信端口（门铃适配器；**只送不等**，回话由门铃推回产品入口）。
     * - 给了 ⇒ 台词里**单独一行** `〔找人〕要办的事`（或 `〔找人〕D:\…` 绝对路径）被送出去、并从台词里剔掉；
     *   **三条出话路都生效**（检索循环那条路／新路 `callModel`／旧路 `llm.complete`），不依赖检索循环开没开；
     * - 不给 ⇒ 不认那几行（当普通台词，**不静默丢内容**）——这是「通道没接上」时的诚实行为；
     * - `sessionId` 由装配侧从档案配置取（`core/handoff.ts:handoffSessionIdOf`）；取不到 ⇒ 整格不传。
     */
    readonly handoff?: HandoffPort;
    /**
     * 〔多步·工具直通车〕**这一轮开放给她的工具**（声明 ＋ 执行器，由适配层注入）。
     *
     * 给了 ⇒ 她说话那一次调用就带 tools：模型可以在出话的同时调工具，多步循环
     * （调用 → 结果 → 再调）由 `core/tool-steps.ts:withToolSteps` 收口。
     * **记忆只能从这里查**（`memory.recall`；旁路已退役）：不调就不查，调一次查一次。
     * 不给 ⇒ 与改前逐字相同（不带 tools、一次调用）。
     */
    readonly tools?: ToolStepExecutor;
    /**
     * 〔memory-v2·R10〕**插队一句话（steer）**：这一轮开讲前取一次排队中的用户原话
     * （DSH 语义：不打断在飞的那次调用，原话作为 user 消息进这一次调用的上下文）。
     * 不给／没插 ⇒ 一条都不加（与改前逐字相同）。
     */
    readonly steer?: (max?: number) => readonly string[];
    /**
     * 〔日志块〕**对话日志**（`core/prompt/log-block.ts:buildPromptLog` 的原样文本）：
     * 由装配层按"首行＋时段头＋摘要行／断裂行＋当前时段正文"组好交进来。
     * 新路进记忆段最后一块；旧路走 `InferenceMaterials.log`（R21 之后旧路不渲染 memory）。
     * 不给／空 ⇒ 提示词与改前逐字相同。
     */
    readonly log?: string;
    /**
     * 〔每轮时间快照〕**这一轮的时间行原文**（`core/prompt/turn-reminder.ts:buildTurnReminder` 的产出，
     * 形如「此刻：2026-11-27 星期五 · 晚上 · 本时段第 12 轮」）。
     * - 给了 ⇒ 两条提示词路都渲染成 system 的**最后一行**（旧路 `InferenceMaterials.now`／新路在 `renderPrompt`
     *   的产物末尾接一行；同一位置口径，不新增段落）；
     * - 空／缺 ⇒ **一个字都不变**（与改前逐字相同）。
     * 时刻与轮次由装配侧算（`adapters/ui-api.ts`：本轮 `roundAt`×1000 ＋ 当前时段已聊轮数＋1）——本件不读钟、不数轮。
     */
    readonly now?: string;
    /**
     * 〔流式·可选〕每段增量回调（页面逐字显示用）。
     * 给了且 `llm.stream` 存在 ⇒ 边走边交；否则退回整段（行为与改前逐字相同）。
     */
    readonly onDelta?: (delta: string) => void;
    /**
     * 〔memory-v2·R6〕**思维链增量回调**（`delta.reasoning_content`／`reasoning`）。
     *
     * - 给且 `llm.stream` 存在 ⇒ 边走边交；**不拼进台词、不给页面看**（§10.6）；
     * - 不给 ⇒ 一个字都不交（行为与改前逐字相同）；
     * - 落 `角色[分析]` 行是调用方的事（本件不读盘、不写盘）。
     */
    readonly onReasoning?: (text: string) => void;
    /**
     * 〔留档·只读〕**最终 system 交出去看一眼**（给装配层做读数：字数、是否含日志块首行）。
     * 只传字符串、不写盘、不打印内容；不给 ⇒ 什么都不发生。
     */
    readonly onPrompt?: (system: string) => void;
}
/**
 * 〔T2 收口·B6〕**工具路的读数**（`/turn` 的 `readings.toolPath` 就搬这一份，不另算）。
 *
 * 检索旁路退役后，「这一轮她查没查记忆、查了几次、回执多少字、几跳」只能从工具路看：
 * - `calls`＝模型发起的工具调用条数（含失败；`memory.recall` 只是其中一种）；
 * - `batches`＝执行了几批（＝步骤循环用掉几跳；上限见 `core/tool-steps.ts:TOOL_STEP_LIMIT`）；
 * - `receiptChars`＝回给模型的回执字数合计（单次回执上限见 `core/tools/recall-tools.ts:TOOL_RECEIPT_BUDGET_CHARS`）；
 * - `exhaustedPending`＝步数用尽时**没执行**的条数（`null` ＝没用尽）——用尽不静默。
 */
export interface ReplyToolReading {
    readonly calls: number;
    readonly ok: number;
    readonly failed: number;
    readonly batches: number;
    readonly receiptChars: number;
    readonly exhaustedPending: number | null;
    /** 〔单轮累计闸〕这一轮结束时本轮回执预算还剩多少字（没有预算口 ⇒ `null`）。 */
    readonly budgetRemainingChars: number | null;
    /** 〔单轮累计闸〕这一轮有几次调用撞上「预算用完、这段没查」（0 ＝ 没撞）。 */
    readonly budgetExhaustedCalls: number;
    /** 逐条：`exhausted=true` ＝ 那一条只是「本轮预算用完、这段没查」的短句（不算内容） */
    readonly items: readonly {
        readonly tool: string;
        readonly ok: boolean;
        readonly chars: number;
        readonly exhausted?: boolean;
    }[];
}
/** 〔H105〕表达层的周期相位（见 `ReplyOptions.cycle`）。 */
export interface ReplyCycleInput {
    readonly phase: 'first' | 'after-retrieval';
    /** 检索回合的 ② 块（`core/retrieval-round.ts:runRetrievalRound` 的 `block`）；`first` 相位下忽略。 */
    readonly retrieved?: RetrievedBlock | null;
}
/** 统一调用层接线（六处迁移点各写一份等价形状）。 */
export interface SpeechPromptEnv {
    readonly model: string;
    readonly tier?: ModelTier;
    readonly replyCapChars?: number;
    readonly clock: MillisecondSource;
    readonly writer: PromptRecordWriter;
    /** 材料来源口（§3.6 hard 1「只给 cache 与 kind」）：给了 ⇒ 材料由它供（`cache.materials(kind, ctx)`），
     *  本件不再自己组材料；不给 ⇒ 用本件的八段材料兜（装配侧接线前唯一可用来源）。 */
    readonly cache?: PromptMaterialsSource;
}
/** 记忆材料的来路（`retrieved`＝**她检索来的 ②**（H105 检索回合）；`none`＝没有）。
 *  〔H106〕旧取值 `material`／`material-empty`／`s9` **已不可达**（那三条路就是后门，已收掉）；
 *  类型里留着是不改公开形状，读数里不会再出现。 */
export type MemorySource = 'material' | 'material-empty' | 's9' | 'retrieved' | 'none';
/** 带宽系数（输出组织面）：系数由 `numeric/bandwidth.ts` 算一次，这里只消费，不重写算式。 */
export interface ReplyBandwidthInput {
    /** 带宽系数（`numeric/bandwidth.bandwidthCoefficientOf` 的产出，0–1）。 */
    readonly coefficient: number;
    /** 调用方声明的句长上限（字符；`numeric/bandwidth.outputOrganizationFaceOf` 的分母）。 */
    readonly declaredCapChars: number;
}
/**
 * 一面的读数（`team/spec-clarity.md:86` 的四条可观察面：① 回不回 ② 答不答得对题 ③ 句子组织 ④ 判断力）。
 * - `value`：该面的机读值（`null` ＝ 本轮没有来源，**不按满值顶**）；
 * - `source`：这个数从哪来（`pending:` 前缀 ＝ 仓内无代码通道，**不许编文案／不许假装有**）；
 * - `degradation`：相对满量的降级量（`null` ＝ 无来源或该面不适用）。
 */
export interface ObservableFaceReading {
    readonly value: number | null;
    readonly source: string;
    readonly degradation: number | null;
}
/** 四条可观察面的读数（每面各有 `source`，②④ 目前无代码通道 ⇒ 记 `pending`，见报告 D-2）。 */
export interface ObservableFacesReading {
    readonly responds: ObservableFaceReading;
    readonly onTopic: ObservableFaceReading;
    readonly sentenceOrg: ObservableFaceReading;
    readonly judgment: ObservableFaceReading;
}
/** 这一面的「无代码通道」说明（**不编行为文案**，只登记缺口，理由见 `app/reports/h104-fill-gaps.md` §五 D-2）。 */
export declare const FACES_PENDING_SOURCE = "pending:D-2 \u4ED3\u5185\u65E0\u4EE3\u7801\u901A\u9053\uFF08\u8BE5\u9762\u7531\u6A21\u578B\u884C\u4E3A\u51B3\u5B9A\uFF0C\u65E0\u5224\u636E\u53EF\u7B97\uFF1B\u4E0D\u7F16\u6587\u6848\uFF09";
/**
 * **四条可观察面**（A-14）的机读读数：① 用本轮判定（唯一判定口）；③ 用带宽系数的输出组织面；
 * ②／④ 仓内无可算通道 ⇒ `value:null` ＋ `source` 记 `pending`（**不冒充已落**）。
 */
export declare function observableFacesOf(verdict: AwarenessReplyVerdict, bandwidth: ReplyBandwidthInput | null): ObservableFacesReading;
/**
 * **〔R18〕表达层的状态断面**：拼「她此刻」「她和他之间」两段要的**渲染输入**（`levels` 不在这里——它由 `s6` 现算）。
 *
 * 为什么这些值要从调用方给：它们**不在 `readings` 里**（`s6` 只交 `levels`／`instantSurprise`／`nextState`…，
 * 静息值与上轮值都在断面 `character.emotion` ＋ 预设 `classId` 那一侧）⇒ 由入口（`adapters/ui-api.ts` →
 * `adapters/expression-state.ts`）从**断面文件**取，本件只消费。不给 ⇒ 两段不出现并记 `expressionGap`（回复照常）。
 */
export interface ReplyExpressionInput {
    /** 十维静息值（`preset-gen:restingOf` 那一份；缺 `emo_relief` 由渲染器侧按数据件补）。**缺 ⇒ 该段留空并记缺口**。 */
    readonly restingLevels?: LevelMap;
    /** 上轮十维（回合开始时的断面当前值）。缺 ⇒ 一律涌动版（不许凭空说「还是」）。 */
    readonly prevLevels?: LevelMap;
    /** 本轮 Δ；不给 ⇒ 由 `prevLevels` 现算（本轮 − 上轮）。 */
    readonly deltas?: LevelMap;
    /** 覆盖标记（`true` ⇒ 该维即使同档也走涌动版）。 */
    readonly overridden?: Readonly<Partial<Record<Emotion10Dim, boolean>>>;
    /** 感情五维（＋`aff_longing` 暂缺）：当前渲染器不读它，只作缺口读数。 */
    readonly affection?: Readonly<Partial<Record<string, number>>>;
    /**
     * 〔R22〕**断面里真实存在的维**（入口从断面文件取，见 `adapters/expression-state.ts`）。
     * 给了 ⇒ 渲染只许用这些维的 `levels`：s6 里多出来的键（典型：动力学占位的 `emo_relief`）不渲染、记 skipped。
     * 不给 ⇒ 不做过滤（老行为）。
     */
    readonly truthDims?: readonly Emotion10Dim[];
    /**
     * 〔R56／R57〕**称呼三行的入参**：`taIsWho`＝档案区「TA是你的什么人」；
     * `iAmWho`＝认知层那条「他认为我是…」里的词（**不从档案读**）；
     * `userName`＝用户的名字（已有用户侧字段）；`desiredAddresses`＝「你怎么称呼TA」标签（≤3 条）。
     * 给了 ⇒ 三行（关系／候选＋可用别的／固定句）并进「她和他之间」那一整段；不给 ⇒ 与改前逐字相同。
     */
    readonly addressFrame?: {
        readonly taIsWho?: readonly string[];
        readonly iAmWho?: string;
        readonly userName?: string;
        readonly desiredAddresses?: readonly string[];
    };
    /** 入口自己取不到值时留下的原因（本件原样记进 `expressionGap`；**不阻断回复**）。 */
    readonly gaps?: readonly string[];
}
/** 一次组话的产出：要说的话 ＋ 下传的请求（被拒 ⇒ `request:null`）＋ 用了哪几段、缺哪几段。 */
export interface ReplyComposition {
    readonly text: string;
    /**
     * 〔⑤〕**服务商拒绝时的系统提示**（不是她的话）：命中 `finish_reason` 里的拒答类原因时给出。
     * 与「她的拒绝（`refusal`）」区分：那是她看见了但不说；这一格是**内容没到她那儿**。
     */
    readonly refusalNotice?: string;
    readonly request: LlmRequest | null;
    readonly refusal: boolean;
    readonly used: readonly string[];
    readonly gaps: readonly string[];
    /** 记忆材料的来路（自验用：证明「同一份材料」进了提示词；旧链对照字面量不产此格）。 */
    readonly memorySource?: MemorySource;
    /** 进提示词的记忆材料字数（码点；`0`＝没进；旧链对照字面量不产此格）。 */
    readonly memoryChars?: number;
    /**
     * **〔H45〕本轮「不回」是不是因为她睡着**（`true`＝睡着不回：`text` 为空、`request` 为 `null`、未调模型）。
     * 与既有的 `refusal`（她有权不说）**正交**：两者不得同时为真（见 `assertSilenceOrthogonal`）。
     * 可缺省：旧链对照的字面量（`adapters/ui-api.ts`）不产这一格 ⇒ 缺省按「不是睡着」读。
     */
    readonly silent?: boolean;
    /** 睡着的**机读原因**（`AWARENESS_REPLY_REASONS` 里的一条）；不睡着 ⇒ `null`／缺省。 */
    readonly silenceReason?: string | null;
    /**
     * **〔H104·A-14〕四条可观察面的读数**（`team/spec-clarity.md:86`）：只在注入了觉醒度读数或带宽系数时产出
     * （两者都没有 ⇒ 本轮不判这些面，这一格缺席，行为与改前逐字相同）。
     */
    readonly faces?: ObservableFacesReading;
    /**
     * **〔R18〕表达层两段的拼装读数**：`expressionGap`＝非空 ⇒ 这一轮「她此刻」／「她和他之间」**没有进提示词**
     * （原因逐条：缺静息值／缺上轮值以外的渲染错／入口没给断面）。**回复照常**——表达层出错不许让人不说话。
     */
    readonly expressionGap?: readonly string[];
    /** 本轮进提示词的两段原文（空串＝没进；自验与 `/turn` 读数用）。 */
    readonly expressionPrompt?: string;
    /**
     * 〔T2 收口·B6〕**工具路的读数**（只在 `options.tools` 给了时才产这一格）。
     * 不给 ⇒ 缺席（这一轮不带工具、不可能有检索）。
     */
    readonly tools?: ReplyToolReading;
}
/** 觉醒度的**带外读数**（与 `core/pipeline.ts:AwarenessTurnReading` 同形；只读这几格，不复制算式；**不进提示词**，`spec-clarity.md` L48–L49）。 */
export interface ReplyAwarenessReading {
    readonly status: 'not-injected' | 'resolved' | 'undetermined';
    /** 六档里的那一档（`resolved` 时必须给；其余状态为 `null`）。 */
    readonly band: number | null;
    readonly forced: 'sleep' | 'awake' | null;
    readonly wake: {
        /** 档 4「叫名字」用的称呼（调用方的称呼来源；给不出 ⇒ `null`）。 */
        readonly name: string | null;
        /** 档 5「需几次」（数值未载；给不出 ⇒ `null`）。 */
        readonly stimuliNeeded: number | null;
        /** 档 5 本轮之前已累计的言语刺激次数（跨轮计数由调用方给；给不出 ⇒ `null`）。 */
        readonly stimuliSoFar: number | null;
    };
    readonly reason: string | null;
}
/** 「回不回」的**机读原因码**（沉默与拒绝必须可区分：`spec-clarity.md` L64）。 */
export declare const AWARENESS_REPLY_REASONS: readonly ["awake", "awake:woken", "awake:repeated-utterance", "not-injected", "undetermined", "asleep:not-woken", "asleep:needs-more", "asleep:repeated-source-missing", "asleep:sleep-through"];
/** 这一档要求的**唤醒通道**读数（`null`＝不适用／未判）。**没有触觉**：只有这几种言语情形（L65）。 */
export type AwarenessStimulus = 'not-asleep' | 'single-utterance' | 'repeated-utterance' | 'sleep-through' | null;
/** 一次「回不回」的判定（纯函数产物）：`reason` 机读、`detail` 给人看。 */
export interface AwarenessReplyVerdict {
    readonly responds: boolean;
    readonly band: number | null;
    readonly reason: string;
    readonly detail: string;
    readonly stimulus: AwarenessStimulus;
    readonly forced: 'sleep' | 'awake' | null;
    /** 判定缺口（例：档 4 缺称呼来源、档 5 缺 N）——**如实点名，不补**。 */
    readonly gaps: readonly string[];
}
/**
 * 能叫醒她的**言语**刺激（所有者原话逐字，`spec-clarity.md` L58：「「喂」「嗨」、**叫名字**能醒；
 * **继续叽里咕噜叫不醒**」）。**没有触觉通道**（L65）⇒ 本件不设第二条唤醒入口。
 */
export declare const SPEC_WAKE_TOKENS: readonly ["喂", "嗨"];
/** 这一句能不能叫醒她（「喂」「嗨」／叫名字；名字由调用方的称呼来源给，**不造名字、不拿空串当名字**）。 */
export declare function isWakingUtterance(utterance: string, name: string | null): boolean;
/** 沉默（睡着不回）与拒绝（她有权不说）**互斥**：同置即读数坏 ⇒ 抛（`spec-clarity.md` L64）。 */
export declare function assertSilenceOrthogonal(composition: {
    readonly refusal: boolean;
    readonly silent?: boolean;
}): void;
/**
 * **六档 ⇒ 回不回**（纯函数；口径唯一一处）：1–3 照常回；4 只认特定言语；5 需多次言语刺激；6 叫不醒。
 * 未注入／测量值缺项 ⇒ **不判**（照常回应并记缺口）——「不判」不等于「判成醒着」，理由写进 `reason`。
 * 档位**不进提示词**：本函数只回判定，材料里一个字不加。
 */
export declare function awarenessReplyVerdict(reading: ReplyAwarenessReading | null, utterance: string): AwarenessReplyVerdict;
/** `s9` → 记忆文本：〔H106〕**已删**（`const memoryText`＋`interface MemoryReading`）。
 *  它只服务于「没给读侧材料就回落 `s9.recalled` ＋ `library` 原文」那条路——表达层的记忆若还能从 `s9`
 *  直接取原文，堵住 `memoryMaterial` 那一路也等于没堵（同一个内容的第二个入口）。表达层不再读 `s9` 的正文。 */
/**
 * **现算出的** `persona` ＋ 「材料用全」四段：**身份／外貌／性格／她叫你什么**。
 * 入参是 `derive/archive-view.ts:archiveViewOf` 的产出——**四段只从那里来**（本函数不再直读任何档案键：
 * 旧写法直读扁平键 `identity/appearance/traits/address`，那套键只在测试夹具里，运行时档案是 9 区块
 * ⇒ 四行恒「缺依据：档案未提供」，见 `_tmp/h53/prompt/call-03.txt:43`–`:46`）。
 * 硬口径：称呼候选**只看「她和他之间」那一段的三行**（v3：用户的名字＋「你怎么称呼TA」标签）；`user_name` 在档案材料里
 * 只标「候选里标『姓名』的那条」；**缺项按 `missing` 的确切原因点名**，
 * 不默认、不概括：**有来源但值为空** ⇒ 「缺依据：<原因>」；**档案里根本没有这一段**（外貌）⇒ 「无出处：<原因>」。
 */
export declare function renderArchiveMaterials(view: ArchiveView): string;
/** 从 `readings` 组装**推理式**提示词并**调一次模型**；缺关键段如实抛（不补默认值、不按 0 顶）。 */
export declare function composeReplyFromReadings(readings: ReplyReadings, llmPort: Llm, turn: ReplyTurn, options?: ReplyOptions): Promise<ReplyComposition>;
/**
 * **〔H90·rw〕涌现材料的唯一取文本口**（两条提示词路都经它，禁两处各拼一遍）。
 * `null`／缺 ⇒ `undefined`（本轮没有这段材料）；空串 ⇒ **抛**（空串＝静默，与「空也要显式标记」相反）。
 */
export declare function materialEmergentOf(material: MemoryMaterial | null): string | undefined;
/**
 * **〔H94·cw2〕认知材料的唯一取文本口**（两条提示词路都经它，禁两处各拼一遍）。
 * `null`／缺 ⇒ `undefined`（本轮没有这段材料，**不写「（无认知）」占位**）；空串 ⇒ **抛**（空串＝静默）。
 * 本件只**转交**：材料内容由 `core/cognition/material.ts` 产出（只读记忆、只给事实行）。
 */
export declare function materialCognitionOf(material: MemoryMaterial | null): string | undefined;
