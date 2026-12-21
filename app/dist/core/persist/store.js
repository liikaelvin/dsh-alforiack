/**
 * core/persist/store.ts —— **唯一写入口**：带写者鉴权、靶向动作、原子落盘的条目库
 *
 * ## 所有者口径（2026-12-04，逐字）
 * 「整个软件，就像是 MC。所有存档都在用一份代码……模块内部不存东西，直接落到文件，需要的时候也是读文件。」
 * 「每一份数据都不是完全自由的：是条目和结构固定但是内容自由。」
 * 「写这个操作就可以通过请求的方式，鉴权之后直接追加／编辑／删除相应的内容。」
 * 「用代码让写文件的操作没有打架的可能。」
 *
 * ## 这一件做什么
 * 一份数据文件＝一个 **store**（结构固定、条目可寻址、内容自由）。所有写都走 `submit()`：
 *
 *   { writer, at, action, entryId?, entry? }  →  鉴权 → 校验 → 读文件 → 定位 → 改 → 原子写
 *
 * - **鉴权**：`writers` 白名单。角色主模型只能写它那一份，抄写／整理／期待各写各的；
 *   写者不在白名单 ⇒ 拒绝并点名（不静默、不降级）。
 * - **时间**：`at` 必填，且**只能由调用方从请求里带进来**（触发器的 `TriggerRequest.at`／入口请求）。
 *   本件不读钟、不补默认值——没有 `at` 的写一律拒绝。
 * - **靶向**：`entryId` 定位条目（`idOf` 声明怎么取 id）；`append`／`patch`／`delete` 三个动作，
 *   不提供"整文件覆盖"这个动作。
 * - **不打架**：全部同步执行（读→改→写在同一调用里完成，没有 await 缝隙）；
 *   落盘复用 `core/cache/atomic.ts:writeJsonAtomic`（`.tmp` → `rename` → 回读逐字校验）。
 *   同一 store 的写因此**串行且原子**，不存在两份写交叉覆盖。
 *
 * ## 不做什么
 * - 不发明字段：条目的合法形状由调用方给的 `validate` 决定（结构固定那一半在各自域里定）；
 * - 不做权限之上的"业务判断"（例如主模型改不了记忆，靠的是它根本不在 memory store 的白名单里）；
 * - 不读钟、不排队跨进程（运行态只有后端一个进程在写，见 `product/desktop/launch.mjs`）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { writeJsonAtomic } from '../cache/atomic.js';
/** 写者身份（鉴权的唯一依据）。 */
export const WRITER_IDS = [
    'system', // 框架／建档准备／内部维护（不是角色，不是用户）
    'user', // 用户（只在建档期直接写）
    'model:character', // 角色主模型（经工具，先读后写；写域有限）
    'agent:scribe', // 抄写
    'agent:tidy', // 整理
    'agent:expectation', // 期待
];
/** 三个靶向动作；**没有**整文件覆盖。 */
export const WRITE_ACTIONS = ['append', 'patch', 'delete', 'upsert'];
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 读整份文档与条目数组（文件不在 ⇒ `{entries:[], doc:{}}`）。 */
function readStore(spec) {
    const key = spec.key ?? 'entries';
    if (!existsSync(spec.file))
        return { entries: [], doc: {} };
    let parsed;
    try {
        parsed = JSON.parse(readFileSync(spec.file, 'utf8').replace(/^\uFEFF/u, ''));
    }
    catch {
        throw new Error(`[store] ${spec.file} 不是合法 JSON（不覆盖、不猜）`);
    }
    if (!isRecord(parsed))
        throw new Error(`[store] ${spec.file} 不是对象`);
    const list = parsed[key];
    if (!Array.isArray(list)) {
        if (spec.missingOk === true)
            return { entries: [], doc: parsed };
        throw new Error(`[store] ${spec.file} 缺 ${key} 数组`);
    }
    return { entries: list.filter(isRecord), doc: parsed };
}
const entriesOf = (spec) => readStore(spec).entries;
const duplicateId = (list, spec, id) => list.some((entry) => spec.idOf(entry) === id);
/** 鉴权 + 时间 + 动作合法性（`submit`／`submitMany` 共用；不过 ⇒ 返回原因）。 */
function checkRequest(spec, request) {
    if (!WRITER_IDS.includes(request.writer))
        return `未知写者「${String(request.writer)}」`;
    if (!spec.writers.includes(request.writer)) {
        return `写者「${request.writer}」不在 ${spec.schema} 的白名单 [${spec.writers.join('／')}]`;
    }
    if (!Number.isInteger(request.at) || request.at <= 0) {
        return '缺合法时刻 at（要调用方从请求／触发器带进来的 epoch 秒整数，本件不读钟）';
    }
    if (!WRITE_ACTIONS.includes(request.action))
        return `未知动作「${String(request.action)}」（只收 ${WRITE_ACTIONS.join('／')}）`;
    return null;
}
/** 在内存里把一条请求应用到条目表；不过 ⇒ `after:null` 与原因（调用方整份放弃）。 */
function applyRequest(spec, before, request) {
    const list = [...before];
    if (request.action === 'append' || request.action === 'upsert') {
        const entry = request.entry;
        if (!isRecord(entry))
            return { after: null, reason: `${request.action} 要 entry（整条对象）` };
        const id = spec.idOf(entry);
        if (spec.appendNeedsId !== false && id === '')
            return { after: null, reason: '条目缺 id（靶向定位靠它）' };
        const index = id === '' ? -1 : list.findIndex((row) => spec.idOf(row) === id);
        if (request.action === 'append') {
            if (index >= 0)
                return { after: null, reason: `条目 id「${id}」已存在（append 不覆盖，要改请用 patch／upsert）` };
            const bad = spec.validate(entry);
            if (bad !== null)
                return { after: null, reason: `条目结构不合法：${bad}` };
            list.push({ ...entry });
            return { after: list, reason: null };
        }
        const merged = index >= 0 ? { ...list[index], ...entry } : { ...entry };
        const bad = spec.validate(merged);
        if (bad !== null)
            return { after: null, reason: `条目结构不合法：${bad}` };
        if (index >= 0)
            list[index] = merged;
        else
            list.push(merged);
        return { after: list, reason: null };
    }
    const id = typeof request.entryId === 'string' ? request.entryId.trim() : '';
    if (id === '')
        return { after: null, reason: `${request.action} 要 entryId（靶向哪一条）` };
    const index = list.findIndex((row) => spec.idOf(row) === id);
    if (index < 0)
        return { after: null, reason: `没有 id 为「${id}」的条目（先读再写）` };
    if (request.action === 'delete') {
        list.splice(index, 1);
        return { after: list, reason: null };
    }
    const patch = request.entry;
    if (!isRecord(patch))
        return { after: null, reason: 'patch 要 entry（补丁字段）' };
    const merged = { ...list[index], ...patch };
    const bad = spec.validate(merged);
    if (bad !== null)
        return { after: null, reason: `改完的结构不合法：${bad}` };
    list[index] = merged;
    return { after: list, reason: null };
}
/** 落盘（截断 ＋ 形状 ＋ 原子写）；回真正落下去的条目数。 */
function flush(spec, beforeDoc, after) {
    const kept = spec.maxEntries !== undefined && spec.maxEntries > 0 && after.length > spec.maxEntries
        ? after.slice(after.length - spec.maxEntries)
        : [...after];
    const key = spec.key ?? 'entries';
    const body = spec.shape !== undefined ? spec.shape(kept, beforeDoc) : { schema: spec.schema, [key]: kept };
    writeJsonAtomic(spec.file, body);
    return kept.length;
}
/**
 * **提交一条写请求**（唯一入口）。
 *
 * 顺序固定：鉴权 → 时间 → 读文件 → 按动作改 → 校验 → 原子写。
 * 任一步不过 ⇒ 返回 `ok:false` 与原因，**文件一个字节都不动**。
 */
