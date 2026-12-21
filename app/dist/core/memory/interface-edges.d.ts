/**
 * core/memory/interface-edges.ts —— **§8.1 三条跨模块接口的方向（且本模块没有一条直接写情绪的边）**
 * （`记忆系统.md` L427–L431／L488–L491）
 *
 * ## 出处（原样句）
 * L429「| 一 | **冲击事件 → 生成长期记忆** | 感情 → 记忆 |」；L430「| 二 | **记忆 → 评价注入** | 记忆 → 评价 |」；
 * L431「| 三 | **被注意到的世界事件 → 记忆候选** | 世界 → 记忆 |」；
 * L490「> > **正确的是前者**:记忆进的是**评价**(即情绪来源里的「记忆注入」),**情绪再由评价产生**。」；
 * L491「> > **本模块没有一条直接写情绪的边。**」
 *
 * ## 本文件补的是什么
 * 改前：`grep -rn "直接写情绪|记忆→评价|记忆候选" app/src` ⇒ **0 命中** ⇒ 三条边的**方向**无处可查：
 * 调用方可以把「记忆 → 情绪」当直连边接上，也可以自造第四条边，**代码不报错**。
 * 现在：`requireMemoryInterface(from, to)` 只**登记核对**，**不建立任何写入路径**（不是写入口）。
 *
 * ## 数值纪律（R9）
 * 本文件**不含任何数值**：三条边的「方向」两栏是资产 L429–431 的原样字面，行号只作出处标注。
 */
/** 三条跨模块接口（L429–431 逐行照抄；`line` 只作出处标注）。 */
export declare const MEMORY_INTERFACE_EDGES: readonly [{
    readonly name: "冲击事件 → 生成长期记忆";
    readonly from: "感情";
    readonly to: "记忆";
    readonly line: 429;
}, {
    readonly name: "记忆 → 评价注入";
    readonly from: "记忆";
    readonly to: "评价";
    readonly line: 430;
}, {
    readonly name: "被注意到的世界事件 → 记忆候选";
    readonly from: "世界";
    readonly to: "记忆";
    readonly line: 431;
}];
/** L491 的禁令原样（本模块没有一条直接写情绪的边）。 */
export declare const NO_DIRECT_EMOTION_EDGE = "\u672C\u6A21\u5757\u6CA1\u6709\u4E00\u6761\u76F4\u63A5\u5199\u60C5\u7EEA\u7684\u8FB9";
/** L490 的口径消歧原样（记忆进的是评价，情绪再由评价产生）。 */
export declare const MEMORY_TO_APPRAISAL_NOTE = "\u8BB0\u5FC6\u8FDB\u7684\u662F\u8BC4\u4EF7(\u5373\u60C5\u7EEA\u6765\u6E90\u91CC\u7684\u300C\u8BB0\u5FC6\u6CE8\u5165\u300D),\u60C5\u7EEA\u518D\u7531\u8BC4\u4EF7\u4EA7\u751F";
/**
 * 核对一条记忆侧接口的**方向**是否在 L429–431 的三条之内。
 *
 * - `记忆 → 情绪` ⇒ **抛错**（L490／L491：那条边不存在，须写成 `记忆 → 评价`）；
 * - 三条之内 ⇒ 原样返回边名；
 * - 其余（含自造的第四条边）⇒ **抛错**（不静默放过）。
 *
 * **不是写入口**：只判不收，不写记忆库、不改任何状态。
 */
export declare function requireMemoryInterface(from: string, to: string): string;
