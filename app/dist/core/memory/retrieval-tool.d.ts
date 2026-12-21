import type { RecallLevel } from './recall.js';
import type { SynonymTable } from './token-index.js';
import type { LibraryEntryView } from './inject.js';
/** 本件读的记忆条目形状（＝`memory.json` 的 `entries[]`；与读侧总装 `inject.ts:LibraryEntryView` 同一形状，不另立第二份）。 */
export type MemoryRecord = LibraryEntryView;
/**
 * 检索范围（可选）：只查某些类型。`kinds` 缺 ⇒ 全类型。
 * `tier` 不开放：检索池按 M-10 恒为**未归档长期记忆**（信条不进池），本件不放宽。
 */
export interface RecallScope {
    readonly kinds?: readonly string[];
}
/** 检索上限（可选）。缺省全部取既有已定值：名次 ≤`RECALL_TOP_K`（5，M-10）；**没有条数上限**（M-10）。 */
export interface RecallLimits {
    /** 名次上限（M-10「按名次取名次 ≤5」）；**不是条数上限**——并列同名次者可多于它。 */
    readonly maxRank?: number;
    /** 查询心情（六路里「心情一致」那一路；缺 ⇒ 该路缺席，不顶 0）。 */
    readonly mood?: readonly string[];
    /** 词根表（缺 ⇒ 由 `recall.ts` 读盘一次，同既有缺省）。 */
    readonly table?: SynonymTable;
}
/** 检索入参。 */
export interface RecallToolInput {
    /** 模型自己写的检索词。 */
    readonly query: string;
    readonly scope?: RecallScope;
    /** 当前 unix 秒（清晰／时间两路要用；缺 ⇒ 那两路缺席，不拿 0 顶）。 */
    readonly now: number;
    /** 记忆库条目（调用方注入；本件不读盘）。 */
    readonly store: readonly MemoryRecord[];
    readonly limits?: RecallLimits;
    /** 谁问的（轨迹用；缺省 `'model'`＝模型自己发起的检索，见 `spec-xinyun-tool.md` §三）。 */
    readonly askedBy?: string;
}
/** 「为什么被检索到」：名次／分数／命中层级／命中的词元／六路读数／降级点名——全部来自 `rankMemories`，不另编理由。 */
export interface WhyRetrieved {
    readonly rank: number;
    readonly score: number;
    readonly level: RecallLevel | null;
    readonly matched: readonly string[];
    readonly parts: Readonly<Record<string, number | null>>;
    readonly degraded: readonly string[];
}
/** 一条命中：只给事实（`spec-xinyun-tool.md` §二③「心云不解释语义」）。 */
export interface RecallHitFact {
    readonly memoryId: string;
    /** 事件（原样原文，不改写、不摘要）。 */
    readonly event: string;
    /** 当时的情绪词（条目自己的 `feeling`；缺 ⇒ `null`，不代拟）。 */
    readonly emotionWords: readonly string[] | null;
    /** 强度档（见文件头「强度档的现状」；缺 ⇒ `null`，不补默认值）。 */
    readonly strengthTier: number | null;
    /** 多久以前（秒；`now` 与条目时刻缺一则 `null`）。 */
    readonly agoSeconds: number | null;
    readonly whyRetrieved: WhyRetrieved;
}
/** 一次检索的轨迹（`spec-xinyun-tool.md` §三「每次检索落一条轨迹：谁问的、问了什么、给了什么」）。 */
export interface RecallTrail {
    readonly askedBy: string;
    readonly query: string;
    readonly scope: RecallScope | null;
    readonly now: number;
    /** 候选池条数（＝未归档长期记忆；过滤 scope 之后）。 */
    readonly candidates: number;
    readonly hits: number;
    /** 0 命中的原因（有命中时 `null`）；**不推荐相近项**。 */
    readonly emptyReason: string | null;
}
export interface RecallToolResult {
    readonly hits: readonly RecallHitFact[];
    readonly trail: RecallTrail;
}
/**
 * **出口一：检索**。`query` → 名次结果 → 命中事实列表 ＋ 一条轨迹。
 * 检索不到 ⇒ `hits: []`（不编、不推荐相近的）。
 */
export declare function recallAsTool(input: RecallToolInput): RecallToolResult;
