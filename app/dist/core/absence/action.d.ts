/**
 * core/absence/action.ts —— **动作类留痕**：一句话，只记做了什么（B-24；`DECISIONS #66` ②）
 *
 * ## 所有者定稿（逐字）
 * 「记忆里面都放什么：1，对话。用户说的，角色说的。2，动作。没有对话的时候，她自己干的事情，不能没有留痕。
 *   就一句话：写了日记。或者去睡觉了。或者醒了，或者主动发了消息说（这个应该属于对话，但是多个前缀）。」
 *
 * ## 动作（唯一清单；只记动作句，不带内容）
 * | 动作 | 落盘那一句 | 什么时候写 |
 * |---|---|---|
 * | `diary` | `写了日记。` | 日记执行完立刻 |
 * | `sleep` | `去睡觉了。` | 世界发的作息入睡事件 |
 * | `wake`  | `醒了。` | 世界发的作息醒来事件 |
 * | `note` | `写了便签。` | 她改/写便签之后（内容只留在便签文件） |
 * | `cognition` | `改了自己的认知。` | 她改认知之后（内容只留在认知文件） |
 * | `lexicon` | `记下了一个说法。` | 她记说法之后（内容只留在说法表） |
 *
 * **主动说话不写动作**：它属①对话，只是带 `origin:'idle'`（见 `trace.ts:ABSENCE_DIALOGUE_ORIGIN`）。
 *
 * ## 落盘形状：与既有记忆记录**同一份存储、同一读取器**，只多 `kind` 与 `origin`
 * 既有记忆记录（`core/memory/diary-write.ts` 写进 `memory.json:entries[]` 的那条日记条目）是
 * `{id, kind:'diary', tier, when, what, source, tokens}`。动作记录照同一支读者（`adapters/memory-store.ts:readMemoryLibrary`
 * ／`writeMemoryEntries`）落在**同一份 `entries[]`** 里，形状＝`{id, kind:'action', text, when, origin}`：
 * - `kind:'action'`（**新增的那一格**，与 `kind:'diary'` 并列）；
 * - `origin`（**新增的那一格**：`idle`＝空闲循环里干的／`catchup`＝补演里补的／`world`＝世界事件落的）；
 * - 其余两格沿用既有记忆记录：`id`（本件按「动作＋时刻」定，**同一动作同一刻只一条**）／`when`（时刻，与日记条目的 `when` 同义）。
 * - **不写正文**：`text` 只有上表那三句之一（`actionTraceText` 是唯一来源，调用方给不了别的字）。
 */
import type { AbsenceSourceRow } from './trace.js';
/** 动作记录在 `memory.json:entries[]` 里的 `kind` 值。 */
export declare const ACTION_RECORD_KIND = "action";
/**
 * 动作清单（`actionTraceText` 只认这几个）：日记/睡眠/醒来/便签/认知/说法；`absence` 是旧离线空窗句，
 * 仍保留给 compiled 旧读取器（插件新路径不再产生）。
 * 〔2026-12-21 所有者口径〕动作进入、内容不进：便签/认知/说法的正文留在各自文件，不写进 memory。
 */
export declare const ACTION_KINDS: readonly ["diary", "sleep", "wake", "note", "cognition", "lexicon", "absence", "migration"];
export type ActionKind = (typeof ACTION_KINDS)[number];
/** 动作 ⇒ 落盘那一句（唯一来源；每句只描述动作，不带内容）。 */
export declare const ACTION_TRACES: Readonly<Record<ActionKind, string>>;
/** 三种 `origin`（动作从哪条路上落的；**读侧不改判据**，只作留档）。 */
export declare const ACTION_ORIGINS: readonly ["idle", "catchup", "world", "migration"];
export type ActionOrigin = (typeof ACTION_ORIGINS)[number];
/**
 * **世界侧作息事件**的规则名（`#57`「世界侧说『她睡了/她醒了』，记忆侧只接收并记账」）。
 * 这两个信号名是既有约定；本件**只做映射**，
 * 不发信号、不注册分派（接线归装配层——与 B-23 同一条边界）。
 */
export declare const SCHEDULE_SIGNALS: Readonly<Record<'sleep' | 'wake', string>>;
/** 动作 ⇒ 那一句话。不认识的 ⇒ **抛**（不许拿"随便一句话"冒充动作留痕）。 */
export declare function actionTraceText(action: unknown): string;
/** 动作记录的 `id`：`act-<动作>-<时刻>`（**同一动作同一刻只一条** ⇒ 补演重跑不重记）。 */
export declare function actionRecordId(action: ActionKind, at: number): string;
/** 一条动作记录的**全部字段**（形状见文件头；多出的键一格都没有）。 */
export interface ActionRecord {
    readonly id: string;
    readonly kind: typeof ACTION_RECORD_KIND;
    readonly text: string;
    readonly when: number;
    readonly origin: ActionOrigin;
}
/**
 * 造一条动作记录（**纯函数**：不写盘、不取钟）。
 * `origin` 缺省 ⇒ `idle`（本件的调用方 B-24 是空闲循环／补演那条路）；给了就必须是三个之一（不认识的抛）。
 */
export declare function actionRecordOf(input: {
    readonly action: ActionKind;
    readonly at: number;
    readonly origin?: ActionOrigin;
}): ActionRecord;
/** 世界侧信号名 ⇒ 动作（不是作息信号 ⇒ `null`：**别的世界事件不写动作留痕**）。 */
export declare function actionOfScheduleSignal(signalId: string): 'sleep' | 'wake' | null;
/** 读侧一行的读数（`row` 缺 ⇒ `null` ＋ `reason` 点名为什么不算动作痕迹）。 */
export interface ActionRowReading {
    readonly row: AbsenceSourceRow | null;
    readonly reason: string | null;
}
/**
 * 一条记忆库 `entries[]` 行 ⇒ 痕迹来源行。
 * 判据（全部照形状，不猜）：`kind === 'action'`；`text` 非空字符串；`when` 是有限数。
 * 不满足 ⇒ `row:null` ＋ `reason`（调用方把它记进 `dropped`，**不静默当空**）。
 *
 * ⚠️ **这里只读 `text` 一格**——日记条目的 `what`（正文摘要）根本走不到这条路，所以「日记内容永不出现」
 * 是**结构性**的，不是靠过滤。
 */
export declare function actionSourceRowOf(entry: Readonly<Record<string, unknown>>): ActionRowReading;
