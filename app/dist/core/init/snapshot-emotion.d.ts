import { type Pole } from './preset-gen.js';
/** 本件版本（断面两份值的口径标识）。`v3`：感情基础值改由 `affectionBaseOf(bits)` 产出（不再是预设端点六维）。 */
export declare const SNAPSHOT_EMOTION_VERSION = "snapshot-emotion/v3";
/** 情绪维 id 前缀（`core/id-authority.ts`：情绪层 id 一律 `emo_` ＋英文维名）；按前缀取维，不写死条数。 */
export declare const SNAPSHOT_EMOTION_PREFIX = "emo_";
/** 断面 `character` 下两份值的字段名（静息值／感情基线＝不变那两份）。 */
export declare const EMOTION_RESTING_FIELD = "emotionResting";
export declare const AFFECTION_BASE_FIELD = "affectionBase";
/** 一份「不变值 ＋ 当前值」：`base`＝人格参数（不变），`current`＝状态（会变）；`copied`＝本轮是不是**拷贝一次**那一下。 */
export interface TwoValues {
    readonly base: Readonly<Record<string, number>>;
    readonly current: Readonly<Record<string, number>>;
    readonly copied: boolean;
    readonly gaps: readonly string[];
}
/** 初始情绪产出：静息值（不变）／当前值（拷贝一次）／待定维（不填数）／缺项说明（逐条进断面 `gaps`）／版本。
 *  ⚠️ `emotion` 是 **`current` 的旧名别名**（`v1` 字段名），保留只为不破坏 G4 写域内的既有调用点（`cli/init-first.ts` 仍读 `.emotion`）。 */
export interface SnapshotEmotion extends TwoValues {
    readonly emotion: Readonly<Record<string, number>>;
    readonly pending: readonly string[];
    readonly version: string;
    readonly restingVersion?: string;
}
/** **拷贝一次**：`base` 由轴给（不变）；`current` 断面已有 ⇒ 原样保留（**不追平**、两份各自独立），没有 ⇒ 拷一份；`base` 空／非有限数 ⇒ 抛错。 */
export declare function copyOnce(base: Readonly<Record<string, number>>, current?: Readonly<Record<string, number>>): TwoValues;
/** **缺任一份 ⇒ 抛错**（不默认、不互推、不拿一份顶另一份）。 */
export declare function assertTwoValues(pair: TwoValues, label: string): TwoValues;
/**
 * **文件层判据**（只认盘上 `character` 块，不看任何函数返回值）：四份值
 * `emotionResting`／`emotion`／`affectionBase`／`affection` **都得在**，且各自至少一维有限数；
 * 缺任一份 ⇒ **抛错并点名**（不默认、不补、不以一份顶另一份）。纯函数（无 I/O），由写路径在落盘后回读调用。
 * 返回逐字段维数读数（供入口打印「文件里到底有几维」）。
 */
export declare function assertTwoValuesInFile(character: unknown, where: string): readonly string[];
/** 断面记的**静息来源版本**（`preset-gen/v5`：整套输入加权组合，Σ|w| 归一化不绕）。 */
export declare const SNAPSHOT_RESTING_SOURCE = "preset-gen/v8";
/** **带内判据**（断面接收侧）：静息十维必须落 `[0,r]`／有符号维 `[−r,+r]`；越界或非有限数 ⇒ 抛错（不钳制、不沿用旧值）。 */
export declare function assertRestingInBand(resting: Readonly<Record<string, number>>, where: string): Readonly<Record<string, number>>;
/**
 * **十维静息**（`R44`·G2 根因修正）：`restingOf(bits)` 只产**九维**（`resting-weights.json` 九行、`PARAM_RANGE_BANDS` 九个 `emo_` 行），
 * 第十维 `emo_relief` 谁都算不出来 ⇒ 断面 `character.emotionResting` 少一维，而出话层把 `emo_relief` 写进
 * `character.emotion` ⇒ 下一轮读断面报「`character.emotionResting.emo_relief` 非有限数」（`core/proactive-rate.ts:81-83`）。
 *
 * **少算的是静息计算端**（不是读侧）：产品**已有的十维静息口径**在 `adapters/init-profile.ts:restingDimList()` ＋
 * `applyPersonaEndpoints(RESTING_PERSONA, …, '静息')` ——`emo_relief` 无矩阵行、无区间桶 ⇒ 基座取
 * `app/data/resting-persona.json:dims.emo_relief.baseFallback`（出处逐字在该行 `baseFallbackWhy`：
 * `parameters.json` #17 `source` 登记的「团队保底 · 待所有者裁：0.5」，**不是本单新造的数**），值域 `dimRangeOf('emo_relief')`＝[0,1]。
 * 本函数走**同一个出口、同一张表**把第十维补齐，不另写系数、不写 0、不跳过。
 *
 * 断面只存 `classId`（无 P1–P5 轴位）⇒ 端点表的**逐格位移**在这一层拿不到（`tAxes` 给空），
 * ⇒ 九维与 `restingOf` 逐位相同（下方**断言**，不是自述），第十维＝该维基座本身。位移要进来的前提是断面带上轴位，
 * 那是口径变更（本单不做，如实登记）。
 */
export declare function restingTenOf(bits: readonly Pole[]): {
    readonly resting: Readonly<Record<string, number>>;
    readonly gaps: readonly string[];
};
/** **断面取新静息**（k3 接线）：静息值＝**十维**（`restingTenOf`：`restingOf` 九维＋端点表第十维）；当前值＝拷贝一次。 */
export declare function emotionInitOfBits(bits: readonly Pole[]): SnapshotEmotion;
/** 感情基础值的来源版本（与静息同记 `preset-gen` 版本号；`v8` 起才有 `affectionBaseOf`）。 */
export declare const SNAPSHOT_AFFECTION_SOURCE = "preset-gen/v8";
/** **带内判据**（断面接收侧，感情基础值六维）：既要**落各自区间内部**（触到 `min`／`max` 就是「顶天 ⇒ 感情只能往下掉」的病根），
 *  也要落在该维的**带**里——有符号维 `[−band, +band]`、无符号维 `[low+floor·span, low+band·span]`（`band`／`floor` 取数据件 `affection-weights.json`，
 *  代码不复制数值）。越界或非有限数 ⇒ 抛错（不钳制、不沿用旧值）。 */
export declare function assertAffectionBaseInBand(base: Readonly<Record<string, number>>, where: string): Readonly<Record<string, number>>;
/** **断面取新感情基础值**：`preset-gen/v8:affectionBaseOf(bits)` 的产出（整套输入加权组合，带 `[floor, band]`）＋带内判据。
 *  唯一出处：`adapters/snapshot-entry.ts` 与初始化侧都只调这一处，**不各自复制映射**（否则带一变就有两份口径）。 */
export declare function affectionBaseSeedOf(bits: readonly Pole[]): Readonly<Record<string, number>>;
