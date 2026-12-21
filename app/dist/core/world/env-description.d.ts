/** 理论只要求的**那一条**（L476 逐字；留作出处锚）。 */
export declare const ENV_DESCRIPTION_RULE = "\u7406\u8BBA\u53EA\u8981\u6C42\u4E00\u4EF6\u4E8B:\u6BCF\u79CD\u5929\u6C14\u6709\u4E00\u6761\u53EF\u8BFB\u7684\u73AF\u5883\u63CF\u8FF0\u3002";
/** 一条环境描述：**天气名**（七名之一）＋ **该世界的文本**（角色实例，由调用方给）。 */
export interface WeatherDescription {
    readonly weather: string;
    /** 该世界这一种天气长什么样（**本件不产生任何文本**）。 */
    readonly text: string;
}
/** **「每种天气一条」守卫**：条数＝七、名字逐字同序、文本非空（`世界系统.md` L476）。 */
export declare function assertWeatherDescriptions(entries: readonly WeatherDescription[]): void;
/** **取该天气的一条可读描述**（先跑守卫，再取；未在册的天气名真抛）。 */
export declare function describeWeather(weather: string, entries: readonly WeatherDescription[]): string;
