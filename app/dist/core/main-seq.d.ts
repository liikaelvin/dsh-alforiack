/** 号发生器文件的版本串（读时对不上 ⇒ 抛，不静默当新文件）。 */
export declare const SEQ_SCHEMA = "signals-seq/1";
/** 号发生器文件名（缺省与游标同目录；`MainDeps.seqFile` 可覆盖成任意路径）。 */
export declare const SEQ_FILE_NAME = "seq.json";
/** 号发生器的状态：`next` ＝**下一个可用号**。 */
export interface SeqState {
    readonly schema: typeof SEQ_SCHEMA;
    readonly next: number;
}
/** 由另一个落点推同目录下的兄弟文件（不留自定位：`base` 是调用方注入的路径）。 */
export declare function siblingOf(file: string, name: string): string;
/**
 * 读号发生器：**缺文件 ⇒ `{ next: floor }`**（`floor` ＝迁移起点，由调用方按游标给）；
 * 坏 JSON／坏 `schema`／`next` 非非负整数 ⇒ 抛。盘上号**低于** `floor` ⇒ 取 `floor`
 * （游标已越过它 ⇒ 那些号已经用掉了，发生器不许把号发回去）。
 */
export declare function readSeqState(file: string, floor: number): SeqState;
/** 写号发生器：**原子写**（`.tmp` → `rename`）＋ 回读**逐字校验**；不一致 ⇒ 抛（同 `writeCursor` 手法）。 */
export declare function writeSeqState(state: SeqState, file: string): void;
