/**
 * core/numeric/retention-curve.ts —— **细节保留曲线 `保留(t)=L+(1−L)·(1+t/t_eff)^(−b)`（幂律＋下界）与模糊度 `m=1−保留`**
 *
 * ## 出处（逐条照 `team/spec-forgetting.md`）
 * - `:13-16` 式：`保留率 = 艾宾浩斯曲线(龄期) × 情绪调制 × 激活叠加`、`m = 1 − 保留率`；
 * - `:23-26` 四点基数（老模块实测）：20 分钟 58% ／ 1 小时 44.2% ／ 1 天 33.7% ／ 1 周 25%
 *   （与 `core/memory/ebbinghaus-retention.ts:28-33`、`core/numeric/forgetting.ts:50-55` 同一批读数）；
 * - `:28`「永不到 0」⇒ 曲线有**下界 `L`**；`:29`「情绪越强…衰减更慢」；`:39-49` 激活＝**叠加**、**永不回拨**；
 * - 形状：`L`（〔H170〕按**覆盖事实**二分，见 §〔H170〕）、`t_eff = t₀·(1+a·weight)·(冲击?k:1)`、`保留(t)=L+(1−L)·(1+t/t_eff)^(−b)`。
 *   〔H136〕**由单指数 `e^(−t/τ)` 换代为幂律**（brief 口径）：`t₀`（原 `τ₀`）＋ 指数 `b`（新）都必传、都进严格校验。
 *
 * ## 参数取值：**本件一个数都不落**（登记 ＋ 必传注入 ＋ 缺即抛）
 * 简报写「参数先给占位常量并集中一处」。**占位数值在仓里是违约**：
 * `core/numeric/undetermined.ts:5-11` 铁律 1「一律不得自造、不得填默认值、不得写占位数值」，
 * 铁律 3「取值只能由调用方传入，代码里没有默认值」；H81 同例（`app/reports/h81-clarity-core.md` §一）。
 * ⇒ 落法＝`RETENTION_PARAM_PENDING`（**集中一处**：只有 id／理由／出处，**没有数**）
 * ＋ `requireRetentionParams()`（缺哪项就点名哪项并抛，**不兜底**）。
 * 六个待定项：`mem.retention_floor_by_level`（三级 L）／`mem.retention_tau0_seconds`（t₀，字段名 `t0Seconds`）／
 * `mem.retention_power_b`（b，H136 新增）／`mem.retention_weight_coeff`（a）／`mem.retention_shock_factor`（k）／
 * `mem.retention_emotion_gain`（g）。
 *
 * ## 〔H104·F-02／F-05〕三项显式结构（**本单落地**）
 * `保留 = 曲线(龄期) × 情绪调制 × 激活叠加`（spec `:15` 字面），逐项：
 * 1. **曲线(龄期)** ＝ `L + (1−L)·(1 + t/t_eff)^(−b)`（H136 换代；`t_eff` 见 `tEffSecondsOf`，原单指数 `e^(−t/τ)` 已换）；
 * 2. **情绪调制** ＝ `1 + g·强度`，`g`＝`mem.retention_emotion_gain`（**新登记项，本件不给数**），
 *    强度＝载荷的 `emotionStrength`（`detail-forgetting-payload.ts`；**缺／坏 ⇒ 抛**，不按 0 顶）。
 *    方向依据 spec `:29`「当时情绪越强，整条曲线往右拉（衰减更慢）」⇒ `g ≥ 0` 由校验保证（强度 ↑ ⇒ 同一 `t` 保留 ↑）；
 * 3. **激活叠加** ＝ 注入的 `activationFactor`（`RetentionInput.activationFactor`，**无默认值**）；**未注入则取恒等 1**，
 *    这是 h84 已登记读法（spec `:39-49`：激活＝新增一条细节绑同一点、**不改旧细节的 `m`**），不是新造的数值；
 *    该读法与 spec `:15` 的「× 激活叠加」在语义上仍有冲突（D-5，待所有者裁）。
 * 结果钳到 `[0,1]`（`clamped` 读数为真时如实标出：乘性因子可能把保留推过 1）。
 * **注意**：三项相乘后**判据①（四锚点 ≤5pp）仍按实算残差登记**，本件不调参、不改判据。
 *
 * ## 判据①（四锚点**逐点** ≤2.5pp）**按简报字面参数未达**（H136 实算，见 `app/scripts/h136-power-law-check.mjs`）
 * 锚点 20min 58%／1h 44.2%／1d 33.7%／1w 25%；字面参数 `L=0.20`／`t₀=115s`／`b=0.335`
 * ⇒ 逐点残差 **−2.63／+0.77／−5.00／−0.47 pp**，RMSE **2.862pp**，1 天点 −5.00pp（超 2.5pp）。
 * 拟合点值组 `L=0.23`／`t₀=125s`／`b=0.35` ⇒ RMSE **2.181pp**，但逐点最大 **2.90pp**（仍超 2.5pp）。
 * ⇒ 本件**不调参凑线**：两组读数都进仪器与 `app/reports/h136-power-law.md`，判据①登记为**未达**，
 * 取哪组点值待所有者裁（E1）；`重要／核心` 的 L 只做判据②③，不拿去对四点锚点。
 * 旧的单指数读数（H84 最优 `L=0.3084`／`τ=27.03min`／5.85pp）随形状换代**作废**，只作历史登记保留。
 *
 * ## 叠加（H85；照 `team/spec-memory-stacking.md` §2＝`:21-22`）
 * 单条 `r(t)` 形不动；**多条取并集** `R = 1 − ∏(1 − rᵢ)`（`stackRetention`）。
 * 孔洞不对齐 ⇒ 并集下界自然抬到 `1 − ∏(1 − Lᵢ)`（`L=0.2` ⇒ 1/2/3/5 条＝0.20／0.36／0.49／0.67，边际递减）。
 * - **不合并内容**：本函数只吃载荷的数值字段、只回读数（不读 `text`、不产出文本）。「重合的痕迹挂同一签」
 *   是认知层的事（`team/spec-cognition.md`），**本件不做、也不代做**；叠加只发生在**读取时**（spec §3）。
 * - **无新增参数**：并集本身不带数，登记表 `RETENTION_PARAM_PENDING` **不变**（仍是六项）。
 *
 * ## 与既有三式的关系（**并列，不替换**）
 * `core/memory/ebbinghaus-retention.ts`（四点查值／平尾，无闭式）、`core/numeric/forgetting.ts`（`R(t)` 对 `ln t`
 * 分段线性）、`core/numeric/consolidation-curve.ts`（PO-18 三参）**一行未改**；本件是新形状。
 * 〔H170 订正〕头注原写「未接线（无生产调用方）」**已过期**：生产调用有 `subconscious/detail-m-erosion.ts`、
 * `subconscious/activation-stack.ts`、`cognition/trace-sign.ts`（`stackRetention`）等，逐条见各文件。
 *
 * ## 〔H170·所有者裁定②〕遗忘下界**二分**（本件落地）
 * `L = 被覆盖 ? coveredFloor : uncoveredFloor`（`0.50`／`0.20` 两值落在 `app/data/retention-params.json`，
 * 本文件一个数都不落）。
 * - **被覆盖** ＝ 该细节被 **≥1 个记忆点**绑定（调用方按 `Store` 现算，每次现算、不缓存 ⇒ 点被撤除／消散即回落）；
 * - 覆盖事实**以布尔由调用方注入**（`RetentionInput.covered`／`StackedTraceInput.covered`）：**缺 ⇒ 抛**，
 *   不兜底、不按 `false` 顶；
 * - `levelFloors`（三级 L）**字段与接口保留**、仍走原校验（单调、<1），但**不再影响 L**；
 *   `payload.consolidationLevel` 仍被强制（载荷键集不动），只是**不再参与下界取值**；
 * - 直接后果（如实登记，不抹平）：被覆盖的「核心」细节 L 由 0.55 **降到** 0.50（遗忘变快）、
 *   被覆盖的「普通」由 0.20 **升到** 0.50（遗忘变慢）；`retention-curve.ts` 头注 §判据① 的四锚点拟合
 *   （RMSE 2.862pp，L≈0.20）**只在 uncovered 分支仍成立**，covered 分支与 1w 锚点 25% 相冲 —— **不回头调参**。
 */
