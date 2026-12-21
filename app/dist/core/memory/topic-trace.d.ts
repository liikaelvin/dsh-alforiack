/**
 * core/memory/topic-trace.ts —— 〔H286〕**话题线的遍历**（岔口／汇合之后，一条链能从头走到尾）
 *
 * ## 口径（所有者裁定，H286 简报逐字）
 * 「允许拆分或者合并。但是我们只看后来的，不管从前的。就像是铁轨的岔路口或者合并。
 * 记下合并或者分岔口就行，保证一条链能从头到尾。」「归入话题线不在乎隔了多长时间。唯一的限制是遗忘。」
 *
 * ## 做什么
 * 话题线在 H286 起是一张**有向无环图**：旧线不变，新线带两个指针
 * ```
 * branchFrom: { lineId, afterEntryId }            岔口：这条线从那一条的某一段之后分出来
 * mergeFrom:  [ { lineId, afterEntryId }, … ]     汇合：这条线由 ≥2 条线各自某一段之后汇成（≥2 源）
 * ```
 * `traceLine(lines, lineId)` 从一条线出发：
 * 1. **反向回溯**：沿 `branchFrom`／`mergeFrom` 一路往回，直到没有指针的线（＝起点）；
 * 2. **正向路径**：把回溯到的各段按「先发生的在前」排好，并给出逐段展开的入口；
 * 3. **截断口径**：每段只保留到「被下一跳指到的那一段」为止（含它）——链后面接上的部分不算这一段的；
 * 4. **岔口／汇合点**：逐条列出来源线与 `afterEntryId`。
 *
 * ## 纪律
 * - **只读纯函数**：不读时钟／环境／文件／随机；入参不动，返回冻结新对象。
 * - **悬空指针／成环一律抛**（`[memory] …`）：坏链不许悄悄变成一条短链；写入口的校验
 *   （`topic-agent.ts` ② 与 `normalizeLines`）已先拦一次，本件是第二道。
 * - **时间不进判据**：本件不比较 `at`，也不看「隔了多久」；只按指针走。
 * - `afterEntryId` ＝该段落在那条线上的 entry 的 `eventId`（线的段身份就用对话段号，不另造编号）。
 */
import type { TopicLine } from './topic-agent.js';
/** 链上的一个入口（entry）：它属于哪条线、是哪一段。 */
export interface TopicTraceEntry {
    readonly lineId: string;
    readonly lineName: string;
    readonly entryId: string;
    readonly summary: string;
    /** epoch 毫秒（只作读数，不参与遍历判定）。 */
    readonly at: number;
}
/** 链上的一段（一条线在链里出现的那一截）。 */
export interface TopicTraceSegment {
    readonly lineId: string;
    readonly name: string;
    readonly entries: readonly TopicTraceEntry[];
    /** 这一段被下一跳截断的位置（含这一段；链的末端为 null）。 */
    readonly cutAfterEntryId: string | null;
}
/** 岔口／汇合点：`fromLineId` 的 `afterEntryId` 之后接上 `toLineId`。 */
export interface TopicTraceLink {
    readonly kind: 'branch' | 'merge';
    readonly toLineId: string;
    readonly fromLineId: string;
    readonly afterEntryId: string;
}
/** 一次遍历的完整结果。 */
export interface TopicLineTrace {
    readonly lineId: string;
    readonly name: string;
    /** 起点线的 id（汇合时按来源顺序给多个）。 */
    readonly origins: readonly string[];
    /** 正向路径：起点段 → … → 本条（每条线一段，按发生顺序）。 */
    readonly forwardPath: readonly TopicTraceSegment[];
    /** 反向路径：本条 → … → 起点段（＝`forwardPath` 倒过来，元素同源）。 */
    readonly backwardPath: readonly TopicTraceSegment[];
    /** 岔口／汇合点，按正向顺序。 */
    readonly links: readonly TopicTraceLink[];
    /** 正向逐段展开的入口（一条链从头到尾的顺序）。 */
    readonly steps: readonly TopicTraceEntry[];
    readonly start: TopicTraceEntry;
    readonly end: TopicTraceEntry;
    readonly entryCount: number;
}
/**
 * **遍历一条线**：反向回溯到起点，并给出正向路径。
 *
 * - 入参 `lines` 为话题库（本件只读）；`lineId` 必须存在，否则抛。
 * - 线上必须至少有一段；空线、悬空指针、指针成环一律抛。
 * - 同一条线在路径里出现两次（菱形）按两次算，各自按自己的截断点展开；成环则抛。
 */
export declare function traceLine(lines: readonly TopicLine[], lineId: string): TopicLineTrace;
/** 把一次遍历排成可打印的几行（起点 → 各段 → 目前到哪；岔口／汇合单独标）。 */
export declare function renderLineTrace(trace: TopicLineTrace): string;
