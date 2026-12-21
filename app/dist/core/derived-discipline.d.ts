/**
 * core/derived-discipline.ts —— **派生量三禁令**的可执行形态
 *
 * 出处（原样句）：`派生量与动力学.md` **L18**「**不可写** ｜ …写了就会与来源静默不一致——没有报错,只是行为开始飘」；
 * **L19**「**不可作为「更新」的输入** ｜ …喂给一个已经读了来源的公式 = **同一份证据算两次**」；
 * **L20／L51**「**默认不注入** ｜ …**所以:派生量不进注入包。**」
 *
 * ⚠️ **「哪些量是派生量」不在本文件里**：只收**调用方传入**的判定回函数——不代拟名单、不含任何数值。
 */
/** 三禁令的具名 id 与出处原样句。 */
export type DerivedRuleId = 'D1 不可写' | 'D2 不可作为「更新」的输入' | 'D3 默认不注入';
export declare const DERIVED_RULES: readonly {
    readonly id: DerivedRuleId;
    readonly quote: string;
    readonly source: string;
}[];
/** 一条违例（{@link assertNoDerivedViolation} 的判据材料）。 */
export interface DerivedViolation {
    readonly id: string;
    readonly rule: DerivedRuleId;
    readonly quote: string;
    readonly source: string;
}
/** 禁令一：**写**一个派生量 ⇒ 违例（非派生量 ⇒ `null`）。 */
export declare function checkDerivedWrite(id: string, isDerived: (id: string) => boolean): DerivedViolation | null;
/** 禁令二：派生量**作为「更新」的输入** ⇒ 逐条违例。 */
export declare function checkDerivedUpdateInputs(inputIds: readonly string[], isDerived: (id: string) => boolean): readonly DerivedViolation[];
/** 禁令三：派生量**进注入包** ⇒ 逐条违例。 */
export declare function checkDerivedInjection(injectedIds: readonly string[], isDerived: (id: string) => boolean): readonly DerivedViolation[];
/** 有违例 ⇒ **抛错**（L18 明写「没有报错,只是行为开始飘」正是要拦住的形态）。 */
export declare function assertNoDerivedViolation(violations: readonly DerivedViolation[]): void;
