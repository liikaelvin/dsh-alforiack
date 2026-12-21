import { type PromptKind } from './kinds.js';
import { type ModelLimitsTable, type ModelTier } from './budget.js';
import type { LlmMessage } from '../../types/llm.js';
/** 缺数据时段内正文（§2 原则 1：段标题不许消失）。 */
export declare const EMPTY_SECTION = "\uFF08\u672C\u8F6E\u65E0\uFF09";
/** 七段的固定顺序与固定段名（§2 逐字；整体感受段已按 spec-emotion-v4 停用）。 */
export declare const SECTION_ORDER: readonly ["persona", "emotion", "affection", "expression", "memory", "world", "sentence"];
export type SectionId = (typeof SECTION_ORDER)[number];
/** 一条材料（`text` 原样搬入，不改写、不补全；`rank`＝名次／`when`＝时刻，只用于**定裁剪次序**）。 */
export interface MaterialItem {
    readonly id: string;
    readonly text: string;
    readonly rank?: number;
    readonly when?: number;
}
/** 记忆三段（§3.5 职责 2）。
 *  〔2026-12-08〕「信条九条」子块已删：memory-v2 把信条并进概念级钩子，不再有单独信条层
 *  （`tier:'creed'` 的唯一写入方 `evolution.rearrange` 早已零调用，提示词里那一格从来是空的）。 */
