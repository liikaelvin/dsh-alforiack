/**
 * core/memory/token-two-tier.ts —— **两层词库（基础／个性化）＋ 关键帧库＋档位解析**（H102）
 *
 * ## 口径出处（逐条，不新造）
 * - 库结构：**基础库**（通用词表，H100 `TokenLexicon`）／**个性化库**（本轮裁定：含 `merged` 与 `assigned` 两类，
 *   **分开存、分开判**）。合并一类**复用** H100 `growTokenLexicon` 的产出 `TokenMergeRecord`
 *   （`token-lexicon.ts:260`，判据＝共现比，`team/spec-token-groups.md:20-29`）——**本件不写合并判据**；
 *   赋义一类只吃**调用方给的赋义记录**（本轮裁定：「被认知重新解释，单个也算」；查询未设计，见报告未决）。
 * - 显著性：四档枚举在 `./token-significance.js`（唯一真源），本件只做**解析**与**关键帧库生成**。
 * - 关键帧库：**只收名词与形容词**；动词**不入**（所有者原话：「丢下这个动词必须要语境才有逻辑可言」）。
 *   生成＝**词频＋过滤**：词频＝对**调用方给的语料**计数（仓内无词频表）；词类＝**调用方给的类表**。
 *
 * ## 数值纪律（缺依据就报，不编数）
 * - **没有词频阈值依据** ⇒ `minCount` 是**必填参数**，本件**不设默认值**、不藏常量；缺了就抛并点名。
 * - 词类来源**不是本件自造**：本件只认调用方给的 `WordClassSource`；仓内无词性资源，
 *   样例用 `app/data/word-class.json` 的 `entity`＋`state` 减代词与虚词（**团队构造·可调**，见报告）。
 * - 档位一律是**枚举字符串**，本件**不产生任何数值显著性**。
 *
 * ## 纪律
 * - **纯函数**：不读时钟／环境／随机；不 import `node:fs`；不写盘；入参不动；返回冻结新对象。
 * - **不静默**：形状不合／`merged` 与 `assigned` 撞同一词形 ⇒ 抛并点名，**不静默择一**（优先级未裁定）。
 * - **两类分开判**：`assertMergedRecords` 与 `assertAssignedRecords` 各自独立实现，不共用校验器
 *   （共用＝判据可被一处改动同时放宽，违反「判据不得混」）。
 */
import { assertTokenLexicon } from './token-lexicon.js';
import { makeSalienceTable } from './token-significance.js';
function fail(message) {
    throw new Error(`[memory] ${message}`);
}
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** 「同一词形既合并又被赋义」的登记 id（优先级未裁定 ⇒ 本件抛，不择一）。 */
export const TIER_CONFLICT_PENDING_ID = 'mem.token_tier_conflict';
const MERGED_KEYS = ['form', 'mergedFrom', 'ratio', 'together', 'fromCount'];
/**
 * 断言**合并词元**序列：键集恰为 `form/mergedFrom/ratio/together/fromCount`，
 * `mergedFrom` 两段拼起来恰等于 `form`，词形不重复。
 * **只看合并的字段集**——赋义记录喂进来必然因多余键/缺键而抛并点名词形。
 */
