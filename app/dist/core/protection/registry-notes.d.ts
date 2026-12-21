/**
 * core/protection/registry-notes.ts —— **登记表口径声明**（`fix-lines2`：从 `registry.ts` **逐行搬出**，一字未改）。
 *
 * 职责切分：`registry.ts` 只留**登记数据**（类型 ＋ 各组数组）；这里只放**说明文本**两条常量。
 * `registry.ts` 以 `export ... from` 再出口 ⇒ 对外 API 与 `core/protection/index.ts` 的出口**一个都没少**（行为不变）。
 */
/** **表头说明**(必须与表同读;防"两个字段被当成一个" —— task-85)。 */
export declare const REGISTRY_FIELD_NOTE: string;
/** 登记表的口径声明(供产出引用)。 */
export declare const REGISTRY_NOTE: string;
