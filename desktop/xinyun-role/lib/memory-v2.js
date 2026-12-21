/**
 * lib/memory-v2.js —— 〔memory-v2 迁移·时段收尾整理基础〕薄适配（显式 runtimeDir/dataDir）
 *
 * 复用原软件已编译实现（不复制整理算法、不建第二套记忆库、不触碰现有 memory.json）：
 *  - `app/dist/adapters/topic-store-file.ts`：`closeDaypartAndPersist`／`readTopicStore`／
 *    `writeTopicStore`／`loadTopicStoreFileConfig`（库形状与原子写仍在原链）；
 *  - `app/dist/adapters/daypart-tidy-wire.ts`：`closeDaypartOnBoundary`（边界跳过＋失败缺口）；
 *  - `app/dist/core/memory/daypart-close-tidy.ts`：`shouldTidyAtDaypartEnd`（原判定门）；
 *  - `app/dist/core/memory/topic-agent-tidy-data.ts`：`parseTidyPegTable`／`extractTidyPromptBody`；
 *  - `app/dist/core/subconscious/token-dictionary.ts`：`loadTokenDictionary`／`posByForm`；
 *  - `app/dist/core/subconscious/daypart.ts`：`daypartKeyOf`。
 *
 * 落点：
 *  - 话题库：`<runtimeDir>/topic-store.json`（原 topic-store/v8 磁盘形状，原子写）；
 *  - 整理边界/缺口：`<runtimeDir>/snapshot.json` 的 `character.lastTidyAt` / `character.lastTidyGap`
 *    （沿用原 `window-boundary.ts` 口径；只合并这两格，snapshot 其他字段原样保留）；
 *  - 事件来源：插件自己的回合档 `<runtimeDir>/turns/<n>.json`（顶层 `at`／`user`／`her[]`），
 *    适配成原 `TidyEvent` 形状（原 helper 认的是原软件的 `input.what`／`input.atEpochSeconds`，
 *    插件回合档形状不同，故由本适配层做字段映射，不复制整理判定）。
 *  - 模型口：一次性 DSH LLM 调用（复用 `lib/dsh-llm-port.js`；不建会话、不写聊天/档案），
 *    可注入 `askModel` 便于测试。
 *
 * 纪律：
 *  - 缺 runtimeDir/dataDir 一律抛；不读 cwd 定位数据件/库（数据件路径全部由显式 dataDir 推导）；
 *  - 原 `shouldTidyAtDaypartEnd` 不满足 ⇒ skipped：不调模型、不读写话题库、不写 snapshot；
 *  - 同一时段已整理 ⇒ 原边界标记幂等跳过，不调模型；
 *  - 坏话题库/缺数据件/模型失败 ⇒ fail-visible（返回 gap 并落 snapshot.lastTidyGap，标记不动），
 *    不写半截话题库（失败时恢复整理前字节），不阻断对话；
 *  - 现有 memory.json／turns／chat-log／snapshot 其他字段不动。
 */
import './compiled-data-paths.js';

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { ensureCompiledDataPaths, DEFAULT_DATA_DIR } from './compiled-data-paths.js';
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import { createDshLlmPort } from './dsh-llm-port.js';
import { runBeliefReflection as runBeliefReflectionOf } from './belief-reflection.js';
import { runMemoryV2ExpectationStage, runMemoryV2ExpectationSettleStage } from './expectation-chain.js';
import { registerCreedPendingAfterTidy } from './creed.js';
import { appendMirrorDaypartBlocks } from './mirror-chain.js';

export const MEMORY_V2_TOPIC_STORE_FILE = 'topic-store.json';
export const MEMORY_V2_SCHEMA = 'xinyun-memory-v2-reading/v1';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

const compiled = {
  topicStoreFile: () => loadSync('../../../app/dist/adapters/topic-store-file.js'),
  wire: () => loadSync('../../../app/dist/adapters/daypart-tidy-wire.js'),
  packWire: () => loadSync('../../../app/dist/adapters/pack-wire.js'),
  snapshot: () => loadSync('../../../app/dist/core/snapshot.js'),
  topicAgent: () => loadSync('../../../app/dist/core/memory/topic-agent.js'),
  tokenDictionary: () => loadSync('../../../app/dist/core/subconscious/token-dictionary.js'),
  daypart: () => loadSync('../../../app/dist/core/subconscious/daypart.js'),
  windowBoundary: () => loadSync('../../../app/dist/adapters/window-boundary.js'),
  daypartCloseTidy: () => loadSync('../../../app/dist/core/memory/daypart-close-tidy.js'),
  indexStore: () => loadSync('../../../app/dist/core/memory/index-store.js'),
  memoryIndexFile: () => loadSync('../../../app/dist/adapters/memory-index-file.js'),
};

/** 显式路径集合（不读 cwd）。 */
export function memoryV2Paths(runtimeDir) {
  if (!isNonEmptyText(runtimeDir)) {
    throw new XinyunError('ARCHIVE_PATH_INVALID', 'memory-v2 需要显式 runtimeDir（不允许依赖 cwd）', {
      stage: 'memory-v2', retryable: false,
    });
  }
  const root = runtimeDir.trim();
  return Object.freeze({
    runtimeDir: root,
    topicStoreFile: join(root, MEMORY_V2_TOPIC_STORE_FILE),
    memoryIndexFile: join(root, 'memory-index.json'),
    snapshotPath: join(root, 'snapshot.json'),
    turnsDir: join(root, 'turns'),
  });
}

