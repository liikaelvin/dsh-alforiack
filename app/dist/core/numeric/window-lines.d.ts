/** 常量件路径（工作目录＝工作区根；与 `approved-values-stage3.json` 同一口径）。 */
export declare const WINDOW_LINES_FILE = "app/data/window-lines.json";
/**
 * 数据件里 `_meta.status` 的**校准前**原文（历史值；读数里回显用，免得日后把构造值当定稿）。
 * 〔R71〕校准落盘后 `_meta.status` 改成 {@link WINDOW_LINES_STATUS_CALIBRATED}；本常量保留作对照。
 */
export declare const WINDOW_LINES_STATUS = "\u56E2\u961F\u6784\u9020\u00B7\u5F85\u5206\u5E03\u6821\u51C6";
/** 〔R71〕校准后的 `_meta.status` 原文（仍然是「团队构造」，**不是**定稿）。 */
export declare const WINDOW_LINES_STATUS_CALIBRATED = "\u56E2\u961F\u6784\u9020\u00B7\u5F85\u6240\u6709\u8005\u786E\u8BA4\uFF08R71 \u6821\u51C6\uFF09";
/**
 * 允许的 `_meta.status` **前缀**：任何构造值都必须自报「团队构造…」，且**不许**自报定稿。
 * 〔R71〕改成前缀判据的理由：校准是一次**状态迁移**（待分布校准 → 待所有者确认），
 * 若把 status 钉死成某一个全串，每校准一次就得改代码；而「不冒充定稿」这条纪律只要求前缀。
 */
export declare const WINDOW_LINES_STATUS_PREFIX = "\u56E2\u961F\u6784\u9020";
/** 四个函数要的八个常量（全部来自数据件；〔B-36〕两颗退役键已删，不在本表）。 */
export interface WindowLineConstants {
    /** ① 频率线基准。 */
    readonly freqBase: number;
    /** ① 承诺灵敏度。 */
    readonly kCommit: number;
    /** ② 死区基数 w0。 */
    readonly deadbandBase: number;
    /** ② 〔R76〕死区斜率 k2：`deadband = w0 · (1 − k2 · 易感度)`（所有者 2026-11-20 批准，值在数据件）。 */
    readonly deadbandSlope: number;
    /** ④ 轮数基数 R0。 */
    readonly recoveryBase: number;
    /** ③ 落点 α。 */
    readonly lowBandAlpha: number;
    /** ④ 补丁：轮数下限。 */
    readonly recoveryRoundsMin: number;
    /** ④ 补丁：轮数上限。 */
    readonly recoveryRoundsMax: number;
}
/** 常量读回的读数（带 `_meta` 原文，不手抄）。 */
export interface WindowLineConstantsRead {
    readonly constants: WindowLineConstants;
    readonly status: string;
    readonly version: string;
    readonly file: string;
    readonly calibrateBy: string;
}
/**
 * **读常量件**（唯一来源）。缺项／非有限数／`_meta.status` 不以「团队构造」开头 ⇒ **抛并点名**。
 * @param file 数据件路径（缺省 {@link WINDOW_LINES_FILE}；工作目录须为工作区根，与其它数据件同一约定）
 */
export declare function loadWindowLineConstants(file?: string): WindowLineConstantsRead;
/** **承诺 [−1,1] 归一**（补丁①：带符号，不截成 0）⇒ `承诺n = (1 − 承诺)/2 ∈ [0,1]`，承诺越高 n 越小。 */
export declare function commitmentNormalized(commitment: unknown): number;
/** ① **频率线**：`freqLine = freqBase · (1 − kCommit · 承诺n)`。承诺越高 ⇒ 线越高（要更频繁才算「经常」）。 */
export declare function freqLineOf(constants: WindowLineConstants, commitment: unknown): number;
/**
 * ② **趋势死区**：`deadband = w0 · (1 − k2 · 易感度)`，k2＝数据件 `deadbandSlope`（〔R76〕）。
 *
 * **全段线性、没有下界夹取**：旧「补丁②」那层 `max(…, w0 × 旧地板比例)` 已 superseded、〔B-36〕连键一起删除 ——
 * 它把高易感度一侧压平（易感度 ≥ 0.888889 起死区恒等于地板 0.024，见 `app/reports/REVIEW-R75-floor.md`）。
 * 换成 k2 之后「死区仍恒 ≥ 0」：`1 − k2·易感度 ≥ 1 − k2 ≥ 0`（k2 ∈ (0,1] 由 {@link loadWindowLineConstants} 校验），
 * 易感度＝1 且 k2＝0.8 时正好落在旧地板 0.024。
 *
 * 越界／非有限数 ⇒ **抛并点名**（缺易感度报缺、不退回池化值、不按 0 顶）。
 * 全仓**只有这一处**算死区：`deadbandByDimOf` 逐维调用它，`windowLineSetOf` 也只经它取数。
 */
