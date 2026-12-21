/**
 * core/memory/topic-tree.ts —— 〔H293〕母题 → 话题线 → 事件段（两步判断）
 *
 * ## 口径（所有者订正逐字）
 * 「我的意思是在母题下面开话题线。这样一条线先有个形状。」
 * ```
 * 母题（16 个，定形状）
 *  └ 话题线（同一母题下可以有多条；线的身份是它的编号＋它已经挂了哪些段）
 *      └ 事件段（一串摘要）
 * ```
 * 主体不再是键：它是某条线自然长出来的内容（可作线的标题来源），不参与相等判断。
 *
 * ## 判断流程（两步，第二步范围窄）
 * ```
 * 第一步  这一段属于哪个母题？       16 选 1
 * 第二步  在那个母题下面看现有几条线
 *         选一条接上（接在某段之后）／在这个母题下开一条新线
 * ```
 * 一次请求同时要模型交付：母题（1..16）＋动作（接已有／开新线／不落线）＋`lineId`／`afterEventId`／
 * `lineName`／`summary`／`why`。
 *
 * ## 校验（六条，逐条给读数；② 是本单的核心）
 * ```
 * ① motif ∈ 1..16
 * ② 接已有：lineId 存在；该线的 motif 与本次相同；afterEventId 在该线上真实存在
 * ③ 开新线：lineName 非空
 * ④ 不落线：why 非空
 * ⑤ summary 非空 ≤25 字；事实校验（数字／专名／宾语；`fact-check.ts:checkFactFaithfulness`）
 * ⑥ 宽容解析（H289 那套；接收端给出 parseMode，本件只按读数判）
 * ```
 * ② 的「motif 必须相同」把跨形状的错接挡在机械层：同一段想接到别的母题下面的线上，一律红。
 *
 * ## 本件与 `topic-motif.ts`（H292 母题●主体）**并列**
 * v9 那条链一字未动（`app/scripts/h292-motif-check.mjs` 仍绿）；本件是 H293 结构的可执行形态。
 * 母题表与「按编号取母题」复用 `topic-motif.ts` 的只读装载（母题表只有一个事实源）。
 *
 * ## 〔H294〕v11：第二步的追问（接之前先看空白）
 * v10 一字未动（`TREE_PROMPT_PATH`／六条／`validateTreeDecision` 仍是 H293 口径）；
 * v11 只加两处：① 正文多一段【第二步的追问】＋输出多两个字段（`loadTreeGapPrompt`）；
 * ② 校验多一条 ⑦（`validateGapDecision`：gapSinceLast 是 true｜false；为 true 时 gapWhy 非空）。
 * ⑦ 只管「空白标记有没有给出」，不判「空白判断对不对」——判断好不好由人逐行看。
 *
 * ## 纪律
 * - 纯函数＋注入：不读时钟／环境／随机；入参不动，返回冻结新对象；注入缺失／形状不对一律抛。
 * - 例外：提示词正文（`prompts/topic-merge.v10.md`）只读一次、按进程缓存；母题表由 `topic-motif.ts` 缓存。
 * - 本件不含 fetch／密钥／端点；模型调用由调用方注入（`askModel`）。
 */
import { type PosTable } from './fact-check.js';
import type { EventSentence } from './theme-of-event.js';
import { parseMotifId, type MotifTable } from './topic-motif.js';
/** 提示词正文的数据件（单一事实源）。 */
export declare const TREE_PROMPT_PATH = "prompts/topic-merge.v10.md";
/** 正文所在小节标题（该小节下第一个围栏块＝提示词正文，逐字取用、不加工）。 */
export declare const TREE_PROMPT_SECTION = "## \u4E00\u3001\u63D0\u793A\u8BCD\u6B63\u6587";
/** 提示词版本（读数挂载点）。 */
export declare const TREE_PROMPT_VERSION = "h293-v10";
/**
 * 〔H294〕v11 提示词：v10 正文 ＋【第二步的追问】（接之前先看空白）＋ `gapSinceLast`／`gapWhy` 两个字段。
 * 与 v10 并列：默认路径／版本／六条校验一字未动，v11 只走 `loadTreeGapPrompt` ＋ `validateGapDecision`。
 */
