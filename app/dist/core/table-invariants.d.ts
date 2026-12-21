/** core/table-invariants.ts —— **四类机器可查的检查**的机验形态（`变量关系表.md` L405／L411–L414）
 * 原样句：**D 不能出现在等号左边**｜我们犯过三次的那类错／**D 不能依赖自己**(无环)｜正反馈失控／
 * **每个量至少有一个消费者**｜装饰量／**I 只能被初始化写**｜运行时偷改出厂设定。
 * ⚠️ 哪些量是 D／I 类、谁读谁，一律由**调用方传入**——本文件**不代拟名单、不含任何数值**。
 */
/** 一个量的一条结构登记（都由调用方给，本文件不自造）。 */
export interface QuantityShape {
    readonly id: string;
    readonly isDerived: boolean;
    readonly isInitialized: boolean;
    readonly writtenBy: '初始化' | '运行时' | null;
    readonly dependsOn: readonly string[];
    readonly consumers: readonly string[];
}
export type TableCheckId = '一' | '二' | '三' | '四';
/** 一条违例（{@link assertTableInvariants} 的判据材料）。 */
export interface TableViolation {
    readonly id: string;
    readonly check: TableCheckId;
    readonly why: string;
    readonly source: string;
}
/** 检查一（L411）：**D 不能出现在等号左边**（写入式左侧出现派生量）。 */
export declare function checkDerivedNotWritten(s: QuantityShape): TableViolation | null;
/** 检查二（L412）：**D 不能依赖自己**（自环与多跳环）。只给直接依赖时只能判自环——多跳要 `edges`。 */
export declare function checkNoDependencyCycle(s: QuantityShape, edges?: Readonly<Record<string, readonly string[]>>): TableViolation | null;
/** 检查三（L413）：**每个量至少有一个消费者**（没人读＝装饰量）。 */
export declare function checkHasConsumer(s: QuantityShape): TableViolation | null;
/** 检查四（L414）：**I 只能被初始化写**。 */
export declare function checkInitializedOnly(s: QuantityShape): TableViolation | null;
/** 四类检查逐条跑一遍（**形状由调用方给**）。 */
export declare function tableViolations(shapes: readonly QuantityShape[], edges?: Readonly<Record<string, readonly string[]>>): readonly TableViolation[];
/** 有违例 ⇒ **抛错**。 */
export declare function assertTableInvariants(violations: readonly TableViolation[]): void;
