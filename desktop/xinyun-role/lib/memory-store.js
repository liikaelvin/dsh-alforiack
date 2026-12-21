/**
 * lib/memory-store.js —— M2-B1：档案内长期记忆库读写（app/runtime/memory.json）
 *
 * 形状沿用方寸心云现有 memory-library/v1 文件：
 *   { schema: 'memory-library/v1', entries: [...], atoms: [...] }
 * - 缺文件 ⇒ readMemoryLibrary 返回 null（初始化前可以还没有库）；
 * - 坏 JSON / 非对象 / schema 不符 / entries 非数组 / atoms 非数组 ⇒ 可见抛错（不静默当空库、不清空）；
 * - 合并写保留顶层未知键、现有 entries 原样不动、`atoms` 原样保留；
 * - 按轮写一条用户事实条目：幂等键 = archiveId + sessionId + messageId（id 由确定性 sha256 派生）；
 *   同一键重复写（重放 / 崩溃重试）返回 duplicate:true 且不写盘；同键不同正文可见 MEMORY_ENTRY_CONFLICT。
 *
 * 本模块不读进程 cwd、不碰全局配置、不写档案目录外任何文件。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { xinyunPaths, sha256Hex } from './archive-store.js';
import { loadSync } from './lazy-load.js';

export const MEMORY_LIBRARY_SCHEMA = 'memory-library/v1';
export const TURN_MEMORY_SOURCE = 'xinyun:turn';
export const SPEECH_MEMORY_SOURCE = 'xinyun:speech';

/** 她这一轮最终说出口的话也是她的经历；与用户原话分开按 messageId 幂等落条。 */
export function speechMemoryIdOf({ archiveId, sessionId, messageId }) {
  const archive = isNonEmptyText(archiveId) ? archiveId.trim() : '';
  const session = isNonEmptyText(sessionId) ? sessionId.trim() : '';
  const message = isNonEmptyText(messageId) ? messageId.trim() : '';
  if (archive === '' || session === '' || message === '') {
    throw new XinyunError('INVALID_INPUT', 'speechMemoryIdOf 需要显式 archiveId / sessionId / messageId', {
      stage: 'memory', retryable: false, detail: { archiveId: archive, sessionId: session, messageId: message },
    });
  }
  return `mem-speech-${sha256Hex(`${archive}\u0000${session}\u0000${message}`).slice(0, 24)}`;
}