export declare function trendDeadbandOf(constants: WindowLineConstants, volatility: unknown): number;
/**
 * 〔R74〕**逐人逐维死区**：`deadband(dim, persona) = w0 · (1 − k2 · 易感度(persona))`（k2＝〔R76〕`deadbandSlope`），**逐格都调既有的**
 * {@link trendDeadbandOf}（不新造第二个死区函数、不在这里重写算式；〔R76〕起它内部也没有第二层 clamp 了）。
 *
 * 为什么还要「逐维」展开：出现线（`freqLevelByDim`）本来就是**逐维**的，人格参数却只有**按人一份**的易感度
 * （R62 的死区式子只吃易感度，式子里**没有逐维项**，R68 供的 `per_volatility` 也只有一格）⇒ 同一人格下
 * 各维数值**相同**。把格子钉在维名上有两个实打实的作用：① 出现线逐维取到的是「这一维的死区」而不是某个
 * 全局标量；② **缺哪一维就在那一维报缺**（`trendDeadbandOf` 抛并点名，不退回池化值）。
 * 日后若易感度按维供给，只改本函数的取数一处，调用方与窗口判据一行不动。
 *
 * @param dims 要展开的维（通常＝`resting` 的键集；空集 ⇒ 空表，不造维）
 * @param volatility 该人格的易感度（`initParams.personaAxes.P1`＝`per_volatility`）；缺／越界 ⇒ 抛并点名
 */
export declare function deadbandByDimOf(constants: WindowLineConstants, volatility: unknown, dims: readonly string[]): Readonly<Record<string, number>>;
/** ③ **落点**：`静息 + α·(peak − 静息)`，**补丁③**：钳到 `[静息, peak]`，`peak < 静息 ⇒ 落点＝静息`。 */
export declare function lowBandOf(constants: WindowLineConstants, peak: unknown, resting: unknown): number;
/**
 * ④ **轮数**：`clamp(round(R0 / 恢复速度), 1, 12)`，**补丁④**。
 * 恢复速度→0 ⇒ 取上限（**不发散、不 NaN**：先判 0 再算，不拿 `Infinity` 往下传）。
 */
export declare function recoveryRoundsOf(constants: WindowLineConstants, recoverySpeed: unknown): number;
/** 四根线的实读（逐根：自变量原值＋线值＋补丁是否踢上）。 */
export interface WindowLineSetReadings {
    readonly constantsStatus: string;
    readonly constantsFile: string;
    readonly calibrateBy: string;
    readonly inputs: {
        readonly commitment: number;
        readonly commitmentNormalized: number;
        readonly volatility: number;
        readonly recoverySpeed: number;
        readonly restingDims: number;
    };
    readonly freqLine: number;
    readonly trendDeadband: number;
    /**
     * 〔R76〕死区斜率 k2（数据件 `deadbandSlope`，现值 0.8）——`trendDeadband` 的算式就认它。
     * **取代**了旧的两颗读数 `deadbandFloored`（布尔「地板踢上了吗」）与 `trendDeadbandFloor`（常数下界）：
     * 新形状下「地板」不再存在，留着那两颗名字只会误导（见 `app/reports/REVIEW-R76-floor-slope.md`）。
     */
    readonly deadbandSlope: number;
    readonly recoveryRounds: number;
    readonly recoveryRoundsRaw: string;
    readonly lowBandByDim: Readonly<Record<string, number | null>>;
    /** 「出现」判据（`win_freq` 要的那根线）：**该维静息值 ＋ 趋势死区**（〔R73〕读法，见 {@link WINDOW_LINE_LEVEL_NOTE}）。 */
    readonly freqLevelByDim: Readonly<Record<string, number>>;
    /**
     * 〔R74〕**逐人逐维死区**（每一格＝`trendDeadbandOf(constants, 该人格易感度)`）。
     * `freqLevelByDim[dim] ＝ 静息值[dim] ＋ 本表[dim]`；同一人格各维数值相同（见 {@link deadbandByDimOf} 的理由）。
     */
    readonly deadbandByDim: Readonly<Record<string, number>>;
}
/** 四根线交给 `WindowConfig` 的那一份（三个标量线＋一张逐维函数表）。 */
export interface WindowLineSet {
    readonly freqLevelByDim: Readonly<Record<string, number>>;
    readonly trendEpsilon: number;
    readonly recoveryLowBandByDim: Readonly<Record<string, (peak: number) => number>>;
    readonly recoveryRounds: number;
    /** 〔R74〕逐人逐维死区（与 `readings.deadbandByDim` 同一份；放在这里供调用方直接取，不必翻读数）。 */
    readonly deadbandByDim: Readonly<Record<string, number>>;
    readonly readings: WindowLineSetReadings;
}
/**
 * 〔R73〕+〔R74〕**「出现线」的团队构造读法（待所有者确认）**：`win_freq` 的「某水平」（即「这一维在这一轮算
 * 『出现』了吗」）＝**该维静息值 ＋ 该人格该维的趋势死区**。
 *
 * 改前（R73 之前）是「＝静息值」：留着等号边界时，三条结构各自都能把判据顶成恒真 ——
 * ① `winFreq` 判 `样本 ≥ 线`（`window-stats.ts:107`）⇒ **停在静息**也算出现 ⇒ 平坦窗口 `win_freq`＝1.000；
 * ② `win_mean > 线` 在「逐位相等」时全靠浮点舍入，噪声级（1e-17）的「大于」就把均值通道点着；
 * ③ 平坦窗口峰值＝末个样本 ⇒ `winRecovery` 找不到「峰后样本」⇒ 恒判「没回落」。
 *
 * R73 把线抬到「静息 ＋ 死区」后四模式触发率 0%／61.9%／95.2%／85.7%；〔R74〕把那个死区从**试算用的池化值**
 * 换成**逐人逐维**（{@link deadbandByDimOf}，易感度按人取），算式与常量一行未动。
 * 两条通道（`win_mean` 与 `win_freq`）用的是**同一张** `freqLevelByDim` 表（见 {@link windowVerdictsOf}）。
 * 若所有者另给一根「出现线」，只改本读数与 {@link windowLineSetOf} 的 `freqLevelByDim` 一处。
 */
