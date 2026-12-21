import type { RecallInput, RecallOptions } from './memory/recall.js';
import type { NoContentCode } from './retrieval-round.js';
import type { CognitionState } from './cognition/index.js';
import type { CognitionReadView, CognitionSideState } from './cognition/work-notes.js';
import type { MemoryReadView } from '../types/cognition.js';
import type { DiaryEntry } from '../types/memory.js';
/** 三个工具的机读名（＝宿主协议里的工具标识；中文名见 `TOOL_LABELS`）。 */
export type RetrievalToolName = 'memory' | 'cognition' | 'diary';
/** 工具的中文名（提示词里给她看的名字；与 `spec-context-retrieval.md` §4 表逐字一致）。 */
export declare const TOOL_LABELS: Readonly<Record<RetrievalToolName, string>>;
/** 一条检索命中：`id`＋原文（原样搬入，不改写、不摘要）＋元数据（各工具自填，不含内容副本）。 */
export interface RetrievalHit {
    readonly id: string;
    readonly text: string;
    readonly meta: Readonly<Record<string, string | number | boolean | null>>;
}
/** 统一返回形（三工具同一形状）。 */
export interface RetrievalResult {
    readonly tool: RetrievalToolName;
    readonly query: string;
    readonly hits: readonly RetrievalHit[];
    readonly empty: boolean;
    /** 空的原因（非空串）；有命中时 `null`。 */
    readonly emptyReason: string | null;
    /**
     * 〔R96〕空结果的**类别**（六种之五；`empty === false` ⇒ `null`）：
     * `query-empty`／`library-empty`／`index-missing`／`retrieval-error`／`no-hits`／`empty-text`。
     * 有它，回执才能说清「查过什么、为什么没有内容」，而不是一句含糊的「没查到」。
     */
    readonly code: NoContentCode | null;
}
/** 心云的一条：检索要读的格（`RecallInput`）＋原文（`text`）。 */
export interface MemoryEntry extends RecallInput {
    readonly text: string;
}
/** 认知层检索入参：状态可缺（未注入＝没有，不是「空认知」）；`view` 给了才能读穿交集的字。 */
export interface CognitionRetrievalInput {
    readonly state: CognitionState | null;
    readonly view?: MemoryReadView;
}
/** 心云检索的选项：`now`／`mood`／`table` 原样转给 `rankMemories`（本件不造默认值）。 */
export type MemorySearchOptions = RecallOptions;
/** 〔R96〕异常归类：词元索引／词根表／内容词表读不到 ⇒ `index-missing`；其余（打分／超时／其它）⇒ `retrieval-error`。 */
export declare function errorCodeOf(error: unknown): NoContentCode;
/** 异常的原文（回执里点名，不吞）。 */
export declare function errorTextOf(error: unknown): string;
/**
 * **心云**：记忆细节／涌现／概念点。
 * 打分与名次全部由 `rankMemories` 给（六路配分、名次≤5、**不设门槛与条数上限**）；本件只做三件事：
 * ① 只留 `matched` 非空的命中（关键词真命中了才返回——否则「任何词都返回整库」＝主动上浮）；
 * ② 把命中 id 换回条目原文（`RecallHit` 只有 id，没有正文——与 `reply.ts` 的 s9 取法同源）；
 * ③ 〔R96〕**空结果一律带类别**：空词／全停用词 ⇒ `query-empty`；库空 ⇒ `library-empty`；
 *    词元索引读不到 ⇒ `index-missing`；打分抛 ⇒ `retrieval-error`；0 命中 ⇒ `no-hits`；
 *    命中但正文是空串 ⇒ `empty-text`（**不当命中**）。
 */
export declare function searchMemory(keyword: string, entries: readonly MemoryEntry[], options?: MemorySearchOptions): RetrievalResult;
/**
 * **认知层**：自我认知、对外评价、她的当前看法。
 * - 独有陈述（`statements`）按「折叠子串」命中，原文原样返回；
 * - 「当前引用」（`current`：槽位 → 交集条目）只有在**给了 `view`** 时才读穿取字
 *   （`cognition/index.ts:resolveCurrent`，内容归记忆管）；没给 `view` ⇒ 该槽位不进命中，并进原因说明；
 * - `state === null`（未注入）⇒ 如实返空并点名「无持久化」——**不写「无认知」冒充**。
 */
