/** 读出来的两样：整份 `self` 原文串 ＋ 提示词那一行（空槽 ⇒ 都是 `null`）。 */
export interface SelfViewReading {
    /** 逐条原文用「；」连接（`null`＝槽位空，**不是**「读不到」）。 */
    readonly self: string | null;
    /** 提示词那一行（`null` ⇒ 整行不渲染）。 */
    readonly line: string | null;
    /** 本轮取用的条目 id（读数／对账用）。 */
    readonly ids: readonly string[];
}
/**
 * **组「她怎么看自己」**：`self` 槽位 → `{self, line, ids}`。
 *
 * 每条都过 `readCurrentIdentity`（只读投影，不解析内容、不判可变性档）；一条都没有 ⇒ `{self:null,line:null,ids:[]}`。
 */
export declare function selfViewOfStatements(raw: unknown): SelfViewReading;
