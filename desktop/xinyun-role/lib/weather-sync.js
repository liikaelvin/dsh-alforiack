/**
 * lib/weather-sync.js —— 现实同步（城市级 IP 定位＋天气）薄适配
 *
 * 复用已编译原实现（不复制算法、不自造天气/城市）：
 *  - 经 `lazy-load.js` 调 compiled `app/dist/adapters/wx-refresh.js:refreshWxIfStale`
 *    （`readWeatherReality` 的写入侧等价公开导出：同一 `syncOnce`/`planRefresh` 与 TTL 口径，
 *    两个 TTL 只来自 dataDir 下的 `wx-refresh.json`，由 compiled-data-paths 锚定，不读 cwd）；
 *  - 默认超时取 compiled `ui-api-wx.js:PRODUCT_HTTP_TIMEOUT_MS`（调用方可显式传 timeoutMs）；
 *  - `cacheRoot = <runtimeDir>/cache`、`statePath = <runtimeDir>/snapshot.json`、`weatherSync: true`；
 *  - 记录只由 compiled `weather-reality-store.js:writeWxRecord` 原子写到
 *    `<runtimeDir>/cache/wx-reality.json`：本件不新建状态文件/第二存储、不自己写盘、不写锚点三元组；
 *    返回读数只含城市级摘要（city/regionName/timezone），不含经纬度，不把精确地址写入任何新文件；
 *  - 网络失败/端点不可用/配置缺失一律返回结构化 `gap`，永不抛崩调用方；
 *  - 不读进程 cwd，不触网除非调用方（生产）未注入 fetchText（测试一律注入 fake fetch）。
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ensureCompiledDataPaths } from './compiled-data-paths.js';
import { loadSync } from './lazy-load.js';

export const WEATHER_SYNC_CACHE_DIR = 'cache';
export const WEATHER_SYNC_RECORD_FILE = 'wx-reality.json';
export const WEATHER_SYNC_RECORD_RELATIVE = `${WEATHER_SYNC_CACHE_DIR}/${WEATHER_SYNC_RECORD_FILE}`;
/** 产品数据件默认位置（模块相对定位，不读 cwd）；显式 dataDir 有 wx-refresh.json 时优先用它。 */
const DEFAULT_WX_REFRESH_TTL_FILE = fileURLToPath(new URL('../../../app/data/wx-refresh.json', import.meta.url));

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
const nonEmptyText = (value) => (typeof value === 'string' ? value.trim() : '');

function emptyResult(extra = {}) {
  return {
    ok: false,
    attempted: false,
    refreshed: false,
    skipped: null,
    source: null,
    weather: null,
    temperatureC: null,
    city: null,
    regionName: null,
    timezone: null,
    observedAt: null,
    stale: false,
    due: null,
    locationFrom: null,
    locationChanged: null,
    fetches: null,
    ttl: null,
    reason: null,
    writeError: null,
    recordFile: WEATHER_SYNC_RECORD_RELATIVE,
    path: null,
    gap: null,
    ...extra,
  };
}

/**
 * 读快照里的 `world.sync`（显式 runtimeDir；不抛）。
 * 返回 true/false，缺失/读不到/非布尔返回 null（不猜）。
 */
export function readSnapshotWorldSync(runtimeDir) {
  const dir = nonEmptyText(runtimeDir);
  if (dir === '') return null;
  try {
    const { readWorldSync } = loadSync('../../../app/dist/adapters/world-store.js');
    const reading = readWorldSync(join(dir, 'snapshot.json'));
    return reading && typeof reading.value === 'boolean' ? reading.value : null;
  } catch {
    return null;
  }
}

/** 把 compiled reading 收敛成对调用方稳定的结构化读数（失败必有 gap；非现实不露天气/城市）。 */
function summarizeReading(reading, fallbackPath, record = null) {
  if (!isRecord(reading)) {
    return emptyResult({
      attempted: true,
      path: null,
      gap: '现实同步失败：compiled refreshWxIfStale 未返回读数',
    });
  }
  const source = typeof reading.source === 'string' ? reading.source : null;
  const isReality = source === '现实';
  const writeError = typeof reading.writeError === 'string' ? reading.writeError : null;
  const reason = typeof reading.reason === 'string' ? reading.reason : null;
  let gap = typeof reading.gap === 'string' && reading.gap !== '' ? reading.gap : null;
  if (writeError !== null && gap === null) gap = `现实同步记录写盘失败：${writeError}`;
  if (!isReality && gap === null) {
    gap = `现实同步未取得现实数据（source=${source ?? 'null'}）：${reason ?? reading.skipped ?? '未给原因'}`;
  }
  const location = isRecord(reading.location) ? reading.location : null;
  return emptyResult({
    ok: gap === null,
    attempted: true,
    refreshed: reading.refreshed === true,
    skipped: typeof reading.skipped === 'string' ? reading.skipped : null,
    source,
    weather: isReality && typeof reading.weather === 'string' ? reading.weather : null,
    temperatureC: isReality && isRecord(record) && typeof record.temperatureC === 'number' && Number.isFinite(record.temperatureC)
      ? record.temperatureC
      : null,
    city: isReality && location !== null && typeof location.city === 'string' && location.city.trim() !== ''
      ? location.city
      : null,
    regionName: isReality && location !== null && typeof location.regionName === 'string' && location.regionName !== ''
      ? location.regionName
      : null,
    timezone: isReality && location !== null && typeof location.timezone === 'string' && location.timezone !== ''
      ? location.timezone
      : null,
    observedAt: typeof reading.observedAt === 'number' && Number.isFinite(reading.observedAt) ? reading.observedAt : null,
    stale: reading.refreshed !== true,
    due: isRecord(reading.due) ? reading.due : null,
    locationFrom: typeof reading.locationFrom === 'string' ? reading.locationFrom : null,
    locationChanged: isRecord(reading.locationChanged) ? reading.locationChanged : null,
    fetches: isRecord(reading.fetches) ? reading.fetches : null,
    ttl: isRecord(reading.ttl) ? (() => { const { path: _ignored, ...safe } = reading.ttl; return safe; })() : null,
    reason,
    writeError,
    path: null, // 不向诊断/界面泄漏绝对路径；只保留 recordFile 相对标记
    gap,
  });
}