export declare function searchCognition(keyword: string, input: CognitionRetrievalInput): RetrievalResult;
/**
 * 〔R59〕**「查认知层」的整份返回**（`team/spec-her-tools.md:34-41` 的返回形状，逐键）：
 * `{self, aboutHim, work:[{taskId,outcome,steps:[{i,did,result}]}], notes:[{id,at,text,pinned}], worldNudge?}`。
 *
 * 与 `searchCognition`（关键词检索、返回 `hits`）**不是同一条路**：
 * - 前者是「她调工具读一遍认知层」的**整份**读（规格 §二 的入参 `part?`：self／about-him／work／notes／全部）；
 * - 后者是「拿关键词在心云／认知／日记里搜」的检索口（`spec-context-retrieval.md` §4），保持原样未动。
 *
 * 口径：
 * - `work`／`notes` 从 core 纯函数件现读（`core/cognition/work-notes.ts`）：**过期窗口在这一步消失**，
 *   便签**不过期**；便签满 20 ⇒ `worldNudge` 出现一句（世界提醒**另列**，不混进她自己的话）；
 * - `self`／`aboutHim` **由调用方点名是哪条陈述**（本件不认识「哪条是自我」——那属 `statements` 的读侧）；
 *   没点名 ⇒ `null`（不拿第一条顶、不编一句）；
 * - `side` 未注入 ⇒ 两块为空数组（还没开过窗／还没贴过便签，**不是**「读不到」）；
 * - **不碰心云**：本函数的入参里没有任何记忆写入口，返回里也没有心云内容（结构上做不到）。
 */
/** 〔R69〕`part` 的取值（`self`／`about-him`／`notes`）。〔DECISIONS #81〕工作块摘出 ⇒ `work`（工作窗口）已删。 */
export declare const COGNITION_PARTS: readonly ["self", "about-him", "notes"];
export type CognitionPart = (typeof COGNITION_PARTS)[number];
/** 〔R69〕`part` 取值校验：不认识 ⇒ 抛并点名（不静默当「全部」）。 */
export declare function cognitionPartOf(value: unknown): CognitionPart | null;
/**
 * 〔R69〕**按 `part` 只取一块**：给了 `part` ⇒ 返回 `{<part>}`（`notes` 另带 `worldNudge`，若世界有提醒）；
 * 不给 ⇒ 整份（与改前逐字同形）。**不是**把整份截断成一块再悄悄放宽判据。
 */
export declare function partOfCognitionView(view: CognitionReadView, part: CognitionPart): Partial<CognitionReadView>;
export declare function readCognitionLayer(input: {
    readonly side?: CognitionSideState | null;
    readonly now: number;
    readonly self?: string | null;
    readonly aboutHim?: string | null;
}): CognitionReadView;
/**
 * 〔R69〕**按 `part` 只取一块**（`spec-her-tools.md:34` 的 `part?` 入参）：
 * `self`／`about-him`／`work`／`notes` 各只回自己那一格（`notes` 另带 `worldNudge`，世界提醒不混进她的话）。
 * 不给 `part` ⇒ 整份走 `readCognitionLayer`（调用方自己选，不在这里兜默认）。
 */
export declare function readCognitionPart(input: {
    readonly side?: CognitionSideState | null;
    readonly now: number;
    readonly self?: string | null;
    readonly aboutHim?: string | null;
}, part: CognitionPart): Partial<CognitionReadView>;
/**
 * **日记**：她写下的过去。
 * - 先过 `diary/library.ts:searchableEntries`：**封存日不返回**（`DiarySealVerdict` 的既有口径）；
 * - 命中按日期原序返回，`id` ＝日期（日记的主键就是日期，见 `types/memory.ts:DiaryEntry.date`）；
 * - 没有既有打分器 ⇒ 与认知层同一条「折叠子串」判据（不设分数、不设条数上限）；
 * - `private` 标记是「**是否愿意被 用户 看到**」（`diary/library.ts:203`）⇒ 这是她自己的检索，
 *   本件**不**据此扣正文，但把 `private`／`struck` 原样写进 `meta` 供调用方自己决定。
 */
export declare function searchDiary(keyword: string, library: readonly DiaryEntry[], sealedDates?: readonly string[]): RetrievalResult;
/**
 * **按时间翻记忆**（时间索引）：给一句人话时间（「11月26日」「11月26日·下午」「11月24日到11月26日」），
 * 返回落在那个区间里的条目（**按时刻升序**，原文原样）。
 *
 * - 解析归 `core/memory/time-query.ts`（唯一实现：七段表、逻辑日 05:00、最大一周）；
 * - 认不出／超一周 ⇒ **明说原因**（回执，不静默截断）；
 * - 区间里一条都没有 ⇒ `no-hits`（「那段时间什么也没留下」——与提示词里的「想不起来了」是同一件事）。
 */
export declare function searchMemoryByTime(when: string, entries: readonly MemoryEntry[], options: {
    readonly now: number;
    readonly maxHits?: number;
}): RetrievalResult;
/** 命中一条的可读行：「<日期/id> <首 40 字>」（**只给她看的读法**，不改原文、不摘要原文）。 */
export declare function hitLine(hit: RetrievalHit): string;
