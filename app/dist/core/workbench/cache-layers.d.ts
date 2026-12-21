/**
 * core/workbench/cache-layers.ts —— **字段 → 层级的唯一映射表**（纯函数＋注入；数据在 `app/data/prompt-layers.json`）
 *
 * 口径出处：`team/spec-workbench-v2.md` §三。三层：
 * - **L1 不变**（系统指令／工具清单／人设不变事实）——缓存前缀的锚，**会话内逐字相同**；
 * - **L2 慢变**（当前身份＋来路／感情／核心信念／关系位置）——换会话或升核心才动；
 * - **L3 每轮**（情绪／整体感受／说话方式／世界／记忆命中／用户这一句）——**只许出现在末尾**。
 *
 * ## 本件负责什么
 * 只负责一件事：**「这个字段属于哪一层」只有一个答案**。表是本件的唯一事实源（不在这里写死任何字段名，
 * 名字只出现在 `app/data/prompt-layers.json`），本件只做校验、查找、反向枚举。
 *
 * ## 纪律
 * - **不猜**：未登记的字段 ⇒ `layerOf` 抛错并点名（不按 L3 兜底、不按 L1 兜底）。
 * - **不兜底**：表缺 `kind`／`version`／`order`／`fields` 任一项、层级名非法、字段重复 ⇒ `parseLayerTable` 抛错。
 * - **纯**：没有 IO、没有环境变量、没有时钟；读盘在调用侧（脚本／适配层），表以参数注入。
 *
 * ## 与简报签名的关系
 * 简报写 `layerOf(field) ⇒ 'L1'|'L2'|'L3'`。本件落实为 `layerOf(field, table)`（表注入；纯函数不能自己读盘），
 * 另给 `layerLookup(table)` 拿到绑好表的 `(field) => PromptLayer`，让调用点写成 `const layerOf = layerLookup(table)`。
 */
/** 三层名（顺序即**前缀排序**：L1 全部在 L2 前，L2 全部在 L3 前）。 */
export declare const LAYER_ORDER: readonly ["L1", "L2", "L3"];
export type PromptLayer = (typeof LAYER_ORDER)[number];
/** 表里的一条：字段名、层级、**逐条依据**（依据是给人看的，机器判据不看它）。 */
export interface LayerEntry {
    readonly field: string;
    readonly layer: PromptLayer;
    readonly why: string;
}
/** 编译后的表：字段→条目（插入序＝表内声明序，渲染据此定字段次序）。 */
export interface LayerTable {
    readonly kind: 'prompt-layers';
    readonly version: number;
    readonly order: readonly PromptLayer[];
    readonly layers: Readonly<Record<PromptLayer, string>>;
    readonly byField: ReadonlyMap<string, LayerEntry>;
}
/**
 * 把 `app/data/prompt-layers.json` 解析出的 JSON 编译成表。
 * 结构不合（缺项／层级名非法／字段重复／依据为空）⇒ **抛**，不做修补。
 */
export declare function parseLayerTable(json: unknown): LayerTable;
/** 字段登记项；未登记 ⇒ 抛（点名缺哪个字段，不兜底）。 */
export declare function entryOf(field: string, table: LayerTable): LayerEntry;
/** 字段 → 层级。未登记 ⇒ 抛。 */
export declare function layerOf(field: string, table: LayerTable): PromptLayer;
/** 绑好表的查找器：`const layerOf = layerLookup(table); layerOf('emotion.dims')`。 */
export declare function layerLookup(table: LayerTable): (field: string) => PromptLayer;
/** 某层的全部字段（按表内声明序）；用于渲染与「这层该有什么」的对照读数。 */
export declare function fieldsOf(table: LayerTable, layer: PromptLayer): readonly string[];
/** 逐层字段清单（L1／L2／L3 各一组）。 */
export declare function fieldsByLayer(table: LayerTable): Readonly<Record<PromptLayer, readonly string[]>>;
/** 层序比较：`a` 在 `b` 之前 ⇒ 负数（0＝同层）。用于判「前缀排序」是否被破坏。 */
export declare function compareLayer(a: PromptLayer, b: PromptLayer): number;
