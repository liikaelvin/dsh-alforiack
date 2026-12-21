import type { WeatherWeight } from '../shared/weather.js';
/** 水面「有／无」（`世界标签库.md` L32／L60／L89／L117 四种原样）。 */
export type WaterPresence = '有' | '无';
/** 潮汐规则参数：水面存在与否 ＋ 该自然的原样描述（本件不换算成任何数值）。 */
export interface TideRules {
    readonly water: WaterPresence;
    readonly text: string;
}
/** 一条世界的**形状**（16 条之一；天气权重序＝`WEATHER_NAMES`）。 */
export interface WorldShape {
    readonly id: string;
    readonly nature: string;
    readonly civ: string;
    readonly description: string;
    readonly weatherWeights: readonly WeatherWeight[];
    /** `世界预设库.md` L112「事件池 = events_nature ∪ events_civ」的两面（交 `world-events.ts` 用）。 */
    readonly events_nature: readonly string[];
    readonly events_civ: readonly string[];
    readonly tideRules: TideRules;
}
/** 四类自然／四类人文的名字（序＝库序；供调用方列举，不含任何默认值）。 */
export declare const NATURE_NAMES: readonly string[];
export declare const CIV_NAMES: readonly string[];
/** **两维 ⇒ 形状**（纯函数；同一对标签逐字同输出；非法两维真抛）。 */
export declare function shapeOf(nature: string, civ: string): WorldShape;
