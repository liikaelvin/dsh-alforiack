/**
 * core/memory/topic-motif.ts —— 〔H292〕话题线 ＝ 母题 ● 主体（母题定形状，主体定内容）
 *
 * ## 口径（所有者裁定，H292 简报逐字）
 * 「母题定形状，加上主体定内容。」
 * 「写成一个loop，一次请求，自己完成任务并交付。问题集中于判据的问题。」
 * ```
 * 话题线 ＝ 母题 ● 主体
 *   母题  16 选 1（固定集合，定形状）
 *   主体  原文里的具体人／物／事（定内容）
 * 两段属同一条线 ⇔ 母题相同 且 主体相同
 * ```
 * 本件与 `topic-agent.ts`（v8 事件级承接）**并列**：v8 那条主链一字未动，本件是 H292 判据的
 * 可执行形态（母题表＋提示词 v9＋相等校验＋落库 loop）。把主链换成 v9 牵动 schema／时段收尾／
 * 线遍历三处，属下一单的写域，本单只在报告里登记（见 `app/reports/h292-motif-subject.md`）。
 *
 * ## 一次请求的形状（loop 的形状）
 * 提示词正文＝`prompts/topic-merge.v9.md` 的「## 一、提示词正文」小节（单一事实源，逐字取用）；
 * 本次输入由本件拼：
 * ```
 * 【甲】母题表（十六个，每个一句「它会以什么形式出现」）   ← app/data/motifs.json
 * 【乙】现有话题线（每条：母题编号｜主体｜标题｜各段摘要）
 * 【本次】对话段原文（逐句，说话人标成「我」／「他」）
 * ```
 * 一次请求要模型同时交付：母题（1..16）＋主体（原文具体名）＋动作（接已有／开新线／不落线）＋摘要＋凭据。
 *
 * ## 校验（六条，逐条给读数；③④ 是本单的核心）
 * ```
 * ① motif ∈ 1..16
 * ② subject 非空；且该主体必须在原文里出现过（逐字或字二元组重叠 ≥0.5）
 * ③ 接已有：lineId 存在 且 该线的 (motif, subject) 与本次相同
 * ④ 开新线：库里没有 (motif, subject) 相同的线
 * ⑤ summary 非空 ≤30 字；事实校验（数字／专名／宾语；`fact-check.ts:checkFactFaithfulness`）
 * ⑥ 不落线：why 非空
 * ```
 * ③④ 把「母题＋主体」压成机械可核的相等判断：同一对组合只允许落在一条线上。
 *
 * ## 纪律
 * - 纯函数＋注入：不读时钟／环境／随机；入参不动，返回冻结新对象；注入缺失／形状不对一律抛。
 * - 例外：母题表（`app/data/motifs.json`）与提示词正文（`prompts/topic-merge.v9.md`）只读一次、
 *   按进程缓存；除此之外不碰盘。
 * - 本件不含 fetch／密钥／端点；模型调用由调用方注入（`askModel`）。
 */
import { type PosTable } from './fact-check.js';
import { type EventSentence } from './theme-of-event.js';
/** 母题表数据件（16 个母题＋每个一句「它会以什么形式出现」）。 */
export declare const MOTIF_TABLE_PATH = "app/data/motifs.json";
/** 提示词正文的数据件（单一事实源）。 */
export declare const MOTIF_PROMPT_PATH = "prompts/topic-merge.v9.md";
/** 正文所在小节标题（该小节下第一个围栏块＝提示词正文，逐字取用、不加工）。 */
export declare const MOTIF_PROMPT_SECTION = "## \u4E00\u3001\u63D0\u793A\u8BCD\u6B63\u6587";
/** 提示词版本（读数挂载点）。 */
export declare const MOTIF_PROMPT_VERSION = "h292-v9";
/** 母题固定集合的大小。 */
export declare const MOTIF_COUNT = 16;
/** 母题的合法编号区间（闭区间）。 */
export declare const MOTIF_IDS: readonly number[];
/** 摘要字数上限（H309 所有者裁定 25 → 30；与 `app/data/motifs.json:params.summaryMaxChars` 同值）。 */
export declare const MOTIF_SUMMARY_MAX_CHARS = 30;
/** 主体必须在原文里出现：逐字，或字二元组重叠 ≥0.5。 */
export declare const MOTIF_SUBJECT_MIN_OVERLAP = 0.5;
/** 凭据（why）字数上限。 */
export declare const MOTIF_WHY_MAX_CHARS = 40;
/** 一次对话段最多尝试次数＝首次 ＋ 2 次重下（与 v8 同口径 ≤2 次）。 */
export declare const MOTIF_MAX_ATTEMPTS = 3;
/** 模型调用上限。 */
export declare const MOTIF_MAX_TOKENS = 400;
/** 采样温度。 */
export declare const MOTIF_TEMPERATURE = 0;
/** 思考链开关（必带；不带会空回复）。 */
export declare const MOTIF_THINKING: Readonly<{
    type: "disabled";
}>;
/** 线的 id 前缀（身份仍是 id；母题＋主体是判据，不是主键）。 */
export declare const MOTIF_LINE_ID_PREFIX = "ts:";
/** 喂给云端的每条线「最近 N 条摘要」。 */
export declare const MOTIF_LINE_RECENT_SUMMARIES = 5;
/** 一个母题：编号 ＋ 名字 ＋ 一句「它会以什么形式出现」。 */
export interface Motif {
    readonly id: number;
    readonly name: string;
    readonly form: string;
}
/** 解析出来的一张母题表。 */
export interface MotifTable {
    readonly version: string;
    readonly motifs: readonly Motif[];
}
/**
 * 解析母题表（形状不对一律抛，不兜底）：16 条、编号恰为 1..16、名字与形态句都非空。
 */
