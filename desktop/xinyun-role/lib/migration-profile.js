/**
 * lib/migration-profile.js —— 白板迁移的自述草稿。
 *
 * 期间只写 <runtimeDir>/xinyun/migration/profile.json；封存时由 archive-admin 用同一份
 * 草稿建立普通档案并写入额外内容（信念、认知、便签、说法、时间链、当前轴）。
 * 不是第二事实源：最终事实仍然落在普通档案文件里；迁移完成后删除草稿。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import './compiled-data-paths.js';
import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import { HUMAN_AXES, HUMAN_WORLD_NATURES, HUMAN_WORLD_CULTURES, normalizeHumanInput } from './human-init.js';
import { MIGRATION_ACTION_TEXT } from './migration-guide.js';

export const MIGRATION_PROFILE_SCHEMA = 'xinyun-migration/v1';
export const MIGRATION_PROFILE_RELATIVE = 'xinyun/migration/profile.json';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const charCount = (text) => Array.from(text).length;
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

export function emptyMigrationProfile() {
  return {
    schema: MIGRATION_PROFILE_SCHEMA,
    updatedAt: null,
    name: '',
    sex: '',
    age: null,
    race: '',
    appearance: '',
    habit: '',
    callTas: [],
    taIsWho: [],
    iAmWho: [],
    user: { name: '', sex: '', birthday: '', callYou: [] },
    world: { nature: '', culture: '' },
    axes: {},
    currentAxes: {},
    beliefs: [],
    memoryChain: [],
    untimedMemories: [],
    cognition: {},
    notes: [],
    lexicon: [],
    diary: [],
    unknown: [],
  };
}

export function migrationProfilePathOf(runtimeDir) {
  if (!isNonEmptyText(runtimeDir)) {
    throw new XinyunError('ARCHIVE_PATH_INVALID', '迁移草稿需要显式 runtimeDir', { stage: 'migration', retryable: false });
  }
  return join(runtimeDir.trim(), 'xinyun', 'migration', 'profile.json');
}

export function readMigrationProfile(runtimeDir, io = NODE_IO) {
  const file = migrationProfilePathOf(runtimeDir);
  const raw = readJsonFile(file, io);
  if (raw === null) return emptyMigrationProfile();
  if (!isRecord(raw)) {
    throw new XinyunError('FILE_CORRUPT', '迁移草稿不是 JSON 对象', { stage: 'migration', retryable: false });
  }
  const base = emptyMigrationProfile();
  const profile = { ...base, ...raw };
  profile.schema = MIGRATION_PROFILE_SCHEMA;
  profile.user = isRecord(raw.user) ? { ...base.user, ...raw.user } : base.user;
  profile.world = isRecord(raw.world) ? { ...base.world, ...raw.world } : base.world;
  profile.cognition = isRecord(raw.cognition) ? { ...raw.cognition } : {};
  for (const key of ['callTas', 'taIsWho', 'iAmWho', 'beliefs', 'memoryChain', 'untimedMemories', 'notes', 'lexicon', 'diary', 'unknown']) {
    profile[key] = Array.isArray(raw[key]) ? raw[key] : [];
  }
  return profile;
}

export function writeMigrationProfile(runtimeDir, profile, io = NODE_IO) {
  const file = migrationProfilePathOf(runtimeDir);
  const next = { ...profile, schema: MIGRATION_PROFILE_SCHEMA, updatedAt: new Date().toISOString() };
  writeJsonAtomic(file, next, io);
  return next;
}

/** 迁移写入：顶层字段替换；user/world/cognition 合并；数组字段由调用方整段给出。 */
export function mergeMigrationProfile(current, patch, nowIso = () => new Date().toISOString()) {
  if (!isRecord(patch)) {
    throw new XinyunError('MIGRATION_PROFILE_INVALID', 'migration_write 的 json 必须是对象', { stage: 'migration', retryable: false });
  }
  const next = { ...emptyMigrationProfile(), ...(isRecord(current) ? current : {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'schema' || key === 'updatedAt') continue;
    if (key === 'user' && isRecord(value)) next.user = { ...next.user, ...value };
    else if (key === 'world' && isRecord(value)) next.world = { ...next.world, ...value };
    else if (key === 'cognition' && isRecord(value)) next.cognition = { ...next.cognition, ...value };
    else next[key] = value;
  }
  next.schema = MIGRATION_PROFILE_SCHEMA;
  next.updatedAt = nowIso();
  return next;
}

function axisMissing(axes, label) {
  if (!isRecord(axes)) return [`${label} 缺 15 根轴`];
  const missing = [];
  for (const axis of HUMAN_AXES) {
    const value = axes[axis.id];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < -3 || value > 3) missing.push(`${label}.${axis.id}`);
  }
  return missing;
}

