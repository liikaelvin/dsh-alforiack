/**
 * core/memory/retrieval-noise.ts —— **§11.2 检索噪声 `s` 的取舍：反固化优先于稳定性**
 * （`记忆系统.md` L725–L730）
 *
 * ## 出处（原样句）
 * L725「## 11.2 检索噪声 `s`:偏大」；L727「**取舍是明确的:反固化优先于稳定性。**」；
 * L729「> `s` 太小 → 她**总是想起同样几件事** → **这是固化的另一种形式**。」
 *
 * ## 本文件补的是什么
 * 改前：`grep -rn "反固化|检索噪声" app/src` ⇒ **0 命中** ⇒ `s` 的**取舍方向**无处可查：
 * 调用方可以把 `s` 省掉（落到某个默认值）或取 0（`P(A)=1/(1+e^((τ−A)/0))` 在 `A≠τ` 处退化，
 * 检索恒取最强那条 —— 正是 L729 点名的「总是想起同样几件事」），**代码不报错**。
 * 现在：`requireNoiseParam` 只**判**参数是否在场且为正有限数，**不取任何数值**（不是写入口）。
 *
 * ## 数值纪律（R9）
 * 「**偏大**」的**量值／下限／默认值文档未载** ⇒ 本文件**不代拟**：`s` 一律由调用方传入，
 * 另须声明**取值来源**（`source`）；缺任一 ⇒ **抛错**，不补默认、不落 0。
 */
/** 取舍原样（L727）。 */
export declare const NOISE_TRADEOFF = "\u53CD\u56FA\u5316\u4F18\u5148\u4E8E\u7A33\u5B9A\u6027";
/** 「太小」的后果原样（L729）。 */
export declare const NOISE_TOO_SMALL_EFFECT = "\u5979\u603B\u662F\u60F3\u8D77\u540C\u6837\u51E0\u4EF6\u4E8B \u2014\u2014 \u8FD9\u662F\u56FA\u5316\u7684\u53E6\u4E00\u79CD\u5F62\u5F0F";
/** 「偏大」的量值未载的口径声明（本文件不代拟）。 */
export declare const NOISE_MAGNITUDE_UNDETERMINED = "\u300Cs \u504F\u5927\u300D\u7684\u91CF\u503C(L725)\u4E0E\u4E0B\u9650\u672A\u8F7D \u21D2 \u7531\u8C03\u7528\u65B9\u4F20\u5165\u5E76\u58F0\u660E\u6765\u6E90,\u672C\u6587\u4EF6\u4E0D\u4EE3\u62DF";
/** 一次噪声参数登记的留档。 */
export interface NoiseParamOutcome {
    readonly s: number;
    readonly source: string;
    readonly tradeoff: string;
    readonly magnitudeUndetermined: string;
}
/**
 * 登记检索噪声 `s`（L725–L730）。
 *
 * - `s` 缺席／非数／非有限／`≤ 0` ⇒ **抛错**（`s = 0` 即 L729 的固化：检索恒取最强那条）；
 * - `source` 缺席或空 ⇒ **抛错**（「偏大」的量值未载，不许悄悄取一个默认值）；
 * - **不是写入口**：只判不写。
 */
export declare function requireNoiseParam(input: {
    readonly s?: number;
    readonly source?: string;
}): NoiseParamOutcome;
