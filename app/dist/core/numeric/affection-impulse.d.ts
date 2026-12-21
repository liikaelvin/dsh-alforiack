/**
 * core/numeric/affection-impulse.ts —— **#39 感情推动幅度表**的读取与换算（R71 建表；R83 重建为 7×6）
 *
 * ## 出处与现状
 * - `参数清单.md` #39「各维冲击的幅度表」：**此前只登记名字，表没写**（`affection-impact.ts:10` 自认「档宽未载 ⇒ 不换算」）。
 * - 表在 `app/data/affection-impulse.json`（`_meta.status`＝「团队构造·待所有者确认」）：
 *   **行＝评价层七行为**（与 `../act-judge.js:ACT_IDS` 逐字同 id：露／给／要／挡／攻／退／平，主语＝他（他的行为）），
 *   **列＝感情六维**，规模 7 × 6 ＝ **42 格**；逐格 `{ value: 数字｜null, basis: 一句依据 }`
 *   （`value: null` ＝ 该维**无依据**，`basis` 写明理由；**不按 0 顶**）。
 * - 〔R84〕**这张表改由心理学定符号**（所有者裁定：「没对上说明是错的。动力学理论来源于心理学或者常识。」）：
 *   先立「预期方向表」（七行为 × 六维＝42 格，逐格符号 +／−／0／? ＋一句心理依据），再拿它对齐 R83 的表：
 *   符号对不上就改（露×亲密由负改正、退×亲密由负改正、攻×亲密由「几乎不推」改为明确强负，另 5 处同理）；
 *   幅度按心理强度档给（极强≥0.020／强≥0.010／中≥0.005／弱>0），**不再由投影算式产生**，尺度上界仍锚在
 *   最强一格（＝情绪侧锚 `攻·重.d_anger` 的 1/10，沿用 R71）；档宽＝最强一格/3（#35，只作标注与单次上限）。
 *
 * ## 〔B-40〕档宽改**派生量**：`档宽_i ＝ Q_i ÷ capSteps`（DECISIONS #75／`docs/proposal/misc.md` §一）
 * - 数据件里的 `stepWidth` 从裸常数改成 `{base, shape:{formula, derivedFrom, constructor, midpointValue, gain, pendingSwitch}, bounds}`；
 *   **代码里没有一格默认值**（缺段／缺项 ⇒ 抛并点名），系数也全在数据件；
 * - 唯一自由度＝「她自己的量程上界 ÷ 3」：人格只经 `s_i`（易感度 v × 承诺 c）**携带一次**，档宽自己**不挂**人格乘子；
 * - **中位人逐位不动**：`v = c = 0.5 ⇒ s = 1 ⇒ 档宽 ＝ base ＝ 改前的 0.010677`（`midpointValue` 装载时逐位比对）；
 * - `cap_i ＝ capSteps × 档宽_i ＝ Q_i`（随人），不再挂标称常数 0.032031；
 * - **缺轴 ⇒ 抛**（{@link requireImpulseAxes}／{@link stepWidthOf}／{@link rangeTopOf}）：不按 0.5 顶；
 *   产品路径由入口两态化（`adapters/affection-impulse-wire.ts:impulseAxesOrGap`）——缺轴只让「她的档宽」这一格不出现。
 *   生成器：`app/scripts/r84-impulse-psych.mjs`（R83 的投影生成器已归档到 `_tmp/r84/attic/`，跑它会覆盖回旧口径）。
 *
 * ## 〔R83〕**没有映射层**
 * R71 曾把七行为折成四类事件（旧命名连同映射常量／数据键**整段删除**，来龙去脉写在数据件 `_meta.lineage` 那一句里），
 * `要` 当时还被标成「不登记」⇒ 一次索取对感情是**零影响**。所有者裁定「7行为为什么还要映射一遍？」⇒ 折类那一段删干净：
 * 行为 id 就是表的行键，`impulseOfAct` **直接查表**（见 `rows[act]`），不再有中间层、不再有「不登记」的行为。
 *
 * ## 本件只做三件事（不算新式）
 * 1. **校验**：表缺行／缺格／`basis` 为空／非有限数 ⇒ **抛并点名**（缺项不补、不按 0 顶）；
 * 2. **行为 ⇒ 行**：七行必须齐、行键＝行内 `act`＝`ACT_IDS` 逐字相同（缺一行 ⇒ 抛，不折类、不猜）；
 * 3. **行 ⇒ 逐维幅度**：`value × (本轮力度系数 ÷ 代表力度系数)`，再逐维钳到 `±capSteps × 档宽`（#35：单次最多 3 档）。
 *
 * ## 纪律
 * - **表里 `value: null` 的格 ⇒ 该维这一轮不落值**（并把该格的 `basis` 写进 `skipped`）；**整张表缺 ⇒ 整条腿不启用**（调用方给 `null`，不拿 0 顶）。
 * - 算式（回归腿／漂移腿／冲击位移）一行不改：这一条腿在 `affection-impact.ts` 里是**新加的一笔染色**，可有可无。
 */
