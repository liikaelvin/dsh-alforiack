/**
 * core/authority/tomb-input-barrier.ts —— **墓碑不是重编译的输入**（「未见211·安全/边界（第八组）」②）
 *
 * 依据（原样句，行号实测 `墓碑.md`）：
 * - L20「| **能不能被重新加载** | **不能** —— 它**不是**重编译的输入(见 §五) |」
 * - L129「# 五、墓碑**不是**重编译的输入」
 * - L138「| **墓碑能不能拿去重编译** | ✅ **不能**(本轮由「只存不看」推出) |」
 * - L140「> ### ★ 所以没有"复活"这条路」
 * - L143「> **墓碑是旧实例唯一剩下的东西,而它连输入都当不了。**」
 * 口径：**只落结构**（负存在性／判定无第二态）——**不新取值**、不写盘、不新增写入口。
 * ⚠️ 与 ①(`tomb-read-path.ts`) **不是同一件事**（**我方推演**）：① 管「谁能读」，本件管「它能不能当输入」。
 */
/** L20／L138 两行（逐字；问题／答案两格分开记，不合成新句）。 */
export declare const TOMB_RELOAD_ROW: {
    readonly item: "能不能被重新加载";
    readonly answer: "重编译的输入(见 §五)";
    readonly sourceLine: 20;
};
export declare const TOMB_COMPILE_INPUT_ROW: {
    readonly question: "墓碑能不能拿去重编译";
    readonly answer: "本轮由「只存不看」推出";
    readonly sourceLine: 138;
};
/** L129／L140／L143 逐字片段（片段皆原句子串，不连写）。 */
export declare const TOMB_NOT_COMPILE_INPUT_HEADLINE = "\u5893\u7891\u4E0D\u662F\u91CD\u7F16\u8BD1\u7684\u8F93\u5165";
export declare const TOMB_NO_REVIVAL_ROUTE = "\u6240\u4EE5\u6CA1\u6709\"\u590D\u6D3B\"\u8FD9\u6761\u8DEF";
export declare const TOMB_NOT_EVEN_INPUT = "\u5893\u7891\u662F\u65E7\u5B9E\u4F8B\u552F\u4E00\u5269\u4E0B\u7684\u4E1C\u897F,\u800C\u5B83\u8FDE\u8F93\u5165\u90FD\u5F53\u4E0D\u4E86";
/** **恒空**：墓碑可作为输入的消费者清单——填一条＝自造一条「拿遗体再造一个」的路。 */
export declare const TOMB_COMPILE_INPUT_CONSUMERS: readonly string[];
/** 单态：**不是**重编译的输入。**类型里没有「可作输入」这一态**。 */
export type TombCompileInputVerdict = '不是重编译的输入';
export interface TombCompileInputDecision {
    readonly verdict: TombCompileInputVerdict;
    readonly code: string;
    readonly note: string;
}
/**
 * 判「墓碑能不能当某个消费者的输入」。资产 L138 的答案是**无条件**的「不能」，
 * 且 L143 明写「连输入都当不了」⇒ **任何消费者名都落到同一态**（不按名字分叉、不猜）。
 */
export declare function judgeTombAsCompileInput(consumer: string): TombCompileInputDecision;
