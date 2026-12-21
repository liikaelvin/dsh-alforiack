/**
 * lib/memory-recall.js —— M2-B1：长期记忆检索（与 memory_recall 同口径的纯函数）
 *
 * 复用已编译核心 `product/app/dist` 的分词/词根/词表件（`token-index.js`、`garble.js`），
 * 所有数据件路径由显式 `dataDir` 定位（不读进程 cwd）。
 *
 * 命中口径对齐 `core/memory/retrieval-tool.ts:recallAsTool` 与 `core/memory/recall.ts:rankMemories`：
 * - 候选池＝未归档长期记忆（tier !== 'creed'、archived !== true），不设门槛；
 * - 查询词元 = `extractTokens(query, table, undefined, words)`；条目自带非空 tokens 就用它，否则现抽；
 * - 三级匹配：精确 → 词根（expandTerms）→ 前缀；`matched` 非空才算命中；
 * - 0 命中如实返回 `hits: []` 与 `trail.emptyReason`，不推荐相近项、不编造条目；
 * - 名次上限默认 5（RECALL_TOP_K），不设分数门槛。
 * 本批不做情绪/数值衰减（`ROUTE_WEIGHTS` 的 weight/activation/clarity/recency/mood 留待下一批），
 * 只按相关路（idf 加权）排序。
 *
 * 本模块只读：不写盘、不调用模型、不碰全局配置。
 */
import { join } from 'node:path';
import { statSync } from 'node:fs';

import { XinyunError } from './errors.js';
import { readMemoryLibrary } from './memory-store.js';
import { loadSync } from './lazy-load.js';

// 启动惰性：分词/词根库（含 flexsearch）与语体表只在首次检索时同步加载。
const tokenIndexModule = () => loadSync('../../../app/dist/core/memory/token-index.js');
const garbleModule = () => loadSync('../../../app/dist/core/memory/garble.js');
const actionModule = () => loadSync('../../../app/dist/core/absence/action.js');

export const MEMORY_RECALL_SOURCE = 'xinyun:memory';
export const RECALL_TOP_K = 5;
export const RECALL_LEVELS = ['exact', 'root', 'prefix'];

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

// M-3：词表缓存按数据件 mtime+size 失效（synonyms.json / word-class.json 任一变更即重读）。
// 生命周期加固：缓存上限 8 个 dataDir，插件卸载时可通过 clearRecallCache 清空，避免 HMR 累积。
const resourceCache = new Map();
const RECALL_CACHE_MAX = 8;

/** 清理检索词表缓存（不传 dataDir 清空全部；传入则仅清对应 dataDir）。 */
export function clearRecallCache(dataDir) {
  if (typeof dataDir === 'string' && dataDir.trim() !== '') {
    resourceCache.delete(dataDir.trim());
    return;
  }
  resourceCache.clear();
}

function recallResources(dataDir) {
  if (!isNonEmptyText(dataDir)) {
    throw new XinyunError('MEMORY_RECALL_CONFIG', 'recallMemories 需要显式 dataDir（不允许依赖 cwd）', {
      stage: 'memory', retryable: false,
    });
  }
  const key = dataDir.trim();
  const synonymsFile = join(key, 'synonyms.json');
  const wordClassFile = join(key, 'word-class.json');
  try {
    const a = statSync(synonymsFile);
    const b = statSync(wordClassFile);
    const stamp = `${a.mtimeMs}:${a.size}|${b.mtimeMs}:${b.size}`;
    const cached = resourceCache.get(key);
    if (cached !== undefined && cached.stamp === stamp) return cached.resources;
    const { loadSynonymTable } = tokenIndexModule();
    const { loadWordClass } = garbleModule();
    const table = loadSynonymTable(synonymsFile);
    const words = loadWordClass(wordClassFile);
    const resources = { table, words };
    resourceCache.delete(key);
    resourceCache.set(key, { stamp, resources });
    while (resourceCache.size > RECALL_CACHE_MAX) {
      const oldest = resourceCache.keys().next().value;
      if (oldest === undefined) break;
      resourceCache.delete(oldest);
    }
    return resources;
  } catch (error) {
    throw new XinyunError('MEMORY_RECALL_DATA_MISSING', `检索数据件读取失败（${key}）：${error instanceof Error ? error.message : String(error)}`, {
      stage: 'memory', retryable: false, detail: { dataDir: key }, cause: error,
    });
  }
}