import type { DetailForgettingPayload } from '../subconscious/detail-forgetting-payload.js';
/** 一个待定参数的**登记条目**（只有 id／理由／出处；**没有数值**）。 */
export interface RetentionParamPending {
    readonly id: string;
    readonly name: string;
    readonly reason: string;
    readonly source: string;
}
/**
 * **待定参数登记表（集中一处）**——六项都没有数，谁来定都从这里取 id。
 * 顺序＝公式里出现的顺序（`L` → `t₀`／`b` → `t_eff` 的三个因子）。
 */
export declare const RETENTION_PARAM_PENDING: readonly RetentionParamPending[];
/** 三级 `L`（巩固级别 → 曲线下界）。键名逐字用资产 L216 的三值。 */
export interface RetentionLevelFloors {
    readonly 普通: number;
    readonly 重要: number;
    readonly 核心: number;
}
/**
 * 〔H170·所有者裁定②〕**覆盖二分下界的口径登记**（集中一处；**没有数**——两个点值在参数件里）：
 * `L = 被覆盖 ? coveredFloor : uncoveredFloor`。
 * 「被覆盖」＝该细节被 **≥1 个记忆点**绑定；`levelFloors` 退位（保留字段、不再影响 L）。
 */
export declare const COVER_FLOOR_RULING: Readonly<{
    id: "mem.retention_floor_covered_binary";
    rule: "L = covered ? coveredFloor : uncoveredFloor";
    coveredDefinition: "该细节被 ≥1 个记忆点绑定（由调用方按 Store 现算，每次现算不缓存）";
    retired: "levelFloors（三级 L）保留字段与校验，但不再影响 L";
    source: "H170 派单裁定②逐字：『遗忘下界二分：L = 被覆盖 ? 0.50 : 0.20 … 字段与接口保留，改成由覆盖事实派生』";
}>;
/**
 * **曲线参数（全部由调用方注入；本件不提供默认值）**
 * - `coveredFloor`：**被覆盖**细节的下界 `L`（〔H170〕所有者裁定②：`0.50`，点值在参数件）；
 * - `uncoveredFloor`：**未被覆盖**细节的下界 `L`（〔H170〕所有者裁定②：`0.20`）；
 * - `levelFloors`：**已退位**——字段保留、仍走原校验（单调、<1），但**不再影响 L**（所有者裁定②）；
 * - `t0Seconds`：t₀（秒；H136 前叫 `tau0Seconds`，语义从「指数时间常数」改为「幂律时间尺度」）；
 * - `powerB`：b（H136 新增的幂律指数）；
 * - `weightCoeff`：a（名与语义不变）；
 * - `shockFactor`：k（名与语义不变）；
 * - `emotionGain`：g（情绪调制的乘性增益；**本件不给数**，见 `mem.retention_emotion_gain`）。
 */
