import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { xinyunPaths } from '../lib/archive-store.js';
import {
  BackgroundService,
  createBackgroundService,
  loadBackgroundConfig,
  SCHEDULER_STATE_SCHEMA,
} from '../lib/background-service.js';
import { createArchiveAdminHttp } from '../lib/archive-admin-http.js';
import { tempRoot, makeStore, makeIo, dataDir as realDataDir, readJson } from './_fixtures.mjs';

const sec = (y, m, d, h = 10) => Date.UTC(y, m - 1, d, h, 0, 0) / 1000;

function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function makeDataDir(root, config = {}) {
  const dir = join(root, 'data');
  mkdirSync(dir, { recursive: true });
  if (config.refresh !== null) {
    writeJson(join(dir, 'refresh-config.json'), config.refresh ?? {
      schema: 'refresh-config/1',
      dayCut: { offsetHours: 0, splitHour: 0 },
    });
  }
  if (config.calendar !== null) {
    writeJson(join(dir, 'calendar-config.json'), config.calendar ?? {
      schema: 'calendar-config/v1',
      weekStartDay: 1,
      birthdays: [{ name: '小云', month: 1, day: 1 }],
      festivals: [{ name: '元旦', month: 1, day: 1 }],
    });
  }
  if (config.proactive !== null && config.proactive !== undefined) {
    writeJson(join(dir, 'proactive-config.json'), config.proactive);
  }
  if (Array.isArray(config.debts)) {
    writeJson(join(dir, 'debts.json'), config.debts);
  }
  return dir;
}

function setupService(options = {}) {
  const t = tempRoot(options.prefix ?? 'xinyun-bg-');
  const state = {
    now: options.now ?? sec(2026, 12, 31),
  };
  const clock = options.clock ?? (() => state.now);
  const store = makeStore(t.archivesRoot, { clock, ...(options.storeOptions ?? {}) });
  const archive = store.create({ id: options.archiveId ?? 'bg-a', name: '小云' });
  const paths = xinyunPaths(archive.runtimeDir);
  const data = options.dataDir ?? makeDataDir(t.dir, options.dataConfig ?? {});
  const service = createBackgroundService({
    store,
    dataDir: data,
    clock,
    ...(options.serviceOptions ?? {}),
  });
  return { t, state, clock, store, archive, paths, data, service };
}

