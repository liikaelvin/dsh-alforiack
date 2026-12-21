/**
 * core/init/prose-events.ts —— 自由散文 → **初始记忆事件**（按事件分割，**不硬造**）
 *
 * 口径（所有者逐字）：「自由散文描述部分按照事件分割进入初始记忆」。
 * 一条事件＝时间／地点／人物／发生了什么；四要素**齐**才成一条事件，缺一即进 `leftovers`。
 * 不补默认值、不编地点/人物、不拆分改写原文：`quote` 恒为原始段落，`what` 只取其中带动作的句子。
 * 时间口径：用户写「去年冬天」就**原样存相对字符串**，本文件不做任何绝对日期换算。
 * 边界：纯函数，无 I/O、不落盘、不调模型；判定是字面规则，抽不出的不猜。
 */
export interface ProseEvent {
    readonly time?: string;
    readonly place?: string;
    readonly people?: string;
    readonly what: string;
    readonly feeling?: string;
    readonly quote: string;
}
export interface ProseSplit {
    readonly events: readonly ProseEvent[];
    readonly leftovers: readonly string[];
}
/** 一段散文 → 事件与残留（**四要素不齐即不产事件**）。 */
export declare function splitEvents(prose: string): ProseSplit;
