/**
 * core/memory/ten-dim-tradeoff.ts —— **§〇·五 一处必须记下的取舍：十维里 `emo_arousal` 与负性各维共线**
 * （资产 `记忆系统.md` L61–L64）
 *
 * ## 出处（原样句，逐字）
 * L61「> ⚠️ **而它带出一个必须记下的取舍**:我们的十维里,**`emo_arousal` 与负性各维是共线的**」
 * L62「> (唤起 ≈ 负性各维强度的最大值)。**这不是错,是选择** ——」
 * L63「> **按现行理论,十维是**模拟状态**,不是"人类情绪结构的心理学主张"**」
 * L64「> **但"用十维代替二维"这个取舍要写在明处,否则以后会有人把它当结论引。**」
 *
 * ## 本条补的是什么
 * 改前：`grep -rn -E "共线|取舍要写在明处|模拟状态" app/src/core/memory` ⇒ **0 命中**
 *   （`shock-gain-shape.ts` 只落 L50–L59 的「冲击＝增益函数」；`emotion-memory-lines.ts` 只落 L15–L35 的三条线）
 *   ⇒ 「十维与二维的关系是取舍、十维不是心理学主张、这个取舍必须写在明处」无处可查（代码可把它当结论引，**不报错**）。
 *
 * ## 边界（不越权）
 * 只登记 L61–L64 这一处**取舍的性质与登记要求**；**不登记**十维各自的取值／权重，
 * **不裁**「模拟状态」在别处怎么用；`变量定义.md` 的引用关系本件不复制。
 *
 * ## 数值纪律（R9）
 * **不新增数值常量**：`61/62/63/64` 只是**资产行号**；「十维／二维」是资产**原样字面**，不参与计算。
 */
/** L61 原样：共线这件事本身。 */
export declare const AROUSAL_NEGATIVE_COLLINEAR = "\u6211\u4EEC\u7684\u5341\u7EF4\u91CC,emo_arousal \u4E0E\u8D1F\u6027\u5404\u7EF4\u662F\u5171\u7EBF\u7684";
/** L62 原样：共线的定性（不是错，是选择）。 */
export declare const COLLINEARITY_IS_CHOICE = "\u8FD9\u4E0D\u662F\u9519,\u662F\u9009\u62E9";
/** L63 原样：十维的定位（模拟状态，不是心理学主张）。 */
export declare const TEN_DIM_IS_SIMULATED_STATE = "\u5341\u7EF4\u662F\u6A21\u62DF\u72B6\u6001,\u4E0D\u662F\"\u4EBA\u7C7B\u60C5\u7EEA\u7ED3\u6784\u7684\u5FC3\u7406\u5B66\u4E3B\u5F20\"";
/** L64 原样：登记要求（这个取舍要写在明处）。 */
export declare const TRADEOFF_MUST_BE_STATED = "\u7528\u5341\u7EF4\u4EE3\u66FF\u4E8C\u7EF4\u8FD9\u4E2A\u53D6\u820D\u8981\u5199\u5728\u660E\u5904";
/** L64 原样：不写明的后果。 */
export declare const TRADEOFF_WHY_STATED = "\u5426\u5219\u4EE5\u540E\u4F1A\u6709\u4EBA\u628A\u5B83\u5F53\u7ED3\u8BBA\u5F15";
/** 一次「十维取舍」的申报：是否提到共线、是否定性为选择、是否声称心理学主张、是否写在明处。 */
export interface TenDimTradeoffSpec {
    readonly mentionsCollinearity: boolean;
    readonly statedAsChoice: boolean;
    readonly claimedAsPsychology: boolean;
    readonly tradeoffStated: boolean;
}
/**
 * 十维取舍的核对（L61–L64，**只判不写**）。
 * - 声明十维是「人类情绪结构的心理学主张」⇒ **抛错**（L63）；
 * - 提到共线却把它定性成「错」而不是「选择」⇒ **抛错**（L62）；
 * - 提到共线却没把这个取舍写在明处 ⇒ **抛错**（L64）。
 */
export declare function requireTenDimTradeoff(spec: TenDimTradeoffSpec): TenDimTradeoffSpec;
