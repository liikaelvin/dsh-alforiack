import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { syncWeatherReality, readSnapshotWorldSync } from '../lib/weather-sync.js';
import { refreshWorldLine } from '../lib/world-line.js';
import { createBackgroundService } from '../lib/background-service.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { tempRoot, dataDir as realDataDir, makeStore, readJson } from './_fixtures.mjs';

const t1 = Date.UTC(2026, 11, 18, 2, 0, 0) / 1000;
const ENDPOINT_GEO = 'http://fake-geo.invalid/geo';
const ENDPOINT_WX = 'http://fake-wx.invalid/wx';
const writeJson = (file, value) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
};

function makeFakeFetch(options = {}) {
  const calls = { geo: 0, wx: 0, urls: [] };
  const fetchText = async (url) => {
    calls.urls.push(url);
    if (url.startsWith(ENDPOINT_GEO)) {
      calls.geo += 1;
      if (options.failGeo === true) throw new Error('geo offline');
      return {
        status: 200,
        text: async () => JSON.stringify({
          status: 'success', country: 'CN', regionName: '上海', city: options.city ?? '测试城',
          lat: 31.2, lon: 121.4, timezone: 'Asia/Shanghai',
        }),
      };
    }
    if (url.startsWith(ENDPOINT_WX)) {
      calls.wx += 1;
      if (options.failWx === true) throw new Error('weather offline');
      return {
        status: 200,
        text: async () => JSON.stringify({
          current: { weather_code: options.code ?? 0, temperature_2m: options.temperatureC ?? 20 },
        }),
      };
    }
    throw new Error(`unexpected endpoint: ${url}`);
  };
  return { calls, fetchText };
}

function writeSnapshot(runtimeDir, world = {}, at = t1) {
  writeJson(join(runtimeDir, 'snapshot.json'), {
    schema: 'snapshot/1',
    at,
    turn: 0,
    classId: 'RLRLRLRL',
    character: {},
    gates: {},
    gaps: [],
    world: {
      nature: '山地',
      civ: '城市',
      seed: 'weather-sync-seed',
      seedSource: 'user-entered',
      ...world,
    },
  });
}