export function assertMergedRecords(value) {
    if (!Array.isArray(value))
        fail(`个性化库.merged 须为数组：${JSON.stringify(value)}`);
    const seen = new Set();
    for (const raw of value) {
        if (!isRecord(raw))
            fail(`合并词元记录不是对象：${JSON.stringify(raw)}`);
        const keys = Object.keys(raw);
        for (const key of keys) {
            if (!MERGED_KEYS.includes(key)) {
                fail(`合并词元记录有多余的键：${JSON.stringify(key)}（只认 ${MERGED_KEYS.join('/')}）`
                    + `；记录词形=${JSON.stringify(raw['form'])}`);
            }
        }
        for (const key of MERGED_KEYS) {
            if (!keys.includes(key)) {
                fail(`合并词元记录缺键：${JSON.stringify(key)}（须齐 ${MERGED_KEYS.join('/')}）`
                    + `；记录词形=${JSON.stringify(raw['form'])}`);
            }
        }
        const form = raw['form'];
        if (typeof form !== 'string' || form === '')
            fail(`合并词元记录.form 须为非空词形：${JSON.stringify(form)}`);
        const mergedFrom = raw['mergedFrom'];
        if (!Array.isArray(mergedFrom) || mergedFrom.length !== 2) {
            fail(`合并词元记录 ${JSON.stringify(form)} 的 mergedFrom 须为两个词形：${JSON.stringify(mergedFrom)}`);
        }
        const parts = mergedFrom;
        for (const part of parts) {
            if (typeof part !== 'string' || part === '') {
                fail(`合并词元记录 ${JSON.stringify(form)} 的 mergedFrom[] 须为非空词形：${JSON.stringify(part)}`);
            }
        }
        const [left, right] = parts;
        if (left + right !== form) {
            fail(`合并词元记录 ${JSON.stringify(form)} 的 mergedFrom 与词形不符（${left}+${right}）`);
        }
        const ratio = raw['ratio'];
        if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio <= 0 || ratio > 1) {
            fail(`合并词元记录 ${JSON.stringify(form)} 的 ratio 须为 (0,1] 的比例：${JSON.stringify(ratio)}`);
        }
        for (const key of ['together', 'fromCount']) {
            const count = raw[key];
            if (typeof count !== 'number' || !Number.isInteger(count) || count <= 0) {
                fail(`合并词元记录 ${JSON.stringify(form)} 的 ${key} 须为正整数：${JSON.stringify(count)}`);
            }
        }
        if (seen.has(form))
            fail(`个性化库.merged 含重复词形：${JSON.stringify(form)}`);
        seen.add(form);
    }
}
const ASSIGNED_KEYS = ['form', 'evidenceIds'];
/**
 * 断言**赋义词元**序列：键集恰为 `form/evidenceIds`，`evidenceIds` 为非空 id 数组，词形不重复。
 * **独立实现**（不与合并共用校验器）：赋义不看共现比，也不许带合并的字段。
 */