import { type ActId } from '../act-judge.js';
/** 表的行键（＝评价层七行为，逐字同 `ACT_IDS`）。 */
export declare const IMPULSE_ACTS: readonly ["露", "给", "要", "挡", "攻", "退", "平"];
export type ImpulseAct = ActId;
/** 一格（有依据或明确无依据的格）。 */
export interface ImpulseCell {
    /** 有符号幅度（感情维单位）；`null` ＝ 该维**无依据**（见 `basis`）。 */
    readonly value: number | null;
    /** 依据一行：投影项与净推动；无依据时写「为什么没有依据」。**不许为空串**。 */
    readonly basis: string;
}
/** 一行（一个行为）的一行。 */
export interface ImpulseRow {
    /** 行为 id（＝行键；与 `ACT_IDS` 逐字相同）。 */
    readonly act: ImpulseAct;
    /** 代表力度（`act·force` 里那个 force；本行的 `value` 是按它算的）。 */
    readonly force: string;
    readonly why: string;
    /** 六维；每格都是 `{ value, basis }`（`value: null` ＝ 无依据）。 */
    readonly dims: Readonly<Record<string, ImpulseCell>>;
}
/** 〔B-40〕量程增益 `s_i` 的形状（系数在**数据件**里，本件一格默认数都没有）。 */
export interface ImpulseGainSpec {
    /** 人读式子（与 {@link rangeGainOf} 同形）。 */
    readonly formula: string;
    /** 形状出处（哪份文档／哪条审计条目给的这个式子）。 */
    readonly source: string;
    /** 易感度那一半：`a + b·v`。 */
    readonly volatility: {
        readonly base: number;
        readonly slope: number;
    };
    /** 承诺那一半：`a + b·c`（`c`＝`(承诺 + 1) / 2`）。 */
    readonly commitment: {
        readonly base: number;
        readonly slope: number;
    };
    /** 中点值（`v = c = 0.5` 时的 `s`；须恰为 1 ⇒ 中位人不动）。 */
    readonly midpoint: number;
    /** `s` 在全域上的界。 */
    readonly bounds: {
        readonly min: number;
        readonly max: number;
    };
}
/** 〔B-40〕**待裁的切换**：`Q_i` 的底数取「标称锚」还是「表内实测最大格」。 */
export interface StepWidthPendingSwitch {
    /** 切换后的 `base`。 */
    readonly to: number;
    readonly formula: string;
    readonly why: string;
    readonly status: string;
}
/** 〔B-40〕档宽段：`{base, shape, bounds}`（`base`＝中位人锚点＝改前的数）。 */
export interface ImpulseStepWidth {
    /** 中位人的 1 档（＝改前的 0.010677；逐人档宽＝`base × s_i`）。 */
    readonly base: number;
    readonly shape: {
        /** 一律「团队构造值…」（不许冒充定稿）。 */
        readonly constructor: string;
        /** 人读式子（`stepWidth_i = Q_i ÷ capSteps`）。 */
        readonly formula: string;
        /** 由哪几根轴派生。 */
        readonly derivedFrom: readonly string[];
        /** 中点值；须与 `base` **逐位**相同。 */
        readonly midpointValue: number;
        readonly gain: ImpulseGainSpec;
        /** 本单不动数、只登记「何时切到表内实测最大格」的那一条。 */
        readonly pendingSwitch?: StepWidthPendingSwitch;
    };
    /** `base × s` 在全域上的界。 */
    readonly bounds: {
        readonly min: number;
        readonly max: number;
    };
    readonly unit: string;
}
/**
 * 〔B-40〕**档宽的两根自变量**（缺一根 ⇒ 抛并点名，不按 0.5 顶）。
 * - `volatility`：易感度＝断面 `initParams.personaAxes.P1`（＝`per_volatility`），域 [0,1]；
 * - `commitment`：承诺＝感情维 `aff_commitment`，域 [-1,1]（`c = (承诺 + 1) / 2`，与
 *   `docs/proposal/misc.md` §0 的记号一致）。
 */