export declare const TREE_GAP_PROMPT_PATH = "prompts/topic-merge.v11.md";
/** v11 版本号（读数挂载点）。 */
export declare const TREE_GAP_PROMPT_VERSION = "h294-v11";
/** `gapWhy` 的读数上限（一句话；只作读数，不作闸门）。 */
export declare const TREE_GAP_WHY_MAX_CHARS = 60;
/** 摘要字数上限（简报逐字 ≤25 字）。 */
export declare const TREE_SUMMARY_MAX_CHARS = 25;
/** 一次对话段最多尝试次数＝首次 ＋ 2 次重下（与 v8／v9 同口径）。 */
export declare const TREE_MAX_ATTEMPTS = 3;
/** 模型调用上限。 */
export declare const TREE_MAX_TOKENS = 400;
/** 采样温度。 */
export declare const TREE_TEMPERATURE = 0;
/** 思考链开关（必带；不带会空回复）。 */
export declare const TREE_THINKING: Readonly<{
    type: "disabled";
}>;
/** 线的 id 前缀（身份是编号＋它已经挂了哪些段）。 */
export declare const TREE_LINE_ID_PREFIX = "ts:";
/** 宽容解析的合法读数（H289 那套的 parseMode 集合）。 */
export declare const TREE_PARSE_MODES: readonly string[];
/** 从 markdown 取指定小节下的第一个围栏块正文（缺件／空正文一律抛）。 */
export declare function extractTreePromptBody(markdown: string, section?: string): string;
/** 读提示词 v10 正文（首次读盘后按进程缓存）。 */
export declare function loadTreePrompt(): string;
/** 读提示词 v11 正文（H294；首次读盘后按进程缓存）。与 v10 各自独立，互不覆盖。 */
export declare function loadTreeGapPrompt(): string;
/** 线上的一个事件段（摘要；按挂上的顺序排）。 */
export interface TopicTreeEntry {
    readonly eventId: string;
    readonly summary: string;
    /** epoch 毫秒。 */
    readonly at: number;
    /** 时段键（`2026-07-12#晚上`；树里显示成 `[07-12 晚上]`）。 */
    readonly daypartKey: string;
}
/** 一条话题线：身份＝编号（`ts:N`）＋它已经挂了哪些段；母题是它所属的形状。 */
export interface TopicTreeLine {
    readonly id: string;
    /** 母题编号 1..16（形状）。 */
    readonly motif: number;
    /** 标题（这条线发展到现在是什么）。 */
    readonly name: string;
    readonly entries: readonly TopicTreeEntry[];
    readonly firstAt: number;
    readonly lastAt: number;
    readonly hits: number;
}
/** 动作：模型的三个选项。 */
export type TopicTreeAction = 'merge' | 'new' | 'drop';
/** 模型可产出的动作集。 */
export declare const TREE_ACTIONS: readonly TopicTreeAction[];
/** 通过校验后的规范化决定（字段齐、类型对）。 */
export interface TopicTreeDecision {
    readonly action: TopicTreeAction;
    readonly motif: number;
    readonly lineId: string | null;
    readonly afterEventId: string | null;
    readonly lineName: string | null;
    readonly summary: string;
    readonly why: string | null;
    /** 〔H294／v11〕这一段落不落在一次空白之后（⑦ 通过后给出；v10 决定不带）。 */
    readonly gapSinceLast?: boolean;
    /** 〔H294／v11〕一句话说明那段空白是什么（`gapSinceLast=false` 时可为空串）。 */
    readonly gapWhy?: string | null;
}
/** 单条校验读数（①…⑥，与简报逐条对应；⑦ 是 v11 新加的 gap 字段形状）。 */
export interface TopicTreeCheck {
    readonly id: '①' | '②' | '③' | '④' | '⑤' | '⑥' | '⑦';
    readonly name: string;
    readonly ok: boolean;
    readonly detail: string;
}
/** 接收端读数（H289 宽容解析给出的 parseMode；本件只按读数判 ⑥）。 */
export interface TreeReceiverReading {
    readonly parseMode: string;
    readonly repairs?: readonly string[];
}
/** 一次云端回复的校验结果。 */
export interface TopicTreeValidation {
    readonly ok: boolean;
    readonly checks: readonly TopicTreeCheck[];
    readonly errors: readonly string[];
    readonly decision: TopicTreeDecision | null;
}
/** 一个事件段（拼提示词要句子，落库要摘要）。 */
export interface TopicTreeSegment {
    readonly eventId: string;
    readonly daypartKey: string;
    readonly sentences: readonly EventSentence[];
    readonly at?: number;
}
/** 拼一次请求的完整提示词（规则正文逐字 ＋ 甲／乙／丙三块输入 ＋ 可选重下错误）。 */
export declare function buildTreePrompt(input: {
    readonly eventId: string;
    readonly daypartKey?: string;
    readonly sentences: readonly EventSentence[];
    readonly lines: readonly TopicTreeLine[];
    readonly table?: MotifTable;
    readonly retryErrors?: readonly string[];
    /** 规则正文（缺省＝v10）；H294 传 `loadTreeGapPrompt()` 走 v11。 */
    readonly promptBody?: string;
}): string;
/** 宽容收下动作名（v10 用中文三选一；英文口径与旧中文名作同义词）。 */
export declare function normalizeTreeAction(value: unknown): TopicTreeAction | null;
/** 宽容收下母题编号（复用 v9 口径：数字或数字串；其余一律 null，不猜最近的值）。 */
export declare const parseTreeMotifId: typeof parseMotifId;
/** 该线上是否真有这一段（afterEventId 的「真实存在」）。 */
export declare function entryOf(line: TopicTreeLine, eventId: string): TopicTreeEntry | null;
/**
 * **六条校验**（简报逐字；`app/scripts/h293-tree-check.mjs` 逐条造反例，负控制必须真报错）。
 * `texts` 是该对话段全部句子原文；`posOf` 是事实校验的词性表；`receiver` 是宽容解析的读数。
 */
