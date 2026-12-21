/**
 * core/perception/world-markov.ts —— **马尔可夫段天气序列**（纯函数 ＋ 缓存）
 *
 * 依据（逐字，`世界系统.md` §5.1）：
 * - L410「# 天气由 时间 决定,不由 调用顺序 决定」
 * - L412「段天气(k) = 加权抽取( PRNG(全局种子, k, "wx"), 段天气(k-1) )   # 马尔可夫」
 * - L415「**关键性质:同一个 k,永远得到同一个结果。**」
 * - L421 表行「| 转移 | 加权随机(不是每段独立抽样,避免"晴→晴→晴"过久) |」
 * - L423／L424「只需一行锚点」「从锚点向前推到当前小时——**最多几十次迭代**」
 * - `世界预设库.md` L134「`w₀` 初始天气 ｜ `PRNG(种子, 0, "wx")` 在 `climate` 权重下抽」
 *
 * ## 相邻关系表：**无资产出处 ⇒ 团队构造·可调**
 * `参数清单.md` L351「| 62 | **天气转移概率矩阵** | 7 × 7 | 框架 | ⚠️ |」——矩阵无值；
 * 全仓检索 `天气转移|转移概率|晴→` 未见任何相邻表。故 {@link WEATHER_ADJACENCY} 只写
 * **「下一段的候选集合」**（相邻＝可及，**不含任何概率数值**），并标
 * {@link WEATHER_ADJACENCY_STATUS}。表里含自身（`晴→晴` 合法），避免过速翻转。
 *
 * ## 不做什么
 * - **不设权重默认值**：`weights` 由调用方给（自然维；人文维**不碰权重**）。本件只做抽取。
 * - **不重写段时长**：段时长归 `../world/segment.ts`（`segmentDurationHours`）；本件按段序号 k 迭代。
 * - **不缓存成事实源**：缓存只按 `(seed, weights)` 复用前 k 段；删缓存重算逐字相同（L415）。
 */
import type { WeatherName, WeatherWeight } from '../shared/weather.js';
/** 相邻关系表的状态（**无资产出处**；数值待所有者裁）。 */
export declare const WEATHER_ADJACENCY_STATUS = "\u56E2\u961F\u6784\u9020\u00B7\u53EF\u8C03\uFF08#62 \u8F6C\u79FB\u77E9\u9635\u65E0\u503C\uFF1A\u53C2\u6570\u6E05\u5355.md L351 \u26A0\uFE0F\uFF09";
/** 相邻候选表（对称；含自身）。**团队构造·可调**，不含概率。 */
export declare const WEATHER_ADJACENCY: Readonly<Record<WeatherName, readonly WeatherName[]>>;
/**
 * **段天气序列** `[w₀ … w_upToK]`：从锚点（`k₀ = 0`）逐段迭代，每段只在
 * `段天气(k-1)` 的**相邻候选**里按 `weights` 加权抽取（子流 `PRNG(seed, k, "wx")`）。
 *
 * - 同一 `(seed, weights, upToK)` ⇒ 逐字同输出（L415）；`w₀` 走 `initialWeather`（`k = 0`）。
 * - 候选行的权重＝`weights` 里落在 {@link WEATHER_ADJACENCY}[上一段] 的那些（**不改权重值**）。
 * - `upToK` 非 ≥0 整数、权重表不合七名 ⇒ 抛错（不兜底、不夹取）。
 * - 返回**冻结**数组；缓存命中直接切片，不在外部可变。
 */
export declare function weatherSequence(seed: string, weights: readonly WeatherWeight[], upToK: number): readonly WeatherName[];