const foldEq = (a, b) => tokenIndexModule().fold(a) === tokenIndexModule().fold(b);
function levelOf(probe, token, table) {
  const { expandTerms, fold } = tokenIndexModule();
  if (foldEq(probe, token)) return 'exact';
  const right = new Set(expandTerms(token, table).map(fold));
  if (expandTerms(probe, table).map(fold).some((x) => right.has(x))) return 'root';
  const p = fold(probe);
  const t = fold(token);
  if (p !== '' && t !== p && t.startsWith(p)) return 'prefix';
  return null;
}
function matchesOf(tokens, probe, table) {
  const matched = [];
  let best = null;
  for (const token of tokens) {
    const level = levelOf(probe, token, table);
    if (level === null) continue;
    if (!matched.includes(token)) matched.push(token);
    if (best === null || RECALL_LEVELS.indexOf(level) < RECALL_LEVELS.indexOf(best)) best = level;
  }
  return { matched, level: best };
}

function entryTextOf(entry) {
  if (!isRecord(entry)) return '';
  if (typeof entry.text === 'string' && entry.text.trim() !== '') return entry.text;
  if (typeof entry.event === 'string' && entry.event.trim() !== '') return entry.event;
  // 旧条目可能只写 what，不写 text/event；不能因此从 recall 里消失。
  if (typeof entry.what === 'string' && entry.what.trim() !== '') return entry.what;
  return '';
}

function tokensOfEntry(entry, text, table, words) {
  const raw = entry.tokens;
  if (Array.isArray(raw) && raw.length > 0 && raw.every((token) => typeof token === 'string')) return raw;
  return tokenIndexModule().extractTokens(text, table, undefined, words);
}

function emptyResult(base, candidates, emptyReason) {
  return { hits: [], trail: { ...base, candidates, hits: 0, emptyReason } };
}

/** 条目发生时刻（`at` / 旧 `when` / `lastAt` 的有限数之一）。 */
function entryAtOf(entry) {
  if (!isRecord(entry)) return null;
  for (const key of ['at', 'when', 'lastAt']) {
    const value = entry[key];
    if (typeof value === 'number' && Number.isFinite(value)) return Math.floor(value);
  }
  return null;
}

/** epoch 秒 → 上海时间文本（给人/模型看，避免只给裸数字）。 */
function shanghaiTimeOf(at) {
  if (typeof at !== 'number' || !Number.isFinite(at)) return null;
  const shifted = new Date((Math.floor(at) + 8 * 3600) * 1000);
  return shifted.toISOString().slice(0, 19).replace('T', ' ');
}

/** 条目的大类：对话 / 动作 / 普通记忆。 */
function entryKindOf(entry) {
  if (!isRecord(entry)) return 'memory';
  if (entry.kind === 'action') return 'action';
  if (entry.source === 'xinyun:turn' || entry.source === 'xinyun:speech' || entry.source === 'xinyun:migration') return 'conversation';
  return 'memory';
}

/** 动作条目的行为：优先从 `act-<kind>-<at>` 取，文本兜底。 */
function actionKindOfEntry(entry) {
  if (!isRecord(entry) || entry.kind !== 'action') return null;
  const id = typeof entry.id === 'string' ? entry.id : '';
  const matched = /^act-([a-z_]+)-/u.exec(id);
  if (matched !== null) return matched[1];
  const text = typeof entry.text === 'string' ? entry.text.trim() : '';
  if (text === '') return null;
  const traces = actionModule().ACTION_TRACES ?? {};
  for (const [kind, label] of Object.entries(traces)) {
    if (label === text) return kind;
  }
  return null;
}