export interface ImpulseAxes {
    readonly volatility: number;
    readonly commitment: number;
}
/** 数据件（`app/data/affection-impulse.json`）。 */
export interface ImpulseTable {
    /** 〔B-40〕档宽段：`{base, shape, bounds}`（不再是一个裸常数）。 */
    readonly stepWidth: ImpulseStepWidth;
    /** #35：单次冲击最多几档。 */
    readonly capSteps: number;
    /** 力度系数（轻／中／重；与 `act-weights.json:forceFactor` 同一个数，由加载侧抄进来，本件不读盘）。 */
    readonly forceFactors: Readonly<Record<string, number>>;
    /** 七行（键＝行为 id）。 */
    readonly rows: Readonly<Record<string, ImpulseRow>>;
}
/**
 * 〔B-40〕**校验并读回档宽的两根自变量**（缺一根／越界 ⇒ 抛并点名；**不按 0.5 顶**）。
 * 域：易感度 `v ∈ [0,1]`（轴位）；承诺 `∈ [-1,1]`（感情维的既有值域）。
 */
export declare function requireImpulseAxes(raw: unknown): ImpulseAxes;
/** 承诺维 ⇒ 台阶记号 `c ＝ (承诺 + 1) / 2 ∈ [0,1]`（`misc.md` §0 的记号）。 */
export declare function commitmentScaleOf(commitment: number): number;
/**
 * 〔B-40〕**她自己的量程增益** `s_i`（纯函数；系数全从数据件读，代码里没有一格数）。
 *
 * `s(v, c) = (gv.base + gv.slope·v) · (gc.base + gc.slope·c)`，`c ＝ (承诺 + 1) / 2`。
 * `v = c = 0.5` 时恰为 1（装载时已比对过）；两端由 `shape.gain.bounds` 给（不信手写数）。
 */
export declare function rangeGainOf(table: ImpulseTable, axes: ImpulseAxes): number;
/** 〔B-40〕**她的一档**：`stepWidth_i ＝ base × s_i`（＝`Q_i ÷ capSteps`；中位人 `s=1` ⇒ 逐位等于 `base`）。 */
export declare function stepWidthOf(table: ImpulseTable, axes: ImpulseAxes): number;
/**
 * 〔B-40〕**她一轮能推到的最大绝对值** `Q_i`（＝她的档宽 × capSteps）。
 *
 * 与 `misc.md` §一 ④ 的式子逐字同形：`Q_i = max_{行为,力度,维}|cell·forceScale·s_i|`，
 * 而表内 `max|cell·forceScale| = capSteps × base`（＝3 × 中位人档宽）⇒ `Q_i = capSteps × stepWidth_i`。
 * **不许**把它叫 `endpoint`：矩阵腿的端点 `e` 仍原样取客观表那一格（#44「一个数不改」）。
 */