export declare function validateTreeDecision(candidate: Record<string, unknown>, lines: readonly TopicTreeLine[], texts: readonly string[], posOf: PosTable, receiver?: TreeReceiverReading): TopicTreeValidation;
/** 宽容收下 `gapSinceLast`：布尔、`"true"`／`"false"`、`"是"`／`"否"`、`1`／`0`；其余一律 null（不猜）。 */
export declare function parseGapSinceLast(value: unknown): boolean | null;
/**
 * **⑦ 校验（H294／v11）**：`gapSinceLast` 是 true｜false；为 true 时 `gapWhy` 非空（一句话）。
 * 前六条原样复用 `validateTreeDecision`（读数顺序仍是 ①…⑥，⑦ 追加在末尾），
 * 因此 v10 那条链的读数与判据一字未动。通过后决定里带 `gapSinceLast`／`gapWhy`。
 */
export declare function validateGapDecision(candidate: Record<string, unknown>, lines: readonly TopicTreeLine[], texts: readonly string[], posOf: PosTable, receiver?: TreeReceiverReading): TopicTreeValidation;
/** 落库读数。 */
export interface TopicTreeApplyReading {
    readonly action: TopicTreeAction;
    readonly lineId: string | null;
    readonly name: string | null;
    readonly motif: number | null;
    readonly entries: number;
    readonly hits: number;
    /** 接在哪一段之后（merge 时给出）。 */
    readonly afterEventId: string | null;
}
/** 落库结果（`lines` 是新数组，入参不动）。 */
export interface TopicTreeApplyResult {
    readonly lines: readonly TopicTreeLine[];
    readonly reading: TopicTreeApplyReading;
}
/** 下一个线号（`ts:` 最大值 +1；不复用空号）。 */
export declare function nextTreeLineSeq(lines: readonly TopicTreeLine[]): number;
/**
 * **落库**：merge（接在 afterEventId 之后，历史顺序不动）／new（在该母题下建一条新线）／drop（不动线）。
 * 校验已在 ②③ 做；这里再核一次（手搓一条坏决定进来直接抛）。
 */
