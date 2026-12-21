import { readNotes, type CognitionSideState, type CognitionViolation, type NoteWriteResult } from '../core/cognition/work-notes.js';
/**
 * 缺省落点（相对**工作区根**；产品 `/turn` 的 cwd 即工作区根，与 `app/runtime/**` 其余件同口径）。
 *
 * 为什么**不挤进** `app/runtime/cognition.json`：那一份是「认知层槽位」（`{schema, slots:{self,user,world}}`，
 * 唯一写入门＝`adapters/init-render.ts:confirmOf` 的整份 `writeJsonAtomic`）。把便签塞进同一棵树，
 * 只要初始化侧再写一次 `{schema, slots}` 就会把它们**整批擦掉**（那次写不搬未知键）。
 */
export declare const COGNITION_SIDE_FILE = "app/runtime/cognition-side.json";
/** 盘上文件的形状（`version` 只为可辨认；读侧不按版本分支，坏形状即抛）。 */
export interface CognitionSideFile {
    readonly version: string;
    readonly notes: readonly CognitionSideState['notes'][number][];
    /** 〔R69〕超限留痕（撞上限的证据；老文件没有这一格 ⇒ 读成空）。窗口已删，不再产生新的。 */
    readonly violations?: readonly CognitionViolation[];
}
/** 缺省落点（可被调用方覆盖；`root` 缺省＝cwd）。 */
export declare function cognitionSideFile(root?: string): string;
/** 读文件：不在 ⇒ 空态；坏 ⇒ 抛并点名（含路径与原文原因）。老文件里的 `work` 一律忽略。 */
export declare function readSideFile(file: string): CognitionSideState;
export declare function writeSideFile(file: string, state: CognitionSideState): void;
/** **贴一张便签**（满了 ⇒ `{ok:false, reason}`，**不写盘**）。 */
export declare function writeNote(file: string, input: {
    readonly text: string;
    readonly about?: string;
    readonly pinned?: boolean;
    readonly id?: string;
}, now: number): NoteWriteResult;
/** **改便签**（正文／关于／置顶；拒 ⇒ 不写盘）。 */
export declare function editNoteFile(file: string, id: string, patch: {
    readonly text?: string;
    readonly about?: string;
    readonly pinned?: boolean;
}, now: number): NoteWriteResult;
/** **删便签**。 */
export declare function deleteNoteFile(file: string, id: string): {
    readonly id: string;
    readonly count: number;
};
/** **置顶／取消置顶**。 */
export declare function pinNoteFile(file: string, id: string, pinned: boolean): {
    readonly id: string;
    readonly pinned: boolean;
};
/** **读便签**。 */
export declare function readNoteList(file: string): ReturnType<typeof readNotes>;