/**
 * 〔R3 挂桩·只写索引〕原 `ui-api-memory-v2-tidy.ts:tidyPegIndexStage` 的薄编排（不复制算法）：
 *  - 读本段整理后的桩（从显式 storeFile 现读，`data.pegs` 作桩表校验）与显式 `indexFile`；
 *     坏索引 ⇒ 抛前不写盘（原样保留）；
 *  - `compiled core/memory/daypart-close-tidy.js:pegIndexWritesOf` 出写单（句序号越界进 gaps，不猜 ref）；
 *  - `compiled core/memory/index-store.js:withPegOf` 逐条落索引（块一字不动）；
 *  - `compiled adapters/memory-index-file.js:writeMemoryIndex` 原子写＋回读校验；
 *  - 写后用 `storeFile` 回读比字节＋块 hash（只写索引不该改块）。
 * 缺块（pack 没落块）⇒ 跳过并记 gap，不编 ref；任何失败只进读数 `gaps`，不抛。
 */
export function runMemoryV2PegIndexStage(input = {}) {
  const seg = isNonEmptyText(input.seg) ? input.seg.trim() : '';
  const indexFile = isNonEmptyText(input.indexFile) ? input.indexFile.trim() : '';
  const storeFile = isNonEmptyText(input.storeFile) ? input.storeFile.trim() : '';
  const table = isRecord(input.table) && Array.isArray(input.table.pegs) ? input.table : null;
  const block = isRecord(input.block) && Array.isArray(input.block.entries) ? input.block : null;
  const gaps = [];
  const reading = (fields = {}) => Object.freeze({
    stage: 'R3',
    seg,
    blockId: block === null ? null : (typeof block.id === 'string' ? block.id : null),
    blockHash: block === null ? null : (typeof block.hash === 'string' ? block.hash : null),
    blockEntries: block === null ? 0 : block.entries.length,
    pegsCount: 0,
    writes: 0,
    indexWritten: false,
    indexVerified: null,
    blockHashUnchanged: null,
    ok: gaps.length === 0,
    gaps: Object.freeze([...gaps]),
    ...fields,
  });
  if (seg === '' || indexFile === '' || storeFile === '' || table === null) {
    gaps.push('R3 挂桩需要显式 seg/indexFile/storeFile/table（不允许依赖 cwd）');
    return reading({ ok: false });
  }
  if (block === null) {
    gaps.push(`R3 挂桩跳过：本段（${seg}）pack 没有落块 ⇒ 挂桩无处可指（不猜 ref）`);
    return reading({ ok: false, skipped: true });
  }
  let storeBefore;
  let pegs;
  try {
    storeBefore = readFileSync(storeFile, 'utf8');
    const store = compiled.topicStoreFile().readTopicStore(storeFile, table).store;
    pegs = Array.isArray(store.pegs) ? store.pegs : [];
  } catch (error) {
    gaps.push(`R3 挂桩读取话题库失败：${messageOf(error)}`);
    return reading({ ok: false });
  }
  let index;
  try {
    index = compiled.memoryIndexFile().readMemoryIndex(indexFile).index;
  } catch (error) {
    gaps.push(`R3 挂桩读取记忆索引失败（坏索引原样保留、不覆盖）：${messageOf(error)}`);
    return reading({ ok: false, pegsCount: pegs.length });
  }
  let writeReading;
  try {
    writeReading = compiled.daypartCloseTidy().pegIndexWritesOf({ seg, pegs, blockEntries: block.entries });
  } catch (error) {
    gaps.push(`R3 挂桩写单生成失败：${messageOf(error)}`);
    return reading({ ok: false, pegsCount: pegs.length });
  }
  for (const gap of writeReading.gaps) gaps.push(`R3 挂桩：${gap}`);
  let next = index;
  try {
    for (const write of writeReading.writes) next = compiled.indexStore().withPegOf(next, write.ref, write.peg);
  } catch (error) {
    gaps.push(`R3 挂桩落索引失败（未写盘）：${messageOf(error)}`);
    return reading({ ok: false, pegsCount: pegs.length, writes: writeReading.writes.length });
  }
  let indexWritten = false;
  let indexVerified = null;
  let blockHashUnchanged = null;
  try {
    if (writeReading.writes.length > 0) {
      const written = compiled.memoryIndexFile().writeMemoryIndex(indexFile, next);
      indexWritten = true;
      indexVerified = written.verified === true;
      if (indexVerified !== true) gaps.push('R3 挂桩写索引后回读校验不一致');
    }
    const storeAfter = readFileSync(storeFile, 'utf8');
    const afterBlocks = compiled.topicStoreFile().readTopicStore(storeFile, table).store.blocks ?? [];
    const seen = afterBlocks.find((item) => item.seg === seg) ?? null;
    blockHashUnchanged = storeAfter === storeBefore && seen !== null && seen.hash === block.hash;
    if (!blockHashUnchanged) gaps.push('R3 挂桩后回读话题库：块文件字节或块 hash 变了（R3 只该写索引）');
  } catch (error) {
    gaps.push(`R3 挂桩写索引/回读失败：${messageOf(error)}`);
  }
  return reading({
    pegsCount: pegs.length,
    writes: writeReading.writes.length,
    indexWritten,
    indexVerified,
    blockHashUnchanged,
  });
}

/**
 * 打包词元抽取：显式从 `dataDir` 读原数据件（`synonyms.json`／`word-class.json`），
 * 复用 compiled `core/memory/token-index.js:extractTokens`；不读 cwd；缺/坏在真正取词时抛
 * （由调用方记 `packGap` fail-visible）。
 */
function loadPackTokensOf(dataDir) {
  const tokenIndex = loadSync('../../../app/dist/core/memory/token-index.js');
  const garble = loadSync('../../../app/dist/core/memory/garble.js');
  let tables = null;
  return (line) => {
    if (tables === null) {
      const synonymsFile = join(dataDir, 'synonyms.json');
      const wordClassFile = join(dataDir, 'word-class.json');
      let table;
      let words;
      try {
        table = tokenIndex.loadSynonymTable(synonymsFile);
      } catch (error) {
        throw new Error(`读不到/解析不了词根表 ${synonymsFile}：${messageOf(error)}`);
      }
      try {
        words = garble.loadWordClass(wordClassFile);
      } catch (error) {
        throw new Error(`读不到/解析不了词表件 ${wordClassFile}：${messageOf(error)}`);
      }
      tables = { table, words };
    }
    return tokenIndex.extractTokens(line.text, tables.table, tokenIndex.TOKEN_TOP, tables.words);
  };
}