export declare function parseMotifTable(raw: unknown): MotifTable;
/** 读母题表（首次读盘后按进程缓存；母题是发布的判据，不是热配置）。 */
export declare function loadMotifTable(): MotifTable;
/** 按编号取母题名（校验读数与交付件都要用）；编号不在表里就抛。 */
export declare function motifOf(table: MotifTable, id: number): Motif;
/** 从 markdown 取指定小节下的第一个围栏块正文（缺件／空正文一律抛）。 */
export declare function extractPromptBody(markdown: string, section?: string): string;
/** 读提示词 v9 正文（首次读盘后按进程缓存）。 */
export declare function loadMotifPrompt(): string;
/** 线上的一个 entry：一条摘要（线的身份由 (motif, subject) 定，entry 只记内容）。 */
export interface MotifLineEntry {
    readonly eventId: string;
    readonly summary: string;
    /** epoch 毫秒。 */
    readonly at: number;
}
/** 一条话题线：`(motif, subject)` 是它的身份，`title` 只是给人看的名字。 */
export interface MotifLine {
    readonly id: string;
    /** 母题编号 1..16（形状）。 */
    readonly motif: number;
    /** 主体：原文里的具体人／物／事（内容）。 */
    readonly subject: string;
    /** 标题（＝主体；只在显示时用，不进相等校验）。 */
    readonly title: string;
    readonly entries: readonly MotifLineEntry[];
    readonly firstAt: number;
    readonly lastAt: number;
    readonly hits: number;
}
/** 动作：模型的三个选项。 */
export type MotifAction = 'merge' | 'new' | 'drop';
/** 模型可产出的动作集（① 只认这三个）。 */
export declare const MOTIF_ACTIONS: readonly MotifAction[];
/** 通过校验后的规范化决定（字段齐、类型对）。 */
export interface MotifDecision {
    readonly action: MotifAction;
    readonly motif: number;
    readonly subject: string;
    readonly lineId: string | null;
    readonly summary: string;
    readonly why: string | null;
}
/** 单条校验读数（①…⑥，与简报逐条对应）。 */
export interface MotifCheckReading {
    readonly id: '①' | '②' | '③' | '④' | '⑤' | '⑥';
    readonly name: string;
    readonly ok: boolean;
    readonly detail: string;
}
/** 一次云端回复的校验结果。 */
export interface MotifValidation {
    readonly ok: boolean;
    readonly checks: readonly MotifCheckReading[];
    readonly errors: readonly string[];
    readonly decision: MotifDecision | null;
}
/** 喂给云端的一条线的视图（母题编号｜主体｜标题｜最近 N 段摘要）。 */
export interface MotifLibraryRow {
    readonly id: string;
    readonly motif: number;
    readonly subject: string;
    readonly title: string;
    readonly recentSummaries: readonly string[];
    readonly recentEntryIds: readonly string[];
}
/** 取料：话题库 → 云端视图。 */
export declare function motifLibraryOf(lines: readonly MotifLine[]): readonly MotifLibraryRow[];
/** 拼一次请求的完整提示词（规则正文逐字 ＋ 甲／乙／本次三块输入 ＋ 可选重下错误）。 */
export declare function buildMotifPrompt(input: {
    readonly eventId: string;
    readonly daypartKey?: string;
    readonly sentences: readonly EventSentence[];
    readonly rows: readonly MotifLibraryRow[];
    readonly table?: MotifTable;
    readonly retryErrors?: readonly string[];
}): string;
/** 宽容收下动作名（v9 用中文三选一；英文口径与旧中文名作同义词）。 */
export declare function normalizeMotifAction(value: unknown): MotifAction | null;
/** 宽容收下母题编号（数字或数字串；其余一律 null，不猜最近的值）。 */
export declare function parseMotifId(value: unknown): number | null;
/**
 * 主体是否在原文里出现过：逐字（归一化后）命中，或字二元组重叠 ≥ `MOTIF_SUBJECT_MIN_OVERLAP`。
 * 原文＝本段**全部**句子原文（校验面不截断）。
 */
