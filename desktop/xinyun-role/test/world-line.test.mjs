import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  readWorldLine,
  refreshWorldLine,
  applyWorldLineToSnapshot,
} from '../lib/world-line.js';
import { apply, FirstTurnRunner } from '../index.js';
import { createBackgroundService } from '../lib/background-service.js';
import { xinyunPaths } from '../lib/archive-store.js';
import { buildSpeechPrompt } from '../lib/speech-prompt.js';
import { daypartOf } from '../../../app/dist/core/shared/daypart.js';
import { loadWeatherMarkov, markovWeatherAt } from '../../../app/dist/core/world/weather-markov.js';
import {
  tempRoot, makeStore, makeMachine, runThrough, sampleArchiveInput,
  dataDir, readJson, firstTurnInput,
} from './_fixtures.mjs';

const ALL_WEATHER = ['晴', '多云', '雨', '雾', '雪', '风暴', '阴'];
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
const t1 = Date.UTC(2026, 11, 18, 2, 0, 0) / 1000;  // UTC+8 10:00 → 上午
const t2 = Date.UTC(2026, 11, 18, 10, 0, 0) / 1000; // UTC+8 18:00 → 傍晚

async function sealedArchive(prefix = 'xinyun-world-line-') {
  const t = tempRoot(prefix);
  const store = makeStore(t.archivesRoot);
  const { machine } = makeMachine(store);
  const archive = store.create({ name: '小云' });
  const input = sampleArchiveInput({
    world: { nature: '内陆平原', civ: '乡镇', description: '', sync: false },
  });
  await runThrough(machine, archive.archiveId, 'confirm', input);
  const paths = xinyunPaths(archive.runtimeDir);
  return { t, store, archive, paths, runtimeDir: archive.runtimeDir };
}

function patchSnapshot(paths, mutate) {
  const snapshot = readJson(paths.snapshotPath);
  mutate(snapshot);
  writeJson(paths.snapshotPath, snapshot);
}

function expectedMarkov(seed, now) {
  const table = loadWeatherMarkov(join(dataDir, 'weather-markov.json'));
  return markovWeatherAt(table, seed, now).weather;
}

test('真实 seed/sync=false：markov 得出天气+时段写入 world.section；提示词渲染「对方那边：用户的天气…」与「现在：…」，不报城市', async () => {
  const { t, archive, paths, runtimeDir } = await sealedArchive();
  try {
    const seed = '93ad65b8-9b0f-4c79-8954-9755c8911507';
    patchSnapshot(paths, (snap) => {
      snap.world = { ...snap.world, seed, seedSource: 'given', sync: false };
    });
    // 同步关时即使盘上有现实记录/城市也不冒充、不报城市。
    mkdirSync(join(runtimeDir, 'cache'), { recursive: true });
    writeJson(join(runtimeDir, 'cache', 'wx-reality.json'), {
      version: 'wx-reality/1',
      source: '现实',
      observedAt: t1,
      location: { lat: 31.2, lon: 121.4, city: '测试城', regionName: '上海', timezone: 'Asia/Shanghai' },
      code: 63,
      weather: '雨',
      temperatureC: 20,
      reason: null,
    });

    const reading = refreshWorldLine({ runtimeDir, dataDir, nowSeconds: t1 });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.changed, true);
    assert.equal(reading.written, true);
    assert.equal(reading.mode, 'offline');
    assert.equal(reading.sync, false);
    assert.equal(reading.syncSource, 'state-file');
    assert.equal(reading.weatherSource, 'markov');
    const expected = expectedMarkov(seed, t1);
    const expectedDaypart = daypartOf(t1);
    assert.equal(reading.weather, expected);
    assert.equal(reading.daypart, expectedDaypart);
    assert.equal(reading.city, null);
    assert.equal(reading.section, `用户的天气：${expected}；现在：${expectedDaypart}`);
    assert.equal(reading.section.includes('位置'), false, '同步 false 不报城市');
    assert.equal(reading.section.includes('测试城'), false);

    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.world.section, `用户的天气：${expected}；现在：${expectedDaypart}`);
    assert.equal(snapshot.world.weather, expected);
    assert.equal(snapshot.world.daypart, expectedDaypart);
    assert.equal(snapshot.world.mode, 'offline');
    assert.equal(snapshot.world.weatherSource, 'markov');
    assert.equal(snapshot.world.city, undefined);
    assert.equal(ALL_WEATHER.includes(snapshot.world.weather), true);

    const prompt = await buildSpeechPrompt({ runtimeDir, dataDir, nowSeconds: t1 });
    assert.match(prompt.dynamicContext, new RegExp(`对方那边：用户的天气：${expected}`, 'u'));
    assert.match(prompt.dynamicContext, new RegExp(`现在：${expectedDaypart}`, 'u'));
    assert.equal(prompt.dynamicContext.includes('用户的位置'), false);
    assert.equal(prompt.dynamicContext.includes('测试城'), false);
  } finally {
    t.cleanup();
  }
});

