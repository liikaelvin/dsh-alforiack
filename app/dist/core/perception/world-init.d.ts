import type { WeatherWeight } from '../shared/weather.js';
/** 一条世界的产出（`seed` 原样回显；`weatherWeights` 序＝`WEATHER_NAMES`）。 */
export interface WorldInit {
    readonly nature: string;
    readonly civ: string;
    readonly seed: string;
    readonly seedSource: 'user' | 'random';
    readonly description: string;
    readonly weatherWeights: readonly WeatherWeight[];
}
/** 两维 ＋ 种子 ⇒ 一条世界（纯函数：同输入 ⇒ 逐字同输出；种子只定那句变体修饰）。 */
export declare function worldOf(nature: string, civ: string, seed?: string): WorldInit;
