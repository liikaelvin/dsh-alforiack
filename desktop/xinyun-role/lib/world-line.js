/**
 * lib/world-line.js —— 一轮的「世界行」薄适配（时段／天气／位置 → snapshot.world.section）
 *
 * 复用已编译原实现（不复制算法）：
 *  - `app/dist/adapters/world-line-of-turn.js:turnWorldLineOf`：读状态文件 `world.seed`／`world.sync`、
 *    `<runtimeDir>/cache/wx-reality.json`（缺 ⇒ 马尔可夫链）与 `<dataDir>/weather-markov.json`；
 *    产出「用户的天气：…；现在：…」（同步开＋有城市才有「用户的位置：…」）；
 *  - 本件只做显式路径注入（runtimeDir／dataDir／now），不读 cwd、不触网、不建第二存储；
 *  - 写入唯一源 `snapshot.world.section` 及读数 `weather`／`daypart`／`mode`／`weatherSource`／`syncSource`；
 *    不覆盖 `seed`／`seedSource`／`nature`／`civ`／`sync`，保留 snapshot 其他内容；
 *  - 读不到线（无种子／坏断面等）⇒ `line:null` ＋ `reason`，不改写断面、不发明天气；
 *  - 写盘原子（compiled `writeJsonAtomic`）；同值幂等不写。
 */
import './compiled-data-paths.js';

import { join } from 'node:path';

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';

export const WORLD_LINE_SNAPSHOT_FILE = 'snapshot.json';
export const WORLD_LINE_CACHE_DIR = 'cache';
export const WORLD_LINE_MARKOV_FILE = 'weather-markov.json';
export const WORLD_LINE_WRITTEN_FIELDS = Object.freeze([
  'section', 'weather', 'daypart', 'mode', 'weatherSource', 'syncSource',
]);

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

const compiledWorldLine = () => loadSync('../../../app/dist/adapters/world-line-of-turn.js');

function normalizeInput(input = {}) {
  const runtimeDir = typeof input.runtimeDir === 'string' ? input.runtimeDir.trim() : '';
  const dataDir = typeof input.dataDir === 'string' ? input.dataDir.trim() : '';
  if (runtimeDir === '' || dataDir === '') {
    throw new XinyunError('ARCHIVE_PATH_INVALID', '世界行需要显式 runtimeDir 与 dataDir（不允许依赖 cwd）', {
      stage: 'world-line', retryable: false, detail: { runtimeDir, dataDir },
    });
  }
  let nowSeconds = null;
  if (typeof input.nowSeconds === 'number' && Number.isFinite(input.nowSeconds)) nowSeconds = Math.floor(input.nowSeconds);
  else if (typeof input.now === 'number' && Number.isFinite(input.now)) nowSeconds = Math.floor(input.now);
  else if (isRecord(input.now) && typeof input.now.epochSeconds === 'number' && Number.isFinite(input.now.epochSeconds)) nowSeconds = Math.floor(input.now.epochSeconds);
  else if (isRecord(input.clock) && typeof input.clock.now === 'function') {
    const value = input.clock.now();
    const seconds = typeof value === 'number' ? value : value?.epochSeconds;
    if (typeof seconds === 'number' && Number.isFinite(seconds)) nowSeconds = Math.floor(seconds);
  }
  if (nowSeconds === null) {
    throw new XinyunError('INVALID_INPUT', '世界行需要显式 nowSeconds（epoch 秒；不允许隐式取钟）', {
      stage: 'world-line', retryable: false, detail: { nowSeconds: input.nowSeconds ?? input.now ?? null },
    });
  }
  return {
    runtimeDir,
    dataDir,
    nowSeconds,
    io: input.io ?? NODE_IO,
    statePath: join(runtimeDir, WORLD_LINE_SNAPSHOT_FILE),
    cacheRoot: join(runtimeDir, WORLD_LINE_CACHE_DIR),
    markovFile: join(dataDir, WORLD_LINE_MARKOV_FILE),
  };
}