export function assertAssignedRecords(value) {
    if (!Array.isArray(value))
        fail(`个性化库.assigned 须为数组：${JSON.stringify(value)}`);
    const seen = new Set();
    for (const raw of value) {
        if (!isRecord(raw))
            fail(`赋义词元记录不是对象：${JSON.stringify(raw)}`);
        const keys = Object.keys(raw);
        for (const key of keys) {
            if (!ASSIGNED_KEYS.includes(key)) {
                fail(`赋义词元记录有多余的键：${JSON.stringify(key)}（只认 ${ASSIGNED_KEYS.join('/')}）`
                    + `；记录词形=${JSON.stringify(raw['form'])}`);
            }
        }
        for (const key of ASSIGNED_KEYS) {
            if (!keys.includes(key)) {
                fail(`赋义词元记录缺键：${JSON.stringify(key)}（须齐 ${ASSIGNED_KEYS.join('/')}）`
                    + `；记录词形=${JSON.stringify(raw['form'])}`);
            }
        }
        const form = raw['form'];
        if (typeof form !== 'string' || form === '')
            fail(`赋义词元记录.form 须为非空词形：${JSON.stringify(form)}`);
        const evidenceIds = raw['evidenceIds'];
        if (!Array.isArray(evidenceIds) || evidenceIds.length === 0) {
            fail(`赋义词元记录 ${JSON.stringify(form)} 的 evidenceIds 须为非空数组：${JSON.stringify(evidenceIds)}`);
        }
        for (const id of evidenceIds) {
            if (typeof id !== 'string' || id === '') {
                fail(`赋义词元记录 ${JSON.stringify(form)} 的 evidenceIds[] 须为非空字符串：${JSON.stringify(id)}`);
            }
        }
        if (seen.has(form))
            fail(`个性化库.assigned 含重复词形：${JSON.stringify(form)}`);
        seen.add(form);
    }
}
const PERSONAL_KEYS = ['merged', 'assigned'];
/** 断言个性化库：只有两个键，各自独立校验。 */
export function assertPersonalLexicon(value) {
    if (!isRecord(value))
        fail(`个性化库不是对象：${JSON.stringify(value)}`);
    const keys = Object.keys(value);
    for (const key of keys) {
        if (!PERSONAL_KEYS.includes(key))
            fail(`个性化库有多余的键：${JSON.stringify(key)}（只认 ${PERSONAL_KEYS.join('/')}）`);
    }
    for (const key of PERSONAL_KEYS) {
        if (!keys.includes(key))
            fail(`个性化库缺键：${JSON.stringify(key)}（须齐 ${PERSONAL_KEYS.join('/')}）`);
    }
    assertMergedRecords(value['merged']);
    assertAssignedRecords(value['assigned']);
}
const TWO_TIER_KEYS = ['base', 'personal'];
/** 断言两层词库：只有 `base`／`personal` 两个键；基础库走 H100 的断言，个性化库走本件断言。 */
export function assertTwoTierLexicon(value) {
    if (!isRecord(value))
        fail(`两层词库不是对象：${JSON.stringify(value)}`);
    const keys = Object.keys(value);
    for (const key of keys) {
        if (!TWO_TIER_KEYS.includes(key))
            fail(`两层词库有多余的键：${JSON.stringify(key)}（只认 ${TWO_TIER_KEYS.join('/')}）`);
    }
    for (const key of TWO_TIER_KEYS) {
        if (!keys.includes(key))
            fail(`两层词库缺键：${JSON.stringify(key)}（须齐 ${TWO_TIER_KEYS.join('/')}）`);
    }
    assertTokenLexicon(value['base']);
    assertPersonalLexicon(value['personal']);
}
/**
 * 建两层词库。
 * 同一词形**同时**出现在 `personal.merged` 与 `personal.assigned` ⇒ **抛并点名**
 * （两类判据不同，优先级未裁定；登记 `mem.token_tier_conflict`，不静默择一）。
 */