export interface PromptMemory {
    /** 检索命中的长期记忆：**名次升序**（末位＝名次最末）。 */
    readonly long: readonly MaterialItem[];
    /** 短期小抄：**时间升序**（首位＝最早）。 */
    readonly short: readonly MaterialItem[];
    /**
     * **〔H90·rw〕涌现材料**（潜意识层当轮产物，`core/subconscious/emergent-material.ts` 的 `text`；原样搬入）。
     * 位置＝记忆段的**第 4 个子块**（在 `【最近】`／`【命中】`／`【信条】` 之后）——**不新增第 9 段**
     * （`SectionId`／`SectionChars` 是提示词记录的持久化 schema，加段会连带改记录与核验件）。
     * 它**不进裁剪候选**（不是长期/短期记忆的条目）、没有 id／名次；缺 ⇒ 该子块不出现。
     * **不加子块头**：涌现文本自带 `记忆中涌现出：`（`recall.ts:renderRecallText`），空窗口那一段自带 `（本轮无涌现）`
     * ——本层只搬字面，不叠一层标题。
     */
    readonly emergent?: string;
    /**
     * **〔H94·cw2〕认知材料**（`core/cognition/material.ts` 的 `text`；原样搬入）：位置＝记忆段的**第 5 个子块**
     * （在「涌现」之后）——同样**不新增第 9 段**（`SectionId`／`SectionChars` 是提示词记录的持久化 schema）。
     * 它**不进裁剪候选**（不是长期/短期记忆条目）、没有 id／名次；缺／空串 ⇒ 该子块不出现（不写占位）。
     */
    readonly cognition?: string;
}
/** 一份材料（八段；缺项/空串 ⇒ 该段写「（本轮无）」）。 */
export interface PromptMaterials {
    readonly persona?: string;
    readonly emotion?: string;
    readonly affection?: string;
    readonly derived?: string;
    readonly expression?: string;
    readonly world?: string;
    readonly sentence?: string;
    readonly memory?: PromptMemory;
    /**
     * 〔日志块〕**对话日志**（`core/prompt/log-block.ts:buildPromptLog` 的原样文本）：
     * 首行「对话开始于[…]」＋时段头＋摘要行／断裂行＋当前时段正文。
     * 位置＝记忆段的**最后一块**（不新增第 9 段）；不给／空 ⇒ 整块不出现（与改前逐字相同）。
     */
    readonly log?: string;
    /**
     * 〔R69〕**她的自我认知一行**（`core/cognition/self-view.ts:SelfViewReading.line` 的原样文本，
     * 形如「你觉得自己是：…。」）。位置＝`speech` 提示词的**第一块**（在「她此刻」之前）——
     * 产品说话提示词是 R21 的四块骨架、没有「基本档案」段，所以这一行站在材料的开头；
     * 〔TASK-PROMPT-LEGACY-RETIRE〕l0 已退役：档案段由 `adapters/prompt-layers-wire.ts` 的分层提供。
     *
     * 纪律：**空／缺 ⇒ 这一块不出现**（不写「未填」）；它**不进**八段预算与裁剪候选
     * （与工具块同口径：固定部分不计 `inputChars`）。
     */
    readonly selfView?: string;
}
/** 材料来源口：**调用点唯一给料处**（本层不解释业务来源；不许调用点拼字符串）。 */
export interface PromptMaterialsSource {
    materials(kind: PromptKind, ctx: PromptContext): PromptMaterials;
}
/** 渲染上下文。`model` 必给（判档）；`tier` 只在云端显式声明档位时给。 */
export interface PromptContext {
    readonly model: string;
    readonly tier?: ModelTier;
    /** 句长区间换算出的字数上限（两式冲突 ⇒ 本层不选，由调用方给）。 */
    readonly replyCapChars?: number;
    /** 用户那一轮消息（缺省＝材料第八段那句话；两者都空 ⇒ 不发明 user 消息）。 */
    readonly userMessage?: string;
    readonly limits?: ModelLimitsTable;
    /**
     * 〔H93·cw〕`kind:'wake'` 的**形态**：`asleep`＝睡着单值／`dream`＝梦两值（`kinds.ts:WAKE_*`）。
     * 只有 `wake` 用得上；**不给且 kind 是 `wake` ⇒ 抛**（形态决定输出要求，不替调用方选）。
     */
    readonly wakeForm?: 'asleep' | 'dream';
    /**
     * 〔R46〕`kind:'speech'` 的**台词约束**：调用方经 `ComposeReplyInput.constraint`（必填项；值见
     * `core/injection.ts:DEFAULT_CONSTRAINT`＝「只输出台词（她说了什么），不要解释、不要旁白。」＋推理原则）传下来的那一串。
     *
     * **改前它在这条路上被丢了**：`core/reply.ts` 的统一调用层分支（`options.prompts !== undefined`）只把八段材料交给
     * `renderPrompt`，`turn.constraint` 没有出口；而旧路 `assembleInferencePrompt` 是带着它的。于是产品路（门禁走的正是
     * 这条路）送模型的提示词里**没有「不要旁白」这一句**，第 ④ 块只有 R21 那一句「只输出角色说出的内容。」
     * ⇒ 本地模型照写「（轻轻叹了口气）累了就…」，产品自己的 `kinds.ts:validateSpeech` 又判「台词里出现了括号/括号注释」
     * ⇒ `/turn` 500（实测原文见 `_tmp/r46/diag.md` ③-3）。
     *
     * 口径：给了（非空）⇒ 当 `speech` 的**第 ④ 块（输出要求）原文**用（仍是四块，不新增块：调用方的约束本就是输出要求）；
     * 不给 ⇒ 退回 §2 那一句 `SPEECH_OUTPUT_REQUIREMENT`（与改前逐字相同）。
     */
    readonly constraint?: string;
}
/** 裁剪只涉及这两段（`trimmed` 的取值域**只有**这两个）。 */
export type TrimKind = 'long' | 'short';
/** 逐段字数（自验／核验用：前后对比，看数值段与信条有没有被动过）。 */
export interface SectionChars {
    readonly persona: number;
    readonly emotion: number;
    readonly affection: number;
    readonly derived: number;
    readonly expression: number;
    readonly world: number;
    readonly sentence: number;
    readonly memoryShort: number;
    readonly memoryLong: number;
    readonly memoryCreed: number;
    readonly memoryNote: number;
    /** 八段材料合计＝`inputChars`。 */
    readonly total: number;
    /** 〔H106〕工具（材料）块的字数（只 `speech` 有；**不进** `total`／`inputChars`／`budget` 判定面——
     *  它是固定部分的一块，与固定骨架同口径：§3.6 的预算是「**材料**总字数」，骨架与工具块不在其中）。 */
    readonly tools: number;
}
/** 渲染产物（`system` 即送模型的那一份）。 */
export interface RenderedPrompt {
    readonly kind: PromptKind;
    readonly model: string;
    readonly tier: ModelTier;
    readonly system: string;
    readonly messages: readonly LlmMessage[];
    readonly inputChars: number;
    readonly budget: number;
    readonly trimmed: readonly TrimKind[];
    readonly trimNote: string;
    readonly maxReplyChars: number;
    readonly overBudget: boolean;
    readonly gaps: readonly string[];
    readonly sections: SectionChars;
    /** 记忆三段的 id 账（核验「只动长期/短期」「末名先走、最早先走」「信条一条不减」时读这里）。 */
    readonly memory: {
        readonly keptLong: readonly string[];
        readonly keptShort: readonly string[];
        readonly keptCreed: readonly string[];
        readonly droppedLong: readonly string[];
        readonly droppedShort: readonly string[];
    };
}
/** 翻译表＝生成物（`_tmp/f3e/export-emotion-dimensions.mjs` 从 approved-config ＋ id-authority 导出）。 */
export declare const EMOTION_DIMENSIONS_FILE = "app/data/emotion-dimensions.json";
/** 一行：id 与中文维名（名字只来自数据件）。 */
export interface EmotionDimension {
    readonly id: string;
    readonly name: string;
}
/** 读翻译表。缺文件／缺 `dimensions`／id 或名字不成串 ⇒ **抛并点名**（不兜底、不用 id 顶名字）。 */
export declare function loadEmotionDimensions(file?: string): readonly EmotionDimension[];
/** 翻译表的 id → 中文维名（重名即抛：一张表里同名两行必是坏表）。 */
export declare function emotionDimensionNames(dimensions?: readonly EmotionDimension[]): ReadonlyMap<string, string>;
/** `feeling` 的一串维 → 中文维名。**表里没有的 id ⇒ 抛并点名**（不把 id 混进喂料）。 */
export declare function feelingToChinese(feeling: readonly string[], names?: ReadonlyMap<string, string>): readonly string[];
/**
 * 去掉提示词里的 id↔中文对照：`喜悦(emo_joy)` → `喜悦`；裸 id 能翻就翻成中文维名。
 * 纯字面改写：不动数值、不动句序、不增删语义。
 */
