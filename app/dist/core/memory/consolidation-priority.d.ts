/** 三个检索优先级（资产 L374–L376 该列字面）。 */
export declare const CONSOLIDATION_PRIORITIES: readonly ["低", "中", "高"];
export type ConsolidationPriority = (typeof CONSOLIDATION_PRIORITIES)[number];
/** 资产 L372 表头原样句（内容锚）。 */
export declare const PRIORITY_TABLE_HEADER = "| \u7EA7\u522B | \u9057\u5FD8\u5EA6\u4E0A\u9650 | \u68C0\u7D22\u4F18\u5148\u7EA7 | \u8BF4\u660E |";
/** 一行：级别 → 检索优先级 ＋ 说明列。 */
export interface LevelPriorityRow {
    readonly level: string;
    readonly priority: string;
    readonly note: string;
}
/** 三级表（次序＝资产 L374–L376 行序）。 */
export declare const LEVEL_PRIORITY_ROWS: readonly LevelPriorityRow[];
/** 取某级别的检索优先级；表外级别（含空串）⇒ 抛错，不补默认值。 */
export declare function priorityOfLevel(level: string): ConsolidationPriority;
/** 逐条违例（不抛，如实列名；空数组＝合规）。 */
export declare function priorityViolations(rows: readonly LevelPriorityRow[]): string[];
/** 违例即抛（不是写入口：不写库、不改条目）。 */
export declare function assertConsolidationPriorities(rows: readonly LevelPriorityRow[]): void;
