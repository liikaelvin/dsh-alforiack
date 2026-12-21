/** 表头四列（资产原样）。 */
export declare const WEATHER_MODULATION_COLUMNS: readonly ["天气", "调制", "落点", "实现方式"];
/** 「落点」列出现过的四个字面（L179–L184）＋无调制时的 `——`（L185）。 */
export declare const MODULATION_LANDINGS: readonly ["评价", "衰减", "评价 / 阈值", "基线 + 表达", "——"];
export interface WeatherModulation {
    readonly weather: string;
    readonly modulation: string;
    readonly landing: string;
    readonly how: string;
}
/** 七行，**次序＝资产表行序**（晴／雨／雾／雪／风暴／阴／多云；不等于 `WEATHER_NAMES` 的静态概率序）。 */
export declare const WEATHER_MODULATIONS: readonly WeatherModulation[];
/** 行数不变量（＝`WEATHER_NAMES.length`，即资产「七种天气」）。 */
export declare const WEATHER_MODULATION_COUNT: 7;
/** 缺行／多余行／表外名／重复／落点未知／数字幅度／空列／无调制行错位 ⇒ 逐条具名（空数组＝合规）。 */
export declare function weatherModulationViolations(rows?: readonly WeatherModulation[]): string[];
/** 有违例就抛（R9：不真空通过）。 */
export declare function assertWeatherModulations(rows?: readonly WeatherModulation[]): void;
/** 按天气名查一行；表外名抛，重复登记抛（不静默取第一行）。 */
export declare function weatherModulationOf(weather: string, rows?: readonly WeatherModulation[]): WeatherModulation;