test('负控：无 seed 不改写断面、不写假天气；空 section 提示词如实无世界行', async () => {
  const { t, paths, runtimeDir } = await sealedArchive('xinyun-world-line-noseed-');
  try {
    patchSnapshot(paths, (snap) => {
      snap.world = { nature: '内陆平原', civ: '乡镇', sync: false, seedSource: 'random' };
    });
    const before = readFileSync(paths.snapshotPath, 'utf8');
    const reading = refreshWorldLine({ runtimeDir, dataDir, nowSeconds: t1 });
    assert.equal(reading.ok, false);
    assert.equal(reading.line, null);
    assert.match(reading.reason, /没有种子|seed/u);
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), before, '无 seed 时不得改写断面');
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.world.section, undefined);
    assert.equal(snapshot.world.weather, undefined);

    const prompt = await buildSpeechPrompt({ runtimeDir, dataDir, nowSeconds: t1 });
    assert.equal(prompt.dynamicContext.includes('对方那边'), false);
    assert.equal(prompt.dynamicContext.includes('现在：'), false);
  } finally {
    t.cleanup();
  }
});

test('负控：坏转移表有明确 reason，明确退回种子 w₀（weatherSource=seed），不冒充 markov/现实', async () => {
  const { t, paths, runtimeDir } = await sealedArchive('xinyun-world-line-badtable-');
  try {
    patchSnapshot(paths, (snap) => {
      snap.world = { ...snap.world, seed: 'bad-table-seed', seedSource: 'given', sync: false };
    });
    const badData = join(t.dir, 'bad-data');
    mkdirSync(badData, { recursive: true });
    writeJson(join(badData, 'weather-markov.json'), { schema: 'not-a-markov-table', rows: [] });
    const reading = refreshWorldLine({ runtimeDir, dataDir: badData, nowSeconds: t1 });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.weatherSource, 'seed');
    assert.match(reading.reason, /转移表不可用/u);
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.world.weatherSource, 'seed');
    assert.notEqual(snapshot.world.weatherSource, 'markov');
    assert.notEqual(snapshot.world.weatherSource, 'reality');
    assert.equal(ALL_WEATHER.includes(snapshot.world.weather), true);
    assert.ok(snapshot.world.section.includes(`现在：${daypartOf(t1)}`));
  } finally {
    t.cleanup();
  }
});