export function migrationStatusOf(profile, options = {}) {
  const source = isRecord(profile) ? profile : emptyMigrationProfile();
  const missing = [];
  const errors = [];
  if (!isNonEmptyText(source.name)) missing.push('name');
  if (charCount(isNonEmptyText(source.name) ? source.name.trim() : '') > 40) errors.push('name 最长 40 字');
  if (!isNonEmptyText(source.sex)) missing.push('sex');
  if (!Number.isInteger(source.age) || source.age < 0) missing.push('age（0 或正整数）');
  if (!isRecord(source.world) || !HUMAN_WORLD_NATURES.includes(source.world.nature)) {
    missing.push(`world.nature（${HUMAN_WORLD_NATURES.join('/')}）`);
  }
  if (!isRecord(source.world) || !HUMAN_WORLD_CULTURES.includes(source.world.culture)) {
    missing.push(`world.culture（${HUMAN_WORLD_CULTURES.join('/')}）`);
  }
  missing.push(...axisMissing(source.axes, 'axes'));
  if (source.currentAxes !== undefined && Object.keys(isRecord(source.currentAxes) ? source.currentAxes : {}).length > 0) {
    missing.push(...axisMissing(source.currentAxes, 'currentAxes'));
  }
  if ((!Array.isArray(source.memoryChain) || source.memoryChain.length === 0)
    && (!Array.isArray(source.untimedMemories) || source.untimedMemories.length === 0)) {
    missing.push('memoryChain 或 untimedMemories（至少一段记忆）');
  }
  try {
    if (Array.isArray(source.memoryChain) && source.memoryChain.length > 0) {
      validateMemoryChain(source.memoryChain, {
        checkCurrentOpen: Number.isFinite(options.nowSeconds),
        ...(Number.isFinite(options.nowSeconds) ? { nowSeconds: options.nowSeconds } : {}),
      });
    }
  } catch (error) {
    errors.push(`memoryChain：${messageOf(error)}`);
  }
  if (Array.isArray(source.beliefs)) {
    for (const [index, belief] of source.beliefs.entries()) {
      if (!isRecord(belief) || !isNonEmptyText(belief.peg) || !isNonEmptyText(belief.text)) {
        errors.push(`beliefs[${String(index)}] 需要 peg 和 text`);
      }
    }
  }
  try {
    normalizeHumanInput(humanInputOfProfile(source), { allowAnyName: true });
  } catch (error) {
    const field = isRecord(error?.detail) && typeof error.detail.field === 'string' ? error.detail.field : '';
    const name = /^(.+?)（/.exec(messageOf(error))?.[1] ?? messageOf(error);
    if (!missing.some((item) => item.startsWith(field || name))) errors.push(field === '' ? messageOf(error) : `${field}：${messageOf(error)}`);
  }
  return { ok: missing.length === 0 && errors.length === 0, missing: [...new Set(missing)], errors: [...new Set(errors)] };
}

/** 转成现有建档步骤能吃的同一形状；初始记忆走 untimedMemories（它们没有时间轴）。 */
export function humanInputOfProfile(profile) {
  const p = isRecord(profile) ? profile : emptyMigrationProfile();
  return {
    name: p.name,
    sex: p.sex,
    age: p.age,
    race: p.race ?? '',
    appearance: p.appearance ?? '',
    habit: p.habit ?? '',
    callTas: Array.isArray(p.callTas) ? p.callTas : [],
    user: isRecord(p.user) ? p.user : {},
    taIsWho: Array.isArray(p.taIsWho) ? p.taIsWho : [],
    iAmWho: Array.isArray(p.iAmWho) ? p.iAmWho : [],
    world: isRecord(p.world) ? p.world : {},
    axes: isRecord(p.axes) ? p.axes : {},
    memory: '',
  };
}

