/**
 * core/cognition/xinyun-abstract.ts —— **认知层第 4 层：心云提供的抽象层**（H107·c4）**只留读接口**
 *
 * ## 出处（口径不在本件）
 * - `team/spec-cognition-todo.md:55`：第 4 层＝**心云提供的抽象层**，「由记忆侧供上来的抽象（概念级）」；
 * - 同件 `:59`（**本条是本件存在的理由**）：「第 4 层"抽象层"具体供什么形状（**现在心云只会供细节/涌现**）」
 *   + `:57-60` 四项「待设计」 ⇒ **心云当前不产抽象**；
 * - 同件 `:48`（所有者原话）：「4，心云提供的抽象层。」
 *
 * ## 本件做什么（**只做读，不做产**）
 * 一个**读接口** `readXinyunAbstracts(source)`：接受**注入**的抽象源，把条目如实读出来；
 * 产品侧注入 `PRODUCT_XINYUN_ABSTRACT_SOURCE`（空源）⇒ **如实返空 ＋ 非空原因**（不编条目、不写占位条目）。
 * 口径同 `core/retrieval-tools.ts:28`「**空永远带原因**」。
 *
 * ## 本件明确不做（三条，都是为了「不编」）
 * 1. **不从细节／涌现／概念点拼抽象**：注入源若拿 `details`／`emergent`／`points` 这类表来冒充抽象源 ⇒
 *    **抛并点名**（`spec-cognition-todo.md:59` 明写心云今天只有细节/涌现；把细节当抽象＝编）。
 * 2. **不造抽象形状**：条目只有 `{id, text}`（最小形状），不新增概念字段（形状「待设计」，本件不自裁）。
 * 3. **不落盘、不缓存、不衰减**：给什么读什么；谁持久化／谁衰减＝`spec-cognition-todo.md:57-58` **待设计**。
 *
 * ## 不接产品链
 * 本件不写盘、不读盘、无全局状态；`app/src` 内除本目录外无引用（与 `core/cognition/**` 同档）。
 */
import type { XinyunAbstract, XinyunAbstractReading } from '../../types/cognition.js';
/**
 * **抽象源**：一个只读取件口。本件只认这一个形状 —— 有心云抽象就从这个口来。
 *
 * ★ 形状刻意做成「一个函数」，而不是「一张表」：这样「注入了别的表」这件事在**类型外**也能被判掉
 *   （见 `NON_ABSTRACT_KEYS`）。源由装配层／仪器注入，本件不自带数据。
 */
export interface XinyunAbstractSource {
    /** 现有抽象条目（空数组＝心云当前没有抽象；**不是错误**）。 */
    abstracts(): readonly XinyunAbstract[];
}
/**
 * **产品口径的空抽象源**：心云当前不产抽象（`spec-cognition-todo.md:59`）⇒ 产品侧就注入这一份。
 *
 * ★ 它是「声明没有生产者」，不是「伪造一批空条目」：`abstracts()` 返空数组，读接口据此返
 *   `{available:false, items:[], reason:<非空串>}`。等心云真的产抽象了，装配层换一份源即可（读接口不变）。
 */
export declare const PRODUCT_XINYUN_ABSTRACT_SOURCE: XinyunAbstractSource;
/** 空结果的**原因**（逐字，供核验方 grep；点名「心云当前不产抽象」，不写「无抽象」这种含糊话）。 */
export declare const XINYUN_ABSTRACT_EMPTY_REASON = "\u5FC3\u4E91\u5F53\u524D\u4E0D\u4EA7\u62BD\u8C61\uFF08team/spec-cognition-todo.md:59\u300C\u73B0\u5728\u5FC3\u4E91\u53EA\u4F1A\u4F9B\u7EC6\u8282/\u6D8C\u73B0\u300D\uFF09\u21D2 \u672C\u5C42\u5982\u5B9E\u8FD4\u7A7A\uFF0C\u4E0D\u4ECE\u7EC6\u8282\uFF0F\u6D8C\u73B0\uFF0F\u6982\u5FF5\u70B9\u62FC\u62BD\u8C61";
/** 有结果时的**原因**（说明条目来自注入源，不是本层造的）。 */
export declare const XINYUN_ABSTRACT_AVAILABLE_REASON = "\u6761\u76EE\u53D6\u81EA\u6CE8\u5165\u7684\u5FC3\u4E91\u62BD\u8C61\u6E90\uFF08\u672C\u5C42\u53EA\u8BFB\uFF0C\u4E0D\u9020\u6761\u76EE\uFF09";
/**
 * **读**第 4 层（唯一的对外能力）。
 *
 * - 有抽象 ⇒ `{ available: true, items: [...], reason: XINYUN_ABSTRACT_AVAILABLE_REASON }`（**正控制**用）；
 * - 没有抽象 ⇒ `{ available: false, items: [], reason: XINYUN_ABSTRACT_EMPTY_REASON }`（产品口径：**如实返空**）；
 * - 源缺 `abstracts()`、或拿细节／涌现／概念点冒充抽象、或条目形状不合法 ⇒ **抛并点名**（不编、不兜底）。
 */
export declare function readXinyunAbstracts(source: unknown): XinyunAbstractReading;
