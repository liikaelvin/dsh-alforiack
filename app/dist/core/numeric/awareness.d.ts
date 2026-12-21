/**
 * core/numeric/awareness.ts —— **觉醒度**（awareness）：连续数 ＋ 六档映射 ＋ 双向保底 ＋ 睡眠惯性
 *
 * 出处（逐条对行）：`team/spec-clarity.md`
 * - **L40–L46** 式：`觉醒度 = clamp( 主体(时段) + Σ偏移 − 睡眠惯性余量 , 双向保底 )` ⇒ 区间映射 ⇒ 档位 1–6；
 * - **L48–L49**「底层是**连续数**；档位只是**对外的映射**」／「**注入程度，不注入标签**」；
 * - **L53–L60** 六档原话口径；**L64**「4–6 都是『不回』」；**L65**「没有触觉」⇒ 唤醒只能言语；
 * - **L67–L80** 双向保底：**强制入睡**（连续清醒超上限 ⇒ 最深入睡档，「**偏移不得抵抗**」）与
 *   **强制清醒**（连续睡眠足够长 ⇒ 回档 1，「**惯性随后再来**」）；**L80**「两个时长各是多少**未定**」；
 * - **L88–L89** 睡眠惯性：「**低于**生物钟稳态，随后**单调**回升」「它是**衰减项**」。
 * - **L99–L104**／**L141–L147** 跃迁＝加能量：`E += v`、`E ≥ 当前档门槛 ⇒ 跳一档，E 归零`（§7）；
 * - **L106–L116** 醒后迟滞（**与上面的「惯性」同名不同物**）：余量按「醒来方式／生物钟相位／醒来前档位」三因子算（§8）。
 *
 * ## 铁律（本件只做这四件）
 * 1. **注入程度、不注入标签**（L48–L49）：`band` 只是**读数**，不进任何注入包；本件**不拼提示词**。
 * 2. **零模型、纯函数**：无 `fs`／无 node 内置／无端口／无时钟／无随机；同输入同输出。
 * 3. **派生量不可写**：觉醒度是算出来的派生量 ⇒ 本件**不含任何写盘／写入口**（不新增 API 路由，POST 数不变）。
 * 4. **不自读配置、缺注入即抛**：切点表／边界／保底两时长／惯性参数**一律由调用方注入**；缺或坏 ⇒ **抛**。
 *
 * ## 数值纪律（切点「待定」＝集中一处、且**不许落数**）
 * `AWARENESS_PENDING`（本文件内**唯一**一处）登记本件全部「文档未载」的定量项：五条切点、值域边界、
 * 保底两时长、惯性参数、「时段分布 ⇒ 主体值」的映射式。**一处都不许散在代码里，也一个数都不许自填**
 * （`core/numeric/undetermined.ts` L5–L11 既有纪律）。⇒ 切口是**结构**（`AWARENESS_CUT_COUNT` 恰 5 条，
 * 来自「六档」本身，不是取值），**值**全部注入。
 *
 * ## 失败面（三选一、逐类写完）
 * | 类 | 判据 | 后果 |
 * |---|---|---|
 * | **注入**（配置／结构） | 切点非恰 5 条／不严格递增／非有限；边界非法；保底两时长缺失或 ≤0；惯性形状不认识或参数非法 | **抛**（`assert*`，逐条具名） |
 * | **数据**（本轮测量值） | 主体值／三项偏移／惯性余量／连续时长缺失或非有限 | `Resolved.undetermined`（**不补 0**，原因点名缺哪一项） |
 * | **冲突态** | 同轮同时满足「强制入睡」与「强制清醒」 | **抛**（不静默取一） |
 */