test('缺 cache：同步开但无现实记录 ⇒ 明确 reason 并退回 markov（不冒充现实）；有记录才用现实天气与城市', async () => {
  const { t, paths, runtimeDir } = await sealedArchive('xinyun-world-line-cache-');
  try {
    patchSnapshot(paths, (snap) => {
      snap.world = { ...snap.world, seed: 'cache-miss-seed', seedSource: 'given', sync: true };
    });
    const missing = refreshWorldLine({ runtimeDir, dataDir, nowSeconds: t1 });
    assert.equal(missing.ok, true, JSON.stringify(missing));
    assert.equal(missing.mode, 'sync');
    assert.equal(missing.syncSource, 'state-file');
    assert.equal(missing.weatherSource, 'markov');
    assert.match(missing.reason, /还没有现实天气记录/u);
    assert.equal(missing.section.includes('位置'), false, '无记录无城市不报位置');
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.world.weatherSource, 'markov');
    assert.notEqual(snapshot.world.weatherSource, 'reality');

    mkdirSync(join(runtimeDir, 'cache'), { recursive: true });
    writeJson(join(runtimeDir, 'cache', 'wx-reality.json'), {
      version: 'wx-reality/1',
      source: '现实',
      observedAt: t1,
      location: { lat: 31.2, lon: 121.4, city: '测试城', regionName: '上海', timezone: 'Asia/Shanghai' },
      code: 63,
      weather: '雨',
      temperatureC: 20,
      reason: null,
    });
    const real = refreshWorldLine({ runtimeDir, dataDir, nowSeconds: t1 });
    assert.equal(real.ok, true);
    assert.equal(real.weatherSource, 'reality');
    assert.equal(real.weather, '雨');
    assert.equal(real.city, '测试城');
    assert.equal(real.section, `用户的位置：测试城；用户的天气：雨；现在：${daypartOf(t1)}`);
    const after = readJson(paths.snapshotPath);
    assert.equal(after.world.section, `用户的位置：测试城；用户的天气：雨；现在：${daypartOf(t1)}`);
    assert.equal(after.world.weatherSource, 'reality');
  } finally {
    t.cleanup();
  }
});

test('刷新覆盖旧 section/读数，保留 seed/seedSource/nature/civ/sync/initParams/character 等无关内容', async () => {
  const { t, paths, runtimeDir } = await sealedArchive('xinyun-world-line-preserve-');
  try {
    patchSnapshot(paths, (snap) => {
      snap.world = {
        ...snap.world,
        seed: 'preserve-seed',
        seedSource: 'user-entered',
        nature: '山地',
        civ: '城市',
        sync: false,
        description: '旧描述',
        section: '旧世界行；现在：凌晨',
        weather: '旧',
        daypart: '凌晨',
        mode: 'sync',
        weatherSource: 'reality',
      };
    });
    const before = readJson(paths.snapshotPath);
    const reading = refreshWorldLine({ runtimeDir, dataDir, nowSeconds: t1 });
    assert.equal(reading.ok, true);
    assert.equal(reading.changed, true);
    const after = readJson(paths.snapshotPath);
    assert.notEqual(after.world.section, before.world.section);
    assert.equal(after.world.section, reading.section);
    assert.equal(after.world.weather, expectedMarkov('preserve-seed', t1));
    assert.equal(after.world.daypart, daypartOf(t1));
    assert.equal(after.world.mode, 'offline');
    assert.equal(after.world.weatherSource, 'markov');
    assert.equal(after.world.seed, 'preserve-seed');
    assert.equal(after.world.seedSource, 'user-entered');
    assert.equal(after.world.nature, '山地');
    assert.equal(after.world.civ, '城市');
    assert.equal(after.world.sync, false);
    assert.equal(after.world.description, '旧描述');
    assert.deepEqual(after.initParams, before.initParams);
    assert.deepEqual(after.character, before.character);
    assert.equal(after.turn, before.turn);
    assert.equal(after.at, before.at);
    assert.equal(after.classId, before.classId);
  } finally {
    t.cleanup();
  }
});

