/**
 * core/numeric/window-stats.ts —— **情绪滑动窗口的五量**(边际 ＋ 形状)
 *
 * ## 出处(直接量出)
 * - `感情更新机制.md` **L112–114**「最近 N 轮(N = 20–30)或 24 小时,**取较长者**」;
 * - `感情更新机制.md` **L143–145**(`win_mean`／`win_freq`／`win_trend`)与 **L159–160**(`win_peak`／`win_recovery`);
 * - `感情更新机制.md` **L162–164**(均值看强度、频率看出现得多不多,两者都要);
 * - `感情更新机制.md` **L204–205**「两维未进入统计:`emo_disgust` 厌恶、`emo_surprise` 惊讶。**这是有意的**」;
 * - `感情更新机制.md` **L291–292**「时基:**轮**」;
 * - `参数清单.md` **L167**(窗口大小已载)／**L170**「形状有了,**判定的线还没有**」。
 *
 * ## 与 `./dynamics.js` 的关系(不合并)
 * `dynamics.js` 是**无状态标量一步**;本文件是**有状态的滑窗聚合**。两者是生产者／消费者关系,
 * 窗口历史**不许塞进** `dynamics.js`(spec-fix-mememo §2)。
 *
 * ## 数值纪律(R9)
 * 五量的**形状**已载;**四条判定线**(`win_freq` 的「某水平」、`win_trend` 的升/降死区、
 * `win_recovery` 的「低位」与「峰值后多少轮内回落」)未载 ⇒ 配置里传 `null` 时
 * **返回 `undetermined`(带原因),不补默认值**(依据 `参数清单.md` L170)。
 */
import type { TrendState, WindowConfig, WindowSample, WindowStats } from '../../types/emotion.js';
import type { Resolved } from '../../types/numeric.js';
/**
 * **窗口统计的八维**(逐维各一个统计量)。
 * 八维口径出处:`感情更新机制.md` L204–205 —— 情绪**十维**里
 * 「两维未进入统计:`emo_disgust` 厌恶、`emo_surprise` 惊讶。这是**有意的**」。
 */
export declare const WINDOW_DIMENSIONS: readonly string[];
/**
 * ⚠️ **待所有者裁定(资产未载,本文件不自造)**:L204–205 只说「两维未进入统计」,
 * **没有点名**其余八维是哪八维。上表是**建议值**(按 L263–270 驱动表里出现的情绪维:
 * 喜悦／趋近／接纳／悲伤／疏离／恐惧／愤怒 ＋ **期待**),它**必须**由所有者裁定后才算定论;
 * 判据 C7 只钉「恰 8 维、不含 `emo_disgust`／`emo_surprise`」。
 */
export declare const WINDOW_DIMENSIONS_NOTE = "\u516B\u7EF4\u540D\u5355\uFF1D**\u5EFA\u8BAE\u503C**(L204\u2013205 \u53EA\u7ED9\u300C\u4E24\u7EF4\u672A\u8FDB\u5165\u7EDF\u8BA1\u300D,\u6CA1\u70B9\u540D\u5176\u4F59\u516B\u7EF4)\u21D2 \u5F85\u6240\u6709\u8005\u88C1\u5B9A\u3002";
/** `win_trend` 的三态(资产 L145「在升、在降、还是稳」)。 */
export declare const TREND_STATES: readonly TrendState[];
/**
 * **取窗口**＝「最近 N 轮或 24 小时,**取较长者**」(L114)。
 * 判据:保留 `roundIndex >= 最新轮 − N` 的样本,或 `atEpochSeconds >= 最新时刻 − 24h` 的样本
 * ⇒ 两者**取并集之外**,取**样本更多的那一侧**(并集＝按时间取,交集＝按轮取;
 * 「取较长者」在这里落地为**并集**(跨度更长、样本不少于任一侧))。
 */
export declare function selectWindow(samples: readonly WindowSample[], config: Pick<WindowConfig, 'windowRounds' | 'windowHours'>): readonly WindowSample[];
/** **窗口内均值**(逐维;只算窗口内、有该维取值的样本)。 */
export declare function winMean(samples: readonly WindowSample[], dim: string): Resolved<number>;
/**
 * **窗口内频率**(逐维;占比,分母＝**窗口内轮数** L144)。
 * `level` 未提供(未载的「某水平」)⇒ `undetermined`。
 */
export declare function winFreq(samples: readonly WindowSample[], dim: string, level: number | null | undefined): Resolved<number>;
/**
 * **趋势**(逐维,三态):比较窗口内该维**首个有效值**与**末个有效值**,
 * 差值绝对值 ≤ `epsilon` ⇒ `stable`,否则升／降。
 * `epsilon`(死区)未载 ⇒ 传 `null` ⇒ `undetermined`。
 */
export declare function winTrend(samples: readonly WindowSample[], dim: string, epsilon: number | null | undefined): Resolved<TrendState>;
/** **峰值**(逐维:窗口内最大强度 L159)。 */
export declare function winPeak(samples: readonly WindowSample[], dim: string): Resolved<number>;
/**
 * **回落**(逐维,布尔 L160「峰值之后**是否降回低位**」)⇒ **需要峰值 ＋ 峰后至少一轮**:
 * ① 峰值**存在**;② 峰值之后仍有样本;③ **末个有效值** ≤ `lowBand(peak)`;
 * ④ **回落发生在峰值后 `recoveryRounds` 轮之内**(时基＝轮,L291–292)。
 * `lowBand`／`recoveryRounds` 未载 ⇒ 传 `null` ⇒ `undetermined`(不补默认值)。
 */
export declare function winRecovery(samples: readonly WindowSample[], dim: string, lowBand: ((peak: number) => number) | null | undefined, recoveryRounds: number | null | undefined): Resolved<boolean>;
/**
 * **逐维取五个单量**(组装自五个单量函数;**检索/诊断用**)。
 *
 * ⚠️ 这里**只组装**、**不再算第二遍**:五个量各自出自 `winMean`／`winFreq`／`winTrend`／
 * `winPeak`／`winRecovery`(**一个一个都是可被独立复算的函数**);
 * 任一量未定 ⇒ 整体 `undetermined`(原样上抛原因)。
 */
export declare function windowStatsForDimension(samples: readonly WindowSample[], dim: string, config: WindowConfig): Resolved<{
    readonly dim: string;
    readonly win_mean: number;
    readonly win_freq: number;
    readonly win_trend: TrendState;
    readonly win_peak: number;
    readonly win_recovery: boolean;
}>;
/**
 * **一次算完五量**(逐维;维度名单＝`WINDOW_DIMENSIONS` 的八维)。
 *
 * 任一条判定线缺失 ⇒ **整体 `undetermined`**(原样上抛原因;不补默认值、不用 0 顶)。
 */
export declare function computeWindowStats(samples: readonly WindowSample[], config: WindowConfig): Resolved<WindowStats>;
