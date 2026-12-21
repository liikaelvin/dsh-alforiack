/**
 * core/memory/emotion-memory-lines.ts —— **情绪与记忆之间的三条线**（资产 `记忆系统.md` **L15–35**，§〇·五）
 *
 * ## 出处（原样句）
 * - L19「| **一 · 增益** | **她有多激动,决定了这条记忆有多重** | **一个数**(权重),不是一条数据 |」
 * - L20「| **二 · 标记** | **她当时是什么心情,被打在这条记忆上** | **条目上的两个字段**(见下) |」
 * - L21「| **三 · 共同上游** | **「这事重要吗」这个判断,同时决定了她的情绪与这条记忆的分量** | —— **评价层是共同上游** |」
 * - L25「**文献里"情绪给记忆发一条消息"的说法不存在。**」
 * - L34「**即:评价层判定"这重要/显著",而那个判定既产生了情绪、又设定了记忆的分量、又提供了标记。**」
 * - L35「**不是情绪去找记忆,是它们两个都被同一件事点亮。**」
 * - 判定出处：本节（§〇·五）**未登记**在 `design-code-pending-master.md`／`design-code-memory.md`；
 *   本单先查后写：`grep -rn "三条线|共同上游|编码后|损害" app/src` ⇒ **0 命中**。
 *
 * ## 数值纪律（R9）
 * 本文件**不含任何数值**：「一个数」(权重) 的形状由**调用方**传入，本文件不代拟、不补默认值。
 */
/** 三条线的**名单**（L19–21 表首列原样字面，顺序＝表序）。 */
export declare const MEMORY_EMOTION_LINES: readonly ["一 · 增益", "二 · 标记", "三 · 共同上游"];
export type MemoryEmotionLine = (typeof MEMORY_EMOTION_LINES)[number];
/** 每条线的**产物形状**（L19–21 第三列原样文本，仅去表格竖线）。 */
export declare const LINE_PRODUCT_SHAPES: Readonly<Record<MemoryEmotionLine, string>>;
/** 禁令原样句（L25／L35）：**情绪不得作为一条记忆写入边的来源**。 */
export declare const NO_EMOTION_TO_MEMORY_EDGE = "\u6587\u732E\u91CC\"\u60C5\u7EEA\u7ED9\u8BB0\u5FC6\u53D1\u4E00\u6761\u6D88\u606F\"\u7684\u8BF4\u6CD5\u4E0D\u5B58\u5728(L25);\u4E0D\u662F\u60C5\u7EEA\u53BB\u627E\u8BB0\u5FC6,\u662F\u5B83\u4EEC\u4E24\u4E2A\u90FD\u88AB\u540C\u4E00\u4EF6\u4E8B\u70B9\u4EAE(L35)";
/** 边的**唯一**合法来源（L34：评价层判定「这重要/显著」）。 */
export declare const MEMORY_EDGE_SOURCE = "\u8BC4\u4EF7\u5C42\u7684\u663E\u8457\u6027\u5224\u5B9A";
/**
 * 判据：一条「影响记忆分量／标记」的边，其来源只许是**评价层**（L34）。
 * - 线名不在三条线之内（第四种说法）⇒ **抛错**；
 * - 来源写「情绪」（＝把情绪当成记忆的发送方）⇒ **抛错**（L25 明写这种说法不存在）。
 */
export declare function requireMemoryEdgeSource(line: string, source: string): {
    readonly line: MemoryEmotionLine;
    readonly source: string;
};
