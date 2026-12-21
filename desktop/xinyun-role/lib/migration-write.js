/**
 * lib/migration-write.js —— 迁移封存后，把自述里“普通档案装得下”的部分写进普通文件。
 *
 * 时间链、记忆、信念、认知、便签、说法、旧日记、当前轴都落到普通档案的既有文件里；
 * 不新建第二套状态。迁移完成后的档案与普通档案共用同一套读取/权限/成长规则。
 */
import { join } from 'node:path';

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { xinyunPaths, sha256Hex } from './archive-store.js';
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import {
  MEMORY_LIBRARY_SCHEMA,
  memoryPathOf,
  readMemoryLibrary,
  recordActionMemory,
} from './memory-store.js';
import { buildMigrationChain, migrationEpochAt } from './migration-profile.js';
import { MIGRATION_ACTION_TEXT } from './migration-guide.js';
import { rememberArchiveLexicon } from './lexicon-tools.js';
import { writeDiaryEntry } from './diary-store.js';
import { NOTE_MAX, NOTE_MAX_CHARS, COGNITION_SIDE_SCHEMA } from './self-edit.js';
import { normalizeBeliefStore } from './belief-reflection.js';
import { HUMAN_AXIS_IDS } from './human-init.js';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

const COGNITION_SLOTS = [
  'self', 'user', 'world', 'relation',
  'self_preference', 'self_habit', 'user_preference', 'user_habit', 'appearance',
];

function idOf(prefix, seed) {
  return `${prefix}-${sha256Hex(seed).slice(0, 24)}`;
}

function backendAxesOf(axes) {
  return Object.fromEntries(
    Object.entries(axes).map(([id, value]) => [id, Math.round(((Number(value) * 100) / 3) * 100) / 100]),
  );
}

function memoryEntryOf({ archiveId, idSeed, text, at = null, about = 'self', source = 'xinyun:migration' }) {
  const entry = {
    id: idOf('mig', `${archiveId}\u0000${idSeed}`),
    text,
    memoryType: '情景',
    quote: text,
    about,
    useCount: 0,
    useEpochSeconds: [],
    source,
    provenance: { archiveId, migration: 'self-authored' },
  };
  if (at !== null) {
    entry.at = at;
    entry.lastAt = at;
  }
  return entry;
}

function writeMemoryLibrary(runtimeDir, archiveId, chainEntries, untimedMemories, io) {
  const path = memoryPathOf(runtimeDir);
  const current = readMemoryLibrary(runtimeDir, { io, stage: 'migration', archiveId });
  const library = current === null
    ? { schema: MEMORY_LIBRARY_SCHEMA, entries: [], atoms: [] }
    : { ...current, entries: Array.isArray(current.entries) ? [...current.entries] : [] };
  if (!Array.isArray(library.atoms)) library.atoms = [];
  const existing = new Set(library.entries.filter(isRecord).map((entry) => entry.id));
  const add = (entry) => {
    if (!existing.has(entry.id)) {
      existing.add(entry.id);
      library.entries.push(entry);
    }
  };
  for (const entry of chainEntries) {
    add(memoryEntryOf({
      archiveId,
      idSeed: entry.ref,
      text: entry.text,
      at: entry.at,
      about: entry.who === 'user' ? 'user' : 'self',
    }));
  }
  for (const [index, text] of (Array.isArray(untimedMemories) ? untimedMemories : []).entries()) {
    if (typeof text !== 'string' || text.trim() === '') continue;
    add(memoryEntryOf({
      archiveId,
      idSeed: `untimed:${String(index)}:${text.trim()}`,
      text: text.trim(),
      about: 'self',
    }));
  }
  writeJsonAtomic(path, library, io);
}