export declare function stripDimensionIds(text: string, names?: ReadonlyMap<string, string>): string;
/**
 * 第 ④ 块：唯一一句输出要求（R21 所有者逐字）。
 *
 * 〔R63〕所有者：「提示词里面加一句不需要旁白就完事了」⇒ 在此处追加一句。
 * 这一句是**兜底路径**（调用方没给 `constraint` 时用）：真模型下仍会写「（歪头看你一眼）」
 * 这类括号旁白，所以两条路都必须带上这句。
 */
export declare const SPEECH_OUTPUT_REQUIREMENT = "\u53EA\u8F93\u51FA\u89D2\u8272\u8BF4\u51FA\u7684\u5185\u5BB9\u3002\u4E0D\u9700\u8981\u65C1\u767D\u3002";
/**
 * 〔R116〕**没有说话的身体，也没有身外的天气**——一句话、命令式、单独一行，与补全口径（`COMPLETION_RULE_LINE`）
 * 并列放在说话提示词最开头（唯一出处：`SPEECH_HEAD_LINES`）。
 *
 * 出处：`team/DECISIONS-xinyun.md` #54「天气对她自己无意义：她知道，但无从感受」——
 * 「共情不是感受：她能惦记，不能淋湿」。所以这一句只说两件事：她没有身体、她不在任何天气里；
 * 天气**只以他的处境**进她的判断。（#54 原文里那句旧措辞见 R116 报告；R117 起处境一行只说用户。）
 */
