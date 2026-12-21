import type { CognitionRetrievalInput, MemoryEntry, MemorySearchOptions, RetrievalHit, RetrievalToolName } from './retrieval-tools.js';
import type { DiaryEntry } from '../types/memory.js';
/** 检索请求的标记（宿主与模型共用的唯一字面量）。 */
export declare const RETRIEVAL_REQUEST_MARK = "\u3014\u68C0\u7D22\u3015";
/** 请求行的形态（写进提示词给她看；改这里就是改协议）。 */
export declare const RETRIEVAL_REQUEST_FORM = "\u3014\u68C0\u7D22\u3015<\u5FC3\u4E91|\u8BA4\u77E5\u5C42|\u65E5\u8BB0>\uFF5C<\u5173\u952E\u8BCD>";
/** 一行样例（提示词里给她一个能照抄的形态）。 */
export declare const RETRIEVAL_REQUEST_SAMPLE = "\u3014\u68C0\u7D22\u3015\u5FC3\u4E91\uFF5C\u5979\u7B2C\u4E00\u6B21\u63D0\u5230\u6D77";
export declare const COMPLETION_RULE_LINE = "\u5141\u8BB8\u903B\u8F91\u6027\u7EC6\u8282\u8865\u5168\uFF0C\u4E0D\u5141\u8BB8\u5BF9\u672A\u77E5\u7684\u4FE1\u606F\u6216\u4E8B\u5B9E\u8FDB\u884C\u7F16\u9020\u3002";
export declare const NO_CONTENT_CODES: readonly ["library-empty", "query-empty", "index-missing", "retrieval-error", "no-hits", "empty-text"];
export type NoContentCode = (typeof NO_CONTENT_CODES)[number];
/** 回执里必须出现的六个字（所有者原话的逐字标记；读数与仪器都核它）。 */
export declare const NO_CONTENT_MARK = "\u6CA1\u6709\u76F8\u5173\u5185\u5BB9";
/** 回执之后的第二句：工具侧没有「降级成猜」这条路。 */
export declare const MISS_NO_GUESS_LINE = "\u68C0\u7D22\u4E0D\u5230\u5C31\u662F\u68C0\u7D22\u4E0D\u5230\uFF1A\u4E0D\u8BB8\u62FF\u731C\u7684\u9876\u4E0A\uFF0C\u4E5F\u4E0D\u8BB8\u8BF4\u6210\u300C\u4E5F\u8BB8\u6211\u8BB0\u5F97\u300D\u3002";
/** 〔R96〕一条「没有内容」的回执（`ok:false` 是形状，不是错误码；模型看到的就是 `text`）。 */
export interface NoContentReceipt {
    readonly ok: false;
    readonly code: NoContentCode;
    /** 哪一种、为什么（人话，带具体数字／原因）。 */
    readonly reason: string;
    /** 她这轮**查过的**检索词（原样；空 ⇒ 回执里点名「（无检索词）」）。 */
    readonly queries: readonly string[];
    /** 进提示词的那段原文（含〔R95〕补全口径＋「没有相关内容（查过：…；原因：…）」＋不许猜）。 */
    readonly text: string;
}
/**
 * 〔R96〕造一条回执（**唯一实现**）：`<〔R95〕补全口径>` ＋ `没有相关内容（查过：…；原因：…）` ＋ `不许猜`。
 * 空串不可能出现：`reason` 空 ⇒ 显式写「（工具未给原因）」；`queries` 空 ⇒ 显式写「（无检索词）」。
 */
export declare function noContentReceipt(input: {
    readonly code: NoContentCode;
    readonly reason: string;
    readonly queries: readonly string[];
}): NoContentReceipt;
/**
 * 未命中回执（〔R93〕的那个口，〔R96〕起＝`noContentReceipt({code:'no-hits'})` 的 `text`）：
 * 〔R95〕那句 ＋「没有相关内容（查过：…；原因：…）」＋ 不许猜。**不许空串、不许「（无）」**。
 */
export declare function missReceipt(queries: readonly string[], reason?: string): string;
/**
 * 命中回执：〔R95〕那句 ＋ 帧的原文（编号＝传入顺序；原文**原样**，不截断、不改写）。
 * 唯一实现——`runRetrievalRound` 与工具回执（`core/tools/recall-tools.ts`）都走这一份口径，禁第二份。
 */