export function recordSpeechMemory(input = {}) {
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  const archiveId = isNonEmptyText(input.archiveId) ? input.archiveId.trim() : '';
  const sessionId = isNonEmptyText(input.sessionId) ? input.sessionId.trim() : '';
  const messageId = isNonEmptyText(input.messageId) ? input.messageId.trim() : '';
  if (runtimeDir === '' || archiveId === '' || sessionId === '' || messageId === '') {
    throw new XinyunError('INVALID_INPUT', 'recordSpeechMemory 需要显式 runtimeDir / archiveId / sessionId / messageId', {
      stage: 'memory', retryable: false, detail: { runtimeDir, archiveId, sessionId, messageId },
    });
  }
  if (!isNonEmptyText(input.speech)) {
    throw new XinyunError('INVALID_INPUT', 'recordSpeechMemory 需要非空 speech', {
      stage: 'memory', retryable: false, archiveId, sessionId,
    });
  }
  const io = input.io ?? input.store?.io ?? NODE_IO;
  const path = memoryPathOf(runtimeDir);
  const id = speechMemoryIdOf({ archiveId, sessionId, messageId });
  const text = input.speech.trim();
  const at = resolveEntryAt(input);
  const entry = {
    id,
    text,
    memoryType: '情景',
    quote: text,
    about: 'self',
    useCount: 0,
    useEpochSeconds: [],
    at,
    lastAt: at,
    source: SPEECH_MEMORY_SOURCE,
    provenance: {
      archiveId,
      sessionId,
      messageId,
      ...(Number.isInteger(input.turn) ? { turn: input.turn } : {}),
      ...(Number.isInteger(input.assistantSeq) ? { assistantSeq: input.assistantSeq } : {}),
      ...(isNonEmptyText(input.assistantMessageId) ? { assistantMessageId: input.assistantMessageId.trim() } : {}),
    },
  };

  const run = () => {
    const current = readMemoryLibrary(runtimeDir, { io, stage: 'memory', archiveId });
    if (current === null) {
      writeJsonAtomic(path, { schema: MEMORY_LIBRARY_SCHEMA, entries: [entry], atoms: [] }, io);
      return { path, memoryId: id, duplicate: false, added: true, changed: true, entry: structuredClone(entry) };
    }
    const existing = current.entries.find((row) => isRecord(row) && row.id === id);
    if (existing !== undefined) {
      if (typeof existing.text === 'string' && existing.text !== entry.text) {
        throw new XinyunError('MEMORY_ENTRY_CONFLICT', `记忆条目 ${id} 已存在但正文不同（messageId=${messageId}）`, {
          stage: 'memory', archiveId, sessionId, retryable: false, detail: { memoryId: id, messageId },
        });
      }
      return { path, memoryId: id, duplicate: true, added: false, changed: false, entry: structuredClone(existing) };
    }
    writeJsonAtomic(path, {
      ...current,
      schema: MEMORY_LIBRARY_SCHEMA,
      entries: [...current.entries, entry],
      atoms: Array.isArray(current.atoms) ? current.atoms : [],
    }, io);
    return { path, memoryId: id, duplicate: false, added: true, changed: true, entry: structuredClone(entry) };
  };

  if (input.lock !== false && input.store && typeof input.store.withArchiveLockSync === 'function') {
    return input.store.withArchiveLockSync(archiveId, {
      ownerSessionId: input.ownerSessionId ?? `memory:${sessionId}`,
      leaseSeconds: 10,
    }, run);
  }
  return run();
}

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

/** 档案 runtimeDir 下的记忆库显式路径（不读 cwd）。 */
export function memoryPathOf(runtimeDir) {
  return xinyunPaths(runtimeDir).memoryPath;
}

/** 读记忆库：缺文件 ⇒ null；坏 JSON／形状不符／schema 不认识 ⇒ 抛（不静默）。 */
export function readMemoryLibrary(runtimeDir, options = {}) {
  const io = options.io ?? NODE_IO;
  const path = memoryPathOf(runtimeDir);
  const stage = options.stage ?? 'memory';
  const archiveId = options.archiveId ?? null;
  let raw;
  try {
    raw = readJsonFile(path, io);
  } catch (error) {
    throw new XinyunError('FILE_CORRUPT', `记忆库 JSON 损坏（${path}）：${error instanceof Error ? error.message : String(error)}`, {
      stage, archiveId, detail: { path }, cause: error,
    });
  }
  if (raw === null) return null;
  if (!isRecord(raw)) {
    throw new XinyunError('FILE_CORRUPT', `记忆库不是 JSON 对象（${path}）`, {
      stage, archiveId, detail: { path },
    });
  }
  if (typeof raw.schema !== 'string' || raw.schema === '') {
    throw new XinyunError('FILE_CORRUPT', `记忆库缺 schema（${path}）`, {
      stage, archiveId, detail: { path },
    });
  }
  if (raw.schema !== MEMORY_LIBRARY_SCHEMA) {
    throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `不支持的记忆库 schema：${String(raw.schema)}（期望 ${MEMORY_LIBRARY_SCHEMA}，${path}）`, {
      stage, archiveId, detail: { path, schema: raw.schema },
    });
  }
  if (!Array.isArray(raw.entries)) {
    throw new XinyunError('FILE_CORRUPT', `记忆库 entries 必须是数组（${path}）`, {
      stage, archiveId, detail: { path },
    });
  }
  if (raw.atoms !== undefined && !Array.isArray(raw.atoms)) {
    throw new XinyunError('FILE_CORRUPT', `记忆库 atoms 必须是数组（${path}）`, {
      stage, archiveId, detail: { path },
    });
  }
  return raw;
}

