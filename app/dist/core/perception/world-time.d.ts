import type { WeatherWeight } from '../shared/weather.js';
import type { DaypartName } from '../shared/daypart.js';
/**
 * **某一段的天气**：`加权抽取( PRNG(seed, segmentIndex, "wx"), weights )`。
 *
 * - 确定性子：同一 `(weights, segmentIndex, seed)` ⇒ 同一名字（L415）。
 * - 段内不变：同一段内的任意时刻都归到同一个 `k`（`./world-segments.ts`）⇒ 天气逐字相同。
 * - 七名集合与顺序**先跑守卫**（`世界标签库.md` L13「集合不许增删」）；
 *   `segmentIndex` 非「≥0 的整数」时由 `createPrngForStep` **真抛**（不自行取整、不兜底）。
 * - 马尔可夫（L412 的后半「段天气(k-1)」）由 `./world-markov.ts` 落在本原语之上；本件只抽**单段**。
 */
export declare function weatherAt(weights: readonly WeatherWeight[], segmentIndex: number, seed: string): string;
/**
 * **某时刻的时辰**（八段之一；L522–L533）——直接复用 `../world/daypart.ts` 的墙上时刻换算
 * （UTC+8，L517），本件不重算、不加第二条取整口径。
 */
export declare function daypartAt(now: number): DaypartName;
