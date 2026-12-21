import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { apply } from '../index.js';
import { ArchiveStore, xinyunPaths } from '../lib/archive-store.js';
import { createBackgroundService, SCHEDULER_STATE_SCHEMA } from '../lib/background-service.js';
import { createBackgroundJobRunner } from '../lib/background-jobs.js';
import { tempRoot, makeStore, dataDir as realDataDir } from './_fixtures.mjs';

const sec = (y, m, d, h = 10) => Date.UTC(y, m - 1, d, h, 0, 0) / 1000;

function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function makeDataDir(root) {
  const dir = join(root, 'data');
  mkdirSync(dir, { recursive: true });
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
  for (const name of ['synonyms.json', 'word-class.json', 'evolution-params.json']) {
    copyFileSync(join(realDataDir, name), join(dir, name));
  }
  return dir;
}

function makeFakeLlmCtx(reply) {
  const calls = [];
  const ctx = {
    agentDefaultModel: { currentSelection: () => ({ provider: 'fake-p', model: 'fake-m' }) },
    get(name) {
      if (name === 'agentDefaultModel') return this.agentDefaultModel;
      if (name === 'llm') return this.llm;
      return null;
    },
    llm: {
      stream(options) {
        calls.push(options);
        const text = typeof reply === 'function' ? reply(options) : reply;
        return (async function* () {
          yield { type: 'text-delta', text };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    },
  };
  return { ctx, calls };
}

function setupArchive(prefix, { entries = null } = {}) {
  const t = tempRoot(prefix);
  const dataDir = makeDataDir(t.dir);
  const store = makeStore(t.archivesRoot);
  const archive = store.create({ id: 'bg-diary', name: '小云' });
  const paths = xinyunPaths(store.runtimeDirOf(archive.archiveId));
  // 自动日记写前备份需要世界种子（建档 confirm 会初始化 vault；测试夹具补最小断面）。
  writeJson(paths.snapshotPath, {
    schema: 'snapshot/1',
    at: 1797500000,
    turn: 0,
    world: { seed: 'bg-diary-test-seed', seedSource: 'given' },
    character: {},
  });
  if (entries !== null) {
    writeJson(paths.memoryPath, { schema: 'memory-library/v1', entries, atoms: [] });
  }
  return { t, dataDir, store, archive, paths, runtimeDir: store.runtimeDirOf(archive.archiveId) };
}

test('后台 outbox：compress/beat 未实现 handler ⇒ blocked（不假 done），记录 lastError/reason 且不再重试', async () => {
  const { t, dataDir, store, archive, paths } = setupArchive('xinyun-bg-unimplemented-');
  const now = sec(2027, 1, 1, 10);
  const jobs = [
    { kind: 'compress', key: 'compress:2026-12-28' },
    { kind: 'beat', key: 'beat:1790000000' },
  ].map(({ kind, key }, index) => ({
    id: `job:${key}`,
    kind,
    idempotencyKey: key,
    dueAt: now - 100 + index,
    cause: kind === 'settle' ? 'month-rollover' : 'week-rollover',
    status: 'pending',
    attempts: 0,
    createdAt: now - 100,
    updatedAt: now - 100,
    lastError: null,
    payload: {},
  }));
  writeJson(paths.schedulerStatePath, {
    schema: SCHEDULER_STATE_SCHEMA,
    lastTimerAt: now,
    lastBeatAt: null,
    lastTickAt: now,
    heartbeat: null,
    lastHeartbeatStatus: null,
    fired: {},
    outbox: jobs,
    updatedAt: now,
    lastError: null,
  });
  const service = createBackgroundService({
    store,
    dataDir,
    jobRunner: createBackgroundJobRunner({ ctx: null, dataDir }),
  });
  try {
    const drained = await service.runPendingJobs(archive.archiveId, { now });
    assert.equal(drained.ok, true);
    assert.equal(drained.processed, 2);
    assert.equal(drained.succeeded, 0);
    assert.equal(drained.blocked, 2);
    assert.equal(drained.pending, 0);
    const state = JSON.parse(readFileSync(paths.schedulerStatePath, 'utf8'));
    for (const job of state.outbox) {
      assert.equal(job.status, 'blocked');
      assert.equal(job.attempts, 1);
      assert.match(job.lastError, /未接入/u);
      assert.equal(job.receipt.blocked, true);
      assert.equal(job.receipt.reason, job.lastError);
    }
    // 再跑一轮：blocked 不再被消费
    const again = await service.runPendingJobs(archive.archiveId, { now: now + 10 });
    assert.equal(again.processed, 0);
    assert.equal(again.blocked, 0);
  } finally {
    service.dispose();
    t.cleanup();
  }
});

test('后台 settle：按真实 Δt 推进情绪并更新 snapshot.at，turn 不变；同刻重跑幂等 no-op', async () => {
  const { t, store, archive, paths } = setupArchive('xinyun-bg-settle-');
  const t0 = sec(2026, 12, 17, 10);
  const t1 = t0 + 3600;
  const emotion = {
    emo_joy: 0.8, emo_sadness: 0.8, emo_acceptance: 0.8, emo_disgust: 0.8, emo_fear: 0.8,
    emo_anger: 0.8, emo_surprise: 0.8, emo_relief: 0.8, emo_approach: 0.8, emo_distance: 0.8,
  };
  writeJson(paths.snapshotPath, {
    schema: 'snapshot/1',
    at: t0,
    turn: 2,
    classId: 'RRRRRRRL',
    character: {
      emotion,
      affection: { aff_intimacy: 0.5, aff_commitment: 0.5, aff_trust: 0.5, aff_attach_anx: 0.5, aff_attach_avo: 0.5 },
    },
    world: { seed: 'settle-test-seed', seedSource: 'given' },
  });
  const runner = createBackgroundJobRunner({ ctx: null, dataDir: realDataDir });
  const job = {
    kind: 'settle',
    idempotencyKey: 'settle:2026-12',
    dueAt: t1,
    cause: 'month-rollover',
  };
  const context = { archiveId: archive.archiveId, now: t1, store };
  try {
    const first = await runner(job, context);
    assert.equal(first.receipt.settled, true);
    assert.equal(first.receipt.turn, 2);
    const after = JSON.parse(readFileSync(paths.snapshotPath, 'utf8'));
    assert.equal(after.at, t1);
    assert.equal(after.turn, 2, 'settle 不得改 turn/历史');
    assert.equal(after.character.emotion.emo_joy < 0.8, true, 'settle 应按 Δt 回落情绪');
    const bytesAfter = readFileSync(paths.snapshotPath, 'utf8');
    const second = await runner(job, context);
    assert.equal(second.receipt.settled, false);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), bytesAfter, '同一时刻重跑必须 no-op 不写盘');
  } finally {
    t.cleanup();
  }
});

test('apply 接线与后台 drain：jobRunner 默认已配置，但 apply 返回前不同步执行 drain/作业', async () => {
  // 插件默认 jobRunner 已接入
  {
    const t = tempRoot('xinyun-bg-apply-default-');
    try {
      const handle = apply(undefined, { archivesRoot: t.archivesRoot, dataDir: realDataDir });
      try {
        const diag = handle.background.diagnostics();
        assert.equal(diag.jobRunnerConfigured, true);
        assert.equal(diag.jobExecutionGap, null);
      } finally {
        handle.dispose();
      }
    } finally {
      t.cleanup();
    }
  }

  // apply 不同步 drain：已有 due job 时 apply 返回当下未调用 jobRunner，随后异步启动补跑才调用
  {
    const t = tempRoot('xinyun-bg-apply-async-');
    const dataDir = makeDataDir(t.dir);
    const clockNow = () => Math.floor(Date.now() / 1000);
    try {
      const seedStore = new ArchiveStore({ archivesRoot: t.archivesRoot, clock: clockNow });
      const archive = seedStore.create({ id: 'apply-async', name: '小云' });
      const paths = xinyunPaths(seedStore.runtimeDirOf(archive.archiveId));
      const now = clockNow();
      writeJson(paths.schedulerStatePath, {
        schema: SCHEDULER_STATE_SCHEMA,
        lastTimerAt: now,
        lastBeatAt: null,
        lastTickAt: now,
        heartbeat: null,
        lastHeartbeatStatus: null,
        fired: {},
        outbox: [{
          id: 'job:debt:async',
          kind: 'debt-test',
          idempotencyKey: 'debt:async',
          dueAt: now - 5,
          cause: 'debt-due',
          status: 'pending',
          attempts: 0,
          createdAt: now - 5,
          updatedAt: now - 5,
          lastError: null,
          payload: {},
        }],
        updatedAt: now,
        lastError: null,
      });
      const calls = [];
      const handle = apply(undefined, {
        archivesRoot: t.archivesRoot,
        dataDir,
        clock: clockNow,
        backgroundJobRunner: async (job) => {
          calls.push(job.idempotencyKey);
          return { receipt: { handled: job.idempotencyKey } };
        },
      });
      try {
        assert.deepEqual(calls, [], 'apply 返回前不得同步执行 drain/作业');
        const deadline = Date.now() + 3000;
        while (calls.length === 0 && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.deepEqual(calls, ['debt:async'], '启动补跑应异步调用 jobRunner');
        const persisted = JSON.parse(readFileSync(paths.schedulerStatePath, 'utf8'));
        assert.equal(persisted.outbox[0].status, 'done');
      } finally {
        handle.dispose();
      }
    } finally {
      t.cleanup();
    }
  }
});
