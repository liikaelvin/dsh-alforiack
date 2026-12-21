/** core/base-value-roster.ts —— 感情「六基础值」名册：类＝I／产生＝初始化／依赖＝无／被读＝回归项
 * 出处（逐字，`变量关系表.md` **L67**）：`| **六基础值** | **I** | **初始化** | **无** | 回归项 |`
 * （主表 L43 与源片记 L66；实测该行在 L67、L66 是表头分隔行——如实记，不就地改主表。）
 * ⚠️ 只登记类别与读写边，不含取值；`table-invariants.ts` 明写「不代拟名单」⇒ 名单由本件给、判据沿用既有件。 */
import { type QuantityShape, type TableViolation } from './table-invariants.js';
export type CellClass = 'I' | 'D' | 'S';
/** 一条名册行 ＝ L67 一行四列 ＋ 标识（`source` 缺行号 ⇒ trace 断开）。 */
export interface BaseValueRow {
    readonly id: string;
    readonly name: string;
    readonly cls: CellClass;
    readonly producedBy: string;
    readonly dependsOn: readonly string[];
    readonly readBy: readonly string[];
    readonly source: string;
}
export declare const BASE_VALUE_SOURCE = "\u53D8\u91CF\u5173\u7CFB\u8868 L67\uFF08\u4E3B\u8868\u951A\u8BB0 L66\uFF09";
/** L67 首列逐字「**六基础值**」；同名组见 `app/data/parameters.json`（`group:"感情基础值"` 恰 6 项）。 */
export declare const BASE_VALUE_COUNT = 6;
export declare const BASE_VALUE_CLASS: CellClass;
export declare const BASE_VALUE_PRODUCER = "\u521D\u59CB\u5316";
export declare const BASE_VALUE_READER = "\u56DE\u5F52\u9879";
/** 六基础值（id 与 `core/id-authority.ts` 感情六维同源：`变量列表` L101–106）。 */
export declare const INITIALIZED_BASE_VALUES: readonly BaseValueRow[];
/** 逐格对 L67 四列。空数组＝合规。 */
export declare function baseValueViolations(rows: readonly BaseValueRow[]): readonly string[];
/** 不合 ⇒ **抛错**。 */
export declare function assertInitializedBaseValues(rows: readonly BaseValueRow[]): void;
/** 接到既有检查四「I 只能被初始化写」：名单由本件给，判据不重写。 */
export declare function asQuantityShapes(rows: readonly BaseValueRow[]): readonly QuantityShape[];
/** 跑既有 `checkInitializedOnly`：运行时写 I 类 ⇒ 逐条给出违例。 */
export declare function initializedWriteViolations(rows: readonly BaseValueRow[]): readonly TableViolation[];