export function makeTwoTierLexicon(input) {
    if (!isRecord(input))
        fail(`两层词库入参须为对象：${JSON.stringify(input)}`);
    const keys = Object.keys(input);
    for (const key of keys) {
        if (!TWO_TIER_KEYS.includes(key))
            fail(`两层词库入参有多余的键：${JSON.stringify(key)}`);
    }
    for (const key of TWO_TIER_KEYS) {
        if (!keys.includes(key))
            fail(`两层词库入参缺键：${JSON.stringify(key)}（须齐 ${TWO_TIER_KEYS.join('/')}）`);
    }
    assertPersonalLexicon(input.personal);
    const lexicon = Object.freeze({
        base: input.base,
        personal: Object.freeze({
            merged: Object.freeze([...input.personal.merged]),
            assigned: Object.freeze([...input.personal.assigned]),
        }),
    });
    assertTwoTierLexicon(lexicon);
    for (const record of lexicon.personal.merged) {
        const hit = lexicon.personal.assigned.find((row) => row.form === record.form);
        if (hit !== undefined) {
            fail(`同一词形既在个性化库.merged 又在 .assigned：${JSON.stringify(record.form)}`
                + `（合并判据看共现比、赋义判据看认知重解释，两类不得混；优先级未裁定，登记 ${TIER_CONFLICT_PENDING_ID}）`);
        }
    }
    return lexicon;
}
/** 查一条**合并**记录（不存在 ⇒ `undefined`，不抛）。 */
export function mergedOf(lexicon, form) {
    assertTwoTierLexicon(lexicon);
    return lexicon.personal.merged.find((record) => record.form === form);
}
/** 查一条**赋义**记录（不存在 ⇒ `undefined`，不抛）。 */
export function assignedOf(lexicon, form) {
    assertTwoTierLexicon(lexicon);
    return lexicon.personal.assigned.find((record) => record.form === form);
}
/** 关键帧库口径（只收名词与形容词；动词不入；词频来自调用方语料；`minCount` 必填无默认）。 */
export const KEYFRAME_RULE = Object.freeze({
    id: 'mem.keyframe_lexicon',
    /** 本轮裁定逐字：「关键帧库只收名词与形容词」。 */
    admitted: '名词与形容词',
    /** 本轮裁定逐字：「动词靠语境，不入」。 */
    verbAdmitted: false,
    /** 词频来源：**调用方语料计数**（仓内无词频表，不自造）。 */
    frequencySource: 'caller-corpus',
    /** 入选下限参数名（**必填**；本件不设默认值——缺依据）。 */
    minCountParam: 'minCount',
    pending: Object.freeze(['mem.keyframe_min_count_default']),
});
const KEYFRAME_REQUEST_KEYS = ['words', 'corpus', 'classSource', 'minCount'];
const CLASS_SOURCE_KEYS = ['nounOrAdjective', 'verb', 'pronoun', 'functionWord'];
function assertStringList(value, label) {
    if (!Array.isArray(value))
        fail(`${label} 须为字符串数组：${JSON.stringify(value)}`);
    for (const item of value) {
        if (typeof item !== 'string' || item === '')
            fail(`${label}[] 须为非空字符串：${JSON.stringify(item)}`);
    }
}
/** 一个词形在一段语料里出现的次数（**字面出现次数**，不做分词、不折叠）。 */
function countInCorpus(corpus, form) {
    let total = 0;
    for (const text of corpus) {
        let from = 0;
        for (;;) {
            const at = text.indexOf(form, from);
            if (at < 0)
                break;
            total += 1;
            from = at + form.length;
        }
    }
    return total;
}
/**
 * **生成关键帧库**（纯函数）：候选 → 词频计数 → 过滤 → 按 `count` 降序／词形字典序定序。
 *
 * 过滤判定序（**先命中先剔除**，留痕在 `excluded`）：
 * 1. `verb` 类 ⇒ `verb-class`（本轮裁定：动词不入关键帧库）；
 * 2. `pronoun` ⇒ `pronoun`；
 * 3. `functionWord` ⇒ `function-word`（虚词档位＝「无」）；
 * 4. 不在 `nounOrAdjective` ⇒ `no-noun-adj-evidence`（**只收名词与形容词**）；
 * 5. 语料计数 < `minCount` ⇒ `below-min-count`。
 */
