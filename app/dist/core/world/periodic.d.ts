/**
 * core/world/periodic.ts —— **周期量是推导（纯函数·不产生事件）＋「跨过阈值才算注意到的变化」**
 * （`世界系统.md` §7.1 L565／L576／L584）
 *
 * 依据（逐字）：
 * - L565「| 天体与潮汐的周期性变化 | 按各自周期 | **推导**(纯函数,不产生事件) |」
 * - L576「只有**跨过某个阈值**(如潮位越过某条线)时,才算一次**可被注意到的变化**。」
 * - L584「| **潮位 / 月相** | **环境描述(content)+ 跨阈值时的「注意到的变化」** |」
 * ⚠️ L567「【示例】以下属于某个具体角色的实例,不是理论的一部分。」⇒ L569–L574 的具体周期
 *   （日出／日落每天、涨潮退潮「每约 6 小时」、月相「29.5 天」）**一律不落**：
 *   周期由调用方按自己的世界以原样文本给（`PeriodicTrace.trigger`），本件不发明任何周期数。
 * 零 import（自足）；阈值／数值一律是入参，件内零数值。
 */
/** L565 单元格逐字（去掉 markdown 粗体记号后的那句）。 */
export declare const DERIVED_NOT_EVENT = "\u63A8\u5BFC(\u7EAF\u51FD\u6570,\u4E0D\u4EA7\u751F\u4E8B\u4EF6)";
/** L576 逐字。 */
export declare const THRESHOLD_RULE = "\u53EA\u6709**\u8DE8\u8FC7\u67D0\u4E2A\u9608\u503C**(\u5982\u6F6E\u4F4D\u8D8A\u8FC7\u67D0\u6761\u7EBF)\u65F6,\u624D\u7B97\u4E00\u6B21**\u53EF\u88AB\u6CE8\u610F\u5230\u7684\u53D8\u5316**\u3002";
/** L584 表行逐字（落点：内容，不是调制）。 */
export declare const PERIODIC_LANDING = "**\u6F6E\u4F4D / \u6708\u76F8** | **\u73AF\u5883\u63CF\u8FF0(content)+ \u8DE8\u9608\u503C\u65F6\u7684\u300C\u6CE8\u610F\u5230\u7684\u53D8\u5316\u300D**";
export interface PeriodicTrace {
    readonly name: string;
    /** 触发条件原样文本（示例里的「每天清晨」等属角色实例 ⇒ 由调用方给，本件不内置）。 */
    readonly trigger: string;
    /** 性质列：只认 {@link DERIVED_NOT_EVENT}（L565）。 */
    readonly kind: string;
}
/** **推导不是事件**（L565）：空表、性质不对、名字／触发条件为空 ⇒ 真抛。 */
export declare function assertDerivedNotEvent(rows: readonly PeriodicTrace[]): void;
/** **跨过某条线**（L576）：只认两点分居线两侧。**恰落在线上 ⇒ 真抛**（L576 未载「等于」属哪一侧，本件不裁）。 */
export declare function crossedThreshold(previous: number, current: number, line: number): boolean;
