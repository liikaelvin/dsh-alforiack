/**
 * test/sleep-reply-verdict.test.mjs —— P3a：「睡着不回」判定层纯适配（复用旧 reply verdict）
 *
 * 全程 fake 临时 runtimeDir（tmpdir）：不写真实档案、不调真实模型、不接 DSH agent/pre-step、
 * 不处理消息保留/重放、不产生代码回复/提示词、不新增 timer。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

import {
  replyVerdictOfReading,
  replyVerdictOfSleepState,
} from '../lib/sleep-reply-verdict.js';
import {
  SLEEP_WAKE_SCHEMA,
  SLEEP_WAKE_VERSION,
  awarenessReadingOfSleepState,
  loadSleepWakeState,
  sleepWakePath,
} from '../lib/sleep-wake.js';
import { loadSync } from '../lib/lazy-load.js';

const compiledReply = loadSync('../../../app/dist/core/reply.js');

const isReplyInvalid = (error) => error?.code === 'INVALID_INPUT' && error?.stage === 'sleep-reply-verdict';

function makeTemp(prefix = 'xinyun-sleep-reply-verdict-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const runtimeDir = join(root, 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  return { root, runtimeDir, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function snapshotTree(root) {
  const acc = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const rel = relative(root, full).split(sep).join('/');
      if (entry.isDirectory()) {
        acc.push(`${rel}/`);
        walk(full);
      } else {
        acc.push(`${rel}:${readFileSync(full).toString('base64')}:${statSync(full).mtimeMs}`);
      }
    }
  };
  walk(root);
  return acc.sort();
}

/** 当前 awarenessReadingOfSleepState 的 resolved 形状（P2g）；旧 verdict 输入由适配层转换。 */
function resolvedAwareness(band, forced = null) {
  return {
    schema: 'xinyun-awareness-reading/v1',
    status: 'resolved',
    reading: {
      status: 'resolved',
      value: { continuous: 0.5, band, forced, parts: {} },
    },
    inputs: {},
    gaps: [],
  };
}

function writeAwarenessInputs(runtimeDir, options = {}) {
  const samples = options.samples ?? Array.from({ length: 24 }, (_, hour) => hour * 3600);
  writeFileSync(
    join(runtimeDir, 'chat-log.json'),
    `${JSON.stringify({ schema: 'chat-log/v1', lines: samples.map((at) => ({ at, who: 'user', text: '在' })) })}\n`,
    'utf8',
  );
  writeFileSync(
    join(runtimeDir, 'snapshot.json'),
    `${JSON.stringify({
      schema: 'snapshot/1',
      initParams: {
        version: 'init-params/v1',
        at: 1,
        classId: 'c',
        axisValues: options.axisValues ?? { P6: 0, P7: 0 },
      },
    })}\n`,
    'utf8',
  );
}

function stateOf(overrides = {}) {
  return {
    schema: SLEEP_WAKE_SCHEMA,
    version: SLEEP_WAKE_VERSION,
    phase: 'awake',
    sleeping: false,
    since: 1000,
    lastSleepAt: 1000,
    lastWakeAt: 1000,
    sleepPressure: 0.2,
    sleepDebt: 0.1,
    pressureAt: 1000,
    sleepOnset: 'natural',
    wakeKind: 'woken',
    bandBeforeWake: 6,
    wakeEnergy: 0.5,
    events: [],
    ...overrides,
  };
}

