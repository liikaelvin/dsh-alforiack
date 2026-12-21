/**
 * core/init/world-anchor-triple.ts —— §二 表行「世界锚点 `(k₀, h₀, w₀)`」：三字段名／「从哪来」列／链终点
 *
 * 出处（原样句）：`初始化清单.md` L37「| **二 · 她的世界** | **世界锚点 `(k₀, h₀, w₀)`** | **种子 + 预设库** | ❌ **无人管** |」；
 * L70「用户填种子（或随机） ──▶ 预设库 ──▶ 世界配置 ──▶ 锚点 (k₀, h₀, w₀)」；
 * L19「| 持久化 | **只需一行锚点**:`(段序号 k₀, 起始小时 h₀, 天气 w₀)` |」；L21「**—— 而 `k₀ / h₀ / w₀` 从哪来,没人管。**」。
 *
 * 状态如实登记：IL 行 `design-code-pending-master.md` 仍写「`L37·L70`︱N｜§二／§3.2 世界锚点 (k₀,h₀,w₀)｜src/」＝**未见**。
 * 已落的是别的两半、不是本件：种子＝`core/init/world-seed.ts`（L78）；`k₀`／`h₀` 输入端＝`core/init/start-time-anchor.ts`
 * （L80，该件明写「`w₀` 属 L81 那一格，**不在本格**」）；锚点持久化／重建＝`core/world/anchor.ts`（**他单写域：只读、不导入**）。
 * 口径：只落三字段名 ＋「从哪来」列；**不给取值、不给派生式**（L80 只写「决定」，资产未载算法）。**不是写入口**：无 I/O、不落盘。
 */
/** 三元组恰三字段（L19 那三个名字，**逐字**）。 */
export declare const ANCHOR_FIELDS: readonly ["k₀", "h₀", "w₀"];
export type AnchorField = (typeof ANCHOR_FIELDS)[number];
/** L19「(段序号 k₀, 起始小时 h₀, 天气 w₀)」的配对读法 —— **不加第四项**。 */
export declare const ANCHOR_FIELD_LABELS: Readonly<Record<AnchorField, string>>;
/** L37「从哪来」列**逐字**两项：锚点由这两样来，缺一即不成立。 */
export declare const ANCHOR_PROVENANCE: readonly ["种子", "预设库"];
export type AnchorProvenance = (typeof ANCHOR_PROVENANCE)[number];
/** L70 原话：锚点是这条链的**终点**（不是起点）。 */
export declare const ANCHOR_IS_CHAIN_END = "\u7528\u6237\u586B\u79CD\u5B50\uFF08\u6216\u968F\u673A\uFF09 \u2500\u2500\u25B6 \u9884\u8BBE\u5E93 \u2500\u2500\u25B6 \u4E16\u754C\u914D\u7F6E \u2500\u2500\u25B6 \u951A\u70B9 (k\u2080, h\u2080, w\u2080)";
/** 校验锚点**形状**（不含取值）。真抛：非对象／少字段／多字段／改名。 */
export declare function assertAnchorShape(anchor: Readonly<Record<string, unknown>>): readonly AnchorField[];
/** 校验「从哪来」：L37 的 `种子 + 预设库` 是**两项并列**（`+` 逐字）⇒ 少一项或掺第三项真抛；**顺序不是判据**。 */
export declare function assertAnchorProvenance(sources: readonly string[]): readonly AnchorProvenance[];
