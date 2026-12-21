/**
 * core/memory/topic-agent-line-merge.ts —— 归并 loop：v9 逐段调云端 → 校验 → 重试（≤2 次）→ 落库／pending。
 */
import { fail, isRecord } from './topic-agent-shared.js';
import { TOPIC_AGENT_MAX_ATTEMPTS, TOPIC_AGENT_MAX_TOKENS, TOPIC_AGENT_PROMPT_VERSION, TOPIC_AGENT_TEMPERATURE, TOPIC_AGENT_THINKING, TOPIC_LINE_ID_PREFIX, topicContextOf, topicLibraryOf, } from './topic-agent-line.js';
import { normalizeRef, normalizeRefs, parseTopicReply } from './topic-agent-line-parse.js';
import { validateTopicAction } from './topic-agent-line-validate.js';
import { buildTopicPrompt } from './topic-agent-line-prompt.js';
import { applyTopicAction } from './topic-agent-line-apply.js';
function requireAskModel(value) {
    if (typeof value !== 'function')
        fail(`缺注入 askModel（模型调用由调用方注入；本件不自造规则版顶替）：${JSON.stringify(value)}`);
    return value;
}
function requirePosTable(value) {
    if (value === null || typeof value !== 'object' || typeof value.get !== 'function' || typeof value.keys !== 'function') {
        fail(`缺注入 posOf（事实校验的词性表，由调用方注入）：${JSON.stringify(value)}`);
    }
    return value;
}
function normalizeLines(input, now) {
    if (input === undefined)
        return Object.freeze([]);
    if (!Array.isArray(input))
        fail(`mergeTopicLines.lines 须为数组：${JSON.stringify(input)}`);
    const normalized = input.map((line) => {
        if (!isRecord(line))
            fail(`lines[] 须为对象：${JSON.stringify(line)}`);
        if (typeof line.id !== 'string' || !line.id.startsWith(TOPIC_LINE_ID_PREFIX)) {
            fail(`lines[].id 须以 ${TOPIC_LINE_ID_PREFIX} 开头：${JSON.stringify(line.id)}`);
        }
        if (typeof line.name !== 'string' || line.name === '')
            fail(`lines[].name 须为非空串：${JSON.stringify(line.name)}`);
        const entries = Array.isArray(line.entries) ? line.entries : [];
        for (const [index, entry] of entries.entries()) {
            if (!isRecord(entry))
                fail(`lines[].entries[${String(index)}] 须为对象：${JSON.stringify(entry)}`);
            if (typeof entry.eventId !== 'string' || entry.eventId === '') {
                fail(`lines[].entries[${String(index)}].eventId 须为非空串：${JSON.stringify(entry.eventId)}`);
            }
            if (typeof entry.summary !== 'string' || entry.summary === '') {
                fail(`lines[].entries[${String(index)}].summary 须为非空串：${JSON.stringify(entry.summary)}`);
            }
            if (typeof entry.at !== 'number' || !Number.isFinite(entry.at)) {
                fail(`lines[].entries[${String(index)}].at 须为有限数：${JSON.stringify(entry.at)}`);
            }
        }
        const history = Array.isArray(line.nameHistory) ? line.nameHistory : [];
        const branchFrom = line.branchFrom === undefined ? null : normalizeRef(line.branchFrom);
        if (line.branchFrom !== undefined && branchFrom === null) {
            fail(`lines[].branchFrom 须为 {lineId, afterEntryId}：${JSON.stringify(line.branchFrom)}`);
        }
        const mergeFrom = line.mergeFrom === undefined
            ? null
            : (Array.isArray(line.mergeFrom) ? normalizeRefs(line.mergeFrom) : null);
        if (line.mergeFrom !== undefined && (mergeFrom === null || mergeFrom.length < 2)) {
            fail(`lines[].mergeFrom 须为 ≥2 个 {lineId, afterEntryId}：${JSON.stringify(line.mergeFrom)}`);
        }
        return Object.freeze({
            id: line.id,
            name: line.name,
            nameHistory: Object.freeze([...history]),
            entries: Object.freeze([...entries]),
            firstAt: typeof line.firstAt === 'number' ? line.firstAt : now,
            lastAt: typeof line.lastAt === 'number' ? line.lastAt : now,
            hits: typeof line.hits === 'number' ? line.hits : entries.length,
            ...(branchFrom !== null ? { branchFrom } : {}),
            ...(mergeFrom !== null ? { mergeFrom } : {}),
        });
    });
    // 〔H286〕指针必须指向真实存在的线与段：入参里带悬空指针 ⇒ 直接抛（不把坏链带进遍历）。
    for (const line of normalized) {
        const refs = line.branchFrom !== undefined
            ? [line.branchFrom]
            : (line.mergeFrom ?? []);
        if (line.mergeFrom !== undefined && new Set(refs.map((ref) => ref.lineId)).size !== refs.length) {
            fail(`lines[].mergeFrom 重复给了同一条线（汇合须两条不同的线）：${JSON.stringify(line.mergeFrom)}`);
        }
        for (const ref of refs) {
            const target = normalized.find((candidate) => candidate.id === ref.lineId);
            if (target === undefined)
                fail(`lines[].指针指向不存在的线：${JSON.stringify(ref)}`);
            if (!target.entries.some((entry) => entry.eventId === ref.afterEntryId)) {
                fail(`lines[].指针指向 ${ref.lineId} 上不存在的段：${JSON.stringify(ref)}`);
            }
        }
    }
    return Object.freeze(normalized);
}
/** 段输入校验（同一 eventId 只收一次；句子形状与时段键照原判据）。 */
function segmentInputOf(state, segment) {
    const seen = state.seen;
    const now = state.now;
    if (!isRecord(segment))
        fail(`segments[] 须为对象：${JSON.stringify(segment)}`);
    const eventId = typeof segment.eventId === 'string' && segment.eventId !== ''
        ? segment.eventId
        : fail(`segments[].eventId 须为非空串：${JSON.stringify(segment.eventId)}`);
    if (seen.has(eventId))
        fail(`segments[] 里 eventId 重复：${JSON.stringify(eventId)}`);
    seen.add(eventId);
    const daypartKey = typeof segment.daypartKey === 'string' && segment.daypartKey !== ''
        ? segment.daypartKey
        : fail(`segments[].daypartKey 须为非空串：${JSON.stringify(segment.daypartKey)}`);
    if (!Array.isArray(segment.sentences))
        fail(`segments[].sentences 须为数组：${JSON.stringify(segment.sentences)}`);
    const sentences = segment.sentences;
    for (const [index, sentence] of sentences.entries()) {
        if (!isRecord(sentence) || typeof sentence.text !== 'string' || sentence.text === '') {
            fail(`segments[].sentences[${String(index)}].text 须为非空串：${JSON.stringify(sentence)}`);
        }
    }
    const at = typeof segment.at === 'number' && Number.isFinite(segment.at) ? segment.at : now;
    const context = topicContextOf({ sentences });
    const texts = sentences.map((sentence) => sentence.text);
    return {
        eventId,
        daypartKey,
        at,
        context,
        sentences,
        texts,
        askModel: state.askModel,
        posOf: state.posOf,
        previousErrors: Object.freeze([]),
        attemptReadings: [],
    };
}
/** 已在线上的段：不重复归并（幂等），只回一条 `alreadyMerged` 读数。 */
function alreadyMergedReadingOf(input, existing) {
    const { eventId, daypartKey, at, context } = input;
    return Object.freeze({
        eventId,
        daypartKey,
        at,
        status: 'alreadyMerged',
        lineId: existing.id,
        lineName: existing.name,
        renamedFrom: null,
        renamedTo: null,
        summary: null,
        why: null,
        afterEventId: null,
        truncated: context.truncated,
        sentenceCount: context.sentenceCount,
        attempts: Object.freeze([]),
        lastError: null,
    });
}
async function mergeAskOnce(lines, input, attempt) {
    const prompt = buildTopicPrompt(input.eventId, input.context, topicLibraryOf(lines), input.previousErrors, input.daypartKey);
    let rawReply = null;
    let parseError = null;
    let validation = null;
    let previousErrors = input.previousErrors;
    try {
        const reply = await input.askModel(Object.freeze({
            eventId: input.eventId,
            prompt,
            promptVersion: TOPIC_AGENT_PROMPT_VERSION,
            thinking: TOPIC_AGENT_THINKING,
            maxTokens: TOPIC_AGENT_MAX_TOKENS,
            temperature: TOPIC_AGENT_TEMPERATURE,
            attempt,
        }));
        rawReply = typeof reply === 'string' ? reply : String(reply);
        const parsed = parseTopicReply(rawReply);
        if (!parsed.ok) {
            parseError = parsed.why;
            previousErrors = Object.freeze([parsed.why]);
        }
        else {
            validation = validateTopicAction(parsed.raw, lines, input.texts, input.posOf);
            previousErrors = validation.errors;
        }
    }
    catch (error) {
        parseError = `调用失败：${error instanceof Error ? error.message : String(error)}`;
        previousErrors = Object.freeze([parseError]);
    }
    return { prompt, rawReply, parseError, validation, previousErrors };
}
/** 校验通过：落库并记段读数（返回是否已定稿）。 */
function applyMergedOutcome(state, input, action) {
    const applied = applyTopicAction(state.lines, { eventId: input.eventId }, action, input.at);
    state.lines = applied.lines;
    const status = action.action === 'merge'
        ? 'merged'
        : action.action === 'new'
            ? 'created'
            : 'dropped';
    const reading = Object.freeze({
        eventId: input.eventId,
        daypartKey: input.daypartKey,
        at: input.at,
        status,
        lineId: applied.reading.lineId,
        lineName: applied.reading.lineName,
        renamedFrom: applied.reading.renamedFrom,
        renamedTo: applied.reading.renamedTo,
        summary: action.summary === '' ? null : action.summary,
        why: action.why,
        afterEventId: applied.reading.afterEventId,
        truncated: input.context.truncated,
        sentenceCount: input.context.sentenceCount,
        attempts: Object.freeze([...input.attemptReadings]),
        lastError: null,
    });
    state.readings.push(reading);
    if (status === 'dropped')
        state.dropped.push(reading);
    return true;
}
/** 一次尝试：跑模型口径 → 记尝试读数 → 通过则落库；返回是否已定稿。 */
async function mergeAttemptOnce(state, input, attempt) {
    state.attemptsTotal += 1;
    if (attempt > 1)
        state.retried += 1;
    const outcome = await mergeAskOnce(state.lines, input, attempt);
    input.previousErrors = outcome.previousErrors;
    const errors = outcome.validation === null ? Object.freeze(outcome.parseError === null ? [] : [outcome.parseError]) : outcome.validation.errors;
    input.attemptReadings.push(Object.freeze({ attempt, prompt: outcome.prompt, rawReply: outcome.rawReply, parseError: outcome.parseError, validation: outcome.validation, errors }));
    if (outcome.validation === null || !outcome.validation.ok || outcome.validation.action === null)
        return false;
    return applyMergedOutcome(state, input, outcome.validation.action);
}
/** 重试用尽：进 `pending`（原文保留等下一次）＋一条 pending 读数。 */
function pendingOutcomeOf(state, input) {
    const { eventId, daypartKey, at, context, sentences } = input;
    const pending = state.pending;
    const readings = state.readings;
    const previousErrors = input.previousErrors;
    const attemptReadings = input.attemptReadings;
    const lastError = previousErrors.length > 0 ? previousErrors.join('；') : '云端未给出可用回复';
    pending.push(Object.freeze({
        eventId,
        daypartKey,
        sentences: Object.freeze([...sentences]),
        since: at,
        lastError,
    }));
    readings.push(Object.freeze({
        eventId,
        daypartKey,
        at,
        status: 'pending',
        lineId: null,
        lineName: null,
        renamedFrom: null,
        renamedTo: null,
        summary: null,
        why: null,
        afterEventId: null,
        truncated: context.truncated,
        sentenceCount: context.sentenceCount,
        attempts: Object.freeze([...attemptReadings]),
        lastError,
    }));
}
/** 逐段归并（校验失败抛；单段失败进 pending，不打断后续段）。 */
async function mergeOneSegment(state, segment) {
    const input = segmentInputOf(state, segment);
    const existing = state.lines.find((line) => line.entries.some((entry) => entry.eventId === input.eventId));
    if (existing !== undefined) {
        state.readings.push(alreadyMergedReadingOf(input, existing));
        return;
    }
    let settled = false;
    for (let attempt = 1; attempt <= TOPIC_AGENT_MAX_ATTEMPTS && !settled; attempt += 1) {
        settled = await mergeAttemptOnce(state, input, attempt);
    }
    if (!settled)
        pendingOutcomeOf(state, input);
}
/**
 * **归并 loop**：逐段取料 → 调云端 → 校验 → 通过落库；不通过带具体错误重下（≤2 次）→ 仍失败进 `pending`。
 * @deprecated〔H303〕v9 链已从产品路径摘掉（改用文件末尾的 v19 整理链 `tidySegment`）；保留本件只为回退，产品不再调用。
 *
 * 一次调用只处理 1 个对话段；模型只读「当前话题库」，所以先后顺序会影响结果（这是线的本质，不做全局重排）。
 */