export declare const WINDOW_LINE_LEVEL_NOTE = "win_freq \u7684\u300C\u67D0\u6C34\u5E73\u300D\uFF1D\u8BE5\u7EF4\u9759\u606F\u503C \uFF0B \u8BE5\u4EBA\u683C\u8BE5\u7EF4\u7684\u8D8B\u52BF\u6B7B\u533A\uFF08\u3014R73\u3015\u4E59\uFF0B\u3014R74\u3015\u9010\u4EBA\u9010\u7EF4\uFF1B\u56E2\u961F\u6784\u9020\u8BFB\u6CD5\uFF0C\u5F85\u786E\u8BA4\uFF1B\u56DB\u6839\u7EBF\u91CC\u6CA1\u6709\u9010\u7EF4\u300C\u51FA\u73B0\u300D\u91CF\u7EBF\uFF09\u3002";
/** 四根线的入参（全部是既有人格参数／静息值；缺项由调用方报缺，本件不补）。 */
export interface WindowLineInputs {
    readonly commitment: unknown;
    readonly volatility: unknown;
    readonly recoverySpeed: unknown;
    /** 逐维静息值（`emo_*`；键＝权威 id）。 */
    readonly resting: Readonly<Record<string, number>>;
}
/**
 * **四根线一次算完**（`WindowConfig` 要的那一份 ＋ 读数）。
 * `resting` 里没有的维 ⇒ 该维的「出现」线与落点函数都**不出现**（缺参数报缺，不按 0 顶）。
 *
 * 〔R73〕「出现线」＝ `静息 + 死区`（改前只有静息）：死区用同一把尺子 ② `trendDeadbandOf`，
 * 于是「这一维在这一轮算出现」＝「它比自己的静息高出超过一个死区」。改动**只在这一处**
 * （`freqLevelByDim` 同时喂给 `win_mean` 与 `win_freq` 两条通道，见 {@link windowVerdictsOf}）。
 *
 * 〔R74〕死区改成**逐人逐维**：`freqLevelByDim[dim] = 静息值[dim] + deadbandByDim[dim]`，
 * 每格都来自 {@link deadbandByDimOf}（内部只调 `trendDeadbandOf`）。易感度按**这个人**取
 * （`initParams.personaAxes.P1`）；缺 ⇒ 本函数第一行 `requireInRange` 就抛并点名，**不退回池化值**。
 */
export declare function windowLineSetOf(constants: WindowLineConstants, inputs: WindowLineInputs, meta: {
    readonly status: string;
    readonly file: string;
    readonly calibrateBy: string;
}): WindowLineSet;
/** 「持续偏高」的三态判定（〔R74〕）：缺死区／出现线 ⇒ **不可判**，不按成立顶、也不按不成立顶。 */
export declare const WINDOW_VERDICT_UNDECIDABLE = "\u4E0D\u53EF\u5224";
/** 「持续偏高」的三态取值（机器可读＋人可读同一份）。 */
export type WindowVerdictState = '成立' | '不成立' | '不可判';
/**
 * **窗口对一维情绪的判定**（两个条件，读法照 `感情更新机制.md` §四 补注，未改）：
 * - `sustainedHigh`：「持续偏高」＝ `win_mean` 或 `win_freq` 过线；〔R74〕**三态**：`null`＝不可判
 *   （缺该维死区／出现线 ⇒ 两条通道**都不判**，不退回池化死区、不按成立顶）；
 * - `unsoothed`：「未被安抚」＝ `win_peak` 出现 且 `recoveryRounds` 轮内没落进 `lowBand`；
 * - `pushed`：两条都成立 ⇒ 这一维**把感情推动**（R62 简报 §二）；`sustainedHigh` 为 `null` ⇒ 恒 `false`。
 */