/** 只读取 entries：缺文件 ⇒ []（坏文件仍抛）。 */
export function readMemoryEntries(runtimeDir, options = {}) {
  const library = readMemoryLibrary(runtimeDir, options);
  return library === null ? [] : structuredClone(library.entries);
}

/** 确定性记忆条目 id：同一 archiveId/sessionId/messageId 永远得到同一 id。 */
export function turnMemoryIdOf({ archiveId, sessionId, messageId }) {
  const archive = isNonEmptyText(archiveId) ? archiveId.trim() : '';
  const session = isNonEmptyText(sessionId) ? sessionId.trim() : '';
  const message = isNonEmptyText(messageId) ? messageId.trim() : '';
  if (archive === '' || session === '' || message === '') {
    throw new XinyunError('INVALID_INPUT', 'turnMemoryIdOf 需要显式 archiveId / sessionId / messageId', {
      stage: 'memory', retryable: false, detail: { archiveId: archive, sessionId: session, messageId: message },
    });
  }
  return `mem-turn-${sha256Hex(`${archive}\u0000${session}\u0000${message}`).slice(0, 24)}`;
}

function resolveEntryAt(input) {
  if (Number.isFinite(input.at) && input.at >= 0) return Math.floor(input.at);
  // L-2：优先用注入 clock 兜底，不用进程时钟 Date.now()。
  if (typeof input.clock === 'function') {
    try {
      const value = input.clock();
      const seconds = typeof value === 'number' ? value : value?.epochSeconds;
      if (Number.isFinite(seconds) && seconds >= 0) return Math.floor(seconds);
    } catch { /* 回落 */ }
  }
  return Math.floor(Date.now() / 1000);
}

function buildTurnEntry(input, id) {
  const text = input.userMessage.trim();
  const at = resolveEntryAt(input);
  const entry = {
    id,
    text,
    memoryType: '情景',
    quote: text,
    about: 'user',
    useCount: 0,
    useEpochSeconds: [],
    at,
    lastAt: at,
    source: TURN_MEMORY_SOURCE,
    provenance: {
      archiveId: input.archiveId.trim(),
      sessionId: input.sessionId.trim(),
      messageId: input.messageId.trim(),
      ...(Number.isInteger(input.turn) ? { turn: input.turn } : {}),
      ...(Number.isInteger(input.userSeq) ? { userSeq: input.userSeq } : {}),
      ...(Number.isInteger(input.assistantSeq) ? { assistantSeq: input.assistantSeq } : {}),
      ...(isNonEmptyText(input.assistantMessageId) ? { assistantMessageId: input.assistantMessageId.trim() } : {}),
    },
  };
  return entry;
}

/**
 * 按轮写一条长期记忆（正文 = 用户原话）。幂等键 archiveId + sessionId + messageId。
 * @returns {{path: string, memoryId: string, duplicate: boolean, added: boolean, changed: boolean, entry: object}}
 */
