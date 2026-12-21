/**
 * core/init/init-checklist-layers.ts —— §二「清单总表」：**五层**各写什么（行集登记面）
 *
 * 出处（原样句）：`初始化清单.md` L33「| 层 | 要写入的 | 从哪来 | 现状 |」／L35「| **一 · 她** | 29 项基础值 | 档案经编译 | ✅ [角色初始化](角色初始化.md) |」／
 * L37「| **二 · 她的世界** | **世界锚点 `(k₀, h₀, w₀)`** | **种子 + 预设库** | ❌ **无人管** |」／L42「| **三 · 她的记忆** | **四类记忆库的初值** | 用户选 + 档案展开 | ❌ **无人管** |」／
 * L48「| **四 · 缓存落基线** | 感情 / 情绪 / 表达十数维的**当前值** | **= 基线值** | ❌ **"落基线"这个动作从没被写过** |」／L51「| **五 · 第 0 秒** | **她开口说的第一句话** | 产品级交互 | ❌ |」。
 * 状态：对账格 `design-code-pending-master.md` L87 有 `L35︱P｜§二 29 项基础值｜data/parameters.json` 一行；本件落的是该表**行集**
 * （层→行），**不重复实现**各行的行为（锚点／记忆库／落基线／第 0 秒各有既有件或他单承接）。
 * 口径：只登记**层名与行名**（逐字去强调符），**不给值、不排优先级、不判"现状"列**（该列会漂，本件只读行名）。
 * **不是写入口**：无 I/O、不落盘。
 */
export interface ChecklistLayer {
    /** 层名（L35／L37／L42／L48／L51 第 1 列逐字）。 */
    readonly layer: string;
    /** 该层「要写入的」行名（逐字）。 */
    readonly rows: readonly string[];
}
/** 五层（L35–L52，顺序即资产表序）。 */
export declare const INIT_CHECKLIST_LAYERS: readonly ChecklistLayer[];
/**
 * 校验五层行集。**各自真抛**：非数组／层数不是五／层名与资产不符／层序被换／某层行集与资产不符（多行、少行、改名、换序）。
 */
export declare function assertChecklistLayers(layers: readonly ChecklistLayer[]): readonly ChecklistLayer[];