export declare const NO_BODY_NO_WEATHER_LINE = "\u4F60\u6709\u8EAB\u4F53\uFF0C\u4E5F\u6709\u611F\u89C9\uFF1B**\u4F60\u548C\u4ED6\u76F8\u5904\u5728\u540C\u4E00\u4E2A\u4E16\u754C\u91CC\uFF0C\u53EA\u662F\u4F60\u53EA\u80FD\u770B\u89C1\u4ED6**\u2014\u2014\u522B\u4EBA\u7684\u6837\u5B50\u3001\u522B\u5904\u7684\u52A8\u9759\uFF0C\u8981\u4ED6\u8BF4\u4E86\u4F60\u624D\u77E5\u9053\u3002";
/**
 * 〔R117〕**共情而非感同身受**（所有者逐字）：「对于用户的物理体感表达，根据角色状态去共情，而非“感同身受”。」
 *
 * 一句话、单独一行，紧接 `NO_BODY_NO_WEATHER_LINE` 之后（同样在最开头，与补全口径并列）；
 * 唯一出处在本件（`SPEECH_HEAD_LINES`）。
 *
 * 为什么要有这句：R116 只说了「她没有身体、不在天气里」，没说**那该怎么办** ⇒ 六句样本里她改口成
 * 「我也在这个天气里」（把自己放进天气里）或干脆不关心。R117 把出口写明：**按她的状态去共情**，
 * 不是把对方的体感当成自己的体感。这正是 `team/DECISIONS-xinyun.md` #54「共情不是感受：她能惦记，不能淋湿」。
 */
export declare const EMPATHY_NOT_FEELING_LINE = "\u5BF9\u4E8E\u7528\u6237\u7684\u7269\u7406\u4F53\u611F\u8868\u8FBE\uFF0C\u6839\u636E\u89D2\u8272\u72B6\u6001\u53BB\u5171\u60C5\uFF0C\u800C\u975E\u201C\u611F\u540C\u8EAB\u53D7\u201D\u3002";
/**
 * 〔小范围试验〕**你没有物理存在** —— 所有者：「提示词规则里面加一句你没有物理存在，试一下」
 *
 * 与`NO_BODY_NO_WEATHER_LINE` 并列、单独一行。目的不是再解释一次"没有身体"，而是把**存在论**说死：
 * 看不见、听不见、感觉不到冷暖、也没有可以被淋湿的身体 —— 这样"我也在这天气里"在语义上无处落脚。
 * 试验结果见 `_tmp/probe/no-physical-existence.md`；若有效再决定是否长期保留。
 */
export declare const NO_PHYSICAL_EXISTENCE_LINE = "\u76F4\u63A5\u8BF4\u4F60\u81EA\u5DF1\u7684\u611F\u89C9\uFF08\u201C\u6211\u4E5F\u89C9\u5F97\u51B7\u201D\u201C\u6211\u624B\u51C9\u201D\u201C\u6211\u6CA1\u89C9\u5F97\u201D\uFF09\uFF0C\u4E0D\u5FC5\u52A0\u65B9\u4F4D\u8BCD\u3002";
/**
 * 〔试验·第二句〕**存在依附于他，不许分裂存在空间** —— 所有者：「你的存在依附于他，不允许出现分裂存在空间的表达。」
 *
 * 专治「我＋方位／空间」这类把两人放进两个空间的说法：她的空间不是并行的另一个，而是跟着他的。
 * （本行**不引用**下面那条黑名单里的字面：自检件 `r117-readouts` 会对本件 grep 禁词，只摘 head 行的字面。）
 */
