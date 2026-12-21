/** 回顾到的一块：标题 ＋ 原文（空原文 ⇒ 这一段不出现）。 */
export interface IdleReviewBlock {
    readonly title: string;
    readonly text: string;
}
/** 回顾结果为空时的那一句（不给占位符「（无）」，直接说清楚：什么都没想起来）。 */
export declare const IDLE_NOTHING_RECALLED = "\uFF08\u8FD9\u6B21\u56DE\u987E\u4EC0\u4E48\u90FD\u6CA1\u60F3\u8D77\u6765\uFF1A\u4E5F\u53EF\u4EE5\u4EC0\u4E48\u90FD\u4E0D\u505A\u3002\uFF09";
/** 材料块的标题（她看到的那一段的开头；不参与判定）。 */
export declare const IDLE_MATERIALS_TITLE = "=== \u4F60\u521A\u624D\u56DE\u987E\u5230\u7684\u4E1C\u897F ===";
/**
 * 拼「已有材料」：回顾块 ＋ 查期待工具声明（＋空态那一句）。
 * @param input.blocks 回顾到的块（顺序＝展示顺序；空文本的块跳过）
 * @param input.expectationDigest 账本摘要一行（可选：例如「悬着 2 条」）；不给就只给工具声明
 */
export declare function idleMaterialsOf(input: {
    readonly blocks?: readonly IdleReviewBlock[];
    readonly expectationDigest?: string | null;
}): string;
/** 账本一条都没悬着／账本缺件时，材料里给她的那一句（与工具回执同一句，不另写一份）。 */
export declare const IDLE_EXPECTATION_NOTHING = "\u8FD8\u6CA1\u6709\u5728\u7B49\u4EC0\u4E48";