export function buildKeyframeLexicon(request) {
    if (!isRecord(request))
        fail(`关键帧库入参须为对象：${JSON.stringify(request)}`);
    const keys = Object.keys(request);
    for (const key of keys) {
        if (!KEYFRAME_REQUEST_KEYS.includes(key))
            fail(`关键帧库入参有多余的键：${JSON.stringify(key)}`);
    }
    for (const key of KEYFRAME_REQUEST_KEYS) {
        if (!keys.includes(key))
            fail(`关键帧库入参缺键：${JSON.stringify(key)}（须齐 ${KEYFRAME_REQUEST_KEYS.join('/')}）`);
    }
    assertStringList(request.words, '关键帧库.words');
    assertStringList(request.corpus, '关键帧库.corpus');
    if (!isRecord(request.classSource))
        fail(`关键帧库.classSource 须为对象：${JSON.stringify(request.classSource)}`);
    const classKeys = Object.keys(request.classSource);
    for (const key of classKeys) {
        if (!CLASS_SOURCE_KEYS.includes(key))
            fail(`关键帧库.classSource 有多余的键：${JSON.stringify(key)}`);
    }
    for (const key of CLASS_SOURCE_KEYS) {
        if (!classKeys.includes(key)) {
            fail(`关键帧库.classSource 缺键：${JSON.stringify(key)}（须齐 ${CLASS_SOURCE_KEYS.join('/')}）`);
        }
    }
    const source = request.classSource;
    assertStringList(source.nounOrAdjective, '关键帧库.classSource.nounOrAdjective');
    assertStringList(source.verb, '关键帧库.classSource.verb');
    assertStringList(source.pronoun, '关键帧库.classSource.pronoun');
    assertStringList(source.functionWord, '关键帧库.classSource.functionWord');
    const minCount = request.minCount;
    if (typeof minCount !== 'number' || !Number.isInteger(minCount) || minCount <= 0) {
        fail(`关键帧库.minCount 须为正整数（词频入选下限的量化口径规格未给 ⇒ 本件不设默认值，缺依据，`
            + `见 ${KEYFRAME_RULE.id}.pending）：${JSON.stringify(minCount)}`);
    }
    const verb = new Set(source.verb);
    const pronoun = new Set(source.pronoun);
    const functionWord = new Set(source.functionWord);
    const nounAdj = new Set(source.nounOrAdjective);
    const entries = [];
    const excluded = [];
    const seen = new Set();
    for (const word of request.words) {
        if (seen.has(word))
            continue;
        seen.add(word);
        if (verb.has(word)) {
            excluded.push(Object.freeze({
                form: word,
                excludedBy: 'verb-class',
                detail: '动词类来源 ⇒ 不入关键帧库（本轮裁定：动词靠语境，不入）',
            }));
            continue;
        }
        if (pronoun.has(word)) {
            excluded.push(Object.freeze({
                form: word,
                excludedBy: 'pronoun',
                detail: '人称代词 ⇒ 非名词/形容词来源',
            }));
            continue;
        }
        if (functionWord.has(word)) {
            excluded.push(Object.freeze({
                form: word,
                excludedBy: 'function-word',
                detail: '虚词 ⇒ 档位为「无」（虚词无）',
            }));
            continue;
        }
        if (!nounAdj.has(word)) {
            excluded.push(Object.freeze({
                form: word,
                excludedBy: 'no-noun-adj-evidence',
                detail: '无名词/形容词来源证据（classSource.nounOrAdjective 未收录）',
            }));
            continue;
        }
        const count = countInCorpus(request.corpus, word);
        if (count < minCount) {
            excluded.push(Object.freeze({
                form: word,
                excludedBy: 'below-min-count',
                detail: `语料计数 ${count} < minCount ${minCount}`,
            }));
            continue;
        }
        entries.push(Object.freeze({ form: word, count, tier: 'keyframe' }));
    }
    entries.sort((a, b) => b.count - a.count || (a.form < b.form ? -1 : a.form > b.form ? 1 : 0));
    return Object.freeze({
        entries: Object.freeze(entries),
        excluded: Object.freeze(excluded),
        rule: KEYFRAME_RULE,
    });
}
/**
 * **生成关键帧库（通用词频版）**：与 {@link buildKeyframeLexicon} 同一套过滤顺序与留痕口径，
 * 唯一差别是**词频来自通用词频表**（`counts`），不再靠调用方语料做字面计数。
 *
 * 为什么要有这一版：设计「生成方式＝词频法＋过滤」，参照的是**关键帧参考库**（通用词频），
 * 而仓里现成的通用词频就在 `app/data/token-dictionary.json`（jieba 词频前 3 万，每条带 `freq`）。
 * 拿对话记录（几千字）当语料会把库缩成几十个词——那是漏了词频源，不是设计要求。
 */
