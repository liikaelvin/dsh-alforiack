/**
 * core/expression-dimensions.ts —— **表达六维的形状与基线表**（自 `core/expression.ts` 按职责分出；`fix-lines`：400 行红线）
 *
 * 出处：`变量定义` §3.1–§3.6；键名与顺序经 Lead 任务单 task-22 / L-19 转达。
 *
 * ## ★ 注入形态（L-19）
 * 只输出「**编号＋名称＝数值**」六行（**顺序即下表顺序**）；
 * **不携带任何定性解释**，也**不出现「高/低」这类标签**。
 * ⇒ 渲染函数只做字符串拼接，没有任何判断数值含义的分支。
 *
 * ## ★ 形状对齐（task-22 要点 3）
 * 每维带一个 `kind`：`interval`（句长·两端）/ `scalar`（四个标量）/ `selector`（称呼·三选一）。
 * 渲染方式各不相同 —— 它们**不是同一种数**。
 *
 * ⚠️ 本文件只装**形状表与基线表**（①④⑤⑥ 那几张）；渲染出口与 ②③⑦⑧⑨ 的判据仍在 `core/expression.ts`，
 * 由它 `export *` 出去（**对外符号面不变**）。
 */
import type { AddressFormChoice, BaselineSourceKind, ExpressionDimensionGroup, ExpressionProfile } from '../types/expression.js';
/** 维度的形状种类。 */
export type DimensionKind = 'interval' | 'scalar' | 'selector';
/** 形态校验失败（不是数值越界，是**形状**不对）。 */
export declare class ExpressionShapeError extends Error {
    constructor(message: string);
}
/**
 * **称呼的三路选项名**（唯一来源） —— 取自类型层的 `AddressFormChoice` 联合。
 * 出处原样句：`术语表.md` L271–273「**`exp_address_form` 不是有序档位。**」；
 * `定义层.md` L646「**所以它不是一个从远到近的标量，而是一个三路选择器。**」（＝ ②／R8）。
 */
export declare const ADDRESS_FORM_CHOICES: readonly AddressFormChoice[];
/** 一条维度的完整规格：编号、正式键名、形状、以及**它自己的渲染方式**。 */
export interface DimensionSpec {
    /** 注入里的编号（1–6）。 */
    readonly index: 1 | 2 | 3 | 4 | 5 | 6;
    /** **正式键名** —— 逐字进入注入。 */
    readonly name: string;
    /** 形状种类。 */
    readonly kind: DimensionKind;
    /** 按本维的形状渲染**数值部分**（不含编号与名称）。 */
    readonly render: (profile: ExpressionProfile) => string;
}
/**
 * **正式键名与顺序的唯一来源**（六个维度，顺序即数组顺序）。
 * 出处：`变量定义` §3.1–§3.6。改动这里即改动整个注入形态。
 */
export declare const EXPRESSION_DIMENSIONS: readonly DimensionSpec[];
/** 维度个数（校验用：必须是六维）。 */
export declare const EXPRESSION_DIMENSION_COUNT: number;
/** 状态断面第一行：块名（不是对数值含义的解释）。 */
export declare const EXPRESSION_BLOCK_LABEL = "\u8868\u8FBE\u516D\u7EF4:";
/**
 * ★ **形状分组表**（未见·表达 ①）：**六行，每行一个 `[分组, 键名]`**。
 *
 * 口径（原样句）：`施工决策.md` **L701–706**「**`表达六维` 不是六个数**」——
 * 「**五个连续量 + 一个「句长」区间 + 一个「称呼」三路选择器**」（＝ F1；
 * `app/reports/qa-expr-framework-rounds.md` §2.1）。
 * 分组名与行的键名**都从 `EXPRESSION_DIMENSIONS` 现算**（同源，不另写字面量）；
 * 分组**不是新取值**：它就是「哪种数」，不含阈值/系数/样本量。
 *
 * ⚠️ **计数口径两种，别混**（只报不改）：
 * - **资产口径**：连续量 `5`（＝非选择器维）＋ 区间 `1` ＋ 选择器 `1`；
 * - **本表 `kind` 口径**：`标量 4`（动作密度/比喻温度/自我暴露/主动）＋ `区间 1` ＋ `选择器 1`。
 *   差异在**「区间维算不算标量」的措辞**：`变量定义.md` L556「### 二、五个标量 + 一个模式选择器」
 *   把句长区间也算进「五个标量」里（故不出现区间一词），而本表的 `kind` 把区间**另立一类**。
 */
export declare const DIMENSION_GROUPS: readonly (readonly [ExpressionDimensionGroup, string])[];
/** 形状分组校验（未见·表达 ①）：分组表**必须恰六行**且逐行与维度表同序同名。不满足即**抛**。 */
export declare function validateDimensionGroups(dimensions?: readonly DimensionSpec[]): true;
/** 六行 `[来源类, 键名]`（顺序＝维度表顺序；称呼行说的是**三阈值**的来源类）。 */
export declare const BASELINE_SOURCE_KINDS: readonly (readonly [BaselineSourceKind, string])[];
/** 基线来源分类校验（未见·表达 ④）：恰六行、与维度表**同序同名**、`D` 五 ＋ `I` 一、且 `I` 只落在**选择器**维。不满足即抛。 */
export declare function validateBaselineSourceKinds(rows?: readonly (readonly [BaselineSourceKind, string])[]): true;
/**
 * ★ **五个标量基线的驱动源**（未见·表达 ⑤；`spec-expression-derivation.md` §2 第 7 条）。
 *
 * 口径（原样句 · 位点逐字）：`变量关系表.md` **L446**「| 自我暴露基线 | **D** —— 驱动源是 `aff_attach_avo`(I) |」；
 * **L447**「| 句长基线 | **D** —— 驱动源是唤醒静息值（本身是 D） |」；**L449**「| 比喻温度基线 | **D** —— 驱动源是效价基线（D） |」；
 * **L450**「| 主动行为基线 | **D** —— 驱动源是 `aff_attach_avo` + `aff_intimacy` |」；
 * `人格分类.md` **L202**「**表达基线**——句长基线与动作密度基线由**唤醒静息值**（由十维静息值算出）定」。
 * 只登记**驱动源的名字**（一个换算值/系数都不填：形状与刻度未载，见 `spec-expression-derivation.md` §4 第 1 行）。
 */
export declare const BASELINE_DRIVER_NAMES: readonly (readonly [string, readonly string[]])[];
/** 基线驱动源校验（未见·表达 ⑤）：恰五行（＝非选择器维）、与维度表**同序同名**、每行非空、**不含数字**、且**称呼缺席**。不满足即抛。 */
export declare function validateBaselineDrivers(rows?: readonly (readonly [string, readonly string[]])[]): true;
/**
 * **驱动表不进指导**（未见·表达 ⑥；`spec-expression-derivation.md` §2 第 2 条）。
 *
 * 口径（原样句）：`变量定义.md` **L580**「**驱动表从来不该出现在给模型的上下文里。**」
 * ⇒ 给模型的上下文（= 本模块渲染出的文本）里**不得出现任何上游量键名**；出现即抛。
 */
export declare function validateNoDriverLeak(text: string): true;
/** 三路选择器校验（未见·表达 ②）：**恰三路选项名**，且**不接数值**（不是有序档位）。不满足即**抛**。 */
export declare function validateAddressSelector(): true;
