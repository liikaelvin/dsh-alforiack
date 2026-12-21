/**
 * core/world/preset-sides.ts —— **世界预设两侧字段分侧**（`世界预设库.md` §五 L105／L109／L110／L118／L119）
 *
 * 依据（逐字）：
 * - L105「**组合是**拼接**,不是**覆盖**。两组管的字段不重叠,只有一处合看。**」
 * - L109「| **一** | 取自然标签的 `climate` / `distant` / `water` / `ground` / `season_hint` / `events_nature` |」
 * - L110「| **二** | 取人文标签的 `rooms` / `threshold` / `threshold_fixtures` / `events_civ` |」
 * - L118「> **两组标签都不许给对方那一侧写值。**」
 * - L119「> **自然标签里不许出现"房间",人文标签里不许出现"天气"。**」
 * - L148「**不是库** —— 八个标签的**具体描述还未写**(下一步)」
 *   ⇒ 本件只落**字段归属判定**（每侧恰有自己那组字段）；字段的**内容与取值一律不落**。
 * 零 import（自足）、零数值。
 */
/** L118 逐字。 */
export declare const SIDE_RULE = "\u4E24\u7EC4\u6807\u7B7E\u90FD\u4E0D\u8BB8\u7ED9\u5BF9\u65B9\u90A3\u4E00\u4FA7\u5199\u503C\u3002";
/** L109 逐字（自然侧 6 字段，同序）。 */
export declare const NATURE_SIDE_FIELDS: readonly ["climate", "distant", "water", "ground", "season_hint", "events_nature"];
/** L110 逐字（人文侧 4 字段，同序）。 */
export declare const CIV_SIDE_FIELDS: readonly ["rooms", "threshold", "threshold_fixtures", "events_civ"];
export interface PresetSides {
    readonly nature: readonly string[];
    readonly civ: readonly string[];
}
/** **分侧守卫**：每侧字段集合恰等于自己那一组（L109／L110），且不含对方字段（L118／L119）。 */
export declare function assertPresetSides(sides: PresetSides): void;
