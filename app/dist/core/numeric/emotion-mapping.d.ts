/**
 * core/numeric/emotion-mapping.ts —— **六维 → 八情绪「必要条件」总表**（只读面 ＋ 结构校验）
 *
 * 出处（逐字，行号指向原句所在行；`—` 在资产里就是「不构成必要条件」）：
 * - `变量定义.md` **L294**「| 情绪 | 愉悦性 | 预期性 | 归因 | 可控性 | 应对 | 重要性 |」（表头六列）
 * - `变量定义.md` **L296–L303** 八行（喜悦／悲伤／接纳／厌恶／恐惧／愤怒／惊讶／期待）
 * - `变量定义.md` **L305**「**读法**:每一行列出**必要条件**,不是完整函数。」
 * - `变量定义.md` **L306**「真实的映射还有惯性、记忆注入、感情调制的参与。」
 * - `变量定义.md` **L322**「**关于惊讶的效价**:表里写"任意",意思是——」／**L323**「> **惊讶这一维本身不带好坏。**」⇒ 惊讶行的愉悦性＝「任意」
 *
 * ⚠️ 本文件**只落结构**：行的条数／列名的条数／「必要条件 vs 完整函数」这一口径。
 * 表里**没有数**（值是「高／低／任意」或一个来源名）⇒ 本文件**不取任何数值**。
 * 行上只出现**资产里的中文情绪名**（不发明 id）；「哪一名对应哪个权威 id」由调用方给映射 ⇒ 本文件不裁。
 */
import type { Resolved } from '../../types/numeric.js';
/** 评价六维的列名（L294 表头原样顺序；**列名不是 id**）。 */
export declare const EMOTION_CONDITION_COLUMNS: readonly string[];
/**
 * 必要条件表的一格。
 * - `—` ⇒ `null`（资产原样：**不构成该情绪的必要条件**）；
 * - `任意` ⇒ `'any'`（L322：惊讶不带好坏）；
 * - 其余 ⇒ 字面串（`高`／`低`／`在对方`／`环境或自己`／`环境或未知`）。
 */
export type ConditionCell = string | null;
/** 一行：一种情绪（**资产里的中文名**）的必要条件六元组（逐列对 L294 表头）。 */
export interface EmotionConditionRow {
    readonly emotionName: string;
    readonly sourceLine: string;
    readonly conditions: readonly ConditionCell[];
}
/** 八情绪的必要条件表（行序＝L296–L303；情绪名逐字取自该行）。 */
export declare const EMOTION_CONDITION_ROWS: readonly EmotionConditionRow[];
/** 资产后缀（L305–L306）：这**不是**完整函数。 */
export declare const EMOTION_CONDITION_READING: {
    readonly necessaryOnly: "每一行列出必要条件,不是完整函数";
    readonly additionalInputs: readonly ["惯性", "记忆注入", "感情调制"];
    readonly sourceLine: "L305–L306";
};
/** 表破了（形状层面，不是缺输入）。 */
export declare class EmotionMappingError extends Error {
    constructor(message: string);
}
/** 表自检：恰八行（L296–L303）、每行六格、列名恰对 L294 表头、行号非空；多／少一行即抛。 */
export declare function assertEmotionConditionTable(rows?: readonly EmotionConditionRow[], columns?: readonly string[]): number;
/** 评价六维的**权威标识符**（`变量列表.md` L38–43 原名；列名→id 的对应只此一处）。 */
export declare const APPRAISAL_IDS: {
    readonly pleasantness: "appr_pleasantness";
    readonly expectancy: "appr_expectancy";
    readonly agency: "appr_agency";
    readonly controllability: "appr_controllability";
    readonly coping: "appr_coping";
    readonly importance: "appr_importance";
};
/** 规格 §1.1 的归一特征（F1–F7；`a_env`＝F8 规格取 0，故不出现）。 */
export interface AppraisalFeatures {
    readonly plea: number;
    readonly expe: number;
    readonly aOther: number;
    readonly aSelf: number;
    readonly ctrl: number;
    readonly cope: number;
    readonly impo: number;
}
/** 六维 → 归一特征（`(x+1)/2`／`x` 照规格 §1.1）；缺任一维 ⇒ `undetermined`（不代填）。 */
export declare function appraisalFeatures(appraisal: Readonly<Record<string, number>>): Resolved<AppraisalFeatures>;
/** **评价六维 → 八维推动量**（键＝权威 `emo_*` id；值＝门控乘积 `[0,1]`）。 */
export declare function emotionPushFromAppraisal(appraisal: Readonly<Record<string, number>>): Resolved<Record<string, number>>;
/** 引用层面：行上的情绪名必须出现在**调用方给的权威名单**里，且每名恰一行。 */
export declare function assertEmotionConditionNames(rows: readonly EmotionConditionRow[], authoritativeNames: readonly string[]): number;
