/**
 * core/memory/blockchain.ts —— 〔memory-v2·V2 覆盖版〕**记忆块 v8 ＋ 哈希链（纯函数，零 I/O）**
 *
 * ## 它是什么
 * 设计唯一权威 `docs/memory-v2.md`（覆盖版）§1／§3-R1／R16／§7：
 * ```
 * Block：id, level(时段/天/周/月/年), seg, span?{from,to}, entries[], prevHash, hash, mergedFrom[]
 * Entry：ref, at, text?, tokens, level        ← 块里**只有**这些字段
 *        空白块（entries:[]）可带 span：任意跨度的连续空白压成一个占位索引；span 只允许时段层。
 * ```
 * 「不可改的只有区块内容。**挂桩、情绪、主动标记、回忆次数、链引用都放索引／账本，按 `ref` 指回区块**」
 * ⇒ 块里**没有** `peg`／`score`／`emotion`／`mark`／`recallCount`：那些在 `memory-index`（`core/memory/index-store.ts`）。
 * 这是「合并不改变区块内容」与「只追加」的前提。
 *
 * ## 与旧形状（v7）的关系
 * 旧块形状（`seg/types/entries[{ref,peg,score,tokens}]`）**作废**：`docs/plan-memory-v2-override.md` §二
 * 「旧数据不读、不迁移」，`[memory-chain]` 不再认没有 `id/level/mergedFrom` 的块（`verifyChain` 必红）。
 *
 * ## 哈希口径（本件的实现选择，文档未规定算法）
 * - **规范化序列化**：对象键排序、数组保持原序、数字用 `String(n)` ⇒「同样的内容、不同的键插入顺序」
 *   得到**同一串**，于是同一块永远同一个 hash；
 * - `hash = sha256(canonical(块体))`，块体＝`{level, seg, span?, entries, prevHash, mergedFrom}`（**含 `prevHash`**，
 *   空白跨度块也把 `span` 算进去）；
 * - `id` **由 hash 派生**（`blk:` ＋ hash 前 16 位）：id 不进块体（否则自指），但「同一块永远同一个 id」，
 *   合并且 `mergedFrom[]` 引用旧块 id 时不受插入顺序影响；
 * - **创世**：第一块的 `prevHash` ＝ 64 个 `0`（`GENESIS_PREV_HASH`）。
 *
 * ## 纪律
 * - **本件不读盘、不写盘、不读时钟**（形状与算术归 core；I/O 归 `adapters/topic-store-file.ts`）；
 * - **不兜底**：不合形状一律抛（带 `[memory-chain]` 前缀），不静默修、不补默认；
 * - **追加不可改**：`appendBlock` 只接在链尾；**同一层级**的下一个起点必须严格晚于链尾的结束坐标
 *   （普通块结束＝`seg`，空白跨度块结束＝`span.to`），跨度覆盖区间内不可再插新块；
 *   要粗块（天／周／月／年）时 `seg` 变成更短的日键，所以「严格递增」只对**同层级**成立；
 * - `verifyChain` 对「改了一个字」「断链」「`mergedFrom` 指向链上不存在的块」「id 与 hash 不符」都必须报红。
 */