function normalizeNowMs(input) {
  if (typeof input.nowMs === 'number' && Number.isFinite(input.nowMs)) return Math.floor(input.nowMs);
  if (typeof input.nowSeconds === 'number' && Number.isFinite(input.nowSeconds)) return Math.floor(input.nowSeconds * 1000);
  if (typeof input.now === 'number' && Number.isFinite(input.now)) {
    return Math.floor(input.now < 1e12 ? input.now * 1000 : input.now);
  }
  throw new XinyunError('INVALID_INPUT', 'memory-v2 需要显式 nowMs 或 nowSeconds（不隐式读钟）', {
    stage: 'memory-v2', retryable: false,
  });
}

function parseDaypartCloseParams(file) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
  } catch (error) {
    throw new Error(`读不到/解析不了收尾参数件 ${file}：${messageOf(error)}`);
  }
  if (!isRecord(raw) || raw.kind !== 'daypart-close-params') {
    throw new Error(`收尾参数件 kind 须为 'daypart-close-params'（${file}）：${JSON.stringify(raw?.kind ?? null)}`);
  }
  const params = raw.params;
  if (!isRecord(params)) throw new Error(`收尾参数件缺 params（${file}）`);
  const readPositiveInt = (key) => {
    const value = params[key];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      throw new Error(`收尾参数件 params.${key} 须为 ≥1 的整数（${file}）：${JSON.stringify(value)}`);
    }
    return value;
  };
  return Object.freeze({
    minTurns: readPositiveInt('minTurns'),
    idleMs: readPositiveInt('idleMs'),
    file,
  });
}

/**
 * 从显式 dataDir 读取原数据件（promptBody / 桩表 / 词性表 / 收尾参数）。
 * 缺件或形状不符一律抛（不编造、不退回常量）。
 */
export function loadMemoryV2Data(input = {}) {
  const dataDir = isNonEmptyText(input.dataDir) ? input.dataDir.trim() : '';
  if (dataDir === '') {
    throw new XinyunError('INVALID_INPUT', 'memory-v2 需要显式 dataDir（不允许依赖 cwd）', {
      stage: 'memory-v2', retryable: false,
    });
  }
  ensureCompiledDataPaths(dataDir);
  const agent = compiled.topicAgent();
  const promptRel = agent.TIDY_V19_PROMPT_PATH;
  let promptFile = isNonEmptyText(input.promptFile)
    ? input.promptFile.trim()
    : join(resolve(dataDir, '..', '..'), promptRel);
  if (!isNonEmptyText(input.promptFile) && !existsSync(promptFile)) {
    const fallback = join(resolve(DEFAULT_DATA_DIR, '..', '..'), promptRel);
    if (existsSync(fallback)) promptFile = fallback;
  }
  let promptMarkdown;
  try {
    promptMarkdown = readFileSync(promptFile, 'utf8');
  } catch (error) {
    throw new Error(`读不到提示词正文 ${promptFile}：${messageOf(error)}`);
  }
  const promptBody = agent.extractTidyPromptBody(promptMarkdown);
  const storeConfigFile = join(dataDir, 'topic-store-file.json');
  let storeConfig;
  try {
    storeConfig = compiled.topicStoreFile().loadTopicStoreFileConfig(storeConfigFile);
  } catch (error) {
    throw new Error(`读不到/校验不了话题库路径版本件 ${storeConfigFile}：${messageOf(error)}`);
  }

  const pegsFile = join(dataDir, 'motifs.json');
  let pegsRaw;
  try {
    pegsRaw = JSON.parse(readFileSync(pegsFile, 'utf8').replace(/^\uFEFF/u, ''));
  } catch (error) {
    throw new Error(`读不到/解析不了桩表 ${pegsFile}：${messageOf(error)}`);
  }
  const pegs = agent.parseTidyPegTable(pegsRaw, pegsFile);

  const dictFile = join(dataDir, 'token-dictionary.json');
  let dictionary;
  try {
    dictionary = compiled.tokenDictionary().loadTokenDictionary(dictFile);
  } catch (error) {
    throw new Error(`读不到/解析不了词性表 ${dictFile}：${messageOf(error)}`);
  }
  const posOf = compiled.tokenDictionary().posByForm(dictionary);
  const daypartParams = parseDaypartCloseParams(join(dataDir, 'daypart-close.json'));
  return Object.freeze({
    dataDir,
    promptFile,
    promptBody,
    promptVersion: agent.TIDY_V19_PROMPT_VERSION,
    storeConfig,
    pegs,
    pegsFile,
    posOf,
    dictionaryFile: dictFile,
    daypartParams,
  });
}

/** 把 DSH session 镜像行映射成 `TidyEvent`；不读 turns，不另建句库。 */
export function tidyEventFromMirrorRows(rows, daypartKey, options = {}) {
  const daypartKeyOf = compiled.daypart().daypartKeyOf;
  const keyOf = (at) => (options.utcOffsetHours === undefined
    ? daypartKeyOf(Math.floor(at)).key
    : daypartKeyOf(Math.floor(at), options.utcOffsetHours).key);
  const sentences = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!isRecord(row) || !isNonEmptyText(row.text) || !Number.isFinite(row.at)) continue;
    if (keyOf(row.at) !== daypartKey) continue;
    sentences.push(Object.freeze({
      speaker: row.who === 'her' ? 'her' : 'user',
      text: row.text,
      t: row.at,
    }));
  }
  if (sentences.length === 0) return null;
  return Object.freeze({ eventId: daypartKey, daypartKey, sentences: Object.freeze(sentences) });
}