import type { Resolved } from '../../types/numeric.js';
/** 档位：**只是对外的映射**，不是新状态（L48–L49）。 */
export type AwarenessBand = 1 | 2 | 3 | 4 | 5 | 6;
/** 六档 ⇒ 档数 6（L53–L60 的表行数；**结构量，不是取值**）。 */
export declare const AWARENESS_BAND_COUNT = 6;
/** 六档 ⇒ 切点**恰 5 条**（相邻档之间那条线；结构量）。 */
export declare const AWARENESS_CUT_COUNT = 5;
/** 唤醒条件（**只能言语**，L58–L60；**没有触觉**，L65）。 */
export type AwarenessWake = 'not-asleep' | 'single-utterance' | 'repeated-utterance' | 'sleep-through';
/** 一档的登记项（照 L53–L60 的表，不改口径）。 */
export interface AwarenessBandSpec {
    readonly band: AwarenessBand;
    /** 「状态」列（原话）。 */ readonly state: string;
    /** 「她的表现」列（原话）。 */ readonly behaviour: string;
    /** 「观察者能看到吗」列（原话）。 */ readonly observerVisible: string;
    /** 这一档**回不回**（L64：4–6 都是「不回」）。 */ readonly responds: boolean;
    /** 唤醒要什么言语刺激（L58–L60）。 */ readonly wake: AwarenessWake;
}
/** 六档常量表（行序＝档号，逐字照 `team/spec-clarity.md` L54–L59）。 */
export declare const AWARENESS_BANDS: readonly AwarenessBandSpec[];
/** 入睡档＝4／5／6（L64「4–6 都是『不回』」）。 */
export declare const SLEEPING_BANDS: readonly AwarenessBand[];
/** 档号守卫（不认识的档号**真报错**，不静默归某一档）。 */
export declare function isAwarenessBand(value: unknown): value is AwarenessBand;
/** 这一档是不是「不回」的入睡档（L64）。 */
export declare function isSleepingBand(band: AwarenessBand): boolean;
/** 按档号取登记项（取不到 ⇒ 抛）。 */
export declare function awarenessBandSpec(band: AwarenessBand): AwarenessBandSpec;
/** 一条待定项的登记（名／为什么未定／出处／以什么形式注入）。 */
export interface AwarenessPendingSpec {
    readonly id: string;
    readonly name: string;
    readonly reason: string;
    readonly source: string;
    /** 调用方以什么形式注入（**本件没有默认值、没有占位数值**）。 */
    readonly injectedAs: string;
}
/** 觉醒度全部待定项（**集中一处**）：只有 id 与出处，**没有数值**。 */
export declare const AWARENESS_PENDING: readonly AwarenessPendingSpec[];
/** 待定项的 id 全集。 */
export declare const AWARENESS_PENDING_IDS: readonly string[];
/** 按 id 取待定登记项（取不到 ⇒ 抛：防止代码里出现**未登记**的「未定」来源）。 */
export declare function awarenessPendingSpec(id: string): AwarenessPendingSpec;
/** 五条切点：`cuts[i]` ＝ 档 `i+1` 与档 `i+2` 之间那条线（值**注入**，见 `awareness.band_cuts`）。 */
export type AwarenessCuts = readonly [number, number, number, number, number];
/** 连续数的值域边界（**注入**，见 `awareness.scale_bounds`）。 */
export interface AwarenessBounds {
    readonly floor: number;
    readonly ceiling: number;
}
/** 三项偏移（L27–L30：天气／情绪／信条矛盾）——**各自由外部给值**，本件只求和。 */
export interface AwarenessOffsets {
    readonly weather: number;
    readonly emotion: number;
    readonly creedConflict: number;
}
/** 惯性的两种写法（**形状未载** ⇒ 两种都给，调用方选一种）。 */
export type InertiaShape = 'linear' | 'exponential';
/** 合法形状全集（不认识的形状 ⇒ **抛**）。 */
export declare const INERTIA_SHAPES: readonly InertiaShape[];
/** 惯性参数：全部**注入**（见 `awareness.inertia_params`）。 */
export interface InertiaParams {
    readonly shape: InertiaShape;
    /** 醒后瞬间的余量初值（L88「低于生物钟稳态」的那份差额）。 */
    readonly initialResidual: number;
    /** `exponential` 的速率（1/秒）；`linear` 不用，但同样要求是正有限数。 */
    readonly rateSeconds: number;
    /** 衰减地平线（秒）：到这条线余量**恰为 0**（L89「单调回升」的终点由调用方定）。 */
    readonly horizonSeconds: number;
    /** 已醒秒数。 */
    readonly awakenedSeconds: number;
}
/** 双向保底的两个时长（**注入**，L75–L78；数值未定，见 L80）。 */
export interface AwarenessGuards {
    /** 连续清醒超过它 ⇒ **强制入睡**（L75–L76）。 */ readonly awakeLimitSeconds: number;
    /** 连续睡眠达到它 ⇒ **强制清醒**（L77–L78）。 */ readonly sleepEnoughSeconds: number;
}
/** 保底方向；`null` ＝ 本轮两条硬约束都没触发。 */
export type AwarenessForced = 'sleep' | 'awake' | null;
/** 一轮的注入配置（**装配侧给**，本件不自读配置）。 */
export interface AwarenessConfig {
    readonly cuts: AwarenessCuts;
    readonly bounds: AwarenessBounds;
    readonly guards: AwarenessGuards;
}
/** 一轮的输入数据（**本轮测量值**；缺 ⇒ `undetermined`，不补 0）。 */
export interface AwarenessData {
    /** 主体值：调用方从「用户在场时段分布」算出（本件**不统计**，见 `awareness.subject_distribution_mapping`）。 */
    readonly subject: number;
    readonly offsets: AwarenessOffsets;
    /** 睡眠惯性余量（可由 `inertiaResidual` 算，也可由调用方直接给）。 */
    readonly inertiaResidual: number;
    /** 连续清醒秒数。 */ readonly awakeStreakSeconds: number;
    /** 连续睡眠秒数。 */ readonly sleepStreakSeconds: number;
}
/** 一轮读数的中间量（写回合对象用；与 `continuous` 出自同一份算式，不另算一份）。 */
export interface AwarenessParts {
    readonly subject: number;
    readonly weather: number;
    readonly emotion: number;
    readonly creedConflict: number;
    /** 三项偏移之和。 */ readonly offsetSum: number;
    readonly inertiaResidual: number;
    /** `主体 + Σ偏移 − 惯性余量`（钳制**之前**）。 */ readonly base: number;
    /** 保底钳制**之后**的连续数（＝`continuous`）。 */ readonly guarded: number;
    /** 只看连续数得到的档位（保底**之前**）；供读数与排错用。 */ readonly bandRaw: AwarenessBand;
}
/** 一轮的读数：**连续数** ＋ 档位 ＋ 保底方向 ＋ 中间量。 */
export interface AwarenessReading {
    readonly continuous: number;
    readonly band: AwarenessBand;
    readonly forced: AwarenessForced;
    readonly parts: AwarenessParts;
}
/** 切点表：**恰 5 条**、**严格递增**、全有限；违反 ⇒ 抛。 */
export declare function assertCutTable(cuts: readonly number[]): void;
/** 值域边界：有限、`floor < ceiling`、五条切点**都在界内**；违反 ⇒ 抛。 */
export declare function assertBounds(bounds: AwarenessBounds, cuts: readonly number[]): void;
/** 保底两时长：有限且 > 0；违反 ⇒ 抛（两个数是多少未定，见 L80）。 */
export declare function assertGuards(guards: AwarenessGuards): void;
/** 整份配置：三条都过才放行（缺注入 ⇒ 抛，本件无默认值）。 */
export declare function assertAwarenessConfig(config: AwarenessConfig): void;
/**
 * **六档映射**（L48「档位只是对外的映射」）。口径——**本件唯一一处**：
 * `band = 1 + #{ i : cuts[i] ≤ v }`（切点**归深的一档**）：
 * `v < cuts[0]` ⇒ 档 1；`cuts[0] ≤ v < cuts[1]` ⇒ 档 2；…；`v ≥ cuts[4]` ⇒ 档 6。
 * 例：`v` 恰等于 `cuts[0]` ⇒ **档 2**；恰等于 `cuts[4]` ⇒ **档 6**。
 */