export function recordTurnMemory(input = {}) {
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  const archiveId = isNonEmptyText(input.archiveId) ? input.archiveId.trim() : '';
  const sessionId = isNonEmptyText(input.sessionId) ? input.sessionId.trim() : '';
  const messageId = isNonEmptyText(input.messageId) ? input.messageId.trim() : '';
  if (runtimeDir === '' || archiveId === '' || sessionId === '' || messageId === '') {
    throw new XinyunError('INVALID_INPUT', 'recordTurnMemory 需要显式 runtimeDir / archiveId / sessionId / messageId', {
      stage: 'memory', retryable: false, detail: { runtimeDir, archiveId, sessionId, messageId },
    });
  }
  if (!isNonEmptyText(input.userMessage)) {
    throw new XinyunError('INVALID_INPUT', 'recordTurnMemory 需要非空 userMessage', {
      stage: 'memory', retryable: false, archiveId, sessionId,
    });
  }
  const io = input.io ?? input.store?.io ?? NODE_IO;
  const path = memoryPathOf(runtimeDir);
  const id = turnMemoryIdOf({ archiveId, sessionId, messageId });
  const entry = buildTurnEntry({ ...input, archiveId, sessionId, messageId }, id);

  const run = () => {
    const current = readMemoryLibrary(runtimeDir, { io, stage: 'memory', archiveId });
    if (current === null) {
      const next = { schema: MEMORY_LIBRARY_SCHEMA, entries: [entry], atoms: [] };
      try {
        writeJsonAtomic(path, next, io);
      } catch (error) {
        throw new XinyunError('ARCHIVE_WRITE_FAILED', `写记忆库失败（${path}）：${error instanceof Error ? error.message : String(error)}`, {
          stage: 'memory', archiveId, sessionId, retryable: true, detail: { path }, cause: error,
        });
      }
      return { path, memoryId: id, duplicate: false, added: true, changed: true, entry: structuredClone(entry) };
    }

    const existing = current.entries.find((row) => isRecord(row) && row.id === id);
    if (existing !== undefined) {
      if (typeof existing.text === 'string' && existing.text !== entry.text) {
        throw new XinyunError('MEMORY_ENTRY_CONFLICT', `记忆条目 ${id} 已存在但正文不同（messageId=${messageId}）`, {
          stage: 'memory', archiveId, sessionId, retryable: false, detail: { memoryId: id, messageId },
        });
      }
      return { path, memoryId: id, duplicate: true, added: false, changed: false, entry: structuredClone(existing) };
    }

    const next = {
      ...current,
      schema: MEMORY_LIBRARY_SCHEMA,
      entries: [...current.entries, entry],
      atoms: Array.isArray(current.atoms) ? current.atoms : [],
    };
    try {
      writeJsonAtomic(path, next, io);
    } catch (error) {
      throw new XinyunError('ARCHIVE_WRITE_FAILED', `写记忆库失败（${path}）：${error instanceof Error ? error.message : String(error)}`, {
        stage: 'memory', archiveId, sessionId, retryable: true, detail: { path }, cause: error,
      });
    }
    return { path, memoryId: id, duplicate: false, added: true, changed: true, entry: structuredClone(entry) };
  };

  if (input.lock !== false && input.store && typeof input.store.withArchiveLockSync === 'function') {
    return input.store.withArchiveLockSync(archiveId, {
      ownerSessionId: input.ownerSessionId ?? `memory:${sessionId}`,
      leaseSeconds: 10,
    }, run);
  }
  return run();
}

// ── 〔经历采集〕既有事实源 → 长期记忆（memory.json） ─────────────────────────────
//
// 角色真实经历不只对话：她写下的日记（`diary/<YYYY-MM-DD>.md`）与她的动作结果
// （`xinyun/sleep-wake.json` 的入睡/醒来事件）已经在各自唯一事实源里。
// 本段按“动作进入，内容不进”只往既有 memory.json 追加动作留痕：
//  - 不新建第二事实源、不写回 DSH session、不猜/不造事件；缺文件/坏文件只记 gap；
//  - 日记正文/摘要不落记忆，只记 `写了日记。`；作息只记 `去睡觉了。` / `醒了。`；
//    动作句只用 compiled `core/absence/action.js:ACTION_TRACES`；
//  - 工具回执、调用参数、协议与临时材料一律不读不存；
//  - 幂等键沿用既有 id：`act-<action>-<at>`，重复采集不改写文件字节；
//  - 现有 entries/atoms/未知顶层键原样保留，只追加缺失条目。
export const EXPERIENCE_MEMORY_SCHEMA = 'xinyun-experience-memory/v1';
const SLEEP_WAKE_FILE = 'sleep-wake.json';
const DIARY_SECTION_HEADER = /^##\s+(\d{1,2}):(\d{2})\s*$/u;

