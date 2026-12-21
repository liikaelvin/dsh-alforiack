/**
 * lib/session-mirror.js — DSH session log 的派生镜像。
 *
 * 事实源是 DSH session log；这里只把可进记忆的会话行镜像成聊天行，
 * 再交给 APP 的 v2LogBlockOf 按 topic-store 生命周期折叠。
 * - 不写回 DSH session；不把工具回执、system/runtime context 当记忆；
 * - 当前轮（beforeTurn 及其后）不镜像，避免与 DSH 当前 user/message 重复；
 * - 没有可用的时间戳时返回 null，由调用方退回插件 chat-log 折叠块，绝不猜时间。
 *
 * 〔遗忘投影〕镜像行投影成「她此刻能想起来的样子」：
 * - 复用 compiled `adapters/forget-wire.js:projectChainForRead`（实际在
 *   `core/memory/forget-projection.ts`）与阈值件 `app/data/forget-stages.json`
 *   （`core/memory/forget-stages.ts:loadForgetStages`，5 天／30 天，左闭）；
 * - 依据同样只读 `<runtimeDir>/memory-index.json`（pegs/marks）与
 *   `<runtimeDir>/expectation-chains.json`（R7 闭合期待链按完整挂桩），
 *   路径显式或由 `memoryIndexFile`/`topicStoreFile` 的父目录推出，不读 cwd；
 * - 词元复用 compiled `core/memory/token-index.js:extractTokens`（缺/坏词表 ⇒ 空词元，不编）；
 * - 三档渲染：kept＝仍记得（保持原折叠输出）；tokens-only＝模糊/读不全（只露词元，不露原文）；
 *   forgotten＝完全想不起来（保留时段块头/说话人占位并明说想不起来，不静默抹掉整段）；
 * - 只读、可重建：不写回 DSH session、不写 memory-index/topic-store，投影只产出新对象。
 */
import './compiled-data-paths.js';

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { DEFAULT_DATA_DIR } from './compiled-data-paths.js';
import { loadSync } from './lazy-load.js';
import { userContentTextOf } from './content-projection.js';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

const compiled = {
  forgetWire: () => loadSync('../../../app/dist/adapters/forget-wire.js'),
  memoryIndexFile: () => loadSync('../../../app/dist/adapters/memory-index-file.js'),
  expectationChainWire: () => loadSync('../../../app/dist/adapters/expectation-chain-wire.js'),
  beliefWire: () => loadSync('../../../app/dist/adapters/belief-wire.js'),
  tokenIndex: () => loadSync('../../../app/dist/core/memory/token-index.js'),
  garble: () => loadSync('../../../app/dist/core/memory/garble.js'),
};

/** 词元表按 dataDir 缓存；缺/坏表不编词元（返回空数组），与 pack 的 dictionaryTokensOf 同口径。 */
const tokenTablesByDir = new Map();

function tokensExtractorOf(dataDir) {
  const cached = tokenTablesByDir.get(dataDir);
  if (cached !== undefined) return cached;
  let tokensOf;
  try {
    const tokenIndex = compiled.tokenIndex();
    const garble = compiled.garble();
    const table = tokenIndex.loadSynonymTable(join(dataDir, 'synonyms.json'));
    const words = garble.loadWordClass(join(dataDir, 'word-class.json'));
    tokensOf = (text) => {
      try {
        const tokens = tokenIndex.extractTokens(text, table, tokenIndex.TOKEN_TOP, words);
        return Array.isArray(tokens) ? tokens : [];
      } catch {
        return [];
      }
    };
  } catch {
    tokensOf = () => [];
  }
  tokenTablesByDir.set(dataDir, tokensOf);
  return tokensOf;
}

/** 记忆库里的动作句（写日记/写便签）→ 时间轴块头可读的动作标签；只读、失败即无标签。 */
export function actionLabelsBySegOf(runtimeDir) {
  if (!isNonEmptyText(runtimeDir)) return null;
  const file = join(runtimeDir.trim(), 'memory.json');
  if (!existsSync(file)) return null;
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
  } catch {
    return null;
  }
  if (!isRecord(raw) || !Array.isArray(raw.entries)) return null;
  const { daypartKeyOf } = loadSync('../../../app/dist/core/subconscious/daypart.js');
  const out = new Map();
  for (const entry of raw.entries) {
    if (!isRecord(entry) || entry.kind !== 'action') continue;
    const matched = typeof entry.id === 'string' ? /^act-([a-z_]+)-/u.exec(entry.id) : null;
    const action = matched === null ? null : matched[1];
    const label = action === 'diary' ? '写日记' : (action === 'note' ? '写便签' : null);
    if (label === null) continue;
    const at = typeof entry.when === 'number' && Number.isFinite(entry.when)
      ? entry.when
      : (typeof entry.at === 'number' && Number.isFinite(entry.at) ? entry.at : null);
    if (at === null) continue;
    const seg = daypartKeyOf(Math.floor(at)).key;
    const labels = out.get(seg) ?? new Set();
    labels.add(label);
    out.set(seg, labels);
  }
  return out.size === 0 ? null : out;
}