export declare function bandOf(continuous: number, cuts: readonly number[]): AwarenessBand;
/**
 * **睡眠惯性余量**（L88–L89：「低于生物钟稳态，随后**单调**回升」「它是**衰减项**」）。
 * 形状（`awareness.inertia_params` 只登记参数、**形状未载** ⇒ 两种都实现，调用方选一种）：
 * - `linear`：`r(t) = initial · (1 − t / horizon)`；
 * - `exponential`：`r(t) = initial · (1 − (1 − e^(−rate·t)) / (1 − e^(−rate·horizon)))`（归一到 `r(horizon) = 0`）。
 * 两端：`t ≤ 0 ⇒ initial`；`t ≥ horizon ⇒ 0`。式内**没有可调常数**（1 是归一化的结构量，不是取值）。
 */
export declare function inertiaResidual(params: InertiaParams): number;
/**
 * **双向保底**（L75–L78）：两条**硬约束**，各自独立触发：
 * `awakeStreak ≥ awakeLimit` ⇒ `'sleep'`（强制入睡，「偏移不得抵抗」L76）；
 * `sleepStreak ≥ sleepEnough` ⇒ `'awake'`（强制清醒，「惯性随后再来」L78）。
 * 两者**同轮同时成立** ⇒ **抛**（不静默取一）。
 */