/** 给 runMemoryV2Tidy 的时段闸门提供与 turn 记录同形的统计，不写 turns。 */
function turnRecordsFromMirrorRows(rows) {
  const byTurn = new Map();
  let synthetic = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!isRecord(row) || !isNonEmptyText(row.text) || !Number.isFinite(row.at)) continue;
    const key = Number.isInteger(row.turn) ? row.turn : `at:${row.at}`;
    let record = byTurn.get(key);
    if (record === undefined) {
      synthetic += 1;
      record = { turn: Number.isInteger(row.turn) ? row.turn : synthetic, at: row.at, user: '', her: [] };
      byTurn.set(key, record);
    }
    record.at = Math.max(record.at, row.at);
    if (row.who === 'her') record.her.push(row.text);
    else record.user = record.user === '' ? row.text : `${record.user}\n${row.text}`;
  }
  return [...byTurn.values()].sort((a, b) => a.at - b.at || a.turn - b.turn);
}

function restoreStoreFile(storeFile, beforeText) {
  let current = null;
  try { current = existsSync(storeFile) ? readFileSync(storeFile, 'utf8') : null; } catch { current = null; }
  if (current === beforeText) return false;
  if (beforeText === null) {
    try { rmSync(storeFile, { force: true }); } catch { /* 清掉本次新写的文件即可 */ }
    return true;
  }
  mkdirSync(dirname(storeFile), { recursive: true });
  const tmp = `${storeFile}.restore.tmp`;
  writeFileSync(tmp, beforeText, 'utf8');
  renameSync(tmp, storeFile);
  return true;
}

function applySnapshotPatch(snapshotPath, patch) {
  if (patch === null || patch === undefined) return false;
  if (!existsSync(snapshotPath)) return false;
  compiled.snapshot().mergeSnapshot(snapshotPath, patch);
  return true;
}

function defaultAskModelFactory(input) {
  const ctx = input.ctx ?? null;
  const llmConfig = isRecord(input.llmConfig) ? input.llmConfig : {};
  return async (request) => {
    const port = createDshLlmPort(ctx, {
      ...llmConfig,
      temperature: request.temperature,
      maxTokens: request.maxTokens,
      ...(input.signal instanceof AbortSignal ? { signal: input.signal } : {}),
      ...(isNonEmptyText(request.thinkingParams?.reasoning_effort)
        ? { reasoningEffort: request.thinkingParams.reasoning_effort } : {}),
      ...(typeof input.now === 'function' ? { now: input.now } : {}),
    });
    const reply = await port.speech({
      userMessage: request.prompt,
      ...(isNonEmptyText(request.thinkingParams?.reasoning_effort)
        ? { reasoningEffort: request.thinkingParams.reasoning_effort } : {}),
    });
    return typeof reply === 'string' ? reply : String(reply ?? '');
  };
}

/**
 * 时段收尾整理基础入口（显式 runtimeDir/dataDir/nowMs；原链调用点）。
 * @returns {Promise<object>} 读数（ok/skipped/called/tidied/gap/markerAt/patch/modelCalls...）
 */
