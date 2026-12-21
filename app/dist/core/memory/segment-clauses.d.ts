/**
 * @deprecated〔H330〕**本件已退出产品链**：所有者裁定「我们给出来的应该是一堆没分类的原始记录。而且不要求
 * 摘要覆盖全部细节」⇒「群」不再是闸门。`daypart-close-tidy.ts` 不再调用 `splitClauses()` 作前置、
 * 不再校验「摘要条数＝群数」、不再压群数上限；`topic-agent.ts:validateTidySummaries` 的 ⑩ 已删，
 * 摘要允许重叠、允许漏（只要求 `sentences` 非空、整数、在本段范围内）。
 * 本文件**保留**（纯函数、无副作用、有自检历史），只作读数／历史对照用，**产品链不再调用**。
 *
 * ── 以下为 H305 原文（保留，别再当判据读）─────────────────────────────────────
 *
 * 〔H305〕机械切句群（segment clauses）——**摘要边界不再由模型定**。
 *
 * 问题（H304）：同一段 A#1、同一提示词 v19 三跑，条数都是 10，内容也没丢，但「落桩一致率 66.7%」
 * 的抖动全部来自**条边界**（一处被拆成两条或并成一条）。边界由模型自由决定 ⇒ 不稳。
 * 本件把边界从模型手里拿走：**先机械切句群**（零模型、纯确定性），模型只写摘要＋落桩，
 * 一个句群对应一条摘要（见 `prompts/topic-merge.v20.md`）。
 *
 * ## 五条规则（按序，全部确定性；参数住在 `app/data/clause-split.json`，可调）
 * ```
 * ① 说话人切换处断开
 * ② 同说话人连续句：若两句的时间差 > 90 秒 ⇒ 断开
 * ③ 单句长度 > 60 字 ⇒ 该句自成一群
 * ④ 合并后短于 8 字的群，并入前一群（首群并后一群）
 * ⑤ 群数上限 12：超过时，把最短的两群合并，重复直到 ≤12
 * ```
 * 规则按序执行：①②先切出**基础群**，③在基础群里把超长句拆成独立群，④再收拢过短的群，
 * ⑤最后压到上限。每步都只读上一步的结果，不回头重跑前面的规则（否则「按序」就没有意义）。
 *
 * **⑤ 的一处读法**：输出形状是 `range:[起句号, 止句号]`（一个连续区间），所以「两群合并」只能发生在
 * **相邻**的两群之间——不相邻的两群并起来，句号区间会跨过中间群，`range` 就不再是一个区间。
 * 因此 ⑤ 取「**相邻两群里合起来最短的那一对**」（等长取句号靠前者），而不是「全群最短的两群」。
 * 这是本件对简报唯一的读法收敛；H305 简报原文与本次读法都记在报告里。
 *
 * ## 纪律
 * - **纯函数、零 I/O、无随机、不读时钟**：四个参数由调用方从数据件读好后注入；
 *   本件不 `import` 任何文件系统／网络模块，也不做任何缓存。
 * - 入参不动，返回冻结的新对象；同一输入两次调用结果必然相同（自检见 `_tmp/h305/selfcheck.mjs`）。
 * - 形状不认识一律抛（不兜底、不猜）：句子非对象／`text` 非串抛；`t` 只接受有限数或缺失。
 * - 群内的句号保持**升序**；⑤ 若最短两群不相邻，合并后的群句号不连续，`contiguous=false` 如实登记。
 */
/** 输入的一句（与 `EventSentence` 同形；`t` 是 epoch 秒，缺省时②按「无间隔」处理）。 */
export interface ClauseSentence {
    readonly speaker?: string;
    readonly t?: number;
    readonly text: string;
}
/** 四个规则参数（**本件不写死数值**：由调用方从 `app/data/clause-split.json` 读好后传入）。 */
export interface ClauseSplitParams {
    /** ② 同说话人连续句的时间差阈值（秒）：`> speakerGapSeconds` ⇒ 断开。 */
    readonly speakerGapSeconds: number;
    /** ③ 单句字数阈值：`> longSentenceChars` ⇒ 该句自成一群。 */
    readonly longSentenceChars: number;
    /** ④ 群字数下限：合并后 `< shortGroupChars` 的群并入相邻群。 */
    readonly shortGroupChars: number;
    /** ⑤ 群数上限：超过时把最短的两群合并，直到 ≤ maxGroups。 */
    readonly maxGroups: number;
}
/** 一个句群。 */
export interface ClauseGroup {
    /** 句号区间 `[起句号, 止句号]`（1 起，闭区间；⑤ 非相邻合并时是外包区间）。 */
    readonly range: readonly [number, number];
    /** 群内句号（升序；⑤ 非相邻合并时可能不连续）。 */
    readonly sentences: readonly number[];
    /** 群内原文（逐字，与 `sentences` 同序）。 */
    readonly texts: readonly string[];
    /** 群字数（各句码点长度之和）。 */
    readonly chars: number;
    /** 句号是否连续（false ⇒ ⑤ 把不相邻的两群并在一起了）。 */
    readonly contiguous: boolean;
}
/** 切分读数（规则各自的触发情况；报告与自检用）。 */
export interface ClauseSplitReadings {
    readonly sentenceCount: number;
    /** ①② 切开后的基础群数。 */
    readonly baseGroups: number;
    /** ② 触发的断点数（同说话人、时间差 > 阈值）。 */
    readonly speakerGapBreaks: number;
    /** ① 触发的断点数（说话人切换）。 */
    readonly speakerSwitchBreaks: number;
    /** ③ 拆出的「超长句自成一群」的群数。 */
    readonly longSentenceGroups: number;
    /** ④ 执行的合并次数。 */
    readonly shortMerges: number;
    /** ⑤ 执行的合并次数。 */
    readonly capMerges: number;
    /** 最终群数。 */
    readonly groups: number;
}
/** 切分结果。 */
export interface ClauseSplitResult {
    readonly groups: readonly ClauseGroup[];
    readonly readings: ClauseSplitReadings;
}
/** 字数＝码点个数（中文一字一码点；不按 UTF-16 单元数）。 */
export declare function clauseCharsOf(text: string): number;
/**
 * 参数件解析（**纯函数**：只吃已读出的 JSON 值，不读盘）。
 * 形状：`{ params: { speakerGapSeconds: { value }, longSentenceChars: { value },
 *                   shortGroupChars: { value }, maxGroups: { value } } }`。
 * 四个数缺一个就抛（不拿默认值顶替：数值只住在数据件里）。
 */
export declare function parseClauseSplitParams(raw: unknown): ClauseSplitParams;
/**
 * **五条规则切句群**（纯函数：同一输入两次结果必然相同）。
 *
 * `sentences` 的数组下标决定句号（下标 0 ⇒ 句号 1）；返回值里的句号一律 1 起。
 */
export declare function splitClauses(sentences: readonly ClauseSentence[], params: ClauseSplitParams): ClauseSplitResult;
/** 句号区间渲染：`[3–5]`（读数／提示词注入用；与 `tidyCompressSeqs` 同形）。 */
export declare function clauseRangeLabel(group: ClauseGroup): string;
