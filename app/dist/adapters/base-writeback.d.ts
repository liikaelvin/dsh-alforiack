import type { Snapshot } from '../core/snapshot.js';
import type { AffectionWriteBack } from './creed-induction-wire.js';
/** 纯函数的产出：并好的内存断面 ＋ 要落盘的那一格。 */
export interface BaseWritebackPatch {
    /** 合并后的断面（`character.affectionBase` ＝新基座；其余字段原样）。 */
    readonly snapshot: Snapshot;
    /** 要落盘的既有块（`initParams.affectionBase`）。 */
    readonly initParams: {
        readonly affectionBase: Readonly<Record<string, number>>;
    };
    /** 逐维差值（只有动的维；对账用）。 */
    readonly delta: Readonly<Record<string, number>>;
}
/** 落盘结果：没写就带原因（`written:false` 时 `reason` 非空）。 */
export interface BaseWritebackWrite {
    readonly written: boolean;
    readonly path: string | null;
    readonly key: string | null;
    readonly chars: number | null;
    readonly verified: boolean;
    readonly source: string;
    readonly reason: string | null;
}
/**
 * **来路闸**：写回前先认来路（`ascension`／`core-swap` 在册；其余抛）。
 * @throws 来路不在 `BASE_WRITE_SOURCES` ⇒ 抛（原文点明来路）
 */
export declare function assertWritebackSource(write: AffectionWriteBack): void;
/**
 * **纯函数**：把新基座并进这一轮的内存断面。
 * - `character.affectionBase` 换成新基座（逐维全换，不并旧值——旧的几维已经「移除旧核 push」过了）；
 * - 断面其余字段**一格不动**（当前值 `character.affection` 属于抖动层，本件不碰）。
 */
export declare function applyBaseWriteback(snapshot: Snapshot, write: AffectionWriteBack): BaseWritebackPatch;
/**
 * **落盘**：把新基座写进断面顶层**既有**的 `initParams.affectionBase`（`writeInitParams`：原子写＋写后逐位回读）。
 *
 * - 缺 `initParams` 块 ⇒ `{written:false, reason}`（不建第二份存储、不拿现算值顶）；
 * - 写失败 ⇒ **抛**（让入口如实报错，不静默跳过）；
 * - 其余字段（`personaAxes`／`resting`／`axes`／`classId`／`at`）原样抄回去，不重算。
 */
export declare function writeBaseBack(snapshotPath: string, write: AffectionWriteBack): BaseWritebackWrite;
