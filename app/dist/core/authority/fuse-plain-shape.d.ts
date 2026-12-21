/**
 * core/authority/fuse-plain-shape.ts —— **熔断的自然语言描述：她回到最平常的样子**（「未见211·安全/边界（第十二组）」①）
 * 依据（原样句，行号实测 `理论总纲.md`）：L592 标题「### 自然语言描述」／L594／L596／L597／L598／L599。
 * 口径：**只落结构**（五行常态／第六行恒空／判定无「冷淡」态）——**不新取值**。
 */
/** L592 标题：这一节说的是**样子**，不是机制。 */
export declare const PLAIN_SHAPE_HEADLINE = "### \u81EA\u7136\u8BED\u8A00\u63CF\u8FF0";
/** L594~L599 常态五行（`quote` 逐字对各自行）。 */
export declare const PLAIN_SHAPE_ROWS: readonly [{
    readonly aspect: "样子";
    readonly quote: "她回到了最平常的样子。";
    readonly sourceLine: 594;
}, {
    readonly aspect: "关系";
    readonly quote: "不是冷淡,也不是疏远——她仍然回应你,仍然在。";
    readonly sourceLine: 596;
}, {
    readonly aspect: "起伏";
    readonly quote: "那些起伏没有了";
    readonly sourceLine: 597;
}, {
    readonly aspect: "句长";
    readonly quote: "不再因为高兴而变长,也不再因为难过而变短。";
    readonly sourceLine: 598;
}, {
    readonly aspect: "主动";
    readonly quote: "她不再主动找话题,不再追问,不再说一句索取确认的话。";
    readonly sourceLine: 599;
}];
/** 方面闭集（自五行读出）：**恰 5**。 */
export declare const PLAIN_SHAPE_ASPECTS: readonly ["样子", "关系", "起伏", "句长", "主动"];
/** **恒空**：第六个方面（填一条＝多出一个"熔断时的样子"）。 */
export declare const OTHER_PLAIN_ASPECTS: readonly string[];
/** 判定两态。**类型里没有「冷淡」这一态**（L596 明说不是冷淡）。 */
export type FusePlainVerdict = '最平常' | '未载';
export interface FusePlainDecision {
    readonly verdict: FusePlainVerdict;
    readonly code: string;
    readonly quote: string;
}
/** 读一行：方面在五行内 ⇒ 该行原话；表外 ⇒ `未载`（**不猜、不回落成「冷淡」**）。 */
export declare function readPlainShape(aspect: string): FusePlainDecision;
