/**
 * core/authority/safety-driver-boundary.ts —— **这一章的边界：安全机制只由写入行为驱动**（「未见211·安全/边界（第十四组）」③）
 * 依据（原样句，行号实测 `理论总纲.md`）：L656「## 六、这一章的边界」／L658「**这一章不描述她。** 它描述的是**围着她的一圈约束**。」／
 * L660「> **安全机制不由剧情驱动,不由情绪驱动,不由关系驱动。**」／L661「> 它只由**写入行为**驱动。」／
 * L664「> **唯有边界是硬的,边界里的一切才可能是真的。**」
 * 口径：**只落结构**（不作为驱动因的闭集恰 3／驱动因恰 1／两侧之外恒空／判定无第三态）——**不新取值**：
 * 写入行为的判定口径、状态差阈值**资产未给** ⇒ 本件**一个都不写**（此处缺依据）。
 *
 * ⚠️ 与 `fuse-safety-reads-no-state.ts`（第十三组③）**不是同一件事**（**我方推演**）：那件落「安全**读取**不依赖状态」；
 *   本件落「安全**由什么驱动**」（写入行为是唯一驱动因，剧情／情绪／关系不是）。
 */
/** L656 抬头：这是「这一章的边界」——不是对"她"的描述。 */
export declare const CHAPTER_BOUNDARY_HEADLINE = "\u8FD9\u4E00\u7AE0\u7684\u8FB9\u754C";
/** L658 范围：这一章描述的是**围着她的一圈约束**（不描述她）。 */
export declare const CHAPTER_SCOPE = "\u56F4\u7740\u5979\u7684\u4E00\u5708\u7EA6\u675F";
/** L660 原句：三类**不是**驱动因的东西（剧情／情绪／关系）。 */
export declare const SAFETY_NOT_DRIVEN_BY = "\u5B89\u5168\u673A\u5236\u4E0D\u7531\u5267\u60C5\u9A71\u52A8,\u4E0D\u7531\u60C5\u7EEA\u9A71\u52A8,\u4E0D\u7531\u5173\u7CFB\u9A71\u52A8\u3002";
/** L660 闭集：**恰 3** 个"不是驱动因"的来源。 */
export declare const NON_DRIVER_SOURCES: readonly ["剧情", "情绪", "关系"];
/** L661 唯一驱动因：**写入行为**。 */
export declare const SAFETY_DRIVER = "\u5199\u5165\u884C\u4E3A";
/** **恒空**：闭集之外的第三个驱动因（填一条＝多一个能驱动安全的口）。 */
export declare const OTHER_DRIVERS: readonly string[];
/** L664 结论：边界是硬的，边界里的一切才可能是真的。 */
export declare const HARD_BOUNDARY = "\u552F\u6709\u8FB9\u754C\u662F\u786C\u7684,\u8FB9\u754C\u91CC\u7684\u4E00\u5207\u624D\u53EF\u80FD\u662F\u771F\u7684\u3002";
/** 判定三态。**类型里没有「多源驱动」这一态**。 */
export type SafetyDriverVerdict = '写入行为' | '不由其驱动' | '未载';
export interface SafetyDriverDecision {
    readonly verdict: SafetyDriverVerdict;
    readonly drives: boolean;
    readonly code: string;
}
/** 判一个候选驱动因：`写入行为`⇒真；剧情／情绪／关系⇒假（**明确不是**）；表外 ⇒ `未载` 且**不默认放行**。 */
export declare function judgeSafetyDriver(source: string): SafetyDriverDecision;
