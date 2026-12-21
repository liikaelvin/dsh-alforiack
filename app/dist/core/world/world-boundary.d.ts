/**
 * core/world/world-boundary.ts —— **世界与角色完全分开／两个方向都不直连／世界自身的写入来自墙外**
 * 依据（`世界系统.md`，逐字，落为纯文本＝去 Markdown 强调记号）：
 * L11「世界系统与角色应该完全分开。」；L12「它能做的只有一件事:提供大环境。」；
 * L16「世界系统不做 | 世界系统只做」表；L18–L22 左列五行；L27–L29 出／入两句 ＋「可查的一条断言」；
 * L40「两头都不直连。耦合只发生在感知层。」；L45–L50「两条写入路径」表两行；L52「两条都不经她,也不被她经历」。
 * 零 import；零数值；本件只落**结构**，不含任何量、频次、阈值。
 */
export declare const SEPARATION_RULE = "\u4E16\u754C\u7CFB\u7EDF\u4E0E\u89D2\u8272\u5E94\u8BE5\u5B8C\u5168\u5206\u5F00\u3002";
export declare const ONLY_JOB_RULE = "\u5B83\u80FD\u505A\u7684\u53EA\u6709\u4E00\u4EF6\u4E8B:\u63D0\u4F9B\u5927\u73AF\u5883\u3002";
/** L18–L22 左列五行（世界系统**不**做）。 */
export declare const NO_READ_LIST: readonly ["不读情绪", "不读感情", "不读记忆", "不知道角色是谁", "没有一条路径通向角色"];
export declare const DIRECTION_RULES: readonly ["出——世界没有一条边通向角色。", "入——角色也没有一条边通向世界。"];
export declare const CHECKABLE_ASSERTION = "\u6240\u4EE5\"\u4E16\u754C\u4E0E\u89D2\u8272\u5B8C\u5168\u5206\u5F00\"\u662F\u53EF\u67E5\u7684\u4E00\u6761\u65AD\u8A00,\u4E0D\u662F\u4E00\u53E5\u5B9A\u4F4D\u3002";
export declare const COUPLING_RULE = "\u4E24\u5934\u90FD\u4E0D\u76F4\u8FDE\u3002\u8026\u5408\u53EA\u53D1\u751F\u5728\u611F\u77E5\u5C42\u3002";
export type WritePath = {
    readonly name: string;
    readonly writes: string;
    readonly source: string;
};
/** L49–L50 「两条写入路径」，同序（L45 明写条数＝两条）。 */
export declare const WRITE_PATHS: readonly WritePath[];
export declare const WRITE_BYPASS_RULE = "\u4E24\u6761\u90FD\u4E0D\u7ECF\u5979,\u4E5F\u4E0D\u88AB\u5979\u7ECF\u5386";
export type WritePathName = (typeof WRITE_PATHS)[number]['name'];
/** 表外写入路径 ⇒ 真抛（L45–L50 只列两条）。与 `modulation-paths.ts` 的 `pathOf`（通路表）不同名。 */
export declare function writePathOf(name: string): WritePath;
/** 写入须「不经她」（L52）⇒ 自陈「经她」/「被她经历」⇒ 真抛。 */
export declare function assertWriteBypassesHer(claim: string): void;
/** 读侧边界：情绪／感情／记忆 与五行同名者 ⇒ 真抛（L18–L22 左列）。 */
export declare function assertNoCharacterStateRead(kind: string): void;
/** 边守卫：世界与角色之间无直连边，唯一耦合点＝感知层（L27–L29／L40）⇒ 直连 ⇒ 真抛。 */
export declare function assertNoDirectEdge(from: string, to: string, via: string): void;
