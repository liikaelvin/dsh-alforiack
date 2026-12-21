/**
 * core/numeric/overlay-v2.ts —— **叠加 v2：注意力定重要性 ＋ 点亮升权 ＋ 集合并集**
 *
 * ## 口径（H88 修正单 ＋ `team/spec-memory-stacking.md` §1；与 `retention-curve.ts` 的 H85 乘积式**并列**，不替换）
 * 1. **重要程度**绑**当次注意力焦点**是否落在此意群，并按**该意群被点亮次数**升权
 *    （「焦点 → L」的映射**形状与点值都未载** ⇒ 只接受**注入回调**，本件一个数都不落，
 *    依据 `core/numeric/undetermined.ts:5-11` 铁律 1／3；登记项见 `FLOOR_OF_IMPORTANCE_PENDING`）；
 * 2. **`L` 是每条痕迹自己的**（不是全局常数、也不是「三级固定」）：逐条注入 `floor`；
 * 3. 单条保留形不动：`r = L + (1 − L)·e^(−t/τ)`（`team/spec-memory-stacking.md:21`）；
 * 4. **叠加＝集合运算**：可读意群**取并集**，`R = |∪Uᵢ| / |U全部|`。本件只算集合读数，
 *    **不用** `1 − ∏(1 − rᵢ)`，也**不引入随机**；
 * 5. `t`／`τ` 一律调用方给；本件不读时钟、不读环境、不读随机（同输入逐字同输出）。
 *
 * ## 作废声明（逐字，报告首行同句）
 * **H85 的下界判据（`0.20／0.36／0.49／0.67`）作废，不得再引。**
 * 该阶梯是乘积式 `1 − ∏(1 − Lᵢ)` 在「各条 `L` 相同、且洞不重合」下的推论（`retention-curve.ts:33`、
 * `team/spec-memory-stacking.md:25`），与本轮口径冲突：`L` 逐条不同（由焦点／点亮次数定），叠加走集合并集。
 * 旧函数 `stackRetention`（`retention-curve.ts:266-308`）与那两处文档**本件未改、未删**——
 * 前者仍被 `core/cognition/trace-sign.ts:151` 值依赖（改它会把 H86 读数改成红）；`team/**` 不在本 run 写域。
 * 两套并存 + 文档悬挂的事实已上报（`app/reports/h88-stacking-v2.md`「未决」）。
 *
 * ## 落点与分工
 * - 本件（`core/numeric/`）只持**算式与集合读数**：`traceRetention`（逐条 `Lᵢ`）、`unionCoverage`（`R`）。
 * - 「哪些意群可读」（`Uᵢ`／`U全部`）由 `core/subconscious/overlay-groups.ts` 按既有判据算出，
 *   **本件不 import 潜意识库**（也就不会反向依赖）：调用方把键集传进来即可。
 * - `rᵢ` 不进 `R` 的算术：它唯一的去处是**该痕迹每个意群的 `readable`**（→ 侵蚀三态 → 是否在 `Uᵢ`）。
 *   这是本轮「集合运算、不用概率乘」的落法。
 */
/** 一个待定映射的**登记条目**（只有 id／理由／出处；**没有数值**）。 */
export interface FloorOfImportancePending {
    readonly id: string;
    readonly name: string;
    readonly reason: string;
    readonly source: string;
}
/**
 * **登记项**：`L = f(当次注意力焦点, 该意群被点亮次数)` 的映射**未载**。
 * 只登记 id／理由／出处，**不登记数**——取值必须由调用方注入（`undetermined.ts:5-11`）。
 */
export declare const FLOOR_OF_IMPORTANCE_PENDING: FloorOfImportancePending;
/** 重要程度的**两个自变量**（顺序＝裁定里的顺序：先焦点、后点亮次数）。 */
export interface ImportanceInput {
    /** **当次注意力焦点**是否落在此意群（`cache_attention` 在产品链上**无来源**，只能由调用方派生／注入）。 */
    readonly focusHit: boolean;
    /** 该意群**被点亮的次数**（真来源：`ReadabilityLedger.records[].activationCount`，无冷却）。 */
    readonly activationCount: number;
}
/** 注入的映射：`(focusHit, activationCount) → L`（纯函数，**不许读时钟／随机**）。 */
export type FloorOfImportance = (input: ImportanceInput) => number;
/**
 * **探测范围**（调用方给，本件不自定）：
 * `activationCounts`＝要验证单调与值域的有限个点亮次数；本件只在这些点上探测。
 */
