/**
 * test/sleep-reply-gate.test.mjs —— P3b：睡眠态回复门纯决策层（提示词兜底，不是 no-model）
 *
 * 全程 fake 临时 runtimeDir：不写真实档案、不调真实模型、不接 DSH、不新增 timer；
 * 只验证 gate 三态（pass / undetermined pass / prompt-fallback）、失败 pass+gap、无副作用。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

import {
  SLEEP_GATE_ACTION,
  SLEEP_PROMPT_FALLBACK_CONTEXT,
  gateOfSleepState,
} from '../lib/sleep-reply-gate.js';
import {
  SLEEP_WAKE_SCHEMA,
  SLEEP_WAKE_VERSION,
  requestSleep,
  sleepWakePath,
} from '../lib/sleep-wake.js';
import { replyVerdictOfSleepState } from '../lib/sleep-reply-verdict.js';

function makeTemp(prefix = 'xinyun-sleep-reply-gate-') {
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

function localHourOf(epochSeconds) {
  const d = new Date(epochSeconds * 1000);
  return d.getHours() + (d.getMinutes() + (d.getSeconds() + d.getMilliseconds() / 1000) / 60) / 60;
}

/** 当前槽 desiredSubject → 明示构造 circadian 统计状态（center=当刻本地小时、strength 反解、够阈值样本）。 */
function circadianForSubject(subject, now = 1600) {
  const propensity = (subject - 0.2) / 0.9;
  const strength = Math.min(1, Math.max(0, 2 * propensity - 1));
  return { sleepCenterHour: localHourOf(now), strength, sampleCount: 6 };
}

const circadianByRuntime = new Map();

function writeState(runtimeDir, overrides = {}) {
  const file = sleepWakePath(runtimeDir);
  mkdirSync(dirname(file), { recursive: true });
  const { circadian = circadianByRuntime.get(runtimeDir) ?? circadianForSubject(0.7), ...rest } = overrides;
  const state = stateOf({ circadian, ...rest });
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  return file;
}

