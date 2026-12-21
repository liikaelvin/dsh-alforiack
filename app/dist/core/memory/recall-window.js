/**
 * core/memory/recall-window.ts —— 〔memory-v2 覆盖版·R9-part1／R13／§4 读取〕
 * **按块开窗（纯函数，零 I/O）**
 *
 * ## 它是什么
 * 所有者定稿（`docs/memory-v2.md`）：
 * - §三：「分类词＝**检索入口**，不是内容摘要」——她看到块头（`2026-11-29 睡前 ｜ 时段 · 12 条`），
 *   想知道「聊了什么」就**按块展开**；
 * - §4「读取：同一时间段只读最粗一级区块；要细节时按 `mergedFrom` 下钻」；
 * - §7「回忆：`recall-window` 增涌现入口；`recall-hits` 只记次数」；
 * - R13「回忆只连线：不增加分数（旧「被想起加分」作废）；命中次数仍记」。
 *
 * ## 本轮改了什么（T4）
 * 1. **条目从索引读**（§1「挂桩、情绪、主动标记、回忆次数、链引用都放索引，按 `ref` 指回区块」）：
 *    块（v8，`blockchain.ts`）只给 `ref/at/text/tokens`；`peg`／`emotion`／`marks`／`recallCount`
 *    一律走 `index-store.ts:indexEntryOf(index, ref)`。索引不给 ⇒ 空值（未挂桩／0 次），**不编**；
 * 2. **去掉 `recall-bonus` 影响**（R13）：有效分不再叠「被想起加分」；`bonus`／`hitCounts` 两个入参
 *    留在类型里**只为过渡期调用点能编译**，**传了也不影响任何分数**（自检里有一条断言钉住这件事）；
 * 3. **读取只取最粗一级**（§4）：候选块＝范围**落在这个时段键里**的块（`blockWithinSegOf`），
 *    再挑其中最粗的一级（年→月→周→天→时段；日键请求而只有时段块 ⇒ 当日各时段都算）；
 * 4. 旧「话题库＋rawRecords」读法（v7）保留为**过渡路径**（`store`），仅在没给 `chain` 时使用；
 *    v7 数据按 §二「旧数据作废」不读不迁移——这条路径是给还没接完线的调用点过渡，T5 接线后删。
 *
 * ## 纪律
 * - **不造值**：原文取不到就记 gap 并跳过，不编句子；分没有就是 `null`；次数来自索引，没有就 0；
 * - **不读盘、不读钟**：块／索引／时刻都由调用方给；
 * - **块键口径同一份**：时段键走 `core/subconscious/daypart.ts:daypartKeyOf`。
 */