function parseDateKey(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(String(dateKey ?? '').trim());
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(utc)) return null;
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return utc;
}

function dateStartEpoch(dateKey) {
  const utc = parseDateKey(dateKey);
  return utc === null ? null : Math.floor(utc / 1000) - 8 * 3600;
}

function parseEpochAt(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '') return null;
  if (/^-?\d+(?:\.\d+)?$/u.test(text)) return parseEpochAt(Number(text));
  const dateOnly = /^(\d{4}-\d{2}-\d{2})$/u.exec(text);
  if (dateOnly !== null) return dateStartEpoch(dateOnly[1]);
  const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/u.exec(text);
  if (local !== null) {
    const ms = Date.parse(`${local[1]}T${local[2]}+08:00`);
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
  }
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function timeWindowOfBlock(block) {
  const level = block.level;
  const seg = typeof block.seg === 'string' ? block.seg.trim() : '';
  if (level === '时段') {
    const daypart = loadSync('../../../app/dist/core/subconscious/daypart.js');
    if (!daypart.DAYPART_NAMES.includes(seg.split('#')[1] ?? '')) throw new Error(`时段名不认识：${seg}`);
    const start = daypart.daypartKeyStartOf(seg);
    const matched = /^(\d{4}-\d{2}-\d{2})#(.+)$/u.exec(seg);
    const window = daypart.DAYPART_WINDOWS.find((item) => item.name === matched?.[2]);
    if (!window) throw new Error(`时段窗口缺失：${seg}`);
    return { start, end: start + (window.endHour - window.startHour) * 3600 };
  }
  const start = dateStartEpoch(seg);
  if (start === null) throw new Error(`seg 不是合法日期：${seg}`);
  if (level === '天') return { start, end: start + 86400 };
  if (level === '周') {
    const utc = parseDateKey(seg);
    const weekday = new Date(utc).getUTCDay();
    if (weekday !== 1) throw new Error(`周块的 seg 必须是周一：${seg}`);
    return { start, end: start + 7 * 86400 };
  }
  if (level === '月') {
    if (!/^\d{4}-\d{2}-01$/u.test(seg)) throw new Error(`月块的 seg 必须是 YYYY-MM-01：${seg}`);
    const utc = parseDateKey(seg);
    const next = Date.UTC(new Date(utc).getUTCFullYear(), new Date(utc).getUTCMonth() + 1, 1);
    return { start, end: Math.floor(next / 1000) - 8 * 3600 };
  }
  if (level === '年') {
    if (!/^\d{4}-01-01$/u.test(seg)) throw new Error(`年块的 seg 必须是 YYYY-01-01：${seg}`);
    const utc = parseDateKey(seg);
    const next = Date.UTC(new Date(utc).getUTCFullYear() + 1, 0, 1);
    return { start, end: Math.floor(next / 1000) - 8 * 3600 };
  }
  throw new Error(`不认识的 level：${String(level)}`);
}