/** 写入最小 awareness 观测输入：snapshot P6/P7=0；chat-log 用户在场分布仅独立观测（不再驱动 subject）。 */
function writeAwarenessInputs(runtimeDir, { subject = 0.7, now = 1600 } = {}) {
  circadianByRuntime.set(runtimeDir, circadianForSubject(subject, now));
  const maxCount = 9;
  const ratio = Math.max(0, Math.min(1, 1 - (subject - 0.2) / 0.9));
  const currentCount = Math.round(ratio * maxCount);
  const lines = [];
  for (let i = 0; i < maxCount; i += 1) lines.push({ at: 3600 + i, who: 'user', text: '在' });
  for (let i = 0; i < currentCount; i += 1) lines.push({ at: i, who: 'user', text: '在' });
  writeFileSync(
    join(runtimeDir, 'chat-log.json'),
    `${JSON.stringify({ schema: 'chat-log/v1', lines })}\n`,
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
        axisValues: { P6: 0, P7: 0 },
      },
    })}\n`,
    'utf8',
  );
}

test('源码面与上下文文案：纯决策委派 verdict、无盘/钟/随机/模型/timer、明确提示词兜底且不宣称没调模型', () => {
  const source = readFileSync(new URL('../lib/sleep-reply-gate.js', import.meta.url), 'utf8');
  assert.match(source, /replyVerdictOfSleepState\(/u);
  for (const forbidden of [
    'node:fs', 'readFileSync', 'writeFileSync', 'readJsonFile', 'writeJsonAtomic',
    'Date.now', 'Math.random', 'new Date', 'createDshLlmPort',
    'process.cwd', 'node:child_process', 'setInterval', 'setTimeout',
    '小云',
  ]) {
    assert.equal(source.includes(forbidden), false, `sleep-reply-gate.js 不应含 ${forbidden}`);
  }
  for (const needle of [
    '系统空闲/睡眠态上下文', '不是用户消息', '睡着', '没有被叫醒',
    '不要正常回答', '不要解释系统', '不要提提示词', '待办',
    '极短', '……', '梦话', '提示词兜底', '模型仍会被调用', '没有调用模型',
  ]) {
    assert.ok(SLEEP_PROMPT_FALLBACK_CONTEXT.includes(needle), `上下文缺文案：${needle}`);
  }
  assert.equal(SLEEP_PROMPT_FALLBACK_CONTEXT.includes('没调模型'), false, '不得把兜底写成没调模型');
  assert.equal(SLEEP_GATE_ACTION.PASS, 'pass');
  assert.equal(SLEEP_GATE_ACTION.PROMPT_FALLBACK, 'prompt-fallback');
});

test('醒着 pass；睡着 band4 叫名字/喂 pass、普通话 prompt-fallback；缺名字如实 gap 不硬编码', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir, { subject: 0.7 });
    writeState(t.runtimeDir, { phase: 'awake', sleepPressure: 0.2, sleepDebt: 0.1, pressureAt: 1000 });
    const awake = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '今天天气不错', name: '小云' });
    assert.equal(awake.action, 'pass');
    assert.equal(awake.verdict.responds, true);
    assert.ok([1, 2, 3].includes(awake.verdict.band));
    assert.equal(awake.contextText, undefined);

    writeState(t.runtimeDir, {
      phase: 'asleep', sleeping: true, lastWakeAt: null, wakeKind: null, sleepOnset: 'request',
      sleepPressure: 0.2, sleepDebt: 0.1, pressureAt: 1000,
    });
    for (const utterance of ['小云', '小云，你醒醒', '喂', '嗨']) {
      const woke = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance, name: '小云' });
      assert.equal(woke.action, 'pass', utterance);
      assert.equal(woke.verdict.responds, true, utterance);
      assert.equal(woke.verdict.band, 4);
      assert.equal(woke.verdict.reason, 'awake:woken');
      assert.equal(woke.contextText, undefined);
    }
    const asleep = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '今天天气不错', name: '小云' });
    assert.equal(asleep.action, 'prompt-fallback');
    assert.equal(asleep.verdict.responds, false);
    assert.equal(asleep.verdict.reason, 'asleep:not-woken');
    assert.equal(asleep.contextText, SLEEP_PROMPT_FALLBACK_CONTEXT);
    assert.deepEqual(asleep.gaps, []);

    // 缺角色名：不认「小云」（不硬编码名字），保持不回并记 gap
    const noName = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '小云' });
    assert.equal(noName.action, 'prompt-fallback');
    assert.equal(noName.verdict.responds, false);
    assert.ok(noName.gaps.length >= 1);
    assert.ok(noName.gaps.some((gap) => /称呼来源|name|名字/u.test(gap)), JSON.stringify(noName.gaps));
    const tokenNoName = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂' });
    assert.equal(tokenNoName.action, 'pass');
    assert.equal(tokenNoName.verdict.responds, true);
  } finally {
    t.cleanup();
  }
});

test('band5 次数不足/缺来源 prompt-fallback；band6 强制睡眠与 asleep 高睡意 prompt-fallback，缺名字 gap', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir, { subject: 0.9 });
    writeState(t.runtimeDir, {
      phase: 'asleep', sleeping: true, lastWakeAt: null, wakeKind: null, sleepOnset: 'request',
      sleepPressure: 0.2, sleepDebt: 0.1, pressureAt: 1000,
    });
    const band5 = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂', name: '小云' });
    assert.equal(band5.action, 'prompt-fallback');
    assert.equal(band5.verdict.band, 5);
    assert.equal(band5.verdict.reason, 'asleep:repeated-source-missing');
    assert.ok(band5.gaps.some((gap) => /需几次/u.test(gap)));
    assert.ok(band5.gaps.some((gap) => /已累计/u.test(gap)));

    // 强制睡眠（压满）→ band6，喂/叫名字都不回
    writeAwarenessInputs(t.runtimeDir, { subject: 0.7 });
    writeState(t.runtimeDir, {
      phase: 'awake', sleepPressure: 1, sleepDebt: 0, pressureAt: 1600,
    });
    for (const utterance of ['喂', '小云', '嗨']) {
      const forced = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance, name: '小云' });
      assert.equal(forced.action, 'prompt-fallback', utterance);
      assert.equal(forced.verdict.band, 6);
      assert.equal(forced.verdict.reason, 'asleep:sleep-through');
      assert.equal(forced.verdict.responds, false);
      assert.equal(forced.contextText, SLEEP_PROMPT_FALLBACK_CONTEXT);
    }
    const noName = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂' });
    assert.equal(noName.action, 'prompt-fallback');
    assert.ok(noName.gaps.some((gap) => /SLEEP_GATE_NAME_MISSING|名字|角色名/u.test(gap)), JSON.stringify(noName.gaps));
  } finally {
    t.cleanup();
  }
});

test('undetermined/缺文件/旧状态缺压力字段：pass + gaps，不默认睡眠、不注入上下文', () => {
  const t = makeTemp();
  try {
    const missing = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂' });
    assert.equal(missing.action, 'pass');
    assert.equal(missing.verdict, undefined);
    assert.equal(missing.contextText, undefined);
    assert.ok(missing.gaps.length > 0);
    assert.ok(missing.gaps.some((gap) => /undetermined/u.test(gap)));
    assert.equal(existsSync(join(t.runtimeDir, 'xinyun')), false, '不得创建状态目录');

    // 有状态但缺 chat-log：P2j 起由 circadian 宽弱先验给出 subject（不再 undetermined）
    writeState(t.runtimeDir, { phase: 'awake' });
    const noSamples = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂' });
    assert.equal(noSamples.action, 'pass');
    assert.equal(noSamples.contextText, undefined);
    assert.equal(noSamples.verdict.responds, true, '无 chat-log 仍由 circadian subject 判定醒着回应');
    assert.equal((noSamples.verdict.gaps ?? []).some((gap) => /CHAT_LOG_MISSING|undetermined/u.test(String(gap))), false);

    // 旧状态缺压力字段：底层 undetermined ⇒ pass + gaps，不按 0 顶
    writeAwarenessInputs(t.runtimeDir, { subject: 1.1 });
    const legacy = stateOf({ phase: 'awake' });
    delete legacy.sleepPressure;
    delete legacy.sleepDebt;
    delete legacy.pressureAt;
    writeFileSync(sleepWakePath(t.runtimeDir), `${JSON.stringify(legacy, null, 2)}\n`, 'utf8');
    const legacyGate = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂' });
    assert.equal(legacyGate.action, 'pass');
    assert.equal(legacyGate.contextText, undefined);
    assert.ok(legacyGate.gaps.some((gap) => /SLEEP_PRESSURE_FIELDS_MISSING|sleepPressure/u.test(gap)));
  } finally {
    t.cleanup();
  }
});

test('失败一律 pass+gap 不拦：缺失入参/非法 now/坏状态文件，且零写入不改坏文件', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir, { subject: 1.1 });
    const file = writeState(t.runtimeDir, { phase: 'awake' });

    for (const [input, pattern] of [
      [undefined, /对象入参/u],
      [null, /对象入参/u],
      [{ runtimeDir: '', now: 1600, utterance: '喂' }, /runtimeDir|RUNTIME_DIR_MISSING/u],
      [{ runtimeDir: t.runtimeDir, now: -1, utterance: '喂' }, /now|NOW_INVALID/u],
      [{ runtimeDir: t.runtimeDir, now: NaN, utterance: '喂' }, /now|NOW_INVALID/u],
      [{ runtimeDir: t.runtimeDir, now: 1600, utterance: 123 }, /utterance/u],
      [{ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂', name: 123 }, /name|NAME_INVALID/u],
    ]) {
      const result = gateOfSleepState(input);
      assert.equal(result.action, 'pass', JSON.stringify(input));
      assert.equal(result.contextText, undefined);
      assert.ok(result.gaps.length > 0);
      assert.ok(result.gaps.some((gap) => pattern.test(gap)), `${JSON.stringify(result.gaps)} vs ${pattern}`);
    }

    // 坏状态文件：下层 FILE_CORRUPT，但 gate 按 pass+gap 不拦且不覆盖
    writeFileSync(file, '{not-json\n', 'utf8');
    const before = snapshotTree(t.root);
    const corruptRaw = readFileSync(file, 'utf8');
    const corrupt = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance: '喂', name: '小云' });
    assert.equal(corrupt.action, 'pass');
    assert.equal(corrupt.contextText, undefined);
    assert.ok(corrupt.gaps.some((gap) => /FILE_CORRUPT|SLEEP_GATE_FAILED/u.test(gap)));
    assert.ok(corrupt.gaps.every((gap) => !gap.includes(t.root)), 'gap 不泄漏绝对路径');
    assert.equal(readFileSync(file, 'utf8'), corruptRaw);
    assert.deepEqual(snapshotTree(t.root), before);
  } finally {
    t.cleanup();
  }
});

test('只读零写入：gate 三态不改状态文件/不建新文件/不改 phase/wakeEnergy', () => {
  const t = makeTemp();
  try {
    writeAwarenessInputs(t.runtimeDir, { subject: 1.1 });
    writeState(t.runtimeDir, {
      phase: 'asleep', sleeping: true, lastWakeAt: null, wakeKind: null, sleepOnset: 'request',
      sleepPressure: 0.2, sleepDebt: 0.1, pressureAt: 1000, wakeEnergy: 0.5,
    });
    const file = sleepWakePath(t.runtimeDir);
    const before = snapshotTree(t.root);
    const raw = readFileSync(file, 'utf8');
    for (const utterance of ['喂', '小云', '今天天气不错']) {
      const result = gateOfSleepState({ runtimeDir: t.runtimeDir, now: 1600, utterance, name: '小云' });
      assert.ok(result.action === 'pass' || result.action === 'prompt-fallback');
    }
    assert.equal(readFileSync(file, 'utf8'), raw);
    assert.deepEqual(snapshotTree(t.root), before);
    const state = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(state.wakeEnergy, 0.5);
    assert.equal(state.phase, 'asleep');
  } finally {
    t.cleanup();
  }
});

test('P3e/P2j 新档案 asleep（构造 wakeBand=4）无 chat-log 也有 circadian subject：band4 普通话 prompt-fallback 不伪造；醒着 awake 有 subject', () => {
  const t = makeTemp();
  try {
    // 只有 requestSleep 写入的显式 asleep 状态（wakeBand 构造 4），没有 chat-log/snapshot
    assert.equal(existsSync(join(t.runtimeDir, 'chat-log.json')), false);
    const slept = requestSleep({ runtimeDir: t.runtimeDir, at: 1600, now: 1601 });
    assert.equal(slept.state.phase, 'asleep');
    assert.equal(slept.state.wakeBand, 4);
    assert.ok(slept.gaps.some((gap) => gap.code === 'WAKE_BAND_INITIAL_CONSTRUCTED'));
    const file = sleepWakePath(t.runtimeDir);
    const raw = readFileSync(file, 'utf8');
    const before = snapshotTree(t.root);

    const gate = gateOfSleepState({
      runtimeDir: t.runtimeDir, now: 1600, utterance: '今天天气不错', name: '小云',
    });
    assert.equal(gate.action, 'prompt-fallback', 'asleep band4 普通话仍提示词兜底');
    assert.equal(gate.verdict.band, 4, '读数由 circadian 先验 + 构造 wakeBand=4 给出');
    assert.equal(gate.verdict.responds, false);
    assert.equal(gate.verdict.reason, 'asleep:not-woken');
    assert.equal(gate.contextText, SLEEP_PROMPT_FALLBACK_CONTEXT);
    assert.equal(gate.gaps.some((gap) => /SLEEP_PHASE_ASLEEP_AWARENESS_UNDETERMINED/u.test(gap)), false);
    assert.equal(readFileSync(file, 'utf8'), raw, 'gate 只读不写状态');
    assert.deepEqual(snapshotTree(t.root), before, 'gate 不建文件/不改 mtime');

    const verdict = replyVerdictOfSleepState({
      runtimeDir: t.runtimeDir, now: 1600, utterance: '喂', name: '小云',
    });
    assert.equal(verdict.status, 'resolved');
    assert.equal(verdict.verdict.responds, true, 'band4 喂可唤醒（无需 chat-log subject）');
    assert.equal(verdict.verdict.band, 4);
    assert.equal(verdict.gaps.some((gap) => /SLEEP_PHASE_ASLEEP_AWARENESS_UNDETERMINED/u.test(gap)), false);
    assert.deepEqual(snapshotTree(t.root), before);

    // 显式 awake + 无 chat-log/subject：由 circadian subject 正常判定（不再 undetermined）
    writeState(t.runtimeDir, { phase: 'awake' });
    const awake = gateOfSleepState({
      runtimeDir: t.runtimeDir, now: 1600, utterance: '喂', name: '小云',
    });
    assert.equal(awake.action, 'pass');
    assert.equal(awake.contextText, undefined);
    assert.equal(awake.verdict.responds, true);
    assert.equal((awake.verdict.gaps ?? []).some((gap) => /SLEEP_PHASE_ASLEEP_AWARENESS_UNDETERMINED/u.test(String(gap))), false);
  } finally {
    t.cleanup();
  }
});