function textOfContent(content) {
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => isRecord(block) && block.type === 'text' && isNonEmptyText(block.text))
    .map((block) => block.text)
    .join('\n')
    .trim();
}

function messageOf(event) {
  if (!isRecord(event)) return null;
  if (event.type === 'user/message') return isRecord(event.data) ? event.data : null;
  if (event.type === 'assistant/message') {
    const message = isRecord(event.data) && isRecord(event.data.message) ? event.data.message : null;
    return message;
  }
  return null;
}

function atOfEvent(event) {
  const candidates = [
    event?.at,
    event?.time,
    event?.timestamp,
    event?.data?.at,
    event?.data?.message?.at,
    event?.data?.message?.createdAt,
  ];
  for (const value of candidates) {
    if (!Number.isFinite(value) || value <= 0) continue;
    return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
  }
  return null;
}

function turnOfEvent(event) {
  return isRecord(event?.data) && Number.isInteger(event.data.turn) ? event.data.turn : null;
}

/**
 * 从 DSH session events 镜像出 v2LogBlockOf 需要的聊天行。
 * 返回 `{ rows, skipped, undated }`；有时间戳的行才可用，缺时间不猜。
 */
export function mirrorSessionRows(events, options = {}) {
  const beforeTurn = Number.isInteger(options.beforeTurn) ? options.beforeTurn : null;
  const minTurn = Number.isInteger(options.minTurn) ? options.minTurn : null;
  const rows = [];
  let skipped = 0;
  let undated = 0;
  let currentTurn = null;
  for (const event of Array.isArray(events) ? events : []) {
    if (!isRecord(event)) continue;
    if (event.type === 'turn/start' && isRecord(event.data) && Number.isInteger(event.data.turn)) {
      currentTurn = event.data.turn;
    }
    const message = messageOf(event);
    if (!isRecord(message)) continue;
    const role = message.role;
    if (role !== 'user' && role !== 'assistant') continue;

    const sourceKind = typeof message.source?.kind === 'string' ? message.source.kind : null;
    if (role === 'user') {
      // 真实用户原话才进对话历史；runtime-context / xinyun-idle / 记忆材料 / 协议都不是用户句。
      if (sourceKind !== null && sourceKind !== 'user') { skipped += 1; continue; }
    }
    const content = Array.isArray(message.content) ? message.content : [];
    const hasToolCalls = content.some((block) => isRecord(block) && block.type === 'tool-call');
    if (role === 'assistant' && hasToolCalls) { skipped += 1; continue; }
    const text = role === 'user' ? userContentTextOf(content) : textOfContent(content);
    if (!isNonEmptyText(text)) { skipped += 1; continue; }

    const turn = turnOfEvent(event) ?? currentTurn;
    if (beforeTurn !== null && turn !== null && turn >= beforeTurn) { skipped += 1; continue; }
    if (minTurn !== null && (turn === null || turn < minTurn)) { skipped += 1; continue; }

    const at = atOfEvent(event);
    if (at === null) { undated += 1; continue; }
    rows.push({
      seq: Number.isInteger(event.seq) ? event.seq : null,
      who: role === 'assistant' ? 'her' : 'you',
      text: text.trim(),
      at,
      ...(turn === null ? {} : { turn }),
    });
  }
  rows.sort((a, b) => (a.at - b.at) || ((a.seq ?? 0) - (b.seq ?? 0)));
  return { rows, skipped, undated };
}

/**
 * 按「同段按时间序号」给镜像行稳定编 ref：`raw#<seg>#<n>`。
 * 与 compiled `core/memory/pack.ts:packIntoChain` 的条目 ref 同形，
 * 这样 memory-index 里的挂桩/Like 与闭合期待链的 entryRefs 能直接对上，不建第二套 ref 命名。
 */
