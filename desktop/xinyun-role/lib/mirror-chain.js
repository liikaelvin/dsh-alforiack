/**
 * lib/mirror-chain.js —— 把 DSH session 镜像行打成 topic-store 块链的**唯一插件入口**
 *
 * 目的：让 `topic-store.blocks` 的条目来源是 DSH session 镜像，而不是另一份 records。
 *  - 镜像行 → `SourceLine`（who=you→user / who=her→her）→ `packSegmentOf` → appendBlock；
 *  - 在追加当前时段块之前，先把上一个时段块到当前时段之间缺失的完整时段补成 `entries:[]` 空块；
 *  - 块内容只来自镜像行；不写分析缺口行，不读 records；
 *  - 索引只按同一批 ref 记链引用；写后回读由调用方/上层负责。
 *
 * 只追加：如果当前时段块已在链上，或上一个时段块已晚于当前时段（错过插入点），返回 gap 不写半截。
 * 这条路径不替代 app 的整理链，只替代它的**打包**；调用方随后仍走原 `closeDaypartOnBoundary`。
 */
import './compiled-data-paths.js';

import { join } from 'node:path';

import { loadSync } from './lazy-load.js';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

const compiled = {
  daypart: () => loadSync('../../../app/dist/core/subconscious/daypart.js'),
  pack: () => loadSync('../../../app/dist/core/memory/pack.js'),
  blockchain: () => loadSync('../../../app/dist/core/memory/blockchain.js'),
  topicStoreFile: () => loadSync('../../../app/dist/adapters/topic-store-file.js'),
  memoryIndexFile: () => loadSync('../../../app/dist/adapters/memory-index-file.js'),
  indexStore: () => loadSync('../../../app/dist/core/memory/index-store.js'),
};

export const MIRROR_CHAIN_SCHEMA = 'xinyun-mirror-chain/v1';

/** 镜像行 → pack 需要的 SourceLine（只保留真实 user/assistant 文本；同一时段）。 */
export function mirrorLinesOf(rows, seg, utcOffsetHours) {
  return mirrorLinesBySeg(rows, utcOffsetHours).get(seg) ?? [];
}

/** 一次按镜像行所在时段分组，供空白跨度/内容块打包共用。 */
export function mirrorLinesBySeg(rows, utcOffsetHours) {
  const daypart = compiled.daypart();
  const bySeg = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!isRecord(row) || typeof row.text !== 'string' || row.text.trim() === '' || !isFiniteNumber(row.at)) continue;
    const key = utcOffsetHours === undefined
      ? daypart.daypartKeyOf(Math.floor(row.at)).key
      : daypart.daypartKeyOf(Math.floor(row.at), utcOffsetHours).key;
    const kind = row.who === 'you' ? 'user' : (row.who === 'her' ? 'her' : null);
    if (kind === null) continue;
    const list = bySeg.get(key) ?? [];
    list.push(Object.freeze({ at: Math.floor(row.at), kind, text: row.text.trim() }));
    bySeg.set(key, list);
  }
  return bySeg;
}

function lastDaypartBlockOf(chain) {
  let last = null;
  for (const block of chain) {
    if (isRecord(block) && block.level === '时段') last = block;
  }
  return last;
}

function firstMirrorSegOf(rows, utcOffsetHours) {
  const daypart = compiled.daypart();
  let first = null;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!isRecord(row) || !isFiniteNumber(row.at)) continue;
    const key = utcOffsetHours === undefined
      ? daypart.daypartKeyOf(Math.floor(row.at)).key
      : daypart.daypartKeyOf(Math.floor(row.at), utcOffsetHours).key;
    if (first === null || daypart.compareDaypartKeys(key, first) < 0) first = key;
  }
  return first;
}

/**
 * 在 `storeFile` 上补齐并追加到 `closingSeg`：
 *  - 链上已有 closingSeg ⇒ skipped（不重复追加，也不回插更早空段）；
 *  - 上一个时段块晚于 closingSeg ⇒ gap（只追加的链已错过插入点）；
 *  - 否则按时间顺序补 `(lastSeg, closingSeg]` 的空块/内容块，再写 store/index。
 * @returns {{ok:boolean, schema:string, appended:Array<{seg:string, entries:number, empty:boolean, blockId:string}>,
 *   skipped:string|null, gap:string|null, chainBefore:number, chainAfter:number}}
 */
