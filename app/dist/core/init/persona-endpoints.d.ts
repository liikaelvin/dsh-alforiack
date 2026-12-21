export declare const PERSONA_ENDPOINTS_VERSION = "persona-endpoints/v2";
export declare const RESTING_PERSONA_FILE = "app/data/resting-persona.json";
export declare const AFFECTION_PERSONA_FILE = "app/data/affection-persona.json";
/** 〔H259〕轴清单的事实源：`preset-axis.json:personalityAxes[]`（性格层 P1–P5）。两张端点表的 `axes` 必须与它逐位相等。 */
export declare const PRESET_AXIS_FILE = "app/data/preset-axis.json";
/** 端点自检容差：只吸收 JS 乘法的浮点末位误差（不是「差不多就行」的放水）。 */
export declare const ENDPOINT_TOL = 1e-9;
/** 一格：`a`＝该轴对这一维的**独立系数**（[−1,1]）；`low`/`high`＝由公式导出的两端。
 *  无基座的维（现只有 `aff_longing`）端点导不出 ⇒ 写 `0`／`0` 的**零差占位**（`basis` 里逐格声明，不主张基座为 0）。 */
export interface PersonaCell {
    readonly a: number;
    readonly basis: string;
    readonly low: number | null;
    readonly high: number | null;
}
/** 一维：**性格层每根轴**各一格（H259 起 P1–P5 五格；旧 7 格的形状不变）；`baseFallback` 只在该维没有矩阵基座时给（出处见 `baseFallbackWhy`）。 */
export interface PersonaDimRow {
    readonly cells: Readonly<Record<string, PersonaCell>>;
    readonly baseFallback?: number;
    readonly baseFallbackWhy?: string;
    readonly noBaseWhy?: string;
}
export interface PersonaTable {
    readonly version: string;
    /** 文件里登记的参考基座（`_reference`）：用来在装载期核「导出的端点是否等于表里写的端点」。 */
    readonly reference: Readonly<Record<string, number>>;
    readonly axes: readonly string[];
    readonly dims: Readonly<Record<string, PersonaDimRow>>;
}
/** 该维的值域（导出端点与运行时都必须落进去）：情绪维＝`restingOf` 的产出带，感情维＝该维参数区间。 */
export declare function dimRangeOf(dim: string): {
    readonly low: number;
    readonly high: number;
};
/** 严格装载：v2 形状 ＋ 一格不空 ＋ 端点必须等于公式导出值（表不许混手写数）。
 *  **导出**是为了反控制能拿真件之外的副本走**同一条闸**（`_tmp/h256/negcontrol.mjs`），不是给人换数据源用的。 */
export declare function loadPersonaTable(file: string): PersonaTable;
/**
 * 〔R68〕**轴 id → 参数 id**（`preset-axis.json:personalityAxes[]` 的同一个来源：`P1 → per_volatility`…）。
 *
 * 为什么加这一处：增益链（`core/act-modulate.ts:modulationOfAct`）吃的 `deps.personaParams` 是
 * **`per_*` 参数值**（按 `parameters.json` 区间归一成轴位），而落盘的初始化参数（`initParams.personaAxes`）
 * 是按**轴 id**（`P1`…`P5`）存的轴位。两者只差这一张对照表，**数值不换算**（`per_*` 区间就是 [0,1]，轴位 t 即值）。
 * 对照表只有这一处产出（不另抄一份；缺 `paramId` ⇒ 抛并点名，不猜）。
 */
export declare function personalityAxisParamsOfPreset(file?: string): readonly {
    readonly axis: string;
    readonly param: string;
}[];
/** 读 `preset-axis.json:personalityAxes[].id`（**轴清单的唯一事实源**）。缺文件／坏 JSON／空清单 ⇒ 抛错点名。 */
export declare function personalityAxisIdsOfPreset(file?: string): readonly string[];
/**
 * 〔H259〕**轴清单跟随的硬闸**：两张端点表的 `axes` 必须与 `preset-axis.personalityAxes[].id` **逐位相等**
 * （缺一根／多一根／顺序不同都抛）。理由：`runtime-params` 按表轴集装配 `per_*`，按 `personalityAxes` 取端点极性；
 * 两处一旦漂移，就会「表里有格、参数没值」或「参数有值、表里没格」，且 `h253-column-align` 的 D1 要到自检时才发现。
 * ⇒ 在**装载期**先抛、点名差异（fail loud，不静默对齐）。
 */
export declare function assertAxisListAligned(resting: PersonaTable, affection: PersonaTable, expected: readonly string[]): void;
/** 静息端点表（装载一次；库＝读一次、函数体内无 I/O）。 */
export declare const RESTING_PERSONA: PersonaTable;
/** 感情基础端点表（同上）。 */
export declare const AFFECTION_PERSONA: PersonaTable;
/** 〔H259〕轴清单（`preset-axis.json:personalityAxes[].id`，逐位＝端点的轴序）。 */
export declare const PERSONALITY_AXIS_IDS: readonly string[];
/** 该表覆盖的轴 id（＝跨件判据 C2 的比对项：须等于 `preset-axis.personalityAxes[].id`）。 */
export declare const personaAxisIds: (table: PersonaTable) => readonly string[];
/** 该表覆盖的维 id（顺序＝数据件顺序）。 */
export declare const personaDimIds: (table: PersonaTable) => readonly string[];
/** 逐格「缺格」清单（`维·轴`）。v2 一格都不许空 ⇒ 正常恒为空；此函数留着给 demo／判据脚本点名用：
 *  v1 时代它列的是「写不出依据的 null 格」，v2 起 null 已被禁到装载期（缺格即抛），所以这里只兜「表结构缺格」。 */
export declare function personaTableGaps(table: PersonaTable, label: string): readonly string[];
/** 该表里 a 全为 0 的维（形状退化／无基座；报告与 demo 用它点名，不静默）。 */
export declare function personaZeroDims(table: PersonaTable): readonly string[];
/** 插值结果：值、逐维增量、被值域夹住的维、逐条缺口（缺轴位／缺基座／系数全零的维）。 */
export interface PersonaAdjusted {
    readonly values: Readonly<Record<string, number>>;
    readonly deltas: Readonly<Record<string, number>>;
    readonly clamped: readonly string[];
    readonly gaps: readonly string[];
}
/**
 * 按端点表把 `base` 逐维修正：`value = base · (1 + Σ_axis a·(2·t − 1))`，再按该维值域夹住（夹了逐维点名）。
 *
 * 与 v1 的差别（H256）：v1 是 `base + Σ(t−0.5)(high−low)` —— 端点是被**写死**的绝对数，换一个角色基座不同、
 * 位移却相同；v2 的 `a` 是相对系数，位移随该角色的基座一起缩放（这就是「逐格独立系数」的意思）。
 *
 * @param table  端点表（`RESTING_PERSONA` / `AFFECTION_PERSONA`）
 * @param base   该角色该维的基础值（`restingOf` / `affectionBaseOf` 的同名维）
 * @param tAxes  轴 id → 归一化位 `t`（与 `restingOf` 同一把尺）；缺项**不按 0.5 顶**，只记缺口
 * @param label  读数前缀（`静息`／`感情基础`），只用于缺口文字
 */
export declare function applyPersonaEndpoints(table: PersonaTable, base: Readonly<Record<string, number>>, tAxes: Readonly<Record<string, number>>, label: string): PersonaAdjusted;
