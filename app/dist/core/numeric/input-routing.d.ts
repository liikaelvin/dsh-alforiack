/**
 * core/numeric/input-routing.ts —— **输入类型分流表（9 行）＋「可多属／可零属」**（只读面 ＋ 结构校验）
 *
 * 出处（逐字，行号指向原句所在行）：
 * - `定义层.md` **L548**「每条输入都要先判断它属于哪一类:」
 * - `定义层.md` **L550**「| 输入类型 | 影响 |」（表头两列）
 * - `定义层.md` **L552–L560** 九行（↓焦虑 2／↓回避 3／↑焦虑 2／↑回避 2）
 * - `定义层.md` **L562**「**同一件事可能同时属于多类,也可能一类都不属于。**」
 *
 * ⚠️ 资产**不给强度、不给权重、不给阈值**：每行只给「类型 → 影响哪个变量 ＋ 方向」⇒
 * 本文件只落结构（方向只落符号），**一个量值都不写**。
 */
/** 影响的方向：资产用 ↓／↑ 两个箭头（本文件只落符号，不落幅值）。 */
export type RoutingDirection = 'down' | 'up';
/** 被影响的变量（id 取自资产用语；`emo` 侧不在本表内）。 */
export type RoutingTargetId = 'aff_attach_anx' | 'aff_attach_avo';
/** 一行：一种输入类型（名逐字取自 L552–L560 首列）。 */
export interface InputRoutingRow {
    /** 输入类型名（逐字，含资产里的空格与加粗记号之外的字面）。 */
    readonly inputId: string;
    readonly targetId: RoutingTargetId;
    readonly direction: RoutingDirection;
    /** 该行原样的影响格（逐字，用于机器对位）。 */
    readonly effect: string;
    readonly sourceLine: string;
}
/** 分流表九行（行序＝L552–L560；同一件事可多属 ⇒ 本表**不去重**为单一映射）。 */
export declare const INPUT_ROUTING_ROWS: readonly InputRoutingRow[];
/** 资产后缀（L562）：分流表**不是**「一类一事」的映射。 */
export declare const INPUT_ROUTING_READING: {
    readonly multiClassAllowed: true;
    readonly zeroClassAllowed: true;
    readonly note: "同一件事可能同时属于多类,也可能一类都不属于。";
    readonly sourceLine: "L562";
};
/** 分流表破了（形状层面，不是缺输入）。 */
export declare class InputRoutingError extends Error {
    constructor(message: string);
}
/** 表头两列（L550 原样）。 */
export declare const INPUT_ROUTING_COLUMNS: readonly string[];
/** 表自检：恰九行、字段非空、`inputId` 无重复、每行的 `effect` 与 `targetId`＋`direction` 同向。 */
export declare function assertInputRoutingTable(rows?: readonly InputRoutingRow[]): number;
/**
 * 覆盖自检：两变量各有**升**有**降**（否则「分流」就退化成一个方向）。
 * 破 ⇒ 抛（真报错）。**不断条数上限**（L562 明写可多属）。
 */
export declare function assertRoutingCoverage(rows?: readonly InputRoutingRow[]): {
    readonly anx: number;
    readonly avo: number;
};
/**
 * 「多属」判据（L562 前半）：同一个输入类型名落**多行**是**允许**的 ⇒ 本函数正常返回行数；
 * 与之相对，`assertInputRoutingTable` 禁止**同名重复**（同名同表即拆行）。这里只判「能否多属」这一口径。
 */
export declare function primaryTargets(inputId: string, rows?: readonly InputRoutingRow[]): readonly RoutingTargetId[];
