/**
 * core/memory/ebbinghaus-retention.ts —— **§5.2 艾宾浩斯遗忘曲线：形状句与四点保留率**（资产 `记忆系统.md` L304–L313）
 *
 * ## 出处（原样句）
 * L304「## 5.2 艾宾浩斯遗忘曲线」；L306「遗忘率**起初最快,后逐渐减慢**,到最后保持水平不再降低:」；
 * L310「| 20 分钟 | ~58%(遗忘 41.8%) |」；L311「| 1 小时 | 44.2% |」；L312「| 1 天 | 33.7% |」；L313「| 1 周 | 25% |」。
 *
 * ## 本条补的是什么
 * 改前：`grep -rn "遗忘率|44.2|33.7|20 分钟" app/src/core/memory` ⇒ **0 命中**
 *   （`natural-forgetting.ts` 只有「遗忘度随时间上升」这一条**方向**，`oblivion.ts` 只有模糊门槛）
 *   ⇒ 曲线的**形状句**与**四点保留率**无处可查：
 *   实现可以自造一条形状相反（起初最慢）或表外时间点的曲线，**代码不报错**。
 *
 * ## 数值纪律（R9）
 * 本文件**不新增任何数值**：`20 分钟／58%／41.8%／1 小时／44.2%／1 天／33.7%／1 周／25%` 全部照抄 L310–L313；
 *   `304/306/310–313` 只是资产行号。**表外时间点一律拒收**（不代拟、不插值、不补 0）。
 * 本单（`batch-memory`）追加的**运行时曲线**只做三件事：四点查值／`1 周`后的**平尾**（L306「到最后保持水平不再降低」）／
 *   两点之间与首点之前一律 `undetermined`（**插值形式未载**，不代拟）；时间单位换算表见 `UNIT_MINUTES`（换算不是新数值）。
 */
import type { Resolved } from '../../types/numeric.js';
/** L306 原样（形状句：起初最快 → 逐渐减慢 → 到最后不再降低）。 */
export declare const RETENTION_SHAPE = "\u9057\u5FD8\u7387\u8D77\u521D\u6700\u5FEB,\u540E\u9010\u6E10\u51CF\u6162,\u5230\u6700\u540E\u4FDD\u6301\u6C34\u5E73\u4E0D\u518D\u964D\u4F4E";
/** L310–L313 原样：四点保留率（`line` 只作出处标注；`retained`/`forgotten` 照抄，未换算）。 */
export declare const RETENTION_POINTS: readonly [{
    readonly at: "20 分钟";
    readonly retained: "~58%";
    readonly forgotten: "41.8%";
    readonly line: 310;
}, {
    readonly at: "1 小时";
    readonly retained: "44.2%";
    readonly line: 311;
}, {
    readonly at: "1 天";
    readonly retained: "33.7%";
    readonly line: 312;
}, {
    readonly at: "1 周";
    readonly retained: "25%";
    readonly line: 313;
}];
/** 一次曲线申报：`at`＝时间点（须为表内四点之一），`shape`＝申报的形状句。 */
export interface RetentionSpec {
    readonly at: string;
    readonly shape: string;
}
/**
 * 曲线申报的核对（L304–L313，**只判**）。
 * - 时间点不在 L310–L313 四点内（自造点／插值点）⇒ **抛错**（不代拟第四个点）；
 * - 形状句与 L306 原样不一致（改写成「起初最慢」一类）⇒ **抛错**。
 */
export declare function requireRetentionPoint(spec: RetentionSpec): string;
/** L306 原样（「到最后保持水平不再降低」）＝曲线的**平尾**口径。 */
export declare const RETENTION_TAIL_RULE = "\u5230\u6700\u540E\u4FDD\u6301\u6C34\u5E73\u4E0D\u518D\u964D\u4F4E";
/** 把 L310–L313 的时间点字面换算成分钟（表外单位 ⇒ 抛错，不猜）。 */
export declare function minutesOfLabel(label: string): number;
/** 四点的**数值形态**（由 `RETENTION_POINTS` 派生：保留率只登记在那一处，本表不重复写数）。 */
export interface RetentionPointNumeric {
    readonly at: string;
    readonly minutes: number;
    /** 保留率百分数（`~58%` ⇒ `58`；`~` 是资产 L310 的约号）。 */
    readonly retained: number;
    readonly line: number;
}
export declare const RETENTION_DOMAIN: readonly RetentionPointNumeric[];
/**
 * **运行时曲线读数**：给定「距记忆形成经过的分钟数」，返回保留率（百分数）。
 *
 * 口径（**只做资产说过的三件事**）：
 * - 恰好落在 L310–L313 四点之一 ⇒ 返回该点保留率；
 * - 晚于最后一点（`1 周`）⇒ **平尾**：取最后一点的值（L306「到最后保持水平不再降低」）；
 * - 落在两点之间 ⇒ `undetermined`（**插值形式文档未载**：四个点之间怎么连，资产没说 ⇒ 不代拟、不线性化）；
 * - 早于首点（`20 分钟`）⇒ `undetermined`（首点之前未载）。
 *
 * 拒收：非有限数／负数 ⇒ **抛错**（时间是单向的实数，L313 之后仍是「经过的时间」）。
 */
export declare function retentionAt(elapsedMinutes: number): Resolved<number>;
/**
 * **形状句的可执行判据**（L306「遗忘率**起初最快,后逐渐减慢**,到最后保持水平不再降低」）。
 *
 * 返回**违例清单**（空＝与形状句相符）：
 * - 行数 < 2 ⇒ 违例（「起初／后来」无从比较）；
 * - 时间点不递增 ⇒ 违例；
 * - 保留率**上升** ⇒ 违例（「遗忘率…不再降低」的反面：保留率不许回升）；
 * - 相邻段的**遗忘速率**（`Δ保留率/Δ分钟`，取绝对值）**增大** ⇒ 违例（「起初最快,后逐渐减慢」的反面）。
 */
export declare function retentionShapeViolations(rows?: readonly {
    readonly minutes: number;
    readonly retained: number;
}[]): readonly string[];
