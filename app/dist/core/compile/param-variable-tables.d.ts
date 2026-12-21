/**
 * core/compile/param-variable-tables.ts —— 参数/变量侧**三张表的形状登记**（第三组）。
 *
 * 原样句出处（**逐字对齐**，改一个符号即不符）：
 * - `人格原型库.md` L482–L490「**符号**」九行：**↑**／**↗**／**○**／**↘**／**↓**／**⊘**／**＝**／**—**／**待定**
 *   ＋ L472「**本表只填方向,不填数。**」⇒ 「待定」行 L490「**方向可写、数不可写**;或**方向本身也无依据**」
 *     ⇒ **登记为 `provisional`（未取值）**，本文件**不给它任何数**。
 * - `变量定义.md` L1123–L1139 §4.6 驱动汇总 15 行 × 六列；L1141「空白格表示**该输入对此维度没有直接影响**」。
 * - `变量定义.md` L820–L826 §3.8 输出纪律五行「**不可调**」；L818「表达六维是**可调的**;输出纪律是**不可调的**。」
 *
 * ⚠️ **本文件不取任何数值、不代拟缺失项**：形状一律显式登记；「未取值」项带 `未取值出处`。
 */
export type DirectionSymbol = '↑' | '↗' | '○' | '↘' | '↓' | '⊘' | '＝' | '—' | '待定';
export interface SymbolRow {
    readonly symbol: DirectionSymbol;
    readonly meaning: string;
    readonly source: string;
    readonly provisional: boolean;
}
export interface DriverCell {
    readonly source: string;
    readonly dimension: string;
    readonly effect: DirectionSymbol;
}
export interface OutputRule {
    readonly rule: string;
    readonly quote: string;
    readonly kind: 'forbid' | 'require';
    readonly source: string;
}
/** 符号表九行（`人格原型库.md` L482–L490；**顺序＝原文表内顺序**）。 */
export declare const DIRECTION_SYMBOLS: readonly SymbolRow[];
/** §4.6 驱动汇总的**行**（`变量定义.md` L1125–L1139，15 行，原文顺序）。 */
export declare const DRIVER_ROWS: readonly string[];
/** §4.6 驱动汇总的**列**（L1123 表头六项，原文顺序）。 */
export declare const DRIVER_COLUMNS: readonly string[];
/** 表内**方向格**（只登记方向，不填数；空格＝L1142「没有直接影响」，**不登记**）。 */
export declare const DRIVER_CELLS: readonly DriverCell[];
/** §3.8 输出纪律五条（`变量定义.md` L822–L826；**不可调**）。 */
export declare const OUTPUT_DISCIPLINE: readonly OutputRule[];
/** 一条违例（{@link assertParamVariableTables} 的判据材料）。 */
export interface TableViolation {
    readonly where: string;
    readonly why: string;
    readonly source: string;
}
/** 判据 A：符号表＝九行、符号/出处**恰一处**；`provisional` 项**不得**带任何数值。 */
export declare function symbolTableViolations(rows?: readonly SymbolRow[]): readonly TableViolation[];
/** 判据 B：§4.6 表——行/列**不越名册**、方向**只在符号表词汇内**、一格**恰一条**、空白格**不登记**。 */
export declare function driverTableViolations(cells: readonly DriverCell[], rows?: readonly string[], cols?: readonly string[], vocab?: readonly string[]): readonly TableViolation[];
/** 判据 C：输出纪律——`forbid` 命中即违例；`require` 由调用方给 `satisfied`，缺失即违例。 */
export declare function outputDisciplineViolations(text: string, satisfied: (rule: OutputRule) => boolean, rules?: readonly OutputRule[]): readonly TableViolation[];
/** 有违例 ⇒ **抛错**（三张表任何一条不符即报错）。 */
export declare function assertParamVariableTables(violations: readonly TableViolation[]): void;
