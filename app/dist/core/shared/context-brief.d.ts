import type { WeatherWeight } from './weather.js';
/** 世界状态的一次取样输入（两维＋种子＋事件真实时刻＋权重；权重由调用方给）。 */
export interface WorldBriefInput {
    /**
     * 自然维标签（`compile/world.ts` 的 `WORLD_NATURE_TYPES` 之一，逐字）。
     * 〔R77〕**已废止**：仍接受（数据键位不删）但**不进 `section`**；不给也行。
     */
    readonly nature?: string;
    /** 人文维标签（同上；〔R77〕已废止、不进 `section`）。 */
    readonly civ?: string;
    /** 种子（`w₀` 的 PRNG 起手值）。 */
    readonly seed: string;
    /** 事件真实时刻（Unix epoch 秒；时段由它定，不由调用次序定）。 */
    readonly atEpochSeconds: number;
    /** 天气权重（`climate` 七维；**数值未载 ⇒ 由调用方给**）。 */
    readonly weatherWeights: readonly WeatherWeight[];
    /** 〔R77〕天气的外部给定值（现实天气／马尔可夫链那一格）。给了 ⇒ 不再按种子抽 `w₀`。 */
    readonly weatherOverride?: string;
}
/** 世界状态：**对外只有两样事实**（天气／时段）＋两维的**留档字段**（已废止、不进 `section`）。 */
export interface WorldBrief {
    /** 〔已废止〕自然维（留档；判据可核「它没进 section」）。 */
    readonly nature: string;
    /** 〔已废止〕人文维（留档）。 */
    readonly civ: string;
    /** 〔已废止〕组合格「它像哪」（留档；不进 `section`）。 */
    readonly like: string;
    /** 〔已废止〕组合格「她的日子是什么性质」（留档；不进 `section`）。 */
    readonly dayNature: string;
    /** 当前天气（七名之一）。 */
    readonly weather: string;
    /** 当前时段（昼夜八段之一；**永远＝现实时段**）。 */
    readonly daypart: string;
    /** **一行世界事实**（进注入的 `world` 断面；〔R77〕只有天气与时段，无自然／人文、无地名）。 */
    readonly section: string;
}
/** 两维＋种子 ⇒ 世界状态 ＋ 一行世界事实（纯函数：同输入 ⇒ 逐字同产出）。 */
export declare function worldBriefOf(input: WorldBriefInput): WorldBrief;
