import { type Signal, type SignalId } from './events.js';
/** 游标版本（文件里带 `schema`，读时对不上 ⇒ 抛，不静默当新游标）。 */
export declare const CURSOR_SCHEMA = "signals-cursor/1";
/** 游标的产品路径（工作区根相对；`team/spec-time-traceability.md` 的「落盘可续」）。 */
export declare const CURSOR_FILE = "app/runtime/signals/cursor.json";
/**
 * **游标**：最后处理完的那条信号。`seq=0`／`signal=null`／`at=null`＝**还没处理过任何信号**（起点，不是业务值）。
 */
export interface Cursor {
    readonly schema: typeof CURSOR_SCHEMA;
    readonly seq: number;
    readonly signal: SignalId | null;
    readonly at: number | null;
}
export declare const INITIAL_CURSOR: Cursor;
/** 读游标：**缺文件 ⇒ 起点**（还没跑过，不是错误）；坏 JSON／坏 `schema`／`seq` 非非负整数 ⇒ 抛。 */
export declare function readCursor(file?: string): Cursor;
/** 写游标：**原子写**（`.tmp` → `rename`）＋ 回读**逐字校验**；不一致 ⇒ 抛。 */
export declare function writeCursor(cursor: Cursor, file?: string): void;
/** 处理完一条信号之后的新游标（`signal`／`at` 原样留档，便于对账）。 */
export declare function cursorAfter(signal: Signal): Cursor;
/**
 * 〔H39·FD·D-2〕**倒流被拒的一条证据**：信号的 `at` 早于盘上已记的游标时刻 ⇒ 游标 `at` 不后退。
 * 落到 `<游标同目录>/cursor-at-rollback.jsonl`（一行一条，追加），并进 `PumpReport.cursorRollbacks`。
 */
export interface CursorAtRollback {
    /** 本条信号号。 */
    readonly seq: number;
    /** 本条信号 id。 */
    readonly signal: SignalId;
    /** 本条信号声明的时刻（**未被采纳**，原样留证）。 */
    readonly signalAt: number;
    /** 盘上游标的号。 */
    readonly cursorSeq: number;
    /** 盘上游标的时刻（**保留在游标上的那个值**）。 */
    readonly cursorAt: number;
}
/** 倒流证据的文件名（与游标同目录；游标文件是注入的，故这里只放文件名）。 */
export declare const CURSOR_ROLLBACK_FILE_NAME = "cursor-at-rollback.jsonl";
