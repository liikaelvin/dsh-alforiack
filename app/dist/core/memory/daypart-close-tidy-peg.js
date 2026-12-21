/**
 * core/memory/daypart-close-tidy-peg.ts —— **整理之后那两步的纯函数**：挂桩 ⇒ 索引写单（`pegIndexWritesOf`），
 * 本段块条目 ⇒ 段点材料（`segmentLineFactsOf`）。只看数据、不碰块、不判「是不是事件」。
 */
import { fail, requireText, requireAtOf } from './daypart-close-tidy-guards.js';
/**
 * **R3 挂桩 ⇒ 只写索引**：把整理落下的桩，按 `ref` 折成索引写单。
 *
 * 口径（`docs/memory-v2.md` §1／R3）：
 * - 整理给的是「桩 ＋ 段键 ＋ 句序号」（`topic-store.ts` 的 entry 形状）；
 * - 块里一条条目的 ref 是 `raw#<seg>#<序号>`（`pack.ts` 的取料，序号＝该段内按时刻升序的位置，1 起）；
 * - 于是「句序号 n」对应 ref `raw#<seg>#n`——**只在这个 ref 真在块里时**才算数：
 *   块里没有这个 ref（句序号越界／段对不上）⇒ 进 `gaps`，**不猜、不补**。
 * - 本函数**不碰块**（块只追加不可改）：出的是索引写单，块哈希因此一字不变。
 */
export function pegIndexWritesOf(input) {
    const seg = requireText(input.seg, 'pegIndexWritesOf.seg');
    if (!Array.isArray(input.pegs))
        fail(`pegIndexWritesOf.pegs 须为数组：${JSON.stringify(input.pegs)}`);
    if (!Array.isArray(input.blockEntries))
        fail(`pegIndexWritesOf.blockEntries 须为数组：${JSON.stringify(input.blockEntries)}`);
    const known = new Set(input.blockEntries.map((entry) => entry.ref));
    const writes = [];
    const gaps = [];
    for (const node of input.pegs) {
        const peg = requireText(node.peg, 'pegIndexWritesOf.pegs[].peg');
        if (!Array.isArray(node.entries))
            fail(`桩 ${peg} 的 entries 须为数组：${JSON.stringify(node.entries)}`);
        for (const entry of node.entries) {
            if (typeof entry.segmentId !== 'string')
                fail(`桩 ${peg} 的 entry.segmentId 须为字符串：${JSON.stringify(entry.segmentId)}`);
            if (entry.segmentId !== seg)
                continue;
            if (!Array.isArray(entry.sentences))
                fail(`桩 ${peg} 的 entry.sentences 须为数组：${JSON.stringify(entry.sentences)}`);
            for (const sentence of entry.sentences) {
                if (!Number.isInteger(sentence) || sentence < 1) {
                    fail(`桩 ${peg} 的句序号须为 ≥1 的整数：${JSON.stringify(sentence)}`);
                }
                const ref = `raw#${seg}#${String(sentence)}`;
                if (!known.has(ref)) {
                    gaps.push(`桩 ${peg} 的句序号 ${String(sentence)} 在块 ${seg} 里没有对应 ref（${ref} 不在块里）`);
                    continue;
                }
                writes.push(Object.freeze({ ref, peg }));
            }
        }
    }
    return Object.freeze({
        writes: Object.freeze(writes),
        gaps: Object.freeze(gaps),
    });
}
/**
 * **R6 期待段点材料**：本段的块条目 ⇒ 判段点要的 `{ref, at, text}` 列表（按 `at` 升序）。
 *
 * 只搬数据，不判「是不是事件」（那是整理者的事，见 `adapters/expectation-chain-wire.ts`）。
 * 空块 ⇒ 空数组（不编一行去凑）。
 */
export function segmentLineFactsOf(blockEntries) {
    if (!Array.isArray(blockEntries))
        fail(`segmentLineFactsOf.blockEntries 须为数组：${JSON.stringify(blockEntries)}`);
    return Object.freeze(blockEntries
        .map((entry) => Object.freeze({
        ref: requireText(entry.ref, 'segmentLineFactsOf[].ref'),
        at: requireAtOf(entry.at),
        text: requireText(entry.text, 'segmentLineFactsOf[].text'),
    }))
        .sort((left, right) => left.at - right.at));
}
//# sourceMappingURL=daypart-close-tidy-peg.js.map