export declare function subjectAppearsIn(subject: string, texts: readonly string[]): {
    readonly ok: boolean;
    readonly overlap: number;
    readonly verbatim: boolean;
};
/**
 * **六条校验**（简报逐字；`app/scripts/h292-motif-check.mjs` 逐条造反例，负控制必须真报错）。
 * `texts` 是该对话段全部句子原文；`posOf` 是事实校验的词性表。
 */
export declare function validateMotifDecision(candidate: Record<string, unknown>, lines: readonly MotifLine[], texts: readonly string[], posOf: PosTable): MotifValidation;
/** 落库读数。 */
export interface MotifApplyReading {
    readonly action: MotifAction;
    readonly lineId: string | null;
    readonly title: string | null;
    readonly motif: number | null;
    readonly subject: string | null;
    readonly entries: number;
    readonly hits: number;
}
/** 落库结果（`lines` 是新数组，入参不动）。 */
export interface MotifApplyResult {
    readonly lines: readonly MotifLine[];
    readonly reading: MotifApplyReading;
}
/** 下一个线号（`ts:` 最大值 +1；不复用空号）。 */
export declare function nextMotifLineSeq(lines: readonly MotifLine[]): number;
/**
 * **落库**：merge（追加 entry）／new（按 `(motif, subject)` 建线，标题＝主体）／drop（不动线）。
 * 相等校验已在 ③④ 做；这里再核一次（校验与落库同源，手搓一条坏决定进来直接抛）。
 */
export declare function applyMotifDecision(lines: readonly MotifLine[], segment: {
    readonly eventId: string;
}, decision: MotifDecision, at: number): MotifApplyResult;
/** 模型调用请求（本件造请求、调用方执行）。 */
export interface AskMotifModelRequest {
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
export type AskMotifModel = (request: AskMotifModelRequest) => Promise<string> | string;
/** 一个对话段（sentences 里带 speaker）。 */
export interface MotifSegment {
    readonly eventId: string;
    readonly daypartKey: string;
    readonly sentences: readonly EventSentence[];
    readonly at?: number;
}
/** 一次尝试的读数。 */
export interface MotifAttemptReading {
    readonly attempt: number;
    readonly prompt: string;
    readonly rawReply: string | null;
    readonly parseError: string | null;
    readonly validation: MotifValidation | null;
    readonly errors: readonly string[];
}
/** 一个对话段的归并读数。 */
export interface MotifSegmentReading {
    readonly eventId: string;
    readonly daypartKey: string;
    readonly at: number;
    readonly status: 'merged' | 'created' | 'dropped' | 'pending' | 'alreadyMerged';
    readonly motif: number | null;
    readonly subject: string | null;
    readonly lineId: string | null;
    readonly summary: string | null;
    readonly why: string | null;
    readonly attempts: readonly MotifAttemptReading[];
    readonly lastError: string | null;
}
/** 归并入参。 */
export interface MotifMergeRequest {
    readonly lines?: readonly MotifLine[];
    readonly segments: readonly MotifSegment[];
    readonly now: number;
    readonly askModel: AskMotifModel;
    readonly posOf: PosTable;
    readonly table?: MotifTable;
}
/** 归并结果。 */
export interface MotifMergeResult {
    readonly lines: readonly MotifLine[];
    readonly readings: readonly MotifSegmentReading[];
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
/** 解析：只认一行 JSON 对象（与 v8 同口径，宽容接收端由调用方在外层做）。 */
export declare function parseMotifReply(raw: string): {
    readonly ok: true;
    readonly raw: Record<string, unknown>;
} | {
    readonly ok: false;
    readonly why: string;
};
/** loop：逐段一次请求 → 校验 → 带错误重下（≤2 次）→ 落库／pending。 */
export declare function mergeMotifLines(request: MotifMergeRequest): Promise<MotifMergeResult>;
