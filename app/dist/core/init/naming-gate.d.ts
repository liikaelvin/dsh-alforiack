/**
 * core/init/naming-gate.ts —— §5.5.3「**三条不许**」的入库前声明面
 *
 * 出处(原样句):`初始化清单.md` L348「**★ 三条不许**(Lead 判):**不许出现第二套命名** ·
 * **不许新开一套前缀**(沿用 `emo_`/`aff_`/`appr_`/`exp_`/… 那套)· **不许为"凑满 29 个好看的名字"而造名。**」/
 * L340「★ **这一列不"拼","登"。** 标识符必须**能追到** `术语表.md` 的一行;」。
 * 三态:设计片 `design-code-init-list.md` §三-3 记「**与 §5.5.3「不许出现第二套命名」直接冲突**」(未见)。
 * ⚠️ 「那一套前缀」的**清单本身不落常量**:前缀集由**调用方**给(一般取自定界块),本文件只判「在不在集合里」。
 */
/** 标识符**根**(首个 `_` 之前)的**既用集**;⚠️ 与块内标识符的前缀集逐字相同,本文件不自造。 */
export declare const BLOCK_IDENTIFIER_ROOTS: readonly string[];
/** 标识符形态:L293「**第 2 列为标识符,它必须唯一**」＋ L348 根集。 */
export declare function assertIdentifierConventions(ids: readonly string[], roots?: readonly string[], source?: readonly string[]): readonly string[];
/**
 * 「**不许为"凑满 29 个好看的名字"而造名**」的**声明面**:每个标识符须带一条**可追的出处**
 * (L340「必须**能追到** `术语表.md` 的一行」)—— 缺出处即 L348 第三不许。
 */
export interface IdentifierRegistration {
    readonly id: string;
    readonly registeredAt?: string;
}
export declare function assertRegisteredNames(rows: readonly IdentifierRegistration[]): readonly string[];