test('启动/后台 tick 刷新世界行；同值幂等不重写 snapshot', async () => {
  const { t, store, archive, paths, runtimeDir } = await sealedArchive('xinyun-world-line-tick-');
  try {
    patchSnapshot(paths, (snap) => {
      snap.world = { ...snap.world, seed: 'startup-seed', seedSource: 'given', sync: false, section: '旧行；现在：凌晨' };
    });

    const service = createBackgroundService({ store, dataDir, clock: () => t1 });
    try {
      const first = await service.tickArchive(archive.archiveId, { now: t1 });
      assert.equal(first.ok, true, JSON.stringify(first));
      assert.equal(first.worldLine?.ok, true);
      assert.equal(first.worldLine?.changed, true);
      const afterFirst = readFileSync(paths.snapshotPath, 'utf8');
      assert.equal(readJson(paths.snapshotPath).world.section, `用户的天气：${expectedMarkov('startup-seed', t1)}；现在：${daypartOf(t1)}`);
      const diagnostics = service.diagnostics();
      const entry = diagnostics.archives.find((item) => item.archiveId === archive.archiveId);
      assert.equal(entry.worldLine?.ok, true);
      assert.equal(entry.worldLineError, null);

      const second = await service.tickArchive(archive.archiveId, { now: t1 });
      assert.equal(second.ok, true, JSON.stringify(second));
      assert.equal(second.worldLine?.ok, true);
      assert.equal(second.worldLine?.changed, false);
      assert.equal(readFileSync(paths.snapshotPath, 'utf8'), afterFirst, '同值幂等：不重写 snapshot');
    } finally {
      service.dispose();
    }

    // 插件启动：apply 同步对既有档案刷新一次（不依赖等 setImmediate 的 tick）。
    patchSnapshot(paths, (snap) => {
      snap.world.section = '启动前旧行；现在：凌晨';
    });
    const handle = apply(undefined, { archivesRoot: t.archivesRoot, dataDir, clock: () => t1 });
    try {
      assert.equal(handle.startupWorldLines.length, 1);
      assert.equal(handle.startupWorldLines[0].ok, true);
      assert.equal(handle.startupWorldLines[0].changed, true);
      assert.equal(readJson(paths.snapshotPath).world.section, `用户的天气：${expectedMarkov('startup-seed', t1)}；现在：${daypartOf(t1)}`);
    } finally {
      handle.dispose();
    }
  } finally {
    t.cleanup();
  }
});

test('提交前/提示词前 timing：提示词用当轮时段，提交时按提交时刻刷新；失败不阻断提交；重复提交幂等', async () => {
  const { t, store, archive, paths, runtimeDir } = await sealedArchive('xinyun-world-line-timing-');
  try {
    patchSnapshot(paths, (snap) => {
      snap.world = { ...snap.world, seed: 'timing-seed', seedSource: 'given', sync: false };
    });
    let now = t1;
    let speechCalls = 0;
    let promptSeen = null;
    const runner = new FirstTurnRunner({
      store,
      dataDir,
      maxReplyChars: 150,
      clock: () => now,
      nowIso: () => '2026-12-18T00:00:00.000Z',
      speech: async (args) => {
        speechCalls += 1;
        promptSeen = args;
        // 模拟发言耗时跨过时段边界：提交前刷新应落到 t2 的时段。
        now = t2;
        return '我在这里陪着你';
      },
    });
    const receipt = await runner.run(firstTurnInput(archive));
    assert.equal(receipt.duplicate, false);
    assert.equal(speechCalls, 1);
    assert.match(promptSeen.dynamicContext, new RegExp(`现在：${daypartOf(t1)}`, 'u'));
    assert.match(promptSeen.dynamicContext, new RegExp(`用户的天气：${expectedMarkov('timing-seed', t1)}`, 'u'));
    const committed = readJson(paths.snapshotPath);
    assert.equal(committed.turn, 1);
    assert.equal(committed.world.daypart, daypartOf(t2));
    assert.equal(committed.world.weather, expectedMarkov('timing-seed', t2));
    assert.equal(committed.world.section, `用户的天气：${expectedMarkov('timing-seed', t2)}；现在：${daypartOf(t2)}`);

    const snapshotBytes = readFileSync(paths.snapshotPath, 'utf8');
    const replay = await runner.run(firstTurnInput(archive));
    assert.equal(replay.duplicate, true);
    assert.equal(speechCalls, 1, '重复 messageId 不二次调模型');
    assert.equal(readFileSync(paths.snapshotPath, 'utf8'), snapshotBytes, '重复提交不动 snapshot');

    // 世界行读不到（提交时撤掉种子）⇒ 只记诊断、不阻断对话提交、不写假天气。
    const tFail = tempRoot('xinyun-world-line-commit-fail-');
    try {
      const store2 = makeStore(tFail.archivesRoot);
      const { machine } = makeMachine(store2);
      const archive2 = store2.create({ name: '小云' });
      await runThrough(machine, archive2.archiveId, 'confirm', sampleArchiveInput({
        world: { nature: '内陆平原', civ: '乡镇', description: '', sync: false },
      }));
      const paths2 = xinyunPaths(archive2.runtimeDir);
      patchSnapshot(paths2, (snap) => {
        snap.world = { ...snap.world, seed: 'commit-fail-seed', seedSource: 'given', sync: false };
      });
      let now2 = t1;
      const runner2 = new FirstTurnRunner({
        store: store2,
        dataDir,
        maxReplyChars: 150,
        clock: () => now2,
        nowIso: () => '2026-12-18T00:00:00.000Z',
        speech: async () => {
          // 提示词之后、提交之前撤掉种子：提交前世界行刷新失败。
          patchSnapshot(paths2, (snap) => {
            snap.world = { ...snap.world, sync: false };
            delete snap.world.seed;
            delete snap.world.seedSource;
          });
          return '我在这里陪着你';
        },
      });
      const receipt2 = await runner2.run(firstTurnInput(archive2));
      assert.equal(receipt2.turn, 1);
      assert.equal(receipt2.duplicate, false);
      const snap2 = readJson(paths2.snapshotPath);
      assert.equal(snap2.turn, 1);
      // 提交前刷新失败 ⇒ 保留提示词前那次真实读数，不按缺失种子重编、不写假值。
      assert.equal(snap2.world.section, `用户的天气：${expectedMarkov('commit-fail-seed', t1)}；现在：${daypartOf(t1)}`);
      assert.equal(snap2.world.weather, expectedMarkov('commit-fail-seed', t1));
      assert.equal(snap2.world.seed, undefined);
    } finally {
      tFail.cleanup();
    }
  } finally {
    t.cleanup();
  }
});

