/**
 * core/memory/topic-agent-tidy-parse.ts —— 解析：v19 宽容解析（原样／围栏／嵌入／多行／最小修复）与桩／面 id 归一。
 */
/** 解析模式（读数挂载点；`unparsable` 计入 ⑨ 不过）。 */
export declare const TIDY_PARSE_MODES: readonly ["raw", "fenced", "embedded", "multiline", "repaired", "unparsable"];
export type TidyParseMode = (typeof TIDY_PARSE_MODES)[number];
/** 宽容解析结果。 */
export interface ParsedTidyReply {
    readonly ok: boolean;
    readonly parseMode: TidyParseMode;
    readonly via: 'whole' | 'fenced' | 'embedded' | null;
    readonly repairs: readonly string[];
    readonly value: Record<string, unknown> | null;
    readonly why: string | null;
}
/** 平衡括号扫描：按出现顺序返回所有能解析成对象的 `{…}` 子串（多对象调用方取最后一个）。 */
export declare function tidyJsonObjectsIn(text: string): readonly unknown[];
/**
 * 宽容解析：先按原样／围栏／嵌入找带 `summaries` 的对象；找不到再按序做最小修复重试。
 * 多对象时取**最后一个**带 `summaries` 的；全失败 ⇒ `parseMode:'unparsable'`（调用方记 ⑨ 不过）。
 */
export declare function parseTidyReply(raw: string): ParsedTidyReply;
/** 桩 id 归一（`f1-p1` 也收；认不出回 null）。 */
export declare function normalizeTidyPegId(value: unknown): string | null;
/** 面 id 归一（`f1` 不收；必须是两位）。 */
export declare function normalizeTidyFaceId(value: unknown): string | null;