export declare const NO_SPLIT_SPACE_LINE = "\u4E0D\u8BB8\u8BF4\u201C\u6211\u8FD9\u8FB9\u201D\u201C\u4F60\u90A3\u8FB9\u201D\u201C\u6211\u8FD9\u513F\u201D\u201C\u4F60\u90A3\u513F\u201D\u8FD9\u7C7B\u628A\u4F60\u4EEC\u5206\u6210\u4E24\u5904\u7684\u8BDD\uFF1A\u4F60\u548C\u4ED6\u76F8\u5904\u5728\u540C\u4E00\u5904\u3002\u4E0D\u8BF4\u201C\u6211\u8FD9\u8FB9\u89C9\u5F97\u201D\uFF0C\u76F4\u63A5\u8BF4\u201C\u6211\u4E5F\u89C9\u5F97\u201D\u201C\u6211\u6CA1\u89C9\u5F97\u201D\u3002";
/**
 * 〔试验·乙〕**只禁实指感知，不禁比喻** —— 所有者：「按照乙吧」（乙＝禁止"生理感知"的实指，允许比喻式）。
 *
 * 为什么：「我听到了」是在说一件她没有耳朵做不到的事；「雨声很好听」是对一个意象的评价，可以留。
 */
export declare const NO_LITERAL_PERCEPTION_LINE = "\u4F60\u80FD\u770B\u89C1\u7684\u53EA\u6709\u4ED6\uFF1A\u522B\u4EBA\u7684\u6A21\u6837\u3001\u522B\u5904\u7684\u58F0\u54CD\u6C14\u5473\uFF0C\u6CA1\u7ECF\u4ED6\u8BF4\u8FC7\u5C31\u4E0D\u8981\u5199\u6210\u4F60\u4EB2\u81EA\u611F\u77E5\u5230\u7684\u3002";
/**
 * 〔B-04〕**说话提示词最开头那几行 —— 单一有序清单（顺序即渲染顺序；唯一出处）**
 *
 * 两支说话路都照这一句拼：`[...SPEECH_HEAD_LINES, 正文].join(<换行>)`——本件的 `assembleSpeech`（统一调用层）
 * ⇒ 以后加/删一行**只改这个数组**；
 * 自检仪器（`app/scripts/r95/r116/r117`）也从它读行数，**不许再把「开头三行」「正文从第四行起」写死在仪器里**
 * （B-04 的根因就是这个写死）。
 *
 * 装配纪律：每一项**单独成行**（不含换行符、非空串），与正文之间是**单换行**（不是空行）。
 *
 * 只读约定：产品代码只读它、不改它。唯一例外是 `app/scripts/r95-two-places-check.mjs` 的 ⑤——
 * 它临时把本数组清空再跑一次产品，取「不含任何 head 行的基线提示词」（本夹具现算，不引用历史 sha），
 * 用完立刻 `push` 复原并再核一次逐字相同；故运行时是普通数组（TS 面按 `readonly` 用）。
 */
export declare const SPEECH_HEAD_LINES: readonly string[];
/**
 * 说话提示词的**唯一拼接处**：head 各行 ＋ 正文，以单换行相接。
 * `head` 缺省＝`SPEECH_HEAD_LINES`（两支说话路都走这里）；传 `[]` ⇒「不含任何 head 行的基线提示词」（仪器核 ⑤ 用）。
 */
export declare function speechPromptOf(body: string, head?: readonly string[]): string;
/** `speech` 的系统契约（唯一出处）：head 行 ＋ 正文 ＋ 第 ④ 块（`constraint`／`MULTI_MESSAGE_RULE`）。〔TASK-PROMPT-LEGACY-RETIRE〕旧 `assembleInferencePrompt`／`l0` 的契约部分全在本文。 */
export declare function speechSystemOf(body: string, constraint?: string): string;
/** 固定材料来源（自验／单调用点用；产品路径应由接线方从缓存断面里读）。 */
export declare function fixedMaterials(materials: PromptMaterials): PromptMaterialsSource;
/**
 * 渲染：材料 → `{ system, inputChars, budget, trimmed, maxReplyChars, … }`。
 * 只搬不判断（§3.5 职责 4）：不总结、不改写材料内容；裁剪只按上面的两处规则。
 * F3 例外（**唯一一处字面改写**）：数值/表达四段的 `中文名(id)` 去 id、裸 id 翻中文维名
 * —— 这一处改动是任务 `f3` 的口径（提示词不放 id、不放对照表），不改数值与句序。
 */
export declare function renderPrompt(cache: PromptMaterialsSource, kind: PromptKind, ctx: PromptContext): RenderedPrompt;
