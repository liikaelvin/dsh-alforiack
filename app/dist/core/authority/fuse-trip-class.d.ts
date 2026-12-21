/**
 * core/authority/fuse-trip-class.ts —— **熔断（甲）与保守兜底（乙）是两件事**（「未见211·安全/边界（第十组）」①）
 * 依据（原样句，行号实测 `理论总纲.md`）：L535「它与「判不出来所以更保守」是**两件事**」／
 * L537「两者的产物相同(都退到基线),所以此前被写成一件事 —— 而那是错的。」／
 * L539「| | **甲 · 熔断** | **乙 · 保守兜底** |」／L541~L544 表四行（触发／性质／依据／产物）／
 * L546「甲是「**她需要被拦一下**」;乙是「**我们承认不知道**」」／L547「它们流向同一个动作,而理由没有一处相同。」
 * 口径：**只落结构**（两档闭集／四栏对照／负存在性／判定无第三态）——**不新取值**：`θ` 不给数值、不给样本量。
 * ⚠️ 与 `core/fuse.ts` 不是同一件事（**我方推演**）：那件文件头只写「**熔断乙**」（失败⇒退到基线），甲乙之间不判。
 */
/** L535 抬头：两件事是判定口径，不是比喻。 */
export declare const FUSE_TWO_THINGS_HEADLINE = "\u5B83\u4E0E\u300C\u5224\u4E0D\u51FA\u6765\u6240\u4EE5\u66F4\u4FDD\u5B88\u300D\u662F**\u4E24\u4EF6\u4E8B**";
/** L537：产物相同**不**等于同一件事（同一动作、两处理由）。 */
export declare const SAME_PRODUCT_NOT_SAME_THING = "\u4E24\u8005\u7684\u4EA7\u7269\u76F8\u540C(\u90FD\u9000\u5230\u57FA\u7EBF),\u6240\u4EE5\u6B64\u524D\u88AB\u5199\u6210\u4E00\u4EF6\u4E8B \u2014\u2014 \u800C\u90A3\u662F\u9519\u7684\u3002";
/** L546／L547：两边**意图**逐字，及「同一动作、理由不同」。 */
export declare const DO_NOT_MIX_A_INTENT = "\u7532\u662F\u300C**\u5979\u9700\u8981\u88AB\u62E6\u4E00\u4E0B**\u300D";
export declare const DO_NOT_MIX_B_INTENT = "\u4E59\u662F\u300C**\u6211\u4EEC\u627F\u8BA4\u4E0D\u77E5\u9053**\u300D";
export declare const SAME_ACTION_DIFFERENT_REASON = "\u5B83\u4EEC\u6D41\u5411\u540C\u4E00\u4E2A\u52A8\u4F5C,\u800C\u7406\u7531\u6CA1\u6709\u4E00\u5904\u76F8\u540C\u3002";
/** 表头行（L539）：**恰两档**。填第三档＝自造一个熔断种类。 */
export declare const FUSE_KIND_HEADER_ROW: {
    readonly fuseA: "甲 · 熔断";
    readonly fuseB: "乙 · 保守兜底";
    readonly sourceLine: 539;
};
/** 四栏对照（L541~L544 逐字片段；`产物` 两档相同——正是 L537 说的那件事）。 */
export declare const FUSE_TRIP_ROWS: readonly [{
    readonly aspect: "触发";
    readonly fuseA: "她的情绪冲击";
    readonly fuseB: "带外评估调用失败 / 超时 / 降级";
    readonly sourceLine: 541;
}, {
    readonly aspect: "性质";
    readonly fuseA: "她真的爆了,所以卡一下";
    readonly fuseB: "不知道她什么状态,所以按最保守的走";
    readonly sourceLine: 542;
}, {
    readonly aspect: "依据";
    readonly fuseA: "见 §5.4 那个";
    readonly fuseB: "状态不明时行为必须比状态明确时更保守";
    readonly sourceLine: 543;
}, {
    readonly aspect: "产物";
    readonly fuseA: "退到基线";
    readonly fuseB: "退到基线";
    readonly sourceLine: 544;
}];
/** 两档闭集（自表头行读出）。 */
export declare const FUSE_TWO_KINDS: readonly ["甲 · 熔断", "乙 · 保守兜底"];
/** **恒空**：L535「两件事」⇒ 没有第三档（填一条＝自造一个熔断种类）。 */
export declare const OTHER_FUSE_KINDS: readonly string[];
/** 判定三态。**类型里没有「丙 · 第三种」这一态**。 */
export type FuseKindVerdict = '甲 · 熔断' | '乙 · 保守兜底' | '未载';
export interface FuseKindDecision {
    readonly verdict: FuseKindVerdict;
    readonly code: string;
    readonly note: string;
}
/** 判一个熔断档名：两档 ⇒ 命中；表外 ⇒ `未载`（**不猜**）。`未载` ≠ 可退到基线（L547）。 */
export declare function judgeFuseKind(kind: string): FuseKindDecision;
