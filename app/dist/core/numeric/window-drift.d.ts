/**
 * core/numeric/window-drift.ts —— **「情绪积累 → 感情漂移」的映射表**(表驱动 ＋ 计算函数)
 *
 * ## 出处(逐条对行)
 * 八行原表 = `感情更新机制.md` **L263–270**;读法段 = **L274–277**;
 * 「不能写成单调递增」= **L283–284**;幅度不进表 = **L247**「系数 0.02 – 0.05」。
 *
 * ## 三条口径(照 spec-fix-mememo §3,不自造)
 * ① **表只给方向**(`direction` 只有 `±1`),**幅度**由外层乘那个系数 ⇒ 本文件不算幅度;
 * ② **条件侧读哪一维的哪一个量**是**入参**(`WindowLevels`),不是硬编码
 *    —— 依据:L274–277 只逐字给了三种读法(`win_mean`/`win_freq`、「`win_peak` 出现而
 *    `win_recovery` 不成立」、「`win_recovery` 成立」);
 * ③ **`high`／`low` 具体线未载**(`参数清单` L170)==> **入参**;缺线 ⇒ `undetermined`(**不补默认值**)。
 *
 * ⚠️ 第 8 行必须保留形状:渴望**向下**(L270「**渴望 ↓(习得性无助)**」)—— L283–284 明写
 *    「这个形状必须在实现里保留,**不能写成单调递增**」。
 */
import type { DriftEffect, WindowDriftRule, WindowLevels, WindowStats } from '../../types/emotion.js';
import type { Resolved } from '../../types/numeric.js';
/**
 * **映射表**:八条,逐条对齐 `感情更新机制.md` L263–270(一行一条,`sourceLine` 无重复)。
 */
export declare const WINDOW_DRIFT_RULES: readonly WindowDriftRule[];
/**
 * **评估全部八条**:命中的规则 ⇒ 把它的 `effects` 依序并入结果。
 * 同一条规则内的条件全成立才算命中;条件里的判定线缺失 ⇒ **`undetermined`**(不补默认值)。
 */
export declare function evaluateWindowDrift(stats: WindowStats, levels: WindowLevels): Resolved<readonly DriftEffect[]>;
/**
 * **是不是「习得性无助」那个形状**(只有第 8 条为 `true`)。
 * 判据:第 8 条(`helplessness: true`)**命中** ⇒ `true`。
 * ⚠️ `levels` 只用于 `high`/`low` 条件;本形状两条条件读的是 `win_mean` 与 `win_recovery`,
 *   ⇒ 空线表(`{high:{},low:{}}`)也能判——判定线属**入参**,不由本文件补。
 */
export declare function isHelplessnessPattern(stats: WindowStats, levels?: WindowLevels): Resolved<boolean>;