function beliefStoreOf(profile, archiveId, nowSeconds) {
  const beliefs = [];
  for (const [index, raw] of (Array.isArray(profile.beliefs) ? profile.beliefs : []).entries()) {
    if (!isRecord(raw) || !isNonEmptyText(raw.peg) || !isNonEmptyText(raw.text)) {
      throw new XinyunError('MIGRATION_BELIEF_INVALID', `beliefs[${String(index)}] 需要 peg 和 text`, { stage: 'migration', retryable: false });
    }
    const peg = raw.peg.trim();
    const face = peg.includes('-') ? peg.slice(0, peg.indexOf('-')) : peg;
    const at = migrationEpochAt(raw.since ?? raw.at) ?? nowSeconds;
    const push = isRecord(raw.push) ? raw.push : undefined;
    if (push !== undefined) {
      for (const [axis, value] of Object.entries(push)) {
        if (!HUMAN_AXIS_IDS.includes(axis) || typeof value !== 'number' || !Number.isFinite(value)) {
          throw new XinyunError('MIGRATION_BELIEF_INVALID', `beliefs[${String(index)}].push.${axis} 需要是 15 轴之一且值为有限数`, { stage: 'migration', retryable: false });
        }
      }
    }
    beliefs.push({
      id: idOf('belief-mig', `${archiveId}\u0000${String(index)}\u0000${peg}\u0000${raw.text.trim()}`),
      peg,
      face,
      text: raw.text.trim(),
      at,
      since: at,
      supports: Array.isArray(raw.supports) ? raw.supports.filter(isNonEmptyText) : [],
      counters: Array.isArray(raw.counters) ? raw.counters.filter(isNonEmptyText) : [],
      status: typeof raw.status === 'string' && raw.status.trim() !== '' ? raw.status.trim() : 'standing',
      replacedBy: null,
      from: [],
      ...(push === undefined ? {} : { push: { ...push } }),
    });
  }
  const standingPeg = new Set();
  const standingFace = new Set();
  for (const belief of beliefs) {
    if (belief.status !== 'standing') continue;
    if (standingPeg.has(belief.peg) || standingFace.has(belief.face)) {
      belief.status = 'held';
      continue;
    }
    standingPeg.add(belief.peg);
    standingFace.add(belief.face);
  }
  return normalizeBeliefStore({
    kind: 'belief-store', version: 'belief-store/v2', beliefs, memos: [], tensions: [],
  }, 'migration-beliefs');
}

function writeBeliefs(runtimeDir, profile, archiveId, nowSeconds, io) {
  if (!Array.isArray(profile.beliefs) || profile.beliefs.length === 0) return false;
  const store = beliefStoreOf(profile, archiveId, nowSeconds);
  writeJsonAtomic(join(runtimeDir, 'beliefs.json'), store, io);
  return true;
}

function writeCognition(runtimeDir, profile, archiveId, io) {
  const file = join(runtimeDir, 'cognition.json');
  const raw = readJsonFile(file, io);
  const doc = isRecord(raw) ? { ...raw } : { schema: 'cognition-store/v1', slots: {} };
  if (!isRecord(doc.slots)) doc.slots = {};
  let changed = false;
  for (const slot of COGNITION_SLOTS) {
    const list = profile.cognition?.[slot];
    if (!Array.isArray(list)) continue;
    const rows = Array.isArray(doc.slots[slot]) ? [...doc.slots[slot]] : [];
    const known = new Set(rows.filter(isRecord).map((row) => row.text));
    for (const text of list) {
      if (typeof text !== 'string' || text.trim() === '' || known.has(text.trim())) continue;
      known.add(text.trim());
      rows.push({
        id: idOf('cog-mig', `${archiveId}\u0000${slot}\u0000${text.trim()}`),
        text: text.trim(),
        mutability: 'stance',
        basis: [],
      });
      changed = true;
    }
    doc.slots[slot] = rows;
  }
  if (changed) writeJsonAtomic(file, doc, io);
}

function writeNotes(runtimeDir, profile, archiveId, nowSeconds, io) {
  if (!Array.isArray(profile.notes) || profile.notes.length === 0) return false;
  const file = join(runtimeDir, 'cognition-side.json');
  const raw = readJsonFile(file, io);
  const side = isRecord(raw) && Array.isArray(raw.notes) ? { ...raw, notes: [...raw.notes] } : { version: COGNITION_SIDE_SCHEMA, notes: [] };
  const known = new Set(side.notes.filter(isRecord).map((note) => note.text));
  for (const [index, item] of profile.notes.entries()) {
    const text = isRecord(item) ? item.text : item;
    if (typeof text !== 'string' || text.trim() === '') continue;
    const value = text.trim();
    if (charCount(value) > NOTE_MAX_CHARS) {
      throw new XinyunError('MIGRATION_NOTE_TOO_LONG', `notes[${String(index)}] 超过 ${String(NOTE_MAX_CHARS)} 字`, { stage: 'migration', retryable: false });
    }
    if (side.notes.length >= NOTE_MAX) {
      throw new XinyunError('MIGRATION_NOTE_LIMIT', `便签超过 ${String(NOTE_MAX)} 张上限`, { stage: 'migration', retryable: false });
    }
    if (known.has(value)) continue;
    known.add(value);
    side.notes.push({
      id: idOf('note-mig', `${archiveId}\u0000${String(index)}\u0000${value}`),
      at: nowSeconds,
      text: value,
      about: 'self',
      pinned: isRecord(item) && item.pinned === true,
    });
  }
  writeJsonAtomic(file, side, io);
  return true;
}

function charCount(text) {
  return Array.from(text).length;
}

