/**
 * core/world/context-brief.ts —— **世界状态 → 世界事实一行**（管道 12 的世界侧出口）
 *
 * ## 〔R77〕这一行已经换过了（`team/DECISIONS-xinyun.md` §41）
 * 改前：`世界(环境,不是她的状态):｜自然＝山地｜人文＝孤居｜它像＝…｜她的日子＝…｜天气＝…｜时段＝…`
 * —— 那一串把「她住在什么地方」写进了提示词（山地·孤居）。§41 裁定**取消自然／人文**：
 * 「世界简化到：存在性剥离。我们不虚构身体，不创造存在。」
 *
 * 改后：本件只落**世界事实**（天气／时段），**不再写自然／人文／它像／她的日子**，也**不写任何地名**
 * （位置属感知层那一行，见 `core/perception/world-line.ts`：同步＝是才报城市名；不同步则不报）。
 *
 * 数据键位（`nature`／`civ`／`like`／`dayNature`）**不删**（`app/data/parameters.json` 里
 * `env_nature`／`env_civ` 已标 `status:'废止'`），但**不再进 `section`**——即不再进提示词。
 *
 * ## 其余口径（不变）
 * - 天气：`w₀`＝`PRNG(种子, 0, "wx")` 在 `climate` 权重下抽（`世界预设库.md` L132／L134）；
 *   给了 `weatherOverride`（现实天气／马尔可夫链那一格）⇒ **用它**，不再抽。
 * - 时段：`世界系统.md` L526–L533 八段，由 `./daypart.ts:daypartOf` 现算（**永远＝现实时段**）。
 * - 权重**必须由调用方给**（`climate` 七维数值未载 ⇒ 本件不设默认权重）。
 * - 库外标签照旧**真抛**（`comboOf`／`assertWeatherVocabulary`），不兜底。
 */
import { comboOf } from './combo-table.js';
import { daypartOf } from './daypart.js';
import { initialWeather } from './weather.js';
/** 两维＋种子 ⇒ 世界状态 ＋ 一行世界事实（纯函数：同输入 ⇒ 逐字同产出）。 */
export function worldBriefOf(input) {
    const nature = typeof input.nature === 'string' ? input.nature : '';
    const civ = typeof input.civ === 'string' ? input.civ : '';
    // 两维仍按库校验（库外标签照旧真抛），但结果只作**留档**，不拼进 `section`。
    const cell = nature === '' || civ === '' ? null : comboOf(nature, civ);
    const weather = input.weatherOverride ?? initialWeather(input.seed, input.weatherWeights);
    const daypart = daypartOf(input.atEpochSeconds);
    return {
        nature: cell === null ? nature : cell.nature,
        civ: cell === null ? civ : cell.civ,
        like: cell === null ? '' : cell.like,
        dayNature: cell === null ? '' : cell.dayNature,
        weather,
        daypart,
        section: `天气＝${weather}｜时段＝${daypart}`,
    };
}
//# sourceMappingURL=context-brief.js.map