/**
 * core/world/event-pool.ts —— **事件池＝两清单并集 ＋「天空」不来自任何一组**（`世界预设库.md` §五 步骤四／五 L112／L113）
 *
 * 依据（逐字）：
 * - L112「| **四** | **事件池 = `events_nature` ∪ `events_civ`** |」
 * - L113「| **五** | **`天空` 不来自任何一组** —— 它是世界的共通项(§4.2) |」
 * - L121「**一个字段有两个来源,组合就不再是乘积,而是一次打架。**」
 * - L41 的示例条目「**自然类** —— 落雨、涨潮、鸟、霜」「**人文类** —— 有人来过、东西坏了、一封信」
 *   **属角色实例** ⇒ 本件一个条目文字都不落，条目一律由调用方给。
 * 零 import（自足）、零数值。
 */
/** L112 逐字。 */
export declare const EVENT_POOL_RULE = "\u4E8B\u4EF6\u6C60 = `events_nature` \u222A `events_civ`";
/** L113 逐字。 */
export declare const SKY_NOT_FROM_SIDES = "`\u5929\u7A7A` \u4E0D\u6765\u81EA\u4EFB\u4F55\u4E00\u7EC4";
/** L113 的共通项名（世界共通项，不属于任何一侧）。 */
export declare const SKY_ITEM = "\u5929\u7A7A";
/** **`events_nature` ∪ `events_civ`**（L112）：并集、保序、同名只留一个（L121「一个字段有两个来源…」）。 */
export declare function mergeEventPool(nature: readonly string[], civ: readonly string[]): readonly string[];
/** **`天空` 不来自任何一组**（L113）：两侧任一侧出现它 ⇒ 真抛。 */
export declare function assertNoSkyInSides(nature: readonly string[], civ: readonly string[]): void;
