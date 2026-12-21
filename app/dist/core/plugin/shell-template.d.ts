/**
 * core/plugin/shell-template.ts —— **功能模块声明的空壳(十行模板)**的机验形态
 *
 * 出处(原样句):`功能模块.md` L276「## 8.4 空壳(以后照着填)」/ L279–L288 十字段 /
 * L248「**每个插件必须交一张这样的表。字段不可省。**」/ L282「core | dsh | other」/
 * L285「fact | notice_material」/ L287「keep | archive | drop」/
 * L257「⚠️ **这一栏出现核心状态量 = 拒绝挂载**」/ L288「← 核心必须仍能跑」。
 * ⚠️「哪些标识符是核心状态量」**由调用方传入** ⇒ `未取值`;本文件**不含任何数值**。
 */
/** 十行次序＝§8.4 L279–L288;`values` 空 ⇒ 散列字段(不判枚举)。 */
export interface ShellField {
    readonly field: string;
    readonly values: readonly string[];
    readonly quote: string;
}
export declare const SHELL_FIELDS: readonly ShellField[];
/** 一条声明(**调用方给**;本文件不代拟内容)。`forbiddenWrites` ＝ 调用方点名的核心状态量。 */
export interface ShellDeclaration {
    readonly fields: Readonly<Record<string, string | readonly string[]>>;
    readonly forbiddenWrites: readonly string[];
}
export interface ShellFinding {
    readonly field: string;
    readonly kind: 'missing' | 'out-of-enum' | 'core-state-write' | 'failure-mode-empty';
    readonly why: string;
}
/** 十行里缺了哪几行。 */
export declare function missingShellFields(fields: ShellDeclaration['fields']): readonly string[];
/** 枚举外的取值(散列字段跳过)。 */
export declare function outOfEnumFields(fields: ShellDeclaration['fields']): readonly ShellFinding[];
/** 判据二(承重墙):`writes` 出现核心状态量 ⇒ 拒;`failure_mode` 不许空。 */
export declare function shellViolations(decl: ShellDeclaration): readonly ShellFinding[];
/** **缺行 或 有违例** ⇒ 抛错(四类各自真报错)。 */
export declare function assertShellDeclaration(decl: ShellDeclaration): void;
