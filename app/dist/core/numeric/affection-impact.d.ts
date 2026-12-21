import type { ThresholdRiseByAvoidance } from './dynamics.js';
import type { Resolved } from '../../types/numeric.js';
/** 感情六维（`id-authority.ts`）。 */
export declare const AFFECTION_DIMENSIONS: readonly ["aff_intimacy", "aff_commitment", "aff_trust", "aff_longing", "aff_attach_anx", "aff_attach_avo"];
/** §四 拉动对应表：情绪维 → 感情维的**方向**（幅度＝#39 未载；空表＝该维不由单维情绪驱动）。 */
export declare const AFFECTION_DRIVERS: Readonly<Record<string, Readonly<Record<string, 1 | -1>>>>;
/** 冲击检测入参（调制形状与幅度表未载 ⇒ 可选）。 */
export interface ImpactInput {
    readonly emotion: Readonly<Record<string, number>>;
    readonly theta: {
        readonly base: number;
        readonly min: number;
    };
    readonly capC: number;
    readonly anxiety: number;
    readonly avoidance: number;
    readonly shift?: ((anxiety: number) => number) | null;
    readonly rise?: ThresholdRiseByAvoidance | null;
    readonly steps?: number | null;
    /**
     * 〔所有者 2026-12-05〕**全系统统一的冲击结论**（`core/numeric/shock.ts:judgeAppraisalShock` 的唯一出口）。
     * 给了 ⇒ `triggered` 用它，**不再按「情绪某维 ≥ θ」自己再判一次**（那会变成第二套判据）；
     * 没给 ⇒ 保留旧判据（θ），并在 `gaps` 里点名「未拿到统一冲击状态」。
     */
    readonly shock?: {
        readonly shock: boolean;
        readonly basis: string;
    } | null;
}
/** 冲击读数：`triggered`＋两个上限（幅度 C／档数 3）＋未载项。 */
export interface ImpactFinding {
    readonly triggered: boolean;
    readonly dimension: string;
    readonly intensity: number;
    readonly theta: number;
    readonly magnitude: number;
    readonly steps: number;
    readonly gaps: readonly string[];
}
/** 冲击检测：强度＝十维最大值（「某维 ≥ θ」）⇒ 判 θ（未注入调制则不调制）⇒ 幅度封顶 ⇒ 档数封顶。 */
export declare function detectImpact(input: ImpactInput): Resolved<ImpactFinding>;
/** 六维一步入参（`impactSteps`＝档数、`stepWidth`＝1 档在维单位上的宽度；两者**都不给**时按归一化幅度落位移）。 */
export interface AffectionUpdateInput {
    readonly current: Readonly<Record<string, number>>;
    readonly base: Readonly<Record<string, number>>;
    readonly bounds: Readonly<Record<string, readonly [number, number]>>;
    readonly regressionRate: number;
    readonly beta?: number | null;
    readonly gain?: number | null;
    readonly push?: Readonly<Record<string, number>> | null;
    readonly impact?: ImpactFinding | null;
    readonly impactSteps?: Readonly<Record<string, number>> | null;
    readonly stepWidth?: number | null;
    /** **暂缺维**（〔R05〕，如 `aff_longing`＝`status:'pendingDriver'`）：不进式子、不出值、不登记 `changed`。
     *  清单由上游按数据件给（`affection-state.ts:skipped`）；**基础维缺值仍抛**，不在此列。 */
    readonly skipped?: readonly string[] | null;
    /**
     * 〔R54·G12〕**漂移系数**（`app/data/approved-values-stage3.json:80` `aff.drift_coefficient` #29，已批 0.03，
     * `unit` 原文「每单位真实时间(基准带宽 0.02–0.05 的中点)」）。
     * 语义位置＝`感情更新机制.md` §9.3 的**偏移量腿**：`偏移量 = (窗口统计值 − 当前感情值) × 感情更新系数`。
     * ★ **与 `regressionRate`（#30 回归系数 0.02）不是同一个数、不是同一条腿**：
     * 回归量＝`(基础值 − 当前值) × 回归系数`；两者**分别落、不合并、不互相替代**。
     * 不给 ⇒ 漂移腿不发生（记 gap），回归腿照旧。
     */
    readonly driftCoefficient?: number | null;
    /**
     * 〔R54·G12〕**窗口统计值**（逐感情维；§9.3 式子里的「窗口统计值」）——漂移腿的唯一输入。
     * 由调用方从**情绪窗口统计**给（本件不自己算窗口、不补线）；某维缺值 ⇒ 该维漂移量不发生并记 gap。
     * 不给 ⇒ 漂移腿整条不发生（**不拿当前值/基线顶**）。
     */
    readonly windowStat?: Readonly<Record<string, number>> | null;
    /**
     * 〔R60〕**驱动维**（数据件带 `driver` 的行，现为 `aff_longing`）：这一维**不走进式子**（既不走回归量、
     * 也不走漂移腿），值直接取 `driverValues` 里的那个读数（驱动源＝期待窗口的「被满足比例」两阶段函数）。
     * 清单由上游按数据件给（`affection-state.ts:driven`）；值缺（窗口里没有已定论样本）时上游把它放进 `skipped`，
     * 本件不按 0 顶、不拿当前值顶。
     */
    readonly drivenIds?: readonly string[] | null;
    /** 〔R60〕驱动维的值（逐维；键必须在 `drivenIds` 里，否则抛——不静默忽略一个没登记的驱动值）。 */
    readonly driverValues?: Readonly<Record<string, number>> | null;
    /**
     * 〔R71·#39〕**感情推动幅度表给的那一笔**（逐感情维，维单位，有符号）。
     *
     * 来路：`core/numeric/affection-impulse.ts:impulseOfAct`（表在 `app/data/affection-impulse.json`，
     * `_meta.status`＝「团队构造·待所有者确认」）。本件**不改任何既有算式**：这一笔只是**多加一条染色**
     * （与回归量／漂移量／冲击位移并列落进 `composeDimension` 的 `stains`），并单独记一格读数 `impulse`。
     *
     * 缺省／`null` ⇒ **这条腿不发生**（`impulse.why` 写「幅度表未载」）；**不按 0 顶**。
     */
    readonly impulse?: Readonly<Record<string, number>> | null;
    /**
     * 〔R87〕**期待结账给的那一笔**（逐感情维，维单位，有符号）——现只用于 `aff_trust`。
     *
     * 来路：`core/memory/expectation-window.ts:trustSettlementOf`（系数在 `app/data/expectation.json:params.trust`）：
     * 期待**兑现** ⇒ 信任微升；**失约** ⇒ 按分量降（明示重、隐形轻）；**仍悬着** ⇒ 一笔都没有（Δ=0）。
     * 本件**不改任何既有算式**：这一笔只是**多加一条染色**（与回归量／漂移量／冲击位移／行为推动并列进
     * `composeDimension` 的 `stains`），并单独记一格读数 `expectation`。**基线一格不动**（验收⑦）。
     *
     * 缺省／`null` ⇒ 这条腿不发生（`expectation.why` 写「没有结账」）；**不按 0 顶**。
     * 与乙方案（`#39` 表信任列清空、只留「退」）合起来保证：同一件事不会被算两遍。
     */
    readonly expectation?: Readonly<Record<string, number>> | null;
    /**
     * 〔R110〕**沉淀层给的那一笔**（逐感情维，维单位，**有符号**）——**不是**染色，而是**把回归腿的目标挪一挪**：
     * 逐维 `目标 = base + settle_d`（改前目标就是 `base`）。
     *
     * 来路：`core/numeric/sediment.ts:sedimentOf`（窗口＝`app/data/settle-map.json:windowDays`，权重同在数据件）。
     * 为什么是「挪目标」而不是「推一下」：沉淀是「她此刻会被拉回的位置」，不是一次性推动 ⇒ 情绪自己退，
     * 占用占比回落，settle 自然退到 0（不需要任何时效／衰减参数——所有者裁定「不想用一个数字写死」）。
     *
     * **不写 base、不写 13 轴**：`base` 与轴一格不动（R62／R109 的两道闸照旧）。
     * 缺省／`null`／某维没值 ⇒ 该维目标**仍是 `base`**，算式与改前逐位相同（`base + 0 === base`）。
     */
    readonly settle?: Readonly<Record<string, number>> | null;
}
export interface AffectionStepResult {
    readonly after: Readonly<Record<string, number>>;
    readonly changed: readonly {
        readonly id: string;
        readonly before: number;
        readonly after: number;
        readonly delta: number;
    }[];
    readonly impact: {
        readonly steps: Readonly<Record<string, number>>;
        readonly deltas: Readonly<Record<string, number>>;
    } | null;
    readonly consolidation: {
        readonly required: boolean;
        readonly impactStrength: number | null;
    };
    /** 〔R54·G12〕**漂移腿读数**：`applied`＝本轮是否真落了偏移量；`offsets`＝逐维偏移量；`why`＝没发生的原话。 */
    readonly drift: {
        readonly applied: boolean;
        readonly coefficient: number | null;
        readonly offsets: Readonly<Record<string, number>>;
        readonly why: string | null;
    };
    readonly gaps: readonly string[];
    /** 本次真的跳过的暂缺维 id（逐条来自入参；空数组＝没有暂缺维）。 */
    readonly skipped: readonly string[];
    /** 〔R60〕**驱动维读数**：这一轮哪些驱动维落了值、值多少、前一格是多少（`before:null`＝没有上一轮的值）。 */
    readonly driven: {
        readonly applied: readonly {
            readonly id: string;
            readonly value: number;
            readonly before: number | null;
        }[];
        readonly why: string | null;
    };
    /**
     * 〔R71·#39／R83〕**行为推动腿读数**：`applied`＝本轮是否真落了这一笔；`magnitudes`＝逐维（有符号）；
     * `why`＝没发生／某维没落值的原话（缺表 ⇒ 不启用，不按 0 顶）。
     */
    readonly impulse: {
        readonly applied: boolean;
        readonly magnitudes: Readonly<Record<string, number>>;
        readonly why: string | null;
    };
    /**
     * 〔R87〕**期待结账腿读数**：`applied`＝本轮真落了这一笔；`deltas`＝逐维位移（现只有 `aff_trust`）；
     * `why`＝没发生的原话（没有新定论／悬着不计入）。缺省不给 ⇒ 这一格照实写「没有结账」。
     */
    readonly expectation: {
        readonly applied: boolean;
        readonly deltas: Readonly<Record<string, number>>;
        readonly why: string | null;
    };
    /**
     * 〔R110〕**沉淀层读数**：`values`＝这一轮收到的 settle（有符号）；`targets`＝该维回归目标 `base + settle`；
     * `applied`＝是否真挪了目标（有值才算）；`why`＝没挪的原话（缺省不按 0 之外的数顶）。
     */
    readonly settle: {
        readonly applied: boolean;
        readonly values: Readonly<Record<string, number>>;
        readonly targets: Readonly<Record<string, number>>;
        readonly why: string | null;
    };
}
/**
 * 六维一步：逐维 `回归量（有推动则连续式 s·k·g(d)−d·r）＋ 冲击位移`，再 `clamp(基线＋Σ染色)`。
 * 冲击触发 ⇒ `consolidation.required`（§3.2 第 1 件事：生成一条长期记忆）。⚠️ `impactStrength` 沿用情绪维量纲（0–1）；
 * 记忆的「情感强度」是 0–10（`记忆系统` L210），换算未载 ⇒ 本件不换算（写入口在记忆段）。
 */
export declare function affectionStep(input: AffectionUpdateInput): Resolved<AffectionStepResult>;
