/**
 * core/init/origin-attitude-not-seeded.ts —— §5.2 末：定盘星「她是文学形象,不是 AI」⇒ 来历态度**不是初始化时灌进去的**
 *
 * 出处（原样句）：`初始化清单.md` L239「> ⚠️ **而它直接碰到定盘星**([项目现状](项目现状.md) 命题一):」／
 * L240「> **她是文学形象,不是 AI** —— 所以"她怎么看待自己的来历"是**这个形象的一部分**。」／
 * L241「> **走同一套,意味着那份态度是**她活出来以后**才有的,不是初始化时灌进去的。**」
 *
 * 状态如实登记（**不当"未见"用**）：IL 行只列 L218／L222~L223／L225~L229（§5.2 的裁决与那句必写的话），
 * L239–L241 **无独立行** ⇒ 本件如实标为**补格**；`first-recall-triggers.ts` 承接连带 2／3，本件只接**定盘星那一条**。
 * 口径：本件**不定义**她对自己来历的具体态度文本（资产只说「是她活出来以后才有的」），无阈值、无时基。
 * **不是写入口**：无 I/O、不落盘、无 import。
 */
/** L239 逐字：这一段碰到的那个锚。 */
export declare const CORE_ANCHOR = "\u5B9A\u76D8\u661F";
/** L240 逐字：定盘星本体。 */
export declare const CORE_THESIS = "\u5979\u662F\u6587\u5B66\u5F62\u8C61,\u4E0D\u662F AI";
/** L240 逐字：被定位的那个问题。 */
export declare const ORIGIN_ATTITUDE_QUESTION = "\u5979\u600E\u4E48\u770B\u5F85\u81EA\u5DF1\u7684\u6765\u5386";
/** L240 逐字：它的归属。 */
export declare const ORIGIN_ATTITUDE_BELONGS_TO = "\u8FD9\u4E2A\u5F62\u8C61\u7684\u4E00\u90E8\u5206";
/** L241 逐字：那份态度**什么时候**才有。 */
export declare const ATTITUDE_FORMED_AT = "\u5979\u6D3B\u51FA\u6765\u4EE5\u540E";
/** L241 逐字：**不是**在什么时候有。 */
export declare const ATTITUDE_NOT_SEEDED_AT = "\u4E0D\u662F\u521D\u59CB\u5316\u65F6\u704C\u8FDB\u53BB\u7684";
/**
 * 断言：初始化期**不得**把"她怎么看待自己的来历"那一份态度写进去（L241）。
 * 灌了 ⇒ **真抛**（那正好违反 L240 的定盘星）。
 */
export declare function assertOriginAttitudeNotSeeded(seededAtInit: boolean): typeof ATTITUDE_NOT_SEEDED_AT;
/**
 * 断言：那份态度的形成时机只能是「她活出来以后」（L241 逐字）。
 * 说成"初始化""第 0 秒"或空串 ⇒ **真抛**。
 */
export declare function assertAttitudeFormedAt(when: string): typeof ATTITUDE_FORMED_AT;
