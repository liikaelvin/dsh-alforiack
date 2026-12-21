/**
 * core/memory/actual-base-consumers.ts —— **「实际底色」的两个消费者：表达／评价**（资产 `记忆系统.md` L665–L677）
 * 出处（原样句）：L669「| **表达** | 五个标量的驱动式**读实际底色,不读原始基础值** |」；
 * L670「| **评价** | **成长滤镜**——长期层的那一半偏见 |」
 * 本条补什么：改前「成长滤镜」在 `app/src/core/memory` **0 命中** ⇒ 消费者怎么读「实际底色」无处可查：
 * 表达侧可以照旧读**原始基础值**、评价侧可以绕开成长滤镜，**代码不报错**。
 * 现函数**只判**——不接表达层、不改评价口径 ⇒ **不是写入口**。
 * 数值纪律（R9）：本文件**不含数值常量**；两行消费者的读者名／读法＝L669–L670 原样。
 */
/** L669–L670 两行（`line` 只作出处标注）。 */
export declare const ACTUAL_BASE_CONSUMERS: readonly [{
    readonly reader: "表达";
    readonly does: "五个标量的驱动式读实际底色,不读原始基础值";
    readonly line: 669;
}, {
    readonly reader: "评价";
    readonly does: "成长滤镜——长期层的那一半偏见";
    readonly line: 670;
}];
/** L669 的拒收面原样（表达不许读原始基础值）。 */
export declare const NO_RAW_BASELINE = "\u4E94\u4E2A\u6807\u91CF\u7684\u9A71\u52A8\u5F0F\u8BFB\u5B9E\u9645\u5E95\u8272,\u4E0D\u8BFB\u539F\u59CB\u57FA\u7840\u503C";
/** L672 原样句（两个派生量各就各位）。 */
export declare const TWO_DERIVED_QUANTITIES = "\u8FD9\u6761\u5B9A\u4E49\u987A\u5E26\u8BA9\u4E24\u4E2A\u6D3E\u751F\u91CF\u5404\u5C31\u5404\u4F4D";
/** 一次消费者申报：`reader`＝谁读，`reads`＝读的是哪个量。 */
export interface ConsumerSpec {
    readonly reader: string;
    readonly reads: string;
}
/**
 * 核对消费者读的是哪个量（**只判，不写**）。
 * - `reader` 不在 L669–L670 两行 ⇒ **抛错**（不代拟第三个读者）；
 * - 表达读「原始基础值／基础值」⇒ **抛错**（L669）；
 * - 评价不读「成长滤镜」⇒ **抛错**（L670）；
 * - `reads` 空 ⇒ **抛错**（不许留空顶替）。
 */
export declare function requireConsumerReadsActualBase(spec: ConsumerSpec): string;
