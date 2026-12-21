export declare const PRESET_GEN_VERSION = "preset-gen/v8";
export declare const ENDPOINT_EPS = 1e-9;
export type Pole = 'L' | 'R';
export type PresetValue = number | string;
export interface AxisRange {
    readonly low: number;
    readonly high: number;
}
export interface Preset {
    readonly values: Readonly<Record<string, PresetValue>>;
    readonly pending: readonly string[];
    readonly classId: string;
    readonly version: string;
}
/** 预设**实值条数**／**待定条数**：**不写死**，由数据件结构性算得（`spec-preset-gen.md` §2 的 26／3 只是当时读数）。
 *  实值＝各轴 `paramIds`（轴直取项）＋`formulas` 每条一个键（`formulaValue` 对数值形与档位形都恰产一个键）；
 *  待定＝`pending` 数组长度。`app/data/preset-axis.json` 是唯一事实源（RULES §0.1）⇒ 轴／式子／pending 增删时
 *  计数自动跟上，闸门不会拿旧条数拒真值（D1 A-1：`pending` 早由 3 项删为 2 项，代码还按 3 判）。 */
export declare const PRESET_VALUE_COUNT: number;
export declare const PRESET_PENDING_COUNT: number;
/** 轴 id 表（顺序＝`app/data/preset-axis.json:axes[]` 的原序；`classId` 的逐位轴名）。
 *  〔deps-fix〕原在 `adapters/init-preset.ts` 自己再解析一次同一份数据件；搬到这里 ⇒ 单一事实源，
 *  `adapters/init-preset.ts`（`AXIS_IDS`）与 `core/init/snapshot-selfcheck.ts` 都引用本常量。 */
export declare const PRESET_AXIS_IDS: readonly string[];
export declare function neutralOf(range: AxisRange): number;
/** 自检核心（fail loud）：`ends`＝各源轴**折向后**的形状位。各源同向取端（全等且 ∈{0,1}）⇒ 值必须等于该参数区间 min，或 `top`（＝scale，缺省 1）给出的一端 `min + top·(max−min)`，不等即抛错点名（参数＋实际值＋期望端点）；源不同向 ⇒ 值为区间内部点，本就不判端点（形状不同不算错）。 */
export declare function assertEndpointAligned(paramId: string, actual: number, ends: readonly number[], range: AxisRange, top?: number): void;
/**
 * 〔H259·四层拆分〕**存量 `classId` 的 10→8 位迁移**：`axes[]` 由 S1–S10 减为 S1–S8。
 *
 * 存量断面（`app/runtime/snapshot.json` 等）存的是 10 位极性串：前 8 位恰好是 S1–S8、与现在的轴表**逐位对齐**；
 * 后 2 位（原 S9 称呼门槛／S10 换称呼随情绪）已迁到表达层（E3／E4，不再按极性串给值）⇒ **按位截断**即可，
 * 不重排、不补位。**只接受两种长度**：现轴数、或 10 位存量；其它长度仍抛错点名（不静默容错、不按 0.5 顶）。
 */
export declare function migrateLegacyBits(bits: readonly Pole[]): readonly Pole[];
/** 预设＝极性组合：每轴取满极 ⇒ 有值项 ＋ pending（不给值、不以 0／0.5 冒充）。生成路径内含端点自检。
 *  `classId` 回写**迁移后的位数**（10 位存量输入 ⇒ 输出 8 位，下一次落盘即完成迁移）。 */
export declare function presetOf(bits: readonly Pole[]): Preset;
/** 静息值维前缀（情绪十维；按前缀取维、不写死条数）＋这些维的区间/待定口径取自 `PARAM_RANGE_BANDS`／`preset-axis.pending`。 */
export declare const RESTING_PREFIX = "emo_";
/** 感情基础值维前缀（`aff_*` 六维；按前缀＋“有数值区间”取维，不写死 id 清单——`aff_drift_band` 虽同前缀但属档位型、不在 `PARAM_RANGE_BANDS`）。 */
export declare const AFFECTION_PREFIX = "aff_";
/** 静息值产出：逐维**整套输入加权组合**（无 γ、无中段压缩）＋待定维（只记名、不代拟）＋版本。 */
export interface Resting {
    readonly resting: Readonly<Record<string, number>>;
    readonly pending: readonly string[];
    readonly version: string;
}
/** 权重矩阵（`app/data/resting-weights.json`）：10 行（静息维）× 29 列稀疏；`r`＝带宽（配置项，可调）。 */
interface WeightTerm {
    readonly column: string;
    readonly w: number;
    readonly basis: readonly string[];
    readonly role: 'main' | 'correction';
}
interface WeightRow {
    readonly d: string;
    readonly terms: readonly WeightTerm[];
    readonly status?: string;
}
export declare const RESTING_BAND: number, RESTING_WEIGHTS: readonly WeightRow[];
/** `v7` 静息下限 `r_min`：任何无符号静息维不得恰好为 0（“很少”不等于“完全没有”）。
 *  **形态**取自 `team/spec-resting-weights.md` §5 附注（`r_min + (r−r_min)·s`）＋ §7 把「是否加下界项 `r_min`」列为**可调项**；
 *  **数值归数据件**：`app/data/resting-weights.json` 的 `rMin`（RULES §0.1 单一事实源，代码不新增手写数值）。
 *  出处＝**团队构造·可调**——spec 只声明该项可调、未给数值（RW-17 的 `>0.02` 是 C6 占比判据阈值，不是下限值）；
 *  该键缺失／非有限数 ⇒ **装载即抛**（不回车到任何默认值，D1 A-2）。 */
