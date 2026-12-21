/**
 * core/numeric/appraisal-ranges.ts —— **评价 6 维的范围 ＋ 零语义「混用」**（只读面 ＋ 结构校验）
 *
 * 出处（逐字，行号指向原句所在行）：
 * - `定义层.md` **L724**「| 评价 6 维 | −1 – +1 / 0 – 1 | 混用 |」
 * - `定义层.md` **L726**「**这会造成两件事:**」／**L728**「1. 合成时要做三套归一化,每套都是出错点」
 * - `定义层.md` **L729**「2. **零点的语义不同**:感情的 0 是"无所谓",依恋的 0.5 是"没有这回事"——」
 * - `定义层.md` **L729**「2. **零点的语义不同**:感情的 0 是"无所谓",依恋的 0.5 是"没有这回事"——」
 *   ／**L730**「语义上不一样,数值上也不一样」
 * - `定义层.md` **L720**「| **情绪 10 维** | 0 – 1 | **0 = 该情绪不存在**;**中性 = 十维全接近 0** |」
 *   ＋ **L729**「依恋的 0.5 是"没有这回事"」
 * - `变量定义.md` **L103**「**范围** −1 – +1,0 = 中性(纯信息,如"今天几号")」
 * - `变量定义.md` **L134**「**范围** 0 – 1,0 = 完全意料之中」
 * - 六维 id 逐字取自 `变量定义.md` **L89／L119／L177／L202／L235／L257** 的标题行。
 *
 * ⚠️ 本文件只落**范围形态 ＋ 三套零语义的分别**；
 * **「哪一维用哪个范围」资产写的就是「混用」** ⇒ 本文件**不替它分配**（分配权归所有者）。
 * 表里**没有任何取值**（范围是文本形态，零语义是语义标签）。
 */
/** 零点语义（三套，逐条对应 L721／L103／L134 三处原文 ＋ L729 的「语义不同」）。 */
export type ZeroSemantics = 'existence' | 'signed-neutrality' | 'intensity';
/** 评价范围文本的两种形态（L724 的「−1 – +1 / 0 – 1」两侧）。 */
export declare const APPRAISAL_RANGE_FORMS: readonly string[];
/** 评价六维的 id（逐字取自资产标题行；**不是本文件发明的**）。 */
export declare const APPRAISAL_DIMENSION_IDS: readonly string[];
/**
 * 六维 × 范围形态的表。
 * **六行 `rangeForm` 一律为 `null`**：资产 L724 那一格原文就是「混用」——
 * 本文件**不替所有者分配**「哪一维走哪一种」，故一律留空。
 */
export declare const APPRAISAL_RANGE_ENTRIES: readonly {
    readonly dimensionId: string;
    readonly rangeForm: string | null;
}[];
/**
 * 三套零点语义（L721／L103／L134 逐字；`zeroMeaning` 是**语义**串，不是数）。
 */
export declare const ZERO_SEMANTICS_TABLE: readonly {
    readonly semantics: ZeroSemantics;
    readonly zeroMeaning: string;
    readonly rangeForm: string;
    readonly signedZeroIsNeutral: boolean;
    readonly sourceLine: string;
}[];
/** 「合成时要做的归一化套数」——**由上面三套语义推出来的条数**（L728），不是新取的数。 */
export declare const NORMALIZATION_PASS_COUNT: number;
/** 归一半径：**每套归一化都不得跨零语义复用**（L729–L730「语义上不一样」）。 */
export declare function normalizationScopeIsSingleSemantics(semanticsList: readonly ZeroSemantics[]): boolean;
/** 评价范围面破了。 */
export declare class AppraisalRangeError extends Error {
    constructor(message: string);
}
/** 表自检：恰六维、id 不重复；`rangeForm` 可为 `null`（L724＝「混用」），非空时必须属两种形态。 */
export declare function assertAppraisalRangeTable(entries?: readonly {
    readonly dimensionId: string;
    readonly rangeForm: string | null;
}[]): number;
/** 三套零语义表自检：恰三行、语义互异、每行有出处、带符号范围恰一行且那行零点＝中性。 */
export declare function assertZeroSemanticsTable(rows?: readonly {
    readonly semantics: ZeroSemantics;
    readonly zeroMeaning: string;
    readonly rangeForm: string;
    readonly signedZeroIsNeutral: boolean;
    readonly sourceLine: string;
}[]): number;
