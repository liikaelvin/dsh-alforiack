/**
 * adapters/weather-inertia.ts —— **断网回退的惯性**：固定 7×7 转移矩阵（马尔可夫链）＋ 矩阵可达性恢复
 *
 * ## 所有者裁定（本件的口径来源，逐条落在这里）
 * 1. **断网回退用固定的一套马尔可夫转移矩阵**（7×7，"团队构造·保底用，不追求精确"）；
 * 2. **初始态＝最后一次真实天气**；
 * 3. **恢复判据＝矩阵可达性**（〔H76〕裁定，废掉「连续 K 次」）：抓到的现实天气从**当前链格**出发
 *    在矩阵里**正常可达**（`p(现实|当前)` 非 0 且不低于极小阈值）⇒ **同一拍直接切** `source=现实`；
 *    概率极低（低于阈值）⇒ 沿矩阵**最短路径分几步过渡**，每拍推进一跳，走到「现实已直接可达」时切回。
 *    稳态／冷启动**直落现实**（不缓冲）这条**不变**。
 *
 * ## 数值归属（**不自定数值的申报**）
 * - **{@link WEATHER_TRANSITION_MATRIX} 与 {@link RECOVERY_DIRECT_MIN_PERCENT} 在本仓与文档里都没有原文依据**
 *   （`世界系统.md` L454–460 只有**静态概率** `35/25/15/10/5/5/5`，`core/world/weather.ts:32` 同值；
 *   仓内没有转移矩阵、也没有「极低」的门槛）⇒ 二者是 **团队构造·文档未载·保底**，全仓**只此一处**
 *   （不得散写），**待所有者裁定**：所有者给出确定矩阵／阈值后原样覆盖本件两处即可，调用方零改动。
 * - 构造约束（判据会核，不是建议）：每行和恰 100、所有元素 ≥0、对角线 >0 且 ≥40（惯性）、
 *   任一行不得只有一项非零（非退化）；阈值 ∈ (0,100] 的整数。
 * - **〔H76〕恢复判据里的「连续 K 次」常数已废**（裁定原话：删掉它）：`pending.count` 改义为
 *   `pending.remaining`（还需几步），状态件版本升 `wx-inertia/2`（旧件读侧如实说「没有」，按记录重推）。
 * - 「分几步」的上限**不是自定数值**：BFS 只在七个名字上走（结构上界＝`WEATHER_NAMES.length`）；
 *   七格走遍仍无通路 ⇒ 不死锁，退回**直落现实**，读数 `reason` 写明「矩阵无通路·保底直落」。
 *
 * ## 为什么 PRNG 的域是 `'wx-markov'`（不是 `'wx'`）
 * `core/world/prng.ts:76` 的 `createPrngForStep(seed, step, domain)` 把 `(seed, step, domain)` 合成键；
 * `w₀` 用的是 `(seed, 0, 'wx')`（`core/world/weather.ts:100`）⇒ 若本件也用 `'wx'`，`step=0` 会与 `w₀`
 * **同键同值**，两条不相干的随机面被绑成一条。故本件用另一域 {@link MARKOV_PRNG_DOMAIN}。
 *
 * ## 落点（兄弟件，不是锚点的第四个字段）
 * 惯性状态落 `<cacheRoot>/wx-inertia.json`（与 `wx-reality.json` 同目录）；**不进** {@link WxRecord}
 * （H74 判据对记录做逐字比较，加键即红），也**不进**锚点三元组（`core/init/world-anchor-triple.ts:33`
 * 的 `assertAnchorShape` 对第四个键真抛）。
 *
 * ## 读／写口径
 * - 读侧**永不抛**：缺件／坏 JSON／形状不合法 ⇒ `{present:false, state:null, reason}`（如实说"没有"）；
 * - 写侧原子（`core/cache/atomic.ts:62`），失败**真抛**，由调用方接成读数的 `writeError`；
 * - 不读时钟、不用 `Math.random`、不写 `statePath`、不 import `core/modules/**`。
 */
import { type WeatherName } from '../core/shared/weather.js';
/** 惯性状态件的版本号（写盘件自描述；读侧认不得就如实说"没有"）。〔H76〕`/1`→`/2`：`pending.count`→`pending.remaining`。 */
export declare const INERTIA_STATE_VERSION: "wx-inertia/2";
/** 惯性状态文件名（落在调用方给的 `cacheRoot` 下；**全仓只此一处**）。 */
export declare const INERTIA_STATE_FILE: "wx-inertia.json";
/** 马尔可夫链的 PRNG 域（与 `w₀` 的 `'wx'` **不同域**，理由见文件头）。 */
export declare const MARKOV_PRNG_DOMAIN: "wx-markov";
/**
 * **直接切回的阈值**（单位＝百分比，与矩阵同刻度）：`p(现实|当前) ≥ 此值` ⇒ **同一拍直接切**；
 * 低于此值（矩阵里最小的一档＝1）⇒ 沿矩阵**最短路径分几步过渡**。
 *
 * ★ **团队构造·文档未载·保底**：所有者只裁「概率为 0 或极低的才分几步过渡」，**没给数**；
 *   而本矩阵 **49/49 元素全部 >0**（最小 1、最大 52），「0」这一支不存在 ⇒ 退化成这个门槛。
 *   取 `2`＝把矩阵里那 5 个 1% 转移（晴→雪／晴→风暴／多云→风暴／雨→雪／雾→风暴）算「极低」。
 *   **待所有者裁定**；全仓只此一处赋值，调用方零改动。
 */