/**
 * 按 compiled TTL 刷一次现实同步（该抓才抓；TTL 未到只回旧记录读数，不打网络）。
 *
 * @param {{
 *   runtimeDir: string,
 *   dataDir: string,
 *   nowSeconds: number,
 *   fetchText?: (url: string, init?: { signal?: unknown }) => Promise<{ status: number, text: () => Promise<string> }>,
 *   timeoutMs?: number,
 *   endpointGeo?: string,
 *   endpointWx?: string,
 *   ttlFile?: string,
 * }} input
 * @returns {Promise<object>} 结构化读数；失败/不可用 ok:false + gap，永不抛
 */
export async function syncWeatherReality(input = {}) {
  if (!isRecord(input)) {
    return emptyResult({ gap: '现实同步需要对象入参（含显式 runtimeDir/dataDir/nowSeconds）' });
  }
  const runtimeDir = nonEmptyText(input.runtimeDir);
  const dataDir = nonEmptyText(input.dataDir);
  if (runtimeDir === '' || dataDir === '') {
    return emptyResult({ gap: '现实同步需要显式 runtimeDir 与 dataDir（不允许依赖 cwd）' });
  }
  const nowRaw = input.nowSeconds;
  if (typeof nowRaw !== 'number' || !Number.isFinite(nowRaw)) {
    return emptyResult({ gap: '现实同步需要显式 nowSeconds（epoch 秒；不允许隐式取钟）' });
  }
  const nowSeconds = Math.floor(nowRaw);
  if (input.timeoutMs !== undefined
    && (typeof input.timeoutMs !== 'number' || !Number.isFinite(input.timeoutMs) || input.timeoutMs <= 0)) {
    return emptyResult({ gap: `现实同步 timeoutMs 必须是正数（收到 ${String(input.timeoutMs)}）` });
  }
  if (input.fetchText !== undefined && typeof input.fetchText !== 'function') {
    return emptyResult({ gap: '现实同步 fetchText 必须是函数（测试可注入 fake fetch）' });
  }
  const endpointGeo = nonEmptyText(input.endpointGeo);
  const endpointWx = nonEmptyText(input.endpointWx);
  const explicitTtlFile = nonEmptyText(input.ttlFile);
  const dataTtlFile = join(dataDir, 'wx-refresh.json');
  const ttlFile = explicitTtlFile !== ''
    ? explicitTtlFile
    : (existsSync(dataTtlFile) ? dataTtlFile : DEFAULT_WX_REFRESH_TTL_FILE);
  const cacheRoot = join(runtimeDir, WEATHER_SYNC_CACHE_DIR);
  const statePath = join(runtimeDir, 'snapshot.json');
  const fallbackPath = join(cacheRoot, WEATHER_SYNC_RECORD_FILE);

  let invoked = false;
  try {
    ensureCompiledDataPaths(dataDir);
    const wxRefresh = loadSync('../../../app/dist/adapters/wx-refresh.js');
    const uiApiWx = loadSync('../../../app/dist/adapters/ui-api-wx.js');
    const timeoutMs = input.timeoutMs === undefined ? uiApiWx.PRODUCT_HTTP_TIMEOUT_MS : input.timeoutMs;
    invoked = true;
    const reading = await wxRefresh.refreshWxIfStale({
      clock: { now: () => ({ epochSeconds: nowSeconds }) },
      cacheRoot,
      statePath,
      weatherSync: true,
      timeoutMs,
      ...(typeof input.fetchText === 'function' ? { fetchText: input.fetchText } : {}),
      ...(endpointGeo === '' ? {} : { endpointGeo }),
      ...(endpointWx === '' ? {} : { endpointWx }),
      ttlFile,
    });
    const record = loadSync('../../../app/dist/adapters/weather-reality-store.js')
      .readWxRecord(cacheRoot).record;
    return summarizeReading(reading, fallbackPath, record);
  } catch (error) {
    return emptyResult({
      attempted: invoked,
      path: fallbackPath,
      gap: `现实同步失败：${messageOf(error)}`,
    });
  }
}

export default {
  WEATHER_SYNC_CACHE_DIR,
  WEATHER_SYNC_RECORD_FILE,
  WEATHER_SYNC_RECORD_RELATIVE,
  readSnapshotWorldSync,
  syncWeatherReality,
};