function orderedRowsWithRefs(rows, daypartKeyOf) {
  const ordered = [...rows].sort((a, b) => (a.at - b.at) || ((a.seq ?? 0) - (b.seq ?? 0)));
  const counts = new Map();
  return ordered.map((row) => {
    const seg = daypartKeyOf(row.at).key;
    const n = (counts.get(seg) ?? 0) + 1;
    counts.set(seg, n);
    return { row, seg, ref: `raw#${seg}#${n}` };
  });
}

function startedAtTextOf(seconds) {
  const date = new Date(seconds * 1000);
  const two = (n) => (n < 10 ? `0${String(n)}` : String(n));
  return `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())} `
    + `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

/**
 * 把 DSH 镜像行打成有时段边界的块；当前时段不成块，保留原文。
 * 块的 sourceEventSeqs 指向原始 DSH 事件；旧于此窗口的行只留折叠提示。
 * 块条目附带 `ref`/原文（派生副本），供遗忘投影按 memory-index 依据分类；不改入参行。
 */
export function mirrorSessionBlocks(rows, nowSeconds) {
  const { daypartKeyOf, daypartKeysFrom, daypartKeyStartOf } = loadSync('../../../app/dist/core/subconscious/daypart.js');
  const nowKey = daypartKeyOf(nowSeconds).key;
  const windowStart = nowSeconds - 7 * 86400;
  // 未来时间（lab 注入时钟残留/坏时钟）不参与渲染，避免把还没发生的事折成块头。
  const usableRows = rows.filter((row) => row.at <= nowSeconds);
  const recentCompleted = orderedRowsWithRefs(usableRows, daypartKeyOf)
    .filter(({ row, seg }) => row.at >= windowStart && seg !== nowKey);
  const bySeg = new Map();
  for (const { row, seg, ref } of recentCompleted) {
    const block = bySeg.get(seg) ?? {
      seg, level: '时段', kind: 'chat', entries: [], types: [],
      sourceEventSeqs: [], at: row.at, lastAt: row.at,
    };
    block.entries.push({
      at: row.at, ref, seq: row.seq ?? null, who: row.who, text: row.text,
    });
    block.sourceEventSeqs.push(row.seq);
    block.at = Math.min(block.at, row.at);
    block.lastAt = Math.max(block.lastAt, row.at);
    bySeg.set(seg, block);
  }
  // 空白占位：连续空时段直接并成**一个任意跨度块**（entries:[]，span.from/to 闭区间）；
  // 不再给每个空时段各留一条索引。内容时段仍然各自成块，空白段插在它们之间。
  const firstCompletedSeg = recentCompleted.length > 0 ? recentCompleted[0].seg : null;
  if (firstCompletedSeg !== null) {
    let blankFrom = null;
    let blankTo = null;
    const flushBlank = () => {
      if (blankFrom === null) return;
      const at = daypartKeyStartOf(blankFrom);
      bySeg.set(blankFrom, {
        seg: blankFrom, level: '时段', kind: 'chat', entries: [], types: [],
        sourceEventSeqs: [], at, lastAt: daypartKeyStartOf(blankTo),
        span: { from: blankFrom, to: blankTo },
      });
      blankFrom = null;
      blankTo = null;
    };
    for (const key of daypartKeysFrom(firstCompletedSeg, nowKey)) {
      if (key === nowKey) break;
      if (bySeg.has(key)) {
        flushBlank();
        continue;
      }
      if (blankFrom === null) blankFrom = key;
      blankTo = key;
    }
    flushBlank();
  }
  const blocks = [...bySeg.values()].sort((a, b) => a.at - b.at);
  return {
    blocks,
    currentKey: nowKey,
    oldRows: usableRows.filter((row) => row.at < windowStart),
    visibleRows: usableRows.filter((row) => row.at >= windowStart),
  };
}

/**
 * 遗忘投影的只读取料路径（全部显式或从显式目录推出，不读 cwd）。
 * 顺序：显式 runtimeDir → memoryIndexFile 父目录 → topicStoreFile 父目录。
 */
function forgetFilesOf(options = {}) {
  let runtimeDir = isNonEmptyText(options.runtimeDir) ? options.runtimeDir.trim() : null;
  if (runtimeDir === null) {
    for (const candidate of [options.memoryIndexFile, options.topicStoreFile]) {
      if (isNonEmptyText(candidate)) { runtimeDir = dirname(candidate.trim()); break; }
    }
  }
  const dataDir = isNonEmptyText(options.dataDir) ? options.dataDir.trim() : DEFAULT_DATA_DIR;
  const memoryIndexFile = isNonEmptyText(options.memoryIndexFile)
    ? options.memoryIndexFile.trim()
    : (runtimeDir === null ? null : join(runtimeDir, 'memory-index.json'));
  const chainFile = isNonEmptyText(options.expectationChainsFile)
    ? options.expectationChainsFile.trim()
    : (runtimeDir === null ? null : join(runtimeDir, 'expectation-chains.json'));
  return { dataDir, memoryIndexFile, chainFile, paramsFile: join(dataDir, 'belief-params.json') };
}

function readForgetBasis(files) {
  let index;
  if (files.memoryIndexFile !== null && existsSync(files.memoryIndexFile)) {
    // 缺索引 ⇒ 空索引（全未挂桩，原口径）；坏索引抛出（fail-visible，不当空掩盖）。
    index = compiled.memoryIndexFile().readMemoryIndex(files.memoryIndexFile).index;
  }
  let chains = [];
  if (files.chainFile !== null && existsSync(files.chainFile)) {
    const params = compiled.beliefWire().loadBeliefParams(files.paramsFile);
    chains = compiled.expectationChainWire().readExpectationChainStore(params, files.chainFile).chains;
  }
  return { index, chains };
}

/**
 * 把镜像行投影成「她此刻能想起来的样子」（纯只读；不改入参 rows）。
 * 返回投影后的新行（带 ref/seg/stage/text）：kept 保留原文；tokens-only 只剩 tokens.join(' ')；
 * forgotten 原文清空且不再出现在投影链里（由渲染层保留占位，不静默失忆）。
 */
export function projectMirrorForgetting(rows, options = {}) {
  const { daypartKeyOf } = loadSync('../../../app/dist/core/subconscious/daypart.js');
  const allRows = (Array.isArray(rows) ? rows : [])
    .filter((row) => isRecord(row) && typeof row.text === 'string' && Number.isFinite(row.at));
  const usableRows = Number.isFinite(options.nowSeconds)
    ? allRows.filter((row) => row.at <= options.nowSeconds)
    : allRows;
  const assigned = orderedRowsWithRefs(usableRows, daypartKeyOf);
  const files = forgetFilesOf(options);
  const { index, chains } = readForgetBasis(files);
  const tokensOf = typeof options.tokensOf === 'function' ? options.tokensOf : tokensExtractorOf(files.dataDir);

  const bySeg = new Map();
  const tokensByRef = new Map();
  for (const { row, seg, ref } of assigned) {
    const tokens = tokensOf(row.text);
    const cleaned = Array.isArray(tokens) ? Object.freeze([...tokens]) : Object.freeze([]);
    tokensByRef.set(ref, cleaned);
    let block = bySeg.get(seg);
    if (block === undefined) {
      block = {
        id: `dsh#${seg}`, level: '时段', kind: 'chat', seg,
        entries: [], sourceEventSeqs: [], at: row.at, lastAt: row.at,
      };
      bySeg.set(seg, block);
    }
    block.entries.push({ ref, at: row.at, text: row.text, tokens: cleaned, who: row.who, seq: row.seq ?? null });
    block.sourceEventSeqs.push(row.seq ?? null);
    block.at = Math.min(block.at, row.at);
    block.lastAt = Math.max(block.lastAt, row.at);
  }
  const chain = [...bySeg.values()].sort((a, b) => a.at - b.at);
  const now = Number.isFinite(options.nowSeconds)
    ? options.nowSeconds
    : (usableRows.length > 0 ? Math.max(...usableRows.map((row) => row.at)) : 0);

  const projection = compiled.forgetWire().projectChainForRead({
    chain,
    ...(index === undefined ? {} : { index }),
    chains,
    now,
  });
  const forgottenRefs = new Set(projection.forgottenRefs);
  const tokensOnlyRefs = new Set(projection.tokensOnlyRefs);
  const projectedByRef = new Map();
  for (const block of projection.chain) {
    for (const entry of block.entries) projectedByRef.set(entry.ref, entry);
  }

  const projectedRows = assigned.map(({ row, seg, ref }) => {
    const stage = forgottenRefs.has(ref)
      ? 'forgotten'
      : (tokensOnlyRefs.has(ref) ? 'tokens-only' : 'kept');
    const projectedEntry = projectedByRef.get(ref);
    const text = stage === 'kept'
      ? row.text
      : (stage === 'tokens-only' && typeof projectedEntry?.text === 'string' ? projectedEntry.text : '');
    return Object.freeze({
      seq: row.seq ?? null,
      who: row.who,
      at: row.at,
      ...(row.turn === undefined ? {} : { turn: row.turn }),
      ref,
      seg,
      stage,
      text,
      tokens: tokensByRef.get(ref) ?? Object.freeze([]),
    });
  });

  return Object.freeze({
    schema: 'xinyun-session-mirror-forget/v1',
    rows: Object.freeze(projectedRows),
    kept: projection.kept,
    tokensOnly: projection.tokensOnly,
    forgotten: projection.forgotten,
    forgottenRefs: projection.forgottenRefs,
    tokensOnlyRefs: projection.tokensOnlyRefs,
    bases: projection.bases,
  });
}

