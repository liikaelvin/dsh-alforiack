/**
 * core/world/daypart.ts —— **昼夜八段**(墙上时刻 → 段名;**纯函数**)
 *
 * 依据(逐字):
 * - `世界系统.md` L517「| 时区 | 默认 UTC+8 |」
 * - `世界系统.md` L518「> **（所有者裁决 2026-10-15：时间一律与现实同步；具体实现以代码为准。）**」
 * - `世界系统.md` L522「## 6.2 昼夜八段」＋ L526–L533 八行范围表(凌晨 00:00–05:00 … 深夜 22:00–00:00)
 * - `世界系统.md` L535「### 落点:**见 2.4 乙**」
 *
 * ## 本件只落「时刻 → 段名」一件事(范围明确)
 * §2.4 乙 的**调制度量**(唤醒基线／句长／自我暴露)是**另一档**——`design-diff-world.md` #10／#14 记其
 * 「调倾向的承接形状未定,宜与情绪模块合裁」⇒ 本件**不落**这三列的数值,也不落任何调制函数。
 * 「段名」是**字符串类别**(像七种天气名那样),不是数值。
 *
 * ## 与「tick 已删」的关系
 * 本件**不引入任何节拍**:输入是**事件入口给的墙上时刻**(epoch 秒),输出是**该时刻落在哪一段**;
 * 没有自走路径、不读真实时钟(与 `./world.ts` 的「零真实时钟」一致)。
 */
/** 八段名(**逐字**、**同序**;＝ `世界系统.md` L526–L533 第一列)。 */
export declare const DAYPART_NAMES: readonly ["凌晨", "清晨", "上午", "中午", "下午", "傍晚", "夜晚", "深夜"];
/** 段名(由 `DAYPART_NAMES` 推导的**字面量联合**,防 `string` 宽化)。 */
export type DaypartName = (typeof DAYPART_NAMES)[number];
/** 各段的**起始小时**(左闭;＝ `世界系统.md` L526–L533 第二列逐行推出的整点)。 */
export declare const DAYPART_START_HOURS: readonly [0, 5, 8, 11, 14, 17, 19, 22];
/** 段数不变量(守卫用;＝ `DAYPART_NAMES.length`)。 */
export declare const DAYPART_SET_SIZE: 8;
/** 时区偏移默认值(`世界系统.md` L517「默认 UTC+8」;单位＝小时)。 */
export declare const DEFAULT_UTC_OFFSET_HOURS = 8;
/** 墙上**小时**(0–23):`epochSeconds` 按 `utcOffsetHours` 折算后取钟面整点。 */
export declare function hourOfDay(epochSeconds: number, utcOffsetHours?: number): number;
/**
 * **时刻 → 段名**(`世界系统.md` L522–L533):段＝最后一个「起始小时 ≤ 当前小时」的段;
 * 00:00–05:00 为**凌晨**(`DAYPART_START_HOURS[0] === 0` ⇒ 左闭区间自 0 起,**无空洞**)。
 */
export declare function daypartOf(epochSeconds: number, utcOffsetHours?: number): DaypartName;