import { createHash } from 'node:crypto';
import { compareDaypartKeys } from '../subconscious/daypart.js';
/** 统一抛法（同仓风格：前缀标模块；本件只在不合形状时抛，不兜底）。 */
function fail(message) {
    throw new Error(`[memory-chain] ${message}`);
}
/** 同层级的段键时间比较：日期在前；`时段` 层再按时段名的时间顺序。 */
export function compareSegChronology(level, a, b) {
    if (level !== '时段')
        return a < b ? -1 : a > b ? 1 : 0;
    return compareDaypartKeys(a, b);
}
/** 创世块的 `prevHash`（第一块没有上一块）：64 个 `0`。 */
export const GENESIS_PREV_HASH = '0'.repeat(64);
/** 块层级（§1「level(时段/天/周/月/年)」；一字不改，不新增层级）。 */
export const MEMORY_BLOCK_LEVELS = Object.freeze(['时段', '天', '周', '月', '年']);
/** 追加时**省略 `level`** 的缺省值：R1「时段收尾 ⇒ 新区块（level=时段）」。 */
export const DEFAULT_BLOCK_LEVEL = '时段';
// ─────────────────────────────────────────────────────────────────────────────
// 规范化序列化（确定性哈希的地基）
// ─────────────────────────────────────────────────────────────────────────────
/** 数字的稳定文本形式（含 `-0`；`NaN`／`±Infinity` 显式写出，不落进 JSON 的 `null`）。 */
export function canonicalNumber(value) {
    if (Number.isNaN(value))
        return 'NaN';
    if (value === Number.POSITIVE_INFINITY)
        return 'Infinity';
    if (value === Number.NEGATIVE_INFINITY)
        return '-Infinity';
    if (Object.is(value, -0))
        return '-0';
    return String(value);
}
/**
 * **规范化 JSON**：对象键按码点排序，数组保原序，数字走 `canonicalNumber`。
 * 同一个内容、不同的键插入顺序 ⇒ 同一个串（于是同一个 hash）。
 */
