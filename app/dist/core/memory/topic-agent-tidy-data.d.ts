/**
 * core/memory/topic-agent-tidy-data.ts —— 取料＋提示词：v19 整理链的数据件（桩表／提示词／句群参数）读取与提示词拼装。
 */
import { type ClauseGroup, type ClauseSplitParams } from './segment-clauses.js';
/**
 * 〔memory-v2·R3〕**整理链的提示词数据件（单一事实源）**：v22。
 *
 * v22 ＝ v19 正文 ＋ 开头一段**覆盖**：「第一条不再写摘要，`summary` 一律输出空串」。
 * 这是所有者 2026-12-01 的裁定（「摘要不要了」）落在提示词层；
 * **v19 文件保留不动**（回退只需把这一行改回 v19 的路径）。
 * 常量名沿用 `TIDY_V19_PROMPT_PATH` 不改：还有旧调用点按这个名字取（改名＝多一轮无谓改动）。
 */
export declare const TIDY_V19_PROMPT_PATH = "prompts/topic-merge.v22.md";
/** v22 是从 v19 派生的：v19 **已移入归档**（`prompts/archive/`），本常量只作读数／回退时的指路。 */
export declare const TIDY_PREVIOUS_PROMPT_PATH = "prompts/archive/topic-merge.v19.md";
/** v19 提示词正文所在小节（该小节下第一个围栏块＝正文，逐字取用）。 */
export declare const TIDY_V19_PROMPT_SECTION = "## \u63D0\u793A\u8BCD\u6B63\u6587";
/** 桩表数据件（15 面 × 45 桩，motifs/v3）。 */
export declare const TIDY_V19_PEG_TABLE_PATH = "app/data/motifs.json";
/** 落库形状的事实源（桩结点 ＋ 未成条池）。 */
export declare const TIDY_V19_STORE_SCHEMA_PATH = "app/data/topic-store-schema.json";
/** 提示词版本（读数挂载点）。 */
export declare const TIDY_V19_PROMPT_VERSION = "v19";
/** 摘要字数上限（与提示词 v21 同值；H309 所有者裁定 25 → 30）。 */
export declare const TIDY_V19_SUMMARY_MAX_CHARS = 30;
/** 总尝试次数：首次 ＋ 重试 ≤3 次（H309 硬上限；`app/data/tidy-vote.json:params.retriesPerRun`）。 */
export declare const TIDY_V19_MAX_ATTEMPTS = 4;
/**
 * 触发「该跑重试」的条目级闸门（H309：②⑦⑧；H310：**追加 ⑤**——面填了、桩留空／面桩不同面是形状错，
 * 带具体错误重下，模型能改对；⑨ 是整跑解析，解析不出时本来就重试）。
 * 其余闸门（③④⑥）不触发重试：句子序号越界／桩不存在／ties 越界属不可由重下修好的同类问题。
 */
export declare const TIDY_V19_RETRY_GATES: readonly ["②", "⑤", "⑦", "⑧"];
/** 温度（简报口径：0）。 */
export declare const TIDY_V19_TEMPERATURE = 0;
/** max_tokens（简报口径：16000）。 */
export declare const TIDY_V19_MAX_TOKENS = 16000;
/** 思考强度（简报口径：low；请求参数原样交给调用方）。 */
export declare const TIDY_V19_THINKING_PARAMS: Readonly<{
    reasoning_effort: "low";
}>;
/**
 * 〔H310·ddl〕未成条池的遗忘 DDL：1 小时（与 `app/data/tidy-vote.json:params.unpeggedTtlMs` 同值）。
 * **删除已实现**：`unpegged-expiry.ts:expireUnpegged`，接线在 `daypart-close-tidy.ts:tidyDaypartSegments` 开头。
 */
export declare const TIDY_V19_UNPEGGED_TTL_MS: number;
/**
 * @deprecated〔H330〕机械句群参数件：**产品链已不读它**（「群」不再是闸门，见 `segment-clauses.ts` 文件头）。
 * 常量留着只为旧读数脚本／显式注入路径（`loadClauseSplitParams`）不断链。
 */
export declare const TIDY_CLAUSE_PARAMS_PATH = "app/data/clause-split.json";
/**
 * @deprecated〔H330〕「条数＝群数」闸门已删除：摘要条数不设上下限、不要求覆盖、允许重叠。
 * 常量只作历史指针（报告里引用 H322 的那道闸门时用它）。
 */
