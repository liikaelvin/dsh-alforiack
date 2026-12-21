/**
 * core/idle/behaviors.ts —— **自主行动下辖的两个行为：候选与条件**〔B-33〕
 *
 * ## 口径来源（`team/DECISIONS-xinyun.md` #70 ② 逐字）
 * > 自主开口　改名「自主行动」，是**触发器**，下辖两个行为：
 * > 发消息（一天可多次）／写日记（**下午或晚上**、**每天最多一篇**、**模型确认材料足够才写**）
 *
 * ⑤ 逐字：
 * > 循环上限　**有几个候选行为就问几次，问过的不再重复**（不再硬编码 4 次）
 *
 * ## 本件判什么（纯函数：不读钟、不读盘、不调模型）
 * - **候选行为表**：`message`／`diary`——两个都算「候选」，`none` 不在表里（它不是行为，是「不做了」）。
 * - **日记三条件**里本件判前两条（硬条件，代码判）：
 *   ① 只在**下午或晚上**（`dayPartOf`：上午＝不写）；② **每天最多一篇**（`diariesToday` 由调用方数好传进来）。
 *   第三条「材料足够才写」是**模型的判断**（提示词里写明，见 `remainingCandidatesBlock`），本件不替它判。
 * - **上限＝候选数**：`behaviorCapOf(candidates) === candidates.length`；没有第二个上限常量。
 *
 * ## 数值纪律
 * 本件**没有一处产品数值**：下午从几点起、晚上从几点起、时区偏移、每天最多几篇，全部由
 * `app/data/self-act-config.json`（构造值，`provenance` 逐格标）经 `parseSelfActBehaviorConfig` 给；
 * 缺键／非整数／越界 ⇒ **抛**（不补默认值）。
 */
/** 候选行为（唯一清单；`none` 不在其中——「不做了」不是一个行为）。 */
export declare const SELF_ACT_BEHAVIORS: readonly ["message", "diary"];
export type SelfActBehavior = (typeof SELF_ACT_BEHAVIORS)[number];
/** 一天里的时段（日记条件的「下午或晚上」按它判）。 */
export declare const DAY_PARTS: readonly ["上午", "下午", "晚上"];
export type DayPart = (typeof DAY_PARTS)[number];
/** 数据件 `app/data/self-act-config.json` 里本件要的那几格（全部构造值）。 */
export interface SelfActBehaviorConfig {
    readonly diary: {
        /** 下午从几点开始（含）。 */
        readonly afternoonStartHour: number;
        /** 晚上从几点开始（含）。 */
        readonly eveningStartHour: number;
        /** 当地时偏移（小时，可为负；与 `trigger-config.json` 的 `sleep-consolidate.offsetHours` 同一口径）。 */
        readonly dayOffsetHours: number;
        /** 每天最多写几篇（#70②「每天最多一篇」＝1；仍从数据件读，不在代码里写死）。 */
        readonly maxDiariesPerDay: number;
    };
}
/**
 * 解析 `app/data/self-act-config.json` 的 `diary` 段（严格；缺格即抛，消息带字段路径与数据件名）。
 * 只认 `diary` 段：行为表本身是**代码里的口径**（#70② 逐字两项），不是数据件里的可调项。
 */
export declare function parseSelfActBehaviorConfig(parsed: unknown): SelfActBehaviorConfig;
/** 此刻的当地小时（0–23；`offsetHours` 注入，不读系统时区）。 */
export declare function localHourOf(now: number, dayOffsetHours: number): number;
/** 当地日键（`YYYY-MM-DD` 口径的数字日：`floor((now + offset)/86400)`；同日再触发 ⇒ 同一个日键）。 */
export declare function localDayKeyOf(now: number, dayOffsetHours: number): number;
/** 此刻属于一天里的哪一段（上午／下午／晚上）。 */
export declare function dayPartOf(now: number, config: SelfActBehaviorConfig): DayPart;
/** 一个行为这一拍能不能做（`available` ＋ 人读原因；原因进提示词与读数，不让「为什么没有它」静默）。 */
export interface BehaviorVerdict {
    readonly behavior: SelfActBehavior;
    readonly available: boolean;
    readonly reason: string;
}
/** 候选判定的入参（`diariesToday`＝今天已经写过几篇，由调用方数好传进来；本件不读盘）。 */
export interface BehaviorAvailabilityInput {
    readonly now: number;
    readonly config: SelfActBehaviorConfig;
    /** 今天（当地日键）已经写了几篇日记。 */
    readonly diariesToday: number;
    /** 这一轮里已经做过的行为（问过的不再重复）。 */
    readonly performed?: readonly SelfActBehavior[];
}
/** 候选判定的结果：两个行为的判定 ＋ 剩下的候选 ＋ 上限（＝候选数）。 */
export interface BehaviorCandidates {
    readonly dayPart: DayPart;
    readonly verdicts: readonly BehaviorVerdict[];
    /** 这一轮还要问的候选（顺序＝`SELF_ACT_BEHAVIORS`；做完的、条件不成立的都不在）。 */
    readonly candidates: readonly SelfActBehavior[];
    /** **上限＝候选数**（#70⑤）；没有第二个上限常量。 */
    readonly cap: number;
    readonly reason: string;
}
/** 判一次「这一轮有哪几个候选行为」。 */
export declare function behaviorCandidatesOf(input: BehaviorAvailabilityInput): BehaviorCandidates;
/** 上限＝候选数：给一组候选就是它们有几个（`behaviorCapOf` 存在的意义是**不许别处另写数**）。 */
export declare function behaviorCapOf(candidates: readonly SelfActBehavior[]): number;
/** 行为的人读标签（提示词与回执共用这一份，免得两处措辞走样）。 */
export declare function behaviorLabelOf(behavior: SelfActBehavior): string;
/**
 * 接在提示词后面的「本轮还能做的」块（**由本件给，改提示词原件不动**）：
 * 只列这一轮的候选；日记那条把 #70② 的三个条件写全（含「材料不够就不写」——那是模型自己判的）。
 */
export declare function remainingCandidatesBlock(candidates: readonly SelfActBehavior[]): string;
/** 候选都问完之后的回执（不是提示词：这是宿主的拒绝说明；数字全部来自当轮的候选）。 */
export declare function selfActCapRefusalOf(input: {
    readonly asked: number;
    readonly candidates: readonly SelfActBehavior[];
}): string;
