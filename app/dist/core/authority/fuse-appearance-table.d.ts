/**
 * core/authority/fuse-appearance-table.ts —— **正常 vs 熔断：五栏对照**（「未见211·安全/边界（第十一组）」③）
 * 依据（原样句，行号实测 `理论总纲.md`）：L582 表头「| | 正常 | 熔断 |」／L584~L588 五行／
 * L584「每轮更新」／「**不更新**,只向静息值衰减」；L585「由情绪 + 感情调制」／「**等于基线值**」；
 * L586「结果写入情绪」／「照常产出,**但不写入**」；L587「按状态」／「归到基线(她本来就不主动,现在更不)」；
 * L588「允许("以后我们…")」／「**不做**」。
 * 口径：**只落结构**（栏闭集恰 2／五栏对照／第六栏恒空／判定无第三态）——**不新取值**。
 */
/** L582 表头：只有两栏（正常／熔断）。 */
export declare const APPEARANCE_HEADER_ROW: {
    readonly colNormal: "正常";
    readonly colTrip: "熔断";
    readonly sourceLine: 582;
};
/** L584~L588 五栏对照（`normal`／`tripped` 各自逐字对行）。 */
export declare const APPEARANCE_ROWS: readonly [{
    readonly aspect: "情绪";
    readonly normal: "每轮更新";
    readonly tripped: "**不更新**,只向静息值衰减";
    readonly sourceLine: 584;
}, {
    readonly aspect: "表达六维";
    readonly normal: "由情绪 + 感情调制";
    readonly tripped: "**等于基线值**";
    readonly sourceLine: 585;
}, {
    readonly aspect: "评价";
    readonly normal: "结果写入情绪";
    readonly tripped: "照常产出,**但不写入**";
    readonly sourceLine: 586;
}, {
    readonly aspect: "主动性";
    readonly normal: "按状态";
    readonly tripped: "归到基线(她本来就不主动,现在更不)";
    readonly sourceLine: 587;
}, {
    readonly aspect: "长期判断";
    readonly normal: "允许(\"以后我们…\")";
    readonly tripped: "**不做**";
    readonly sourceLine: 588;
}];
/** 栏闭集（自表头读出）：正常／熔断 —— **恰 2**。 */
export declare const APPEARANCE_COLUMNS: readonly ["正常", "熔断"];
/** **恒空**：第三栏（填一条＝多出一个"半熔断"的形象）。 */
export declare const OTHER_APPEARANCE_COLUMNS: readonly string[];
/** 判定三态。**类型里没有"半熔断"这一态**。 */
export type FuseAppearanceVerdict = '正常' | '熔断' | '未载';
export interface FuseAppearanceDecision {
    readonly verdict: FuseAppearanceVerdict;
    readonly code: string;
    readonly value: string;
}
/** 读一格：栏在闭集内且栏名在五行内 ⇒ 该格原话；否则 ⇒ `未载`（**不猜**）。 */
export declare function readFuseAppearance(aspect: string, column: string): FuseAppearanceDecision;