const experienceCompiled = {
  action: () => loadSync('../../../app/dist/core/absence/action.js'),
  diaryRead: () => loadSync('../../../app/dist/adapters/diary-read.js'),
};

function safeExperienceGap(error, runtimeDir) {
  let text = error instanceof Error ? error.message : String(error ?? '');
  if (isNonEmptyText(runtimeDir)) text = text.split(runtimeDir).join('（档案运行目录）');
  text = text.replace(/[A-Za-z]:[\\/][^\s'"）)]*/gu, '（内部路径）').replace(/(^|[\s'"（(])\/[^\s'"）)]+/gu, '$1（内部路径）');
  return text.trim() || '未知错误';
}

function appendEntriesToLibrary(runtimeDir, entries, options = {}) {
  const io = options.io ?? NODE_IO;
  const path = memoryPathOf(runtimeDir);
  const stage = options.stage ?? 'memory';
  const archiveId = isNonEmptyText(options.archiveId) ? options.archiveId.trim() : undefined;
  const current = readMemoryLibrary(runtimeDir, { io, stage, ...(archiveId === undefined ? {} : { archiveId }) });
  const base = current ?? { schema: MEMORY_LIBRARY_SCHEMA, entries: [], atoms: [] };
  const existingIds = new Set(
    base.entries.filter(isRecord).map((row) => row.id).filter((id) => typeof id === 'string' && id !== ''),
  );
  const added = [];
  let duplicates = 0;
  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id === '') continue;
    if (existingIds.has(entry.id)) { duplicates += 1; continue; }
    existingIds.add(entry.id);
    added.push(entry);
  }
  if (added.length === 0) return { path, addedIds: [], duplicates, changed: false };
  const next = {
    ...base,
    schema: MEMORY_LIBRARY_SCHEMA,
    entries: [...base.entries, ...added],
    atoms: Array.isArray(base.atoms) ? base.atoms : [],
  };
  try {
    writeJsonAtomic(path, next, io);
  } catch (error) {
    throw new XinyunError('ARCHIVE_WRITE_FAILED', `写记忆库失败（${path}）：${error instanceof Error ? error.message : String(error)}`, {
      stage, ...(archiveId === undefined ? {} : { archiveId }), retryable: true, detail: { path }, cause: error,
    });
  }
  return { path, addedIds: added.map((entry) => entry.id), duplicates, changed: true };
}

function withExperienceLock(input, archiveId, run) {
  const id = isNonEmptyText(archiveId) ? archiveId.trim() : '';
  if (input.lock !== false && id !== '' && input.store && typeof input.store.withArchiveLockSync === 'function') {
    return input.store.withArchiveLockSync(id, {
      ownerSessionId: isNonEmptyText(input.ownerSessionId) ? input.ownerSessionId.trim() : 'memory:experience',
      leaseSeconds: 10,
    }, run);
  }
  return run();
}

/** 动作留痕摘要文本（唯一来源 compiled `ACTION_TRACES`：日记/睡眠/醒来/便签/认知/说法）。 */
export function actionMemoryTextOf(action) {
  return experienceCompiled.action().actionTraceText(action);
}

/**
 * 记一条真实动作留痕进既有长期记忆库（`kind:'action'`，与自动日记动作留痕同形）。
 * 幂等键 = compiled `actionRecordOf` 的 `act-<action>-<at>`；同刻同动作重复调用返回 duplicate。
 */