export declare function hitReceipt(hits: readonly {
    readonly id: string;
    readonly text: string;
}[]): string;
/** 一条被解析出来的检索请求。 */
export interface RetrievalRequest {
    readonly tool: RetrievalToolName;
    readonly query: string;
    /** 原始那一行（原样，便于回告与对账）。 */
    readonly raw: string;
}
/** 一行没解析成请求（工具名不认识／缺关键词）：**不丢**，带原因交回调用方。 */
export interface RejectedRequest {
    readonly raw: string;
    readonly reason: string;
}
/** ② 她检索来的一条（进材料的只有 `id`／`text`；`tool`／`query` 只用于读数）。 */
export interface RetrievedItem {
    readonly id: string;
    readonly text: string;
    readonly tool: RetrievalToolName;
    readonly query: string;
}
/** 一次「查了但没有」的如实登记（工具／关键词／原因／**哪一类**〔R96〕）。 */
export interface EmptyRetrieval {
    readonly tool: RetrievalToolName;
    readonly query: string;
    readonly reason: string;
    /** 〔R96〕六种「没有内容」里的哪一种（`retrieval-tools.ts` 判，本件只搬）。 */
    readonly code: NoContentCode;
    /** 〔R96〕这条的回执原文（`noContentReceipt(...).text`；非空串）。 */
    readonly text: string;
}
/** ② 块：她检索来的（有命中才进材料；空则 `items: []` ＋ `text` 如实写空）。 */
export interface RetrievedBlock {
    readonly items: readonly RetrievedItem[];
    /** 可读正文（一行一个请求 ⇒ 命中逐条；空的请求写〔R96〕回执「没有相关内容（查过：…；原因：…）」）。 */
    readonly text: string;
    /** 空结果的如实登记——**属 ③**，不写进材料。 */
    readonly empties: readonly EmptyRetrieval[];
    /** 〔R96〕整块没有任何可用命中时的**完整回执**（`items` 非空 ⇒ `null`；模型看到的＝它的 `text`）。 */
    readonly receipt: NoContentReceipt | null;
}
/** ③ 一条工具产物（原始返回形状；不进材料、不进记忆）。 */
export interface ToolProduct {
    readonly tool: RetrievalToolName;
    readonly query: string;
    readonly hits: readonly RetrievalHit[];
    readonly empty: boolean;
    readonly emptyReason: string | null;
}
/** 一次检索回合的产物。 */
export interface RetrievalRoundResult {
    readonly requests: readonly RetrievalRequest[];
    readonly rejected: readonly RejectedRequest[];
    /** 真正调了几次工具（＝本回合的检索次数；**没有上限**）。 */
    readonly calls: number;
    readonly block: RetrievedBlock;
    readonly toolProducts: readonly ToolProduct[];
}
/** 三份注入的数据源（工具自己**不读盘**）。 */
export interface RetrievalSources {
    readonly memories: readonly MemoryEntry[];
    readonly memoryOptions?: MemorySearchOptions;
    readonly cognition: CognitionRetrievalInput;
    readonly diary: readonly DiaryEntry[];
    readonly sealedDates?: readonly string[];
}
/** 工具名的中文↔机读名归一（两张表都认；不认识的返回 `null`，由调用方记被拒）。 */
export declare function toolNameOf(label: string): RetrievalToolName | null;
/**
 * 提示词里的**工具声明**（三个工具的名字／入参／返回形＋「次数你自己定」）。
 * 这是宿主侧协议的唯一出处：提示词与仪器都读这一份，禁两处各写一遍。
 */
export declare function retrievalToolsDeclaration(): string;
/**
 * 从模型输出里解析检索请求：**按出现顺序**、**不设条数上限**、**不丢行**（解析失败的进 `rejected`）。
 * 只认以 `〔检索〕` 开头的行（允许行首空白）；其余行一律不算请求。
 */
export declare function parseRetrievalRequests(modelText: string): {
    requests: readonly RetrievalRequest[];
    rejected: readonly RejectedRequest[];
};
/** 〔R96〕这一轮**一条请求都没解析出来**时的正文（不是空串：空串＝静默）。 */
export declare const NO_REQUEST_LINE = "\uFF08\u8FD9\u4E00\u8F6E\u6CA1\u6709\u68C0\u7D22\u8BF7\u6C42\uFF1A\u6CA1\u6709\u67E5\u4EFB\u4F55\u4E1C\u897F\uFF09";
/**
 * 跑一次检索回合：解析 → 逐条调工具 → 组 ② 块 ＋ ③ 产物账。
 * **不调用模型**（模型文本由调用方给）：两轮模型调用的编排归入口（D-2）。
 *
 * 〔R96〕规则：**空结果不留空串**——每条「没有内容」都写 `noContentReceipt` 的原文（带 code）；
 * 且 `block.receipt` 在整块 0 命中时给出完整回执（`items` 非空 ⇒ `null`）。
 */
export declare function runRetrievalRound(modelText: string, sources: RetrievalSources): RetrievalRoundResult;