test('后台调度：首拍不补历史；跨日/周/月/生日/年节/欠费入 outbox 且同一 now 重复 tick 幂等', async () => {
  const ctx = setupService({
    dataConfig: {
      debts: [{ id: 'd1', dueAt: sec(2026, 12, 31, 9) }],
    },
  });
  const { t, state, store, archive, paths, service } = ctx;
  try {
    const t0 = sec(2026, 12, 31, 10);
    state.now = t0;
    const first = await service.tickArchive(archive.archiveId, { now: t0 });
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(existsSync(paths.schedulerStatePath), true);
    let persisted = readJson(paths.schedulerStatePath);
    assert.equal(persisted.schema, SCHEDULER_STATE_SCHEMA);
    assert.equal(persisted.lastTimerAt, t0);
    assert.equal(persisted.lastTickAt, t0);
    assert.deepEqual(persisted.outbox.map((job) => job.idempotencyKey), ['debt:d1']);
    assert.equal(Object.keys(persisted.fired).length, 1);
    assert.equal(persisted.fired['debt:d1'], t0);
    // 首拍 lastTimerAt=null 不补历史日切/周/月；只查当日生日/年节与到期欠账
    assert.equal('diary:2026-12-31' in persisted.fired, false);

    // 跨 5 天（跨周/跨月/生日/年节）
    const t1 = sec(2027, 1, 5, 10);
    state.now = t1;
    const second = await service.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(second.ok, true, JSON.stringify(second));
    persisted = readJson(paths.schedulerStatePath);
    const keys = persisted.outbox.map((job) => job.idempotencyKey).sort();
    const expectedNew = [
      'settle:2027-01', 'birthday:小云:2027', 'festival:元旦:2027',
    ].sort();
    assert.deepEqual(keys, ['debt:d1', ...expectedNew].sort());
    assert.equal(persisted.outbox.some((job) => job.kind === 'compress'), false, '旧压缩不再排进 outbox');
    assert.equal('compress:2027-01-04' in persisted.fired, true, '调度幂等键仍记录，避免每次 tick 重算');
    assert.equal(persisted.lastTimerAt, t1);
    assert.equal(persisted.lastTickAt, t1);
    // 全部只入队 pending：不执行、不标 done、不写假 receipt/lastError
    for (const job of persisted.outbox) {
      assert.equal(job.status, 'pending');
      assert.equal(job.attempts, 0);
      assert.equal(job.lastError, null);
      assert.equal('receipt' in job, false);
      assert.equal(typeof job.id, 'string');
      assert.equal(typeof job.kind, 'string');
      assert.equal(typeof job.dueAt, 'number');
      assert.equal(typeof job.cause, 'string');
      assert.equal(typeof job.createdAt, 'number');
      assert.equal(typeof job.updatedAt, 'number');
      assert.equal(typeof job.payload, 'object');
    }
    // 按 dueAt 升序（同刻按键字典序）
    for (let i = 1; i < persisted.outbox.length; i += 1) {
      const prev = persisted.outbox[i - 1];
      const cur = persisted.outbox[i];
      assert.ok(prev.dueAt < cur.dueAt || (prev.dueAt === cur.dueAt && prev.idempotencyKey <= cur.idempotencyKey));
    }

    // 同一 now 再 tick：无新作业、outbox 不重复、状态幂等
    const before = readFileSync(paths.schedulerStatePath, 'utf8');
    const again = await service.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(again.ok, true);
    assert.equal(again.addedJobs, 0);
    assert.equal(readFileSync(paths.schedulerStatePath, 'utf8'), before);

    // 重启（新服务/新对象）读取持久状态续跑：同一 now 不重复
    const restarted = createBackgroundService({ store, dataDir: ctx.data, clock: ctx.clock });
    const restartSame = await restarted.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(restartSame.ok, true);
    assert.equal(restartSame.addedJobs, 0);
    persisted = readJson(paths.schedulerStatePath);
    assert.equal(persisted.outbox.length, 4);

    // 次日：不排自动日切日记（日记由她自己管理），diary fired 仍记但无 outbox 作业
    const t2 = sec(2027, 1, 6, 10);
    state.now = t2;
    const nextDay = await restarted.tickArchive(archive.archiveId, { now: t2 });
    assert.equal(nextDay.ok, true);
    assert.deepEqual(nextDay.addedKeys, []);
    persisted = readJson(paths.schedulerStatePath);
    assert.equal(persisted.outbox.length, 4);
    assert.equal(persisted.lastTimerAt, t2);

    // 同一 idempotencyKey 去重：即使 fired 丢失，也不会重新排 diary outbox
    delete persisted.fired['diary:2027-01-06'];
    persisted.lastTimerAt = t1;
    writeJson(paths.schedulerStatePath, persisted);
    const dedup = await restarted.tickArchive(archive.archiveId, { now: t2 });
    assert.equal(dedup.ok, true);
    assert.equal(dedup.addedJobs, 0);
    const afterDedup = readJson(paths.schedulerStatePath);
    assert.equal(afterDedup.outbox.length, 4);
    assert.equal(afterDedup.fired['diary:2027-01-06'], t2);

    // 时间倒流：不反向补跑、锚点不回退、有可见读数
    const past = sec(2026, 12, 30, 10);
    state.now = past;
    const backward = await restarted.tickArchive(archive.archiveId, { now: past });
    assert.equal(backward.ok, true);
    assert.equal(backward.clockBackward, true);
    assert.equal(backward.addedJobs, 0);
    const afterBackward = readJson(paths.schedulerStatePath);
    assert.equal(afterBackward.lastTimerAt, t2);
    assert.equal(afterBackward.outbox.length, 4);

    // 诊断：pending 数/lastTick/最近错误/heartbeat 状态/配置来源
    const diag = restarted.diagnostics();
    assert.equal(diag.config.ok, true);
    assert.equal(diag.jobRunnerConfigured, false);
    assert.match(diag.jobExecutionGap, /pending/u);
    const entry = diag.archives.find((item) => item.archiveId === archive.archiveId);
    assert.equal(entry.outboxPending, 4);
    assert.equal(entry.outboxTotal, 4);
    assert.equal(entry.firedCount, 11);
    assert.equal(entry.lastTimerAt, t2);
    assert.equal(entry.lastTickAt, past);
    assert.equal(entry.heartbeat, null);
    assert.equal(entry.heartbeatStatus.called, false);
    assert.equal(entry.stateError, null);
    assert.equal(typeof diag.config.sources.dayCut, 'string');

    // 默认未注入 jobRunner：不消费、不假完成
    const skippedDrain = await restarted.runPendingJobs(archive.archiveId, { now: t2 });
    assert.equal(skippedDrain.skipped, 'no-jobRunner');
    assert.equal(readJson(paths.schedulerStatePath).outbox.every((job) => job.status === 'pending'), true);
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('后台调度：缺 config 不发明 dayCut/weekStartDay，错误/来源可见且不写状态', async () => {
  const ctx = setupService({ dataConfig: { refresh: null, calendar: null, proactive: null } });
  const { t, archive, paths, service, data } = ctx;
  try {
    const result = await service.tickArchive(archive.archiveId, { now: sec(2026, 12, 31) });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'BACKGROUND_CONFIG_INVALID');
    assert.equal(existsSync(paths.schedulerStatePath), false, '缺 config 不得写状态或发明默认值');
    const config = loadBackgroundConfig(data);
    assert.equal(config.ok, false);
    assert.equal(config.cut, null);
    assert.equal(config.weekStartDay, null);
    assert.equal(config.errors.some((line) => line.includes('refresh-config.json')), true);
    assert.equal(config.errors.some((line) => line.includes('calendar-config.json')), true);
    const diag = service.diagnostics();
    assert.equal(diag.config.ok, false);
    assert.equal(diag.config.cut, null);
    assert.equal(diag.config.weekStartDay, null);
    assert.equal(diag.config.sources.dayCut.includes('missing'), true);
    assert.equal(diag.config.sources.weekStartDay.includes('missing'), true);
    const entry = diag.archives.find((item) => item.archiveId === archive.archiveId);
    assert.equal(entry.stateExists, false);
    assert.equal(entry.lastError?.code, 'BACKGROUND_CONFIG_INVALID');
    assert.match(entry.lastError.message, /refresh-config\.json/u);
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('后台调度：只有 refresh 缺 calendar 仍报错（不发明 weekStartDay）', async () => {
  const ctx = setupService({ dataConfig: { calendar: null, proactive: null } });
  const { t, archive, paths, service, data } = ctx;
  try {
    const result = await service.tickArchive(archive.archiveId, { now: sec(2026, 12, 31) });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'BACKGROUND_CONFIG_INVALID');
    assert.equal(result.configErrors.some((line) => line.includes('calendar-config.json')), true);
    assert.equal(existsSync(paths.schedulerStatePath), false);
    const config = loadBackgroundConfig(data);
    assert.equal(config.cut.offsetHours, 0);
    assert.equal(config.weekStartDay, null);
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('后台调度：坏状态文件 fail-visible 不静默重置（坏 JSON / 未知 schema 均不改写）', async () => {
  const ctx = setupService();
  const { t, archive, paths, service } = ctx;
  try {
    writeFileSync(paths.schedulerStatePath, '{broken json', 'utf8');
    const badJson = await service.tickArchive(archive.archiveId, { now: sec(2026, 12, 31) });
    assert.equal(badJson.ok, false);
    assert.equal(badJson.error.code, 'FILE_CORRUPT');
    assert.equal(readFileSync(paths.schedulerStatePath, 'utf8'), '{broken json');
    let diag = service.diagnostics();
    let entry = diag.archives.find((item) => item.archiveId === archive.archiveId);
    assert.equal(entry.stateError.code, 'FILE_CORRUPT');
    assert.equal(entry.lastError.code, 'FILE_CORRUPT');

    const wrongSchema = `${JSON.stringify({ schema: 'unknown/v9', lastTimerAt: null }, null, 2)}\n`;
    writeFileSync(paths.schedulerStatePath, wrongSchema, 'utf8');
    const badSchema = await service.tickArchive(archive.archiveId, { now: sec(2026, 12, 31) });
    assert.equal(badSchema.ok, false);
    assert.equal(badSchema.error.code, 'UNSUPPORTED_SCHEMA_VERSION');
    assert.equal(readFileSync(paths.schedulerStatePath, 'utf8'), wrongSchema);
    diag = service.diagnostics();
    entry = diag.archives.find((item) => item.archiveId === archive.archiveId);
    assert.equal(entry.stateError.code, 'UNSUPPORTED_SCHEMA_VERSION');
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('后台调度：真实 dataDir 读取 dayCut/weekStartDay；heartbeat 按 enabled=false 不调用且记录原因', async () => {
  const ctx = setupService({ dataDir: realDataDir });
  const { t, archive, paths, service, store } = ctx;
  try {
    const config = loadBackgroundConfig(realDataDir);
    assert.equal(config.ok, true);
    assert.deepEqual(config.cut, { offsetHours: 8, splitHour: 4 });
    assert.equal(config.weekStartDay, 1);
    assert.equal(config.sources.dayCut, 'refresh-config.json#dayCut');
    assert.equal(config.sources.weekStartDay, 'calendar-config.json#weekStartDay');
    assert.equal(config.sources.birthdays.includes('empty'), true);
    assert.equal(config.sources.festivals.includes('empty'), true);
    assert.equal(config.sources.debts.includes('empty'), true);
    assert.equal(config.heartbeat.enabled, false);
    assert.match(config.heartbeat.reason, /enabled=false/u);
    assert.equal(config.gaps.some((line) => line.includes('心跳未启用')), true);
    assert.equal(config.gaps.some((line) => line.includes('calendar.birthdays')), true);

    const now = sec(2026, 12, 17, 12);
    const result = await service.tickArchive(archive.archiveId, { now });
    assert.equal(result.ok, true, JSON.stringify(result));
    const state = readJson(paths.schedulerStatePath);
    assert.equal(state.lastTimerAt, now);
    assert.equal(state.lastBeatAt, null);
    assert.equal(state.heartbeat, null, '未启用 heartbeat 不得假造 heartbeat 状态');
    assert.equal(state.lastHeartbeatStatus.called, false);
    assert.match(state.lastHeartbeatStatus.reason, /心跳未启用/u);
    assert.equal(state.outbox.length, 0);
    const entry = service.diagnostics().archives.find((item) => item.archiveId === archive.archiveId);
    assert.equal(entry.heartbeat, null);
    assert.equal(entry.heartbeatStatus.called, false);
    assert.equal(entry.outboxPending, 0);
    assert.equal(entry.lastTimerAt, now);
    assert.equal(entry.lastTickAt, now);

    // 纯函数 HTTP 路由：GET /xinyun/admin/background 只读诊断
    const fakeAdmin = { listArchives: async () => [] };
    const http = createArchiveAdminHttp(fakeAdmin, { background: () => service.diagnostics() });
    const res = await http.dispatch({ method: 'GET', path: '/xinyun/background' });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.config.ok, true);
    assert.equal(res.body.archives.some((item) => item.archiveId === archive.archiveId), true);
    const noProvider = createArchiveAdminHttp(fakeAdmin);
    const empty = await noProvider.dispatch({ method: 'GET', path: '/xinyun/background' });
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body, { ok: true, configured: false, archives: [] });
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('后台调度：heartbeat enabled=true 但缺 arousal/rate 不调用；注入输入后 beat 幂等产出 settle outbox', async () => {
  const heartbeat = {
    bands: [{ name: '平静', arousalUpTo: 1, intervalMs: 60000 }],
    rateFallback: { threshold: null, intervalMs: 15000 },
    downgradeCooldownMs: 60000,
  };
  const proactive = { schema: 'proactive-config/1', enabled: true, heartbeat };
  const ctx = setupService({ dataConfig: { proactive } });
  const { t, state, store, archive, paths, service, data } = ctx;
  let withInput = null;
  try {
    const t0 = sec(2026, 12, 31, 10);
    state.now = t0;
    const noInput = await service.tickArchive(archive.archiveId, { now: t0 });
    assert.equal(noInput.ok, true);
    let persisted = readJson(paths.schedulerStatePath);
    assert.equal(persisted.heartbeat, null);
    assert.equal(persisted.lastBeatAt, null);
    assert.equal(persisted.lastHeartbeatStatus.called, false);
    assert.match(persisted.lastHeartbeatStatus.reason, /arousal\/rate/u);
    assert.equal(persisted.outbox.length, 0, '不因 heartbeat 缺输入造状态或作业');

    // 新档案 + 注入 heartbeatInput：首拍只定节律不出 beat 作业，次拍回填 2 拍
    const archive2 = store.create({ id: 'bg-heartbeat', name: '小雪' });
    const paths2 = xinyunPaths(archive2.runtimeDir);
    withInput = createBackgroundService({
      store,
      dataDir: data,
      clock: ctx.clock,
      heartbeatInput: () => ({ arousal: 0.1, rate: 0.1 }),
    });
    const first = await withInput.tickArchive(archive2.archiveId, { now: t0 });
    assert.equal(first.ok, true, JSON.stringify(first));
    persisted = readJson(paths2.schedulerStatePath);
    assert.equal(persisted.heartbeat.intervalMs, 60000);
    assert.equal(persisted.lastBeatAt, t0);
    assert.equal(persisted.lastHeartbeatStatus.called, true);
    assert.equal(persisted.outbox.length, 0);

    const t1 = t0 + 120;
    state.now = t1;
    const second = await withInput.tickArchive(archive2.archiveId, { now: t1 });
    assert.equal(second.ok, true, JSON.stringify(second));
    persisted = readJson(paths2.schedulerStatePath);
    assert.deepEqual(persisted.outbox.map((job) => job.kind), ['settle', 'settle']);
    assert.deepEqual(
      persisted.outbox.map((job) => job.idempotencyKey),
      [`beat:${t0 + 60}`, `beat:${t0 + 120}`],
    );
    assert.equal(persisted.outbox.every((job) => job.status === 'pending' && job.attempts === 0), true);
    const before = readFileSync(paths2.schedulerStatePath, 'utf8');
    const again = await withInput.tickArchive(archive2.archiveId, { now: t1 });
    assert.equal(again.addedJobs, 0);
    assert.equal(readFileSync(paths2.schedulerStatePath, 'utf8'), before);
  } finally {
    service.dispose();
    if (withInput !== null) withInput.dispose();
    t.cleanup();
  }
});

test('后台调度：定时器启动/启动补跑/卸载清理（unref + 可取消句柄）', async () => {
  const ctx = setupService({ serviceOptions: { tickIntervalMs: 1234 } });
  const { t, store, archive, paths, data, state } = ctx;
  const calls = { intervals: [], clearedIntervals: [], immediates: [], clearedImmediates: [] };
  const timers = {
    setInterval(fn, ms) {
      const handle = { fn, ms, unrefed: false, unref() { this.unrefed = true; } };
      calls.intervals.push(handle);
      return handle;
    },
    clearInterval(handle) { calls.clearedIntervals.push(handle); },
    setImmediate(fn) {
      const handle = { fn, unrefed: false, unref() { this.unrefed = true; } };
      calls.immediates.push(handle);
      return handle;
    },
    clearImmediate(handle) { calls.clearedImmediates.push(handle); },
  };
  const service = createBackgroundService({ store, dataDir: data, clock: ctx.clock, tickIntervalMs: 1234, timers });
  try {
    const started = service.start();
    assert.equal(started.started, true);
    assert.equal(calls.intervals.length, 1);
    assert.equal(calls.intervals[0].ms, 1234);
    assert.equal(calls.intervals[0].unrefed, true, '定时器必须 unref');
    assert.equal(calls.immediates.length, 1);
    assert.equal(calls.immediates[0].unrefed, true, '启动补跑句柄必须 unref');

    // 启动补跑异步 tick 已有档案（不阻塞 apply）
    calls.immediates[0].fn();
    const t0 = sec(2026, 12, 31, 10);
    state.now = t0;
    for (let i = 0; i < 200 && !existsSync(paths.schedulerStatePath); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(existsSync(paths.schedulerStatePath), true);
    assert.equal(readJson(paths.schedulerStatePath).lastTimerAt, t0);

    // 卸载清理：清掉 interval/startup 句柄；释放后定时回调不再 tick
    service.dispose();
    assert.equal(calls.clearedIntervals.includes(calls.intervals[0]), true);
    assert.equal(service.diagnostics().timer.active, false);
    const beforeText = readFileSync(paths.schedulerStatePath, 'utf8');
    state.now = sec(2027, 1, 1, 10);
    calls.intervals[0].fn();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(readFileSync(paths.schedulerStatePath, 'utf8'), beforeText, 'dispose 后定时回调不得再写状态');

    // 尚未触发启动补跑就卸载：必须 clearImmediate
    const calls2 = { intervals: [], clearedIntervals: [], immediates: [], clearedImmediates: [] };
    const timers2 = {
      setInterval(fn, ms) { const handle = { fn, ms, unref() {} }; calls2.intervals.push(handle); return handle; },
      clearInterval(handle) { calls2.clearedIntervals.push(handle); },
      setImmediate(fn) { const handle = { fn, unref() {} }; calls2.immediates.push(handle); return handle; },
      clearImmediate(handle) { calls2.clearedImmediates.push(handle); },
    };
    const service2 = createBackgroundService({ store, dataDir: data, clock: ctx.clock, timers: timers2 });
    service2.start();
    assert.equal(calls2.immediates.length, 1);
    service2.dispose();
    assert.equal(calls2.clearedIntervals.length, 1);
    assert.equal(calls2.clearedImmediates.includes(calls2.immediates[0]), true);
    assert.equal(archive.archiveId, 'bg-a');
  } finally {
    ctx.service.dispose();
    service.dispose();
    t.cleanup();
  }
});

test('后台调度：单飞去重 + 档案锁串行化（锁被占报 ARCHIVE_BUSY 不崩，释放后可续跑）', async () => {
  const ctx = setupService({
    dataConfig: { debts: [{ id: 'd1', dueAt: sec(2026, 12, 31, 9) }] },
  });
  const { t, store, archive, paths, service } = ctx;
  try {
    const now = sec(2026, 12, 31, 10);
    const lock = store.acquireArchiveLock(archive.archiveId, { ownerSessionId: 'test-holder' });
    const busy = await service.tickArchive(archive.archiveId, { now });
    assert.equal(busy.ok, false);
    assert.equal(busy.error.code, 'ARCHIVE_BUSY');
    assert.equal(existsSync(paths.schedulerStatePath), false);
    lock.release();

    const [a, b] = await Promise.all([
      service.tickArchive(archive.archiveId, { now }),
      service.tickArchive(archive.archiveId, { now }),
    ]);
    assert.equal(a, b, '同档案并发 tick 走同一 inflight Promise');
    assert.equal(a.ok, true);
    const persisted = readJson(paths.schedulerStatePath);
    assert.equal(persisted.outbox.length, 1);
    assert.equal(persisted.outbox[0].idempotencyKey, 'debt:d1');
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('后台调度：保存失败原子回退（旧状态不动、无 .tmp 残留），下次可恢复', async () => {
  const ioBox = makeIo();
  const ctx = setupService({
    storeOptions: { io: ioBox.io },
    dataConfig: {
      calendar: { schema: 'calendar-config/v1', weekStartDay: 1, birthdays: [], festivals: [] },
      debts: [{ id: 'd1', dueAt: sec(2026, 12, 30, 9) }],
    },
  });
  const { t, state, archive, paths, service } = ctx;
  try {
    const t0 = sec(2026, 12, 30, 10);
    state.now = t0;
    const first = await service.tickArchive(archive.archiveId, { now: t0 });
    assert.equal(first.ok, true, JSON.stringify(first));
    const oldText = readFileSync(paths.schedulerStatePath, 'utf8');

    const t1 = sec(2026, 12, 31, 10);
    state.now = t1;
    const persistedBefore = readJson(paths.schedulerStatePath);
    persistedBefore.lastTimerAt = t0;
    writeJson(paths.schedulerStatePath, persistedBefore);
    const oldText2 = readFileSync(paths.schedulerStatePath, 'utf8');
    ioBox.failOnceEnding('scheduler-state.json.tmp');
    const failed = await service.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(failed.ok, false);
    assert.equal(failed.error.code, 'ARCHIVE_WRITE_FAILED');
    assert.equal(readFileSync(paths.schedulerStatePath, 'utf8'), oldText2, '原子写失败不得破坏旧状态');
    assert.equal(existsSync(`${paths.schedulerStatePath}.tmp`), false, '不留 .tmp 残留');
    const diagEntry = service.diagnostics().archives.find((item) => item.archiveId === archive.archiveId);
    assert.equal(diagEntry.lastError.code, 'ARCHIVE_WRITE_FAILED');
    assert.notEqual(oldText, '');

    ioBox.clearFail();
    const recovered = await service.tickArchive(archive.archiveId, { now: t1 });
    assert.equal(recovered.ok, true, JSON.stringify(recovered));
    assert.deepEqual(recovered.addedKeys, [], '日记不自动排作业');
    assert.equal(readJson(paths.schedulerStatePath).lastTimerAt, t1);
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('后台调度：可注入 jobRunner 接口（成功写 receipt/done；失败保留 pending 且每拍最多一次不阻塞）', async () => {
  const ctx = setupService({
    dataConfig: { debts: [{ id: 'd1', dueAt: sec(2026, 12, 31, 9) }] },
    serviceOptions: { jobRunner: async (job) => ({ receipt: { handled: job.idempotencyKey } }) },
  });
  const { t, state, store, archive, paths, service, data } = ctx;
  const failing = [];
  try {
    const t0 = sec(2026, 12, 31, 10);
    state.now = t0;
    const result = await service.tickArchive(archive.archiveId, { now: t0 });
    assert.equal(result.ok, true, JSON.stringify(result));
    let persisted = readJson(paths.schedulerStatePath);
    assert.equal(persisted.outbox.length, 1);
    assert.equal(persisted.outbox[0].status, 'done');
    assert.equal(persisted.outbox[0].attempts, 1);
    assert.deepEqual(persisted.outbox[0].receipt, { handled: 'debt:d1' });

    // 失败 runner：不标 done、记录 lastError/attempts，tick 不崩、单拍只跑一次
    const archive2 = store.create({ id: 'bg-fail-runner', name: '小雪' });
    const paths2 = xinyunPaths(archive2.runtimeDir);
    const serviceFail = createBackgroundService({
      store,
      dataDir: data,
      clock: ctx.clock,
      jobRunner: async (job) => {
        failing.push(job.idempotencyKey);
        throw new Error(`handler unavailable for ${job.kind}`);
      },
    });
    try {
      const r = await serviceFail.tickArchive(archive2.archiveId, { now: t0 });
      assert.equal(r.ok, true, JSON.stringify(r));
      persisted = readJson(paths2.schedulerStatePath);
      assert.equal(persisted.outbox.length, 1);
      assert.equal(persisted.outbox[0].status, 'pending');
      assert.equal(persisted.outbox[0].attempts, 1);
      assert.match(persisted.outbox[0].lastError, /handler unavailable/u);
      assert.equal('receipt' in persisted.outbox[0], false);
      assert.deepEqual(failing, ['debt:d1']);
      assert.equal(serviceFail.diagnostics().archives.find((item) => item.archiveId === archive2.archiveId).outboxPending, 1);
    } finally {
      serviceFail.dispose();
    }
  } finally {
    service.dispose();
    t.cleanup();
  }
});
