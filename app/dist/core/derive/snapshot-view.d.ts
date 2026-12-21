import { type PresetValue } from '../init/preset-gen.js';
import type { WeatherWeight } from '../shared/weather.js';
import { type ExpressionBaselineDeps } from './expression-baseline.js';
import { type VadLoads } from '../numeric/vad-loads.js';
/** 现算的**全部**输入与状态（B1 瘦身后的断面只剩这些＋两处常量 `schema`／`preset.version`）。 */
export interface SnapshotViewInputs {
    /** 输入：10 轴极性逐字拼接（`LLRRRRRLLL`）。 */
    readonly classId: string;
    /** 输入：初始化时刻（epoch 秒，时钟读数）。`world.daypart`／`section` 要它。 */
    readonly at: number | null;
    /** 状态：回合号（本视图**不用**它算任何派生；留给消费侧与记录）。 */
    readonly turn: number | null;
    /** 状态：情绪当前值（9 维）／感情当前值（6 维）。只用于 `gaps` 里的 `copied` 读数与维数。 */
    readonly character?: {
        readonly archive?: Readonly<Record<string, string>>;
        readonly emotion?: Readonly<Record<string, number>>;
        readonly affection?: Readonly<Record<string, number>>;
        readonly memory?: {
            readonly count?: number;
        };
    };
    /** 输入：世界四项（两维标签＋种子＋种子来源）。 */
    readonly world: {
        readonly nature?: string;
        readonly civ?: string;
        readonly seed?: string;
        readonly seedSource?: string;
    };
    /**
     * 〔R68〕**落盘的感情基座**（断面顶层 `initParams.affectionBase`，R50 的块）。
     * 给了就用它当 `character.affectionBase`（升核／换核回写后的那一份）；不给 ⇒ 按 `classId` 现算
     * （`affectionBaseSeedOf(bits)`，旧断面／初始化当次的口径）。
     * 为什么要有这一格：底色由成长改（`R68` 只对 `ascension`／`core-swap` 放行），若视图永远按 `classId`
     * 现算，写回去的基座下一轮就被视图盖掉 ⇒ 「升核等于白算」原样复发。
     */
    readonly initParamsAffectionBase?: Readonly<Record<string, number>>;
}
/** 现算结果：**53 条派生**按断面路径分组（`character.memory.count` 与 `preset.version` 等输入/常量不在内）。 */
export interface SnapshotView {
    /** 26 条：`preset.values`（25 数值＋1 档位名 `aff_drift_band`）。 */
    readonly preset: {
        readonly values: Readonly<Record<string, PresetValue>>;
    };
    readonly character: {
        /** **十维**：`character.emotionResting`（＝`emotionInitOfBits(bits)` 的静息值；R44 起＝`restingOf(bits)` 九维＋端点表第十维 `emo_relief`）。 */
        readonly emotionResting: Readonly<Record<string, number>>;
        /** 6 条：`character.affectionBase`（＝`affectionBaseOf(bits)`）。 */
        readonly affectionBase: Readonly<Record<string, number>>;
        /** 5 条：`character.expression`（五标量／档名；句长是区间，断面收不下 ⇒ 只进 `gaps`，同初始化口径）。 */
        readonly expression: Readonly<Record<string, number | string>>;
        /** 3 条：`character.derived`（VAD 三量：`valence`／`ambivalence`／`arousal`；由**情绪当前值**现算，
         *  算不出的量**不出现**（不按 0 顶）——见 `derivedOfValues`）。 */
        readonly derived: Readonly<Record<string, number>>;
    };
    readonly world: {
        /** 1 条：`world.weather`（种子＋权重 ⇒ `initialWeather`）。 */
        readonly weather: string;
        /** 1 条：`world.daypart`（`at` ⇒ `daypartOf`）。 */
        readonly daypart: string;
        /** 1 条：`world.section`（一行环境文本）。 */
        readonly section: string;
        /** 1 条：`world.description`（两维 ⇒ 组合格「它像哪」）。 */
        readonly description: string;
        /** 1 条：`world.weatherWeights`（两维 ⇒ 七项权重）。 */
        readonly weatherWeights: readonly WeatherWeight[];
    };
    /** 1 条：初始化缺项／口径说明（22 条文本）。 */
    readonly gaps: readonly string[];
    /** 1 条：待定项（4 条文本）。 */
    readonly pending: readonly string[];
}
/** 表达基线的可选注入（自测／被 main 调用时免读盘）＋ `R2` 的 VAD 负载表注入（同一下发口径）。 */
export interface SnapshotViewDeps extends ExpressionBaselineDeps {
    /** `character.derived` 现算要的负载表（`loads`＋唤醒基线）；缺省⇒读 `app/data/vad-loads.json`（与 s3 同一份）。 */
    readonly vadLoads?: VadLoads;
}
/**
 * **现算断面派生视图**：`classId` ＋ 世界四项 ＋ `at` ＋ 状态 ⇒ 53 条派生。
 * 纯函数（唯一可选 I/O＝VAD 唤醒基线，可经 `deps.vadRestingArousal` 注入）；同输入必得逐字同输出。
 */
export declare function deriveSnapshotView(inputs: SnapshotViewInputs, deps?: SnapshotViewDeps): SnapshotView;