export function buildKeyframeLexiconFromFrequencies(request) {
    if (!isRecord(request))
        fail(`关键帧库入参须为对象：${JSON.stringify(request)}`);
    assertStringList(request.words, '关键帧库.words');
    if (!(request.counts instanceof Map))
        fail('关键帧库.counts 须为 Map（词形 → 次数）');
    const source = request.classSource;
    if (!isRecord(source))
        fail('关键帧库.classSource 须为对象');
    const verb = new Set(source.verb);
    const pronoun = new Set(source.pronoun);
    const functionWord = new Set(source.functionWord);
    const nounAdj = new Set(source.nounOrAdjective);
    const minCount = request.minCount;
    if (typeof minCount !== 'number' || !Number.isInteger(minCount) || minCount <= 0) {
        fail(`关键帧库.minCount 须为正整数：${JSON.stringify(minCount)}`);
    }
    const entries = [];
    const excluded = [];
    const seen = new Set();
    for (const word of request.words) {
        if (seen.has(word))
            continue;
        seen.add(word);
        if (verb.has(word)) {
            excluded.push(Object.freeze({ form: word, excludedBy: 'verb-class', detail: '动词类来源 ⇒ 不入关键帧库（本轮裁定：动词靠语境，不入）' }));
            continue;
        }
        if (pronoun.has(word)) {
            excluded.push(Object.freeze({ form: word, excludedBy: 'pronoun', detail: '人称代词 ⇒ 非名词/形容词来源' }));
            continue;
        }
        if (functionWord.has(word)) {
            excluded.push(Object.freeze({ form: word, excludedBy: 'function-word', detail: '虚词 ⇒ 档位为「无」（虚词无）' }));
            continue;
        }
        if (!nounAdj.has(word)) {
            excluded.push(Object.freeze({ form: word, excludedBy: 'no-noun-adj-evidence', detail: '无名词/形容词来源证据（classSource.nounOrAdjective 未收录）' }));
            continue;
        }
        const count = request.counts.get(word) ?? 0;
        if (count < minCount) {
            excluded.push(Object.freeze({ form: word, excludedBy: 'below-min-count', detail: `通用词频 ${count} < minCount ${minCount}` }));
            continue;
        }
        entries.push(Object.freeze({ form: word, count, tier: 'keyframe' }));
    }
    entries.sort((a, b) => b.count - a.count || (a.form < b.form ? -1 : a.form > b.form ? 1 : 0));
    return Object.freeze({ entries: Object.freeze(entries), excluded: Object.freeze(excluded), rule: KEYFRAME_RULE });
}
/** 查一个词形是否在关键帧库里（在 ⇒ 返回条目，否则 `undefined`）。 */
export function keyframeEntryOf(keyframe, form) {
    return keyframe.entries.find((entry) => entry.form === form);
}
/** 查一个词形的**剔除留痕**（不在 `excluded` ⇒ `undefined`）。 */
export function keyframeExclusionOf(keyframe, form) {
    return keyframe.excluded.find((row) => row.form === form);
}
const TIER_INDEX = new WeakMap();
/** 建／取索引（`tierOf` 与 `salienceTableOf` 共用同一份，避免每词重建）。 */
function tierIndexOf(sources) {
    const cached = TIER_INDEX.get(sources);
    if (cached !== undefined)
        return cached;
    const index = {
        functionForms: new Set(sources.functionWords),
        entityForms: sources.entityForms === undefined ? null : new Set(sources.entityForms),
        baseForms: new Set(sources.lexicon.base.entries.map((entry) => entry.form)),
        mergedForms: new Set(sources.lexicon.personal.merged.map((record) => record.form)),
        keyframeForms: new Set(sources.keyframe.entries.map((entry) => entry.form)),
        assignedForms: new Set(sources.lexicon.personal.assigned.map((record) => record.form)),
    };
    TIER_INDEX.set(sources, index);
    return index;
}
/**
 * **档位解析**（四档枚举；不产生数值）。判定序（先命中先返回）：
 * 1. `personal.assigned` 有记录 ⇒ `assigned`（赋义最高）；
 * 2. 关键帧库收录 ⇒ `keyframe`（中高）；
 * 2′. 〔H146〕`entityForms` 收录（人称代词与专名）⇒ `assigned`（最高；表未传 ⇒ 本步不生效）；
 * 3. 〔H147〕`posTiers` 命中 ⇒ 该档（词性比粗虚词表细：**在虚词表之前**判；冲突逐条由装配侧打印，不静默）；
 * 4. 虚词表收录 ⇒ `none`（无）；
 * 5. 基础库或合并词元里**已知**的词 ⇒ `low`（实词低）；
 * 6. 都没有 ⇒ `undefined`（无证据，不猜档）。
 *
 * 说明：第 5 条的「已知 token ⇒ 实词低」是本轮裁定的**默认档**（裁定只给了「实词低」这一档，
 * 未给「已知但未点名」的处置）；合并词元按已知 token 同口径处理，标团队构造·可调。
 */