export declare function forcedState(awakeStreakSeconds: number, sleepStreakSeconds: number, guards: AwarenessGuards): AwarenessForced;
/**
 * 一轮觉醒度：`clamp( 主体 + Σ偏移 − 惯性余量 , 双向保底 )` ⇒ 连续数 ＋ 档位（L43／L48–L49）。
 *
 * 口径（**本件唯一一处**，`band` 与 `continuous` 的关系写死在这里）：
 * - `forced === null` ⇒ `band === bandOf(continuous, cuts)`（逐档边界见 `bandOf` 注释）；
 * - `forced === 'sleep'` ⇒ `band = 6`，连续数取 `max(base, cuts[4])` 再钳进值域（L76「偏移不得抵抗」）；
 * - `forced === 'awake'` ⇒ `band = 1`，连续数取 `clamp(cuts[0] − 惯性余量, floor, ceiling)`（L78「意识确认清醒」＋「惯性随后再来」）；
 *   ⚠️ 端点形态：`forced ≠ null` 时 `band` 是**硬约束**的结果，**不得用 `bandOf` 反推**——`awake` 且惯性余量为 0 时连续值恰等于 `cuts[0]`，`bandOf` 会读成档 2。
 */
export declare function computeAwareness(config: AwarenessConfig, data: AwarenessData): Resolved<AwarenessReading>;
/** 各档的唤醒能量门槛（**注入**，见 `awareness.wake_energy_thresholds`；只有入睡档 4–6 用得上）。 */
export type WakeEnergyThresholds = Readonly<Partial<Record<AwarenessBand, number>>>;
/** 一次刺激的输入：当前档 ＋ 已攒 E ＋ 评价层给的唤醒价值 ＋ 门槛表。 */
export interface WakeEnergyInput {
    readonly band: AwarenessBand;
    readonly energy: number;
    /** 评价层的**唤醒价值** `v ∈ [0,1]`（L137）。 */
    readonly value: number;
    readonly thresholds: WakeEnergyThresholds;
}
/** 一次跃迁的读数。 */
export interface WakeEnergyStep {
    /** 跃迁后的档位（跳了 ⇒ 档号 −1；醒来档 4 再跳一次 ⇒ 3，即「醒着」）。 */
    readonly band: AwarenessBand;
    /** 跃迁后的累积能量（跳了 ⇒ 0）。 */
    readonly energy: number;
    /** 本轮是否**跳档**（恰跳一档）。 */
    readonly jumped: boolean;
    /** 本轮用的门槛（读数／排错用；＝ `thresholds[band]`）。 */
    readonly threshold: number;
}
/** 取某档门槛：缺项／非正有限数 ⇒ **抛**（不补默认值）。 */
export declare function wakeEnergyThreshold(thresholds: WakeEnergyThresholds, band: AwarenessBand): number;
/**
 * **E 累积跃迁**（L101–L102／L145–L146）：
 * `E += v`；`E ≥ thresholds[band]` ⇒ 档号 −1、`E = 0`（**归零、不结转**），否则 `E` 只加不跳。
 *
 * 失败面（**抛**，逐条具名）：档号不认识；档 1–3 传 E（醒着不给唤醒价值，L139）；
 * `energy` 非有限或 < 0；`value` 非有限或 ∉ [0,1]（L137）；门槛缺项／非正。
 */
