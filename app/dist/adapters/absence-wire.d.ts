/**
 * adapters/absence-wire.ts —— 「你不在的时候」痕迹的**读写口**（B-24 唯一碰盘的地方）
 *
 * ## 分工
 * `core/absence/**` 是纯编排（动作三句话、拼装、结局判定），**零 I/O**；
 * 本件是它的装配侧：把动作记录写进**既有记忆库**（`memory.json:entries[]`）、把轮档读成对话行、
 * 把两支来源交给 `core/absence/trace.ts:absenceTracesOf` 拼成端点要的那一份。
 *
 * ## 三条硬口径（B-24 简报逐字）
 * 1. **同一份存储、同一读取器**（#64）：动作记录落在 `memory.json:entries[]`——写走既有
 *    `adapters/memory-store.ts:writeMemoryEntries`（同一个合并写口），读走既有的 `readMemoryLibrary`。
 *    形状只多 `kind:'action'` 与 `origin`（见 `core/absence/action.ts` 文件头）。
 * 2. **对话同一条读取器**：她说的话在 `turns/`，读走既有 `core/trace-store.ts:listTurnFiles`，
 *    与真实对话**同一批文件、同一次读**；区分只靠顶层 `origin === 'idle'`。
 * 3. **日记内容永不出现**：本件**没有**读 `app/runtime/diary/*.md` 的入口，也不读记忆条目的 `what`。
 *    动作行只搬 `text` 那一格（`写了日记。`）——「日记内容不进面板」是结构性的。
 *
 * ## 不发明时刻、不发明阈值
 * - 每条记录的时刻由调用方给（`at`，epoch 秒）；本件不取钟。
 * - 冬眠阈值读既有数据件 `app/data/lifecycle-params.json:blankGapCoarsenDays`（经 `core/hibernate.ts:loadLifecycleParams`），
 *   本件**不写 5**、不给默认值。
 */
import { type ActionKind, type ActionOrigin } from '../core/absence/action.js';
import { type AbsenceKind, type AbsenceSourceRow, type AbsenceTrace } from '../core/absence/trace.js';
import { type LifecycleParams } from '../core/hibernate.js';
/** 产品落点（与 `adapters/turn-assembly.ts:RUNTIME_MEMORY_FILE`／`RUNTIME_TURNS_DIR` 同值；本件只作常量，不当缺省）。 */
export declare const ABSENCE_MEMORY_FILE = "app/runtime/memory.json";
export declare const ABSENCE_TURNS_DIR = "app/runtime/turns";
export declare const ABSENCE_CACHE_ROOT = "app/runtime/cache";
/** 一次动作留痕的回执。 */
export interface ActionWriteReceipt {
    readonly id: string;
    readonly text: string;
    readonly path: string;
    /** `added`＝真写进去了；`exists`＝同一动作同一刻已有一条（**不重记**，补演重跑幂等）。 */
    readonly landed: 'added' | 'exists';
}
/**
 * **写一条动作留痕**（`写了日记。`／`去睡觉了。`／`醒了。`）。
 *
 * - 走既有 `writeMemoryEntries`（同一合并写口、原子写 ＋ 写后回读）；
 * - `id` 由「动作＋时刻」定 ⇒ 同一动作同一刻**只一条**（先查 id，已在 ⇒ `landed:'exists'`，不改盘）；
 * - 返回前**回读**：`kind:'action'` 且同 id 的那一行必须真在盘上（「写了但没落成」不许静默通过）。
 */