test('weather-sync 成功（fake fetch）：经 compiled 链路写 <runtimeDir>/cache/wx-reality.json，只写该记录，返回城市/天气摘要', async () => {
  const t = tempRoot('xinyun-wx-sync-ok-');
  try {
    const runtimeDir = join(t.dir, 'app', 'runtime');
    writeSnapshot(runtimeDir, { sync: true });
    const snapshotBefore = readFileSync(join(runtimeDir, 'snapshot.json'), 'utf8');
    const { calls, fetchText } = makeFakeFetch({ city: '测试城', code: 0, temperatureC: 20 });
    const result = await syncWeatherReality({
      runtimeDir,
      dataDir: realDataDir,
      nowSeconds: t1,
      fetchText,
      timeoutMs: 200,
      endpointGeo: ENDPOINT_GEO,
      endpointWx: ENDPOINT_WX,
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.refreshed, true);
    assert.equal(result.gap, null);
    assert.equal(result.source, '现实');
    assert.equal(result.weather, '晴');
    assert.equal(result.temperatureC, 20);
    assert.equal(result.city, '测试城');
    assert.equal(result.regionName, '上海');
    assert.equal(result.observedAt, t1);
    assert.equal(result.recordFile, 'cache/wx-reality.json');
    assert.equal('lat' in result, false, '返回摘要不含经纬度');
    assert.equal('location' in result, false);
    assert.deepEqual([calls.geo, calls.wx], [1, 1]);

    const cacheDir = join(runtimeDir, 'cache');
    assert.deepEqual(readdirSync(cacheDir), ['wx-reality.json'], '除 compiled 写 wx-reality.json 外不得新建第二存储/状态');
    const record = readJson(join(cacheDir, 'wx-reality.json'));
    assert.equal(record.version, 'wx-reality/1');
    assert.equal(record.source, '现实');
    assert.equal(record.weather, '晴');
    assert.equal(record.code, 0);
    assert.equal(record.temperatureC, 20);
    assert.equal(record.observedAt, t1);
    assert.equal(record.location.city, '测试城');
    assert.equal(readFileSync(join(runtimeDir, 'snapshot.json'), 'utf8'), snapshotBefore, 'weather-sync 不改 snapshot');
    assert.equal(readSnapshotWorldSync(runtimeDir), true);
  } finally {
    t.cleanup();
  }
});

test('weather-sync 失败（fake fetch 不可用）：返回结构化 gap 不抛；不冒充现实城市/天气', async () => {
  const t = tempRoot('xinyun-wx-sync-fail-');
  try {
    const runtimeDir = join(t.dir, 'app', 'runtime');
    writeSnapshot(runtimeDir, { sync: true });
    const { calls, fetchText } = makeFakeFetch({ failGeo: true });
    let result;
    await assert.doesNotReject(async () => {
      result = await syncWeatherReality({
        runtimeDir,
        dataDir: realDataDir,
        nowSeconds: t1,
        fetchText,
        timeoutMs: 200,
        endpointGeo: ENDPOINT_GEO,
        endpointWx: ENDPOINT_WX,
      });
    });
    assert.equal(result.ok, false);
    assert.equal(typeof result.gap, 'string');
    assert.match(result.gap, /现实同步|定位失败|推算/u);
    assert.equal(result.source, '推算');
    assert.equal(result.city, null);
    assert.equal(result.weather, null);
    assert.equal(result.temperatureC, null);
    assert.equal(calls.wx, 0, '定位失败不抓天气（compiled 回退）');
    const recordFile = join(runtimeDir, 'cache', 'wx-reality.json');
    assert.equal(existsSync(recordFile), true, 'compiled store 落推算记录（source=推算，不是现实）');
    const record = readJson(recordFile);
    assert.equal(record.source, '推算');
    assert.equal(record.location, null);
    assert.match(record.reason, /定位失败|推算/u);
  } finally {
    t.cleanup();
  }
});

test('weather-sync TTL：compiled TTL 未到再次调用不发网络；天气 TTL 到而定位未到只重抓天气', async () => {
  const t = tempRoot('xinyun-wx-sync-ttl-');
  try {
    const runtimeDir = join(t.dir, 'app', 'runtime');
    writeSnapshot(runtimeDir, { sync: true });
    const { calls, fetchText } = makeFakeFetch();
    const base = { runtimeDir, dataDir: realDataDir, fetchText, timeoutMs: 200, endpointGeo: ENDPOINT_GEO, endpointWx: ENDPOINT_WX };

    const first = await syncWeatherReality({ ...base, nowSeconds: t1 });
    assert.equal(first.ok, true);
    assert.equal(first.refreshed, true);
    assert.deepEqual([calls.geo, calls.wx], [1, 1]);

    const skip = await syncWeatherReality({ ...base, nowSeconds: t1 + 60 });
    assert.equal(skip.ok, true, JSON.stringify(skip));
    assert.equal(skip.refreshed, false);
    assert.match(skip.skipped ?? '', /TTL 未到/u);
    assert.equal(skip.weather, '晴');
    assert.equal(skip.city, '测试城');
    assert.deepEqual([calls.geo, calls.wx], [1, 1], 'TTL 未到零请求');

    const afterWeatherTtl = await syncWeatherReality({ ...base, nowSeconds: t1 + 901 });
    assert.equal(afterWeatherTtl.ok, true, JSON.stringify(afterWeatherTtl));
    assert.equal(afterWeatherTtl.refreshed, true);
    assert.equal(afterWeatherTtl.weather, '晴');
    assert.deepEqual([calls.geo, calls.wx], [1, 2], '天气 TTL 到、定位 TTL 未到：只重抓天气');
  } finally {
    t.cleanup();
  }
});

test('weather-sync 写入后 world-line 读取：sync=true 出城市与天气并写 world.section；sync=false 手动路径不回归', async () => {
  const t = tempRoot('xinyun-wx-sync-worldline-');
  try {
    const runtimeDir = join(t.dir, 'app', 'runtime');
    writeSnapshot(runtimeDir, { sync: true });
    const { fetchText } = makeFakeFetch({ city: '测试城', code: 0 });
    const result = await syncWeatherReality({
      runtimeDir,
      dataDir: realDataDir,
      nowSeconds: t1,
      fetchText,
      timeoutMs: 200,
      endpointGeo: ENDPOINT_GEO,
      endpointWx: ENDPOINT_WX,
    });
    assert.equal(result.ok, true, JSON.stringify(result));

    const reading = refreshWorldLine({ runtimeDir, dataDir: realDataDir, nowSeconds: t1 });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.sync, true);
    assert.equal(reading.weatherSource, 'reality');
    assert.equal(reading.weather, '晴');
    assert.equal(reading.city, '测试城');
    assert.match(reading.section, /用户的位置：测试城/u);
    assert.match(reading.section, /用户的天气：晴/u);
    const snapshot = readJson(join(runtimeDir, 'snapshot.json'));
    assert.equal(snapshot.world.section, reading.section);
    assert.equal(snapshot.world.weatherSource, 'reality');
    assert.equal(snapshot.world.seed, 'weather-sync-seed');
    assert.equal(snapshot.world.seedSource, 'user-entered');

    // 手动路径（world.sync=false）：即使盘上有现实记录也不报城市/不用现实天气
    const manualDir = join(t.dir, 'manual', 'app', 'runtime');
    writeSnapshot(manualDir, { sync: false }, t1);
    mkdirSync(join(manualDir, 'cache'), { recursive: true });
    copyFileSync(join(runtimeDir, 'cache', 'wx-reality.json'), join(manualDir, 'cache', 'wx-reality.json'));
    const manual = refreshWorldLine({ runtimeDir: manualDir, dataDir: realDataDir, nowSeconds: t1 });
    assert.equal(manual.ok, true, JSON.stringify(manual));
    assert.equal(manual.sync, false);
    assert.equal(manual.weatherSource, 'markov');
    assert.equal(manual.city, null);
    assert.equal(manual.section.includes('测试城'), false);
  } finally {
    t.cleanup();
  }
});