function failureOf(reason, extra = {}) {
  return {
    ok: false,
    line: null,
    section: null,
    weather: null,
    weatherSource: 'none',
    daypart: null,
    mode: null,
    sync: null,
    syncSource: null,
    city: null,
    observedAt: null,
    nowEpochSeconds: null,
    reason,
    changed: false,
    written: false,
    ...extra,
  };
}

function normalizeReading(reading) {
  if (reading === null || reading === undefined || !isRecord(reading)) {
    return failureOf('世界行读数缺失（compiled turnWorldLineOf 返回空）');
  }
  const lineText = reading.line !== null && reading.line !== undefined && typeof reading.line.text === 'string'
    ? reading.line.text
    : null;
  return {
    ok: lineText !== null,
    line: lineText,
    section: lineText,
    weather: reading.weather ?? null,
    weatherSource: reading.weatherSource ?? 'none',
    daypart: reading.daypart ?? null,
    mode: reading.mode ?? null,
    sync: typeof reading.sync === 'boolean' ? reading.sync : null,
    syncSource: reading.syncSource ?? null,
    city: reading.city ?? null,
    observedAt: reading.observedAt ?? null,
    nowEpochSeconds: reading.nowEpochSeconds ?? null,
    reason: reading.reason ?? (lineText === null ? '拿不到世界行（compiled 未给原因）' : null),
    changed: false,
    written: false,
  };
}

/**
 * 读一轮世界行（只读：不改盘、不触网、不读 cwd）。
 * @param {{runtimeDir: string, dataDir: string, nowSeconds?: number, now?: number|{epochSeconds:number}, clock?: {now: Function}, io?: typeof NODE_IO}} input
 */
export function readWorldLine(input = {}) {
  const ctx = normalizeInput(input);
  let snapshot = null;
  try {
    snapshot = readJsonFile(ctx.statePath, ctx.io);
  } catch (error) {
    return failureOf(`状态断面不是合法 JSON（${ctx.statePath}）：${messageOf(error)}`, {
      nowEpochSeconds: ctx.nowSeconds,
    });
  }
  if (snapshot === null) {
    return failureOf(`状态断面不存在（${ctx.statePath}）⇒ 不发明天气`, { nowEpochSeconds: ctx.nowSeconds });
  }
  if (!isRecord(snapshot)) {
    return failureOf(`状态断面不是 JSON 对象（${ctx.statePath}）⇒ 不发明天气`, { nowEpochSeconds: ctx.nowSeconds });
  }
  const world = isRecord(snapshot.world) ? snapshot.world : {};
  // snapshot.world.sync 是开关的唯一源；缺失 ⇒ 不传 weatherSync，让 compiled 按原默认处理并如实记 syncSource='default'。
  const snapshotSync = typeof world.sync === 'boolean' ? world.sync : null;
  let compiled;
  try {
    compiled = compiledWorldLine().turnWorldLineOf({
      clock: { now: () => ({ epochSeconds: ctx.nowSeconds }) },
      cacheRoot: ctx.cacheRoot,
      statePath: ctx.statePath,
      markovFile: ctx.markovFile,
      ...(snapshotSync === null ? {} : { weatherSync: snapshotSync }),
    });
  } catch (error) {
    return failureOf(`世界行读取失败：${messageOf(error)}`, { nowEpochSeconds: ctx.nowSeconds });
  }
  const result = normalizeReading(compiled);
  if (result.nowEpochSeconds === null) result.nowEpochSeconds = ctx.nowSeconds;
  return result;
}

function patchOf(result) {
  if (result.ok !== true || typeof result.section !== 'string' || result.section.trim() === '') return null;
  return {
    section: result.section,
    weather: result.weather,
    daypart: result.daypart,
    mode: result.mode,
    weatherSource: result.weatherSource,
    syncSource: result.syncSource,
  };
}