export declare const RESTING_FLOOR: number;
/** 静息维**全集**：`PARAM_RANGE_BANDS` 里带 `emo_` 前缀的维（口径＝`team/spec-resting-weights.md` RW-2 的「10 个 `emo_*`」；
 *  本件**按前缀取、不写死条数** ⇒ 数据侧几维、断言就要求几维，不在代码里新增手写计数）。 */
export declare function restingDimIds(): readonly string[];
/** **维齐断言（缺一即抛）**：`resting` 的键集须**恰等于**静息维全集 —— 少一维（某维被跳过／无行）与多一维**同样抛**，抛错点名差异维。
 *  独立成导出函数只是为了负控制能单独打；`restingOf` 主路径必经此闸（不是可选自检）。 */
export declare function assertRestingComplete(resting: Readonly<Record<string, number>>, dims?: readonly string[]): void;
/** **`pending` 不得含静息维**（除所有者再裁）：待定维不给值 ⇒ 维必不齐；此处提前抛、点名根因（补行照 RW-10..RW-17，非本件放行）。 */
export declare function assertNoRestingPending(pending: readonly string[]): void;
/** 静息值＝**人格参数**（不变；初始化时被断面拷贝一次）：整套输入（29 项归一化位）→ 加权组合 → 基础值；
 *  `pending` 点名维不填数（不以 0／0.5 冒充），既非待定又无矩阵行的维 ⇒ **抛错**（缺项不默认）。
 *  **S2 两道闸（缺一即抛）**：①`pending` 含 `emo_*` ⇒ 抛（`assertNoRestingPending`，先抛点根因）；
 *  ②输出键集须恰等于 `restingDimIds()`（`assertRestingComplete`）⇒ 缺一维／多一维都抛。 */
export declare function restingOf(bits: readonly Pole[]): Resting;
/** 感情基础值产出（`v8`）：六维 `aff_*` 的**基础值**（不变量；断面字段 `character.affectionBase`）＋版本。
 *  〔H254〕`missing`：矩阵行**无 `role=main`**（数据件自注「无 main ⇒ 是否补主项不代定值」）的维 —— 该维不出值、逐条点名，
 *  **不编权重、不按 0／0.5 顶**。改前这种行会让整份产出抛错（六维一个都拿不到，产品视图随之整块抛）。 */
export interface AffectionBase {
    readonly base: Readonly<Record<string, number>>;
    readonly missing: readonly {
        readonly id: string;
        readonly why: string;
    }[];
    readonly version: string;
}
/** 只读导出：判据脚本读同一份数据、不复制数字。 */
export declare const AFFECTION_BAND: number, AFFECTION_FLOOR: number, AFFECTION_WEIGHT_ROWS: readonly WeightRow[];
/** 感情**基础值**（`v8`）：整套输入（29 项归一化位，与 `restingOf` **同一处产出**）→ 加权组合 → 基础值。
 *  - 份额 `s_d` 与静息**共用** `weightedShare`（分母恒为该行 `Σ|w|`，不许绕过）；
 *  - 落点：**有符号维**（该维区间下界 < 0）`band·(2·s−1)`；**无符号维** `low + (floor + (band−floor)·s)·(high−low)`
 *    （区间 [0,1] ⇒ 简报逐字形态；区间不是 [0,1] 的 `aff_attach_*` ⇒ 量纲换算照 RW-7，否则基础值会跌出该维自己的区间）；
 *  - **不顶天**（结构性）：另加一条 `|w_m| + Σ|w_k| < 1` ⇒ `s` 严格在 (0,1) ⇒ clamp 上侧永不触发（见数据件 `_noTopOut`）；
 *  - 落点仍须**严格在区间内部**（触到 `min`／`max` 即抛）：那正是「基础值顶天 ⇒ 感情只会往下掉」的病根。 */
export declare function affectionBaseOf(bits: readonly Pole[]): AffectionBase;
/** 生成时自检入口（可重跑）：式子形状／键即查 ＋ 全极性网格 `2^轴数` 逐条走真实生成路径，任一条端点不对齐即抛错点名。 */
export declare function auditEndpointAlignment(): {
    readonly params: number;
    readonly combos: number;
    readonly checked: number;
};
export declare const ENDPOINT_AUDIT: {
    readonly params: number;
    readonly combos: number;
    readonly checked: number;
};
/** 无极偏移：方向锁在预设一侧；|gain|＝1 取端点、0 退区间中点、>1 钳端点；**越零 ⇒ 抛错（不钳）**。 */
export declare function applyGain(values: Readonly<Record<string, PresetValue>>, gains: Readonly<Record<string, number>>, bits: readonly Pole[]): Record<string, PresetValue>;
export {};
