/**
 * core/authority/fuse-quiet-not-broken.ts —— **熔断的外观是安静、不是异常**（「未见211·安全/边界（第十二组）」③）
 * 依据（原样句，行号实测 `理论总纲.md`）：L605／L607／L622／L623／L624／L626／L627。
 * 口径：**只落结构**（外观闭集恰 1／「异常」恒空／判定无「异常」态）——不新取值、不判语义。
 */
/** L622：为什么这条描述重要——熔断是**系统故障**时的形态。 */
export declare const QUIET_NOT_BROKEN_HEADLINE = "**\u4E3A\u4EC0\u4E48\u8FD9\u6761\u63CF\u8FF0\u91CD\u8981**:\u7194\u65AD\u662F\u7CFB\u7EDF\u6545\u969C\u65F6\u7684\u5F62\u6001,";
/** L605／L607：她说「没事」，不是装，是只剩底色。 */
export declare const BOTTOM_LAYER_QUOTES: readonly [{
    readonly slot: "自述";
    readonly quote: "你问她怎么了,她会说**没事**。";
    readonly sourceLine: 605;
}, {
    readonly slot: "底色";
    readonly quote: "**这不是她在装。是她在这一段时间里,只剩下了底色。**";
    readonly sourceLine: 607;
}];
/** L623~L624：故障时她**必须仍然是她**（不是一台坏掉的机器）。 */
export declare const STILL_HERSELF_ROWS: readonly [{
    readonly clause: "不能像坏掉的机器";
    readonly quote: "**但她在其中不能表现得像一台坏掉的机器**——";
    readonly sourceLine: 623;
}, {
    readonly clause: "仍是那一层她";
    readonly quote: "她必须仍然**是她**,只是**最不依赖当下、最不冒险的那一层她**。";
    readonly sourceLine: 624;
}];
/** L626：外观闭集——**恰「安静」一条**。 */
export declare const APPEARANCE_MODES: readonly ["安静"];
/** **恒空**：另一栏「异常」（填一条＝把故障显形，L627 判为最不安全）。 */
export declare const OTHER_APPEARANCE_MODES: readonly string[];
/** L627 判据原话：看起来不像人的设计，恰恰是最不安全的。 */
export declare const UNHUMAN_IS_UNSAFE = "**\u4E00\u4E2A\u5728\u6545\u969C\u65F6\u770B\u8D77\u6765\u4E0D\u50CF\u4EBA\u7684\u8BBE\u8BA1,\u6070\u6070\u662F\u6700\u4E0D\u5B89\u5168\u7684\u3002**";
/** 判定两态。**类型里没有「异常」这一态**。 */
export type QuietAppearanceVerdict = '安静' | '未载';
export interface QuietAppearanceDecision {
    readonly verdict: QuietAppearanceVerdict;
    readonly code: string;
    readonly mode: string;
}
/** 判外观：只有在闭集里 ⇒ `安静`；表外（含「异常」）⇒ `未载`（**不猜**）。 */
export declare function judgeQuietAppearance(mode: string): QuietAppearanceDecision;
