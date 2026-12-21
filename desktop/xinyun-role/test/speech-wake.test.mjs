/**
 * test/speech-wake.test.mjs —— P2i：言语唤醒分类 ＋ 唤醒能量累积纯层（只有言语、无触觉）
 *
 * 全程只读/纯函数/临时 runtimeDir：不写真实档案、不调真实模型、不接 DSH 回复门、
 * 不新增 timer；旧 compiled awareness/reply 只读复用，不写盘。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

import {
  CONSTRUCTED_SPEECH_WAKE_BASELINE,
  SPEECH_WAKE_BASELINE,
  SPEECH_WAKE_GAP,
  SPEECH_WAKE_NOTICE,
  SPEECH_WAKE_SOURCE,
  SPEC_WAKE_TOKENS,
  isWakingUtteranceOf,
  wakeEnergyAfterSpeech,
} from '../lib/speech-wake.js';
import { AWARENESS_BASELINE } from '../lib/awareness-baseline.js';
import { wakeEnergyStep as awarenessWakeEnergyStep } from '../lib/awareness.js';
import {
  AWARENESS_READING_GAP,
  SLEEP_WAKE_GAP,
  SLEEP_WAKE_SCHEMA,
  SLEEP_WAKE_VERSION,
  awarenessReadingOfSleepState,
  loadSleepWakeState,
  sleepWakePath,
  validateSleepWakeState,
} from '../lib/sleep-wake.js';
import * as compiledAwareness from '../../../app/dist/core/numeric/awareness.js';
import { loadSync } from '../lib/lazy-load.js';

const compiledReply = loadSync('../../../app/dist/core/reply.js');

const codesOf = (result) => result.gaps.map((gap) => gap.code);
const isSpeechInvalid = (error) => error?.code === 'INVALID_INPUT' && error?.stage === 'speech-wake';

function makeTemp(prefix = 'xinyun-speech-wake-') {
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
    sleepDebt: 0.4,
    pressureAt: 1000,
    sleepOnset: 'natural',
    wakeKind: 'woken',
    bandBeforeWake: 6,
    events: [],
    ...overrides,
  };
}

function writeState(runtimeDir, state) {
  const file = sleepWakePath(runtimeDir);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  return file;
}

test('构造基线明示：SPEC_WAKE_TOKENS 同旧值、价值/门槛来源与冻结、非 owner', () => {
  assert.deepEqual([...SPEC_WAKE_TOKENS], ['喂', '嗨']);
  assert.deepEqual([...SPEC_WAKE_TOKENS], [...compiledReply.SPEC_WAKE_TOKENS]);
  assert.equal(Object.isFrozen(SPEC_WAKE_TOKENS), true);
  assert.equal(SPEECH_WAKE_BASELINE, CONSTRUCTED_SPEECH_WAKE_BASELINE);
  assert.equal(SPEECH_WAKE_BASELINE.source, SPEECH_WAKE_SOURCE);
  assert.equal(SPEECH_WAKE_BASELINE.source, 'CONSTRUCTED_BASELINE');
  assert.equal(SPEECH_WAKE_BASELINE.constructed, true);
  assert.match(SPEECH_WAKE_NOTICE, /CONSTRUCTED_BASELINE/u);
  assert.match(SPEECH_WAKE_NOTICE, /不是所有者真值/u);
  assert.deepEqual(SPEECH_WAKE_BASELINE.values, { name: 1, token: 0.5, nonWaking: 0 });
  assert.ok(SPEECH_WAKE_BASELINE.values.name > SPEECH_WAKE_BASELINE.values.token);
  assert.deepEqual(SPEECH_WAKE_BASELINE.thresholds, AWARENESS_BASELINE.wakeEnergyThresholds);
  assert.deepEqual(SPEECH_WAKE_BASELINE.thresholds, { 4: 0.35, 5: 0.65, 6: 1 });
  assert.equal(Object.isFrozen(SPEECH_WAKE_BASELINE), true);
  assert.equal(Object.isFrozen(SPEECH_WAKE_BASELINE.values), true);
  assert.equal(Object.isFrozen(SPEECH_WAKE_BASELINE.thresholds), true);
  // 没有触觉/第二唤醒通道：仅分类与能量纯函数入口；触觉字段被忽略
  const withTouch = { utterance: '今天天气不错', name: '小云', touch: true, tactile: true };
  assert.equal(isWakingUtteranceOf(withTouch).wakingUtterance, false);
  assert.equal(wakeEnergyAfterSpeech({ ...withTouch, band: 4, energy: 0 }).jumped, false);
  for (const key of ['touchWake', 'isWakingUtterance', 'wakeEnergyStep']) {
    assert.equal(Object.hasOwn(SPEECH_WAKE_BASELINE, key), false);
  }
});

test('言语分类：喂/嗨/名字唤醒；普通话/叽里咕噜噪音不唤；缺 name gap 仍认喂/嗨；非法抛', () => {
  const wakingCases = [
    ['喂', '小云'],
    ['喂？在吗', '小云'],
    ['嗨', '小云'],
    ['嗨嗨', '小云'],
    ['小云', '小云'],
    ['小云，你醒醒', '小云'],
    [' 小云 ', ' 小云 '],
  ];
  for (const [utterance, name] of wakingCases) {
    const result = isWakingUtteranceOf({ utterance, name });
    assert.equal(result.wakingUtterance, true, `${utterance}/${name}`);
    assert.deepEqual(result.gaps, []);
    assert.equal(compiledReply.isWakingUtterance(utterance, name), true);
  }

  for (const ordinary of ['今天天气不错', '叽里咕噜', '你醒醒', '普通说话']) {
    const result = isWakingUtteranceOf({ utterance: ordinary, name: '小云' });
    assert.equal(result.wakingUtterance, false, ordinary);
    assert.equal(compiledReply.isWakingUtterance(ordinary, '小云'), false, ordinary);
    assert.deepEqual(result.gaps, []);
  }

  // 缺 name：只记 gap，仍认「喂」「嗨」
  for (const missingName of [undefined, null, '', '   ']) {
    const token = isWakingUtteranceOf({ utterance: '喂', ...(missingName === undefined ? {} : { name: missingName }) });
    assert.equal(token.wakingUtterance, true);
    assert.deepEqual(codesOf(token), [SPEECH_WAKE_GAP.NAME_MISSING]);
    assert.match(token.gaps[0].message, /不造名字|不拿空串当名字/u);

    const hi = isWakingUtteranceOf({ utterance: '嗨', name: missingName });
    assert.equal(hi.wakingUtterance, true);
    assert.deepEqual(codesOf(hi), [SPEECH_WAKE_GAP.NAME_MISSING]);

    const ordinary = isWakingUtteranceOf({ utterance: '今天天气不错', name: missingName });
    assert.equal(ordinary.wakingUtterance, false);
    assert.deepEqual(codesOf(ordinary), [SPEECH_WAKE_GAP.NAME_MISSING]);
  }

  // 空 utterance：false + gap（不猜）
  const empty = isWakingUtteranceOf({ utterance: '   ', name: '小云' });
  assert.equal(empty.wakingUtterance, false);
  assert.deepEqual(codesOf(empty), [SPEECH_WAKE_GAP.UTTERANCE_EMPTY]);

  // 不改入参对象
  const input = { utterance: '喂', name: ' 小云 ' };
  const saved = JSON.stringify(input);
  isWakingUtteranceOf(input);
  assert.equal(JSON.stringify(input), saved);

  // 非法入参：抛 INVALID_INPUT（不猜）
  for (const bad of [
    undefined, null, [], '喂',
    {}, { utterance: undefined, name: '小云' }, { utterance: null, name: '小云' },
    { utterance: 123, name: '小云' }, { utterance: '喂', name: 123 },
    { utterance: '喂', name: true },
  ]) {
    assert.throws(() => isWakingUtteranceOf(bad), isSpeechInvalid, JSON.stringify(bad));
  }
});

test('唤醒能量 band4：喂/嗨/名字跳档到 3（醒）且 E 归零；非唤醒 value=0 不增 E 仍走旧 step', () => {
  for (const [utterance, name, expectedValue] of [
    ['喂', '小云', 0.5],
    ['嗨', '小云', 0.5],
    ['小云', '小云', 1],
  ]) {
    const result = wakeEnergyAfterSpeech({ band: 4, energy: 0, utterance, name });
    assert.equal(result.wakingUtterance, true);
    assert.equal(result.value, expectedValue);
    assert.equal(result.jumped, true);
    assert.equal(result.band, 3);
    assert.equal(result.energy, 0);
    assert.equal(result.threshold, 0.35);
    assert.deepEqual(codesOf(result), []);
    assert.deepEqual(Object.keys(result).sort(), [
      'band', 'energy', 'gaps', 'jumped', 'threshold', 'value', 'wakingUtterance',
    ]);
  }

  // 非唤醒言语：value=0、不增加 E、不跳档，仍调用旧 step（threshold 可见）
  const ordinary = wakeEnergyAfterSpeech({ band: 4, energy: 0.1, utterance: '今天天气不错', name: '小云' });
  assert.equal(ordinary.wakingUtterance, false);
  assert.equal(ordinary.value, 0);
  assert.equal(ordinary.jumped, false);
  assert.equal(ordinary.band, 4);
  assert.equal(ordinary.energy, 0.1);
  assert.equal(ordinary.threshold, 0.35);
  assert.deepEqual(codesOf(ordinary), []);
  const directZero = compiledAwareness.wakeEnergyStep({
    band: 4, energy: 0.1, value: 0, thresholds: { 4: 0.35, 5: 0.65, 6: 1 },
  });
  assert.equal(ordinary.band, directZero.band);
  assert.equal(ordinary.energy, directZero.energy);
  assert.equal(ordinary.jumped, directZero.jumped);
  assert.equal(ordinary.threshold, directZero.threshold);

  // 结果与旧 compiled wakeEnergyStep 完全一致（不复制算式）
  const tokenStep = wakeEnergyAfterSpeech({ band: 4, energy: 0, utterance: '喂', name: '小云' });
  const oldStep = compiledAwareness.wakeEnergyStep({
    band: 4, energy: 0, value: 0.5, thresholds: AWARENESS_BASELINE.wakeEnergyThresholds,
  });
  assert.equal(tokenStep.band, oldStep.band);
  assert.equal(tokenStep.energy, oldStep.energy);
  assert.equal(tokenStep.jumped, oldStep.jumped);
  assert.equal(tokenStep.threshold, oldStep.threshold);

  // 缺 name：仍能按喂/嗨积蓄能量并记 gap
  const noName = wakeEnergyAfterSpeech({ band: 4, energy: 0, utterance: '喂' });
  assert.equal(noName.wakingUtterance, true);
  assert.equal(noName.value, 0.5);
  assert.equal(noName.band, 3);
  assert.deepEqual(codesOf(noName), [SPEECH_WAKE_GAP.NAME_MISSING]);

  // 不改入参
  const input = { band: 4, energy: 0, utterance: '喂', name: '小云' };
  const saved = JSON.stringify(input);
  wakeEnergyAfterSpeech(input);
  assert.equal(JSON.stringify(input), saved);
});

test('唤醒能量 band5/band6：E 累积、每步只跳一档、E 归零、第三次到 3（醒）', () => {
  // band5：0.5 不跳 → +0.5 到 4 档 E=0 → 再来 0.5 到 3 档（醒）E=0
  const first = wakeEnergyAfterSpeech({ band: 5, energy: 0, utterance: '喂', name: '小云' });
  assert.deepEqual(
    { band: first.band, energy: first.energy, jumped: first.jumped, threshold: first.threshold, value: first.value },
    { band: 5, energy: 0.5, jumped: false, threshold: 0.65, value: 0.5 },
  );
  const second = wakeEnergyAfterSpeech({ band: 5, energy: 0.5, utterance: '嗨', name: '小云' });
  assert.deepEqual(
    { band: second.band, energy: second.energy, jumped: second.jumped, threshold: second.threshold },
    { band: 4, energy: 0, jumped: true, threshold: 0.65 },
  );
  const third = wakeEnergyAfterSpeech({ band: 4, energy: 0, utterance: '喂', name: '小云' });
  assert.deepEqual(
    { band: third.band, energy: third.energy, jumped: third.jumped, threshold: third.threshold },
    { band: 3, energy: 0, jumped: true, threshold: 0.35 },
  );

  // band6：两次喂/嗨才跳一档到 5（E 归零）；名字一次就跳到 5
  const s6first = wakeEnergyAfterSpeech({ band: 6, energy: 0, utterance: '喂', name: '小云' });
  assert.deepEqual(
    { band: s6first.band, energy: s6first.energy, jumped: s6first.jumped, threshold: s6first.threshold },
    { band: 6, energy: 0.5, jumped: false, threshold: 1 },
  );
  const s6second = wakeEnergyAfterSpeech({ band: 6, energy: 0.5, utterance: '嗨', name: '小云' });
  assert.deepEqual(
    { band: s6second.band, energy: s6second.energy, jumped: s6second.jumped, threshold: s6second.threshold },
    { band: 5, energy: 0, jumped: true, threshold: 1 },
  );
  const s6name = wakeEnergyAfterSpeech({ band: 6, energy: 0, utterance: '小云', name: '小云' });
  assert.deepEqual(
    { band: s6name.band, energy: s6name.energy, jumped: s6name.jumped, threshold: s6name.threshold, value: s6name.value },
    { band: 5, energy: 0, jumped: true, threshold: 1, value: 1 },
  );

  // 显式 thresholds 生效（仍走旧 step；不复制公式）
  const customThresholds = { 4: 0.6, 5: 0.65, 6: 1 };
  const customFirst = wakeEnergyAfterSpeech({
    band: 4, energy: 0, utterance: '喂', name: '小云', thresholds: customThresholds,
  });
  assert.deepEqual(
    { band: customFirst.band, energy: customFirst.energy, jumped: customFirst.jumped, threshold: customFirst.threshold },
    { band: 4, energy: 0.5, jumped: false, threshold: 0.6 },
  );
  const customSecond = wakeEnergyAfterSpeech({
    band: 4, energy: 0.5, utterance: '喂', name: '小云', thresholds: customThresholds,
  });
  assert.deepEqual(
    { band: customSecond.band, energy: customSecond.energy, jumped: customSecond.jumped, threshold: customSecond.threshold },
    { band: 3, energy: 0, jumped: true, threshold: 0.6 },
  );

  // 显式 value 覆盖（合法范围）仍交旧 step；非唤醒固定 value=0
  const explicit = wakeEnergyAfterSpeech({ band: 4, energy: 0, utterance: '喂', name: '小云', value: 0.2 });
  assert.deepEqual(
    { band: explicit.band, energy: explicit.energy, jumped: explicit.jumped, value: explicit.value },
    { band: 4, energy: 0.2, jumped: false, value: 0.2 },
  );
  const nonWakingOverride = wakeEnergyAfterSpeech({
    band: 4, energy: 0.1, utterance: '今天天气不错', name: '小云', value: 0.9,
  });
  assert.equal(nonWakingOverride.value, 0);
  assert.equal(nonWakingOverride.jumped, false);
  assert.equal(nonWakingOverride.energy, 0.1);
});

test('非法 band/energy/value/入参抛 INVALID_INPUT；不猜门槛', () => {
  for (const band of [1, 2, 3, 7, 0, 4.5, '4', null, undefined]) {
    assert.throws(
      () => wakeEnergyAfterSpeech({ band, energy: 0, utterance: '喂', name: '小云' }),
      isSpeechInvalid,
      `band=${String(band)}`,
    );
  }
  for (const energy of [-0.1, NaN, Infinity, '0', null, undefined, true]) {
    assert.throws(
      () => wakeEnergyAfterSpeech({ band: 4, energy, utterance: '喂', name: '小云' }),
      isSpeechInvalid,
      `energy=${String(energy)}`,
    );
  }
  for (const value of [-0.1, 1.1, NaN, Infinity, '0.5', null, true]) {
    assert.throws(
      () => wakeEnergyAfterSpeech({ band: 4, energy: 0, utterance: '喂', name: '小云', value }),
      isSpeechInvalid,
      `value=${String(value)}`,
    );
    assert.throws(
      () => wakeEnergyAfterSpeech({ band: 4, energy: 0, utterance: '今天天气不错', name: '小云', value }),
      isSpeechInvalid,
      `non-waking value=${String(value)}`,
    );
  }
  for (const bad of [undefined, null, [], '喂', {}]) {
    assert.throws(() => wakeEnergyAfterSpeech(bad), isSpeechInvalid, JSON.stringify(bad));
  }
  // 门槛缺失/非法：旧 step 拒绝 ⇒ 包成 INVALID_INPUT（不补默认值）
  assert.throws(
    () => wakeEnergyAfterSpeech({ band: 5, energy: 0, utterance: '喂', name: '小云', thresholds: { 4: 0.35 } }),
    isSpeechInvalid,
  );
  assert.throws(
    () => wakeEnergyAfterSpeech({ band: 4, energy: 0, utterance: '喂', name: '小云', thresholds: 'bogus' }),
    isSpeechInvalid,
  );
  // 旧包装直接调用同样可用（验证委派链）
  assert.equal(
    typeof awarenessWakeEnergyStep({
      band: 5, energy: 0.5, value: 0.5, thresholds: AWARENESS_BASELINE.wakeEnergyThresholds,
    }).jumped,
    'boolean',
  );
});

test('状态 wakeEnergy 可选：≥0 合法保留、旧状态兼容缺字段 gap、坏值 FILE_CORRUPT 不覆盖、诊断只读', () => {
  const plain = stateOf();
  const validatedPlain = validateSleepWakeState(plain);
  assert.equal(Object.hasOwn(validatedPlain, 'wakeEnergy'), false, '旧状态缺 key 不补造');
  for (const wakeEnergy of [0, 0.5, 1, 12.5]) {
    const validated = validateSleepWakeState(stateOf({ wakeEnergy }));
    assert.equal(validated.wakeEnergy, wakeEnergy);
  }
  for (const bad of [-0.1, NaN, Infinity, '0.5', true, null, {}, []]) {
    assert.throws(
      () => validateSleepWakeState(stateOf({ wakeEnergy: bad })),
      (error) => error?.code === 'FILE_CORRUPT' && error?.stage === 'sleep-wake',
      `wakeEnergy=${String(bad)}`,
    );
  }

  const t = makeTemp();
  try {
    // 旧状态（无 wakeEnergy）可读；诊断 inputs.wakeEnergy=null + WAKE_ENERGY_MISSING gap；零写入
    const file = writeState(t.runtimeDir, stateOf({ phase: 'awake', sleeping: false }));
    const before = snapshotTree(t.root);
    const older = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1500, subject: 0.5, energyAxis: 0 });
    assert.equal(older.inputs.wakeEnergy, null);
    assert.ok(codesOf(older).includes(SLEEP_WAKE_GAP.WAKE_ENERGY_MISSING));
    assert.ok(codesOf(older).includes(AWARENESS_READING_GAP.WAKE_ENERGY_MISSING));
    assert.deepEqual(snapshotTree(t.root), before, '诊断只读、不得写盘');

    // 有 wakeEnergy：诊断可读且不再报缺
    writeState(t.runtimeDir, stateOf({ wakeEnergy: 0.5 }));
    const beforePresent = snapshotTree(t.root);
    const withEnergy = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1500, subject: 0.5, energyAxis: 0 });
    assert.equal(withEnergy.inputs.wakeEnergy, 0.5);
    assert.equal(codesOf(withEnergy).includes(AWARENESS_READING_GAP.WAKE_ENERGY_MISSING), false);
    assert.deepEqual(snapshotTree(t.root), beforePresent);
    assert.equal(loadSleepWakeState({ runtimeDir: t.runtimeDir }).state.wakeEnergy, 0.5);

    // 坏 wakeEnergy 文件：FILE_CORRUPT 且原字节不被覆盖
    for (const bad of [-1, '0.5', true, null]) {
      writeFileSync(file, `${JSON.stringify(stateOf({ wakeEnergy: bad }))}\n`, 'utf8');
      const rawBefore = readFileSync(file, 'utf8');
      assert.throws(
        () => loadSleepWakeState({ runtimeDir: t.runtimeDir }),
        (error) => error?.code === 'FILE_CORRUPT' && error?.stage === 'sleep-wake',
        String(bad),
      );
      assert.throws(
        () => awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 1500, subject: 0.5, energyAxis: 0 }),
        (error) => error?.code === 'FILE_CORRUPT',
        String(bad),
      );
      assert.equal(readFileSync(file, 'utf8'), rawBefore, '坏状态不得被覆盖');
    }
    assert.equal(existsSync(join(t.runtimeDir, 'xinyun', 'sleep-wake.json')), true);
  } finally {
    t.cleanup();
  }
});

test('纯函数约束（源码面）：不读盘/不写盘/不读钟/随机/不调模型/无 timer；委派旧 reply 与 wakeEnergyStep', () => {
  const source = readFileSync(new URL('../lib/speech-wake.js', import.meta.url), 'utf8');
  for (const forbidden of [
    'node:fs', 'readFileSync', 'writeFileSync', 'readJsonFile', 'writeJsonAtomic',
    'Date.now', 'Math.random', 'createDshLlmPort', 'process.cwd', 'node:child_process',
    'setInterval', 'setTimeout', 'new Date',
  ]) {
    assert.equal(source.includes(forbidden), false, `speech-wake.js 不应含 ${forbidden}`);
  }
  assert.match(source, /loadSync\(/u);
  assert.match(source, /isWakingUtterance\(/u);
  assert.match(source, /SPEC_WAKE_TOKENS/u);
  assert.match(source, /from '\.\/awareness\.js'/u);
  assert.match(source, /wakeEnergyStep\(/u);
  assert.equal(source.includes('energy + value'), false, '不复制旧 E 累积算式');
  assert.equal(source.includes('accumulated'), false, '不复制旧门槛比较算式');
});

test('零写入/不调模型：纯层调用后临时目录无变化、不产生第二状态/档案', () => {
  const t = makeTemp();
  try {
    const before = snapshotTree(t.root);
    isWakingUtteranceOf({ utterance: '喂', name: '小云' });
    isWakingUtteranceOf({ utterance: '叽里咕噜' });
    wakeEnergyAfterSpeech({ band: 4, energy: 0, utterance: '喂', name: '小云' });
    wakeEnergyAfterSpeech({ band: 5, energy: 0.5, utterance: '小云', name: '小云' });
    wakeEnergyAfterSpeech({ band: 6, energy: 0.5, utterance: '今天天气不错', name: '小云' });
    assert.deepEqual(snapshotTree(t.root), before);
    assert.equal(existsSync(join(t.runtimeDir, 'xinyun')), false);
  } finally {
    t.cleanup();
  }
});