/** 单条退化行/块头的「她眼里的样子」措辞（kept 不给后缀，保持原输出兼容）。 */
function degradationTextOf(stage, tokensText) {
  if (stage === 'forgotten') return '（内容想不起来了）';
  if (stage === 'tokens-only') {
    const normalized = typeof tokensText === 'string' ? tokensText.trim() : '';
    return normalized === '' ? '（模糊了，读不全）' : `（模糊了，只记得几个词：${normalized}）`;
  }
  return '';
}

/** 同一时段的多条投影行 → 块头/时段摘要后缀；全 kept ⇒ 空串（原样折叠）。 */
function suffixOfProjectedRows(projectedRows) {
  let tokensOnly = 0;
  let forgotten = 0;
  const tokenTexts = [];
  for (const entry of projectedRows) {
    if (entry.stage === 'tokens-only') {
      tokensOnly += 1;
      const piece = entry.text.trim();
      if (piece !== '' && !tokenTexts.includes(piece)) tokenTexts.push(piece);
    } else if (entry.stage === 'forgotten') {
      forgotten += 1;
    }
  }
  if (tokensOnly === 0 && forgotten === 0) return '';
  const parts = [];
  if (tokensOnly > 0) {
    parts.push(tokenTexts.length > 0 ? `模糊了，只记得几个词：${tokenTexts.join('；')}` : '模糊了，读不全');
  }
  if (forgotten > 0) parts.push('内容想不起来了');
  return `（${parts.join('；')}）`;
}

