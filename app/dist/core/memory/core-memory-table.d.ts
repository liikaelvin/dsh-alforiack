/**
 * core/memory/core-memory-table.ts —— **核心记忆表（≤ 5 条）**（`记忆系统.md` L143–148／L470–478／L731–740）
 *
 * ## 出处（原样句）
 * L143「> ### 内部通路:核心记忆表是本模块**自己的**一张表」；L146「> **核心记忆表(≤ 5 条)→ 成长值(⚙派生)→ 实际底色**。」；
 * L477「| 一 | **核心记忆表(≤ 5 条)** | **冲击生成 / 替换核心记忆时** | 判断"这件事够不够格成为核心"、以及该换掉哪一条 |」；
 * L478「| 二 | **核心记忆表(≤ 5 条)** | **成长值重算时** | 成长值 = 各条携带的 29 维偏移之和(§九·五) |」；
 * L731「## 11.3 核心记忆上限 ≤ 5 条」；L735「**超出时需要降级或替换**,而那一刻本身就是一个戏点:」；
 * L739「> **实现提示**:核心记忆的替换**应当是模型决定,不是自动按分数淘汰**——」。
 * ## 数值纪律（R9）
 * 「≤ 5 条」＝**已载**（L146／L477／L478／L731 **四处同值**）⇒ 照抄，**不自定**；本文件**无其它数值常量**。
 * ## 本文件补的是什么
 * 改前：核心记忆表只有**初始化侧**的空表断言（`core/init/core-memory-empty.ts`；`impl-miss-init2.md:120` 自注
 * 「『≤ 5 条』本件**未落为上限常量**……上限与成长值机制的落点不在本单写域」）⇒ §8.3 两次**内部读**与上限校验**无落点**。
 * 现在：`readCoreMemoryTable` 只**读**（登记读因 ＋ 上限校验）；`requireModelDecidedReplacement` 只**判**。
 * **两者都不是写入口**：不写状态、不建表、不动 `MemoryEntry`。
 */
export declare const CORE_MEMORY_LIMIT_MAX = 5;
/** §8.3 登记过的**两次**内部读（第 3 列原样字面，L477／L478）。 */
export declare const CORE_MEMORY_READ_REASONS: readonly ["冲击生成/替换核心记忆时", "成长值重算时"];
export type CoreMemoryReadReason = (typeof CORE_MEMORY_READ_REASONS)[number];
export declare const CORE_MEMORY_IS_OWN_TABLE_NOTE = "\u6838\u5FC3\u8BB0\u5FC6\u8868\u662F\u672C\u6A21\u5757\u81EA\u5DF1\u7684\u4E00\u5F20\u8868";
export declare const CORE_MEMORY_REPLACEMENT_RULE = "\u6838\u5FC3\u8BB0\u5FC6\u7684\u66FF\u6362\u5E94\u5F53\u662F\u6A21\u578B\u51B3\u5B9A,\u4E0D\u662F\u81EA\u52A8\u6309\u5206\u6570\u6DD8\u6C70";
export declare const CORE_MEMORY_MODEL_DECIDER = "\u6A21\u578B";
/** 核心记忆表的一行（本模块**自己的**表；不是 `MemoryEntry` 的子类型）。偏移向量由模型给出（L605），**维数不写死**。 */
export interface CoreMemoryRow {
    readonly id: string;
    readonly offsetVector?: readonly number[];
}
/** 一次「读核心记忆表」的留档。 */
export interface CoreMemoryReadOutcome {
    readonly readReason: CoreMemoryReadReason;
    readonly ids: readonly string[];
    readonly readCount: number;
    readonly limitMax: number;
    readonly registryNote: string;
}
/** 读一次核心记忆表（**只读**）。拒收（**真报错**）：条数 > 上限／读因未登记／id 空／id 重复。 */
export declare function readCoreMemoryTable(table: readonly CoreMemoryRow[], readReason: string): CoreMemoryReadOutcome;
/** 判定一次核心记忆**替换**是否为模型决定（L739）。**不是写入口**：只判不收。 */
export declare function requireModelDecidedReplacement(decision: {
    readonly by: string;
    readonly rationale: string;
}): string;
