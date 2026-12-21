/**
 * memory.ts —— **记忆系统 ＋ 日记系统**的形状(纯类型)
 *
 * 出处:`team/spec-stage5.md` §1(范围)、§2.1(隔一段能想起)、§2.2(24h 触发)、§2.3(断档三态)、§4(边界)。
 *
 * ⚠️ **数值纪律**:检索阈值、统一初始激活值、遗忘曲线参数、使用增益 ——
 *   **文档未载(待回查确认)** ⇒ 一律为**测试输入 · 非产品数值**,由夹具传入,代码内**没有默认值**。
 *
 * 本文件是**纯类型**:没有 `const` / `function` / `class`,没有可求值语句。
 *
 * ⚠️ **暂态可选字段**(本单 `impl-memory-partial`):`MemoryEntry.memoryType` 与 `MemoryEntry.importance`
 *   是资产 L195–196(三值枚举)与 L218(重要性)的**形态落点**,但现有两个生产写入点
 *   (`cli/stage5.ts` L105、`core/plugin/host.ts` L221)在本单写域之外 ⇒ 只能先**可选**;
 *   强制它们＝**待接线未决项**(见 `app/reports/impl-memory-partial.md`)。
 *
 * ⚠️ **第二批暂态可选字段**(本单 `c-batch5`):`MemoryEntry.associationTags`
 *   与 `MemoryConfig.{spreadingAmount,associationStrength,retrievalNoiseS}` 是资产
 *   `记忆系统.md` L262–272(扩散激活／检索概率)的**形态落点**;同理先**可选**
 *   (现有构造点在写域外)⇒ 理由与未决项见 `app/reports/impl-mem-emo-partial2.md`。
 */
export {};
//# sourceMappingURL=memory.js.map