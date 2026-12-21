import type { NoteWriteResult } from '../core/cognition/work-notes.js';
/** **她贴一张便签**（≤200 字；满 20 张 ⇒ `{ok:false, reason}`，不写盘）。 */
export declare function herWriteNote(input: {
    readonly text: string;
    readonly about?: string;
    readonly pinned?: boolean;
}, now: number, sidePath?: string): NoteWriteResult;
/** **她改一张便签**（正文／关于／置顶）。 */
export declare function herEditNote(id: string, patch: {
    readonly text?: string;
    readonly about?: string;
    readonly pinned?: boolean;
}, now: number, sidePath?: string): NoteWriteResult;
/** **她删一张便签**（找不到 ⇒ 抛，不静默当已删）。 */
export declare function herDeleteNote(id: string, sidePath?: string): {
    readonly ok: true;
    readonly id: string;
    readonly count: number;
};
/** **她置顶／取消置顶**。 */
export declare function herPinNote(id: string, pinned: boolean, sidePath?: string): {
    readonly ok: true;
    readonly id: string;
    readonly pinned: boolean;
};