export interface FloorOfImportanceProbe {
    readonly activationCounts: readonly number[];
}
/**
 * 校验并**冻结**注入的 `floorOfImportance`（缺注入／坏注入即抛，**代码里没有默认 L**）：
 * - 必须是函数；
 * - 在探测范围的每个点上返回**有限数**且 `0 ≤ L < 1`（`L` 是下界；`L=1` ⇒ 保留恒为 1）；
 * - **对点亮次数单调非降**（按探测范围升序逐点比）；
 * - **对焦点单调非降**（`L(focusHit=false) ≤ L(focusHit=true)`，同一 `activationCount` 下）。
 *
 * 反向（点亮反而降 L）⇒ 在这里就抛，不给「悄悄反向」的机会。
 */
export declare function requireFloorOfImportance(fn: unknown, probe: unknown): FloorOfImportance;
/** 一次逐条求值的输入（三个数**全由调用方给**，本件无默认值）。 */
export interface TraceRetentionInput {
    /** 该痕迹**自己的**下界 `L`（`0 ≤ L < 1`；由 `floorOfImportance` 得出后传进来）。 */
    readonly floor: number;
    /** 该痕迹**自己的** `τ`（秒，有限正数；形状同 `retention-curve.ts:194-204`，取值由调用方给）。 */
    readonly tauSeconds: number;
    /** 距该痕迹形成的时长（秒，有限且 ≥ 0）。 */
    readonly elapsedSeconds: number;
}
/** 逐条读数（`floor`／`τ`／`t` 一并发回，供核验方复算）。 */
export interface TraceRetentionReading {
    readonly retention: number;
    readonly m: number;
    readonly floor: number;
    readonly tauSeconds: number;
    readonly elapsedSeconds: number;
}
/**
 * **逐条保留** `r = floor + (1 − floor)·e^(−t/τ)`，`m = 1 − r`。
 *
 * - `t=0` ⇒ `r=1`（逐字，无浮点残差：`floor + (1 − floor) = 1`）；`t→∞` ⇒ `r→floor`；
 * - `r ∈ [floor, 1]`、对 `t` **严格递减**（`floor < 1` 且 `τ > 0` 时）；
 * - **不接受「三级固定 L」**：`floor` 必须显式给（生产链上由 `floorOfImportance` 按焦点／点亮次数得出）；
 * - 与 `retention-curve.ts:213-227` 的 `retentionOf` **同一条式子**（在 `L` 相同、`τ` 相同时数值一致）。
 */
export declare function traceRetention(input: unknown): TraceRetentionReading;
/** 一条痕迹的可读意群键集（`Uᵢ`；键口径由 `core/subconscious/overlay-groups.ts` 统一给 `sentenceId@start`）。 */
export interface TraceReadableSet {
    /** 读数标签（只用来对账／打印，不参与判断）。 */
    readonly label: string;
    readonly readableKeys: readonly string[];
}
/**
 * 叠加输入：`traces`＝各条痕迹的 `Uᵢ`，`allKeys`＝**同一 scope** 下全部意群键（`U全部`）。
 */
export interface OverlayInput {
    readonly traces: readonly TraceReadableSet[];
    readonly allKeys: readonly string[];
}
/** 单条痕迹的覆盖率读数。 */
export interface TraceCoverageReading {
    readonly label: string;
    readonly readableCount: number;
    /** 单条覆盖率＝`|Uᵢ| / |U全部|`。 */
    readonly coverage: number;
}
/** 叠加读数（并集 ＋ 逐条 ＋ 全集）。 */
export interface CoverageReading {
    /** `R = |∪Uᵢ| / |U全部|`。 */
    readonly coverage: number;
    readonly unionSize: number;
    readonly allSize: number;
    /** `∪Uᵢ`（按 `allKeys` 的次序排列 ⇒ 同输入逐字同序）。 */
    readonly unionKeys: readonly string[];
    readonly allKeys: readonly string[];
    readonly perTrace: readonly TraceCoverageReading[];
    /** `max |Uᵢ| / |U全部|`（判据②的对照：并集**不低于**它）。 */
    readonly maxTraceCoverage: number;
}
/**
 * **叠加（集合并集）**：`R = |∪Uᵢ| / |U全部|`（本轮口径；**不是** `1 − ∏(1 − rᵢ)`）。
 *
 * - **不合并内容**：本件只持键与集合读数，不读正文、不产出文本；
 * - **缺注入即抛**：`traces` 不是数组／为空、`allKeys` 不是数组／为空、键不是串／重复，一律抛
 *   （`U全部` 为空**不当 0 兜底**：分母为 0 不是「覆盖 0」，是口径缺失）；
 * - **越界即抛**：某条 `Uᵢ` 里出现不在 `allKeys` 里的键 ⇒ 抛并点名（两条痕迹不在同一 scope，`R` 无意义）；
 * - 并集恒有 `maxTraceCoverage ≤ R ≤ 1`（`R = 1` ⇔ 并集覆盖全集）。
 */
export declare function unionCoverage(input: unknown): CoverageReading;