export interface RetentionParams {
    readonly coveredFloor: number;
    readonly uncoveredFloor: number;
    readonly levelFloors: RetentionLevelFloors;
    readonly t0Seconds: number;
    readonly powerB: number;
    readonly weightCoeff: number;
    readonly shockFactor: number;
    readonly emotionGain: number;
}
/**
 * 校验并冻结曲线参数（**缺哪项就点名哪项**，不兜底、不补默认）：
 * - `t0Seconds > 0`、`powerB > 0`、`weightCoeff ≥ 0`、`shockFactor ≥ 1`（t_eff 只许被拉长，不许被缩短成非正）；
 * - 〔H170〕`0 ≤ uncoveredFloor < coveredFloor < 1`（被覆盖 ⇒ 下界更高 ⇒ 衰减更慢；两值都不许是 1）；
 * - `levelFloors` 仍按原口径校验（齐全、`0 ≤ 普通 ≤ 重要 ≤ 核心 < 1`），但**不再影响 L**（所有者裁定②）。
 */
export declare function requireRetentionParams(input: unknown): RetentionParams;
/**
 * 曲线读数（`retention` 与 `m` 是同一个数的两面；三项乘积的**每一项**一并交出，供核验方复算）。
 */
export interface RetentionReading {
    /** 保留率（0–1，下界＝本次的 `L`，见 `floor`）。 */
    readonly retention: number;
    /** 模糊度 `m = 1 − retention`（0–1）。 */
    readonly m: number;
    /**
     * 本次用的下界 `L`（〔H170〕`covered ? coveredFloor : uncoveredFloor`；供核验方复算，
     * **不是**按巩固级别取的）。
     */
    readonly floor: number;
    /** 本次的覆盖事实（调用方注入；被覆盖 ⇒ 下界取 `coveredFloor`）。 */
    readonly covered: boolean;
    /** 本次用的 `t_eff`（秒；幂律的时间尺度，**不是**指数衰减常数）。 */
    readonly tEffSeconds: number;
    /**
     * **历史名，已废弃**：值恒等于 `tEffSeconds`。
     * 〔H136〕形状换代后它装的不是 τ 而是 `t_eff`；保留只因为 `core/subconscious/detail-m-erosion.ts:252`
     * 在 T1 写域外读它（改写读 `tEffSeconds` 即可删）。**新代码一律读 `tEffSeconds`。**
     */
    readonly tauSeconds: number;
    /** **第 1 项**：曲线(龄期) ＝ `L + (1−L)·(1 + t/t_eff)^(−b)`（钳前）。 */
    readonly curve: number;
    /** **第 2 项**：情绪调制 ＝ `1 + g·emotionStrength`（钳前；`emotionStrength` 由载荷注入）。 */
    readonly emotionFactor: number;
    /** **第 3 项**：激活叠加（注入值；未注入＝恒等 1，h84 已登记读法）。 */
    readonly activationFactor: number;
    /** 三项乘积是否被钳到 `[0,1]`（真 ⇒ 如实标出，不假装没发生）。 */
    readonly clamped: boolean;
}
/** 一次求值需要的全部输入（参数、载荷、龄期、激活因子、覆盖事实）。 */
export interface RetentionInput {
    readonly params: RetentionParams;
    readonly payload: DetailForgettingPayload;
    /** 距该细节形成的时长（秒；有限且 ≥ 0）。 */
    readonly elapsedSeconds: number;
    /**
     * 〔H170〕**该细节是否被覆盖**（被 ≥1 个记忆点绑定；由调用方按 `Store` 现算、不缓存）。
     * **必填布尔**：缺 ⇒ 抛（不按 `false` 顶），见 `COVER_FLOOR_RULING`。
     */
    readonly covered: boolean;
    /**
     * **激活叠加**（第 3 项，注入）：给了 ⇒ 用它乘进去；**不给 ⇒ 恒等 1**
     * （＝h84 已登记读法「激活不改旧细节的 `m`」，出处 spec `:39-49`；不是新造数值）。
     */
    readonly activationFactor?: number;
}
/**
 * `t_eff = t₀·(1 + a·weight)·(shock ? k : 1)`（秒）——**幂律的时间尺度**（旧名 `tauSecondsOf`，语义随之改名）。
 * `weight` 非有限 ⇒ 抛（`payload` 已在构造时校验；此处防手搓对象）；
 * 算出的 `t_eff` 若非有限或 ≤ 0 ⇒ 抛并点名 `mem.retention_weight_coeff`（weight 为负且 a 较大时；**不静默钳**）。
 */