export function recordActionMemory(input = {}) {
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  const action = isNonEmptyText(input.action) ? input.action.trim() : '';
  const at = input.at;
  if (runtimeDir === '' || action === '' || !Number.isInteger(at) || at < 0) {
    throw new XinyunError('INVALID_INPUT', 'recordActionMemory 需要显式 runtimeDir / action / 非负整数 at（不猜时刻）', {
      stage: 'memory', retryable: false, detail: { runtimeDir, action, at },
    });
  }
  const actionMod = experienceCompiled.action();
  const entry = actionMod.actionRecordOf({
    action,
    at,
    ...(isNonEmptyText(input.origin) ? { origin: input.origin.trim() } : {}),
  });
  const archiveId = isNonEmptyText(input.archiveId) ? input.archiveId.trim() : '';
  const io = input.io ?? input.store?.io ?? NODE_IO;
  return withExperienceLock(input, archiveId, () => {
    const appended = appendEntriesToLibrary(runtimeDir, [entry], { io, archiveId, stage: 'memory' });
    const added = appended.addedIds.includes(entry.id);
    return {
      path: appended.path,
      memoryId: entry.id,
      duplicate: !added,
      added,
      changed: appended.changed,
      entry: structuredClone(entry),
    };
  });
}

function diaryDayEpochOf(date, hour, minute) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const seconds = Math.floor(Date.UTC(year, month - 1, day, hour, minute, 0) / 1000) - 8 * 3600;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

/** 日记时刻：优先取日记里最后一次写作的 `## HH:MM`（diary-port 上海时区）；没有则按原日记口径当日 23:59。 */
function diaryWhenOf(date, text) {
  let hour = 23;
  let minute = 59;
  let found = false;
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    const match = DIARY_SECTION_HEADER.exec(line.trim());
    if (match === null) continue;
    hour = Number(match[1]);
    minute = Number(match[2]);
    found = true;
  }
  if (found && (hour > 23 || minute > 59)) return null;
  return diaryDayEpochOf(date, hour, minute);
}

function emptyExperienceReading(runtimeDir, gaps) {
  return Object.freeze({
    schema: EXPERIENCE_MEMORY_SCHEMA,
    runtimeDir,
    ok: gaps.length === 0,
    changed: false,
    added: 0,
    duplicates: 0,
    addedIds: Object.freeze([]),
    diary: Object.freeze({ checked: 0, candidates: 0 }),
    actions: Object.freeze({ checked: 0, candidates: 0 }),
    gaps: Object.freeze([...gaps]),
  });
}

/**
 * 采集既有经历源进长期记忆库（**动作进入，内容不进**）：
 *  - 日记（`diary/<day>.md`，compiled `readDiarySource` 读）→ 只落 `写了日记。` 动作留痕；日记正文不写进记忆；
 *  - 作息事件（`xinyun/sleep-wake.json:events`）→ `去睡觉了。` / `醒了。` 动作留痕；
 *  - 已有日记条目缺动作留痕时补 `写了日记。`（只用其已有 `when`，不猜时刻）。
 * 只读既有源；失败/坏文件只进 `gaps`，不覆盖坏文件。返回冻结读数。
 */
