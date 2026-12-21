/**
 * 感知层产出**恰五项** ＋ 每项的**来源**（A 条）。
 *
 * 出处（逐字）：
 * - `世界系统.md:107`「产出一共**五项**(第四、五两项都算「注意到的变化」那一类):」
 * - `世界系统.md:121~125` 五行：
 *   「| 当前**天气** | **调制信号**(见 2.4) |」
 *   「| 当前**时段**(昼夜八段) | **环境描述**(一段可读文本)+ **调制信号**(见 2.4 · 6.2) |」
 *   「| **潮汐 / 月相** | 只进**环境描述**——**不调制**(见 7.1.1) |」
 *   「| 正在发生的**事件** | 一条**可被注意到的变化**(若无则空) |」
 *   「| 空间中的**变更**(新增物品等) | 一条"她注意到什么" |」
 * - `世界系统.md:127`「| **边界拒绝**(次元壁拒绝后) | `percept_denied` ——**"用户的消息被世界拒绝了。"就一句**(见 §9.7 乙) |」
 * - `世界系统.md:130`「**边界拒绝来自次元壁,不是来自世界。** 它列在这里,是因为它同样是**感知层的产出**。」
 *
 * ⚠️ 本件**只落产出名与来源**；「从四类里挑走哪些」的规则**不在资产里**（`世界系统.md:109`
 * 「而"从这四类里挑走哪些"的规则,**不在这份文档里 —— 它在档案的「驱动」区块**」）⇒ 本件不落。
 */
/** 恰好五项产出名（`世界系统.md:107` 的「五项」为**上界与下界**）。 */
export declare const PERCEPT_OUTPUTS: readonly string[];
/** 产出计数（＝`PERCEPT_OUTPUTS.length`；`世界系统.md:107` 的「五项」）。 */
export declare const PERCEPT_OUTPUT_COUNT = 5;
/** 来源枚举：世界侧／次元壁侧。 */
export declare const PERCEPT_SOURCES: readonly ["世界", "次元壁"];
export type PerceptSource = (typeof PERCEPT_SOURCES)[number];
/** 逐项来源（与 `PERCEPT_OUTPUTS` **同序、等长**）。 */
export declare const PERCEPT_OUTPUT_SOURCES: readonly PerceptSource[];
/** `percept_denied` 的载体名（`世界系统.md:127` 逐字）。 */
export declare const BOUNDARY_SOURCE_RULE = "\u8FB9\u754C\u62D2\u7EDD\u6765\u81EA\u6B21\u5143\u58C1,\u4E0D\u662F\u6765\u81EA\u4E16\u754C\u3002\u5B83\u5217\u5728\u8FD9\u91CC,\u662F\u56E0\u4E3A\u5B83\u540C\u6837\u662F\u611F\u77E5\u5C42\u7684\u4EA7\u51FA\u3002";
/** 产出名逐字比对的唯一失败通道（消息即原因）。 */
export declare class PerceptOutputError extends Error {
    constructor(message: string);
}
/** 五项逐字同序、等条数；多／少／次序颠倒／改名 ⇒ 真抛。 */
export declare function assertPerceptOutputs(outputs: readonly string[]): void;
/** **最后一项**的来源必须＝`次元壁`；其余项必须＝`世界`（L130／L132）。 */
export declare function assertPerceptSource(marker: string, source: string): void;
