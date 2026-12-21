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
import { existsSync, readFileSync } from 'node:fs';
import { actionOfScheduleSignal, actionRecordOf, actionSourceRowOf, SCHEDULE_SIGNALS } from '../core/absence/action.js';
import { absenceKindOf, absenceTracesOf } from '../core/absence/trace.js';
import { readPartition } from '../core/cache/partition.js';
import { HIBERNATE_MODULE_ID, LIFECYCLE_PARAMS_FILE, loadLifecycleParams, readState } from '../core/hibernate.js';
import { listTurnFiles } from '../core/trace-store.js';
import { readMemoryLibrary, writeMemoryEntries } from './memory-store.js';
/** 产品落点（与 `adapters/turn-assembly.ts:RUNTIME_MEMORY_FILE`／`RUNTIME_TURNS_DIR` 同值；本件只作常量，不当缺省）。 */
export const ABSENCE_MEMORY_FILE = 'app/runtime/memory.json';
export const ABSENCE_TURNS_DIR = 'app/runtime/turns';
export const ABSENCE_CACHE_ROOT = 'app/runtime/cache';
const isObj = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/**
 * **写一条动作留痕**（`写了日记。`／`去睡觉了。`／`醒了。`）。
 *
 * - 走既有 `writeMemoryEntries`（同一合并写口、原子写 ＋ 写后回读）；
 * - `id` 由「动作＋时刻」定 ⇒ 同一动作同一刻**只一条**（先查 id，已在 ⇒ `landed:'exists'`，不改盘）；
 * - 返回前**回读**：`kind:'action'` 且同 id 的那一行必须真在盘上（「写了但没落成」不许静默通过）。
 */
export function appendAbsenceAction(input) {
    const path = input.memoryFile ?? ABSENCE_MEMORY_FILE;
    const record = actionRecordOf({ action: input.action, at: input.at, ...(input.origin === undefined ? {} : { origin: input.origin }) });
    const before = readMemoryLibrary(path);
    const existing = before?.entries.some((entry) => entry['id'] === record.id) ?? false;
    if (existing)
        return { id: record.id, text: record.text, path, landed: 'exists' };
    // 动作记录**不是** seed 条目（没有 `quote`／`pending`／`useCount` 那些格）；写口 `writeMemoryEntries` 只按 `id`／`text`
    // 查重与合并、其余格原样落盘 ⇒ 这一格转型是「同一份存储、同一写口」的代价，落盘字节就是 `ActionRecord` 那五格。
    writeMemoryEntries(path, [record], input.at);
    const landed = readMemoryLibrary(path)?.entries.some((entry) => {
        const row = entry;
        return row['id'] === record.id && row['kind'] === 'action' && row['text'] === record.text;
    }) ?? false;
    if (!landed)
        throw new Error(`[absence-wire] 动作留痕写后回读不到（${path}｜${record.id}｜${record.text}）：不静默当写成了`);
    return { id: record.id, text: record.text, path, landed: 'added' };
}
/**
 * **世界侧作息事件落一条动作留痕**（`#57`「世界侧说『她睡了/她醒了』，记忆侧只接收并记账」＋`#66` ②）。
 *
 * - `world.sleep` ⇒ `去睡觉了。`；`world.wake` ⇒ `醒了。`（信号名只在 `core/absence/action.ts:SCHEDULE_SIGNALS` 一处）；
 * - 别的信号 ⇒ `written:false` ＋ `reason`（**世界事件大多数不是动作**，这里不当错误）；
 * - 接线点＝世界侧发那两条事件的地方（装配层；本件不发信号、不注册分派——与 B-23「接线归装配层」同一条边界）。
 */
export function recordScheduleAction(input) {
    const action = actionOfScheduleSignal(input.signalId);
    if (action === null)
        return { written: false, action: null, reason: `${input.signalId} 不是作息信号（只认 ${Object.values(SCHEDULE_SIGNALS).join('／')}）⇒ 不写动作留痕`, receipt: null };
    const receipt = appendAbsenceAction({ action, at: input.at, origin: 'world', ...(input.memoryFile === undefined ? {} : { memoryFile: input.memoryFile }) });
    return { written: true, action, reason: `${input.signalId} ⇒「${receipt.text}」已落 ${receipt.landed === 'added' ? '盘' : '（同一刻已有一条，不重记）'}`, receipt };
}
/** 读记忆库里的**动作记录行**（`kind:'action'`；别的条目一律不算，也不读它们的正文）。 */
export function readAbsenceActionRows(memoryFile = ABSENCE_MEMORY_FILE) {
    const library = readMemoryLibrary(memoryFile);
    if (library === null)
        return { rows: [], gaps: [`缺记忆库文件：${memoryFile}（空表，不拟条目）`], source: memoryFile };
    const rows = [];
    const gaps = [];
    let actions = 0;
    for (const entry of library.entries) {
        const bag = entry;
        if (bag['kind'] !== 'action')
            continue;
        actions += 1;
        const reading = actionSourceRowOf(bag);
        if (reading.row === null)
            gaps.push(`${String(bag['id'] ?? '（无 id）')}：${String(reading.reason)}`);
        else
            rows.push(reading.row);
    }
    return { rows, gaps: actions === 0 ? [...gaps, `${memoryFile}：entries[] 里没有 kind='action' 的记录`] : gaps, source: memoryFile };
}
/**
 * 读 `turns/` 里的**全部**轮档（真实对话 ＋ 她主动说的话，**同一读取器、同一批文件**）。
 * `at` 取 `input.atEpochSeconds`（轮档自己的字段；缺 ⇒ `null`，不按 0 顶）。
 */