export async function runMemoryV2Tidy(input = {}) {
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  const dataDir = isNonEmptyText(input.dataDir) ? input.dataDir.trim() : '';
  if (runtimeDir === '' || dataDir === '') {
    throw new XinyunError('ARCHIVE_PATH_INVALID', 'runMemoryV2Tidy 需要显式 runtimeDir 与 dataDir（不允许依赖 cwd）', {
      stage: 'memory-v2', retryable: false, detail: { runtimeDir, dataDir },
    });
  }
  ensureCompiledDataPaths(dataDir);
  const paths = memoryV2Paths(runtimeDir);
  const mirrorRows = Array.isArray(input.mirrorRows) ? input.mirrorRows : null;
  const snapshotPath = isNonEmptyText(input.snapshotPath) ? input.snapshotPath.trim() : paths.snapshotPath;
  const turnsDir = isNonEmptyText(input.turnsDir) ? input.turnsDir.trim() : paths.turnsDir;
  const storeFile = isNonEmptyText(input.storeFile) ? input.storeFile.trim() : paths.topicStoreFile;
  const indexFile = isNonEmptyText(input.indexFile) ? input.indexFile.trim() : paths.memoryIndexFile;
  const nowMs = normalizeNowMs(input);
  const utcOffsetHours = Number.isFinite(input.utcOffsetHours) ? input.utcOffsetHours : undefined;
  const daypart = compiled.daypart();
  const nowKey = utcOffsetHours === undefined
    ? daypart.daypartKeyOf(Math.floor(nowMs / 1000)).key
    : daypart.daypartKeyOf(Math.floor(nowMs / 1000), utcOffsetHours).key;

  const baseReading = {
    schema: MEMORY_V2_SCHEMA,
    runtimeDir, dataDir, storeFile, indexFile, snapshotPath, turnsDir,
    source: 'dsh-session',
    nowMs, nowKey,
    closingDaypartKey: null,
    lastTurnAt: null,
    daypartTurns: 0,
    gate: null,
    boundaryBefore: null,
    pack: null,
    packGap: null,
    called: false,
    skipped: null,
    tidied: false,
    markerAt: null,
    gap: null,
    patch: null,
    snapshotPatchApplied: false,
    storeRestored: false,
    modelCalls: 0,
    modelErrors: [],
    chain: null,
    pegs: null,
    creedPending: null,
    expectation: null,
    belief: null,
    settled: null,
    gaps: Object.freeze([]),
  };

  const recordGap = (gap, extra = {}) => {
    const patch = existsSync(snapshotPath) ? compiled.windowBoundary().tidyGapOf({ at: nowMs, gap }) : null;
    let applied = false;
    try { applied = patch === null ? false : applySnapshotPatch(snapshotPath, patch); } catch { applied = false; }
    return Object.freeze({
      ...baseReading, ...extra,
      ok: false, tidied: false, gap, patch, snapshotPatchApplied: applied,
    });
  };

  if (mirrorRows === null) {
    return recordGap('时段收尾失败：缺少 DSH session 镜像行（不再读取 turns/records 兜底）');
  }
  let records;
  try {
    records = turnRecordsFromMirrorRows(mirrorRows);
  } catch (error) {
    return recordGap(`时段收尾失败：${messageOf(error)}`);
  }
  if (records.length === 0) {
    return Object.freeze({
      ...baseReading, ok: true,
      skipped: 'DSH session 镜像为空 ⇒ 不整理、不调模型',
    });
  }
  const keyRefOfAt = (at) => (utcOffsetHours === undefined
    ? daypart.daypartKeyOf(Math.floor(at))
    : daypart.daypartKeyOf(Math.floor(at), utcOffsetHours));
  const keyOfAt = (at) => keyRefOfAt(at).key;
  // 最新轮次可能就在当前时段（回合提交点：本轮已写入 turns/）⇒ 要收尾的是「当前时段之前」的
  // 最近一个还有轮次的时段（原 post-turn 的 previousSample 口径）；当前时段尚未结束不整理。
  const priorTurns = records.filter((record) => keyOfAt(record.at) !== nowKey);
  if (priorTurns.length === 0) {
    return Object.freeze({
      ...baseReading,
      ok: true,
      skipped: `未跨时段（回合档里只有当前时段 ${nowKey} 的轮次）⇒ 不整理、不调模型`,
    });
  }
  const latestPrior = priorTurns[priorTurns.length - 1];
  const closingRef = keyRefOfAt(latestPrior.at);
  const closingDaypartKey = closingRef.key;
  const closingTurns = records.filter((record) => keyOfAt(record.at) === closingDaypartKey);
  const lastTurnAt = Math.floor(closingTurns[closingTurns.length - 1].at * 1000);
  const daypartTurns = closingTurns.length;

  // 跨出上一段 ⇒ 读原数据件并走原判定门。
  let data;
  try {
    data = loadMemoryV2Data({ dataDir, ...(isNonEmptyText(input.promptFile) ? { promptFile: input.promptFile.trim() } : {}) });
  } catch (error) {
    return recordGap(`时段收尾失败：${messageOf(error)}`, {
      closingDaypartKey, lastTurnAt, daypartTurns,
    });
  }
  const judgeMod = compiled.wire();
  const shouldTidy = loadSync('../../../app/dist/core/memory/daypart-close-tidy.js').shouldTidyAtDaypartEnd;
  const gate = shouldTidy({
    now: nowMs,
    lastTurnAt,
    daypartTurns,
    minTurns: data.daypartParams.minTurns,
    idleMs: data.daypartParams.idleMs,
    ...(utcOffsetHours === undefined ? {} : { utcOffsetHours }),
  });
  // 当前 compiled 的 shouldTidyAtDaypartEnd 只判「跨时段＋该段有内容」（注释称等空闲/轮数阈值已废止）；
  // 本迁移按任务口径仍把 `app/data/daypart-close.json` 的轮数/空闲阈值作为前置门（全取数据件，不写死），
  // 任一不满足即 skipped（不调模型/不读写库）；两道门都过才进入原 closeDaypartAndPersist。
  const idleActualMs = nowMs - lastTurnAt;
  const thresholdMisses = [];
  if (daypartTurns < data.daypartParams.minTurns) {
    thresholdMisses.push(`该段轮数 ${String(daypartTurns)} < minTurns ${String(data.daypartParams.minTurns)}`);
  }
  if (idleActualMs < data.daypartParams.idleMs) {
    thresholdMisses.push(`空闲 ${String(idleActualMs)}ms < idleMs ${String(data.daypartParams.idleMs)}ms`);
  }
  if (gate.tidy !== true || thresholdMisses.length > 0) {
    const why = [
      ...(gate.tidy === true ? [] : [gate.why]),
      ...thresholdMisses,
    ].join('；');
    return Object.freeze({
      ...baseReading,
      closingDaypartKey, lastTurnAt, daypartTurns, gate,
      ok: true,
      skipped: `不整理：${why}`,
    });
  }

  let event;
  try {
    event = tidyEventFromMirrorRows(mirrorRows, closingDaypartKey, utcOffsetHours === undefined ? {} : { utcOffsetHours });
  } catch (error) {
    return recordGap(`时段收尾失败：${messageOf(error)}`, { closingDaypartKey, lastTurnAt, daypartTurns, gate });
  }
  if (event === null) {
    return recordGap(`时段收尾失败：时段 ${closingDaypartKey} 在回合档里没有可整理句子`, {
      closingDaypartKey, lastTurnAt, daypartTurns, gate,
    });
  }

  const modelErrors = [];
  let modelCalls = 0;
  const askModelImpl = typeof input.askModel === 'function'
    ? input.askModel
    : defaultAskModelFactory(input);
  const askModel = async (request) => {
    modelCalls += 1;
    try {
      return await askModelImpl(request);
    } catch (error) {
      modelErrors.push(messageOf(error));
      throw error;
    }
  };

  const boundaryBefore = (() => {
    try { return judgeMod.boundaryOfSnapshot(snapshotPath); } catch { return null; }
  })();
  const beforeText = existsSync(storeFile) ? readFileSync(storeFile, 'utf8') : null;
  // 〔DSH 唯一事实源〕块链的条目必须来自 DSH session 镜像，而不是 records 的重复副本。
  // 先由镜像行补齐空时段并追加 closing 时段块；随后 app 的 pack（读 records）看到块已存在只会跳过。
  let mirrorChain = null;
  if (mirrorRows !== null) {
    try {
      mirrorChain = appendMirrorDaypartBlocks({
        runtimeDir,
        storeFile,
        indexFile,
        closingSeg: closingDaypartKey,
        mirrorRows,
        tokensOf: loadPackTokensOf(dataDir),
        ...(utcOffsetHours === undefined ? {} : { utcOffsetHours }),
      });
      if (mirrorChain.ok !== true) {
        const restored = restoreStoreFile(storeFile, beforeText);
        return recordGap(`时段收尾失败：镜像块链补空失败：${mirrorChain.gap}（已恢复 store=${String(restored)}）`, {
          closingDaypartKey, lastTurnAt, daypartTurns, gate, boundaryBefore, mirrorChain,
        });
      }
    } catch (error) {
      const restored = restoreStoreFile(storeFile, beforeText);
      return recordGap(`时段收尾失败：镜像块链写入失败：${messageOf(error)}（已恢复 store=${String(restored)}）`, {
        closingDaypartKey, lastTurnAt, daypartTurns, gate, boundaryBefore,
      });
    }
  }
  // app 内建 records pack 在 `skipPack` 下不运行；块链内容完全来自上面的镜像链。
  let wireReading;
  try {
    wireReading = await judgeMod.closeDaypartOnBoundary({
      snapshotPath,
      now: nowMs,
      lastTurnAt,
      daypartTurns,
      closingDaypartKey,
      events: [event],
      askModel,
      posOf: data.posOf,
      promptBody: data.promptBody,
      pegs: data.pegs,
      storeFile,
      indexFile,
      tokensOf: loadPackTokensOf(dataDir),
      skipPack: true,
      persist: false,
      ...(utcOffsetHours === undefined ? {} : { utcOffsetHours }),
    });
  } catch (error) {
    restoreStoreFile(storeFile, beforeText);
    return recordGap(`时段收尾失败：${messageOf(error)}`, {
      closingDaypartKey, lastTurnAt, daypartTurns, gate, boundaryBefore, modelCalls,
      modelErrors: Object.freeze([...modelErrors]), called: true,
    });
  }
  let pack = wireReading.chain?.pack ?? null;
  const packGap = wireReading.chain?.packGap ?? null;

  if (wireReading.skipped !== null) {
    return Object.freeze({
      ...baseReading,
      closingDaypartKey, lastTurnAt, daypartTurns, gate, boundaryBefore,
      ok: true, skipped: wireReading.skipped, modelCalls,
      modelErrors: Object.freeze([...modelErrors]), pack, packGap,
    });
  }
  if (wireReading.gap !== null) {
    const restored = restoreStoreFile(storeFile, beforeText);
    const applied = wireReading.patch === null ? false : applySnapshotPatch(snapshotPath, wireReading.patch);
    return Object.freeze({
      ...baseReading,
      closingDaypartKey, lastTurnAt, daypartTurns, gate, boundaryBefore,
      ok: false, called: true, tidied: false, gap: wireReading.gap, patch: wireReading.patch,
      snapshotPatchApplied: applied, storeRestored: restored, modelCalls,
      modelErrors: Object.freeze([...modelErrors]), chain: wireReading.chain, pack, packGap,
    });
  }
  const chain = wireReading.chain;
  if (chain === null || chain.tidied !== true) {
    return Object.freeze({
      ...baseReading,
      closingDaypartKey, lastTurnAt, daypartTurns, gate, boundaryBefore,
      ok: true, called: true, tidied: false,
      skipped: chain === null ? null : chain.reading.why,
      modelCalls, modelErrors: Object.freeze([...modelErrors]), chain, pack, packGap,
    });
  }

  // app 内建 records pack 已跳过；R3 需要的 closing 块从镜像链落盘结果里读，不另造第二输入。
  if (pack === null) {
    try {
      const storeNow = compiled.topicStoreFile().readTopicStore(storeFile).store;
      const block = (Array.isArray(storeNow.blocks) ? storeNow.blocks : [])
        .find((item) => item.seg === closingDaypartKey) ?? null;
      if (block !== null) {
        pack = Object.freeze({
          source: 'dsh-session', reason: '', entryCount: block.entries.length, block,
        });
      }
    } catch { /* R3 会以 pack.block=null 记 gap，不在这里吞成成功 */ }
  }

  const persisted = chain.persisted;
  const result = persisted?.result;
  const noUsableSummary = result !== undefined && result !== null
    && result.tidied === 0 && (result.tidyPending > 0 || result.calls > 0);
  // 模型失败/没产出可用摘要：原链内部会把 tidyPending 原样落盘（可能只剩原始记录），
  // 本适配按「失败不写半截库」恢复整理前字节，并把缺口落到断面（标记不动）。
  if (modelErrors.length > 0 || noUsableSummary) {
    const restored = restoreStoreFile(storeFile, beforeText);
    const reason = modelErrors.length > 0
      ? `模型调用失败：${modelErrors[0]}`
      : `模型未产出可用摘要（tidyPending=${String(result?.tidyPending ?? 0)}，calls=${String(result?.calls ?? 0)}）`;
    const gap = `时段收尾失败：${reason}`;
    const patch = existsSync(snapshotPath) ? compiled.windowBoundary().tidyGapOf({ at: nowMs, gap }) : null;
    const applied = patch === null ? false : applySnapshotPatch(snapshotPath, patch);
    return Object.freeze({
      ...baseReading,
      closingDaypartKey, lastTurnAt, daypartTurns, gate, boundaryBefore,
      ok: false, called: true, tidied: false, gap, patch,
      snapshotPatchApplied: applied, storeRestored: restored, modelCalls,
      modelErrors: Object.freeze([...modelErrors]), chain, pack, packGap,
    });
  }

  // 原链成功 ⇒ 落原边界标记（并清掉旧缺口）。
  const patch = wireReading.patch;
  const applied = patch === null ? false : applySnapshotPatch(snapshotPath, patch);
  // 〔creed.post〕整理这一拍只置标记（原 post-turn 口径）：本次整理动到且新条目落在本段的桩，
  // 登记进 `<runtimeDir>/state/creed-pending.json`（不调信念模型）；完整链由后台 tick 每拍最多跑 1 个桩。
  // 失败只记 gap，不覆盖坏标记、不阻断 tidy/R3/R6/信念/R7。
  let creedPending = null;
  const creedPendingGaps = [];
  try {
    const tidyPegNodes = Array.isArray(chain?.persisted?.readBack?.pegs) ? chain.persisted.readBack.pegs : [];
    const movedPegs = tidyPegNodes
      .filter((node) => isRecord(node) && Array.isArray(node.entries)
        && node.entries.some((entry) => isRecord(entry) && entry.segmentId === closingDaypartKey))
      .map((node) => node.peg);
    const registered = registerCreedPendingAfterTidy({
      runtimeDir,
      dataDir,
      at: Math.floor(nowMs / 1000),
      snapshotPath,
      pegs: movedPegs,
      ...(input.creedBudgetSeconds === undefined ? {} : { budgetSeconds: input.creedBudgetSeconds }),
      ...(isRecord(input.creedPushes) ? { pushes: input.creedPushes } : {}),
      ...(isRecord(input.llmConfig) ? { llmConfig: input.llmConfig } : {}),
      log: typeof input.log === 'function' ? input.log : () => {},
    });
    creedPending = Object.freeze({ ok: true, ...registered, gaps: Object.freeze([]) });
  } catch (error) {
    const message = `信念链标记没置上：${messageOf(error)}`;
    creedPendingGaps.push(message);
    creedPending = Object.freeze({
      ok: false,
      pendingFile: join(runtimeDir, 'state', 'creed-pending.json'),
      registered: Object.freeze([]),
      pending: null,
      chars: 0,
      written: false,
      gaps: Object.freeze([message]),
    });
  }
  // 〔memory-v2 迁移·R3 挂桩写索引〕整理成功之后、信念之前：只写 memory-index（块字节不动）；
  // 缺块/坏索引/peg gap 只进 reading.pegs/reading.gaps（不覆盖坏索引、不阻断 tidy/belief）。
  let pegsStage = null;
  try {
    pegsStage = runMemoryV2PegIndexStage({
      seg: closingDaypartKey,
      block: pack?.block ?? null,
      indexFile,
      storeFile,
      table: data.pegs,
    });
  } catch (error) {
    const message = `R3 挂桩失败：${messageOf(error)}`;
    pegsStage = Object.freeze({
      stage: 'R3', seg: closingDaypartKey, ok: false, skipped: false,
      blockId: pack?.block?.id ?? null, blockHash: pack?.block?.hash ?? null,
      blockEntries: pack?.block?.entries?.length ?? 0,
      pegsCount: 0, writes: 0, indexWritten: false, indexVerified: null, blockHashUnchanged: null,
      gaps: Object.freeze([message]),
    });
  }
  const pegsGaps = [...pegsStage.gaps];
  // 〔memory-v2 迁移·R6 期待段点〕整理成功且 R3 后、信念之前：按原 `tidyExpectationStage` 口径
  // 先 R8 过期，再对本次桩主题逐主题判段点（同一主题串同一条链；closes 闭合）；坏链/无模型只进
  // `reading.expectation`/`reading.gaps`，不覆盖旧链、不阻断 tidy/信念。
  let expectationStage = null;
  const expectationGaps = [];
  try {
    const tidyPegs = Array.isArray(chain?.persisted?.readBack?.pegs)
      ? chain.persisted.readBack.pegs
      : [];
    expectationStage = await runMemoryV2ExpectationStage({
      runtimeDir,
      dataDir,
      at: Math.floor(nowMs / 1000),
      seg: closingDaypartKey,
      pegs: tidyPegs,
      block: pack?.block ?? null,
      ctx: input.ctx ?? null,
      ...(isRecord(input.expectationLlm) ? { expectationLlm: input.expectationLlm } : {}),
      ...(isRecord(input.llmConfig) ? { llmConfig: input.llmConfig } : {}),
      ...(input.signal instanceof AbortSignal ? { signal: input.signal } : {}),
    });
    for (const gap of expectationStage.gaps) expectationGaps.push(gap);
  } catch (error) {
    const message = `R6 期待段点失败：${messageOf(error)}`;
    expectationStage = Object.freeze({
      schema: 'xinyun-memory-v2-expectation/v1', stage: 'R6', ok: false,
      at: Math.floor(nowMs / 1000), seg: closingDaypartKey, chainFile: null,
      topics: Object.freeze([]), points: 0, closed: Object.freeze([]),
      expired: Object.freeze([]), expiredWritten: false, written: false, calls: 0,
      gaps: Object.freeze([message]),
    });
    expectationGaps.push(message);
  }
  // 〔memory-v2 迁移·整理后的信念反思〕整理成功之后跑一次「信念反思 agent」（显式路径；
  // 两次阅读、多信念/升格/张力；失败只进 reading.belief/gaps，不影响 tidy 结果/边界标记/提交，
  // 旧 beliefs.json 不被覆盖）。
  let belief = null;
  const beliefGaps = [];
  try {
    const beliefReading = await runBeliefReflectionOf({
      runtimeDir,
      dataDir,
      at: Math.floor(nowMs / 1000),
      ctx: input.ctx ?? null,
      ...(isRecord(input.beliefLlm) ? { llm: input.beliefLlm } : {}),
      ...(isRecord(input.llmConfig) ? { llmConfig: input.llmConfig } : {}),
      ...(input.signal instanceof AbortSignal ? { signal: input.signal } : {}),
      topicStoreFile: storeFile,
      memoryIndexFile: indexFile,
    });
    belief = beliefReading;
    for (const gap of beliefReading.gaps) beliefGaps.push(gap);
  } catch (error) {
    const message = `信念回合失败：${messageOf(error)}`;
    belief = Object.freeze({
      schema: 'xinyun-memory-v2-belief-reflection/v2', ok: false, at: Math.floor(nowMs / 1000),
      pegs: 0, possible: Object.freeze([]), calls: 0,
      created: Object.freeze([]), replaced: Object.freeze([]), kept: Object.freeze([]),
      errors: Object.freeze([message]), gaps: Object.freeze([message]),
      settleChainIds: Object.freeze([]), storeFile: null, readingsFile: null,
      promptVersion: null, written: false, abstained: Object.freeze([]),
      added: Object.freeze([]), ascended: Object.freeze([]),
      tensionsOpened: Object.freeze([]), tensionsResolved: Object.freeze([]),
      reflections: Object.freeze([]),
    });
    beliefGaps.push(message);
  }
  // 〔memory-v2 迁移·R7 闭合链结账〕信念回合产出的 settleChainIds 回写闭合链（原
  // `tidyBeliefStage` 的 `settleClosedChains` 口径）；失败只进 `reading.settled`/`reading.gaps`，
  // 不覆盖旧链、不阻断 tidy/belief。
  let settleStage = null;
  const settleGaps = [];
  try {
    settleStage = runMemoryV2ExpectationSettleStage({
      runtimeDir,
      dataDir,
      at: Math.floor(nowMs / 1000),
      chainIds: Array.isArray(belief?.settleChainIds) ? belief.settleChainIds : [],
    });
    for (const gap of settleStage.gaps) settleGaps.push(gap);
  } catch (error) {
    const message = `R7 闭合链结账失败：${messageOf(error)}`;
    settleStage = Object.freeze({
      schema: 'xinyun-memory-v2-expectation/v1', stage: 'R7', ok: false,
      at: Math.floor(nowMs / 1000), chainFile: null,
      chainIds: Object.freeze([]), settled: Object.freeze([]), skipped: Object.freeze([]),
      written: false, gaps: Object.freeze([message]),
    });
    settleGaps.push(message);
  }
  // 周期收尾：时段→天→周→月→年。只在已完整结束的粗周期上补账；空时段块也会被合成粗块，
  // 所以读侧最终看到的是一个合并后的占位块，而不是每个时段一条。失败只记 gap 不阻断 tidy。
  let merge = null;
  let mergeGap = null;
  try {
    const mergeWire = loadSync('../../../app/dist/adapters/merge-wire.js');
    merge = mergeWire.mergePreviousPeriods({ now: Math.floor(nowMs / 1000), storeFile });
  } catch (error) {
    mergeGap = `周期合并失败：${messageOf(error)}`;
  }
  return Object.freeze({
    ...baseReading,
    closingDaypartKey, lastTurnAt, daypartTurns, gate, boundaryBefore,
    ok: true, called: true, tidied: true,
    merge, mergeGap,
    markerAt: wireReading.markerAt,
    patch, snapshotPatchApplied: applied,
    modelCalls, modelErrors: Object.freeze([...modelErrors]),
    chain, pack, packGap, mirrorChain, pegs: pegsStage,
    creedPending,
    expectation: expectationStage,
    belief, settled: settleStage,
    gaps: Object.freeze([
      ...creedPendingGaps, ...pegsGaps, ...expectationGaps, ...beliefGaps, ...settleGaps,
      ...(mergeGap === null ? [] : [mergeGap]),
    ]),
  });
}