export declare function tEffSecondsOf(params: RetentionParams, payload: DetailForgettingPayload): number;
/**
 * **保留曲线（三项显式相乘）**
 * `保留(t) = 曲线(t) × 情绪调制 × 激活叠加`，`m = 1 − 保留`（spec `:15`；逐项读法见文件头）。
 *
 * - 〔H170〕`L = covered ? coveredFloor : uncoveredFloor`（**覆盖事实由调用方注入**，缺 ⇒ 抛）；
 *   `payload.consolidationLevel` 仍被强制为三值之一（载荷键集不动），但**不再影响 L**（所有者裁定②）；
 * - `t = elapsedSeconds`（秒，有限且 ≥ 0；`t=0` ⇒ 曲线 1）；
 * - **曲线(龄期)** ＝ `L + (1−L)·(1 + t/t_eff)^(−b)`（H136 幂律；`t_eff` 见 `tEffSecondsOf`）；
 * - **情绪调制**吃 `payload.emotionStrength`：**缺键／非有限 ⇒ 抛**（不按 0 顶、不默认「无情绪」）；
 * - **激活叠加**吃 `input.activationFactor`（给了必为有限数且 ≥ 0；不给 ⇒ 恒等 1 并按登记读法记明）；
 * - 乘积钳到 `[0,1]`，`clamped` 如实标出；
 * - 单调递减、下界 `L`（`t→∞` 时 `r→L⁺`，幂律**渐近不达**）；**永不回拨**：本函数是纯函数，没有写口。
 */
