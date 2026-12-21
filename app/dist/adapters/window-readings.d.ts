import type { WindowDimVerdict, WindowLineSet, WindowLineSetReadings, WindowVerdictState } from '../core/numeric/window-lines.js';
import { type TidyBoundary } from './window-boundary.js';
import type { WindowConfig, WindowLevels, WindowSample } from '../types/emotion.js';
/** 断面里窗口历史的键（`character.windowHistory`；每轮追加一条）。 */
export declare const WINDOW_HISTORY_KEY = "windowHistory";
/**
 * 历史最多留多少条。**不是新口径**：轮档目录本来就是「留 50 轮」（`adapters/turn-assembly.ts` 的既有先例
 * `app/runtime/turns/<turn>.json` 只留最近 50 轮），窗口 N 只取 20–30 轮（`参数清单.md` L167）⇒ 50 够用。
 */
export declare const WINDOW_HISTORY_MAX = 50;
/** 四个量的名字（照资产原名；本件不引 `win_trend`：R50 ② 只要求四量，趋势那根线仍缺）。 */
export declare const WINDOW_QUANTITIES: readonly ["win_mean", "win_freq", "win_peak", "win_recovery"];
export type WindowQuantityId = (typeof WINDOW_QUANTITIES)[number];
/** 一个量在一次窗口里的读数：逐维 ＋ 汇总（任一维未定 ⇒ 本量未定，原因逐条带出）。 */
export interface QuantityReading {
    readonly id: WindowQuantityId;
    readonly status: 'resolved' | 'undetermined';
    readonly perDim: Readonly<Record<string, {
        readonly status: 'resolved' | 'undetermined';
        readonly value?: number | boolean;
        readonly reason?: string;
    }>>;
    /** 已算出的维（`status:'resolved'` 的维→值；**先把已能算的摆出来**）。 */
    readonly values: Readonly<Record<string, number | boolean>>;
    /** 未定的维→原因（原样上抛 core 的那句话）。 */
    readonly reasons: Readonly<Record<string, string>>;
    /** 卡在哪根线（从原因里认出来的线名；没有线问题则为空数组）。 */
    readonly blockedBy: readonly string[];
}
/** 一段窗口的实读（本件交给 `/turn` 读数块的全部内容）。 */
export interface WindowReadings {
    /** 样本来源：`snapshot.character.windowHistory`。 */
    readonly source: string;
    /** 断面里一共有几条历史。 */
    readonly storedSamples: number;
    /** 〔R58〕切出来给窗口的「未整理段」有几条（＝上一次整理之后的轮次）。 */
    readonly untidiedSamples: number;
    /** 进本次统计的样本数（窗口截取后）。 */
    readonly windowSamples: number;
    /** 〔R58〕本次用的整理边界（`character.lastTidyAt`）；一次都没整理过 ⇒ `null`。 */
    readonly tidyBoundary: {
        readonly at: number;
        readonly atEpochSeconds: number;
        readonly daypartKey: string;
    } | null;
    /** 窗口边界怎么定的（〔R58〕未整理段 ⇒ `上次整理之后`；没有边界 ⇒ 全部样本）。 */
    readonly boundary: string;
    readonly window: {
        readonly windowRounds: number | null;
        readonly windowHours: number;
    };
    /** 四条判定线的现状（**全部照实**：没给就是 `null`，不补）。 */
    readonly lines: Readonly<Record<string, string>>;
    /**
     * 〔R62〕**四根线＝四个函数的实读**（`core/numeric/window-lines.ts`）：给了才出现。
     * 没给（旧调用点／缺人格参数）⇒ `null` ⇒ 四量照旧 `undetermined`（缺参数报缺，不按 0 顶）。
     */
    readonly windowLines: WindowLineSetReadings | null;
    /**
     * 〔R62〕**逐维两个条件的实判**（「持续偏高」＋「未被安抚」⇒`pushed`）。没给线 ⇒ `null`。
     * 注意：这不是改读法——读法与算式仍在既有 `winMean`／`winFreq`／`winPeak`／`winRecovery` 里；
     * 本格只把「过没过线」这一句按维写出来。
     */
    readonly verdicts: readonly WindowDimVerdict[] | null;
    readonly quantities: readonly QuantityReading[];
    /** 「持续偏高」读法（`win_mean`／`win_freq`）。〔R74〕`judgement` 三态：缺该维死区 ⇒ `'不可判'`。 */
    readonly sustainedHigh: {
        readonly status: 'resolved' | 'undetermined';
        readonly judgement: WindowVerdictState;
        readonly reason: string | null;
    };
    /** 「未被安抚」读法（`win_peak` 出现 且 `win_recovery` 不成立）。 */
    readonly unsoothed: {
        readonly status: 'resolved' | 'undetermined';
        readonly reason: string | null;
        readonly peakPresent: Readonly<Record<string, boolean>>;
    };
    /** `win_trend` 没算的理由（R50 ② 不在四量内；死区那颗线仍缺）。 */
    readonly trendNote: string;
}
/**
 * 读断面里的窗口历史（`character.windowHistory`）。
 * - 没有这个块（旧断面／还没跑过一轮）⇒ `[]`（**不是错误**：窗口里没样本 ⇒ 四量未定，那是正确读数）；
 * - 有块但形状坏 ⇒ **抛并点名**（坏块不静默变成「没有样本」）。
 */