export function submit(spec, request) {
    const base = { file: spec.file, writer: request.writer, at: request.at, action: (request.action ?? 'append') };
    const refused = checkRequest(spec, request);
    if (refused !== null)
        return { ok: false, ...base, total: 0, reason: refused };
    const { entries: before, doc: beforeDoc } = readStore(spec);
    const applied = applyRequest(spec, before, request);
    if (applied.after === null)
        return { ok: false, ...base, total: before.length, reason: applied.reason };
    const total = flush(spec, beforeDoc, applied.after);
    return { ok: true, ...base, total, reason: null };
}
/**
 * **批量提交**（同一份文件、同一次读改写）：逐个应用，任一不过 ⇒ 整份放弃、文件不动。
 *
 * 用于「初始化一次写几十条」这类场景：逐条 `submit` 会把整份文件重写几十次。
 */
export function submitMany(spec, requests) {
    const first = requests[0];
    /* 空批次＝这批没有条目要写（不报错）：照旧把现有内容落一次盘，形状与条数不变 */
    if (first === undefined) {
        const { entries: before, doc: beforeDoc } = readStore(spec);
        const total = flush(spec, beforeDoc, before);
        return { ok: true, file: spec.file, writer: 'system', at: 0, action: 'append', total, reason: null };
    }
    const base = { file: spec.file, writer: first.writer, at: first.at, action: first.action };
    for (const request of requests) {
        const refused = checkRequest(spec, request);
        if (refused !== null)
            return { ok: false, ...base, total: 0, reason: refused };
    }
    const { entries: before, doc: beforeDoc } = readStore(spec);
    let list = before;
    for (const request of requests) {
        const applied = applyRequest(spec, list, request);
        if (applied.after === null)
            return { ok: false, ...base, total: before.length, reason: applied.reason };
        list = applied.after;
    }
    const total = flush(spec, beforeDoc, list);
    return { ok: true, ...base, total, reason: null };
}
/** 只读一条：按 id 取（工具「先读后写」的读那一半）。 */
export function readOne(spec, entryId) {
    const id = entryId.trim();
    if (id === '')
        return null;
    return entriesOf(spec).find((entry) => spec.idOf(entry) === id) ?? null;
}
/** 只读全表（页面／工具读口）。 */
export function readAll(spec) {
    return entriesOf(spec);
}
/** 提交一条单例文档写请求（唯一入口；同 `submit` 的鉴权／时间／原子写）。 */
export function writeDocument(spec, request) {
    const base = { file: spec.file, writer: request.writer, at: request.at, action: 'patch' };
    const refuse = (reason) => ({ ok: false, ...base, total: 0, reason });
    if (!WRITER_IDS.includes(request.writer))
        return refuse(`未知写者「${String(request.writer)}」`);
    if (!spec.writers.includes(request.writer)) {
        return refuse(`写者「${request.writer}」不在 ${spec.schema} 的白名单 [${spec.writers.join('／')}]`);
    }
    if (!Number.isInteger(request.at) || request.at <= 0) {
        return refuse('缺合法时刻 at（要调用方从请求／触发器带进来的 epoch 秒整数，本件不读钟）');
    }
    if (request.action !== 'patch' && request.action !== 'replace')
        return refuse('单例文档只收 patch／replace');
    const replacers = spec.replaceWriters ?? ['system'];
    if (request.action === 'replace' && !replacers.includes(request.writer)) {
        return refuse(`整份替换只允许 [${replacers.join('／')}]；「${request.writer}」请用 patch`);
    }
    if (!isRecord(request.doc))
        return refuse(`${request.action} 要 doc（对象）`);
    let before = {};
    if (existsSync(spec.file)) {
        try {
            const parsed = JSON.parse(readFileSync(spec.file, 'utf8').replace(/^\uFEFF/u, ''));
            if (isRecord(parsed))
                before = parsed;
        }
        catch {
            throw new Error(`[store] ${spec.file} 不是合法 JSON（不覆盖、不猜）`);
        }
    }
    const stamped = spec.stampSchema === false ? {} : { schema: spec.schema };
    const after = request.action === 'replace'
        ? { ...request.doc, ...stamped }
        : { ...before, ...request.doc, ...stamped };
    const bad = spec.validate(after);
    if (bad !== null)
        return refuse(`文档结构不合法：${bad}`);
    writeJsonAtomic(spec.file, after);
    return { ok: true, ...base, total: 1, reason: null };
}
/** 只读一份单例文档（不存在 ⇒ `null`）。 */
export function readDocument(spec) {
    if (!existsSync(spec.file))
        return null;
    try {
        const parsed = JSON.parse(readFileSync(spec.file, 'utf8').replace(/^\uFEFF/u, ''));
        return isRecord(parsed) ? parsed : null;
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=store.js.map