export declare const RECOVERY_DIRECT_MIN_PERCENT = 2;
/**
 * **7×7 天气转移矩阵**（行＝当前天气，列＝下一格天气；单位＝百分比，每行和恰 100）。
 *
 * ★ **团队构造·文档未载·保底，不追求精确**（所有者裁定原文：「断网回退用固定的一套马尔可夫转移矩阵，
 *   7×7，团队构造·保底用，不追求精确」）。构造取「自保持为主（对角线 45–52）＋邻近天气次之」
 *   —— 惯性来自对角线，不是来自任何资产数值。**不要**把它读成 `世界系统.md` 的静态概率表
 *   （那张表是 `w₀` 的权重，不是转移）。
 */
export declare const WEATHER_TRANSITION_MATRIX: Readonly<Record<WeatherName, Readonly<Record<WeatherName, number>>>>;
/** 一个时刻的**观测态**（链的格子／现实的一抓；`weather` 是七名之一）。 */
export interface InertiaWeatherPoint {
    readonly weather: WeatherName;
    readonly observedAt: number;
}
/** 链上的一格：`step=0` ＝初始态（不推进过）；此后每个离线刷新 +1。 */
export interface InertiaChain {
    readonly weather: WeatherName;
    readonly step: number;
}
/** 分步过渡的一拍：**要走到哪一种**现实天气、**还需几步**（`remaining≥1`）。 */
export interface InertiaPending {
    readonly weather: WeatherName;
    readonly remaining: number;
}
/** 惯性状态（落 `wx-inertia.json`；**不是** `WxRecord`，也不进锚点三元组）。 */
export interface InertiaState {
    readonly version: string;
    /** 上一拍**对外生效**的模式：`现实`＝抓得到；`推算`＝走链。 */
    readonly mode: '现实' | '推算';
    /** 最后一次**真实**天气（链的起点；没有就是 `null`，不猜）。 */
    readonly lastReal: InertiaWeatherPoint | null;
    /** 当前链格；`null` ＝还没有链（稳态／从未断网）。 */
    readonly chain: InertiaChain | null;
    /** 分步过渡进度；`null` ＝没有在过渡。 */
    readonly pending: InertiaPending | null;
}
/** 读侧结论：**有没有读到一份合法状态**（`present:false` 时 `reason` 必须可读）。 */
export interface InertiaStateRead {
    readonly present: boolean;
    readonly state: InertiaState | null;
    readonly path: string;
    readonly reason: string | null;
}
/** 状态件路径（`cacheRoot` 原样拼接；不在这里定默认根）。 */
export declare function inertiaStatePath(cacheRoot: string): string;
/**
 * **矩阵自检**（判据与首用时都跑）：7×7、行和恰 100、元素 ≥0、对角线 >0 且 ≥40、无退化行、
 * 键集合与 `WEATHER_NAMES` 逐字一致。不合法**真抛**（不兜底）。
 */
export declare function assertMatrixShape(): void;
/** `p(现实|当前)` 的**百分比刻度**读数（与矩阵同刻度；名字不在七名内**真抛**）。 */
export declare function transitionPercentOf(from: WeatherName, to: WeatherName): number;
/** **直接可达**：`p(现实|当前)` 非 0 且不低于 {@link RECOVERY_DIRECT_MIN_PERCENT}。 */
export declare function isDirectReachable(from: WeatherName, to: WeatherName): boolean;
/** 一步过渡的计划：`steps`＝最少几跳走到现实；`hop`＝**这一拍**要落的格子；`direct`＝1 跳直达。 */
export interface RecoveryPlan {
    readonly steps: number;
    readonly hop: WeatherName | null;
    readonly direct: boolean;
}
/**
 * **分步过渡计划**（纯函数，只读矩阵）：
 * - `from===to` ⇒ `{steps:1, hop:to, direct:true}`（自环必 ≥40，直接切）；
 * - 直接可达 ⇒ `{steps:1, hop:to, direct:true}`；
 * - 否则**BFS** 在「直接可达」边上找最短路径 ⇒ `{steps:L, hop:<第一跳>, direct:false}`；
 * - 走遍七个名字仍无通路 ⇒ `null`（调用方不死锁，退回直落现实）。
 */