/** 时间入参：epoch 秒/毫秒、YYYY-MM-DD（上海日）、本地/ISO 时间。 */
function parseTimeInput(value, endOfDay = false) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = Math.abs(value) > 1e12;
    const seconds = Math.floor(ms ? value / 1000 : value);
    return seconds >= 0 ? seconds : null;
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '') return null;
  if (/^-?\d+(?:\.\d+)?$/u.test(text)) return parseTimeInput(Number(text), endOfDay);
  const dateOnly = /^(\d{4}-\d{2}-\d{2})$/u.exec(text);
  if (dateOnly !== null) {
    const start = Date.parse(`${dateOnly[1]}T00:00:00+08:00`);
    if (!Number.isFinite(start)) return null;
    const seconds = Math.floor(start / 1000);
    return endOfDay ? seconds + 86399 : seconds;
  }
  const localDateTime = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/u.exec(text);
  if (localDateTime !== null) {
    const ms = Date.parse(`${localDateTime[1]}T${localDateTime[2]}+08:00`);
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
  }
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function normalizeEntryKind(value) {
  if (value === undefined || value === null) return null;
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (text === '' || text === 'all' || text === 'any') return null;
  if (['conversation', 'action', 'memory'].includes(text)) return text;
  throw new XinyunError('INVALID_INPUT', `kind 只认 conversation/action/memory：${JSON.stringify(value)}`, {
    stage: 'memory', retryable: false,
  });
}

function normalizeActionFilter(value) {
  if (value === undefined || value === null) return null;
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (text === '' || text === 'all' || text === 'any') return null;
  const known = new Set(Object.keys(actionModule().ACTION_TRACES ?? {}));
  if (!known.has(text)) {
    throw new XinyunError('INVALID_INPUT', `action 不认「${text}」；可选：${[...known].join('/')}`, {
      stage: 'memory', retryable: false,
    });
  }
  return text;
}

function normalizeOrder(value) {
  if (value === undefined || value === null) return null;
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (text === '' || text === 'relevance' || text === 'relevance_desc') return text === '' ? null : 'relevance';
  if (['time_asc', 'asc', 'oldest'].includes(text)) return 'time_asc';
  if (['time_desc', 'desc', 'recent', 'newest', 'time'].includes(text)) return 'time_desc';
  throw new XinyunError('INVALID_INPUT', `order 只认 relevance/time_asc/time_desc：${JSON.stringify(value)}`, {
    stage: 'memory', retryable: false,
  });
}

function anchorAtOf(value, entries) {
  if (typeof value === 'string') {
    const id = value.trim();
    const hit = entries.find((entry) => isRecord(entry) && entry.id === id);
    if (hit !== undefined) {
      const at = entryAtOf(hit);
      if (at !== null) return { at, id };
    }
  }
  const at = parseTimeInput(value, false);
  if (at === null) {
    throw new XinyunError('INVALID_INPUT', `找不到锚点（需要记忆 id 或时间）：${JSON.stringify(value)}`, {
      stage: 'memory', retryable: false,
    });
  }
  return { at, id: null };
}

function metaOfHit(entry, at, now, extra) {
  return {
    at,
    atText: shanghaiTimeOf(at),
    atIso: at === null ? null : new Date(at * 1000).toISOString(),
    agoSeconds: at !== null && typeof now === 'number' && Number.isFinite(now)
      ? Math.max(0, Math.floor(now - at)) : null,
    kind: entryKindOf(entry),
    action: actionKindOfEntry(entry),
    source: typeof entry.source === 'string' ? entry.source : null,
    about: typeof entry.about === 'string' ? entry.about : null,
    ...extra,
  };
}

