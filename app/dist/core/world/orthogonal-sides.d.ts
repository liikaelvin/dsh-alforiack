/**
 * core/world/orthogonal-sides.ts —— 两组标签的**正交切分**与**唯一合看处**
 *
 * 出处（逐字，`世界预设库.md`）：
 * - `世界预设库.md` L21「自由度不来自备选数量,来自两个正交组的乘积。」；
 *   L22「四个自然 × 四个人文 = 十六种地方,而库里只有八个标签。」
 * - `世界预设库.md` L34「切法就是设计者给的那四个字:自然 / 人文。而它们的边界正好是那道门。」
 * - L38–L41 两侧对照表四行（管什么／对应世界系统的表／对应的生活面／事件池）
 * - `世界预设库.md` L43「而两者在**一处**必须合看:过渡空间」；
 *   L45「它是门 —— 人文环境给它名字与家具,自然环境给它"它面对着什么"。」；
 *   L47「所以 `threshold` 的最终形态由组合决定,不由任何一组单独决定。」
 * 只落**结构句**：门内外**内容**（落雨／涨潮／灯塔…）一字不落。
 */
export declare const SIDES: readonly ["自然", "人文"];
export type SideName = (typeof SIDES)[number];
export declare const PRODUCT_FREEDOM_RULE = "\u81EA\u7531\u5EA6\u4E0D\u6765\u81EA\u5907\u9009\u6570\u91CF,\u6765\u81EA\u4E24\u4E2A\u6B63\u4EA4\u7EC4\u7684\u4E58\u79EF\u3002";
export declare const PRODUCT_COUNT_RULE = "\u56DB\u4E2A\u81EA\u7136 \u00D7 \u56DB\u4E2A\u4EBA\u6587 = \u5341\u516D\u79CD\u5730\u65B9,\u800C\u5E93\u91CC\u53EA\u6709\u516B\u4E2A\u6807\u7B7E\u3002";
export declare const SIDE_BOUNDARY_RULE = "\u5207\u6CD5\u5C31\u662F\u8BBE\u8BA1\u8005\u7ED9\u7684\u90A3\u56DB\u4E2A\u5B57:\u81EA\u7136 / \u4EBA\u6587\u3002\u800C\u5B83\u4EEC\u7684\u8FB9\u754C\u6B63\u597D\u662F\u90A3\u9053\u95E8\u3002";
/** L38–L41 四行逐字（每行两侧各一列；机检比较时剥 Markdown 记号）。 */
export declare const SIDE_ROWS: readonly {
    readonly item: string;
    readonly nature: string;
    readonly civic: string;
}[];
export declare const THRESHOLD_SHARED_RULE = "\u800C\u4E24\u8005\u5728\u4E00\u5904\u5FC5\u987B\u5408\u770B:\u8FC7\u6E21\u7A7A\u95F4";
export declare const THRESHOLD_OWNER_RULE = "\u5B83\u662F\u95E8 \u2014\u2014 \u4EBA\u6587\u73AF\u5883\u7ED9\u5B83\u540D\u5B57\u4E0E\u5BB6\u5177,\u81EA\u7136\u73AF\u5883\u7ED9\u5B83\"\u5B83\u9762\u5BF9\u7740\u4EC0\u4E48\"\u3002";
export declare const THRESHOLD_FINAL_RULE = "\u6240\u4EE5 threshold \u7684\u6700\u7EC8\u5F62\u6001\u7531\u7EC4\u5408\u51B3\u5B9A,\u4E0D\u7531\u4EFB\u4F55\u4E00\u7EC4\u5355\u72EC\u51B3\u5B9A\u3002";
/** 归属守卫：`threshold` 的形态须由**两组共同**给出（L47）⇒ 任一侧缺 ⇒ 真抛。 */
export declare function assertThresholdNeedsBoth(civicPart: unknown, naturePart: unknown): void;
/** 组名守卫：两组是 `自然`／`人文`（L34／L38）⇒ 其它名 ⇒ 真抛。 */
export declare function assertSideName(name: string): SideName;