/**
 * 创建挂进 TurnCommitter 的一次性默认钩子：只在原链真正需要时（跨时段门过、且未幂等跳过）
 * 才调用 DSH LLM（`ctx.llm.stream`，不建会话、不写聊天）。
 */
export function createMemoryV2TidyHook(options = {}) {
  const ctx = options.ctx ?? null;
  const dataDir = isNonEmptyText(options.dataDir) ? options.dataDir.trim() : '';
  const llmConfig = isRecord(options.llmConfig) ? { ...options.llmConfig } : {};
  return async function memoryV2TidyAtTurnCommit(input = {}) {
    const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
    const nowSeconds = typeof input.nowSeconds === 'number' && Number.isFinite(input.nowSeconds)
      ? input.nowSeconds
      : (typeof input.receipt?.at === 'number' && Number.isFinite(input.receipt.at) ? input.receipt.at : null);
    if (runtimeDir === '' || nowSeconds === null) {
      return Object.freeze({
        schema: MEMORY_V2_SCHEMA,
        ok: false, called: false, tidied: false,
        gap: '时段收尾失败：缺少显式 runtimeDir 或本轮提交时刻',
      });
    }
    const effectiveDataDir = isNonEmptyText(input.dataDir) ? input.dataDir.trim() : dataDir;
    return runMemoryV2Tidy({
      runtimeDir,
      dataDir: effectiveDataDir,
      nowMs: Math.floor(nowSeconds * 1000),
      ...(Array.isArray(input.mirrorRows) ? { mirrorRows: input.mirrorRows } : {}),
      ctx,
      llmConfig,
      ...(options.signal instanceof AbortSignal ? { signal: options.signal } : {}),
      ...(Number.isFinite(options.creedBudgetSeconds) ? { creedBudgetSeconds: options.creedBudgetSeconds } : {}),
      ...(isRecord(options.creedPushes) ? { creedPushes: options.creedPushes } : {}),
      ...(typeof input.askModel === 'function' ? { askModel: input.askModel } : {}),
      ...(isRecord(options.beliefLlm) ? { beliefLlm: options.beliefLlm } : {}),
      ...(isRecord(options.expectationLlm) ? { expectationLlm: options.expectationLlm } : {}),
    });
  };
}

export default {
  MEMORY_V2_TOPIC_STORE_FILE,
  MEMORY_V2_SCHEMA,
  memoryV2Paths,
  loadMemoryV2Data,
  tidyEventFromMirrorRows,
  runMemoryV2Tidy,
  runMemoryV2PegIndexStage,
  createMemoryV2TidyHook,
};