/** 把 profile.memoryChain 校验成可排序的区块；返回带 epoch 窗口的统一形状。 */
export function validateMemoryChain(blocks, { checkCurrentOpen = true, nowSeconds = null } = {}) {
  if (!Array.isArray(blocks)) throw new Error('memoryChain 必须是数组');
  const daypart = loadSync('../../../app/dist/core/subconscious/daypart.js');
  const ranges = [];
  const currentKey = Number.isFinite(nowSeconds) ? daypart.daypartKeyOf(Math.floor(nowSeconds)).key : null;
  let currentRange = null;
  if (currentKey !== null) {
    const win = daypart.DAYPART_WINDOWS.find((item) => item.name === currentKey.split('#')[1]);
    const start = daypart.daypartKeyStartOf(currentKey);
    currentRange = { start, end: start + (win.endHour - win.startHour) * 3600 };
  }
  for (const [blockIndex, block] of blocks.entries()) {
    if (!isRecord(block)) throw new Error(`memoryChain[${String(blockIndex)}] 不是对象`);
    const level = block.level;
    if (!['时段', '天', '周', '月', '年'].includes(level)) throw new Error(`memoryChain[${String(blockIndex)}] level 不认识：${String(level)}`);
    if (!isNonEmptyText(block.seg)) throw new Error(`memoryChain[${String(blockIndex)}] 需要 seg`);
    // 空白块：只有确定“这段完全没有内容”才写；span 只允许时段层，entries 必须为空。
    // 记不清的时间不要用空白块，放进 unknown 或 untimedMemories。
    const isBlank = block.span !== undefined || block.blank === true;
    if (isBlank) {
      if (level !== '时段') throw new Error(`memoryChain[${String(blockIndex)}] 空白块只允许时段层`);
      if (Array.isArray(block.entries) && block.entries.length > 0) {
        throw new Error(`memoryChain[${String(blockIndex)}] 空白块的 entries 必须为空`);
      }
      const spanSource = isRecord(block.span) ? block.span : null;
      const from = spanSource ? spanSource.from : block.seg;
      const to = spanSource ? spanSource.to : block.to;
      if (!isNonEmptyText(from) || !isNonEmptyText(to)) {
        throw new Error(`memoryChain[${String(blockIndex)}] 空白块需要 span.from / span.to（或 seg + to）`);
      }
      if (from !== block.seg) throw new Error(`memoryChain[${String(blockIndex)}] 空白块 span.from 必须等于 seg`);
      const fromRange = timeWindowOfBlock({ level: '时段', seg: from });
      const toRange = timeWindowOfBlock({ level: '时段', seg: to });
      if (toRange.start < fromRange.start) throw new Error(`memoryChain[${String(blockIndex)}] 空白块 span.from 不能晚于 span.to`);
      const blankRange = { start: fromRange.start, end: toRange.end };
      if (checkCurrentOpen && currentRange !== null && blankRange.start < currentRange.end && currentRange.start < blankRange.end) {
        throw new Error(`memoryChain[${String(blockIndex)}] 覆盖了当前未结束的时段，不能写`);
      }
      ranges.push({
        blockIndex, level, seg: block.seg.trim(), entries: [],
        span: { from: from.trim(), to: to.trim() }, ...blankRange,
      });
      continue;
    }
    const range = timeWindowOfBlock(block);
    if (checkCurrentOpen && currentRange !== null && range.start < currentRange.end && currentRange.start < range.end) {
      throw new Error(`memoryChain[${String(blockIndex)}] 覆盖了当前未结束的时段，不能写`);
    }
    if (!Array.isArray(block.entries) || block.entries.length === 0) {
      throw new Error(`memoryChain[${String(blockIndex)}] entries 必须是非空数组（记不清不要写成空白）`);
    }
    const entries = block.entries.map((entry, entryIndex) => {
      if (!isRecord(entry) || !isNonEmptyText(entry.text)) {
        throw new Error(`memoryChain[${String(blockIndex)}].entries[${String(entryIndex)}] 需要 text`);
      }
      const at = entry.at === undefined || entry.at === null || entry.at === '' ? range.start : parseEpochAt(entry.at);
      if (at === null) throw new Error(`memoryChain[${String(blockIndex)}].entries[${String(entryIndex)}].at 不合法`);
      if (at < range.start || at >= range.end) throw new Error(`memoryChain[${String(blockIndex)}].entries[${String(entryIndex)}] 的 at 不在区块时间范围内`);
      const who = entry.who === 'user' ? 'user' : 'her';
      return { at, who, text: entry.text.trim() };
    });
    ranges.push({ blockIndex, level, seg: block.seg.trim(), entries, ...range });
  }
  ranges.sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < ranges.length; i += 1) {
    if (ranges[i].start < ranges[i - 1].end) {
      throw new Error(`memoryChain 有重叠：${ranges[i - 1].seg} 与 ${ranges[i].seg}`);
    }
  }
  return ranges;
}