export declare function retentionOf(input: RetentionInput): RetentionReading;
/** 只要 `m` 的薄封装（侵蚀侧按 `m` 取预算；不另写一遍式子）。 */
export declare function mOf(input: RetentionInput): number;
/**
 * 一条要参与叠加的痕迹：**与单条曲线同一份输入**（参数在 `stackRetention` 里统一注入）。
 * 各条可来自不同情景（spec §3「落在不同情景里的几片奶酪」）——本件不管情景归属，只管读数。
 */
export interface StackedTraceInput {
    readonly payload: DetailForgettingPayload;
    /** 该痕迹距其形成的时长（秒；有限且 ≥ 0）。各条龄期可不同。 */
    readonly elapsedSeconds: number;
    /**
     * 〔H170〕**该痕迹所属细节是否被覆盖**（逐条注入；缺 ⇒ 抛）。
     * 〔未决 D-3〕并集口径取「逐条按各自覆盖事实」，与 `L` 的定义一致；整条并集按「任一被覆盖」的另一种
     * 读法**未采用**（会改变并集下界），待所有者裁 —— 见 `app/reports/h170-covered-floor.md`。
     */
    readonly covered: boolean;
}
/** 叠加读数：并集 ＋ 逐条散点（`parts[i]` 对应入参第 `i` 条，顺序不重排）。 */
export interface StackedRetentionReading {
    /** 并集保留率 `R = 1 − ∏(1 − rᵢ)`（0–1）。 */
    readonly retention: number;
    /** 并集模糊度 `m = ∏mᵢ = 1 − R`。 */
    readonly m: number;
    /** 逐条单曲线读数 `rᵢ`（散点；供核验方复算，不参与再拟合）。 */
    readonly parts: readonly number[];
    /** 逐条 `t_eff,ᵢ`（秒；H136 前叫 `taus`，现装的不是 τ 而是幂律时间尺度）。 */
    readonly tEffs: readonly number[];
    /** 并集下界 `1 − ∏(1 − Lᵢ)`（`t→∞` 时 `retention` 趋于此值；`Lᵢ` 取各条**覆盖事实**对应的下界）。 */
    readonly floor: number;
}
/**
 * **多条痕迹的叠加（并集）** `R = 1 − ∏(1 − rᵢ)`，`m = ∏mᵢ`（`team/spec-memory-stacking.md:22`）。
 *
 * - 每条 `rᵢ` 一律走 `retentionOf`（**同一条式子，不另写一遍**）；
 * - **不合并内容**：本函数不读 `payload.text`、不出文本，只回读数；挂签归认知层（spec §1.5／§3）；
 * - **缺注入即抛**：轨迹不是数组／空数组／参数不合格，一律抛（空集合不当作「保留 0」兜底）；
 * - 并集只抬下界：`R ≥ max rᵢ` 且 `R ≤ 1`（`t=0` 时某条 `rᵢ=1` ⇒ `R=1`，合法）。
 */
export declare function stackRetention(params: RetentionParams, traces: readonly StackedTraceInput[]): StackedRetentionReading;
/** 只要并集 `R` 的薄封装（同 `mOf` 的用意：不另写一遍式子）。 */
export declare function stackedRetentionOf(params: RetentionParams, traces: readonly StackedTraceInput[]): number;
