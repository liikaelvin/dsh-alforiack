import { type ImpulseAxes, type ImpulseTable } from '../core/numeric/affection-impulse.js';
/** 数据件路径（工作目录＝工作区根；与 `window-lines.json` 同一口径）。 */
export declare const AFFECTION_IMPULSE_FILE = "app/data/affection-impulse.json";
/** 数据件 `_meta.status` 的原文（本件只认这一个；校准／改表都要先说清楚来路）。 */
export declare const AFFECTION_IMPULSE_STATUS = "\u56E2\u961F\u6784\u9020\u00B7\u5F85\u6240\u6709\u8005\u786E\u8BA4";
/**
 * **装载幅度表**（懒加载一次；同一进程内复用）。
 * @param file 数据件路径（缺省 {@link AFFECTION_IMPULSE_FILE}；工作目录须为工作区根）
 *
 * 〔R83〕缓存键用 **resolve 后的绝对路径**：`file` 缺省是相对路径，而夹具会在同一进程里换工作目录
 * （每个沙盒一份 `app/data`）——只按相对路径做键会把前一个沙盒的表当成这一份（实测：反事实读数被旧表顶掉）。
 */
export declare function impulseTableOf(file?: string): ImpulseTable;
/** 装载结果（〔R81〕产品路径的取用口用）。 */
export interface ImpulseTableLoad {
    /** 表；`null`＝**未载**（文件不在）⇒ 行为推动腿不启用。 */
    readonly table: ImpulseTable | null;
    /** 未载的原话（`table !== null` 时为 `null`）。 */
    readonly why: string | null;
}
/**
 * **〔R81·⑤〕产品路径的取用口：文件不在 ⇒ 这张表算「未载」（不抛），让 `/turn` 照常跑完。**
 *
 * 负控制的口径来自 `app/data/affection-impulse.json:_meta.discipline`：「整张表缺 ⇒ 整条腿不启用」——
 * 缺表是**合法状态**（这一条腿可有可无），不该让整轮 `/turn` 陪葬。
 * **文件在但形状坏**（`validateImpulseTable` 抛）⇒ **仍然抛**：坏表不许冒充「未载」（那是另一种事）。
 */
export declare function impulseTableOrNull(file?: string): ImpulseTableLoad;
/** 只读地报一次装载结果（自测／读数用；**抛错原样上抛**，不吞）。 */
export declare function impulseTableReading(file?: string): {
    readonly ok: boolean;
    /** 〔B-40〕中位人那一档（＝`stepWidth.base`）；逐人档宽要两根轴，见 {@link impulseAxesOfSnapshot}。 */
    readonly stepWidthBase: number | null;
    readonly capSteps: number | null;
    readonly rows: readonly string[];
    readonly reason: string | null;
};
/**
 * 〔B-40〕**从断面读档宽的两根自变量**（易感度＋承诺）。
 *
 * ```
 * 易感度 v  ← 断面 initParams.personaAxes.P1（＝per_volatility；/init/profile 那一次落盘）
 * 承诺      ← 断面 character.affection.aff_commitment（感情维，[-1,1]；c ＝ (承诺 + 1) / 2）
 * ```
 * **缺任何一根 ⇒ 抛并点名**（不按 0.5 顶、不拿中位人冒充她）：档宽是派生量，缺自变量就不许有一个"数"。
 *
 * @param snapshotRaw 原始断面（`readSnapshotRaw` 的产出；`null` ＝没有断面）
 */
export declare function impulseAxesOfSnapshot(snapshotRaw: Record<string, unknown> | null): ImpulseAxes;
/** 〔B-40〕两态取用口：**缺轴不抛**，只回「算不出来＋原话」（产品路径不许因缺轴 500）。 */
export interface ImpulseAxesLoad {
    /** 轴；`null`＝算不出来（见 `why`）。 */
    readonly axes: ImpulseAxes | null;
    readonly why: string | null;
}
/**
 * 〔B-40〕**两态版**：缺轴／越界 ⇒ 回 `{axes:null, why:原话}`（不抛）——
 * `/turn` 照常跑完，s7 的 `impulse.stepWidthWhy` 如实点名「她的档宽未算」，**不编中位人**。
 */
export declare function impulseAxesOrGap(snapshotRaw: Record<string, unknown> | null): ImpulseAxesLoad;