export declare function wakeEnergyStep(input: WakeEnergyInput): WakeEnergyStep;
/** 醒来方式（L112）：`natural` ＝ 生物钟到点自然觉醒；`woken` ＝ 被叫醒。 */
export type WakeKind = 'natural' | 'woken';
/** 生物钟相位（L113）：`trough` ＝ 低谷；`non-trough` ＝ 非低谷。 */
export type CircadianPhase = 'trough' | 'non-trough';
/** 三因子各自的系数（**注入**；同名字段的次序由 L112–L114 的方向锁定）。 */
export interface HysteresisFactors {
    readonly wakeKindFactor: Readonly<Record<WakeKind, number>>;
    readonly phaseFactor: Readonly<Record<CircadianPhase, number>>;
    /** 醒来前档位只可能是睡着档（4／5／6）；从 4 档拉起最小、6 档最大（L114）。 */
    readonly bandBeforeFactor: Readonly<Record<4 | 5 | 6, number>>;
}
/** 迟滞参数：三因子系数 ＋ 两个基准量 ＋ 速率（**全部注入**，见 `awareness.hysteresis_factors`）。 */
export interface HysteresisParams extends HysteresisFactors {
    /** 基准余量初值（自然醒、非低谷、4 档那个角的值）。 */ readonly baseInitialResidual: number;
    /** 基准地平线（秒）；与余量同乘三因子（「恢复慢」＝地平线更长）。 */ readonly baseHorizonSeconds: number;
    /** 衰减速率（1/秒；`linear` 不用于计算但同样要求正有限，与 `InertiaParams` 一致）。 */ readonly rateSeconds: number;
}
/** 三因子输入（**缺一即抛**，不补中性因子）。 */
export interface HysteresisInput {
    readonly wakeKind: WakeKind;
    readonly circadianPhase: CircadianPhase;
    /** 醒来前档位；只能是入睡档 4／5／6（L114）。 */
    readonly bandBefore: AwarenessBand;
}
/** 迟滞规格：直接喂 `inertiaResidual` 的三项 ＋ 生效的三因子读数。 */
export interface HysteresisSpec {
    readonly initialResidual: number;
    readonly horizonSeconds: number;
    readonly rateSeconds: number;
    readonly factors: Readonly<Record<'wakeKind' | 'circadianPhase' | 'bandBefore', number>>;
}
/** 系数表：方向必须与 L112–L114 一致（`natural < woken`、`non-trough < trough`、`4 < 5 < 6`），且都为正有限数。 */
export declare function assertHysteresisParams(params: HysteresisParams): void;
/**
 * **三因子 ⇒ 迟滞规格**（L108「余量不是常数，按三个因子算」）。
 * 单调性由 `assertHysteresisParams` 的方向校验保证：`natural < woken`、`trough > non-trough`、`6 > 5 > 4`。
 */
export declare function hysteresisOf(input: HysteresisInput, params: HysteresisParams): HysteresisSpec;
/**
 * **迟滞余量**（L106–L116 ＋ L88–L89）：本件**唯一**把三因子规格接到既有衰减式的地方——
 * 不复制衰减式，直接调 `inertiaResidual`（形状仍由调用方注入：L88–L89 只载「单调衰减」，形状未载）。
 */
export declare function hysteresisResidual(spec: HysteresisSpec, shape: InertiaShape, awakenedSeconds: number): number;
