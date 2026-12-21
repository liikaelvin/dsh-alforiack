/**
 * core/init/world-preset-spec-items.ts —— §5.3「世界预设库:先写规格」：**规格要回答的五项**
 *
 * 出处（原样句）：`初始化清单.md` L243「## 5.3 ✅ 三 · 世界预设库:先写规格」／L245「**按设计者定:「先写规格,不写库」。**」／
 * L247「**规格要回答的:**」／L251「| **字段** | 一个预设包含哪些字段(区域表 / 景观表 / 天气集合 / 气候参数) |」／
 * L252「| **怎么被种子选中** | 种子 → 预设的映射规则(**同一个种子必须得到同一个预设**) |」／
 * L253「| **区域表的形状** | 一个住所 + 一个过渡空间 —— 每项有哪些字段 |」／L254「| **景观表的形状** | 同上 |」／
 * L255「| **天气集合的形状** | 有哪几种天气,各自影响什么 |」。
 * 状态（如实登记）：三态对账 `design-code-init-list.md` 的 27 行表里**没有 §5.3 这一段**（L243–L258 整段未被对账）；
 * 本件只落**五项的问题名与逐字内容**，**不落字段值、不落预设库、不落选中算法**（那是 `core/world/**` 他单写域）。
 * 口径：文字逐字取自 L251–L255（去 markdown 强调符），**不新增、不派生**；无数值。
 * **不是写入口**：无 I/O、不落盘；写入口仍只走 `adapters/ui-api.ts` 那 5 条。
 */
export interface PresetSpecItem {
    /** 「项」列（L251–L255 第 1 列逐字）。 */
    readonly item: string;
    /** 「内容」列（L251–L255 第 2 列逐字）。 */
    readonly content: string;
}
/** L245 逐字：先写规格,不写库。 */
export declare const WORLD_PRESET_SPEC_RULE = "\u5148\u5199\u89C4\u683C,\u4E0D\u5199\u5E93";
/** 五项（L251–L255，顺序即资产表序）。 */
export declare const WORLD_PRESET_SPEC_ITEMS: readonly PresetSpecItem[];
/** L257 逐字：这三张表反推自 `世界系统.md` §4.1 / §4.2 / §5.2（本件只登记出处，不导入该文档）。 */
export declare const WORLD_PRESET_SHAPE_PROVENANCE = "\u4E16\u754C\u7CFB\u7EDF.md \u00A74.1 / \u00A74.2 / \u00A75.2";
/**
 * 校验「规格要回答的」五项：不是五项／项名与资产不符／内容被改写 ⇒ **真抛**（不静默补项、不改判）。
 */
export declare function assertPresetSpecItems(items: readonly PresetSpecItem[]): readonly PresetSpecItem[];