export declare function rangeTopOf(table: ImpulseTable, axes: ImpulseAxes): number;
/** 〔B-40〕**她的 3 档帽** `cap_i ＝ Q_i`（随人；不再挂标称常数 0.032031）。同 {@link rangeTopOf}。 */
export declare function capOf(table: ImpulseTable, axes: ImpulseAxes): number;
/**
 * **校验并读回**一张幅度表（形状不对 ⇒ 抛并点名；**不补格、不按 0 顶**）。
 * @param where 报错时点名用的来源（数据件路径）
 */
export declare function validateImpulseTable(raw: unknown, where?: string): ImpulseTable;
/** 一行行为的换算读数（逐维：幅度、档数、是否被上限钳住）。 */
export interface ImpulseReading {
    /** 本轮行为（＝表里的行键）。 */
    readonly act: ImpulseAct;
    /** 代表力度（表里这一行按它算的）与本轮力度。 */
    readonly representativeForce: string;
    readonly force: string;
    /** 力度换算：本轮力度系数 ÷ 代表力度系数。 */
    readonly forceScale: number;
    /** 逐维幅度（有符号；维单位）。表里 `value: null` 的维**不出现**（缺依据不落值）。 */
    readonly perDim: Readonly<Record<string, number>>;
    /** 逐维档数（＝|幅度| ÷ **她的**档宽；钳之前的值也留着看是否顶到上限）。 */
    readonly steps: Readonly<Record<string, number>>;
    /** 被「最多 3 档」钳住的维。 */
    readonly capped: readonly string[];
    /** 不落值的维与原因（表里 `value: null` 的那一格的 `basis`）。 */
    readonly skipped: Readonly<Record<string, string>>;
    /** 〔B-40〕她的量程增益 `s_i`；**未给轴 ⇒ `null`**。 */
    readonly rangeGain: number | null;
    /** 〔B-40〕她的一档（`base × s_i`）；**未给轴 ⇒ `null`**（不按 `base` 冒充「她已经算过了」）。 */
    readonly stepWidth: number | null;
    /** 〔B-40〕她的 3 档帽 `cap_i ＝ Q_i`；**未给轴 ⇒ `null`**。 */
    readonly rangeTop: number | null;
    /** 〔B-40〕档数／档宽的口径一句话（未给轴时点名为什么是「中位人那一档」）。 */
    readonly stepWidthWhy: string;
    readonly why: string;
}
/**
 * **一个行为 ⇒ 逐感情维的推动幅度**（纯函数，读表；不读盘）。**直接查表**：行为 id 就是行键（R83：无映射层）。
 *
 * 〔B-40〕`axes` 给了 ⇒ 档数按**她自己的档宽**算（`stepWidth_i`），读数另带 `rangeGain`／`stepWidth`／`rangeTop`（＝`cap_i`）；
 * 不给 ⇒ 档数按中位人那一档（`base`）算、三格记 `null`（缺轴抛在 {@link requireImpulseAxes}／{@link stepWidthOf} 上，
 * 本函数**不替任何人编一根轴**）。**逐维幅度 `perDim` 两种情形都逐位相同**：`s_i` 乘进表值是另一单的事
 * （`docs/proposal/misc.md` §4.2 明令不许乘在 `:165`，那会让「端点＝客观表那一格」被偷偷改写）。
 *
 * @param table 已校验的表（{@link validateImpulseTable} 的产出）
 * @param act   本轮行为（`act-judge` 的 `judged.act`；七行为之一）
 * @param force 本轮力度（`judged.force`，键须在表的 `forceFactors` 里）
 * @param axes  〔B-40〕她的两根轴（易感度／承诺）；缺 ⇒ 档三格 `null`、`stepWidthWhy` 点名，**不抛**（产品路径不许因缺轴 500）
 */
export declare function impulseOfAct(table: ImpulseTable, act: string, force: string, axes?: ImpulseAxes | null): ImpulseReading;