export function canonicalJsonOf(value) {
    if (value === null)
        return 'null';
    if (typeof value === 'number')
        return canonicalNumber(value);
    if (typeof value === 'boolean')
        return value ? 'true' : 'false';
    if (typeof value === 'string')
        return JSON.stringify(value);
    if (Array.isArray(value)) {
        return `[${value.map((item) => canonicalJsonOf(item)).join(',')}]`;
    }
    if (typeof value === 'object') {
        const bag = value;
        const keys = Object.keys(bag).filter((key) => bag[key] !== undefined).sort();
        return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJsonOf(bag[key])}`).join(',')}}`;
    }
    fail(`不能规范化的值（${typeof value}）：${String(value)}`);
}
// ─────────────────────────────────────────────────────────────────────────────
// 形状校验（不合形状一律抛，不修不补）
// ─────────────────────────────────────────────────────────────────────────────
/** 时段键的形状：`YYYY-MM-DD` 或 `YYYY-MM-DD#时段名`（与 `daypartKeyOf().key` 同形）。 */
const SEG_PATTERN = /^\d{4}-\d{2}-\d{2}(#[^\s#]+)?$/;
/** 一个值是不是合法层级。 */
export function isMemoryBlockLevel(value) {
    return typeof value === 'string' && MEMORY_BLOCK_LEVELS.includes(value);
}
/** 层级校验（不合⇒抛，点名）。 */
export function memoryBlockLevelOf(value, where) {
    if (!isMemoryBlockLevel(value)) {
        fail(`${where} 的 level 须是 ${MEMORY_BLOCK_LEVELS.join('｜')} 之一：${JSON.stringify(value)}`);
    }
    return value;
}
/** 一条条目的形状校验（返回冻结后的副本，不改入参）。 */
export function memoryBlockEntryOf(raw) {
    if (raw === null || typeof raw !== 'object')
        fail(`条目须为对象：${JSON.stringify(raw)}`);
    if (typeof raw.ref !== 'string' || raw.ref.trim() === '') {
        fail(`条目缺 ref（引用键必须非空）：${JSON.stringify(raw)}`);
    }
    if (typeof raw.at !== 'number' || !Number.isFinite(raw.at)) {
        fail(`条目 at 须为有限数（epoch 秒）：${JSON.stringify(raw)}`);
    }
    if (typeof raw.text !== 'string' || raw.text.trim() === '') {
        fail(`条目 text 须为非空串（不编空行）：${JSON.stringify(raw)}`);
    }
    if (!Array.isArray(raw.tokens))
        fail(`条目 tokens 须为数组：${JSON.stringify(raw)}`);
    const tokens = raw.tokens.map((token) => {
        if (typeof token !== 'string' || token.trim() === '') {
            fail(`条目 tokens 里有空串或非字符串：${JSON.stringify(raw.tokens)}`);
        }
        return token;
    });
    const level = raw.level === undefined ? DEFAULT_BLOCK_LEVEL : memoryBlockLevelOf(raw.level, `条目 ${raw.ref}`);
    return Object.freeze({
        ref: raw.ref,
        at: raw.at,
        text: raw.text,
        tokens: Object.freeze(tokens),
        level,
    });
}
/** 块体的形状校验（`level`／`mergedFrom` 可省略；省略 `mergedFrom` ＝空数组）。 */
export function memoryBlockDraftOf(raw) {
    if (raw === null || typeof raw !== 'object')
        fail(`块体须为对象：${JSON.stringify(raw)}`);
    if (typeof raw.seg !== 'string' || !SEG_PATTERN.test(raw.seg)) {
        fail(`seg 须为 YYYY-MM-DD 或 YYYY-MM-DD#时段名：${JSON.stringify(raw.seg)}`);
    }
    const level = raw.level === undefined ? DEFAULT_BLOCK_LEVEL : memoryBlockLevelOf(raw.level, `块 seg=${raw.seg}`);
    if (!Array.isArray(raw.entries))
        fail(`entries 须为数组：${JSON.stringify(raw.entries)}`);
    const entries = raw.entries.map((entry) => memoryBlockEntryOf(entry));
    const mergedFrom = raw.mergedFrom === undefined
        ? Object.freeze([])
        : (() => {
            if (!Array.isArray(raw.mergedFrom))
                fail(`mergedFrom 须为数组或省略：${JSON.stringify(raw.mergedFrom)}`);
            const ids = [];
            for (const id of raw.mergedFrom) {
                if (typeof id !== 'string' || id.trim() === '') {
                    fail(`mergedFrom 里有空串或非字符串：${JSON.stringify(raw.mergedFrom)}`);
                }
                if (ids.includes(id))
                    fail(`mergedFrom 里同一个块 id 出现两次：${JSON.stringify(id)}`);
                ids.push(id);
            }
            return Object.freeze(ids);
        })();
    let span;
    if (raw.span !== undefined) {
        if (raw.span === null || typeof raw.span !== 'object')
            fail(`span 须为 {from,to}：${JSON.stringify(raw.span)}`);
        const { from, to } = raw.span;
        const DAYPART_KEY = /^\d{4}-\d{2}-\d{2}#[^\s#]+$/u;
        if (typeof from !== 'string' || !DAYPART_KEY.test(from)
            || typeof to !== 'string' || !DAYPART_KEY.test(to)) {
            fail(`span.from/to 须为 YYYY-MM-DD#时段名：${JSON.stringify(raw.span)}`);
        }
        if (level !== '时段')
            fail(`span 只允许时段层空白块（level=${level}）`);
        if (entries.length !== 0)
            fail(`span 只允许空白块（entries 必须为空）：${JSON.stringify(raw.span)}`);
        if (from !== raw.seg)
            fail(`span.from 必须等于 seg：seg=${raw.seg} / from=${from}`);
        if (compareDaypartKeys(from, to) > 0)
            fail(`span.from 不能晚于 span.to：${JSON.stringify(raw.span)}`);
        span = Object.freeze({ from, to });
    }
    return Object.freeze({
        seg: raw.seg,
        level,
        entries: Object.freeze(entries),
        mergedFrom,
        ...(span === undefined ? {} : { span }),
    });
}
/** `hash` 的取料：`sha256(canonical(块体))`，十六进制 64 位。 */
export function memoryBlockHashOf(body) {
    const canonical = canonicalJsonOf({
        level: body.level,
        seg: body.seg,
        entries: body.entries,
        mergedFrom: body.mergedFrom,
        ...(body.span === undefined ? {} : { span: body.span }),
        prevHash: body.prevHash,
    });
    return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
/** 块 id 的取料：`blk:` ＋ hash 前 16 位（由 hash 派生 ⇒ 同一块同一 id）。 */
export function blockIdOfHash(hash) {
    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash))
        fail(`hash 须为 64 位十六进制串：${JSON.stringify(hash)}`);
    return `blk:${hash.slice(0, 16)}`;
}
/** 链尾 hash（空链 ⇒ 创世值）。 */
export function headHashOf(chain) {
    return chain.length === 0 ? GENESIS_PREV_HASH : chain[chain.length - 1].hash;
}
/** 链上有没有这个 `seg` 的块（同段只许一块；打包靠它判「这段已经打包过了」）。 */
export function blockOfSeg(chain, seg) {
    for (const block of chain)
        if (block.seg === seg)
            return block;
    return null;
}
/** 链上全部块 id（`mergedFrom` 的合法性按它判）。 */
export function blockIdsOf(chain) {
    return Object.freeze(chain.map((block) => block.id));
}
/**
 * **追加一块**（照 §3-R1「时段收尾 ⇒ 新区块，追加链」）：
 * - `prevHash` 自动接链尾（空链 ⇒ 创世值）；`id` 由 hash 派生；
 * - **同一层级**的 `seg` 必须严格大于链尾同层级块的 `seg`（同一时段不许再追一块；旧块一个字都不许动）；
 *   粗块（`天/周/月/年`）的 `seg` 是更短的日键，所以「严格递增」只对同层级比较；
 * - `mergedFrom` 引用的块 id 必须**已经在链上**（合并只能引用既有的块，不许凭空造来源）；
 * - 返回**新数组**，入参链原样不动（冻结）。
 */
