/**
 * core/memory/topic-agent-line-apply.ts —— 落库：v9 五选一各一条路径（只追加不回改历史；岔口／并线只给新线加指针）。
 */
import { fail } from './topic-agent-shared.js';
import { TOPIC_LINE_ID_PREFIX } from './topic-agent-line.js';
import { TOPIC_RETIRED_ACTION_NOTE, } from './topic-agent-line-parse.js';
// ─────────────────────────────────────────────────────────────────────────────
// ④ 落库：五选一各一条路径（只追加不回改历史；岔口／并线只给新线加指针）
// ─────────────────────────────────────────────────────────────────────────────
/** 下一次新建线的序号（`ts:` 最大值 +1；不复用空号）。 */
export function nextTopicLineSeq(lines) {
    let max = 0;
    for (const line of lines) {
        const match = /^ts:(\d+)$/.exec(line.id);
        if (match !== null)
            max = Math.max(max, Number(match[1]));
    }
    return max + 1;
}
/** 不落线：不动线，只回读数。 */
function applyDropOf(lines) {
    return Object.freeze({
        lines: Object.freeze([...lines]),
        reading: Object.freeze({
            action: 'drop',
            lineId: null,
            lineName: null,
            renamedFrom: null,
            renamedTo: null,
            entries: 0,
            hits: 0,
            branchFrom: null,
            mergeFrom: null,
            afterEventId: null,
        }),
    });
}
/** 开新线：建 `ts:` 线并把本段作为唯一 entry。 */
function applyNewOf(lines, action, entry, at) {
    if (action.topicName === null)
        fail(`new 缺 topicName（校验应已拦下）：${JSON.stringify(action)}`);
    const id = `${TOPIC_LINE_ID_PREFIX}${String(nextTopicLineSeq(lines))}`;
    const line = Object.freeze({
        id,
        name: action.topicName,
        nameHistory: Object.freeze([]),
        entries: Object.freeze([entry]),
        firstAt: at,
        lastAt: at,
        hits: 1,
    });
    return Object.freeze({
        lines: Object.freeze([...lines, line]),
        reading: Object.freeze({
            action: 'new',
            lineId: id,
            lineName: line.name,
            renamedFrom: null,
            renamedTo: null,
            entries: 1,
            hits: 1,
            branchFrom: null,
            mergeFrom: null,
            afterEventId: null,
        }),
    });
}
/** 接已有：追加 entry，可选改名（改名记 nameHistory，旧名不丢）。 */
function applyMergeOf(lines, action, entry, at) {
    if (action.topicId === null)
        fail(`merge 缺 topicId（校验应已拦下）：${JSON.stringify(action)}`);
    const index = lines.findIndex((line) => line.id === action.topicId);
    if (index < 0)
        fail(`merge 的 topicId 不在话题库（校验应已拦下）：${JSON.stringify(action.topicId)}`);
    const line = lines[index];
    const renamed = action.renameTo !== null;
    const nextLine = Object.freeze({
        id: line.id,
        name: renamed ? action.renameTo : line.name,
        nameHistory: renamed
            ? Object.freeze([...line.nameHistory, Object.freeze({
                    from: line.name,
                    to: action.renameTo,
                    at,
                    why: action.renameWhy ?? '',
                })])
            : line.nameHistory,
        entries: Object.freeze([...line.entries, entry]),
        firstAt: Math.min(line.firstAt, at),
        lastAt: Math.max(line.lastAt, at),
        hits: line.hits + 1,
    });
    const next = [...lines];
    next[index] = nextLine;
    return Object.freeze({
        lines: Object.freeze(next),
        reading: Object.freeze({
            action: 'merge',
            lineId: line.id,
            lineName: nextLine.name,
            renamedFrom: renamed ? line.name : null,
            renamedTo: renamed ? nextLine.name : null,
            entries: nextLine.entries.length,
            hits: nextLine.hits,
            branchFrom: null,
            mergeFrom: null,
            afterEventId: action.afterEventId,
        }),
    });
}
/**
 * **落库**：merge（追加 entry，可选改名；记 `afterEventId` 作读数）／new（建 `ts:` 线）／drop（不动线，记 why）。
 * @deprecated〔H303〕v9 链已从产品路径摘掉（改用文件末尾的 v19 整理链 `tidySegment`）；保留本件只为回退，产品不再调用。
 *
 * 〔H291〕branch／join 停止产出 ⇒ 本函数不再有这两条落库路径：旧数据里带指针的线仍可被 `traceLine` 读，
 * 新线只会走 merge／new／drop 三条；手搓一个 branch／join 进来直接抛（不静默落到别的路径上）。
 * 不做字面相似度、不回改历史 entry、不改写 nameHistory、不动旧线的指针。
 */
export function applyTopicAction(lines, segment, action, at) {
    if (!Array.isArray(lines))
        fail(`applyTopicAction.lines 须为数组：${JSON.stringify(lines)}`);
    if (typeof at !== 'number' || !Number.isFinite(at))
        fail(`applyTopicAction.at 须为有限数：${JSON.stringify(at)}`);
    const eventId = typeof segment.eventId === 'string' && segment.eventId !== '' ? segment.eventId : fail(`applyTopicAction.segment.eventId 须为非空串`);
    const entry = Object.freeze({ eventId, summary: action.summary, at });
    if (action.action === 'branch' || action.action === 'join') {
        fail(`applyTopicAction 不再落 branch／join：${TOPIC_RETIRED_ACTION_NOTE}（收到 ${JSON.stringify(action.action)}）`);
    }
    if (action.action === 'drop')
        return applyDropOf(lines);
    if (action.action === 'new')
        return applyNewOf(lines, action, entry, at);
    return applyMergeOf(lines, action, entry, at);
}
//# sourceMappingURL=topic-agent-line-apply.js.map