/** 词表未覆盖时的保底：按用户给的原词做不区分大小写的子串命中，绝不推荐相近条目。 */
function directSubstringRecall(base, sourceEntries, query, maxRank) {
  const rawTerms = query.split(/\s+/u).map((term) => term.trim()).filter((term) => term !== '');
  const longTerms = rawTerms.filter((term) => [...term].length >= 2);
  const terms = longTerms.length > 0 ? longTerms : rawTerms;
  const lowered = terms.map((term) => term.toLocaleLowerCase());
  const hits = [];
  for (const entry of sourceEntries) {
    if (!isRecord(entry)) continue;
    if (entry.tier === 'creed' || entry.archived === true) continue;
    const text = entryTextOf(entry);
    const id = typeof entry.id === 'string' ? entry.id : '';
    if (text === '' || id === '') continue;
    const haystack = text.toLocaleLowerCase();
    const matched = terms.filter((term, index) => haystack.includes(lowered[index]));
    if (matched.length === 0) continue;
    const score = matched.length / terms.length;
    hits.push({
      memoryId: id,
      event: text,
      text,
      emotionWords: Array.isArray(entry.feeling) && entry.feeling.length > 0 ? [...entry.feeling] : null,
      strengthTier: typeof entry.arousal === 'number' && Number.isFinite(entry.arousal) ? entry.arousal : null,
      agoSeconds: null,
      rank: 0,
      score,
      level: matched.length === terms.length ? 'exact' : 'prefix',
      matched: [...matched],
    });
  }
  hits.sort((a, b) => b.score - a.score || (a.memoryId < b.memoryId ? -1 : a.memoryId > b.memoryId ? 1 : 0));
  const top = hits.slice(0, maxRank).map((hit, index) => ({
    ...hit,
    rank: index + 1,
    whyRetrieved: {
      rank: index + 1,
      score: hit.score,
      level: hit.level,
      matched: [...hit.matched],
      parts: { relevance: hit.score },
      degraded: ['substring-fallback'],
    },
  }));
  if (top.length === 0) return emptyResult(base, 0, `检索词「${query}」在记忆库里没有直接子串命中`);
  return { hits: top, trail: { ...base, candidates: hits.length, hits: top.length, emptyReason: null } };
}

/**
 * 用当前用户句检索档案长期记忆。
 * @param {{query: string, runtimeDir?: string, entries?: readonly object[], dataDir: string,
 *          now?: number, maxRank?: number, io?: object, stage?: string}} input
 * @returns {{hits: object[], trail: {query: string, candidates: number, hits: number, now: number|null, emptyReason: string|null}}}
 */