export function appendBlock(chain, draft) {
    if (!Array.isArray(chain))
        fail(`chain 须为数组：${JSON.stringify(chain)}`);
    const body = memoryBlockDraftOf(draft);
    const known = new Set(chain.map((block) => block.id));
    for (const id of body.mergedFrom) {
        if (!known.has(id))
            fail(`mergedFrom 指向链上不存在的块 id：${JSON.stringify(id)}（合并只能引用既有的块）`);
    }
    const tail = chain.length === 0 ? null : chain[chain.length - 1];
    if (tail !== null) {
        if (tail.seg === body.seg && tail.level === body.level) {
            fail(`同一时段同一层级不许再追加一块（追加即不可改）：seg=${body.seg} level=${body.level}`);
        }
        for (let index = chain.length - 1; index >= 0; index -= 1) {
            const seen = chain[index];
            if (seen.level !== body.level)
                continue;
            const seenEnd = seen.span === undefined ? seen.seg : seen.span.to;
            if (!(compareSegChronology(body.level, body.seg, seenEnd) > 0)) {
                fail(`同层级的 seg 必须严格晚于该层级已有的最后一个块（只许往时间后面追加）：`
                    + `新 ${body.seg} / 已有 ${seenEnd}（level=${body.level}）`);
            }
            break;
        }
    }
    const prevHash = headHashOf(chain);
    const hash = memoryBlockHashOf({ ...body, prevHash });
    const block = Object.freeze({
        id: blockIdOfHash(hash),
        level: body.level,
        seg: body.seg,
        ...(body.span === undefined ? {} : { span: body.span }),
        entries: body.entries,
        prevHash,
        hash,
        mergedFrom: body.mergedFrom,
    });
    return Object.freeze({ chain: Object.freeze([...chain, block]), block });
}
/** 从零建链（逐块追加；顺序错／形状错都抛）。 */
export function buildChainOf(drafts) {
    let chain = Object.freeze([]);
    for (const draft of drafts)
        chain = appendBlock(chain, draft).chain;
    return chain;
}
/**
 * **校验整条链**（§8「打包：块链断则抛」／「挂桩不改块内容（块哈希前后相同）」）：
 * 逐块查六件事，**不短路**（一处坏不代表后面没坏）：
 * 1. `prevHash` 是否等于前一块的 `hash`（第一块必须＝创世值）⇒ 断链；
 * 2. `hash` 是否等于重算值 ⇒ 改了内容没改 hash；
 * 3. `id` 是否等于 `blk:` ＋ hash 前 16 位 ⇒ id 被改过／搬过；
 * 4. 同层级 `seg` 是否严格递增 ⇒ 插入／换序；
 * 5. `mergedFrom` 是否都指向**本块之前**已出现的块 id ⇒ 凭空造来源／自引；
 * 6. 块体形状是否仍合法（条目／层级被改坏）。
 */
