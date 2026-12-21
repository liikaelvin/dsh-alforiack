/**
 * core/memory/recall-bonus.ts —— 〔memory-v2·§五 规则 5〕**「命中算一次被想起加分」**（纯函数，零 I/O 解析在本件）
 *
 * ## 出处
 * `docs/memory-v2.md` §五 规则 5：「回忆＝检索窗口（按块展开）；**命中算一次「被想起」加分**」。
 * 改前这一条**没有任何实现**：块里的 `score` 是落桩时算定的 base 分，检索命中不影响任何东西。
 *
 * ## 为什么分写在另一处
 * 块是**追加即不可改**的（§八-6 的硬要求）：改了块里的分，它的 `hash` 就与链对不上。
 * 所以：
 * - 块里的 `score` ＝**落桩时的 base 分**（不变）；
 * - 「被想起」的次数记在**另一份计数器**（`app/runtime/recall-hits.json`）；
 * - 读取时才合成**有效分** = `base ＋ min(cap, perHit × 命中次数)`。
 *
 * ## 加法而不是乘法（这条要写下来，免得以后有人"优化"成乘法）
 * base 在 `[0,1]`。若用「× 倍数」，低分条目永远追不上高分条目（`0.2 × 1.3 = 0.26 < 0.9`），加分失去意义。
 * 加法＋封顶才让「常被想起的旧事」有机会往前挪，同时封顶保证「想得勤」不能把垃圾顶成珍宝。
 */
/** 数据件路径（相对 cwd）。 */
export declare const RECALL_BONUS_FILE = "app/data/recall-bonus.json";
/** 计数器文件（运行期产物；缺 ⇒ 视作 0 次）。 */
export declare const RECALL_HITS_FILE = "app/runtime/recall-hits.json";
/** 加分口径。 */
export interface RecallBonusParams {
    /** 每一次被想起加多少（加到 base 分上）。 */
    readonly perHit: number;
    /** 累计加分上限。 */
    readonly cap: number;
}
/** 缺省快照（与数据件同值；自检逐项比对用）。 */
export declare const RECALL_BONUS_DEFAULTS: RecallBonusParams;
/** 解析数据件（纯函数；形状不对即抛）。 */
export declare function parseRecallBonus(raw: unknown, source?: string): RecallBonusParams;
/**
 * **有效分**：`base ＋ min(cap, perHit × hits)`。
 *
 * - `base` 不合法（非有限数或不在 `[0,1]`）⇒ 抛（**不夹取**：夹取会把喂错藏起来）；
 * - `hits` 须为 ≥0 的整数，否则抛；
 * - 结果仍可能 > 1（`base=0.9` 加满 0.3）⇒ **按 1 截**（分值域是 `[0,1]`，这是定义域约束，不是夹取错误值）。
 */
export declare function effectiveScoreOf(base: number, hits: number, params: RecallBonusParams): number;
/** 计数器（`引用键` → 命中次数）。 */
export type RecallHitCounts = Readonly<Record<string, number>>;
/**
 * **记一次命中**：给这批引用键各加 1（同一次里重复的键只算一次）。
 * 返回**新对象**（不改入参），键按首次出现顺序排列（可复现）。
 */
export declare function bumpHitCounts(counts: RecallHitCounts, refs: readonly string[]): RecallHitCounts;
/** 把任意读到的 JSON 解成计数器（形状不对即抛，不静默丢计数）。 */
export declare function hitCountsOf(raw: unknown, source: string): RecallHitCounts;
/** 读 `app/data/recall-bonus.json`（缺件／坏 JSON／字段不合 ⇒ 抛）。 */
export declare function loadRecallBonusParams(file?: string): RecallBonusParams;
/** 自检用：清缓存。 */
export declare function clearRecallBonusCache(): void;
