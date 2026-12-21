/** 一行读数。 */
export interface RuleFact {
    readonly rule: string;
    readonly source: string;
    readonly evidence: string;
}
/** **只读**呈现面：`readOnly` 恒真；`available`＝本面可做的动作。 */
export interface ReadOnlyCanvas {
    readonly index: number;
    readonly name: string;
    readonly readOnly: true;
    readonly available: readonly string[];
    readonly facts: readonly RuleFact[];
}
/** 面表（三条，名字＝查表键，**不是**新动作名）。 */
export declare const CANVAS_NAMES: readonly ["退出退潮归界面动作层", "装上只扩充她注意到", "她自己的三件只读面"];
/** 能力表读数（**纯查询**：逐层拷贝，不改表本身）。 */
export declare function capabilityRows(): Record<string, readonly string[]>;
/** 请求种类词表（**只读**转发；机检用）。 */
export declare function requestKinds(): readonly string[];
/** 取第 i 条只读面（**返回深度冻结的副本**；越界或非整数 ⇒ 抛）。 */
export declare function poseCanvas(index: number): ReadOnlyCanvas;