function writeLexicon(runtimeDir, profile, dataDir, nowSeconds) {
  if (!Array.isArray(profile.lexicon) || profile.lexicon.length === 0) return false;
  for (const item of profile.lexicon) {
    if (!isRecord(item)) throw new XinyunError('MIGRATION_LEXICON_INVALID', 'lexicon 每条必须是对象', { stage: 'migration', retryable: false });
    const args = {};
    for (const key of ['说法', '读法', '强弱', '类别', 'audience']) {
      if (typeof item[key] === 'string' && item[key].trim() !== '') args[key] = item[key].trim();
    }
    rememberArchiveLexicon({ ...args, runtimeDir, dataDir, now: nowSeconds });
  }
  return true;
}

function writeDiary(runtimeDir, profile) {
  if (!Array.isArray(profile.diary) || profile.diary.length === 0) return false;
  for (const [index, item] of profile.diary.entries()) {
    if (!isRecord(item) || !isNonEmptyText(item.text)) {
      throw new XinyunError('MIGRATION_DIARY_INVALID', `diary[${String(index)}] 需要 at 和 text`, { stage: 'migration', retryable: false });
    }
    const at = migrationEpochAt(item.at);
    if (at === null) throw new XinyunError('MIGRATION_DIARY_INVALID', `diary[${String(index)}].at 不合法`, { stage: 'migration', retryable: false });
    const written = writeDiaryEntry({ runtimeDir, at, text: item.text });
    if (written?.ok !== true) {
      throw new XinyunError('MIGRATION_DIARY_FAILED', `日子写不进去：${written?.reason ?? '未知原因'}`, { stage: 'migration', retryable: false });
    }
  }
  return true;
}

function writeCurrentAxes(runtimeDir, profile) {
  if (!isRecord(profile.currentAxes) || Object.keys(profile.currentAxes).length === 0) return false;
  const initParams = loadSync('../../../app/dist/core/init/init-params.js');
  const snapshotPath = join(runtimeDir, 'snapshot.json');
  const read = initParams.initParamsOfSnapshot(snapshotPath);
  if (read.params === null) {
    throw new XinyunError('MIGRATION_CURRENT_AXES_UNAVAILABLE', '当前轴写不进去：snapshot 没有 initParams', { stage: 'migration', retryable: false });
  }
  const values = backendAxesOf(profile.currentAxes);
  if (Object.keys(values).length !== 15) {
    throw new XinyunError('MIGRATION_CURRENT_AXES_INVALID', 'currentAxes 需要 15 根轴', { stage: 'migration', retryable: false });
  }
  initParams.writeInitParams(snapshotPath, { ...read.params, axisValues: values });
  return true;
}

/**
 * 在 confirm 之后把迁移自述的附加内容写入普通档案。
 * 任何一步失败都抛出；调用方负责备份/回滚，不能留下半迁移档案。
 */
export function writeMigrationExtras(input = {}) {
  const store = input.store;
  const archiveId = isNonEmptyText(input.archiveId) ? input.archiveId.trim() : '';
  const dataDir = isNonEmptyText(input.dataDir) ? input.dataDir.trim() : '';
  const nowSeconds = Number.isFinite(input.nowSeconds) ? Math.floor(input.nowSeconds) : null;
  const profile = input.profile;
  if (!store || archiveId === '' || dataDir === '' || nowSeconds === null || !isRecord(profile)) {
    throw new XinyunError('INVALID_INPUT', 'writeMigrationExtras 需要 store/archiveId/dataDir/nowSeconds/profile', { stage: 'migration', retryable: false });
  }
  const io = input.io ?? store.io ?? NODE_IO;
  const runtimeDir = store.runtimeDirOf(archiveId);
  const paths = xinyunPaths(runtimeDir);
  const chain = buildMigrationChain({ runtimeDir, dataDir, nowSeconds, profile });
  writeMemoryLibrary(runtimeDir, archiveId, chain.entries, profile.untimedMemories, io);
  writeBeliefs(runtimeDir, profile, archiveId, nowSeconds, io);
  writeCognition(runtimeDir, profile, archiveId, io);
  writeNotes(runtimeDir, profile, archiveId, nowSeconds, io);
  writeLexicon(runtimeDir, profile, dataDir, nowSeconds);
  writeDiary(runtimeDir, profile);
  writeCurrentAxes(runtimeDir, profile);
  recordActionMemory({
    runtimeDir,
    archiveId,
    action: 'migration',
    at: nowSeconds,
    origin: 'migration',
    io,
  });
  return {
    ok: true,
    schema: 'xinyun-migration-write/v1',
    chainBlocks: chain.chain.length,
    chainEntries: chain.entries.length,
    actionText: MIGRATION_ACTION_TEXT,
    paths: {
      runtimeDir,
      memory: paths.memoryPath,
      topicStore: join(runtimeDir, 'topic-store.json'),
      beliefs: join(runtimeDir, 'beliefs.json'),
    },
  };
}

export default { writeMigrationExtras };