export function collectExperienceMemories(input = {}) {
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  if (runtimeDir === '') {
    throw new XinyunError('INVALID_INPUT', 'collectExperienceMemories 需要显式 runtimeDir（不允许依赖 cwd）', {
      stage: 'memory', retryable: false,
    });
  }
  const archiveId = isNonEmptyText(input.archiveId) ? input.archiveId.trim() : '';
  const io = input.io ?? input.store?.io ?? NODE_IO;
  return withExperienceLock(input, archiveId, () => {
    const gaps = [];
    const pushGap = (prefix, error) => gaps.push(`${prefix}：${safeExperienceGap(error, runtimeDir)}`);
    let existing;
    try {
      existing = readMemoryLibrary(runtimeDir, { io, stage: 'memory', ...(archiveId === '' ? {} : { archiveId }) });
    } catch (error) {
      pushGap('经历记忆采集读取记忆库失败（不覆盖）', error);
      return emptyExperienceReading(runtimeDir, gaps);
    }
    const existingEntries = Array.isArray(existing?.entries) ? existing.entries : [];
    const existingIds = new Set(existingEntries.filter(isRecord).map((row) => row.id).filter((id) => typeof id === 'string' && id !== ''));
    const candidates = [];
    const seen = new Set();
    const pushCandidate = (entry) => {
      if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id === '' || seen.has(entry.id)) return;
      seen.add(entry.id);
      candidates.push(entry);
    };
    const actionMod = experienceCompiled.action();
    let diaryChecked = 0;
    let diaryCandidates = 0;
    let actionChecked = 0;
    let actionCandidates = 0;
    try {
      const diaryDir = xinyunPaths(runtimeDir).diaryDir;
      if (existsSync(diaryDir)) {
        const source = experienceCompiled.diaryRead().readDiarySource(diaryDir);
        const entries = Array.isArray(source?.entries) ? source.entries : [];
        diaryChecked = entries.length;
        for (const item of entries) {
          if (!isRecord(item) || !isNonEmptyText(item.date) || !isNonEmptyText(item.text)) continue;
          const when = diaryWhenOf(item.date.trim(), item.text);
          if (when === null) {
            gaps.push(`日记 ${item.date.trim()} 的日期/时刻不可用 ⇒ 不造动作`);
            continue;
          }
          // 日记正文只留在日记天地；记忆库只记“写了日记。”这个动作。
          pushCandidate(actionMod.actionRecordOf({ action: 'diary', at: when }));
          actionCandidates += 1;
        }
      }
    } catch (error) {
      pushGap('日记经历采集失败', error);
    }
    // 动作结果：既有 sleep-wake 台账里的真实入睡/醒来事件 → 动作留痕（不读工具回执/参数）。
    try {
      const sleepFile = join(xinyunPaths(runtimeDir).metaDir, SLEEP_WAKE_FILE);
      if (existsSync(sleepFile)) {
        const raw = JSON.parse(readFileSync(sleepFile, 'utf8').replace(/^\uFEFF/u, ''));
        if (!isRecord(raw) || !Array.isArray(raw.events)) {
          gaps.push('睡眠/醒来动作采集失败：台账形状不对（缺 events 数组）⇒ 不猜动作');
        } else {
          actionChecked = raw.events.length;
          for (const item of raw.events) {
            if (!isRecord(item) || (item.type !== 'sleep' && item.type !== 'wake')) continue;
            if (typeof item.at !== 'number' || !Number.isFinite(item.at) || item.at < 0) {
              gaps.push(`睡眠/醒来动作采集：${item.type} 事件缺合法 at ⇒ 不造动作`);
              continue;
            }
            const at = Math.floor(item.at);
            const origin = item.type === 'sleep' && item.requestedBy === 'character' ? 'idle' : 'world';
            pushCandidate(actionMod.actionRecordOf({ action: item.type, at, origin }));
            actionCandidates += 1;
          }
        }
      }
    } catch (error) {
      pushGap('睡眠/醒来动作采集失败', error);
    }
    let appended = { path: memoryPathOf(runtimeDir), addedIds: [], duplicates: 0, changed: false };
    if (candidates.length > 0) {
      try {
        appended = appendEntriesToLibrary(runtimeDir, candidates, { io, archiveId, stage: 'memory' });
      } catch (error) {
        pushGap('经历记忆写入失败（原文件未动）', error);
        return Object.freeze({
          ...emptyExperienceReading(runtimeDir, gaps),
          diary: Object.freeze({ checked: diaryChecked, candidates: diaryCandidates }),
          actions: Object.freeze({ checked: actionChecked, candidates: actionCandidates }),
        });
      }
    }
    return Object.freeze({
      schema: EXPERIENCE_MEMORY_SCHEMA,
      runtimeDir,
      ok: gaps.length === 0,
      changed: appended.changed === true,
      added: appended.addedIds.length,
      duplicates: appended.duplicates,
      addedIds: Object.freeze([...appended.addedIds]),
      diary: Object.freeze({ checked: diaryChecked, candidates: diaryCandidates }),
      actions: Object.freeze({ checked: actionChecked, candidates: actionCandidates }),
      gaps: Object.freeze([...gaps]),
    });
  });
}
