/**
 * core/memory/topic-agent-line-parse.ts —— 解析：v9 一行 JSON 的解析与动作／字段同义词归一（含停止产出的读数常量）。
 */
import { isRecord, trimmedOrNull } from './topic-agent-shared.js';
import { TOPIC_VIRTUAL_WORDS } from './topic-agent-line.js';
/** 模型可以产出的动作（① 只认这三个）。 */
export const TOPIC_PRODUCIBLE_ACTIONS = Object.freeze(['merge', 'new', 'drop']);
export function parseTopicReply(raw) {
    if (typeof raw !== 'string')
        return { ok: false, why: `回复不是字符串：${JSON.stringify(raw)}` };
    const text = raw.trim();
    if (text === '')
        return { ok: false, why: '空回复' };
    if (text.includes('\n'))
        return { ok: false, why: `不是一行（${String(text.split('\n').length)} 行）` };
    let value;
    try {
        value = JSON.parse(text);
    }
    catch (error) {
        return { ok: false, why: `JSON 坏：${error instanceof Error ? error.message : String(error)}` };
    }
    if (!isRecord(value))
        return { ok: false, why: `JSON 不是对象：${text.slice(0, 80)}` };
    return { ok: true, raw: value };
}
/** ① 认的动作集＝三个（`branch`／`join` 停止产出，见 `TopicAction` 注释）。 */
export const ACTIONS = TOPIC_PRODUCIBLE_ACTIONS;
/** 停止产出的动作（① 拦下时用这段原文说明：字段保留、停止产出）。 */
export const TOPIC_RETIRED_ACTIONS = Object.freeze(['branch', 'join']);
export const TOPIC_RETIRED_ACTION_NOTE = '分岔／合并已停止产出（branchFrom／mergeFrom 字段保留在 schema 里，模型不再产出）';
/**
 * 入参边界的同义词归一：提示词让模型用中文三选一（接已有／开新线／不落线）与 `lineId`／`lineName`／
 * ` renamedTo` 三个字段名；内部口径（`TopicAction`／`topicId`／…）不变。旧调用方与旧自检的英文口径、
 * 旧中文名（落线／开线）照收；岔口／并线只保留英文别名用于给出「已停止产出」的明确读数。
 */
const ACTION_ALIASES = Object.freeze({
    merge: 'merge',
    new: 'new',
    drop: 'drop',
    branch: 'branch',
    join: 'join',
    '岔口': 'branch',
    '并线': 'join',
    '分岔': 'branch',
    '合并': 'join',
    '接已有': 'merge',
    '落线': 'merge',
    '开新线': 'new',
    '开线': 'new',
    '不落线': 'drop',
});
const FIELD_ALIASES = Object.freeze({
    lineId: 'topicId',
    lineName: 'topicName',
    renamedTo: 'renameTo',
    renamedWhy: 'renameWhy',
    // 〔H291〕承接位置的同义写法（宽容收，规范键只有一个）：afterEventId。
    afterEvent: 'afterEventId',
    afterEntryId: 'afterEventId',
    'after': 'afterEventId',
});
/** 指针归一：接受 {lineId, afterEntryId}，也接受 {line, after}／{lineId, after} 这类同义写法（都归一成规范键）。 */
export function normalizeRef(raw) {
    if (!isRecord(raw))
        return null;
    const lineId = trimmedOrNull(raw.lineId ?? raw.line ?? raw.topicId);
    const afterEntryId = trimmedOrNull(raw.afterEntryId ?? raw.after ?? raw.entryId ?? raw.eventId);
    if (lineId === null || afterEntryId === null)
        return null;
    return Object.freeze({ lineId, afterEntryId });
}
export function normalizeCandidate(candidate) {
    const out = { ...candidate };
    for (const [alias, canonical] of Object.entries(FIELD_ALIASES)) {
        if (out[canonical] === undefined && out[alias] !== undefined)
            out[canonical] = out[alias];
    }
    // 〔H291〕动作键：v8 正文用 `choice`，旧口径用 `action`；两个键都收，归一成内部 `action`。
    if (out.action === undefined && out.choice !== undefined)
        out.action = out.choice;
    const rawAction = typeof out.action === 'string' ? out.action.trim() : '';
    const mapped = ACTION_ALIASES[rawAction];
    if (mapped !== undefined)
        out.action = mapped;
    // 〔H286〕岔口：接受嵌套 branchFrom，也接受「lineId ＋ afterEntryId」平铺写法（两者只差一层壳）。
    if (out.branchFrom === undefined) {
        const flat = normalizeRef({ lineId: out.lineId, afterEntryId: out.afterEntryId });
        if (flat !== null)
            out.branchFrom = flat;
    }
    // 〔H286〕并线：mergeFrom 归一成规范键数组（≥2 条才留；不足交给 ② 拦）。
    if (Array.isArray(out.mergeFrom)) {
        const refs = out.mergeFrom.map((raw) => normalizeRef(raw)).filter((ref) => ref !== null);
        out.mergeFrom = refs;
    }
    return out;
}
export function normalizeRefs(value) {
    if (!Array.isArray(value))
        return null;
    const refs = value.map((raw) => normalizeRef(raw)).filter((ref) => ref !== null);
    return refs.length === value.length && refs.length > 0 ? Object.freeze(refs) : null;
}
export function isVirtualWord(name) {
    return TOPIC_VIRTUAL_WORDS.includes(name);
}
//# sourceMappingURL=topic-agent-line-parse.js.map