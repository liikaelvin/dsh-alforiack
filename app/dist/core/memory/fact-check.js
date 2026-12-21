/**
 * core/memory/fact-check.ts —— 〔H284·fc → H306 收紧〕**事实性校验**（只查事实；语义生长一律放行）
 *
 * ## 口径（所有者裁定，逐字）
 * 「这个程度的校验不该存在。事实性的校验没问题，但是语义生长是正常的。」
 *
 * 由此取代旧的「逐内容词二元组重叠 ≥0.5」判据（`theme-of-event.ts:checkThemeFaithfulness`／
 * `topic-agent.ts:checkSummaryFaithfulness` 均已标 `deprecated`，保留便于对照，**不再参与判定**）。
 *
 * ## H306 收紧（原判据成了落桩抖动的唯一新来源：H305 三跑 6 条摘要被 ⑧ 拦下）
 * 只查**三类**，且每类都写明边界；**宾语退出硬校验**；判不了 ⇒ 放行并记 `undetermined`。
 * ```
 * ① 数字   摘要里的数（阿拉伯／中文数词）⇒ 原文必须有同一个数值（四十＝40；四十≠三十）
 *          边界：序数（第一天／第三句）、量词搭配的泛指（一会儿／几句／一声／两句）**不进**这一判；
 * ② 时间   (a) 同义时间词组：摘要里的形 ⇒ 原文须出现同组任一等价形（去年≡上一年）；
 *          (b) 时长偏移短语（三个月后／两天前）：按 (数值, 单位) 对账——原文同数值同单位方向相反 ⇒ 拦；
 *              原文查不到同时长短语 ⇒ 判不了，放行；
 *          边界：抽象时间（那时候／后来／当时）**不进**这一判（数据件 `abstractTimeWords` 登记）；
 * ③ 专名   只有词性表标 nr／ns／nz **且长度 ≥2** 才算专名，须逐字出现在原文；
 *          代词（他／她／它／我们）与泛称不算；词性表误标（天亮／安抚／忆／开口）走豁免 ⇒ 放行。
 * ```
 * 宾语（旧 ③「动词＋宾语」）只作**读得通**提示：一律进 `undetermined`，**永不进 `offenders`**
 *（旧做法把「他说会发消息」对原文「我四十天里会发的」判成编造，是 H305 抖动的主要来源）。
 *
 * ## 数据源
 * - **词性表**：调用方注入 `ReadonlyMap<string,string>`（＝`topicPosOf`＝`token-dictionary.ts:posByForm`）；
 * - **同义时间词组／数词归一表／泛指量词／序数前缀／抽象时间词／计量单位／专名豁免**：
 *   `app/data/fact-check.json`（本件只读，不放代码里）。
 *
 * ## 纪律
 * - 纯函数：不读时钟／环境／随机，不发请求；入参不动，返回冻结新对象；
 * - **不兜底**：`summary` 非串、`texts` 非字符串数组、`posOf` 不是词性表 ⇒ 抛并点名；
 * - 词性表缺词、宾语切不出、数值解析不出 ⇒ 记 `undetermined` 并**放行**（不拿「猜」当判据）。
 */