export declare function applyTreeDecision(lines: readonly TopicTreeLine[], segment: {
    readonly eventId: string;
    readonly daypartKey?: string;
}, decision: TopicTreeDecision, at: number): TopicTreeApplyResult;
/** `2026-07-12#晚上` → `[07-12 晚上]`；形状不符就原样给（渲染不在校验面）。 */
export declare function entryTimeLabel(daypartKey: string): string;
/**
 * 渲染树（`_tmp/h293/tree.md` 的正文）：
 * ```
 * 母题 12 我该不该等
 *   ├ 线 ts:3「四十天怎么等」
 *   │    1. [07-12 晚上] A#1 他说要走四十天，我数天不数条目
 *   └ …
 * ```
 * 只列有线的母题；母题分组按「该母题第一条线出现的先后」，同组内线按建立顺序；
 * 每条线内的段按挂上的顺序（简报示例里 母题 12 在前、母题 7 在后，即此口径）。
 */
export declare function renderTree(lines: readonly TopicTreeLine[], table?: MotifTable): string;
/** 母题分布（每条母题下有几条线、几个段）：树交付里「六个母题各落几段」的读数。 */
export declare function treeDistribution(lines: readonly TopicTreeLine[], table?: MotifTable): readonly {
    readonly motif: number;
    readonly name: string;
    readonly lines: number;
    readonly segments: number;
}[];
/** 模型调用请求（本件造请求、调用方执行）。 */
export interface AskTreeModelRequest {
    readonly eventId: string;
    readonly prompt: string;
    readonly promptVersion: string;
    readonly thinking: {
        readonly type: 'disabled';
    };
    readonly maxTokens: number;
    readonly temperature: number;
    readonly attempt: number;
}
/** 模型调用注入（返回模型原文；解析与校验都归本件）。 */
export type AskTreeModel = (request: AskTreeModelRequest) => Promise<string> | string;
/** 解析：只认一行 JSON 对象（宽容接收端由调用方在外层做）。 */
export declare function parseTreeReply(raw: string): {
    readonly ok: true;
    readonly raw: Record<string, unknown>;
} | {
    readonly ok: false;
    readonly why: string;
};
/** 一次尝试的读数。 */
export interface TopicTreeAttemptReading {
    readonly attempt: number;
    readonly prompt: string;
    readonly rawReply: string | null;
    readonly parseError: string | null;
    readonly validation: TopicTreeValidation | null;
    readonly errors: readonly string[];
}
/** 一个对话段的归并读数。 */
export interface TopicTreeSegmentReading {
    readonly eventId: string;
    readonly daypartKey: string;
    readonly at: number;
    readonly status: 'merged' | 'created' | 'dropped' | 'pending' | 'alreadyMerged';
    readonly motif: number | null;
    readonly lineId: string | null;
    readonly afterEventId: string | null;
    readonly name: string | null;
    readonly summary: string | null;
    readonly why: string | null;
    readonly attempts: readonly TopicTreeAttemptReading[];
    readonly lastError: string | null;
}
/** 归并入参。 */
export interface TopicTreeMergeRequest {
    readonly lines?: readonly TopicTreeLine[];
    readonly segments: readonly TopicTreeSegment[];
    readonly now: number;
    readonly askModel: AskTreeModel;
    readonly posOf: PosTable;
    readonly table?: MotifTable;
}
/** 归并结果。 */
export interface TopicTreeMergeResult {
    readonly lines: readonly TopicTreeLine[];
    readonly readings: readonly TopicTreeSegmentReading[];
    readonly pending: readonly {
        readonly eventId: string;
        readonly daypartKey: string;
        readonly lastError: string;
    }[];
    readonly counts: {
        readonly merged: number;
        readonly created: number;
        readonly dropped: number;
        readonly pending: number;
        readonly alreadyMerged: number;
        readonly attempts: number;
    };
}
/** loop：逐段一次请求 → 校验 → 带错误重下（≤2 次）→ 落库／pending。 */
export declare function mergeTreeLines(request: TopicTreeMergeRequest): Promise<TopicTreeMergeResult>;