/** 把读数写进给定 snapshot 的世界块（内存态；不改 snapshot 其他内容；不覆盖 seed/seedSource/nature/civ/sync）。 */
export function applyWorldLineToSnapshot(snapshot, result) {
  const patch = patchOf(result);
  if (!isRecord(snapshot) || patch === null) {
    return { snapshot, changed: false, applied: false };
  }
  const world = isRecord(snapshot.world) ? snapshot.world : {};
  let changed = false;
  for (const [key, value] of Object.entries(patch)) {
    if (world[key] !== value) {
      changed = true;
      break;
    }
  }
  if (!changed) return { snapshot, changed: false, applied: true };
  return {
    snapshot: { ...snapshot, world: { ...world, ...patch } },
    changed: true,
    applied: true,
  };
}

/**
 * 刷新唯一源 `snapshot.world.section` 等字段（原子写、幂等；失败不抛、不改写断面）。
 * @param {{runtimeDir: string, dataDir: string, nowSeconds?: number, now?: number|{epochSeconds:number},
 *          clock?: {now: Function}, io?: typeof NODE_IO}} input
 */
export function refreshWorldLine(input = {}) {
  const ctx = normalizeInput(input);
  const result = readWorldLine({ ...input, runtimeDir: ctx.runtimeDir, dataDir: ctx.dataDir, nowSeconds: ctx.nowSeconds, io: ctx.io });
  if (result.ok !== true) {
    return { ...result, changed: false, written: false, snapshotPath: ctx.statePath };
  }
  let snapshot;
  try {
    snapshot = readJsonFile(ctx.statePath, ctx.io);
  } catch (error) {
    return failureOf(`状态断面不是合法 JSON（${ctx.statePath}）：${messageOf(error)}`, {
      ...result, ok: false, line: null, section: null, changed: false, written: false, snapshotPath: ctx.statePath,
    });
  }
  if (!isRecord(snapshot)) {
    return { ...result, ok: false, changed: false, written: false, reason: result.reason ?? `状态断面不可写（${ctx.statePath}）`, snapshotPath: ctx.statePath };
  }
  const patched = applyWorldLineToSnapshot(snapshot, result);
  if (!patched.changed) {
    return { ...result, changed: false, written: false, snapshotPath: ctx.statePath };
  }
  try {
    writeJsonAtomic(ctx.statePath, patched.snapshot, ctx.io);
  } catch (error) {
    return {
      ...result,
      ok: false,
      changed: false,
      written: false,
      reason: `世界行写盘失败（${ctx.statePath}）：${messageOf(error)}`,
      snapshotPath: ctx.statePath,
    };
  }
  return { ...result, changed: true, written: true, snapshotPath: ctx.statePath };
}

/**
 * 供提交链在锁内用内存 snapshot 应用当前时刻读数（不单独写盘，由提交原子写统一落盘）。
 * 读不到线时原样返回 snapshot 与 reason（不发明天气、不阻断提交）。
 */
export function applyWorldLineToSnapshotAt(input = {}) {
  const ctx = normalizeInput(input);
  const snapshotInput = input.snapshot;
  if (!isRecord(snapshotInput)) {
    return { ...failureOf('世界行应用缺 snapshot 对象', { nowEpochSeconds: ctx.nowSeconds }), snapshot: snapshotInput, applied: false };
  }
  const result = readWorldLine({
    runtimeDir: ctx.runtimeDir, dataDir: ctx.dataDir, nowSeconds: ctx.nowSeconds, io: ctx.io,
  });
  if (result.ok !== true) {
    return { ...result, snapshot: snapshotInput, applied: false, changed: false };
  }
  const patched = applyWorldLineToSnapshot(snapshotInput, result);
  return { ...result, snapshot: patched.snapshot, changed: patched.changed, applied: patched.applied };
}

export default {
  WORLD_LINE_SNAPSHOT_FILE,
  WORLD_LINE_CACHE_DIR,
  WORLD_LINE_MARKOV_FILE,
  WORLD_LINE_WRITTEN_FIELDS,
  readWorldLine,
  applyWorldLineToSnapshot,
  refreshWorldLine,
  applyWorldLineToSnapshotAt,
};