import { daypartKeyOf } from '../subconscious/daypart.js';
import { memoryBlockLevelOf } from './blockchain.js';
import { emptyMemoryIndex, indexEntryOf } from './index-store.js';
/** 统一抛法（同仓风格：前缀标模块；不合形状即抛，不兜底）。 */
function fail(message) {
    throw new Error(`[memory-recall] ${message}`);
}
/** §七-2：每块进检索展开上限（条数与词元字数，两个都算硬预算）。 */
export const RECALL_WINDOW_MAX_ENTRIES = 12;
export const RECALL_WINDOW_MAX_CHARS = 120;
/** 时段键形状（`YYYY-MM-DD` 或 `YYYY-MM-DD#时段名`）。 */
const SEG_PATTERN = /^\d{4}-\d{2}-\d{2}(#[^\s#]+)?$/;
/**
 * 〔memory-v2·R9-part2〕**一句话是不是块键**（`2026-11-29#睡前`／`2026-11-29`）。
 *
 * 检索往返要用它分流：她按块翻的时候，`queries` 里的那一条就是块键原文
 * （§三「分类词＝检索入口」——块头行怎么写，她就怎么翻）。
 */
export function isBlockKeyOf(text) {
    return typeof text === 'string' && SEG_PATTERN.test(text.trim());
}
/** 日键部分（`2026-11-29#睡前` ⇒ `2026-11-29`）。 */
function dayKeyOfSeg(seg) {
    const at = seg.indexOf('#');
    return at < 0 ? seg : seg.slice(0, at);
}
/** 层级粗细（年最粗）。 */
const LEVEL_COARSENESS = Object.freeze({
    年: 5, 月: 4, 周: 3, 天: 2, 时段: 1,
});
/**
 * **块的范围是否完全落在这个时段键里**（§4 读取口径：同一时间段只取最粗一级）。
 * - 目标带时段名（`2026-11-29#睡前`）：只有 `level=时段` 且 `seg` 逐字相同的那块落得进去；
 * - 目标是日键（`2026-11-29`）：`level=时段`（当日某个时段）或 `level=天` 且日键相同的块；
 * - 周／月／年 块覆盖面比一个「时段／日」请求更宽 ⇒ 不算落得进去（要它们就直接用它的键去读）。
 */
export function blockWithinSegOf(block, seg) {
    if (typeof seg !== 'string' || !SEG_PATTERN.test(seg))
        fail(`seg 须为 YYYY-MM-DD 或 YYYY-MM-DD#时段名：${JSON.stringify(seg)}`);
    const level = memoryBlockLevelOf(block.level, 'blockWithinSegOf 的 level');
    if (seg.includes('#'))
        return level === '时段' && block.seg === seg;
    if (level === '时段' || level === '天')
        return dayKeyOfSeg(block.seg) === seg && (level === '天' ? block.seg === seg : true);
    return false;
}
/**
 * 该时段键要读的块（§4「同一时间段只读最粗一级」）：
 * 先取范围落得进去的块，再取其中**最粗**的一级（同一级可能多块，例如日键请求而只有时段块 ⇒ 当天各时段都算）。
 */
function blocksForSegOf(chain, seg) {
    const within = chain.filter((block) => blockWithinSegOf(block, seg));
    if (within.length === 0)
        return Object.freeze([]);
    let coarsest = within[0].level;
    for (const block of within)
        if (LEVEL_COARSENESS[block.level] > LEVEL_COARSENESS[coarsest])
            coarsest = block.level;
    return Object.freeze(within.filter((block) => block.level === coarsest));
}
/** 行类型标签（v8 块条目 text 是整行原文；渲染要拆出「谁说的」）。 */
const LINE_PREFIXES = Object.freeze([
    { kind: 'user', pattern: /^用户：/u },
    { kind: 'analysis', pattern: /^角色\[分析\]：/u },
    { kind: 'recall', pattern: /^角色\[回忆\]：/u },
    { kind: 'work', pattern: /^角色\[工作：([^\[\]]*)\]$/u },
    { kind: 'her', pattern: /^角色：(?!\[)/u },
]);
/** 整行原文 → `{speaker, text}`（不认识的形状 ⇒ speaker `''`、text 原样，不猜行类型）。 */
function splitLineOf(lineText) {
    for (const { kind, pattern } of LINE_PREFIXES) {
        const found = pattern.exec(lineText);
        if (found === null)
            continue;
        if (kind === 'work')
            return { speaker: 'work', text: `工作：${found[1] ?? ''}` };
        return { speaker: kind, text: lineText.slice(found[0].length) };
    }
    return { speaker: '', text: lineText };
}
/** v8 读法：块给原文，索引给可变数据。 */
function readFromBlocks(input) {
    const chain = input.chain ?? [];
    if (!Array.isArray(chain))
        fail(`chain 须为数组：${JSON.stringify(chain)}`);
    const index = input.index ?? emptyMemoryIndex();
    const seg = input.seg;
    const blocks = blocksForSegOf(chain, seg);
    if (blocks.length === 0) {
        return Object.freeze({
            seg,
            found: false,
            block: null,
            entries: Object.freeze([]),
            chars: 0,
            orderedBy: 'time',
            scoreSource: 'none',
            source: 'blocks',
            droppedByBudget: 0,
            gaps: Object.freeze([`这个时间段没有任何块（链上没有覆盖 ${seg} 的块；不编）`]),
        });
    }
    const rows = [];
    const gaps = [];
    let order = 0;
    for (const block of blocks) {
        block.entries.forEach((entry) => {
            order += 1;
            // 〔2026-12-01 真库实测〕乱码原文（U+FFFD 一片）不摆进回忆：不把错的当真（与改前 T10 同一条纪律）。
            if (entry.text.includes('\uFFFD')) {
                gaps.push(`${entry.ref}：原文含乱码（U+FFFD）⇒ 不摆进回忆（不把错的当真）`);
                return;
            }
            const variable = indexEntryOf(index, entry.ref);
            const { speaker, text } = splitLineOf(entry.text);
            rows.push({
                at: entry.at,
                order,
                entry: Object.freeze({
                    ref: entry.ref,
                    peg: variable.pegs.length === 0 ? '' : variable.pegs[0],
                    // R13：分只来自索引里的情绪权重（R12）；块里没有分，也不再有「被想起加分」。
                    score: variable.emotion > 0 ? variable.emotion : null,
                    baseScore: null,
                    recallHits: variable.recallCount,
                    segmentId: block.seg,
                    sentenceIdx: order,
                    text,
                    speaker,
                    lineText: entry.text,
                    emotion: variable.emotion,
                    marks: variable.marks,
                    pegged: variable.pegs.length > 0,
                }),
            });
        });
    }
    if (rows.length === 0)
        gaps.push(`块 ${blocks.map((block) => block.id).join('｜')} 里一条条目都没有 ⇒ 不编内容`);
    const hasScore = rows.length > 0 && rows.every((row) => row.entry.score !== null);
    const orderedBy = hasScore ? 'score' : 'time';
    const sorted = [...rows].sort((left, right) => {
        if (hasScore) {
            const scoreGap = (right.entry.score ?? 0) - (left.entry.score ?? 0);
            if (scoreGap !== 0)
                return scoreGap;
        }
        if (left.at !== right.at)
            return right.at - left.at;
        if (left.order !== right.order)
            return right.order - left.order;
        return left.entry.ref < right.entry.ref ? -1 : left.entry.ref > right.entry.ref ? 1 : 0;
    }).map((row) => row.entry);
    const kept = trimByBudget(sorted, input.maxEntries, input.maxChars);
    const first = blocks[0];
    return Object.freeze({
        seg,
        found: kept.entries.length > 0,
        block: Object.freeze({ id: first.id, level: first.level, seg: first.seg }),
        entries: Object.freeze(kept.entries),
        chars: kept.chars,
        orderedBy,
        scoreSource: hasScore ? 'index-emotion' : 'none',
        source: 'blocks',
        droppedByBudget: rows.length - kept.entries.length,
        gaps: Object.freeze(gaps),
    });
}
/** 预算裁剪（条数与字数都算硬上限；超字数的那条跳过、继续找短的）。 */
function trimByBudget(rows, maxEntriesRaw, maxCharsRaw) {
    const maxEntries = maxEntriesRaw ?? RECALL_WINDOW_MAX_ENTRIES;
    const maxChars = maxCharsRaw ?? RECALL_WINDOW_MAX_CHARS;
    const kept = [];
    let chars = 0;
    for (const row of rows) {
        if (kept.length >= maxEntries)
            break;
        const next = chars + row.text.length;
        if (next > maxChars)
            continue;
        kept.push(row);
        chars = next;
    }
    return { entries: Object.freeze(kept), chars };
}
/** v7 过渡读法（旧话题库＋rawRecords；`bonus` 已不再参与）。 */
function readFromStore(input) {
    const store = input.store;
    if (store === null || typeof store !== 'object' || !Array.isArray(store.pegs))
        fail('store.pegs 须为数组');
    if (store.unpegged === null || typeof store.unpegged !== 'object' || !Array.isArray(store.unpegged.items)) {
        fail('store.unpegged.items 须为数组');
    }
    const seg = input.seg;
    const gaps = [];
    const offset = input.utcOffsetHours;
    const keyOf = (epochSeconds) => (offset === undefined ? daypartKeyOf(epochSeconds) : daypartKeyOf(epochSeconds, offset)).key;
    const conversationAtOf = new Map();
    const sentenceIndex = new Map();
    for (const record of store.rawRecords ?? []) {
        const index = new Map();
        for (const sentence of record.sentences ?? []) {
            index.set(sentence.idx, sentence);
            if (typeof sentence.t !== 'number' || !Number.isFinite(sentence.t))
                continue;
            const seen = conversationAtOf.get(record.segmentId);
            if (seen === undefined || sentence.t < seen)
                conversationAtOf.set(record.segmentId, sentence.t);
        }
        sentenceIndex.set(record.segmentId, index);
    }
    const candidates = [];
    const scoreByRef = new Map();
    for (const block of store.blocks ?? []) {
        for (const row of block.entries ?? []) {
            if (typeof row.ref !== 'string' || row.ref === '')
                continue;
            if (typeof row.score !== 'number' || !Number.isFinite(row.score))
                continue;
            scoreByRef.set(row.ref, row.score);
        }
    }
    const collect = (entry, peg) => {
        if (entry === null || typeof entry !== 'object')
            fail(`条目须为对象：${JSON.stringify(entry)}`);
        if (typeof entry.segmentId !== 'string' || entry.segmentId === '')
            fail(`条目缺 segmentId：${JSON.stringify(entry)}`);
        if (!Array.isArray(entry.sentences))
            fail(`条目 sentences 须为数组：${JSON.stringify(entry.sentences)}`);
        const atSeconds = conversationAtOf.get(entry.segmentId) ?? (Number.isFinite(entry.at) ? entry.at / 1000 : null);
        if (atSeconds === null) {
            gaps.push(`${entry.segmentId}：既没有原始记录也没有 at ⇒ 算不出属于哪个块（跳过，不猜）`);
            return;
        }
        if (keyOf(atSeconds) !== seg)
            return;
        const fromBlock = scoreByRef.get(`${entry.segmentId}#${entry.sentences.join(',')}`);
        const entryWithScore = fromBlock === undefined || (typeof entry.score === 'number' && Number.isFinite(entry.score))
            ? entry
            : Object.freeze({ ...entry, score: fromBlock });
        candidates.push({ entry: entryWithScore, peg, order: atSeconds });
    };
    for (const node of store.pegs) {
        if (node === null || typeof node !== 'object' || !Array.isArray(node.entries)) {
            fail(`桩结点形状不对：${JSON.stringify(node)}`);
        }
        for (const entry of node.entries)
            collect(entry, typeof node.peg === 'string' ? node.peg : '');
    }
    for (const entry of store.unpegged.items)
        collect(entry, '');
    for (const entry of store.tooGenericPool?.items ?? [])
        collect(entry, '');
    if (candidates.length === 0) {
        return Object.freeze({
            seg,
            found: false,
            block: null,
            entries: Object.freeze([]),
            chars: 0,
            orderedBy: 'time',
            scoreSource: 'none',
            source: 'store',
            droppedByBudget: 0,
            gaps: Object.freeze([`这个块里没有任何条目（库里没有 ${seg} 的记录；不编）`]),
        });
    }
    const flat = [];
    for (const candidate of candidates) {
        const index = sentenceIndex.get(candidate.entry.segmentId);
        candidate.entry.sentences.forEach((sentenceIdx) => {
            const sentence = index?.get(sentenceIdx);
            if (sentence === undefined) {
                gaps.push(`${candidate.entry.segmentId}#${String(sentenceIdx)}：原始记录里没有这句 ⇒ 不编原文，跳过`);
                return;
            }
            if (sentence.text.includes('\uFFFD')) {
                gaps.push(`${candidate.entry.segmentId}#${String(sentenceIdx)}：原文含乱码（U+FFFD）⇒ 不摆进回忆（不把错的当真）`);
                return;
            }
            const rawScore = candidate.entry.score;
            const ref = `${candidate.entry.segmentId}#${String(sentenceIdx)}`;
            const baseScore = typeof rawScore === 'number' && Number.isFinite(rawScore) ? rawScore : null;
            flat.push(Object.freeze({
                ref,
                peg: candidate.peg,
                // R13：分就是块里的 base 分，不再叠「被想起加分」。
                score: baseScore,
                baseScore,
                recallHits: 0,
                segmentId: candidate.entry.segmentId,
                sentenceIdx,
                text: sentence.text,
                speaker: typeof sentence.speaker === 'string' ? sentence.speaker : '',
                lineText: '',
            }));
        });
    }
    const hasScore = flat.every((entry) => entry.score !== null) && flat.length > 0;
    const sorted = [...flat].sort((a, b) => {
        if (hasScore) {
            const scoreGap = (b.score ?? 0) - (a.score ?? 0);
            if (scoreGap !== 0)
                return scoreGap;
        }
        const leftOrder = (conversationAtOf.get(a.segmentId) ?? 0) + a.sentenceIdx / 1000;
        const rightOrder = (conversationAtOf.get(b.segmentId) ?? 0) + b.sentenceIdx / 1000;
        if (leftOrder !== rightOrder)
            return rightOrder - leftOrder;
        return a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0;
    });
    const kept = trimByBudget(sorted, input.maxEntries, input.maxChars);
    return Object.freeze({
        seg,
        found: kept.entries.length > 0,
        block: null,
        entries: Object.freeze(kept.entries),
        chars: kept.chars,
        orderedBy: hasScore ? 'score' : 'time',
        scoreSource: hasScore ? 'block-score' : 'none',
        source: 'store',
        droppedByBudget: flat.length - kept.entries.length,
        gaps: Object.freeze(gaps),
    });
}
/**
 * **按块开窗**：把「这个时间段里有哪些条目、原句是什么」取出来，按预算裁到 §七-2 的上限。
 *
 * 给了 `chain` ⇒ v8 读法（块给原文，索引给挂桩／情绪／标记／次数；只读覆盖该段的最粗一级块）；
 * 没给 `chain` ⇒ v7 过渡读法（旧话题库＋`rawRecords`，T5 接线后删）。
 * 两种读法**都不再加「被想起加分」**（R13）。
 */
export function recallWindowOf(input) {
    if (input === null || typeof input !== 'object')
        fail('入参须为对象');
    const { seg } = input;
    if (typeof seg !== 'string' || !SEG_PATTERN.test(seg))
        fail(`seg 须为 YYYY-MM-DD 或 YYYY-MM-DD#时段名：${JSON.stringify(seg)}`);
    const maxEntries = input.maxEntries ?? RECALL_WINDOW_MAX_ENTRIES;
    const maxChars = input.maxChars ?? RECALL_WINDOW_MAX_CHARS;
    if (!Number.isInteger(maxEntries) || maxEntries < 1)
        fail(`maxEntries 须为 ≥1 的整数：${JSON.stringify(maxEntries)}`);
    if (!Number.isInteger(maxChars) || maxChars < 1)
        fail(`maxChars 须为 ≥1 的整数：${JSON.stringify(maxChars)}`);
    return input.chain === undefined ? readFromStore(input) : readFromBlocks(input);
}
/** 把一次开窗排成给提示词用的几行（§10.9「细节靠回忆」；不造句子，只摆原文。）。 */
export function recallWindowLinesOf(reading) {
    if (!reading.found)
        return Object.freeze([`（${reading.seg} 里什么都没找到）`]);
    return Object.freeze(reading.entries.map((entry) => {
        const who = entry.speaker === 'user' ? '你'
            : entry.speaker === 'her' ? '蓝安安'
                : entry.speaker === '' ? '' : entry.speaker;
        const peg = entry.peg === '' ? '未挂桩' : entry.peg;
        return who === '' ? `${entry.text}（${peg}）` : `${who}：${entry.text}（${peg}）`;
    }));
}
//# sourceMappingURL=recall-window.js.map