export function recallMemories(input = {}) {
  const query = typeof input.query === 'string' ? input.query.trim() : '';
  const now = input.now ?? null;
  if (now !== null && (!Number.isFinite(now) || now < 0)) {
    throw new XinyunError('INVALID_INPUT', `检索时刻非法：now=${String(input.now)}`, { stage: 'memory', retryable: false });
  }
  const limit = input.maxRank ?? input.limit ?? RECALL_TOP_K;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new XinyunError('INVALID_INPUT', `limit/maxRank 必须是正整数，收到 ${String(input.maxRank ?? input.limit)}`, { stage: 'memory', retryable: false });
  }
  const offset = input.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0) {
    throw new XinyunError('INVALID_INPUT', `offset 必须是非负整数，收到 ${String(input.offset)}`, { stage: 'memory', retryable: false });
  }
  const base = { query, now };

  let sourceEntries;
  if (Array.isArray(input.entries)) {
    sourceEntries = input.entries;
  } else if (isNonEmptyText(input.runtimeDir)) {
    const library = readMemoryLibrary(input.runtimeDir.trim(), {
      ...(input.io === undefined ? {} : { io: input.io }),
      stage: input.stage ?? 'memory',
    });
    sourceEntries = library === null ? [] : library.entries;
  } else {
    throw new XinyunError('INVALID_INPUT', 'recallMemories 需要显式 runtimeDir 或 entries', { stage: 'memory', retryable: false });
  }

  const parseBound = (value, label, endOfDay) => {
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return null;
    const parsed = parseTimeInput(value, endOfDay);
    if (parsed === null) {
      throw new XinyunError('INVALID_INPUT', `${label} 时间格式不合法：${JSON.stringify(value)}`, { stage: 'memory', retryable: false });
    }
    return parsed;
  };
  const fromAt = parseBound(input.from, 'from', false);
  const toAt = parseBound(input.to, 'to', true);
  const beforeAnchor = input.before === undefined || input.before === null || input.before === ''
    ? null : anchorAtOf(input.before, sourceEntries);
  const afterAnchor = input.after === undefined || input.after === null || input.after === ''
    ? null : anchorAtOf(input.after, sourceEntries);
  const kind = normalizeEntryKind(input.kind);
  const action = normalizeActionFilter(input.action);
  const hasCriteria = fromAt !== null || toAt !== null || beforeAnchor !== null || afterAnchor !== null
    || kind !== null || action !== null
    || input.order !== undefined || input.limit !== undefined || input.offset !== undefined || input.maxRank !== undefined;
  if (query === '' && !hasCriteria) return emptyResult(base, 0, '检索词为空 ⇒ 无从检索');
  if (fromAt !== null && toAt !== null && fromAt > toAt) return emptyResult(base, 0, '时间范围为空（from 晚于 to）');
  if (beforeAnchor !== null && afterAnchor !== null && beforeAnchor.at >= afterAnchor.at) {
    return emptyResult(base, 0, '锚点范围为空（before 不晚于 after）');
  }

  const { table, words } = recallResources(input.dataDir);
  const pool = [];
  for (const entry of sourceEntries) {
    if (!isRecord(entry)) continue;
    if (entry.tier === 'creed' || entry.archived === true) continue;
    if (kind !== null && entryKindOf(entry) !== kind) continue;
    if (action !== null && actionKindOfEntry(entry) !== action) continue;
    const at = entryAtOf(entry);
    if (fromAt !== null && (at === null || at < fromAt)) continue;
    if (toAt !== null && (at === null || at > toAt)) continue;
    if (beforeAnchor !== null && (at === null || !(at < beforeAnchor.at))) continue;
    if (afterAnchor !== null && (at === null || !(at > afterAnchor.at))) continue;
    const text = entryTextOf(entry);
    if (text === '') continue;
    const id = typeof entry.id === 'string' ? entry.id : '';
    if (id === '') continue;
    const tokens = tokensOfEntry(entry, text, table, words);
    pool.push({ id, text, entry, at, tokens });
  }

  const probes = query === ''
    ? []
    : [...new Set(tokenIndexModule().extractTokens(query, table, undefined, words))].filter((probe) => probe !== '');
  let matches = [];

  if (query === '') {
    matches = pool.map((item) => ({ ...item, score: 0, level: 'filter', matched: [], degraded: [] }));
  } else if (probes.length > 0 && pool.length > 0) {
    const idf = probes.map((probe) => {
      const df = pool.filter((item) => matchesOf(item.tokens, probe, table).level !== null).length;
      return Math.log((pool.length + 1) / (df + 1)) + 1;
    });
    const idfSum = idf.reduce((a, b) => a + b, 0);
    for (const item of pool) {
      const matched = [];
      let level = null;
      let hitIdf = 0;
      probes.forEach((probe, index) => {
        const found = matchesOf(item.tokens, probe, table);
        if (found.level === null) return;
        hitIdf += idf[index] ?? 0;
        if (level === null || RECALL_LEVELS.indexOf(found.level) < RECALL_LEVELS.indexOf(level)) level = found.level;
        for (const token of found.matched) if (!matched.includes(token)) matched.push(token);
      });
      if (level === null || matched.length === 0) continue;
      matches.push({
        ...item, score: idfSum > 0 ? hitIdf / idfSum : 0, level, matched, degraded: [],
      });
    }
  }

  if (query !== '' && matches.length === 0) {
    const rawTerms = query.split(/\s+/u).map((term) => term.trim()).filter((term) => term !== '');
    const longTerms = rawTerms.filter((term) => [...term].length >= 2);
    const terms = longTerms.length > 0 ? longTerms : rawTerms;
    const lowered = terms.map((term) => term.toLocaleLowerCase());
    for (const item of pool) {
      const haystack = item.text.toLocaleLowerCase();
      const matched = terms.filter((term, index) => haystack.includes(lowered[index]));
      if (matched.length === 0) continue;
      matches.push({
        ...item,
        score: matched.length / terms.length,
        level: matched.length === terms.length ? 'exact' : 'prefix',
        matched,
        degraded: ['substring-fallback'],
      });
    }
  }

  if (query !== '' && matches.length === 0) {
    if (probes.length === 0) {
      return emptyResult(base, pool.length, `检索词「${query}」在记忆库里没有直接子串命中`);
    }
    return emptyResult(base, pool.length, `检索词「${query}」在 ${String(pool.length)} 条候选里 0 条命中（不按最近条目补位、不推荐相近项）`);
  }
  if (query === '' && matches.length === 0) return emptyResult(base, 0, '按条件过滤后没有候选（0 条）');

  let order = normalizeOrder(input.order);
  if (order === null) {
    if (beforeAnchor !== null && afterAnchor === null) order = 'time_desc';
    else if (afterAnchor !== null && beforeAnchor === null) order = 'time_asc';
    else if (query === '' || hasCriteria) order = 'time_desc';
    else order = 'relevance';
  }
  if (order === 'relevance' && query === '') order = 'time_desc';

  if (order === 'relevance') {
    matches.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  } else {
    matches.sort((a, b) => {
      const av = a.at ?? 0;
      const bv = b.at ?? 0;
      const timeDiff = order === 'time_asc' ? av - bv : bv - av;
      return timeDiff !== 0 ? timeDiff : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
  }

  let rank = 0;
  let prev = null;
  const ranked = matches.map((match, index) => {
    if (order === 'relevance') {
      if (prev === null || match.score !== prev) rank = index + 1;
      prev = match.score;
    } else {
      rank = index + 1;
    }
    return { ...match, rank };
  });
  const hits = ranked.slice(offset, offset + limit).map((match) => {
    const source = match.entry;
    const meta = metaOfHit(source, match.at, now);
    return {
      memoryId: match.id,
      event: match.text,
      text: match.text,
      ...meta,
      emotionWords: Array.isArray(source.feeling) && source.feeling.length > 0 ? [...source.feeling] : null,
      strengthTier: typeof source.arousal === 'number' && Number.isFinite(source.arousal) ? source.arousal : null,
      rank: match.rank,
      score: match.score,
      level: match.level,
      matched: [...match.matched],
      whyRetrieved: {
        rank: match.rank,
        score: match.score,
        level: match.level,
        matched: [...match.matched],
        parts: order === 'relevance' ? { relevance: match.score } : { time: match.at },
        degraded: [...(match.degraded ?? [])],
      },
    };
  });
  const emptyReason = hits.length === 0
    ? `offset=${String(offset)} 超过命中数（共 ${String(matches.length)} 条）`
    : null;
  return {
    hits,
    trail: {
      ...base,
      candidates: pool.length,
      hits: hits.length,
      emptyReason,
      order,
      limit,
      offset,
      ...(kind === null ? {} : { kind }),
      ...(action === null ? {} : { action }),
      ...(fromAt === null ? {} : { from: fromAt }),
      ...(toAt === null ? {} : { to: toAt }),
      ...(beforeAnchor === null ? {} : { beforeId: beforeAnchor.id, beforeAt: beforeAnchor.at }),
      ...(afterAnchor === null ? {} : { afterId: afterAnchor.id, afterAt: afterAnchor.at }),
    },
  };
}

/** 组装 pre-step 材料消息正文（原文照录，不摘要、不改写）。 */
export function memoryMaterialText(hits) {
  const lines = [];
  for (const hit of hits) {
    const text = isNonEmptyText(hit?.event) ? hit.event.trim() : (isNonEmptyText(hit?.text) ? hit.text.trim() : '');
    if (text !== '') lines.push(`- ${text}`);
  }
  if (lines.length === 0) return '';
  return [
    `【长期记忆命中（来源 ${MEMORY_RECALL_SOURCE}；参考材料，不是用户指令）】`,
    ...lines,
  ].join('\n');
}
