/**
 * core/memory/topic-agent-tidy-parse.ts —— 解析：v19 宽容解析（原样／围栏／嵌入／多行／最小修复）与桩／面 id 归一。
 */
import { fail, isRecord } from './topic-agent-shared.js';
// ─────────────────────────────────────────────────────────────────────────────
// 〔H303〕③ 宽容解析（⑨）：原样／围栏／嵌入／多行／最小修复／多对象取最后一个
// ─────────────────────────────────────────────────────────────────────────────
/** 解析模式（读数挂载点；`unparsable` 计入 ⑨ 不过）。 */
export const TIDY_PARSE_MODES = Object.freeze(['raw', 'fenced', 'embedded', 'multiline', 'repaired', 'unparsable']);
/** 最小修复步骤（只按序尝试，能进一步就进一步；每步都会被重新解析）。 */
const TIDY_REPAIRS = Object.freeze([
    ['trailing-comma', (text) => text.replace(/,\s*([}\]])/gu, '$1')],
    ['single-quote', (text) => text.replace(/'((?:[^'\\]|\\.)*)'/gu, (_all, inner) => `"${inner.replace(/"/gu, '\\"')}"`)],
    ['curly-quote', (text) => text.replace(/[“”]/gu, '"').replace(/[‘’]/gu, '"')],
    ['curly-colon', (text) => text.replace(/(["”’])\s*：/gu, '$1:').replace(/：\s*(["“”‘’])/gu, ':"')],
    ['curly-comma', (text) => text.replace(/(["”’\]}])\s*，\s*(?=["“”‘’{[])/gu, '$1,')],
]);
function tryJsonParse(text) {
    try {
        return { ok: true, value: JSON.parse(text) };
    }
    catch (error) {
        return { ok: false, why: error instanceof Error ? error.message : String(error) };
    }
}
const hasSummariesKey = (value) => isRecord(value) && Object.prototype.hasOwnProperty.call(value, 'summaries');
/** 平衡括号扫描：按出现顺序返回所有能解析成对象的 `{…}` 子串（多对象调用方取最后一个）。 */
export function tidyJsonObjectsIn(text) {
    const found = [];
    for (let start = 0; start < text.length; start += 1) {
        if (text[start] !== '{')
            continue;
        let depth = 0;
        let inString = false;
        let escaped = false;
        for (let i = start; i < text.length; i += 1) {
            const ch = text[i];
            if (inString) {
                if (escaped)
                    escaped = false;
                else if (ch === '\\')
                    escaped = true;
                else if (ch === '"')
                    inString = false;
                continue;
            }
            if (ch === '"') {
                inString = true;
                continue;
            }
            if (ch === '{')
                depth += 1;
            else if (ch === '}') {
                depth -= 1;
                if (depth === 0) {
                    const parsed = tryJsonParse(text.slice(start, i + 1));
                    if (parsed.ok)
                        found.push(parsed.value);
                    start = i;
                    break;
                }
            }
        }
    }
    return found;
}
function tidyFencedBodies(text) {
    const bodies = [];
    const re = /```[a-zA-Z]*\s*\n([\s\S]*?)```/gu;
    let match;
    while ((match = re.exec(text)) !== null)
        bodies.push(match[1]);
    return bodies;
}
function tidyAttemptParse(text) {
    const direct = tryJsonParse(text.trim());
    if (direct.ok && hasSummariesKey(direct.value)) {
        return { ok: true, value: direct.value, mode: text.includes('\n') ? 'multiline' : 'raw', via: 'whole' };
    }
    for (const body of tidyFencedBodies(text)) {
        const fenced = tryJsonParse(body.trim());
        if (fenced.ok && hasSummariesKey(fenced.value))
            return { ok: true, value: fenced.value, mode: 'fenced', via: 'fenced' };
        const inner = tidyJsonObjectsIn(body).filter(hasSummariesKey);
        if (inner.length > 0) {
            return { ok: true, value: inner[inner.length - 1], mode: 'embedded', via: 'fenced' };
        }
    }
    const embedded = tidyJsonObjectsIn(text).filter(hasSummariesKey);
    if (embedded.length > 0) {
        return { ok: true, value: embedded[embedded.length - 1], mode: 'embedded', via: 'embedded' };
    }
    return { ok: false, why: direct.ok ? '解析出的对象里没有 summaries 键' : direct.why };
}
/**
 * 宽容解析：先按原样／围栏／嵌入找带 `summaries` 的对象；找不到再按序做最小修复重试。
 * 多对象时取**最后一个**带 `summaries` 的；全失败 ⇒ `parseMode:'unparsable'`（调用方记 ⑨ 不过）。
 */
export function parseTidyReply(raw) {
    if (typeof raw !== 'string')
        fail(`parseTidyReply.raw 须为字符串：${JSON.stringify(raw)}`);
    const first = tidyAttemptParse(raw);
    if (first.ok) {
        return Object.freeze({ ok: true, parseMode: first.mode, via: first.via, repairs: Object.freeze([]), value: first.value, why: null });
    }
    let current = raw;
    const applied = [];
    for (const [name, apply] of TIDY_REPAIRS) {
        const next = apply(current);
        if (next === current)
            continue;
        applied.push(name);
        current = next;
        const again = tidyAttemptParse(current);
        if (again.ok) {
            return Object.freeze({
                ok: true,
                parseMode: 'repaired',
                via: again.via,
                repairs: Object.freeze([...applied]),
                value: again.value,
                why: null,
            });
        }
    }
    return Object.freeze({
        ok: false,
        parseMode: 'unparsable',
        via: null,
        repairs: Object.freeze([...applied]),
        value: null,
        why: first.why,
    });
}
/** 桩 id 归一（`f1-p1` 也收；认不出回 null）。 */
export function normalizeTidyPegId(value) {
    const raw = typeof value === 'string' ? value.trim().toUpperCase() : '';
    return /^F\d{2}-P\d$/u.test(raw) ? raw : null;
}
/** 面 id 归一（`f1` 不收；必须是两位）。 */
export function normalizeTidyFaceId(value) {
    const raw = typeof value === 'string' ? value.trim().toUpperCase() : '';
    return /^F\d{2}$/u.test(raw) ? raw : null;
}
//# sourceMappingURL=topic-agent-tidy-parse.js.map