export interface WindowDimVerdict {
    readonly dim: string;
    readonly freqLevel: number | null;
    readonly freqLine: number;
    readonly win_mean: number | null;
    readonly win_freq: number | null;
    readonly win_peak: number | null;
    readonly win_recovery: boolean | null;
    readonly lowBandAtPeak: number | null;
    /** 「持续偏高」：`true`／`false`／`null`（`null` ＝不可判，见 {@link WINDOW_VERDICT_UNDECIDABLE}）。 */
    readonly sustainedHigh: boolean | null;
    /** 同一件事的可读标签：`'成立' | '不成立' | '不可判'`（与 `sustainedHigh` 同步，不各算一份）。 */
    readonly sustainedHighJudgement: WindowVerdictState;
    readonly unsoothed: boolean;
    readonly pushed: boolean;
    readonly why: string;
}
/**
 * **逐维判两个条件**（纯函数，不重算五量：数值由调用方从既有 `winMean`／`winFreq`／`winPeak`／`winRecovery` 的读数里搬）。
 * 缺量 ⇒ 该维 `pushed:false` 且 `why` 点名缺哪一格（**不按成立顶**）。
 *
 * 〔R74〕**「持续偏高」是三条出口，不是两条**：
 * - 有死区（该维 `freqLevelByDim[dim]`）⇒ 两条通道照旧判，过线即成立；
 * - **缺死区／出现线** ⇒ `sustainedHigh:null`（`'不可判'`）：**频率通道也一并不判**——它以前在缺出现线时
 *   还照自己的比例线判「成立」，那等于拿一个没有死区的旧口径顶着（＝变相退回池化玩法）。
 *   缺就报缺：`why` 里明写缺哪一格、明写「不退回池化死区」。
 */
export declare function windowVerdictsOf(input: {
    readonly dims: readonly string[];
    readonly freqLine: number;
    readonly freqLevelByDim: Readonly<Record<string, number>>;
    readonly win_mean: Readonly<Record<string, number>>;
    readonly win_freq: Readonly<Record<string, number>>;
    readonly win_peak: Readonly<Record<string, number>>;
    readonly win_recovery: Readonly<Record<string, boolean>>;
    readonly lowBandByDim: Readonly<Record<string, (peak: number) => number>>;
}): readonly WindowDimVerdict[];
/**
 * ⚠️ **团队构造映射（待裁定）**：把「被推动的**情绪**维」翻成「**感情**维的窗口统计值」。
 *
 * §9.3 的偏移量腿要的是**感情维**上的一句「窗口统计值」（`offset = (窗口统计值 − 当前值) × 0.03`），
 * 而窗口统计只算情绪维；`感情更新机制.md` §四 的拉动对应表**只有方向、没有幅度**（`参数清单` #39 未载）
 * ⇒ 本件**不发明幅度**：方向取 §四 表（`AFFECTION_DRIVERS`，既有常量），**幅度不外定**，
 * 只把「窗口说这一维被推着往哪个方向」落成「窗口统计值＝该维区间的**那一端**」：
 * - 净方向 +1 ⇒ 窗口统计值＝区间上界；净方向 −1 ⇒ 下界；净方向 0（两侧都推）⇒ 该维**不推**（`stat` 不出现）。
 * 于是偏移量的幅度**只由她自己的区间与当前值决定**（`(端 − 当前) × 0.03`），不引入任何新常数。
 * `⚠️` 这条映射与 §四/§9.3 的式子不冲突，但「幅度表 #39」一旦给了值，应改由 #39 定幅度（届时只改本函数）。
 */
export declare function affectionWindowStatOf(input: {
    readonly verdicts: readonly WindowDimVerdict[];
    readonly current: Readonly<Record<string, number>>;
    readonly bounds: Readonly<Record<string, readonly [number, number]>>;
}): {
    readonly stat: Readonly<Record<string, number>>;
    readonly perDim: Readonly<Record<string, {
        readonly direction: number;
        readonly drivers: readonly string[];
        readonly target: number | null;
    }>>;
    readonly note: string;
};