test('world.sync 缺失：走原默认（开）并记录 syncSource=default，不覆盖原 world 字段', async () => {
  const { t, paths, runtimeDir } = await sealedArchive('xinyun-world-line-nosync-');
  try {
    patchSnapshot(paths, (snap) => {
      snap.world = { nature: '内陆平原', civ: '乡镇', seed: 'default-sync-seed', seedSource: 'given' };
    });
    const reading = refreshWorldLine({ runtimeDir, dataDir, nowSeconds: t1 });
    assert.equal(reading.ok, true, JSON.stringify(reading));
    assert.equal(reading.sync, true);
    assert.equal(reading.syncSource, 'default');
    assert.equal(reading.weatherSource, 'markov');
    assert.match(reading.reason, /还没有现实天气记录/u);
    const snapshot = readJson(paths.snapshotPath);
    assert.equal(snapshot.world.sync, undefined, '不发明/不改写 world.sync');
    assert.equal(snapshot.world.section, reading.section);
    assert.equal(snapshot.world.syncSource, 'default');
  } finally {
    t.cleanup();
  }
});

test('applyWorldLineToSnapshot：读不到线时原样返回 snapshot，不发明字段', async () => {
  const { t, paths, runtimeDir } = await sealedArchive('xinyun-world-line-pure-');
  try {
    const snapshot = readJson(paths.snapshotPath);
    const result = readWorldLine({ runtimeDir, dataDir, nowSeconds: t1 });
    assert.equal(result.ok, true);
    const applied = applyWorldLineToSnapshot(snapshot, result);
    assert.equal(applied.applied, true);
    const failure = { ok: false, line: null, section: null, reason: 'no seed' };
    const unchanged = applyWorldLineToSnapshot(snapshot, failure);
    assert.equal(unchanged.changed, false);
    assert.equal(unchanged.applied, false);
    assert.equal(unchanged.snapshot, snapshot);
  } finally {
    t.cleanup();
  }
});