export function appendMirrorDaypartBlocks(input = {}) {
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  if (runtimeDir === '') throw new Error('[mirror-chain] runtimeDir 必须显式传入');
  const storeFile = isNonEmptyText(input.storeFile)
    ? input.storeFile.trim()
    : join(runtimeDir, 'topic-store.json');
  const indexFile = isNonEmptyText(input.indexFile)
    ? input.indexFile.trim()
    : join(runtimeDir, 'memory-index.json');
  const closingSeg = isNonEmptyText(input.closingSeg) ? input.closingSeg.trim() : '';
  if (closingSeg === '') throw new Error('[mirror-chain] closingSeg 必须显式传入');
  const tokensOf = typeof input.tokensOf === 'function' ? input.tokensOf : undefined;
  const utcOffsetHours = Number.isInteger(input.utcOffsetHours) ? input.utcOffsetHours : undefined;

  const daypart = compiled.daypart();
  if (typeof daypart.daypartKeysBetween !== 'function') {
    throw new Error('[mirror-chain] 编译的 daypart 缺 daypartKeysBetween（需重新构建 product/app/dist）');
  }
  const topicStoreFile = compiled.topicStoreFile();
  const pack = compiled.pack();
  const chainMod = compiled.blockchain();
  const indexMod = compiled.memoryIndexFile();
  const indexStore = compiled.indexStore();

  const loaded = topicStoreFile.readTopicStore(storeFile);
  const chainBefore = Array.isArray(loaded.store.blocks) ? loaded.store.blocks : [];
  const existing = chainBefore.find((block) => block && block.seg === closingSeg) ?? null;
  if (existing !== null) {
    return Object.freeze({
      ok: true, schema: MIRROR_CHAIN_SCHEMA, appended: [], skipped: `块已存在（${closingSeg}）`,
      gap: null, chainBefore: chainBefore.length, chainAfter: chainBefore.length,
    });
  }
  const last = lastDaypartBlockOf(chainBefore);
  if (last !== null) {
    if (daypart.compareDaypartKeys(last.seg, closingSeg) > 0) {
      return Object.freeze({
        ok: false, schema: MIRROR_CHAIN_SCHEMA, appended: [],
        skipped: null, gap: `只追加的链已错过插入点：上一个时段块 ${last.seg} 晚于 ${closingSeg}`,
        chainBefore: chainBefore.length, chainAfter: chainBefore.length,
      });
    }
    const lastEnd = last.span === undefined ? last.seg : last.span.to;
    if (daypart.compareDaypartKeys(lastEnd, closingSeg) >= 0) {
      return Object.freeze({
        ok: true, schema: MIRROR_CHAIN_SCHEMA, appended: [
        ], skipped: `closing 已由链上${last.span === undefined ? '块' : '空白跨度'}覆盖（${last.seg} → ${lastEnd}）`,
        gap: null, chainBefore: chainBefore.length, chainAfter: chainBefore.length,
      });
    }
  }
  const firstSeg = last === null ? firstMirrorSegOf(input.mirrorRows, utcOffsetHours) : null;
  const lastEnd = last === null ? null : (last.span === undefined ? last.seg : last.span.to);
  const keys = last !== null
    ? daypart.daypartKeysBetween(lastEnd, closingSeg)
    : (firstSeg !== null
      ? daypart.daypartKeysFrom(firstSeg, closingSeg)
      : [closingSeg]);
  if (keys.length === 0 || keys[keys.length - 1] !== closingSeg) {
    return Object.freeze({
      ok: false, schema: MIRROR_CHAIN_SCHEMA, appended: [],
      skipped: null, gap: `时间顺序异常：${last === null ? '（空链）' : lastEnd} → ${closingSeg}`,
      chainBefore: chainBefore.length, chainAfter: chainBefore.length,
    });
  }

  const linesBySeg = mirrorLinesBySeg(input.mirrorRows, utcOffsetHours);
  let chain = chainBefore;
  const appended = [];
  let blankFrom = null;
  let blankTo = null;
  const flushBlank = () => {
    if (blankFrom === null) return;
    const span = Object.freeze({ from: blankFrom, to: blankTo });
    const draft = Object.freeze({
      seg: blankFrom, level: '时段', span, entries: Object.freeze([]), mergedFrom: Object.freeze([]),
    });
    const next = chainMod.appendBlock(chain, draft);
    chain = next.chain;
    appended.push(Object.freeze({
      seg: blankFrom, entries: 0, empty: true, span, blockId: next.block.id,
    }));
    blankFrom = null;
    blankTo = null;
  };
  for (const seg of keys) {
    if (chain.some((block) => block && block.seg === seg)) continue;
    const lines = linesBySeg.get(seg) ?? [];
    if (lines.length === 0) {
      if (blankFrom === null) blankFrom = seg;
      blankTo = seg;
      continue;
    }
    flushBlank();
    const packed = pack.packSegmentOf({ seg, lines, ...(tokensOf === undefined ? {} : { tokensOf }) });
    const next = chainMod.appendBlock(chain, packed.draft);
    chain = next.chain;
    appended.push(Object.freeze({
      seg, entries: next.block.entries.length, empty: false, blockId: next.block.id,
    }));
  }
  flushBlank();

  if (appended.length === 0) {
    return Object.freeze({
      ok: true, schema: MIRROR_CHAIN_SCHEMA, appended: [], skipped: '没有需要补的块',
      gap: null, chainBefore: chainBefore.length, chainAfter: chain.length,
    });
  }

  const store = Object.freeze({ ...loaded.store, blocks: chain });
  const written = topicStoreFile.writeTopicStore(storeFile, store);

  // 索引只按已落块的 ref 记链引用；空块没有 ref，不写索引。
  const nonEmpty = chain.filter((block) => block && block.level === '时段'
    && block.seg > (last === null ? '' : last.seg) && block.entries.length > 0);
  const newBlocks = appended
    .filter((item) => item.entries > 0)
    .map((item) => chain.find((block) => block && block.seg === item.seg))
    .filter(Boolean);
  let indexWritten = null;
  if (newBlocks.length > 0) {
    const read = indexMod.readMemoryIndex(indexFile);
    let index = read.index;
    for (const block of newBlocks) {
      for (const entry of block.entries) {
        index = indexStore.withChainRefOf(index, entry.ref, { blockId: block.id, seg: block.seg, at: entry.at });
      }
    }
    indexWritten = indexMod.writeMemoryIndex(indexFile, index);
  }
  return Object.freeze({
    ok: true, schema: MIRROR_CHAIN_SCHEMA, appended: Object.freeze(appended),
    skipped: null, gap: null, chainBefore: chainBefore.length, chainAfter: chain.length,
    written, indexWritten, blockCount: nonEmpty.length,
  });
}

export default { MIRROR_CHAIN_SCHEMA, mirrorLinesOf, appendMirrorDaypartBlocks };
