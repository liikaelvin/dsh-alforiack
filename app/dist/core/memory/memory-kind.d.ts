/**
 * core/memory/memory-kind.ts —— **记忆类型字段**(资产 L195「只有三个值:情景 / 语义 / 程序」)
 *
 * ## 为什么这个文件在这里
 * 三值本身是**纯类型**(`types/memory.ts` 的 `MemoryKind`),但**值域校验**是运行期动作:
 * 资产 L195 的硬约束是「**只有**三个值」⇒ 写入口收到第四值时必须**报错**,不许静默落到某一类
 * (静默落类会把「记错类」这条偏差藏起来 —— 与 `activation.ts` 的「缺 `d` 不许悄悄换公式」同一纪律)。
 *
 * ## 数值纪律(R9)
 * 本文件**不含任何数值**:三个值是资产原样句里的**中文字面量**(L195),
 * `情感记忆` **不在其中**(资产 L172–177 自注「不是独立类别」,由「情感标签」字段承担)。
 */
import type { MemoryKind } from '../../types/memory.js';
/** 三值的**运行时留档**(与 `MemoryKind` 同源;机检按此判定「第四值不存在」)。 */
export declare const MEMORY_KINDS: readonly MemoryKind[];
/** 拒收第四值时的原样句(检查器按它断言「拒收理由可见」)。 */
export declare const MEMORY_KIND_REJECTION = "\u8BB0\u5FC6\u7C7B\u578B\u53EA\u6709\u4E09\u4E2A\u503C:\u60C5\u666F / \u8BED\u4E49 / \u7A0B\u5E8F(\u60C5\u611F\u8BB0\u5FC6\u4E0D\u662F\u72EC\u7ACB\u7C7B\u522B,\u7531\u300C\u60C5\u611F\u6807\u7B7E\u300D\u5B57\u6BB5\u627F\u62C5)";
/**
 * 校验一个**传入**的记忆类型。
 *
 * - `undefined` ⇒ 原样 `undefined`(**不补默认值**:「缺值不许顶成某一类」);
 * - 三值之一 ⇒ 原样返回;
 * - 其余(含空串、大小写变体、"情感") ⇒ **抛错**。
 */
export declare function requireMemoryKind(value: unknown): MemoryKind | undefined;
