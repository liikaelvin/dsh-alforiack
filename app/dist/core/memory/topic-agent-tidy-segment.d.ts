/**
 * core/memory/topic-agent-tidy-segment.ts —— 核心：v19 一个段 → 若干摘要（零 I/O，模型口注入；重试与收的口径照旧）。
 */
import type { TidySegmentDeps, TidySegmentInput, TidySegmentResult } from './topic-agent-tidy-segment-types.js';
/**
 * **v19 核心**：一个段 → 若干摘要（摘要 → 选面 → 选桩＋并列数／允许不成条 → 记牵动）。
 *
 * ```
 * 拼提示词（正文＋甲面表＋乙句子） → askModel（注入） → 宽容解析 → 九条校验
 *   拿到 ≥1 条通过、且没有被 ②⑤⑦⑧ 拦下的条目 ⇒ tidied（每条各落各的：桩 or 未成条池）
 *   被 ②⑤⑦⑧ 拦下（或解析不出／①不过／一条都不过）⇒ 把具体错误写回，重试 ≤3 次
 *   重试用尽仍被拦 ⇒ 取最后一次的通过条目（被拦条目算该跑没票）；一条都没过 ⇒ tidyPending（原文保留）
 * ```
 * 本函数不读文件、不发请求、不读时钟：`askModel`／`promptBody`／`pegs`／`posOf`／`at` 全由调用方给。
 */
export declare function tidySegment(segment: TidySegmentInput, deps: TidySegmentDeps): Promise<TidySegmentResult>;