export function readAbsenceDialogues(turnsDir = ABSENCE_TURNS_DIR) {
    const files = listTurnFiles(turnsDir);
    const rows = [];
    const gaps = [];
    for (const file of files) {
        if (!existsSync(file.path)) {
            gaps.push(`轮档不见了：${file.path}`);
            continue;
        }
        const parsed = JSON.parse(readFileSync(file.path, 'utf8'));
        if (!isObj(parsed)) {
            gaps.push(`轮档不是对象：${file.path}`);
            continue;
        }
        const input = isObj(parsed['input']) ? parsed['input'] : null;
        const what = input === null ? undefined : input['what'];
        const at = input === null ? undefined : input['atEpochSeconds'];
        const who = isObj(input?.['who']) ? input?.['who'] : null;
        const speaker = who !== null && typeof who['speaker'] === 'string' ? who['speaker'] : null;
        if (typeof what !== 'string' || what.trim() === '') {
            gaps.push(`第 ${String(file.turn)} 轮没有 input.what（不补空串）`);
            continue;
        }
        rows.push({
            turn: file.turn,
            at: typeof at === 'number' && Number.isFinite(at) ? at : null,
            origin: typeof parsed['origin'] === 'string' ? parsed['origin'] : null,
            speaker,
            text: what,
        });
    }
    return { rows, gaps, source: turnsDir };
}
/**
 * **读一次痕迹**（`GET /absence/traces` 的实现体）：
 * ① 动作行（`memory.json:entries[]` 的 `kind:'action'`）＋ ② 轮档里 `origin='idle'` 的对话行
 * ⇒ 按 `(from, to]` 滤、按时刻排 ⇒ `{kind, traces}`。
 *
 * `from`／`to` 缺省 ⇒ 该侧不设界（读侧不发明时刻）；两端的**结局**只在两端都给了才算
 * （缺一端 ⇒ `normal`，读数里 `gaps` 写明「没给两端 ⇒ 判不了冬眠」）。
 */
export function readAbsenceTraces(input = {}) {
    const memoryFile = input.memoryFile ?? ABSENCE_MEMORY_FILE;
    const turnsDir = input.turnsDir ?? ABSENCE_TURNS_DIR;
    const params = input.params ?? loadLifecycleParams(input.paramsFile ?? LIFECYCLE_PARAMS_FILE);
    const thresholdDays = params.blankGapCoarsenDays;
    const actions = readAbsenceActionRows(memoryFile);
    const dialogues = readAbsenceDialogues(turnsDir);
    const from = input.from ?? null, to = input.to ?? null;
    const sources = [
        ...actions.rows,
        ...dialogues.rows.map((row) => ({ at: row.at ?? Number.NaN, kind: 'dialogue', text: row.text, origin: row.origin })),
    ];
    const assembled = absenceTracesOf({ sources, from, to });
    const gaps = [
        ...actions.gaps,
        ...dialogues.gaps,
        ...assembled.reading.dropped,
        ...(from === null || to === null ? ['没给两个端点（from／to）⇒ 判不了冬眠，按 normal 如实回'] : []),
    ];
    const kind = from === null || to === null ? 'normal' : absenceKindOf(from, to, thresholdDays);
    return {
        kind,
        traces: assembled.traces,
        from, to, thresholdDays,
        counts: { actions: assembled.reading.actions, dialogues: assembled.reading.dialogues, proactive: assembled.reading.proactive, kept: assembled.reading.kept },
        gaps,
        sources: { actions: actions.source, dialogues: dialogues.source },
    };
}
/* ────────────────────────── 四、端点缺省用到的两个事实 ────────────────────────── */
/**
 * **最后在场**（`app/runtime/cache/hibernate.json` 里既有 `lastSeenAt`；`core/hibernate.ts:readState` 读回）。
 * 缺片区／缺状态／`lastSeenAt=null` ⇒ `null`（不按 0 顶：那样会把「从没来过」算成 1970 年那次）。
 */
export function readLastSeenAt(cacheRoot = ABSENCE_CACHE_ROOT) {
    const entries = readPartition(cacheRoot, HIBERNATE_MODULE_ID);
    const latest = entries[entries.length - 1];
    if (latest === undefined)
        return null;
    const state = readState(latest.data);
    return state === null ? null : state.lastSeenAt;
}
//# sourceMappingURL=absence-wire.js.map