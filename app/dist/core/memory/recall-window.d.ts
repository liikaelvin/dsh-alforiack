/**
 * core/memory/recall-window.ts —— 〔memory-v2 覆盖版·R9-part1／R13／§4 读取〕
 * **按块开窗（纯函数，零 I/O）**
 *
 * ## 它是什么
 * 所有者定稿（`docs/memory-v2.md`）：
 * - §三：「分类词＝**检索入口**，不是内容摘要」——她看到块头（`2026-11-29 睡前 ｜ 时段 · 12 条`），
 *   想知道「聊了什么」就**按块展开**；
 * - §4「读取：同一时间段只读最粗一级区块；要细节时按 `mergedFrom` 下钻」；
 * - §7「回忆：`recall-window` 增涌现入口；`recall-hits` 只记次数」；
 * - R13「回忆只连线：不增加分数（旧「被想起加分」作废）；命中次数仍记」。
 *
 * ## 本轮改了什么（T4）
 * 1. **条目从索引读**（§1「挂桩、情绪、主动标记、回忆次数、链引用都放索引，按 `ref` 指回区块」）：
 *    块（v8，`blockchain.ts`）只给 `ref/at/text/tokens`；`peg`／`emotion`／`marks`／`recallCount`
 *    一律走 `index-store.ts:indexEntryOf(index, ref)`。索引不给 ⇒ 空值（未挂桩／0 次），**不编**；
 * 2. **去掉 `recall-bonus` 影响**（R13）：有效分不再叠「被想起加分」；`bonus`／`hitCounts` 两个入参
 *    留在类型里**只为过渡期调用点能编译**，**传了也不影响任何分数**（自检里有一条断言钉住这件事）；
 * 3. **读取只取最粗一级**（§4）：候选块＝范围**落在这个时段键里**的块（`blockWithinSegOf`），
 *    再挑其中最粗的一级（年→月→周→天→时段；日键请求而只有时段块 ⇒ 当日各时段都算）；
 * 4. 旧「话题库＋rawRecords」读法（v7）保留为**过渡路径**（`store`），仅在没给 `chain` 时使用；
 *    v7 数据按 §二「旧数据作废」不读不迁移——这条路径是给还没接完线的调用点过渡，T5 接线后删。
 *
 * ## 纪律
 * - **不造值**：原文取不到就记 gap 并跳过，不编句子；分没有就是 `null`；次数来自索引，没有就 0；
 * - **不读盘、不读钟**：块／索引／时刻都由调用方给；
 * - **块键口径同一份**：时段键走 `core/subconscious/daypart.ts:daypartKeyOf`。
 */