function makeTempDataDir(root) {
  const dir = join(root, 'data');
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(realDataDir, 'wx-refresh.json'), join(dir, 'wx-refresh.json'));
  copyFileSync(join(realDataDir, 'weather-markov.json'), join(dir, 'weather-markov.json'));
  writeJson(join(dir, 'refresh-config.json'), {
    schema: 'refresh-config/1',
    dayCut: { offsetHours: 0, splitHour: 0 },
  });
  writeJson(join(dir, 'calendar-config.json'), {
    schema: 'calendar-config/v1',
    weekStartDay: 1,
    birthdays: [],
    festivals: [],
  });
  return dir;
}

test('后台唯一脉冲：对 world.sync=true 档案按 compiled TTL 刷新现实同步并出城市/天气（fake fetch），不新增 timer', async () => {
  const t = tempRoot('xinyun-wx-sync-bg-');
  try {
    const dataDir = makeTempDataDir(t.dir);
    const store = makeStore(t.archivesRoot);
    const archive = store.create({ id: 'bg-wx', name: '小云' });
    const runtimeDir = store.runtimeDirOf(archive.archiveId);
    const paths = xinyunPaths(runtimeDir);
    writeSnapshot(runtimeDir, { sync: true }, t1);

    const { calls, fetchText } = makeFakeFetch({ city: '测试城', code: 0 });
    const service = createBackgroundService({
      store,
      dataDir,
      clock: () => t1,
      weatherSync: { fetchText, timeoutMs: 200, endpointGeo: ENDPOINT_GEO, endpointWx: ENDPOINT_WX },
    });
    try {
      const first = await service.tickArchive(archive.archiveId, { now: t1 });
      assert.equal(first.ok, true, JSON.stringify(first));
      assert.equal(first.weatherSync?.ok, true, JSON.stringify(first.weatherSync));
      assert.equal(first.weatherSync.city, '测试城');
      assert.equal(first.weatherSync.weather, '晴');
      assert.equal(first.weatherSyncError, null);
      assert.equal(first.worldLine?.ok, true, JSON.stringify(first.worldLine));
      assert.equal(first.worldLine.city, '测试城');
      assert.equal(first.worldLine.weather, '晴');
      assert.equal(first.worldLine.weatherSource, 'reality');
      assert.match(first.worldLine.section, /用户的位置：测试城/u);
      assert.deepEqual([calls.geo, calls.wx], [1, 1]);
      assert.equal(existsSync(join(runtimeDir, 'cache', 'wx-reality.json')), true);
      const snapshot = readJson(paths.snapshotPath);
      assert.equal(snapshot.world.section, first.worldLine.section);
      assert.match(snapshot.world.section, /用户的位置：测试城/u);
      assert.equal(snapshot.world.sync, true);
      assert.equal(snapshot.world.seed, 'weather-sync-seed');

      // 同 TTL 内再 tick：不重复抓网络；诊断可见天气同步读数
      const second = await service.tickArchive(archive.archiveId, { now: t1 + 60 });
      assert.equal(second.ok, true, JSON.stringify(second));
      assert.equal(second.weatherSync?.refreshed, false);
      assert.equal(second.weatherSync?.ok, true);
      assert.deepEqual([calls.geo, calls.wx], [1, 1], 'TTL 未到后台 tick 不打网络');
      const entry = service.diagnostics().archives.find((item) => item.archiveId === archive.archiveId);
      assert.equal(entry.weatherSync?.ok, true);
      assert.equal(entry.weatherSyncError, null);

      // 过天气 TTL：只重抓天气（A）
      const third = await service.tickArchive(archive.archiveId, { now: t1 + 901 });
      assert.equal(third.ok, true, JSON.stringify(third));
      assert.equal(third.weatherSync?.refreshed, true);
      assert.deepEqual([calls.geo, calls.wx], [1, 2]);
    } finally {
      service.dispose();
    }

    // 唯一脉冲仍只有一个 setInterval（不新增 timer）
    const timers = {
      intervals: [],
      setInterval(fn, ms) { const handle = { fn, ms, unref() {} }; timers.intervals.push(handle); return handle; },
      clearInterval() {},
      setImmediate(fn) { return { fn, unref() {} }; },
      clearImmediate() {},
    };
    const timerService = createBackgroundService({ store, dataDir, clock: () => t1, timers });
    try {
      const started = timerService.start({ runStartup: false });
      assert.equal(started.started, true);
      assert.equal(timers.intervals.length, 1, '现实同步不得新增定时器：唯一脉冲只有一个 setInterval');
    } finally {
      timerService.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('后台唯一脉冲：world.sync=true 现实同步失败只回 gap/诊断，不抛断 tick；sync=false 档案零外网', async () => {
  const t = tempRoot('xinyun-wx-sync-bg-fail-');
  try {
    const dataDir = makeTempDataDir(t.dir);
    const store = makeStore(t.archivesRoot);
    const bad = store.create({ id: 'bg-wx-fail', name: '离线云' });
    writeSnapshot(store.runtimeDirOf(bad.archiveId), { sync: true }, t1);
    const manual = store.create({ id: 'bg-wx-manual', name: '手动云' });
    writeSnapshot(store.runtimeDirOf(manual.archiveId), { sync: false }, t1);

    const calls = { geo: 0, wx: 0 };
    const failingFetch = async () => { calls.geo += 1; throw new Error('network down'); };
    const service = createBackgroundService({
      store,
      dataDir,
      clock: () => t1,
      weatherSync: { fetchText: failingFetch, timeoutMs: 200, endpointGeo: ENDPOINT_GEO, endpointWx: ENDPOINT_WX },
    });
    try {
      const result = await service.tickArchive(bad.archiveId, { now: t1 });
      assert.equal(result.ok, true, '现实同步失败不得拖垮 tick');
      assert.equal(result.weatherSync?.ok, false);
      assert.match(result.weatherSync?.gap ?? '', /现实同步|定位失败|推算/u);
      assert.equal(result.weatherSyncError?.code, 'WEATHER_SYNC_UNAVAILABLE');
      assert.equal(typeof result.weatherSyncError?.message, 'string');
      assert.equal(calls.geo, 1);
      const entry = service.diagnostics().archives.find((item) => item.archiveId === bad.archiveId);
      assert.equal(entry.weatherSync?.ok, false);
      assert.equal(entry.weatherSyncError?.code, 'WEATHER_SYNC_UNAVAILABLE');

      const manualResult = await service.tickArchive(manual.archiveId, { now: t1 });
      assert.equal(manualResult.ok, true, JSON.stringify(manualResult));
      assert.equal(manualResult.weatherSync, null, 'world.sync=false 不刷新现实同步');
      assert.equal(manualResult.weatherSyncError, null);
      assert.equal(calls.geo, 1, '手动世界档案零外网请求');
      assert.equal(manualResult.worldLine?.weatherSource !== 'reality', true);
      assert.equal(manualResult.worldLine?.city, null);
      assert.equal(existsSync(join(store.runtimeDirOf(manual.archiveId), 'cache', 'wx-reality.json')), false);
    } finally {
      service.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('weather-sync 入参校验：缺显式 runtimeDir/dataDir/nowSeconds 返回结构化 gap 不抛、不读 cwd', async () => {
  const missing = await syncWeatherReality({ dataDir: realDataDir, nowSeconds: t1 });
  assert.equal(missing.ok, false);
  assert.match(missing.gap, /runtimeDir/u);
  const noClock = await syncWeatherReality({ runtimeDir: join('_tmp', 'nope'), dataDir: realDataDir });
  assert.equal(noClock.ok, false);
  assert.match(noClock.gap, /nowSeconds/u);
  const badTimeout = await syncWeatherReality({ runtimeDir: join('_tmp', 'nope'), dataDir: realDataDir, nowSeconds: t1, timeoutMs: 0 });
  assert.equal(badTimeout.ok, false);
  assert.match(badTimeout.gap, /timeoutMs/u);
});