export declare function recoveryPlanOf(from: WeatherName, to: WeatherName): RecoveryPlan | null;
/**
 * **选点**：给出当前天气与一个 `uniform ∈ [0,1)`，按当前行的累计权重取下一格。
 * 与 {@link uniformForStep} **分开**（判据要能用两条代码路径独立复算，避免同义反复）。
 * `uniform` 越界（∉[0,1)，含 `NaN`／非有限数）**真抛**；`current` 不在七名内**真抛**。
 */
export declare function pickNextWeather(current: WeatherName, uniform: number): WeatherName;
/** **取数**：`(seed, step)` 决定这一格用哪个 `uniform`（确定性；不读时钟、不用 `Math.random`）。 */
export declare function uniformForStep(seed: string, step: number): number;
/**
 * **初始态**：以最后一次真实天气为链起点（所有者裁定）。
 * - `lastReal` 有 ⇒ `mode='现实'`、`chain=null`（还没进推算）；
 * - 没有 `lastReal` 但有种子天气 ⇒ 把它记为**初始态**（`chain={weather, step:0}`），
 *   由 {@link applyOffline} 的「首格不推进」口径把它当第一格读数；
 * - 两者都没有 ⇒ `chain=null`（读数如实 `weather:null`，**不猜**）。
 */
export declare function initialStateOf(lastReal: InertiaWeatherPoint | null, seedWeather: WeatherName | null): InertiaState;
/**
 * **离线推进一格**（口径 A）。
 * - 刚进入推算（`mode!=='推算'` 或 `chain===null`）⇒ **不推进**：初始态本身当第一格读数（`step=0`）；
 *   初始态＝`lastReal.weather`，没有就用 `chain.weather`（＝种子天气）作初始态；都没有 ⇒ `chain=null`；
 * - 已在推算 ⇒ 推进 1 步：`uniform=uniformForStep(seed, step+1)`、`pickNextWeather(chain.weather, …)`。
 *
 * 进入推算时会清掉 `pending`（分步过渡只在「推算→现实」这一次跃迁上有意义）。
 */
export declare function applyOffline(state: InertiaState, seed: string): InertiaState;
/** 一次吸收的结论：新状态、是否切回现实、分步计划、是否走了「无通路保底」。 */
export interface InertiaAbsorbResult {
    readonly state: InertiaState;
    readonly recovered: boolean;
    /** 分步过渡的进度（`recovered:false` 时非空）；直接切／落地时为 `null`。 */
    readonly plan: RecoveryPlan | null;
    /** 矩阵从当前格走不到现实（七格全试过）⇒ 保底直落现实，读数要写明。 */
    readonly fallback: boolean;
}
/**
 * **吸收一次真抓**（口径 B，矩阵可达性）。
 * - 不在推算态（冷启动／稳态）⇒ **直接落地现实**（`recovered:true`；冷启动不许过渡——这条〔H76〕保留）；
 * - 在推算态 ⇒ 从**当前链格**读矩阵：
 *   `p(现实|当前) ≥ RECOVERY_DIRECT_MIN_PERCENT`（含同格自环）⇒ **同一拍直接切**
 *   （`recovered:true`、`mode='现实'`、`lastReal` 更新、`chain=null`、`pending=null`）；
 *   概率极低 ⇒ 取 **BFS 最短路径的第一跳**落链（`chain={hop, step+1}`、`pending={weather, remaining:steps-1}`），
 *   读数继续给链上天气、`recovered:false`；下一拍照样重算（现实天气变了就按新型位重算，不误切、不死锁）；
 *   `recoveryPlanOf` 为 `null`（无通路）⇒ `fallback:true` ＋ 直落现实。
 */
export declare function absorbRealFetch(state: InertiaState, real: InertiaWeatherPoint): InertiaAbsorbResult;
/** 分步过渡的可读文案（`null` ＝不在过渡）；与读数里的 `recovery` **同源**。 */
export declare function convergenceNoteOf(state: InertiaState): string | null;
/** 校验一份状态（读盘侧用；不合法**真抛**，由读侧翻成 `present:false` ＋原因）。 */
export declare function assertInertiaState(value: unknown): InertiaState;
/** 读回一份状态。**永不抛**：缺件 ⇒「还没有」；坏件 ⇒「有文件但不是一份合法状态」＋原因。 */
export declare function readInertiaState(cacheRoot: string): InertiaStateRead;
/** 写一份状态（原子写；回读逐字校验由 `writeJsonAtomic` 做）。写侧失败**真抛**。 */
export declare function writeInertiaState(cacheRoot: string, state: InertiaState): {
    readonly path: string;
    readonly chars: number;
    readonly verified: boolean;
};