import { type MemoryBlock, type MemoryBlockLevel } from './blockchain.js';
import { type MemoryIndex, type MemoryIndexMark } from './index-store.js';
/** §七-2：每块进检索展开上限（条数与词元字数，两个都算硬预算）。 */
export declare const RECALL_WINDOW_MAX_ENTRIES = 12;
export declare const RECALL_WINDOW_MAX_CHARS = 120;
/** 块内一条（指向原句的引用 ＋ 索引里的可变数据 ＋ 原文）。 */
export interface RecallWindowEntry {
    /** 引用键：v8＝块条目的 `ref`（`raw#<seg>#<序号>`）；v7 过渡＝`<segmentId>#<句序号>`。 */
    readonly ref: string;
    /** 挂的桩（R3：从**索引**读；`''` ＝ 未挂桩）。 */
    readonly peg: string;
    /** 排序用的分（v8＝索引里的情绪权重；v7 过渡＝块里的 base 分）。没有 ⇒ `null`（**不造**）。 */
    readonly score: number | null;
    /** 落桩时的 base 分（v7 过渡口径；v8 恒为 `null`——v8 块里没有分）。 */
    readonly baseScore?: number | null;
    /** 这条被想起过几次（R13：索引 `recallCount`；没给索引 ⇒ 0）。 */
    readonly recallHits?: number;
    readonly segmentId: string;
    readonly sentenceIdx: number;
    /** 原句正文（v8＝块条目原文去掉行类型标签；v7＝`rawRecords` 原句）。 */
    readonly text: string;
    /** 说话人／行类型（`user`／`her`／`analysis`／`recall`／`work`；v7＝`rawRecords` 的 speaker）。 */
    readonly speaker: string;
    /** 块里的整行原文（含行类型标签；v8 才有，v7 过渡为 `''`）。 */
    readonly lineText?: string;
    /** R12 情绪权重（索引值；没给索引 ⇒ 0）。 */
    readonly emotion?: number;
    /** R11 主动标记（索引值）。 */
    readonly marks?: readonly MemoryIndexMark[];
    /** 是不是挂了桩（索引 `pegs` 非空）。 */
    readonly pegged?: boolean;
}
/** 一次按块开窗的读数。 */
export interface RecallWindowReading {
    /** 被展开的块键（`YYYY-MM-DD#时段名`，或粗块的日期键）。 */
    readonly seg: string;
    /** 库里有没有这个块（没有 ⇒ `entries: []` ＋ `gaps` 点名，**不编**）。 */
    readonly found: boolean;
    /** 实际读的那个块（v8：`{id,level,seg}`；v7 过渡：`null`）。 */
    readonly block: {
        readonly id: string;
        readonly level: MemoryBlockLevel;
        readonly seg: string;
    } | null;
    readonly entries: readonly RecallWindowEntry[];
    /** 交出去的词元字数（与预算同一单位：`text.length` 之和）。 */
    readonly chars: number;
    /** 排序依据：`score`（有分）／`time`（没有分，按时间新→旧）。 */
    readonly orderedBy: 'score' | 'time';
    /** 分的出处：`index-emotion`（v8：R12 情绪权重）／`block-score`（v7 过渡）／`none`。 */
    readonly scoreSource: 'index-emotion' | 'block-score' | 'none';
    /** 读法：`blocks`（v8 块链）／`store`（v7 过渡）。 */
    readonly source: 'blocks' | 'store';
    /** 被预算裁掉的条数（**如实报**，不静默丢）。 */
    readonly droppedByBudget: number;
    /** 缺口（读不到的原因；全绿 ⇒ 空数组）。 */
    readonly gaps: readonly string[];
}
/** v7 过渡读法的结构入参（只读用得上的几格；T5 接线后本条删除）。 */
export interface RecallWindowStore {
    readonly pegs: readonly {
        readonly peg: string;
        readonly entries: readonly RecallWindowRawEntry[];
    }[];
    readonly unpegged: {
        readonly items: readonly RecallWindowRawEntry[];
    };
    readonly tooGenericPool?: {
        readonly items: readonly RecallWindowRawEntry[];
    };
    readonly rawRecords?: readonly {
        readonly segmentId: string;
        readonly sentences: readonly RecallWindowSentence[];
    }[];
}
/** v7 过渡：库里的条目。 */
export interface RecallWindowRawEntry {
    readonly segmentId: string;
    readonly sentences: readonly number[];
    readonly at: number;
    readonly score?: number;
}
/** v7 过渡：原始记录里的一句。 */
export interface RecallWindowSentence {
    readonly idx: number;
    readonly speaker: string;
    readonly text: string;
    readonly t?: number | null;
}
/** 入参。 */
export interface RecallWindowInput {
    /** v8 块链（给了 ⇒ 走 v8 读法：块给原文，索引给可变数据）。 */
    readonly chain?: readonly MemoryBlock[];
    /** 可变索引（挂桩／情绪／标记／次数）；省略 ⇒ 空索引（不编）。 */
    readonly index?: MemoryIndex;
    /** v7 过渡读法（只在没给 `chain` 时用）。 */
    readonly store?: RecallWindowStore;
    readonly seg: string;
    readonly maxEntries?: number;
    readonly maxChars?: number;
    /** UTC 偏移（时段键用；缺省与 `daypartKeyOf` 同）。 */
    readonly utcOffsetHours?: number;
    /**
     * 〔**已作废**·R13〕旧「命中算一次被想起加分」的口径。
     * 留着只为过渡期调用点（`ui-api.ts`）能编译；**传了也不影响任何分数**（自检 T4 钉住）。
     */
    readonly bonus?: {
        readonly perHit: number;
        readonly cap: number;
    };
    /**
     * 〔**已作废**·R13〕旧命中计数表。命中次数改从索引 `recallCount` 读；本入参**不参与任何计算**。
     */
    readonly hitCounts?: Readonly<Record<string, number>>;
}
/**
 * 〔memory-v2·R9-part2〕**一句话是不是块键**（`2026-11-29#睡前`／`2026-11-29`）。
 *
 * 检索往返要用它分流：她按块翻的时候，`queries` 里的那一条就是块键原文
 * （§三「分类词＝检索入口」——块头行怎么写，她就怎么翻）。
 */
export declare function isBlockKeyOf(text: string): boolean;
/**
 * **块的范围是否完全落在这个时段键里**（§4 读取口径：同一时间段只取最粗一级）。
 * - 目标带时段名（`2026-11-29#睡前`）：只有 `level=时段` 且 `seg` 逐字相同的那块落得进去；
 * - 目标是日键（`2026-11-29`）：`level=时段`（当日某个时段）或 `level=天` 且日键相同的块；
 * - 周／月／年 块覆盖面比一个「时段／日」请求更宽 ⇒ 不算落得进去（要它们就直接用它的键去读）。
 */
export declare function blockWithinSegOf(block: Pick<MemoryBlock, 'level' | 'seg'>, seg: string): boolean;
/**
 * **按块开窗**：把「这个时间段里有哪些条目、原句是什么」取出来，按预算裁到 §七-2 的上限。
 *
 * 给了 `chain` ⇒ v8 读法（块给原文，索引给挂桩／情绪／标记／次数；只读覆盖该段的最粗一级块）；
 * 没给 `chain` ⇒ v7 过渡读法（旧话题库＋`rawRecords`，T5 接线后删）。
 * 两种读法**都不再加「被想起加分」**（R13）。
 */
export declare function recallWindowOf(input: RecallWindowInput): RecallWindowReading;
/** 把一次开窗排成给提示词用的几行（§10.9「细节靠回忆」；不造句子，只摆原文。）。 */
export declare function recallWindowLinesOf(reading: RecallWindowReading): readonly string[];