export function tierOf(sources, form) {
    assertTierSources(sources);
    return tierOfUnchecked(sources, form);
}
/**
 * 校验一份来源（**每次调用都校验**；3 万词表下 `salienceTableOf` 只校验一次再走 `tierOfUnchecked`，
 * 否则 30,184 次 × 每条基础库的逐条断言＝O(n·m)，实盘实测 2.3 s）。
 */
function assertTierSources(sources) {
    assertTwoTierLexicon(sources.lexicon);
    assertStringList(sources.functionWords, '档位解析.functionWords');
    if (sources.entityForms !== undefined)
        assertStringList(sources.entityForms, '档位解析.entityForms');
}
/** 判定本体（**不做入参校验**：只在已校验过后调用，见 `assertTierSources`）。 */
function tierOfUnchecked(sources, form) {
    // 不用 `assignedOf`／`mergedOf`／`keyframeEntryOf`：它们每次调用都重跑入参断言（同 O(n·m) 问题），
    // 本函数只在 `assertTierSources` 之后调用，故直接读已校验过的冻结数组。
    const index = tierIndexOf(sources);
    if (index.assignedForms.has(form))
        return 'assigned';
    if (index.keyframeForms.has(form))
        return 'keyframe';
    if (index.entityForms !== null && index.entityForms.has(form))
        return 'assigned';
    const byPos = sources.posTiers?.get(form);
    if (byPos !== undefined)
        return byPos;
    if (index.functionForms.has(form))
        return 'none';
    if (index.baseForms.has(form) || index.mergedForms.has(form))
        return 'low';
    return undefined;
}
/**
 * 把来源解析成一张**档位表**（`form → tier`；未登记即无档，不补默认）。
 * 〔H147〕去重改 `Set`（原 `forms.includes` 是 O(n²)，3 万词表下会卡死）；**登记序不变**。
 */
export function salienceTableOf(sources) {
    assertTierSources(sources);
    const forms = [];
    const seen = new Set();
    const push = (form) => {
        if (seen.has(form))
            return;
        seen.add(form);
        forms.push(form);
    };
    for (const entry of sources.lexicon.base.entries)
        push(entry.form);
    for (const record of sources.lexicon.personal.merged)
        push(record.form);
    // 赋义词也要进表：原写法只把它们放进判定序、没放进 forms ⇒ 表里查不到（`personalAssigned` 有值、`assigned` 档却不变）。
    for (const record of sources.lexicon.personal.assigned)
        push(record.form);
    for (const word of sources.keyframe.entries)
        push(word.form);
    for (const word of sources.entityForms ?? [])
        push(word);
    for (const word of sources.functionWords)
        push(word);
    for (const [form] of sources.posTiers ?? [])
        push(form);
    const records = [];
    for (const form of forms) {
        const tier = tierOfUnchecked(sources, form);
        if (tier !== undefined)
            records.push({ form, tier });
    }
    return makeSalienceTable(records);
}
//# sourceMappingURL=token-two-tier.js.map