const OLD_VIEW_SEGMENT_LIMIT = 12;

/**
 * 链只写到上一次 tidy 的 closing 时段；如果用户隔了几天才回来，当前这一轮开始时
 * 链尾还停在旧对话上。读侧把「链尾之后、当前时段之前」补成一个不入库的临时 span，
 * 让第一轮就能看到空白（真正落链仍由后续 tidy 完成）。
 */
function chainTailGapOf(chainBlocks, nowSeconds) {
  const { daypartKeyOf, compareDaypartKeys, daypartKeysBetween } = loadSync('../../../app/dist/core/subconscious/daypart.js');
  const nowKey = daypartKeyOf(Math.floor(nowSeconds)).key;
  let end = null;
  const consider = (key) => {
    if (!isNonEmptyText(key) || !key.includes('#')) return;
    if (end === null || compareDaypartKeys(end, key) < 0) end = key;
  };
  for (const block of chainBlocks) {
    if (!isRecord(block)) continue;
    if (isRecord(block.span) && isNonEmptyText(block.span.to)) consider(block.span.to);
    const entries = Array.isArray(block.entries) ? block.entries : [];
    for (const entry of entries) {
      if (isRecord(entry) && Number.isFinite(entry.at)) consider(daypartKeyOf(Math.floor(entry.at)).key);
    }
    if (entries.length === 0 && !isRecord(block.span) && isNonEmptyText(block.seg)) consider(block.seg);
  }
  if (end === null || compareDaypartKeys(end, nowKey) >= 0) return null;
  const keys = daypartKeysBetween(end, nowKey).filter((key) => key !== nowKey);
  if (keys.length === 0) return null;
  const from = keys[0];
  const to = keys[keys.length - 1];
  return Object.freeze({
    seg: from, level: '时段', entries: Object.freeze([]),
    span: Object.freeze({ from, to }), sourceEventSeqs: Object.freeze([]),
  });
}