export declare function readWindowHistory(snapshotRaw: Record<string, unknown> | null): readonly WindowSample[];
/** 追加一条样本（**只追加**；超过 {@link WINDOW_HISTORY_MAX} 从最旧的裁掉）。 */
export declare function appendWindowSample(history: readonly WindowSample[], sample: WindowSample): readonly WindowSample[];
/**
 * **一段窗口的四量实读**（R50 ② 的 a）。
 *
 * @param samples 断面里的样本（已含本轮；空数组 ⇒ 四量全 `undetermined`，缺省不当 0）
 * @param config  `windowRounds`／`windowHours` 由调用方给；四根判定线照实传（产品现在是 `null`）
 */
export declare function windowQuantitiesOf(samples: readonly WindowSample[], config: WindowConfig): readonly QuantityReading[];
/**
 * **一次 `/turn` 的窗口读数**（R50 ② 的 b：判定读法照 §四 补注）。
 *
 * @param options.windowRounds 调用方给的 N；不给 ⇒ 以「断面里现有全部样本」为窗口，并在 `boundary` 里写明 N 未载
 * @param options.windowHours  缺省 24（`感情更新机制.md` L114 已载）
 * @param options.levels       `WindowLevels`（high／low 线）；产品现在没有 ⇒ `null` ⇒ 依赖线的读法未定
 */
export declare function windowReadingsOf(samples: readonly WindowSample[], options: {
    readonly windowRounds?: number | null;
    readonly windowHours?: number | null;
    readonly levels?: WindowLevels | null;
    /**
     * 〔R58〕**短期窗口的边界＝上一次整理的完成时刻**（`character.lastTidyAt`）。
     * 给了 ⇒ 进统计的样本**只取未整理段**（`untidiedSamples`），N 与 24 小时都不再截断
     * （`参数清单.md` #32 已标废止）；不给／`null` ⇒ 全部样本都是未整理段（一次都没整理过）。
     */
    readonly boundary?: TidyBoundary | null;
    /**
     * 〔R62〕**四根线**（`core/numeric/window-lines.ts:windowLineSetOf` 的产出）。
     * 给了 ⇒ `WindowConfig` 的三根线（`freqLevelByDim`／`trendEpsilon`／`recoveryRounds`）与逐维落点函数用它，
     * 四量与两条读法因此**第一次有值**；不给 ⇒ 与改前逐字相同（全 `null` ⇒ `undetermined`）。
     */
    readonly windowLines?: WindowLineSet | null;
}): WindowReadings;