import { readFileSync } from 'node:fs';
import { bigramsOf, normalizeForCompare } from './theme-of-event.js';
function fail(message) {
    throw new Error(`[memory] ${message}`);
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 数据件路径（相对 cwd；与 `core/memory/growth.ts` 同口径）。 */
export const FACT_CHECK_DATA_FILE = 'app/data/fact-check.json';
let cached = null;
let cachedFile = null;
function stringListOf(root, key, file) {
    const raw = root[key];
    if (!Array.isArray(raw) || raw.some((item) => typeof item !== 'string' || item.length === 0)) {
        fail(`${file} 的 ${key} 须为非空串数组：${JSON.stringify(raw)}`);
    }
    return Object.freeze([...raw]);
}
function stringOf(root, key, file) {
    const raw = root[key];
    if (typeof raw !== 'string' || raw.length === 0)
        fail(`${file} 的 ${key} 须为非空串：${JSON.stringify(raw)}`);
    return raw;
}
function numberRecordOf(root, key, file) {
    const raw = root[key];
    if (!isRecord(raw) || Object.keys(raw).length === 0)
        fail(`${file} 的 ${key} 须为非空对象：${JSON.stringify(raw)}`);
    const out = {};
    for (const [form, value] of Object.entries(raw)) {
        if (typeof value !== 'number' || !Number.isFinite(value))
            fail(`${file} 的 ${key}.${form} 须为有限数：${JSON.stringify(value)}`);
        out[form] = value;
    }
    return Object.freeze(out);
}
/** 读数据件（形状不符即抛；不补键、不补默认值）。`file` 显式给了就按它读（离线对照用）。 */
export function loadFactCheckData(file = FACT_CHECK_DATA_FILE) {
    if (cached !== null && cachedFile === file)
        return cached;
    const root = JSON.parse(readFileSync(file, 'utf8'));
    const rawGroups = root.timeSynonyms;
    if (!Array.isArray(rawGroups) || rawGroups.length === 0) {
        fail(`${file} 的 timeSynonyms 须为非空数组：${JSON.stringify(rawGroups)}`);
    }
    const groups = [];
    for (const [index, group] of rawGroups.entries()) {
        if (!isRecord(group))
            fail(`${file} timeSynonyms[${String(index)}] 须为对象：${JSON.stringify(group)}`);
        const id = stringOf(group, 'id', file);
        const members = stringListOf(group, 'members', file);
        if (members.length < 2)
            fail(`${file} timeSynonyms[${String(index)}].members 至少两个同义形：${JSON.stringify(members)}`);
        const basis = stringOf(group, 'basis', file);
        groups.push(Object.freeze({ id, members, basis }));
    }
    const data = Object.freeze({
        timeSynonyms: Object.freeze(groups),
        measureUnits: stringListOf(root, 'measureUnits', file),
        timeOnlyUnits: stringListOf(root, 'timeOnlyUnits', file),
        genericObjects: stringListOf(root, 'genericObjects', file),
        namePosPrefixes: stringListOf(root, 'namePosPrefixes', file),
        nameExempt: stringListOf(root, 'nameExempt', file),
        objectSkipPos: stringListOf(root, 'objectSkipPos', file),
        verbPosPrefix: stringOf(root, 'verbPosPrefix', file),
        nounPosPrefix: stringOf(root, 'nounPosPrefix', file),
        numeralPosPrefix: stringOf(root, 'numeralPosPrefix', file),
        numeralNorm: numberRecordOf(root, 'numeralNorm', file),
        ordinalPrefixes: stringListOf(root, 'ordinalPrefixes', file),
        genericQuantifierUnits: stringListOf(root, 'genericQuantifierUnits', file),
        abstractTimeWords: stringListOf(root, 'abstractTimeWords', file),
    });
    cached = data;
    cachedFile = file;
    return data;
}
const longestFormCache = new WeakMap();
function longestFormOf(posOf) {
    const key = posOf;
    const hit = longestFormCache.get(key);
    if (hit !== undefined)
        return hit;
    let longest = 1;
    for (const form of posOf.keys())
        if (form.length > longest)
            longest = form.length;
    longestFormCache.set(key, longest);
    return longest;
}
/** 词性表最长匹配切词；表里缺的字按单字 `(缺)` 切（缺词**不判**，进 `undetermined`）。 */
export function tokenize(text, posOf) {
    const longest = longestFormOf(posOf);
    const out = [];
    let at = 0;
    while (at < text.length) {
        let hit = null;
        const limit = Math.min(longest, text.length - at);
        for (let length = limit; length >= 1; length -= 1) {
            const form = text.slice(at, at + length);
            const pos = posOf.get(form);
            if (pos !== undefined && pos.length > 0) {
                hit = Object.freeze({ w: form, pos, at, end: at + length });
                break;
            }
        }
        if (hit === null) {
            out.push(Object.freeze({ w: text[at], pos: '(缺)', at, end: at + 1 }));
            at += 1;
            continue;
        }
        out.push(hit);
        at = hit.end;
    }
    return out;
}
// ─────────────────────────────────────────────────────────────────────────────
// ① 数字（按数值比）
// ─────────────────────────────────────────────────────────────────────────────
const CN_DIGIT = Object.freeze({
    零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
});
const CN_UNIT = Object.freeze({ 十: 10, 百: 100, 千: 1000 });
const CN_SECTION = Object.freeze({ 万: 10000, 亿: 100000000 });
const CN_NUMERAL_CHARS = new Set(Object.keys({ ...CN_DIGIT, ...CN_UNIT, ...CN_SECTION }));
/** 「一／两」＋量词＝泛指（「应了一声」「说两句」）；≥3 才算计数（「三句」仍查）。 */
const GENERIC_QUANT_MAX = 2;
function numeralCharsOf(data) {
    const chars = new Set(CN_NUMERAL_CHARS);
    for (const form of Object.keys(data.numeralNorm))
        chars.add(form);
    return chars;
}
/**
 * 中文数字串 → 数值（「四十」⇒40、「十五」⇒15、「两」⇒2、「廿」⇒20）；解析不出 ⇒ null。
 * `norm`＝数词归一表（数据件 `numeralNorm`；缺省空表，便于单测只测十百千万亿）。
 */
export function chineseNumeralOf(raw, norm = {}) {
    if (raw.length === 0)
        return null;
    for (const ch of raw)
        if (!CN_NUMERAL_CHARS.has(ch) && norm[ch] === undefined)
            return null;
    let total = 0;
    let section = 0;
    let digit = 0;
    let seen = false;
    for (const ch of raw) {
        const d = CN_DIGIT[ch];
        if (d !== undefined) {
            digit = d;
            seen = true;
            continue;
        }
        const u = CN_UNIT[ch];
        if (u !== undefined) {
            section += (digit === 0 ? 1 : digit) * u;
            digit = 0;
            seen = true;
            continue;
        }
        const s = CN_SECTION[ch];
        if (s !== undefined) {
            total += (section + digit) * s;
            section = 0;
            digit = 0;
            seen = true;
            continue;
        }
        const n = norm[ch];
        if (n !== undefined) {
            section += n;
            digit = 0;
            seen = true;
        }
    }
    if (!seen)
        return null;
    return total + section + digit;
}
/** 登记过的同义时间词在原文里的位置（「上一年」里的「一」是时间词的一部分，不是数字事实）。 */
function timeWordSpans(text, data) {
    const spans = [];
    for (const group of data.timeSynonyms) {
        for (const member of group.members) {
            let from = text.indexOf(member);
            while (from !== -1) {
                spans.push({ at: from, end: from + member.length });
                from = text.indexOf(member, from + 1);
            }
        }
    }
    return spans;
}
/** 抽象时间词在原文里的位置（「那时候」「后来」不进这一判，连带其中的数字也不判）。 */
function abstractTimeSpans(text, data) {
    const spans = [];
    for (const word of data.abstractTimeWords) {
        let from = text.indexOf(word);
        while (from !== -1) {
            spans.push({ at: from, end: from + word.length });
            from = text.indexOf(word, from + 1);
        }
    }
    return spans;
}
function insideAnySpan(spans, at, end) {
    return spans.some((span) => at < span.end && span.at < end);
}
/** 数字后面跟的单位（计量单位或泛指量词；取最长）。 */
function unitAt(text, at, data) {
    let best = '';
    for (const unit of data.measureUnits) {
        if (unit.length > best.length && text.startsWith(unit, at))
            best = unit;
    }
    for (const unit of data.genericQuantifierUnits) {
        if (unit.length > best.length && text.startsWith(unit, at))
            best = unit;
    }
    return best;
}
function isOrdinalAt(text, at, data) {
    if (at <= 0)
        return false;
    const before = text[at - 1];
    return data.ordinalPrefixes.includes(before);
}
function numberOf(text, posOf, data, undetermined) {
    const out = [];
    const genericUnits = new Set(data.genericQuantifierUnits);
    const timeOnly = new Set(data.timeOnlyUnits);
    const numeralChars = numeralCharsOf(data);
    const masked = [...timeWordSpans(text, data), ...abstractTimeSpans(text, data)];
    // 数词归一表里的形（廿／卅／仨 这类词性表里没有的数词）：按表值直接成事实（词性表查不到也判）
    const normSpans = [];
    for (const form of Object.keys(data.numeralNorm)) {
        const value = data.numeralNorm[form];
        let from = text.indexOf(form);
        while (from !== -1) {
            const at = from;
            const end = from + form.length;
            from = text.indexOf(form, from + 1);
            normSpans.push({ at, end });
            if (insideAnySpan(masked, at, end))
                continue;
            if (data.ordinalPrefixes.some((prefix) => form.startsWith(prefix)) || isOrdinalAt(text, at, data)) {
                undetermined.push(Object.freeze({ kind: '数字', value: form, why: '序数词（第＋数词），不进数字这一判，放行' }));
                continue;
            }
            const unit = unitAt(text, end, data);
            if (unit.length === 0)
                continue; // 光秃秃的数词不算事实
            if (value <= GENERIC_QUANT_MAX && genericUnits.has(unit)) {
                undetermined.push(Object.freeze({
                    kind: '数字',
                    value: `${form}${unit}`,
                    why: '量词搭配的泛指（一／两＋量词），不构成计数主张，放行',
                }));
                continue;
            }
            out.push(Object.freeze({ value, surface: `${form}${unit}` }));
        }
    }
    // 阿拉伯数字
    for (const match of text.matchAll(/\d+/gu)) {
        const raw = match[0];
        const at = match.index ?? 0;
        if (insideAnySpan(masked, at, at + raw.length))
            continue;
        if (isOrdinalAt(text, at, data)) {
            undetermined.push(Object.freeze({ kind: '数字', value: raw, why: '序数词（前面是「第」），不进数字这一判，放行' }));
            continue;
        }
        const value = Number(raw);
        if (!Number.isFinite(value))
            continue;
        const unit = unitAt(text, at + raw.length, data);
        if (value <= GENERIC_QUANT_MAX && genericUnits.has(unit)) {
            undetermined.push(Object.freeze({ kind: '数字', value: `${raw}${unit}`, why: '量词搭配的泛指（一／两＋量词），不构成计数主张，放行' }));
            continue;
        }
        out.push(Object.freeze({ value, surface: `${raw}${unit}` }));
    }
    // 中文数词
    for (const token of tokenize(text, posOf)) {
        if (!token.pos.startsWith(data.numeralPosPrefix))
            continue;
        if (insideAnySpan(masked, token.at, token.end))
            continue;
        if (insideAnySpan(normSpans, token.at, token.end))
            continue; // 归一表已经算过（「俩」这类兼在词性表里的形）
        if (data.ordinalPrefixes.some((prefix) => token.w.startsWith(prefix)) || isOrdinalAt(text, token.at, data)) {
            undetermined.push(Object.freeze({ kind: '数字', value: token.w, why: '序数词（第＋数词），不进数字这一判，放行' }));
            continue;
        }
        let runEnd = 0;
        while (runEnd < token.w.length && numeralChars.has(token.w[runEnd]))
            runEnd += 1;
        const run = token.w.slice(0, runEnd);
        if (run.length === 0)
            continue; // 「月／m」这类标了 m 但不是数词形：不算数字事实
        const suffix = token.w.slice(runEnd);
        const unit = suffix.length > 0 ? suffix : unitAt(text, token.end, data);
        if (unit.length === 0)
            continue; // 光秃秃的数词不算事实（「一些」「一直」这类）
        const value = chineseNumeralOf(run, data.numeralNorm);
        if (value === null) {
            undetermined.push(Object.freeze({
                kind: '数字',
                value: token.w,
                why: `词性表标 ${token.pos}，但数值解析不出（「${run}」），放行`,
            }));
            continue;
        }
        if (value <= GENERIC_QUANT_MAX && genericUnits.has(unit)) {
            undetermined.push(Object.freeze({
                kind: '数字',
                value: token.w,
                why: '量词搭配的泛指（一／两＋量词），不构成计数主张，放行',
            }));
            continue;
        }
        if (timeOnly.has(unit) && run.length < 2)
            continue; // 单个「一点」＝少许，不是钟点
        out.push(Object.freeze({ value, surface: token.w }));
    }
    return out;
}
/** 时间词命中：只留**最长**命中（「今天晚上」命中时不额外算「今天」，避免跨组误杀）。 */
function timeHitsOf(text, data) {
    const all = [];
    for (const group of data.timeSynonyms) {
        for (const member of group.members) {
            let from = text.indexOf(member);
            while (from !== -1) {
                all.push({ groupId: group.id, member, at: from, end: from + member.length });
                from = text.indexOf(member, from + 1);
            }
        }
    }
    return all.filter((hit) => !all.some((other) => other !== hit
        && other.at <= hit.at && other.end >= hit.end && (other.end - other.at) > (hit.end - hit.at)));
}
const OFFSET_PATTERN = /(\d+|[零〇一二两三四五六七八九十百千万亿廿卅俩仨]+)(个)?(天|日|年|月|周|星期|小时|分钟)(后|以后|之后|前|以前|之前)/gu;
const OFFSET_UNIT_NORM = Object.freeze({ 日: '天', 星期: '周' });
const OFFSET_DIR_NORM = Object.freeze({
    后: '后', 以后: '后', 之后: '后', 前: '前', 以前: '前', 之前: '前',
});
function offsetPhrasesOf(text, data) {
    const out = [];
    for (const match of text.matchAll(OFFSET_PATTERN)) {
        const [surface, rawNumber, , rawUnit, rawDirection] = match;
        const digits = /^\d+$/u.test(rawNumber);
        const value = digits
            ? Number(rawNumber)
            : chineseNumeralOf(rawNumber, data.numeralNorm);
        if (value === null || !Number.isFinite(value))
            continue;
        const unit = OFFSET_UNIT_NORM[rawUnit] ?? rawUnit;
        const direction = OFFSET_DIR_NORM[rawDirection];
        out.push({ surface, value, unit, direction });
    }
    return out;
}
// ─────────────────────────────────────────────────────────────────────────────
// ③ 专名 ／ 宾语（只作提示）
// ─────────────────────────────────────────────────────────────────────────────
function nameTokensOf(text, posOf, data) {
    return tokenize(text, posOf).filter((token) => data.namePosPrefixes.some((prefix) => token.pos.startsWith(prefix)));
}
/** 「动词＋宾语」的宾语：动词后面跳过助词／副词／介词／代词后遇到的第一个名词性成分（**只作提示**）。 */
function objectsOf(text, posOf, data, undetermined) {
    const tokens = tokenize(text, posOf);
    const skip = new Set(data.objectSkipPos);
    const out = [];
    for (const [index, token] of tokens.entries()) {
        if (!token.pos.startsWith(data.verbPosPrefix))
            continue;
        if (token.pos.startsWith(`${data.verbPosPrefix}n`))
            continue; // 动名兼类（旅行／计划）不算动词位
        let cursor = index + 1;
        let skipped = 0;
        while (cursor < tokens.length && skipped < 3) {
            const next = tokens[cursor];
            if (skip.has(next.pos) || next.pos === '(缺)') {
                cursor += 1;
                skipped += 1;
                continue;
            }
            break;
        }
        const head = tokens[cursor];
        if (head === undefined) {
            undetermined.push(Object.freeze({
                kind: '对象',
                value: token.w,
                why: '动词后面没有成分，宾语切不出，判不了，放行',
            }));
            continue;
        }
        if (!head.pos.startsWith(data.nounPosPrefix))
            continue; // 后面不是名词性成分 ⇒ 不是「动词＋宾语」结构
        out.push(head);
    }
    return out;
}
// ─────────────────────────────────────────────────────────────────────────────
// 主判定
// ─────────────────────────────────────────────────────────────────────────────
function coverageOf(summary, texts) {
    const summaryGrams = bigramsOf(summary);
    if (summaryGrams.size === 0)
        return 0;
    const textGrams = new Set();
    for (const text of texts)
        for (const gram of bigramsOf(text))
            textGrams.add(gram);
    let shared = 0;
    for (const gram of summaryGrams)
        if (textGrams.has(gram))
            shared += 1;
    return shared / summaryGrams.size;
}
/**
 * **事实性校验**：只查三类事实（数字／时间／专名）；宾语只作提示，不进拦截。
 *
 * @param summary 待校验的摘要（主线）
 * @param texts 该对话段**全部**句子原文（校验面不截断）
 * @param posOf 词性表（`topicPosOf`；由调用方注入，本件不读词表）
 * @param data 数据件（缺省读 `app/data/fact-check.json`；离线对照可显式传）
 */
export function checkFactFaithfulness(summary, texts, posOf, data = loadFactCheckData()) {
    // 〔memory-v2·R3〕**空摘要不参与事实校验**：§八-2 把 summary 降级为「块标签」、不再进提示词；
    // 整理改口径后它可能是空串。空串里没有可核的说法 ⇒ 直接判「没有可核内容」（不是失败，也不是编）。
    if (typeof summary === 'string' && summary.trim() === '') {
        return Object.freeze({
            ok: true,
            offenders: Object.freeze([]),
            undetermined: Object.freeze([]),
            checked: Object.freeze(['（空摘要：没有可核内容）']),
            coverage: 0,
        });
    }
    if (typeof summary !== 'string' || summary.length === 0)
        fail(`checkFactFaithfulness.summary 须为非空串：${JSON.stringify(summary)}`);
    if (!Array.isArray(texts) || texts.some((text) => typeof text !== 'string')) {
        fail(`checkFactFaithfulness.texts 须为字符串数组：${JSON.stringify(texts)}`);
    }
    if (posOf === null || typeof posOf !== 'object' || typeof posOf.get !== 'function' || typeof posOf.keys !== 'function'
        || typeof posOf.size !== 'number' || posOf.size === 0) {
        fail('checkFactFaithfulness.posOf 须为非空词性表（ReadonlyMap<string,string>）');
    }
    const normalizedSummary = normalizeForCompare(summary);
    const joined = texts.map((text) => normalizeForCompare(text)).join('');
    const offenders = [];
    const undetermined = [];
    const checked = [];
    // ① 数字（按数值比）
    const summaryNumbers = numberOf(summary, posOf, data, undetermined);
    const textNumbers = new Set(numberOf(joined, posOf, data, []).map((fact) => fact.value));
    for (const fact of summaryNumbers) {
        checked.push(`数字：${fact.surface}（＝${String(fact.value)}）`);
        if (textNumbers.has(fact.value))
            continue;
        offenders.push(Object.freeze({
            kind: '数字',
            value: fact.surface,
            why: `摘要写 ${fact.surface}（数值 ${String(fact.value)}），原文里没有同一个数值（原文数字：${[...textNumbers].join('／') || '无'}）`,
        }));
    }
    // ② 时间（a）同义时间词组
    const summaryTimeHits = timeHitsOf(normalizedSummary, data);
    const textTimeGroups = new Set(timeHitsOf(joined, data).map((hit) => hit.groupId));
    for (const group of data.timeSynonyms) {
        const hits = summaryTimeHits.filter((hit) => hit.groupId === group.id);
        if (hits.length === 0)
            continue;
        const value = hits[0].member;
        checked.push(`时间：${hits.map((hit) => hit.member).join('／')}（组 ${group.id}）`);
        if (textTimeGroups.has(group.id))
            continue;
        offenders.push(Object.freeze({
            kind: '时间',
            value,
            why: `摘要写「${value}」，原文里没有这组时间词（同义组 ${group.id}：${group.members.join('／')}）`,
        }));
    }
    // ② 时间（b）时长偏移短语（只在原文有「同数值同单位」时对账方向；查不到 ⇒ 判不了放行）
    const summaryOffsets = offsetPhrasesOf(normalizedSummary, data);
    const textOffsets = offsetPhrasesOf(joined, data);
    for (const phrase of summaryOffsets) {
        checked.push(`时长：${phrase.surface}（${String(phrase.value)}${phrase.unit}${phrase.direction}）`);
        const sameLength = textOffsets.filter((other) => other.value === phrase.value && other.unit === phrase.unit);
        if (sameLength.length === 0) {
            undetermined.push(Object.freeze({
                kind: '时间',
                value: phrase.surface,
                why: '原文里查不到同样时长的时间短语（换说法可能），判不了，放行',
            }));
            continue;
        }
        if (sameLength.some((other) => other.direction === phrase.direction))
            continue;
        offenders.push(Object.freeze({
            kind: '时间',
            value: phrase.surface,
            why: `摘要写「${phrase.surface}」，原文同一时长写的是 ${sameLength.map((other) => other.surface).join('／')}（方向相反）`,
        }));
    }
    // ② 时间（c）抽象时间词：不进这一判（只记最长命中，避免「那时候」连带记一条「那时」）
    const registeredSpans = timeWordSpans(normalizedSummary, data);
    const abstractHits = abstractTimeSpans(normalizedSummary, data).filter((hit) => !registeredSpans
        .some((span) => span.at <= hit.at && span.end >= hit.end));
    for (const hit of abstractHits) {
        if (abstractHits.some((other) => other !== hit
            && other.at <= hit.at && other.end >= hit.end && (other.end - other.at) > (hit.end - hit.at)))
            continue;
        undetermined.push(Object.freeze({
            kind: '时间',
            value: normalizedSummary.slice(hit.at, hit.end),
            why: '抽象时间词（数据件 abstractTimeWords 登记），不进时间这一判，放行',
        }));
    }
    // ③ 专名（只认 nr／ns／nz 且长度 ≥2；逐字出现在原文）
    const nameExempt = new Set(data.nameExempt);
    for (const token of nameTokensOf(summary, posOf, data)) {
        checked.push(`专名：${token.w}（${token.pos}）`);
        if (token.w.length < 2) {
            undetermined.push(Object.freeze({
                kind: '专名',
                value: token.w,
                why: '专名单字（多为词性表误标，如「忆」标 nr），长度不足 2，判不了，放行',
            }));
            continue;
        }
        if (joined.includes(normalizeForCompare(token.w)))
            continue;
        if (nameExempt.has(token.w)) {
            undetermined.push(Object.freeze({
                kind: '专名',
                value: token.w,
                why: '词性表误标成专名的形（数据件 nameExempt 登记过），判不了，放行',
            }));
            continue;
        }
        offenders.push(Object.freeze({
            kind: '专名',
            value: token.w,
            why: `词性表标 ${token.pos}（专名），原文里没有「${token.w}」`,
        }));
    }
    // ④ 宾语：只作「读得通」提示（H306 起退出硬校验，永不进 offenders）
    const generic = new Set(data.genericObjects);
    for (const token of objectsOf(summary, posOf, data, undetermined)) {
        const present = joined.includes(normalizeForCompare(token.w));
        checked.push(`宾语：${token.w}（${token.pos}${present ? '' : '，原文没有'}）`);
        undetermined.push(Object.freeze({
            kind: '对象',
            value: token.w,
            why: generic.has(token.w)
                ? '泛指词，不构成事实主张；宾语只作「读得通」提示，不进拦截'
                : `宾语只作「读得通」提示，不进拦截（原文${present ? '有' : '没有'}这个词，语义生长放行）`,
        }));
    }
    return Object.freeze({
        ok: offenders.length === 0,
        offenders: Object.freeze(offenders),
        undetermined: Object.freeze(undetermined),
        checked: Object.freeze(checked),
        coverage: coverageOf(summary, texts),
    });
}
//# sourceMappingURL=fact-check.js.map