function tokenExtractorOf(dataDir) {
  const tokenIndex = loadSync('../../../app/dist/core/memory/token-index.js');
  const garble = loadSync('../../../app/dist/core/memory/garble.js');
  const table = tokenIndex.loadSynonymTable(join(dataDir, 'synonyms.json'));
  const words = garble.loadWordClass(join(dataDir, 'word-class.json'));
  return (text) => {
    try {
      const tokens = tokenIndex.extractTokens(text, table, undefined, words);
      return Array.isArray(tokens) ? tokens.filter((item) => typeof item === 'string' && item.trim() !== '') : [];
    } catch {
      return [];
    }
  };
}

/**
 * 把 profile.memoryChain 写成普通 topic-store 链 + memory-index。
 * 迁移期链应为空；区块按时间正序追加，哈希由 compiled appendBlock 计算。
 */
export function buildMigrationChain(input = {}) {
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  const dataDir = isNonEmptyText(input.dataDir) ? input.dataDir.trim() : '';
  const nowSeconds = Number.isFinite(input.nowSeconds) ? Math.floor(input.nowSeconds) : null;
  if (runtimeDir === '' || dataDir === '' || nowSeconds === null) {
    throw new XinyunError('INVALID_INPUT', 'buildMigrationChain 需要显式 runtimeDir/dataDir/nowSeconds', { stage: 'migration', retryable: false });
  }
  const profile = input.profile;
  const ranges = validateMemoryChain(profile.memoryChain ?? [], { nowSeconds });
  if (ranges.length === 0) return { blocks: [], entries: [], chain: [], indexWritten: false };
  const blockchain = loadSync('../../../app/dist/core/memory/blockchain.js');
  const topicStore = loadSync('../../../app/dist/adapters/topic-store-file.js');
  const memoryIndex = loadSync('../../../app/dist/adapters/memory-index-file.js');
  const indexStore = loadSync('../../../app/dist/core/memory/index-store.js');
  const storeFile = join(runtimeDir, 'topic-store.json');
  const indexFile = join(runtimeDir, 'memory-index.json');
  const readStore = topicStore.readTopicStore(storeFile).store;
  let chain = Array.isArray(readStore.blocks) ? readStore.blocks : [];
  if (chain.length > 0) {
    throw new XinyunError('MIGRATION_CHAIN_NOT_EMPTY', '迁移档案的时间链必须为空；当前已有区块，拒绝覆盖', { stage: 'migration', retryable: false });
  }
  const tokensOf = tokenExtractorOf(dataDir);
  const chainEntries = [];
  let index = memoryIndex.readMemoryIndex(indexFile).index;
  for (const block of ranges) {
    const entries = block.entries.map((entry, indexInBlock) => ({
      ref: `raw#${block.seg}#${String(indexInBlock + 1)}`,
      at: entry.at,
      text: entry.text,
      tokens: tokensOf(entry.text),
      level: block.level,
    }));
    const appended = blockchain.appendBlock(chain, {
      seg: block.seg, level: block.level, entries, mergedFrom: [],
      ...(block.span === undefined ? {} : { span: block.span }),
    });
    chain = appended.chain;
    for (const [entryIndex, entry] of appended.block.entries.entries()) {
      chainEntries.push({ ...entry, who: block.entries[entryIndex]?.who ?? 'her' });
      index = indexStore.withChainRefOf(index, entry.ref, { blockId: appended.block.id, seg: appended.block.seg, at: entry.at });
    }
  }
  topicStore.writeTopicStore(storeFile, { ...readStore, blocks: chain }, nowSeconds);
  memoryIndex.writeMemoryIndex(indexFile, index);
  return { blocks: ranges, entries: chainEntries, chain, indexWritten: true };
}

export function migrationActionText() {
  return MIGRATION_ACTION_TEXT;
}

export function migrationEpochAt(value) {
  return parseEpochAt(value);
}

export default {
  MIGRATION_PROFILE_SCHEMA,
  MIGRATION_PROFILE_RELATIVE,
  emptyMigrationProfile,
  migrationProfilePathOf,
  readMigrationProfile,
  writeMigrationProfile,
  mergeMigrationProfile,
  migrationStatusOf,
  humanInputOfProfile,
  validateMemoryChain,
  buildMigrationChain,
  migrationActionText,
  migrationEpochAt,
};
