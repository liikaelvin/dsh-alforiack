/**
 * core/init/s4-defaults.ts —— S4「每类 29 项默认值表」的**查表**与**接进建档链**（只接线、不改数值）
 *
 * 数据件：`app/data/s4-defaults.json`（生成物；生成器 `gen-s4-defaults.mjs`，判据 `check-s4-defaults.mjs`）。
 * 本件**不产生任何数值**：有值的格原样搬 `value`（不重算／不插值／不取中点）；挂起的格
 * （`status=owner-pending`，`OWNER-1/2/3` → #20／#21／#29）**仍为 `null`**，`valueReason` 只引
 * 表里的 `status`，不自造理由、不兜底。接线点＝`wireS4Defaults(chainOutput, s4)`（编译产出 × 某类表
 * → 29 行初始值缺省，交 S6 合成）。**不修改** `ChainOutput`，也不动 `ParameterProduction.value`
 * （其类型固定为 `null`，在 `app/src/types/evidence.ts`，不在本单写域）⇒ 本件是**并行取值口**。
 */
import type { ChainOutput } from '../../types/evidence.js';
export declare const S4_DATA_FILE = "app/data/s4-defaults.json";
export declare const S4_SLOT_COUNT = 29;
/** 8 类（`C1`–`C8`），与 `app/data/s4-defaults.json` 的 `classId` 同名（原锚 `preset-library.json` 的八类块已整块删除）。 */
export declare const S4_CLASS_IDS: readonly string[];
/** 数据件 `rows[]` 的一行（只认本件用到的字段）。 */
export interface S4Row {
    readonly classId: string;
    readonly index: number;
    readonly paramId: string;
    readonly band: string;
    readonly status: string;
    readonly value: number | null;
}
export interface S4Table {
    readonly rows: readonly S4Row[];
}
/** 某类的一格（已按 `index` 1–29 排好）／某类 29 槽。 */
export interface S4Slot {
    readonly index: number;
    readonly paramId: string;
    readonly band: string;
    readonly status: string;
    readonly value: number | null;
}
export interface S4ClassDefaults {
    readonly classId: string;
    readonly slots: readonly S4Slot[];
}
/** 交下游的「初始值（缺省）」一行。 */
export interface S4InitValue {
    readonly index: number;
    readonly id: string;
    readonly value: number | null;
    readonly valueReason: string;
}
/** 查表：某类 → 29 槽。形状不符（槽数／序号／空 id／非数值）**逐条真抛**，不静默跳过。 */
export declare function s4ClassDefaults(table: S4Table, classId: string): S4ClassDefaults;
/** 接线：编译产出 × 某类 S4 表 → 29 行「初始值（缺省）」。对不上（缺格／paramId 不一致）**真抛**。 */
export declare function wireS4Defaults(output: ChainOutput, s4: S4ClassDefaults): readonly S4InitValue[];
