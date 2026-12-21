/**
 * core/cognition/work-notes.ts —— 认知层的**便签**（纯函数、零 I/O）
 *
 * ## 〔DECISIONS #81〕工作块已整体摘出
 * 原来本件管两块：**工作记忆窗口**＋**便签**。工作块摘出后（worker 整体删除），
 * 工作记忆窗口随之取消 —— 窗口、`WorkStep`／`WorkWindow`、窗口→「自我行为事件」那一路全部删除。
 * 这里现在只剩**便签**，以及「查认知层」的返回形状（`team/spec-her-tools.md` §二／§六）。
 *
 * ## 硬约束：便签**不进心云**
 * 本件对 `core/memory/**`／`core/subconscious/**`／`node:fs` 的 import 数为 **0** ——
 * 便签没有任何入口能流进心云（不进桩、不进摘要、不参与检索）。
 *
 * ## 纪律
 * - **纯函数**：一律返新对象、`Object.freeze`，入参一个字节都不改；不读盘、不写盘、不取时钟（`now` 由调用方给）。
 * - **超限可见**：第 21 张贴不进 ⇒ `{ok:false, reason}`，**不静默丢她的话**。
 * - **缺依据不顶数**：正文空／超 200 字／id 重复 ⇒ 拒或抛，都带原因。
 */
/** 便签上限：**20 张**（`spec-her-tools.md:108`「不过期；上限 20」）。 */
export declare const NOTE_MAX = 20;
/** 便签单条字数上限：**200**（同件 `:93`「text: "≤200 字"」）。 */
export declare const NOTE_MAX_CHARS = 200;
/** 一张便签（规格 §六的形状）。 */
export interface Note {
    readonly id: string;
    readonly at: number;
    readonly text: string;
    /** 关于谁／哪件事（可空串）。 */
    readonly about: string;
    readonly pinned: boolean;
}
/**
 * 〔R69〕一条**超限记录**：上限撞上了就留痕（不静默丢）。
 *
 * 窗口已删（DECISIONS #81）⇒ 这两类**不再产生新的**；类型与字段保留，只为读得懂老状态文件。
 */
export interface CognitionViolation {
    readonly at: number;
    readonly taskId: string;
    readonly kind: 'step-over-limit' | 'window-over-limit';
    readonly detail: string;
}
/** 认知层这一块的状态（**与 `CognitionState`（陈述／交集／槽位）并列，不是同一份**）。 */
export interface CognitionSideState {
    readonly notes: readonly Note[];
    /** 〔R69〕超限留痕（可选：老状态没有这一格；空 ⇒ 上限一次没撞过）。 */
    readonly violations?: readonly CognitionViolation[];
}
/** 空态。 */
export declare function emptyCognitionSide(): CognitionSideState;
/** 读超限留痕（老状态没有这一格 ⇒ 空数组；不把「没有」当「有」）。 */
export declare function violationsOf(state: CognitionSideState): readonly CognitionViolation[];
/** 一张便签的写入结果：满了／字太多 ⇒ `{ok:false, reason}`（**可见拒绝**，不静默丢）。 */
export type NoteWriteResult = {
    readonly ok: true;
    readonly state: CognitionSideState;
    readonly id: string;
} | {
    readonly ok: false;
    readonly reason: string;
};
/** 便签 id 由调用方给（`now` 之外不取时钟、不取随机数 ⇒ 可复现；缺省用「note-<序号>-<at>」）。 */
export type NoteIdFactory = (input: {
    readonly text: string;
    readonly at: number;
    readonly count: number;
}) => string;
/**
 * **贴一张便签**（她自由）：`text ≤200 字`；满了 20 张 ⇒ `{ok:false, reason:'满了'}`。
 *
 * 纪律：**不过期**（没有 `expiresAt`，不淡出）；**不进心云**（本件没有到记忆侧的任何写入口）。
 * 置顶的便签不影响上限判定（上限是张数，不是非置顶张数）。
 */
export declare function addNote(state: CognitionSideState, input: {
    readonly text: string;
    readonly about?: string;
    readonly pinned?: boolean;
    readonly id?: string;
}, now: number, idOf?: NoteIdFactory): NoteWriteResult;
/** **改**一张便签（正文／关于／置顶）：不存在 ⇒ 抛；正文越界 ⇒ `{ok:false, reason}`。 */
export declare function editNote(state: CognitionSideState, id: string, patch: {
    readonly text?: string;
    readonly about?: string;
    readonly pinned?: boolean;
}, now: number): NoteWriteResult;
/** **删**一张便签（她自由）。不存在 ⇒ 抛（不静默当已删）。 */
export declare function deleteNote(state: CognitionSideState, id: string): {
    readonly state: CognitionSideState;
    readonly id: string;
};
/** **置顶／取消置顶**（世界不替她决定；这里只切一个布尔）。 */
export declare function setNotePinned(state: CognitionSideState, id: string, pinned: boolean): CognitionSideState;
/**
 * **读便签**（她只读／也读自己的）：`{id, at, text, pinned}`（规格返回形状；`about` 留在状态里不进这一格）。
 *
 * 〔R69〕**排序＝置顶在前**：置顶组按原序在前，其余按原序在后；同一组内不改次序（稳定）。
 * **只改读出顺序，不改状态里存的那一份**（文件写回仍按她贴的先后）。
 */
export declare function readNotes(state: CognitionSideState): readonly {
    readonly id: string;
    readonly at: number;
    readonly text: string;
    readonly pinned: boolean;
}[];
/** **世界的一句提醒**（不是规则、不替她做决定）：便签满 20 张 ⇒ 一句；否则 `null`。 */
export declare function worldNudgeOf(state: CognitionSideState): string | null;
/** 「查认知层」返回的那些块（**没有**心云内容：本件结构上拿不到记忆）。 */
export interface CognitionReadView {
    readonly self: string | null;
    readonly aboutHim: string | null;
    readonly notes: ReturnType<typeof readNotes>;
    readonly worldNudge?: string;
}
/**
 * 组「查认知层」的返回：
 * `self`／`aboutHim` **由调用方给**（本件不认识「哪条陈述是自我」——那属 `statements` 的读侧，不在这里发明），
 * `notes` 现场从状态读；`worldNudge` 只在便签满时出现（世界提醒另列，不混进她的话）。
 */
export declare function cognitionReadView(state: CognitionSideState, _now: number, parts?: {
    readonly self?: string | null;
    readonly aboutHim?: string | null;
}): CognitionReadView;