function writeState(runtimeDir, overrides = {}) {
  const file = sleepWakePath(runtimeDir);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(stateOf(overrides), null, 2)}\n`, 'utf8');
  return file;
}

test('旧 verdict 复用与源码面：lazy-load compiled awarenessReplyVerdict、不复制判定表、缺产物 fail-visible、非法入参抛', () => {
  // 与旧 compiled 判定逐字同结果（不是本文件自算的第二份）
  const cases = [
    [null, '喂', null],
    [undefined, '今天天气不错', null],
    [{ status: 'not-injected' }, '喂', { status: 'not-injected', band: null, forced: null, wake: { name: null, stimuliNeeded: null, stimuliSoFar: null }, reason: null }],
    [{ status: 'undetermined', reason: 'subject 未定：样本不足' }, '喂', { status: 'undetermined', band: null, forced: null, wake: { name: null, stimuliNeeded: null, stimuliSoFar: null }, reason: 'subject 未定：样本不足' }],
    [resolvedAwareness(2), '今天天气不错', { status: 'resolved', band: 2, forced: null, wake: { name: null, stimuliNeeded: null, stimuliSoFar: null }, reason: null }],
    [resolvedAwareness(4), '小云', { status: 'resolved', band: 4, forced: null, wake: { name: '小云', stimuliNeeded: null, stimuliSoFar: null }, reason: null }],
    [resolvedAwareness(5), '喂', { status: 'resolved', band: 5, forced: null, wake: { name: null, stimuliNeeded: 3, stimuliSoFar: 2 }, reason: null }],
    [resolvedAwareness(6, 'sleep'), '喂', { status: 'resolved', band: 6, forced: 'sleep', wake: { name: null, stimuliNeeded: null, stimuliSoFar: null }, reason: null }],
  ];
  for (const [reading, utterance, oldInput] of cases) {
    const verdict = replyVerdictOfReading({
      ...(reading === null ? { reading: null } : { reading }),
      utterance,
      ...(oldInput === null ? {} : { wake: oldInput.wake }),
    });
    const expected = compiledReply.awarenessReplyVerdict(oldInput, utterance);
    assert.deepEqual(verdict, expected, `应与旧 verdict 一致：${utterance}`);
  }

  // 源码面：委派旧 compiled、缺产物 fail-visible、不复制 token/判定表/盘/钟/模型/timer
  const source = readFileSync(new URL('../lib/sleep-reply-verdict.js', import.meta.url), 'utf8');
  assert.match(source, /loadSync\(/u);
  assert.match(source, /awarenessReplyVerdict/u);
  assert.match(source, /SLEEP_REPLY_VERDICT_COMPILED_MISSING/u);
  assert.match(source, /awarenessReadingOfSleepState\(/u);
  for (const forbidden of [
    'node:fs', 'readFileSync', 'writeFileSync', 'readJsonFile', 'writeJsonAtomic',
    'Date.now', 'Math.random', 'createDshLlmPort', 'process.cwd', 'node:child_process',
    'setInterval', 'setTimeout', 'new Date',
    'SPEC_WAKE_TOKENS', "'喂'", "'嗨'", 'AWAKE_BANDS', 'bandFourVerdict',
    'band === 4', 'band === 5', 'band === 6',
    'awake:woken', 'awake:repeated-utterance', 'asleep:not-woken', 'asleep:needs-more',
    'asleep:repeated-source-missing', 'asleep:sleep-through',
  ]) {
    assert.equal(source.includes(forbidden), false, `sleep-reply-verdict.js 不应含 ${forbidden}`);
  }

  // 非法入参：utterance 必须字符串；reading/wake 坏形状不猜
  for (const bad of [
    undefined, null, [], '喂',
    { utterance: undefined }, { utterance: null }, { utterance: 123 }, { utterance: {} },
    { reading: { status: 'bogus' }, utterance: '喂' },
    { reading: 123, utterance: '喂' },
    { reading: resolvedAwareness(4), utterance: '喂', wake: 123 },
    { reading: resolvedAwareness(4), utterance: '喂', wake: { name: 123 } },
    { reading: resolvedAwareness(5), utterance: '喂', wake: { stimuliNeeded: '3' } },
    { reading: resolvedAwareness(5), utterance: '喂', wake: { stimuliSoFar: -1 } },
    { reading: resolvedAwareness(5), utterance: '喂', wake: { stimuliNeeded: NaN } },
    { reading: resolvedAwareness(4, 'bogus'), utterance: '喂' },
    { reading: { status: 'undetermined', reason: 123 }, utterance: '喂' },
  ]) {
    assert.throws(() => replyVerdictOfReading(bad), isReplyInvalid, JSON.stringify(bad));
  }
  // resolved 缺 band：旧 verdict 自己抛（不猜档位）
  assert.throws(
    () => replyVerdictOfReading({ reading: { status: 'resolved', reading: { status: 'resolved', value: {} } }, utterance: '喂' }),
    /band 为 null|不猜档位/u,
  );
});

test('band 1–3 照常回应；band 4：叫名字/喂/嗨能醒，普通话/叽里咕噜噪音不唤；缺名字 gap 不猜', () => {
  for (const band of [1, 2, 3]) {
    const verdict = replyVerdictOfReading({ reading: resolvedAwareness(band), utterance: '今天天气不错' });
    assert.equal(verdict.responds, true, `band ${band}`);
    assert.equal(verdict.band, band);
    assert.equal(verdict.reason, 'awake');
    assert.equal(verdict.stimulus, 'not-asleep');
    assert.equal(verdict.forced, null);
    assert.deepEqual(verdict.gaps, []);
  }
  const forcedAwake = replyVerdictOfReading({ reading: resolvedAwareness(1, 'awake'), utterance: '在吗' });
  assert.equal(forcedAwake.responds, true);
  assert.equal(forcedAwake.reason, 'awake');
  assert.equal(forcedAwake.forced, 'awake');

  // band 4 + 名字来源：只认喂/嗨/名字
  for (const utterance of ['小云', '小云，你醒醒', '喂', '喂？在吗', '嗨', '嗨嗨']) {
    const verdict = replyVerdictOfReading({
      reading: resolvedAwareness(4), utterance, wake: { name: '小云' },
    });
    assert.equal(verdict.responds, true, utterance);
    assert.equal(verdict.band, 4);
    assert.equal(verdict.reason, 'awake:woken');
    assert.equal(verdict.stimulus, 'single-utterance');
    assert.equal(verdict.forced, null);
    assert.deepEqual(verdict.gaps, []);
  }
  for (const utterance of ['今天天气不错', '叽里咕噜', '你醒醒', '普通话说话', '']) {
    const verdict = replyVerdictOfReading({
      reading: resolvedAwareness(4), utterance, wake: { name: '小云' },
    });
    assert.equal(verdict.responds, false, utterance);
    assert.equal(verdict.reason, 'asleep:not-woken');
    assert.equal(verdict.stimulus, 'single-utterance');
    assert.deepEqual(verdict.gaps, []);
  }

  // 缺名字来源：旧 verdict 记 gap，仍认喂/嗨，但不认「小云」（不造名字）
  for (const wake of [undefined, null, {}, { name: null }, { name: '' }, { name: '   ' }]) {
    const nameOnly = replyVerdictOfReading({
      reading: resolvedAwareness(4), utterance: '小云，你醒醒', ...(wake === undefined ? {} : { wake }),
    });
    assert.equal(nameOnly.responds, false);
    assert.equal(nameOnly.reason, 'asleep:not-woken');
    assert.equal(nameOnly.gaps.length, 1);
    assert.match(nameOnly.gaps[0], /档 4.*称呼来源|name 未给/u);

    const token = replyVerdictOfReading({
      reading: resolvedAwareness(4), utterance: '喂', ...(wake === undefined ? {} : { wake }),
    });
    assert.equal(token.responds, true);
    assert.equal(token.reason, 'awake:woken');
    assert.deepEqual(token.gaps, nameOnly.gaps);
  }
});

test('band 5 次数：不足保持不回、足够醒；缺需几次/已累计 gap 不猜', () => {
  const insufficient = replyVerdictOfReading({
    reading: resolvedAwareness(5), utterance: '喂',
    wake: { name: '小云', stimuliNeeded: 3, stimuliSoFar: 0 },
  });
  assert.equal(insufficient.responds, false);
  assert.equal(insufficient.band, 5);
  assert.equal(insufficient.reason, 'asleep:needs-more');
  assert.equal(insufficient.stimulus, 'repeated-utterance');
  assert.match(insufficient.detail, /第 1 次.*<.*需 3 次/u);
  assert.deepEqual(insufficient.gaps, []);

  const stillShort = replyVerdictOfReading({
    reading: resolvedAwareness(5), utterance: '嗨',
    wake: { name: '小云', stimuliNeeded: 3, stimuliSoFar: 1 },
  });
  assert.equal(stillShort.responds, false);
  assert.equal(stillShort.reason, 'asleep:needs-more');
  assert.match(stillShort.detail, /第 2 次/u);

  const enough = replyVerdictOfReading({
    reading: resolvedAwareness(5), utterance: '喂',
    wake: { name: '小云', stimuliNeeded: 3, stimuliSoFar: 2 },
  });
  assert.equal(enough.responds, true);
  assert.equal(enough.band, 5);
  assert.equal(enough.reason, 'awake:repeated-utterance');
  assert.equal(enough.stimulus, 'repeated-utterance');
  assert.match(enough.detail, /第 3 次.*≥.*需 3 次/u);
  assert.deepEqual(enough.gaps, []);
  assert.deepEqual(
    enough,
    compiledReply.awarenessReplyVerdict(
      { status: 'resolved', band: 5, forced: null, wake: { name: '小云', stimuliNeeded: 3, stimuliSoFar: 2 }, reason: null },
      '喂',
    ),
  );

  const firstEnough = replyVerdictOfReading({
    reading: resolvedAwareness(5), utterance: '小云',
    wake: { name: '小云', stimuliNeeded: 1, stimuliSoFar: 0 },
  });
  assert.equal(firstEnough.responds, true);
  assert.equal(firstEnough.reason, 'awake:repeated-utterance');

  // 缺次数来源：保持不回 + 对应 gap（不造次数）
  const noNeeded = replyVerdictOfReading({
    reading: resolvedAwareness(5), utterance: '喂',
    wake: { name: '小云', stimuliNeeded: null, stimuliSoFar: 0 },
  });
  assert.equal(noNeeded.responds, false);
  assert.equal(noNeeded.reason, 'asleep:repeated-source-missing');
  assert.equal(noNeeded.gaps.length, 1);
  assert.match(noNeeded.gaps[0], /需几次/u);

  const noSoFar = replyVerdictOfReading({
    reading: resolvedAwareness(5), utterance: '喂',
    wake: { name: '小云', stimuliNeeded: 3, stimuliSoFar: undefined },
  });
  assert.equal(noSoFar.responds, false);
  assert.equal(noSoFar.reason, 'asleep:repeated-source-missing');
  assert.equal(noSoFar.gaps.length, 1);
  assert.match(noSoFar.gaps[0], /已累计|已累计几次/u);

  const noWake = replyVerdictOfReading({ reading: resolvedAwareness(5), utterance: '喂' });
  assert.equal(noWake.responds, false);
  assert.equal(noWake.reason, 'asleep:repeated-source-missing');
  assert.equal(noWake.gaps.length, 2);
  assert.ok(noWake.gaps.some((gap) => /需几次/u.test(gap)));
  assert.ok(noWake.gaps.some((gap) => /已累计/u.test(gap)));
});

test('band 6 强制睡眠一律不回；矛盾读数/未知档位 fail-visible；undetermined/no reading 照旧不默认', () => {
  const forcedSleep = replyVerdictOfReading({
    reading: resolvedAwareness(6, 'sleep'), utterance: '喂', wake: { name: '小云' },
  });
  assert.equal(forcedSleep.responds, false);
  assert.equal(forcedSleep.band, 6);
  assert.equal(forcedSleep.reason, 'asleep:sleep-through');
  assert.equal(forcedSleep.stimulus, 'sleep-through');
  assert.equal(forcedSleep.forced, 'sleep');
  assert.deepEqual(forcedSleep.gaps, []);

  for (const utterance of ['小云', '嗨', '今天天气不错']) {
    const verdict = replyVerdictOfReading({
      reading: resolvedAwareness(6), utterance, wake: { name: '小云' },
    });
    assert.equal(verdict.responds, false, utterance);
    assert.equal(verdict.reason, 'asleep:sleep-through');
    assert.equal(verdict.stimulus, 'sleep-through');
  }

  // 旧口径矛盾/坏读数照旧抛（不静默取一）
  assert.throws(
    () => replyVerdictOfReading({ reading: resolvedAwareness(4, 'awake'), utterance: '喂' }),
    /自相矛盾|forced='awake'/u,
  );
  assert.throws(
    () => replyVerdictOfReading({ reading: resolvedAwareness(7), utterance: '喂' }),
    /未知觉醒度档位/u,
  );
  assert.throws(
    () => replyVerdictOfReading({ reading: resolvedAwareness(0), utterance: '喂' }),
    /未知觉醒度档位/u,
  );

  // 缺 reading / null / not-injected：旧口径「不判、照常回应」
  for (const input of [
    { utterance: '喂' },
    { reading: null, utterance: '喂' },
    { reading: { status: 'not-injected' }, utterance: '喂' },
  ]) {
    const verdict = replyVerdictOfReading(input);
    assert.equal(verdict.responds, true);
    assert.equal(verdict.band, null);
    assert.equal(verdict.reason, 'not-injected');
    assert.equal(verdict.stimulus, null);
    assert.equal(verdict.forced, null);
    assert.deepEqual(verdict.gaps, []);
  }

  // undetermined：旧 verdict 原样（照常回应 + gap），不是默认睡着也不是假装正常读数
  const undetermined = replyVerdictOfReading({
    reading: { status: 'undetermined', reason: '觉醒度输入缺项：subject=null' }, utterance: '喂',
  });
  assert.equal(undetermined.responds, true);
  assert.equal(undetermined.band, null);
  assert.equal(undetermined.reason, 'undetermined');
  assert.equal(undetermined.forced, null);
  assert.equal(undetermined.gaps.length, 1);
  assert.match(undetermined.gaps[0], /觉醒度读数 undetermined.*subject=null/u);
  const undeterminedNoReason = replyVerdictOfReading({ reading: { status: 'undetermined' }, utterance: '喂' });
  assert.match(undeterminedNoReason.detail, /未给原因/u);
  assert.match(undeterminedNoReason.gaps[0], /未给原因/u);
});

test('replyVerdictOfSleepState resolved：只读状态/输入走旧 verdict；awake 照常回、强制睡眠不回；真实读数 band4/5/6 经适配', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir);
    writeState(t.runtimeDir, { phase: 'awake' });

    // awake 状态 resolved：照常回应
    const awake = replyVerdictOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '中午好' });
    assert.equal(awake.status, 'resolved');
    assert.equal(awake.verdict.responds, true);
    assert.equal(awake.verdict.reason, 'awake');
    assert.ok([1, 2, 3].includes(awake.verdict.band));
    assert.deepEqual(awake.gaps, awake.verdict.gaps);
    assert.deepEqual(
      awake.verdict,
      compiledReply.awarenessReplyVerdict(
        (() => {
          const r = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1600 });
          return {
            status: 'resolved',
            band: r.reading.value.band,
            forced: r.reading.value.forced,
            wake: { name: null, stimuliNeeded: null, stimuliSoFar: null },
            reason: null,
          };
        })(),
        '中午好',
      ),
    );

    // 压力达标 → 动态 forced sleep → band 6 → 喂/叫名字都不回
    writeState(t.runtimeDir, { phase: 'awake', sleepPressure: 1, sleepDebt: 0, pressureAt: 1600 });
    const forcedSleep = replyVerdictOfSleepState({
      runtimeDir: t.runtimeDir, now: 1600, utterance: '喂', name: '小云',
    });
    assert.equal(forcedSleep.status, 'resolved');
    assert.equal(forcedSleep.verdict.responds, false);
    assert.equal(forcedSleep.verdict.band, 6);
    assert.equal(forcedSleep.verdict.reason, 'asleep:sleep-through');
    assert.equal(forcedSleep.verdict.forced, 'sleep');
    assert.deepEqual(forcedSleep.gaps, []);

    // 真实 awarenessReadingOfSleepState 读数：subject 0.7/0.9/1.1 ⇒ band 4/5/6（经适配层交旧 verdict）
    writeState(t.runtimeDir, { phase: 'asleep', sleeping: true, lastWakeAt: null, wakeKind: null, sleepOnset: 'request' });
    const band4Reading = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, subject: 0.7, energyAxis: 0 });
    assert.equal(band4Reading.status, 'resolved');
    assert.equal(band4Reading.reading.value.band, 4);
    assert.equal(
      replyVerdictOfReading({ reading: band4Reading, utterance: '小云', wake: { name: '小云' } }).reason,
      'awake:woken',
    );
    assert.equal(
      replyVerdictOfReading({ reading: band4Reading, utterance: '今天天气不错', wake: { name: '小云' } }).reason,
      'asleep:not-woken',
    );

    const band5Reading = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, subject: 0.9, energyAxis: 0 });
    assert.equal(band5Reading.reading.value.band, 5);
    const band5Short = replyVerdictOfReading({
      reading: band5Reading, utterance: '喂', wake: { name: '小云', stimuliNeeded: 2, stimuliSoFar: 0 },
    });
    assert.equal(band5Short.responds, false);
    assert.equal(band5Short.reason, 'asleep:needs-more');
    const band5Enough = replyVerdictOfReading({
      reading: band5Reading, utterance: '喂', wake: { name: '小云', stimuliNeeded: 2, stimuliSoFar: 1 },
    });
    assert.equal(band5Enough.responds, true);
    assert.equal(band5Enough.reason, 'awake:repeated-utterance');
    const band5MissingCount = replyVerdictOfReading({ reading: band5Reading, utterance: '喂', wake: { name: '小云' } });
    assert.equal(band5MissingCount.responds, false);
    assert.equal(band5MissingCount.reason, 'asleep:repeated-source-missing');
    assert.equal(band5MissingCount.gaps.length, 2);

    // P3d: asleep + current wakeBand 4 wins over pressure band 5 in gate/verdict
    writeState(t.runtimeDir, {
      phase: 'asleep', sleeping: true, lastWakeAt: null, wakeKind: null,
      sleepOnset: 'request', wakeBand: 4,
    });
    const withWakeBand = replyVerdictOfSleepState({
      runtimeDir: t.runtimeDir, now: 1600, utterance: '喂', name: '小云',
    });
    assert.equal(withWakeBand.status, 'resolved');
    assert.equal(withWakeBand.verdict.responds, true);
    assert.equal(withWakeBand.verdict.band, 4);
    assert.equal(withWakeBand.verdict.reason, 'awake:woken');
    const withWakeBandOrdinary = replyVerdictOfSleepState({
      runtimeDir: t.runtimeDir, now: 1600, utterance: '今天天气不错', name: '小云',
    });
    assert.equal(withWakeBandOrdinary.status, 'resolved');
    assert.equal(withWakeBandOrdinary.verdict.responds, false);
    assert.equal(withWakeBandOrdinary.verdict.band, 4);
    assert.equal(withWakeBandOrdinary.verdict.reason, 'asleep:not-woken');
    writeState(t.runtimeDir, {
      phase: 'asleep', sleeping: true, lastWakeAt: null, wakeKind: null, sleepOnset: 'request',
    });

    const band6Reading = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, subject: 1.1, energyAxis: 0 });
    assert.equal(band6Reading.reading.value.band, 6);
    const band6Verdict = replyVerdictOfReading({ reading: band6Reading, utterance: '喂', wake: { name: '小云' } });
    assert.equal(band6Verdict.responds, false);
    assert.equal(band6Verdict.reason, 'asleep:sleep-through');
  } finally {
    t.cleanup();
  }
});

test('replyVerdictOfSleepState undetermined/缺文件：返回结构化 {status,verdict:null,gaps}，不默认正常也不默认睡着（无 chat-log 不再 undetermined）', () => {
  const t = makeTemp();
  try {
    // 完全没有状态/输入文件：undetermined，不建文件/目录
    const before = snapshotTree(t.root);
    const missing = replyVerdictOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂' });
    assert.equal(missing.status, 'undetermined');
    assert.equal(missing.verdict, null);
    assert.equal(typeof missing.reason, 'string');
    assert.ok(missing.gaps.length > 0);
    assert.match(missing.gaps[0], /undetermined/u);
    assert.deepEqual(snapshotTree(t.root), before);
    assert.equal(existsSync(join(t.runtimeDir, 'xinyun')), false);

    // 有状态但缺 chat-log：P2j 起由 circadian 宽弱先验给出 subject ⇒ resolved，不因无 chat-log 变 undetermined
    writeState(t.runtimeDir, { phase: 'awake' });
    const onlyStateBefore = snapshotTree(t.root);
    const noSamples = replyVerdictOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂' });
    assert.equal(noSamples.status, 'resolved');
    assert.equal(noSamples.verdict.responds, true);
    assert.ok(noSamples.verdict.gaps.every((gap) => !/CHAT_LOG_MISSING|subject/u.test(String(gap))), JSON.stringify(noSamples.gaps));
    assert.deepEqual(snapshotTree(t.root), onlyStateBefore);

    // 旧状态缺压力字段：动态读数 undetermined，不按 0 顶、不默认
    writeAwarenessInputs(t.runtimeDir);
    const legacy = stateOf({ phase: 'awake' });
    delete legacy.sleepPressure;
    delete legacy.sleepDebt;
    delete legacy.pressureAt;
    const file = sleepWakePath(t.runtimeDir);
    writeFileSync(file, `${JSON.stringify(legacy, null, 2)}\n`, 'utf8');
    const legacyBefore = snapshotTree(t.root);
    const undeterminedLegacy = replyVerdictOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂' });
    assert.equal(undeterminedLegacy.status, 'undetermined');
    assert.equal(undeterminedLegacy.verdict, null);
    assert.ok(undeterminedLegacy.gaps.some((gap) => /SLEEP_PRESSURE_FIELDS_MISSING|sleepPressure/u.test(gap)));
    assert.deepEqual(snapshotTree(t.root), legacyBefore);

    // 参数非法：utterance 先校验；runtimeDir/now 由下层结构化抛
    assert.throws(
      () => replyVerdictOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: 123 }),
      isReplyInvalid,
    );
    assert.throws(
      () => replyVerdictOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂', name: 123 }),
      isReplyInvalid,
    );
    assert.throws(
      () => replyVerdictOfSleepState({ runtimeDir: '', now: 1600, utterance: '喂' }),
      (error) => error?.code === 'INVALID_INPUT' && error?.stage === 'sleep-wake',
    );
    assert.throws(
      () => replyVerdictOfSleepState({ runtimeDir: t.runtimeDir, now: -1, utterance: '喂' }),
      (error) => error?.code === 'INVALID_INPUT' && error?.stage === 'sleep-wake',
    );
    assert.throws(() => replyVerdictOfSleepState(null), isReplyInvalid);
  } finally {
    t.cleanup();
  }
});

test('名字/次数缺失 gaps 原样保留；状态只读零写入、不改 phase/wakeEnergy', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir);
    writeState(t.runtimeDir, { phase: 'awake', wakeEnergy: 0.5 });
    const before = snapshotTree(t.root);
    const file = sleepWakePath(t.runtimeDir);
    const stateBefore = readFileSync(file, 'utf8');

    const awake = replyVerdictOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '在吗' });
    assert.equal(awake.status, 'resolved');
    assert.equal(awake.verdict.responds, true);
    assert.equal(readFileSync(file, 'utf8'), stateBefore);
    assert.deepEqual(snapshotTree(t.root), before, 'awake 只读调用不得写盘/改 mtime');

    // 名字缺失（band4）与次数缺失（band5）的 gaps 来自旧 verdict，不猜
    const noName = replyVerdictOfReading({
      reading: { status: 'resolved', reading: { status: 'resolved', value: { band: 4, forced: null } } },
      utterance: '喂',
    });
    assert.equal(noName.responds, true);
    assert.equal(noName.gaps.length, 1);
    assert.match(noName.gaps[0], /称呼来源|wake\.name/u);
    const noCounts = replyVerdictOfReading({
      reading: { status: 'resolved', reading: { status: 'resolved', value: { band: 5, forced: null } } },
      utterance: '喂',
      wake: { name: '小云' },
    });
    assert.equal(noCounts.responds, false);
    assert.equal(noCounts.reason, 'asleep:repeated-source-missing');
    assert.equal(noCounts.gaps.length, 2);

    // 强制睡眠 resolved 路径也只读
    writeState(t.runtimeDir, { phase: 'awake', sleepPressure: 1, sleepDebt: 0, pressureAt: 1600, wakeEnergy: 0.5 });
    const forcedFile = sleepWakePath(t.runtimeDir);
    const forcedBefore = snapshotTree(t.root);
    const forcedStateBefore = readFileSync(forcedFile, 'utf8');
    const forced = replyVerdictOfSleepState({
      runtimeDir: t.runtimeDir, now: 1600, utterance: '喂', name: '小云',
    });
    assert.equal(forced.status, 'resolved');
    assert.equal(forced.verdict.responds, false);
    assert.deepEqual(snapshotTree(t.root), forcedBefore, '只读调用不得写盘/改 mtime');
    assert.equal(readFileSync(forcedFile, 'utf8'), forcedStateBefore);
    const loaded = loadSleepWakeState({ runtimeDir: t.runtimeDir });
    assert.equal(loaded.state.phase, 'awake');
    assert.equal(loaded.state.wakeEnergy, 0.5);
    assert.equal(loaded.state.sleeping, false);
  } finally {
    t.cleanup();
  }
});

test('坏状态/坏输入文件 fail-visible 不覆盖；不写第二状态/真实档案', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir);
    const file = writeState(t.runtimeDir, { phase: 'awake' });

    // 坏 sleep-wake.json：FILE_CORRUPT，原字节不动、零额外写入
    writeFileSync(file, '{oops-not-json\n', 'utf8');
    const corruptBefore = snapshotTree(t.root);
    const corruptRaw = readFileSync(file, 'utf8');
    assert.throws(
      () => replyVerdictOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂' }),
      (error) => error?.code === 'FILE_CORRUPT' && error?.stage === 'sleep-wake',
    );
    assert.equal(readFileSync(file, 'utf8'), corruptRaw, '坏状态不得被覆盖');
    assert.deepEqual(snapshotTree(t.root), corruptBefore);

    // 坏 chat-log.json：同样 fail-visible 不覆盖
    writeState(t.runtimeDir, { phase: 'awake' });
    const chatLog = join(t.runtimeDir, 'chat-log.json');
    writeFileSync(chatLog, 'not json either\n', 'utf8');
    const chatBefore = snapshotTree(t.root);
    assert.throws(
      () => replyVerdictOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂' }),
      (error) => error?.code === 'FILE_CORRUPT',
    );
    assert.deepEqual(snapshotTree(t.root), chatBefore);
    assert.equal(existsSync(join(t.runtimeDir, 'xinyun', 'sleep-wake.json')), true);
    assert.deepEqual(readdirSync(join(t.runtimeDir, 'xinyun')), ['sleep-wake.json']);
  } finally {
    t.cleanup();
  }
});