export async function mergeTopicLines(request) {
    if (!isRecord(request))
        fail(`mergeTopicLines 入参须为对象：${JSON.stringify(request)}`);
    const now = request.now;
    if (typeof now !== 'number' || !Number.isFinite(now))
        fail(`mergeTopicLines.now 须为有限数：${JSON.stringify(now)}`);
    const askModel = requireAskModel(request.askModel);
    const posOf = requirePosTable(request.posOf);
    if (!Array.isArray(request.segments))
        fail(`mergeTopicLines.segments 须为数组：${JSON.stringify(request.segments)}`);
    const state = {
        lines: normalizeLines(request.lines, now),
        readings: [],
        pending: [],
        dropped: [],
        seen: new Set(),
        retried: 0,
        attemptsTotal: 0,
        now,
        askModel,
        posOf,
    };
    for (const segment of request.segments)
        await mergeOneSegment(state, segment);
    const count = (status) => state.readings.filter((reading) => reading.status === status).length;
    return Object.freeze({
        lines: state.lines,
        readings: Object.freeze(state.readings),
        pending: Object.freeze(state.pending),
        dropped: Object.freeze(state.dropped),
        counts: Object.freeze({
            merged: count('merged'),
            created: count('created'),
            branched: count('branched'),
            joined: count('joined'),
            dropped: count('dropped'),
            pending: count('pending'),
            alreadyMerged: count('alreadyMerged'),
            retried: state.retried,
            attempts: state.attemptsTotal,
        }),
    });
}
//# sourceMappingURL=topic-agent-line-merge.js.map