export declare function appendAbsenceAction(input: {
    readonly action: ActionKind;
    readonly at: number;
    readonly origin?: ActionOrigin;
    readonly memoryFile?: string;
}): ActionWriteReceipt;
/** 一次「世界信号 ⇒ 动作留痕」的回执（不是作息信号 ⇒ `written:false` ＋ `reason`，**不抛**）。 */
export interface ScheduleActionReceipt {
    readonly written: boolean;
    readonly action: ActionKind | null;
    readonly reason: string;
    readonly receipt: ActionWriteReceipt | null;
}
/**
 * **世界侧作息事件落一条动作留痕**（`#57`「世界侧说『她睡了/她醒了』，记忆侧只接收并记账」＋`#66` ②）。
 *
 * - `world.sleep` ⇒ `去睡觉了。`；`world.wake` ⇒ `醒了。`（信号名只在 `core/absence/action.ts:SCHEDULE_SIGNALS` 一处）；
 * - 别的信号 ⇒ `written:false` ＋ `reason`（**世界事件大多数不是动作**，这里不当错误）；
 * - 接线点＝世界侧发那两条事件的地方（装配层；本件不发信号、不注册分派——与 B-23「接线归装配层」同一条边界）。
 */
export declare function recordScheduleAction(input: {
    readonly signalId: string;
    readonly at: number;
    readonly memoryFile?: string;
}): ScheduleActionReceipt;
/** 一支来源的读入回执（`rows` ＋ 每行不算的原因）。 */
export interface AbsenceRowsRead {
    readonly rows: readonly AbsenceSourceRow[];
    readonly gaps: readonly string[];
    readonly source: string;
}
/** 读记忆库里的**动作记录行**（`kind:'action'`；别的条目一律不算，也不读它们的正文）。 */
export declare function readAbsenceActionRows(memoryFile?: string): AbsenceRowsRead;
/** 一份轮档里的对话行（形状照 `turns/<n>.json` 的真实字段，不另立格式）。 */
export interface AbsenceDialogueRow {
    readonly turn: number;
    readonly at: number | null;
    readonly origin: string | null;
    readonly speaker: string | null;
    readonly text: string;
}
/**
 * 读 `turns/` 里的**全部**轮档（真实对话 ＋ 她主动说的话，**同一读取器、同一批文件**）。
 * `at` 取 `input.atEpochSeconds`（轮档自己的字段；缺 ⇒ `null`，不按 0 顶）。
 */
export declare function readAbsenceDialogues(turnsDir?: string): {
    readonly rows: readonly AbsenceDialogueRow[];
    readonly gaps: readonly string[];
    readonly source: string;
};
/** 一次读侧的完整读数（端点只回 `kind`／`traces`，其余进自验读数）。 */
export interface AbsenceReadRun {
    readonly kind: AbsenceKind;
    readonly traces: readonly AbsenceTrace[];
    readonly from: number | null;
    readonly to: number | null;
    readonly thresholdDays: number;
    readonly counts: {
        readonly actions: number;
        readonly dialogues: number;
        readonly proactive: number;
        readonly kept: number;
    };
    readonly gaps: readonly string[];
    readonly sources: {
        readonly actions: string;
        readonly dialogues: string;
    };
}
/**
 * **读一次痕迹**（`GET /absence/traces` 的实现体）：
 * ① 动作行（`memory.json:entries[]` 的 `kind:'action'`）＋ ② 轮档里 `origin='idle'` 的对话行
 * ⇒ 按 `(from, to]` 滤、按时刻排 ⇒ `{kind, traces}`。
 *
 * `from`／`to` 缺省 ⇒ 该侧不设界（读侧不发明时刻）；两端的**结局**只在两端都给了才算
 * （缺一端 ⇒ `normal`，读数里 `gaps` 写明「没给两端 ⇒ 判不了冬眠」）。
 */
export declare function readAbsenceTraces(input?: {
    readonly from?: number | null;
    readonly to?: number | null;
    readonly memoryFile?: string;
    readonly turnsDir?: string;
    readonly paramsFile?: string;
    readonly params?: LifecycleParams;
}): AbsenceReadRun;
/**
 * **最后在场**（`app/runtime/cache/hibernate.json` 里既有 `lastSeenAt`；`core/hibernate.ts:readState` 读回）。
 * 缺片区／缺状态／`lastSeenAt=null` ⇒ `null`（不按 0 顶：那样会把「从没来过」算成 1970 年那次）。
 */
export declare function readLastSeenAt(cacheRoot?: string): number | null;
/** 导出读数用的类型别名（端点与自验共用同一支形状）。 */
export type { AbsenceTrace };
