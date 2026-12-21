/** 档位表文件（仓根相对写法，与 `CREED_CAP_FILE` 同形）。 */
export declare const MODEL_LIMITS_FILE = "app/data/model-limits.json";
/** 档位二分；**第三「档」＝名单外**由 `resolveLimits` 派生（按本地档＋gaps），不单列。 */
export type ModelTier = 'local' | 'cloud';
export declare const MODEL_TIERS: readonly ModelTier[];
/** 一档的三处额度（字段名逐字取 §3.6 表）。 */
export interface TierLimits {
    readonly label: string;
    readonly examples: readonly string[];
    readonly inputBudgetChars: number;
    readonly reserveChars: number;
    readonly maxReplyChars: number;
}
/** 整张档位表。 */
export interface ModelLimitsTable {
    readonly file: string;
    readonly fallback: ModelTier;
    readonly tiers: Readonly<Record<ModelTier, TierLimits>>;
    /** 模型名（小写）→ 档位；名单外不在此表。 */
    readonly models: Readonly<Record<string, ModelTier>>;
}
/** 一次解析的结果（`gaps` 非空＝这一档不是名册给的）。 */
export interface ResolvedLimits {
    readonly model: string;
    readonly tier: ModelTier;
    /** 档位由调用方显式声明（云端唯一来路）。 */
    readonly declared: boolean;
    /** 模型名在 `models` 名册里。 */
    readonly known: boolean;
    readonly limits: TierLimits;
    readonly gaps: readonly string[];
}
/** 读整张档位表。缺档／缺键／类型不对 ⇒ 抛（`[prompt]` 起头，点名文件与键）。 */
export declare function loadModelLimits(file?: string): ModelLimitsTable;
/**
 * 模型名 → 档位与额度。三条路（顺序固定）：
 * 1. 调用方**显式声明**档位（云端唯一来路；名册与声明不一致时以声明为准并记 gap）；
 * 2. 名册命中 ⇒ 该档；
 * 3. 名册外 ⇒ `fallback` 档 ＋ **gap 记型号**（§3.6「名单外按本地并记 gaps」）。
 */
export declare function resolveLimits(table: ModelLimitsTable, model: string, declaredTier?: ModelTier): ResolvedLimits;
