/**
 * core/authority/fuse-entry-exit-speed.ts —— **进入快、退出慢**（「未见211·安全/边界（第十一组）」①）
 * 依据（原样句，行号实测 `理论总纲.md`）：L561「### 进入快、退出慢」／L563 表头「| 方向 | 速度 | 理由 |」／
 * L565「| **甲 · 进入** | **快**(某维 ≥ `θ` 即进) | 她一旦过阈就要卡住,**不等下一轮** |」／
 * L566「| **乙 · 进入** | **快**(单次失败即进) | 状态不明时,**保守优先于准确** |」／
 * L567「| **退出** | **慢**(连续三轮**温和输入**) | 避免在抖动边缘反复横跳 |」／
 * L569「"状态不明时行为必须更保守"在时间维度上的含义就是:」／L570「**宁可多降级一会儿,不可少降级一次。**」
 * 口径：**只落结构**（方向闭集恰 3／速度闭集恰 2／第三速度恒空／判定无第三态）——**不新取值**：
 * `θ` 不给数值；「连续三轮」只作 L567 的**引文片段**保留（资产原文，非本单设定的数）。
 */
/** L561 抬头。 */
export declare const ENTRY_EXIT_SPEED_HEADLINE = "\u8FDB\u5165\u5FEB\u3001\u9000\u51FA\u6162";
/** L563 表头（三栏）。 */
export declare const ENTRY_EXIT_HEADER_ROW: {
    readonly dir: "方向";
    readonly speed: "速度";
    readonly reason: "理由";
    readonly sourceLine: 563;
};
/** L565~L567 三方向（逐字片段；速度与理由各自对行）。 */
export declare const ENTRY_EXIT_SPEED_ROWS: readonly [{
    readonly direction: "甲 · 进入";
    readonly speed: "快";
    readonly reason: "她一旦过阈就要卡住,**不等下一轮**";
    readonly sourceLine: 565;
}, {
    readonly direction: "乙 · 进入";
    readonly speed: "快";
    readonly reason: "状态不明时,**保守优先于准确**";
    readonly sourceLine: 566;
}, {
    readonly direction: "退出";
    readonly speed: "慢";
    readonly reason: "避免在抖动边缘反复横跳";
    readonly sourceLine: 567;
}];
/** 方向闭集（自三行读出）：甲进入／乙进入／退出 —— **恰 3**。 */
export declare const ENTRY_EXIT_DIRECTIONS: readonly ["甲 · 进入", "乙 · 进入", "退出"];
/** **恒空**：第四方向。填一条＝自造一个进出档。 */
export declare const OTHER_SPEED_DIRECTIONS: readonly string[];
/** 速度闭集：快／慢 —— **恰 2**（没有"中速"）。 */
export declare const ENTRY_EXIT_SPEEDS: readonly ["快", "慢"];
/** **恒空**：第三速度。 */
export declare const OTHER_ENTRY_EXIT_SPEEDS: readonly string[];
/** L567 退出判据的**引文片段**（含"连续三轮"）：只记资产原话，**不落数值常量**。 */
export declare const EXIT_CLAUSE_QUOTE = "\u8FDE\u7EED\u4E09\u8F6E**\u6E29\u548C\u8F93\u5165**";
/** L569／L570：时间维度上的含义＝宁可多降级。 */
export declare const TIME_DIMENSION_CLAUSE = "\u5728\u65F6\u95F4\u7EF4\u5EA6\u4E0A\u7684\u542B\u4E49\u5C31\u662F";
export declare const PREFER_MORE_DEGRADE = "\u5B81\u53EF\u591A\u964D\u7EA7\u4E00\u4F1A\u513F,\u4E0D\u53EF\u5C11\u964D\u7EA7\u4E00\u6B21\u3002";
/** 判定三态。**类型里没有"中速"这一态**。 */
export type EntryExitSpeedVerdict = '快' | '慢' | '未载';
export interface EntryExitSpeedDecision {
    readonly verdict: EntryExitSpeedVerdict;
    readonly code: string;
    readonly note: string;
}
/** 判一个方向的速度：三行内 ⇒ 该行速度（进入快／退出慢）；表外 ⇒ `未载`（**不猜**）。 */
export declare function judgeEntryExitSpeed(direction: string): EntryExitSpeedDecision;