function chainStartEpochOf(blocks) {
  const { daypartKeyStartOf } = loadSync('../../../app/dist/core/subconscious/daypart.js');
  let start = null;
  const consider = (value) => {
    if (typeof value === 'number' && Number.isFinite(value) && (start === null || value < start)) start = value;
  };
  for (const block of blocks) {
    if (!isRecord(block)) continue;
    if (isRecord(block.span) && isNonEmptyText(block.span.from)) {
      try { consider(daypartKeyStartOf(block.span.from)); } catch { /* 坏块由上层校验 */ }
    }
    for (const entry of Array.isArray(block.entries) ? block.entries : []) {
      if (isRecord(entry)) consider(entry.at);
    }
  }
  return start;
}

/**
 * 由 DSH session log 构建折叠日志块。
 * 没有可用的带时间行（或镜像读取失败）返回 null，由调用方使用 chat-log 兼容路径。
 * 镜像行先按 memory-v2 遗忘投影渲染成「她眼里的样子」，再排成
 * 当前时段原文 / 已完成时段块头 / 7 天外折叠提示（旧时段按 kept/tokens-only/forgotten 标注）。
 */
export function buildSessionLogBlock(input = {}) {
  const mirrored = mirrorSessionRows(input.events, {
    beforeTurn: input.beforeTurn,
    ...(Number.isInteger(input.minTurn) ? { minTurn: input.minTurn } : {}),
  });
  const topicStoreFile = isNonEmptyText(input.topicStoreFile)
    ? input.topicStoreFile.trim()
    : (isNonEmptyText(input.runtimeDir) ? join(input.runtimeDir, 'topic-store.json') : null);
  let chainBlocks = null;
  if (topicStoreFile !== null && existsSync(topicStoreFile)) {
    const store = loadSync('../../../app/dist/adapters/topic-store-file.js').readTopicStore(topicStoreFile).store;
    if (Array.isArray(store.blocks) && store.blocks.length > 0) {
      chainBlocks = loadSync('../../../app/dist/core/memory/merge.js').readableBlocksOf(store.blocks);
    }
  }
  // 迁移档案：尚没有任何 DSH 行时，链本身就是她的旧历史；不能因为没有新 session 就把旧历史藏掉。
  if (mirrored.rows.length === 0 && chainBlocks === null) return null;
  // 缺时间就不猜；整块退回兼容路径，而不是把旧行错误地塞进当前时段。
  if (mirrored.undated > 0) return null;
  const app = loadSync('../../../app/dist/adapters/ui-api-prompt-log.js');
  const core = loadSync('../../../app/dist/core/prompt/log-block.js');
  const { daypartKeyOf } = loadSync('../../../app/dist/core/subconscious/daypart.js');
  const rows = mirrored.rows;
  const built = mirrorSessionBlocks(rows, input.nowSeconds);
  const usableRows = rows.filter((row) => row.at <= input.nowSeconds);

  // 投影：只读 memory-index/期待链（如存在）＋原 forget-stages 阈值；不写任何文件。
  const projected = projectMirrorForgetting(usableRows, {
    nowSeconds: input.nowSeconds,
    ...(isNonEmptyText(input.runtimeDir) ? { runtimeDir: input.runtimeDir } : {}),
    ...(isNonEmptyText(input.dataDir) ? { dataDir: input.dataDir } : {}),
    ...(isNonEmptyText(input.memoryIndexFile) ? { memoryIndexFile: input.memoryIndexFile } : {}),
    ...(isNonEmptyText(input.expectationChainsFile) ? { expectationChainsFile: input.expectationChainsFile } : {}),
    ...(isNonEmptyText(input.topicStoreFile) ? { topicStoreFile: input.topicStoreFile } : {}),
    ...(typeof input.tokensOf === 'function' ? { tokensOf: input.tokensOf } : {}),
  });
  const projectedByRef = new Map(projected.rows.map((entry) => [entry.ref, entry]));
  const refOfRow = new Map();
  for (const item of orderedRowsWithRefs(usableRows, daypartKeyOf)) refOfRow.set(item.row, item.ref);

  // 当前时段原文：kept 原样；tokens-only/forgotten 只露词元或占位（不还原原文、不静默删行）。
  const viewRows = built.visibleRows.map((row) => {
    const entry = projectedByRef.get(refOfRow.get(row));
    if (entry === undefined || entry.stage === 'kept') return row;
    return { ...row, text: degradationTextOf(entry.stage, entry.text) };
  });

  // 〔单一读侧〕有链就用链的 `readableBlocksOf`（合并后的索引 + span 空白块），不再用镜像逐时段块。
  let blocksForPrompt = chainBlocks ?? built.blocks;
  if (chainBlocks !== null) {
    const tail = chainTailGapOf(chainBlocks, input.nowSeconds);
    if (tail !== null) blocksForPrompt = [...chainBlocks, tail];
  }
  const actionsBySeg = actionLabelsBySegOf(input.runtimeDir);
  const chainStart = chainBlocks === null ? null : chainStartEpochOf(chainBlocks);
  const rowStart = rows.length > 0 ? rows[0].at : null;
  const startedAtSeconds = [chainStart, rowStart].filter((value) => typeof value === 'number' && Number.isFinite(value))
    .reduce((min, value) => (min === null || value < min ? value : min), null)
    ?? input.nowSeconds;
  const block = app.v2LogBlockOf({
    nowSeconds: input.nowSeconds,
    ...(Number.isInteger(input.turn) ? { turn: input.turn } : {}),
    ...(actionsBySeg === null ? {} : { actionsBySeg }),
  }, { blocks: blocksForPrompt }, viewRows, startedAtTextOf(startedAtSeconds));
  if (typeof block !== 'string' || block === '') return block;

  const projectedBySeg = new Map();
  for (const entry of projected.rows) {
    const list = projectedBySeg.get(entry.seg) ?? [];
    list.push(entry);
    projectedBySeg.set(entry.seg, list);
  }

  // 块头遗忘标注：链路径按条目的 ref 找退化阶段；无链时仍按镜像时段块。
  const suffixes = new Map();
  if (chainBlocks !== null) {
    for (const item of chainBlocks) {
      const entries = Array.isArray(item.entries) ? item.entries : [];
      if (entries.length === 0) continue;
      const list = entries.map((entry) => projectedByRef.get(entry.ref)).filter(Boolean);
      const suffix = suffixOfProjectedRows(list);
      if (suffix !== '') suffixes.set(app.promptBlockLabelOf(item), suffix);
    }
  } else {
    for (const item of built.blocks) {
      const suffix = suffixOfProjectedRows(projectedBySeg.get(item.seg) ?? []);
      if (suffix !== '') suffixes.set(core.daypartLabelOfKey(item.seg).label, suffix);
    }
  }
  let lines = block.split('\n');
  if (suffixes.size > 0) {
    lines = lines.map((line) => {
      for (const [label, suffix] of suffixes) {
        if (line.startsWith(`${label} ｜ `)) return `${line}${suffix}`;
      }
      return line;
    });
  }

  if (chainBlocks === null && built.oldRows.length > 0) {
    // 7 天外旧时段：仍按各自投影标注（保留最近若干段），完全想不起来的段也留块头占位。
    const windowStart = input.nowSeconds - 7 * 86400;
    const oldBySeg = new Map();
    for (const entry of projected.rows) {
      if (entry.at >= windowStart) continue;
      const list = oldBySeg.get(entry.seg) ?? [];
      list.push(entry);
      oldBySeg.set(entry.seg, list);
    }
    const oldGroups = [...oldBySeg.entries()]
      .map(([seg, list]) => ({
        seg,
        at: Math.min(...list.map((entry) => entry.at)),
        line: `${core.daypartLabelOfKey(seg).label} ｜ 聊天${suffixOfProjectedRows(list)}`,
      }))
      .sort((a, b) => a.at - b.at);
    const shown = oldGroups.slice(-OLD_VIEW_SEGMENT_LIMIT);
    const hiddenCount = oldGroups.length - shown.length;
    const oldLines = [
      ...(hiddenCount > 0 ? [`（更早还有 ${String(hiddenCount)} 个时段已折叠，记不清了）`] : []),
      ...shown.map((group) => group.line),
    ];
    // v2LogBlockOf 只有在“收到旧块”时才给折叠提示；这里旧块已不传，自己在开头补那一句。
    const head = [lines[0], '', ...core.LOG_RECALL_LINES];
    if (oldLines.length > 0) head.push('', ...oldLines);
    lines = [...head, ...lines.slice(1)];
  }
  return lines.join('\n');
}

export const SESSION_MIRROR_SOURCES = Object.freeze(['dsh-session']);
