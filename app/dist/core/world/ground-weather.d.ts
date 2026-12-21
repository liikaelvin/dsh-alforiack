/**
 * core/world/ground-weather.ts —— **`ground` 与天气／温度的联动**（`世界标签库.md` L34／L91；零 import、零数值）
 *
 * 依据（逐字）：
 * - `世界标签库.md` L34「**`ground`** —— 开阔地面:由住所下方延伸至水边;质地随天气变(干燥时是散的,潮湿时是实的)。」
 * - `世界标签库.md` L91「**`ground`** —— 开阔地面:长期覆着东西;踩上去的声音随温度变。」
 *
 * 只落**联动关系的形式**（"随什么变" ＋ 两态字面）。**不落**「哪种天气 ⇒ 哪种质地」的映射、
 * 也不落任何声音／质地的度量——资产未载该映射 ⇒ 一律不发明。
 */
/** L34 逐字片段：质地随**天气**变（含括注两态）。 */
export declare const GROUND_TEXTURE_RULE = "\u8D28\u5730\u968F\u5929\u6C14\u53D8(\u5E72\u71E5\u65F6\u662F\u6563\u7684,\u6F6E\u6E7F\u65F6\u662F\u5B9E\u7684)\u3002";
/** L91 逐字片段：声音随**温度**变。 */
export declare const GROUND_SOUND_RULE = "\u8E29\u4E0A\u53BB\u7684\u58F0\u97F3\u968F\u6E29\u5EA6\u53D8\u3002";
/** L34 括注里的两态字面（不增不删）。 */
export declare const GROUND_TEXTURE_BY_MOISTURE: Readonly<Record<string, string>>;
/** 落点（承 `./nature-visuals.ts` 的 `NATURE_VISUAL_LANDINGS.ground`）。 */
export declare const GROUND_WEATHER_LANDING = "\u00A74.2 \u5F00\u9614\u5730\u9762";
/** 联动条款缺项时抛的错。 */
export declare class GroundWeatherError extends Error {
}
/** **质地联动守卫**（L34）：须含「质地」「随天气变」与两态字面；缺任一项 ⇒ **真抛**。 */
export declare function assertGroundWeatherRule(rule: string): void;
/** **声音联动守卫**（L91）：须含「声音」「随温度变」；缺任一项 ⇒ **真抛**。 */
export declare function assertGroundSoundRule(rule: string): void;