export function verifyChain(chain) {
    if (!Array.isArray(chain))
        fail(`chain 须为数组：${JSON.stringify(chain)}`);
    const red = [];
    const ids = [];
    let previousHash = GENESIS_PREV_HASH;
    const lastSegByLevel = new Map();
    chain.forEach((block, index) => {
        const where = `第 ${String(index + 1)} 块（seg=${String(block?.seg)}）`;
        if (block === null || typeof block !== 'object') {
            red.push(`${where}：不是对象`);
            return;
        }
        if (block.prevHash !== previousHash) {
            red.push(`${where}：prevHash=${String(block.prevHash)} 与上一块 hash=${previousHash} 不等（断链）`);
        }
        let body;
        try {
            const shape = memoryBlockDraftOf(block);
            body = { ...shape, prevHash: block.prevHash };
        }
        catch (error) {
            red.push(`${where}：块体形状不合法（${error instanceof Error ? error.message : String(error)}）`);
            previousHash = block.hash;
            if (typeof block.id === 'string')
                ids.push(block.id);
            return;
        }
        const recomputed = memoryBlockHashOf(body);
        if (block.hash !== recomputed) {
            red.push(`${where}：hash=${String(block.hash)} 与重算值=${recomputed} 不等（内容被改过）`);
        }
        if (block.id !== blockIdOfHash(block.hash)) {
            red.push(`${where}：id=${String(block.id)} 与「blk:＋hash 前 16 位」不符（id 被改过或块被搬过）`);
        }
        for (const sourceId of body.mergedFrom) {
            if (!ids.includes(sourceId)) {
                red.push(`${where}：mergedFrom 指向本块之前不存在的块 id=${JSON.stringify(sourceId)}（合并来源不合法）`);
            }
        }
        const lastSeg = lastSegByLevel.get(body.level);
        if (lastSeg !== undefined && !(compareSegChronology(body.level, body.seg, lastSeg) > 0)) {
            red.push(`${where}：同层级 seg 未严格晚于前块（${lastSeg} → ${body.seg}，level=${body.level}；只许往时间后面追加）`);
        }
        lastSegByLevel.set(body.level, body.span === undefined ? body.seg : body.span.to);
        ids.push(block.id);
        previousHash = block.hash;
    });
    return Object.freeze({
        ok: red.length === 0,
        red: Object.freeze(red),
        blocks: chain.length,
        headHash: headHashOf(chain),
        ids: Object.freeze(ids),
    });
}
/** 块头行（§2 的渲染口径）：`2026-11-29 睡前 ｜ 时段 · 12 条`。 */
export function blockHeaderLineOf(block) {
    if (block.span !== undefined) {
        return `${block.span.from} → ${block.span.to} ｜ ${block.level} · ${String(block.entries.length)} 条`;
    }
    const [dayKey = '', daypart = ''] = block.seg.split('#');
    const when = daypart === '' ? dayKey : `${dayKey} ${daypart}`;
    return `${when} ｜ ${block.level} · ${String(block.entries.length)} 条`;
}
//# sourceMappingURL=blockchain.js.map