export declare const TIDY_V19_COUNT_GATE = "\u2469";
/** 一个桩：id（F01-P1）＋肯定式定义（topic）＋所属面。 */
export interface TidyPeg {
    readonly id: string;
    readonly topic: string;
    readonly faceId: string;
    readonly faceName: string;
    readonly poles: readonly [string, string];
}
/** 一个生活面：id ＋ 名字 ＋ 两端 ＋ 面下的桩。 */
export interface TidyFace {
    readonly id: string;
    readonly name: string;
    readonly poles: readonly [string, string];
    readonly pegs: readonly TidyPeg[];
}
/** 桩表（运行时读法）。 */
export interface TidyPegTable {
    readonly file: string;
    readonly version: string;
    readonly faces: readonly TidyFace[];
    readonly pegs: readonly TidyPeg[];
    readonly byId: ReadonlyMap<string, TidyPeg>;
    readonly faceById: ReadonlyMap<string, TidyFace>;
}
/**
 * 桩表解析（**纯函数**：只吃已读出的 JSON 值，不碰盘）。形状不认识就抛，不猜：
 * 15 面／45 桩、每面两端、桩必须有非空 `topic`（v3 起桩不写成问句，带 `question` 即抛）。
 */
export declare function parseTidyPegTable(raw: unknown, file?: string): TidyPegTable;
/** 读桩表（**取料口，不在核心路径上**）：首次读盘后按进程缓存；桩表是数据件，不是热配置。 */
export declare function loadTidyPegTable(file?: string): TidyPegTable;
/** 从 markdown 取指定小节下的第一个围栏块正文（缺小节／空正文一律抛）。 */
export declare function extractTidyPromptBody(markdown: string, heading?: string): string;
/** 读 v19 提示词正文（**取料口，不在核心路径上**）：首次读盘后按进程缓存。 */
export declare function loadTidyPromptBody(file?: string): {
    readonly file: string;
    readonly body: string;
};
/**
 * 〔H322〕**读机械句群参数**（取料口，不在纯函数路径上）：与 H305 同一份 `app/data/clause-split.json`。
 * 首次读盘后按进程缓存；参数件形状不认识一律抛（`parseClauseSplitParams` 不兜底、不补默认）。
 *
 * 为什么要在这个位置读：条数守卫的**分母**（句群数）必须和 H305 的读数同源——两处读同一个参数件、
 * 同一支 `splitClauses()`，群数才有可比性（H321 的 18 vs H305 的 12 就是因为产品链根本没读它）。
 */
export declare function loadClauseSplitParams(file?: string): ClauseSplitParams;
/** 讲话人标签（与产品同口径：her→我／user→他）。 */ export declare function tidySpeakerLabel(speaker: unknown): string;
/** 句子序号压缩：[3,4,5,7] → 「3–5, 7」（读数用）。 */
export declare function tidyCompressSeqs(seqs: readonly number[]): string;
/** 面表注入行：面 id ＋ 面名 ＋ 两端；面下列这个面的桩（id ＋ 定义句）。15 面 45 桩全列。 */
export declare function tidyFaceTableLines(table: TidyPegTable): readonly string[];
/** 一句（与 `EventSentence` 同形；`speaker` 只用于渲染「我／他」；`t` 原样透传，只进原始记录，不参与校验）。 */
export interface TidySentence {
    readonly speaker?: string;
    readonly text: string;
    /** 这句的时间（epoch 秒）；缺省＝没有时间信息。 */
    readonly t?: number;
}
/** 拼一次请求的提示词入参。 */
export interface TidyPromptRequest {
    /** v19 规则正文（逐字；来自 `prompts/topic-merge.v19.md`）。 */
    readonly body: string;
    readonly segmentId: string;
    /** 来源标签（如 `[2026-06-26 睡前]`）；只作读。 */
    readonly label?: string;
    readonly daypartKey?: string;
    readonly sentences: readonly TidySentence[];
    readonly table: TidyPegTable;
    /** 上一次不通过的具体错误（带错误重下；空数组＝首次）。 */
    readonly retryErrors?: readonly string[];
    /**
     * @deprecated〔H330〕句群不再是闸门：产品链（`daypart-close-tidy.ts`）**不再注入**它，
     * 提示词里也就没有【丙】（模型自己决定摘要引哪几句、可漏可重叠）。字段只为旧调用点不断链。
     */
    readonly clauseGroups?: readonly ClauseGroup[];
}
/**
 * 云端提示词 ＝ v19 规则正文（逐字）＋【甲】面表（15 面 × 两端，面下列桩）＋【乙】本段句子（序号＋讲话人＋原文）
 * ＋〔H330 起缺省无〕【丙】句群：只在调用方**显式**注入 `clauseGroups` 时才有（旧口径；产品链不传）。
 */
export declare function buildTidyPrompt(request: TidyPromptRequest): string;
