/**
 * core/memory/daypart-close-tidy-queue.ts —— **排队**：待整理事件／推迟片段／时段收尾入参与读数字型，
 * 以及两个整理入口共用的 `buildTidyQueue`（pending 在前、同 id 去重、跨池合并）。
 */
import { fail, isRecord, requireText, requireTime, requireSentences } from './daypart-close-tidy-guards.js';
/**
 * 〔H323〕事件句子 → 切群／整理用的句子：**原样透传 `t`**（epoch 秒），缺省时不写这个键。
 *
 * 只挑 `text`／`speaker`／`t` 三格（与 `theme-of-event.ts:EventSentence`、`topic-agent.ts:TidySentence`
 * 同形；`id` 等事件抽取侧的字段不进这一层）。改前这里只拼 `speaker`／`text`，把上游带下来的 `t`
 * 丢在事件→整理的这一步，`splitClauses` 规则②（同人时间差 > 阈值才断）因此在产品链永不触发。
 */
export function tidySentenceOf(sentence) {
    return Object.freeze({
        ...(sentence.speaker === undefined ? {} : { speaker: sentence.speaker }),
        ...(sentence.t === undefined ? {} : { t: sentence.t }),
        text: sentence.text,
    });
}
/**
 * **排队**（时段收尾整理的两个入口共用）：pending 里未整理的在前、本时段事件在后，同 id 只留一份。
 * 纯函数：只读入参、不调模型、不读时钟。
 */
export function buildTidyQueue(request) {
    if (!isRecord(request))
        fail(`buildTidyQueue 入参须为对象：${JSON.stringify(request)}`);
    const now = requireTime(request.now, 'buildTidyQueue.now');
    if (!Array.isArray(request.events))
        fail(`buildTidyQueue.events 须为数组：${JSON.stringify(request.events)}`);
    // pending：只吃未整理的；已整理（tidiedAt 非空）直接落走，不重复处理。
    const pendingIn = request.pendingFragments === undefined ? [] : request.pendingFragments;
    if (!Array.isArray(pendingIn))
        fail(`buildTidyQueue.pendingFragments 须为数组：${JSON.stringify(pendingIn)}`);
    const alreadyTidied = [];
    const pendingOpen = [];
    for (const fragment of pendingIn) {
        if (!isRecord(fragment))
            fail(`pendingFragments[] 须为对象：${JSON.stringify(fragment)}`);
        const eventId = requireText(fragment.eventId, 'pendingFragments[].eventId');
        const daypartKey = requireText(fragment.daypartKey, 'pendingFragments[].daypartKey');
        const sentences = requireSentences(fragment.sentences, 'pendingFragments[].sentences');
        const tidiedAt = fragment.tidiedAt === undefined ? null : fragment.tidiedAt;
        if (tidiedAt !== null && (typeof tidiedAt !== 'number' || !Number.isFinite(tidiedAt))) {
            fail(`pendingFragments[].tidiedAt 须为有限数或 null：${JSON.stringify(tidiedAt)}`);
        }
        const since = typeof fragment.since === 'number' && Number.isFinite(fragment.since) ? fragment.since : null;
        const lastError = typeof fragment.lastError === 'string' ? fragment.lastError : null;
        const normalized = Object.freeze({
            eventId,
            daypartKey,
            sentences,
            since: since === null ? now : since,
            tidiedAt: tidiedAt,
            lastError,
        });
        if (normalized.tidiedAt === null)
            pendingOpen.push(normalized);
        else
            alreadyTidied.push(normalized.eventId);
    }
    const eventsById = new Map();
    for (const event of request.events) {
        if (!isRecord(event))
            fail(`events[] 须为对象：${JSON.stringify(event)}`);
        const eventId = requireText(event.eventId, 'events[].eventId');
        const daypartKey = requireText(event.daypartKey, 'events[].daypartKey');
        const sentences = requireSentences(event.sentences, 'events[].sentences');
        if (eventsById.has(eventId))
            fail(`events[] 里 eventId 重复：${JSON.stringify(eventId)}`);
        eventsById.set(eventId, Object.freeze({ eventId, daypartKey, sentences }));
    }
    const pendingIds = new Set(pendingOpen.map((fragment) => fragment.eventId));
    const queue = [];
    for (const fragment of pendingOpen) {
        const fresh = eventsById.get(fragment.eventId);
        queue.push(Object.freeze({
            eventId: fragment.eventId,
            daypartKey: fresh === undefined ? fragment.daypartKey : fresh.daypartKey,
            sentences: fresh === undefined ? fragment.sentences : fresh.sentences,
            fromPending: true,
            since: typeof fragment.since === 'number' && Number.isFinite(fragment.since) ? fragment.since : now,
        }));
    }
    for (const event of eventsById.values()) {
        if (pendingIds.has(event.eventId))
            continue; // 已在 queue 里（去重；不重复整理）
        queue.push(Object.freeze({ eventId: event.eventId, daypartKey: event.daypartKey, sentences: event.sentences, fromPending: false, since: now }));
    }
    return Object.freeze({ queue: Object.freeze(queue), alreadyTidied: Object.freeze(alreadyTidied) });
}
//# sourceMappingURL=daypart-close-tidy-queue.js.map