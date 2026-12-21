/**
 * test/awareness-inputs.test.mjs —— P2d 觉醒度只读输入提供者（在场分布→构造 subject、chat-log 用户样本、快照 P6/P7）
 *
 * 全程 fake 临时 runtimeDir（tmpdir）；不读写真实档案、不调模型、不写盘、不 commit。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

import {
  AWARENESS_INPUT_GAP,
  CONSTRUCTED_OFFSET_MAPPING,
  CONSTRUCTED_SUBJECT_MAPPING,
  awarenessOffsetsOfSnapshot,
  axisValuesOfSnapshot,
  emotionOffsetOf,
  subjectOfUserPresence,
  subjectSamplesFromChatLog,
  weatherOffsetOf,
} from '../lib/awareness-inputs.js';
import {
  AWARENESS_READING_GAP,
  awarenessReadingOfSleepState,
  recordWorldWake,
  requestSleep,
  settleWaking,
} from '../lib/sleep-wake.js';

function makeTemp(prefix = 'xinyun-awareness-inputs-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const runtimeDir = join(root, 'runtime');
  mkdirSync(runtimeDir, { recursive: true });
  return { root, runtimeDir, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

function writeChatLog(runtimeDir, lines, schema = 'chat-log/v1') {
  writeFileSync(join(runtimeDir, 'chat-log.json'), `${JSON.stringify({ schema, lines })}\n`, 'utf8');
}

function writeSnapshot(runtimeDir, initParams) {
  const doc = initParams === undefined ? { schema: 'snapshot/1' } : { schema: 'snapshot/1', initParams };
  writeFileSync(join(runtimeDir, 'snapshot.json'), `${JSON.stringify(doc)}\n`, 'utf8');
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

test('subjectOfUserPresence：24 槽分布 + 明示构造映射（高在场低 subject / 低在场高 subject / clamp）', () => {
  assert.equal(CONSTRUCTED_SUBJECT_MAPPING.source, 'CONSTRUCTED_MAPPING');
  assert.equal(CONSTRUCTED_SUBJECT_MAPPING.constructed, true);
  assert.equal(CONSTRUCTED_SUBJECT_MAPPING.defaultMinSamples, 8);
  assert.match(CONSTRUCTED_SUBJECT_MAPPING.notice, /不是所有者真值/u);

  // 8 条用户样本都在 UTC 03 槽；now 也在 03 槽 ⇒ share=maxShare ⇒ 下界 0.2（高在场→低睡意主体）
  const dense = Array.from({ length: 8 }, (_, i) => i + 3 * 3600);
  const high = subjectOfUserPresence({ samples: dense, now: 3 * 3600 + 123 });
  assert.equal(high.slot, 3);
  assert.equal(high.sampleCount, 8);
  assert.equal(high.share, 1);
  assert.equal(high.maxShare, 1);
  assert.equal(high.subject, 0.2);
  assert.deepEqual(high.gaps.map((gap) => gap.code), [AWARENESS_INPUT_GAP.SUBJECT_MAPPING_CONSTRUCTED]);
  assert.match(high.gaps[0].message, /CONSTRUCTED_MAPPING/u);

  // now 在 14 槽（无样本 share=0）⇒ 上界 1.1（低在场→高睡意主体）
  const low = subjectOfUserPresence({ samples: dense, now: 14 * 3600 });
  assert.equal(low.slot, 14);
  assert.equal(low.share, 0);
  assert.equal(low.maxShare, 1);
  assert.equal(low.subject, 1.1);
  assert.deepEqual(low.gaps.map((gap) => gap.code), [AWARENESS_INPUT_GAP.SUBJECT_MAPPING_CONSTRUCTED]);

  // 中间 share：10 条在 03 槽、1 条在 14 槽；now=14 槽 ⇒ ratio=1/10 ⇒ 0.2+0.9*0.9=1.01
  const mixed = [...Array.from({ length: 10 }, (_, i) => i + 3 * 3600), 14 * 3600];
  const mid = subjectOfUserPresence({ samples: mixed, now: 14 * 3600 });
  assert.equal(mid.sampleCount, 11);
  assert.equal(mid.share, 1 / 11);
  assert.equal(mid.maxShare, 10 / 11);
  assert.ok(Math.abs(mid.subject - (0.2 + 0.9 * (1 - (1 / 11) / (10 / 11)))) < 1e-12);
  assert.ok(high.subject < mid.subject);
  assert.ok(mid.subject < low.subject);

  // 均匀 24 槽 ⇒ 任意槽 subject 恒 0.2；minSamples 可显式传入（2 条即可算）
  const uniform = Array.from({ length: 24 }, (_, hour) => hour * 3600);
  for (const hour of [0, 3, 23]) {
    assert.equal(subjectOfUserPresence({ samples: uniform, now: hour * 3600 }).subject, 0.2);
  }
  const custom = subjectOfUserPresence({ samples: [3600, 3600], now: 3600, minSamples: 2 });
  assert.equal(custom.subject, 0.2);
  assert.equal(custom.sampleCount, 2);

  // 空样本/样本不足 ⇒ subject:null + gap，不造值（缺省构造阈值 8）
  const empty = subjectOfUserPresence({ samples: [], now: 3600 });
  assert.equal(empty.subject, null);
  assert.equal(empty.share, null);
  assert.equal(empty.maxShare, null);
  assert.deepEqual(empty.gaps.map((gap) => gap.code), [AWARENESS_INPUT_GAP.PRESENCE_SAMPLES_MISSING]);
  const tooFew = subjectOfUserPresence({ samples: dense.slice(0, 7), now: 3600 });
  assert.equal(tooFew.subject, null);
  assert.equal(tooFew.sampleCount, 7);
  assert.deepEqual(tooFew.gaps.map((gap) => gap.code), [AWARENESS_INPUT_GAP.PRESENCE_SAMPLES_INSUFFICIENT]);

  // 非法结构/坏样本 ⇒ 结构化 INVALID_INPUT
  assert.throws(() => subjectOfUserPresence({ samples: null, now: 1 }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => subjectOfUserPresence({ samples: dense, now: -1 }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => subjectOfUserPresence({ samples: dense, now: 1, minSamples: 0 }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => subjectOfUserPresence({ samples: [1.5, ...dense], now: 1 }), (error) => error?.code === 'INVALID_INPUT');
});

test('subjectSamplesFromChatLog：只取 who=user 且 at 有限；缺文件空+gap；坏文件 fail-visible 不覆盖；不写盘', () => {
  const t = makeTemp();
  try {
    const missing = subjectSamplesFromChatLog({ runtimeDir: t.runtimeDir });
    assert.equal(missing.status, 'missing');
    assert.equal(missing.exists, false);
    assert.equal(missing.file, 'chat-log.json');
    assert.deepEqual(missing.samples, []);
    assert.deepEqual(missing.gaps.map((gap) => gap.code), [AWARENESS_INPUT_GAP.CHAT_LOG_MISSING]);
    assert.equal(existsSync(join(t.runtimeDir, 'chat-log.json')), false);

    writeChatLog(t.runtimeDir, [
      { at: 100, who: 'user', text: '你好' },
      { at: 200, who: 'her', text: '在' },
      { at: 300, who: 'teacher', text: '嗯' },
      { at: '400', who: 'user', text: '坏时刻' },
      { at: Number.NaN, who: 'user', text: 'NaN' },
      { at: 500, who: 'user', text: '再见' },
      null,
      { who: 'user' },
    ]);
    const before = snapshotTree(t.root);
    const ok = subjectSamplesFromChatLog({ runtimeDir: t.runtimeDir });
    assert.equal(ok.status, 'ok');
    assert.equal(ok.exists, true);
    assert.deepEqual(ok.samples, [100, 500]);
    assert.equal(ok.sampleCount, 2);
    assert.deepEqual(ok.gaps, []);
    assert.deepEqual(snapshotTree(t.root), before, '只读不得写盘/改 mtime');

    // 可选 readFile 注入
    const injected = subjectSamplesFromChatLog({
      runtimeDir: t.runtimeDir,
      readFile: () => JSON.stringify({ schema: 'chat-log/v1', lines: [{ at: 42, who: 'user' }] }),
    });
    assert.deepEqual(injected.samples, [42]);

    // 坏 JSON ⇒ FILE_CORRUPT，原字节不动
    writeFileSync(join(t.runtimeDir, 'chat-log.json'), '{bad json', 'utf8');
    assert.throws(
      () => subjectSamplesFromChatLog({ runtimeDir: t.runtimeDir }),
      (error) => error?.code === 'FILE_CORRUPT' && error?.stage === 'awareness-inputs',
    );
    assert.equal(readFileSync(join(t.runtimeDir, 'chat-log.json'), 'utf8'), '{bad json');

    // 未知 schema/坏 lines ⇒ FILE_CORRUPT
    writeChatLog(t.runtimeDir, [], 'chat-log/v0');
    assert.throws(() => subjectSamplesFromChatLog({ runtimeDir: t.runtimeDir }), (error) => error?.code === 'FILE_CORRUPT');
    writeFileSync(join(t.runtimeDir, 'chat-log.json'), JSON.stringify({ schema: 'chat-log/v1', lines: 'x' }), 'utf8');
    assert.throws(() => subjectSamplesFromChatLog({ runtimeDir: t.runtimeDir }), (error) => error?.code === 'FILE_CORRUPT');
  } finally {
    t.cleanup();
  }
});

test('axisValuesOfSnapshot：只读 P6/P7；缺轴/缺块/缺文件 null+gap；旧 13 轴不补造；坏文件 fail-visible', () => {
  const t = makeTemp();
  try {
    const missing = axisValuesOfSnapshot({ runtimeDir: t.runtimeDir });
    assert.equal(missing.status, 'missing');
    assert.equal(missing.exists, false);
    assert.equal(missing.P6, null);
    assert.equal(missing.P7, null);
    assert.deepEqual(missing.axisValues, { P6: null, P7: null });
    const missingCodes = missing.gaps.map((gap) => gap.code);
    assert.ok(missingCodes.includes(AWARENESS_INPUT_GAP.SNAPSHOT_MISSING));
    assert.ok(missingCodes.includes(AWARENESS_INPUT_GAP.AXIS_P6_MISSING));
    assert.ok(missingCodes.includes(AWARENESS_INPUT_GAP.AXIS_P7_MISSING));

    // 15 轴新档：两轴有限值原样返回
    writeSnapshot(t.runtimeDir, { version: 'init-params/v1', axisValues: { S1: 0, P6: 42, P7: -18 } });
    const before = snapshotTree(t.root);
    const ok = axisValuesOfSnapshot({ runtimeDir: t.runtimeDir });
    assert.equal(ok.status, 'ok');
    assert.equal(ok.P6, 42);
    assert.equal(ok.P7, -18);
    assert.deepEqual(ok.axisValues, { P6: 42, P7: -18 });
    assert.deepEqual(ok.gaps, []);
    assert.deepEqual(snapshotTree(t.root), before, '只读不得写盘/改 mtime');

    // 只有 P6：P7 null + 缺轴 gap
    writeSnapshot(t.runtimeDir, { version: 'init-params/v1', axisValues: { P6: 30 } });
    const onlyP6 = axisValuesOfSnapshot({ runtimeDir: t.runtimeDir });
    assert.equal(onlyP6.status, 'gap');
    assert.equal(onlyP6.P6, 30);
    assert.equal(onlyP6.P7, null);
    assert.deepEqual(onlyP6.gaps.map((gap) => gap.code), [AWARENESS_INPUT_GAP.AXIS_P7_MISSING]);

    // 旧 13 轴档案（只有 S/P1–P5）⇒ P6/P7 仍 null + 双缺轴 gap，不补造、不改写
    const legacyAxisValues = {
      S1: 1, S2: 2, S3: 3, S4: 4, S5: 5, S6: 6, S7: 7, S8: 8,
      P1: 1, P2: 2, P3: 3, P4: 4, P5: 5,
    };
    writeSnapshot(t.runtimeDir, { version: 'init-params/v1', axisValues: legacyAxisValues });
    const legacyBefore = readFileSync(join(t.runtimeDir, 'snapshot.json'), 'utf8');
    const legacy = axisValuesOfSnapshot({ runtimeDir: t.runtimeDir });
    assert.equal(legacy.status, 'gap');
    assert.equal(legacy.P6, null);
    assert.equal(legacy.P7, null);
    assert.deepEqual(legacy.gaps.map((gap) => gap.code), [
      AWARENESS_INPUT_GAP.AXIS_P6_MISSING,
      AWARENESS_INPUT_GAP.AXIS_P7_MISSING,
    ]);
    assert.equal(readFileSync(join(t.runtimeDir, 'snapshot.json'), 'utf8'), legacyBefore, '旧档不得被迁移写盘');

    // 缺 initParams / 缺 axisValues ⇒ null + gap
    writeSnapshot(t.runtimeDir);
    const noInit = axisValuesOfSnapshot({ runtimeDir: t.runtimeDir });
    assert.equal(noInit.P6, null);
    assert.equal(noInit.P7, null);
    assert.ok(noInit.gaps.some((gap) => gap.code === AWARENESS_INPUT_GAP.INIT_PARAMS_MISSING));
    writeSnapshot(t.runtimeDir, { version: 'init-params/v1' });
    const noValues = axisValuesOfSnapshot({ runtimeDir: t.runtimeDir });
    assert.equal(noValues.P6, null);
    assert.equal(noValues.P7, null);
    assert.ok(noValues.gaps.some((gap) => gap.code === AWARENESS_INPUT_GAP.AXIS_VALUES_MISSING));

    // 轴值非有限数 ⇒ null + invalid gap（不造值）
    writeSnapshot(t.runtimeDir, { axisValues: { P6: '42', P7: Number.NaN } });
    const invalidValues = axisValuesOfSnapshot({ runtimeDir: t.runtimeDir });
    assert.equal(invalidValues.P6, null);
    assert.equal(invalidValues.P7, null);
    assert.deepEqual(invalidValues.gaps.map((gap) => gap.code), [
      AWARENESS_INPUT_GAP.AXIS_P6_INVALID,
      AWARENESS_INPUT_GAP.AXIS_P7_INVALID,
    ]);

    // 坏 JSON/坏块 ⇒ FILE_CORRUPT，不覆盖
    writeFileSync(join(t.runtimeDir, 'snapshot.json'), '{bad', 'utf8');
    assert.throws(() => axisValuesOfSnapshot({ runtimeDir: t.runtimeDir }), (error) => error?.code === 'FILE_CORRUPT');
    assert.equal(readFileSync(join(t.runtimeDir, 'snapshot.json'), 'utf8'), '{bad');
    writeFileSync(join(t.runtimeDir, 'snapshot.json'), JSON.stringify({ initParams: [] }), 'utf8');
    assert.throws(() => axisValuesOfSnapshot({ runtimeDir: t.runtimeDir }), (error) => error?.code === 'FILE_CORRUPT');
    writeFileSync(join(t.runtimeDir, 'snapshot.json'), JSON.stringify({ initParams: { axisValues: [] } }), 'utf8');
    assert.throws(() => axisValuesOfSnapshot({ runtimeDir: t.runtimeDir }), (error) => error?.code === 'FILE_CORRUPT');

    // 可选 readFile 注入
    const injected = axisValuesOfSnapshot({
      runtimeDir: t.runtimeDir,
      readFile: () => JSON.stringify({ initParams: { axisValues: { P6: 7, P7: -7 } } }),
    });
    assert.deepEqual(injected.axisValues, { P6: 7, P7: -7 });
  } finally {
    t.cleanup();
  }
});

test('awarenessReading：subject 用 circadian 宽弱先验（非 chat-log 分布）、energy 用 P6；缺 P6/P7/offsets/inertia 记 gap 不造', () => {
  const t = makeTemp();
  try {
    // 8 条用户消息在 UTC 15 槽
    const sampleBase = Array.from({ length: 8 }, (_, i) => i + 15 * 3600);
    writeChatLog(t.runtimeDir, sampleBase.map((at) => ({ at, who: 'user', text: '在' })));
    writeSnapshot(t.runtimeDir, { axisValues: { P6: 100, P7: 40 } });
    // 醒来时刻放在 UTC 09 槽：其 ~6h 后正好到 UTC 15 槽（样本槽）；压力按 P2f 动态推进
    const wakeAt = 32410;
    const nowHigh = wakeAt + 6 * 3600;
    requestSleep({ runtimeDir: t.runtimeDir, at: wakeAt - 100, now: wakeAt - 100 });
    recordWorldWake({ runtimeDir: t.runtimeDir, at: wakeAt, now: wakeAt });
    settleWaking({ runtimeDir: t.runtimeDir, at: wakeAt, now: wakeAt });

    // now 在 15 槽：高在场 share=maxShare ⇒ subject 0.2；P6=100 推进压力较慢，6h 仍未达动态强睡阈值
    const high = awarenessReadingOfSleepState({
      runtimeDir: t.runtimeDir,
      now: nowHigh,
      subject: 0.2,
      energyAxis: 100,
      config: undefined,
    });
    assert.equal(high.status, 'resolved');
    assert.equal(high.inputs.energyAxis, 100);
    assert.equal(high.inputs.axisValues.P6, 100);
    assert.equal(high.inputs.axisValues.P7, 40);
    assert.equal(high.reading.value.forced, null);
    assert.ok(high.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.ENV_SENSITIVITY_SCALED));
    assert.ok(high.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.OFFSETS_CONSTRUCTED));
    assert.ok(high.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.CREED_OFFSET_NOT_WIRED));
    assert.ok(high.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.EMOTION_INPUT_GAP));
    assert.ok(high.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.INERTIA_NOT_FROM_MODEL));
    assert.ok(high.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.SUBJECT_EXPLICIT_NOT_DISTRIBUTION));
    assert.equal(high.gaps.some((gap) => gap.code === 'OFFSETS_NOT_WIRED' || gap.code === 'ENV_SENSITIVITY_NOT_WIRED'), false);

    // 去掉显式 subject/energyAxis：subject 走 circadian 宽弱先验（localHour 14.5 ⇒ 0.56）；P6=100 走快照缩放
    const derivedHigh = awarenessReadingOfSleepState({
      runtimeDir: t.runtimeDir,
      now: nowHigh,
      localHour: 14.5,
    });
    assert.equal(derivedHigh.status, 'resolved');
    assert.ok(Math.abs(derivedHigh.inputs.subject - 0.56) < 1e-12);
    assert.equal(derivedHigh.inputs.subjectSource, 'circadian');
    assert.equal(derivedHigh.inputs.subjectPriorApplied, true);
    assert.equal(derivedHigh.inputs.circadian.localHour, 14.5);
    assert.equal(derivedHigh.inputs.userPresence.share, 1, '用户在场分布仅独立观测（slot15 share=1）');
    assert.equal(derivedHigh.inputs.userPresence.maxShare, 1);
    assert.equal(derivedHigh.inputs.userPresence.slot, 15);
    assert.equal(derivedHigh.inputs.userPresence.sampleCount, 8);
    assert.equal(derivedHigh.inputs.energyAxis, 100);
    assert.equal(derivedHigh.inputs.axisSource, 'snapshot.initParams.axisValues.P6');
    assert.equal(derivedHigh.reading.value.forced, null);
    assert.deepEqual(derivedHigh.gaps.map((gap) => gap.code), [
      AWARENESS_READING_GAP.CIRCADIAN_PRIOR_CONSTRUCTED,
      AWARENESS_READING_GAP.OFFSETS_CONSTRUCTED,
      AWARENESS_READING_GAP.CREED_OFFSET_NOT_WIRED,
      AWARENESS_INPUT_GAP.WEATHER_INPUT_MISSING,
      AWARENESS_INPUT_GAP.EMOTION_INPUT_MISSING,
      AWARENESS_READING_GAP.ENV_SENSITIVITY_SCALED,
      AWARENESS_READING_GAP.EMOTION_INPUT_GAP,
      AWARENESS_READING_GAP.WAKE_KIND_MISSING,
      AWARENESS_READING_GAP.WAKE_ENERGY_MISSING,
      AWARENESS_READING_GAP.SLEEP_GUARDS_CONSTRUCTED,
      AWARENESS_READING_GAP.INERTIA_NOT_FROM_MODEL,
    ]);
    assert.deepEqual(derivedHigh.inputs.offsets, { weather: 0, emotion: 0, creedConflict: 0 });

    // now 在 14 槽（无样本）：userPresence share=0，但 subject 仍只由 circadian 决定（不因在场改变）
    const lowPresence = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 14 * 3600 + 60, localHour: 14.5 });
    assert.equal(lowPresence.status, 'resolved');
    assert.ok(Math.abs(lowPresence.inputs.subject - 0.56) < 1e-12);
    assert.equal(lowPresence.inputs.userPresence.share, 0);
    assert.equal(lowPresence.inputs.userPresence.slot, 14);

    // P6=-100：压力上升更快，~6h 后达动态强睡阈值 ⇒ 强制入睡；证明确实使用 P6 轴值推进压力
    writeSnapshot(t.runtimeDir, { axisValues: { P6: -100, P7: 40 } });
    const lowDerived = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: nowHigh, localHour: 14.5 });
    assert.equal(lowDerived.inputs.energyAxis, -100);
    assert.ok(Math.abs(lowDerived.inputs.subject - 0.56) < 1e-12);
    assert.equal(lowDerived.reading.value.forced, 'sleep');

    // 缺 P6：中性/不缩放 + gap（仍 resolved 因 subject 存在）
    writeSnapshot(t.runtimeDir, { axisValues: { P7: 40 } });
    const noP6 = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: nowHigh });
    assert.equal(noP6.status, 'resolved');
    assert.equal(noP6.inputs.energyAxis, null);
    assert.equal(noP6.inputs.axisValues.P6, null);
    assert.equal(noP6.inputs.axisValues.P7, 40);
    const noP6Codes = noP6.gaps.map((gap) => gap.code);
    assert.ok(noP6Codes.includes(AWARENESS_INPUT_GAP.AXIS_P6_MISSING));
    assert.ok(noP6Codes.includes(AWARENESS_READING_GAP.ENERGY_AXIS_MISSING));
    assert.ok(noP6Codes.includes(AWARENESS_READING_GAP.ENV_SENSITIVITY_SCALED));

    // 旧 13 轴档：P6/P7 均 null + gap，不补造；subject 仍来自 chat-log
    writeSnapshot(t.runtimeDir, { axisValues: { S1: 0, P1: 0 } });
    const legacy = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: nowHigh });
    assert.equal(legacy.status, 'resolved');
    assert.equal(legacy.inputs.axisValues.P6, null);
    assert.equal(legacy.inputs.axisValues.P7, null);
    const legacyCodes = legacy.gaps.map((gap) => gap.code);
    assert.ok(legacyCodes.includes(AWARENESS_INPUT_GAP.AXIS_P6_MISSING));
    assert.ok(legacyCodes.includes(AWARENESS_INPUT_GAP.AXIS_P7_MISSING));
    assert.ok(legacyCodes.includes(AWARENESS_READING_GAP.ENV_SENSITIVITY_AXIS_MISSING));
    assert.equal(legacyCodes.includes(AWARENESS_READING_GAP.ENV_SENSITIVITY_SCALED), false);

    // 显式 subject 覆盖：仍明示未由分布映射 gap
    const explicitSubject = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: nowHigh, subject: 0.7 });
    assert.equal(explicitSubject.status, 'resolved');
    assert.equal(explicitSubject.inputs.subject, 0.7);
    assert.equal(explicitSubject.inputs.subjectSource, 'explicit');
    assert.ok(explicitSubject.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.SUBJECT_EXPLICIT_NOT_DISTRIBUTION));
  } finally {
    t.cleanup();
  }
});

test('awarenessReading：无 chat-log 也有 circadian subject（不 undetermined）；样本不足不阻断；坏文件 fail-visible、只读零写入', () => {
  const t = makeTemp();
  try {
    // 缺 chat-log 且缺状态：subject 仍有 circadian 先验；undetermined 只因压力/债状态字段缺失
    const missingChat = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000, localHour: 2.5 });
    assert.equal(missingChat.status, 'undetermined');
    assert.equal(missingChat.reading, undefined);
    assert.ok(Math.abs(missingChat.inputs.subject - 0.74) < 1e-12, '无 chat-log 也有 circadian subject');
    assert.equal(missingChat.inputs.subjectSource, 'circadian');
    assert.equal(missingChat.inputs.userPresence.status, 'missing');
    assert.ok(missingChat.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.CIRCADIAN_PRIOR_CONSTRUCTED));
    assert.ok(missingChat.gaps.some((gap) => /sleepPressure/u.test(missingChat.reason)));
    assert.equal(missingChat.gaps.some((gap) => gap.code === AWARENESS_INPUT_GAP.CHAT_LOG_MISSING), false);
    assert.equal(existsSync(join(t.runtimeDir, 'chat-log.json')), false);
    assert.equal(existsSync(join(t.runtimeDir, 'xinyun')), false);

    // 样本不足（1 个用户样本 < 8）：userPresence 仅观测不足；reading 仍由 circadian subject resolved
    writeChatLog(t.runtimeDir, [{ at: 3600, who: 'user', text: '在' }]);
    writeSnapshot(t.runtimeDir, { axisValues: { P6: 0, P7: 0 } });
    requestSleep({ runtimeDir: t.runtimeDir, at: 50000, now: 50000 });
    const before = snapshotTree(t.root);
    const tooFew = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000 + 10, localHour: 2.5 });
    assert.equal(tooFew.status, 'resolved');
    assert.ok(Math.abs(tooFew.inputs.subject - 0.74) < 1e-12);
    assert.equal(tooFew.inputs.userPresence.status, 'insufficient');
    assert.ok(tooFew.inputs.userPresence.gaps.some((gap) => gap.code === AWARENESS_INPUT_GAP.PRESENCE_SAMPLES_INSUFFICIENT));
    assert.equal(tooFew.gaps.some((gap) => gap.code === AWARENESS_INPUT_GAP.PRESENCE_SAMPLES_INSUFFICIENT), false);
    assert.deepEqual(snapshotTree(t.root), before, '只读 reading 不得写盘/改 mtime');

    // 坏 chat-log ⇒ FILE_CORRUPT fail-visible，不覆盖
    writeFileSync(join(t.runtimeDir, 'chat-log.json'), '{bad', 'utf8');
    assert.throws(
      () => awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000 + 10 }),
      (error) => error?.code === 'FILE_CORRUPT',
    );
    assert.equal(readFileSync(join(t.runtimeDir, 'chat-log.json'), 'utf8'), '{bad');

    // 坏 snapshot ⇒ FILE_CORRUPT fail-visible
    writeChatLog(t.runtimeDir, Array.from({ length: 8 }, (_, i) => ({ at: i, who: 'user', text: '在' })));
    writeFileSync(join(t.runtimeDir, 'snapshot.json'), '{bad', 'utf8');
    assert.throws(
      () => awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000 + 10 }),
      (error) => error?.code === 'FILE_CORRUPT',
    );
    assert.equal(readFileSync(join(t.runtimeDir, 'snapshot.json'), 'utf8'), '{bad');

    // 源码面：awareness-inputs 不写盘/不读时钟/随机/模型；circadian 独立纯层
    const source = readFileSync(new URL('../lib/awareness-inputs.js', import.meta.url), 'utf8');
    for (const forbidden of ['writeFileSync', 'writeJsonAtomic', 'renameSync', 'mkdirSync', 'rmSync', 'Date.now', 'Math.random', 'createDshLlmPort']) {
      assert.equal(source.includes(forbidden), false, `awareness-inputs.js 不应含 ${forbidden}`);
    }
    assert.match(source, /CONSTRUCTED_MAPPING/u);
    assert.match(source, /不是所有者真值/u);
  } finally {
    t.cleanup();
  }
});

test('weatherOffsetOf：明示构造基值 + P7 只缩放天气；缺轴中性+gap；未登记词 0+gap；非法轴抛', () => {
  assert.equal(CONSTRUCTED_OFFSET_MAPPING.source, 'CONSTRUCTED_OFFSET_MAPPING');
  assert.equal(CONSTRUCTED_OFFSET_MAPPING.constructed, true);
  assert.match(CONSTRUCTED_OFFSET_MAPPING.notice, /不是所有者真值/u);
  assert.equal(CONSTRUCTED_OFFSET_MAPPING.weather['晴'], 0.04);
  assert.equal(CONSTRUCTED_OFFSET_MAPPING.weather.clear, 0.04);
  assert.equal(CONSTRUCTED_OFFSET_MAPPING.weather['阴'], -0.02);
  assert.equal(CONSTRUCTED_OFFSET_MAPPING.weather.cloudy, -0.02);
  for (const token of ['雨', '雪', 'rain', 'snow']) {
    assert.equal(CONSTRUCTED_OFFSET_MAPPING.weather[token], -0.06);
  }
  assert.equal(CONSTRUCTED_OFFSET_MAPPING.envSensitivityScale.gainPerUnit, 0.5);

  // P7=0 ⇒ scale=1；中英文 token 在同一构造表内，不冒充 owner 值
  for (const [token, base] of [
    ['晴', 0.04], ['clear', 0.04],
    ['阴', -0.02], ['cloudy', -0.02],
    ['雨', -0.06], ['雪', -0.06], ['rain', -0.06], ['snow', -0.06],
  ]) {
    const out = weatherOffsetOf({ weather: token, envSensitivityAxis: 0 });
    assert.equal(out.base, base, `${token} base`);
    assert.equal(out.scale, 1);
    assert.equal(out.offset, base);
    assert.equal(out.source, 'CONSTRUCTED_OFFSET_MAPPING');
    assert.equal(out.constructed, true);
    assert.deepEqual(out.gaps.map((gap) => gap.code), [AWARENESS_INPUT_GAP.OFFSET_MAPPING_CONSTRUCTED]);
    assert.match(out.gaps[0].message, /不是所有者真值/u);
  }

  // P7 缩放 = 1 + 0.5*(axis/100)；只作用于天气偏移
  const p7High = weatherOffsetOf({ weather: '晴', envSensitivityAxis: 100 });
  assert.equal(p7High.scale, 1.5);
  assert.ok(Math.abs(p7High.offset - 0.06) < 1e-12);
  const p7Low = weatherOffsetOf({ weather: '雨', envSensitivityAxis: -100 });
  assert.equal(p7Low.scale, 0.5);
  assert.ok(Math.abs(p7Low.offset - -0.03) < 1e-12);
  const p7Mid = weatherOffsetOf({ weather: '晴', envSensitivityAxis: 40 });
  assert.equal(p7Mid.scale, 1.2);
  assert.ok(Math.abs(p7Mid.offset - 0.048) < 1e-12);

  // 缺 P7 ⇒ 中性 scale=1 + ENV_SENSITIVITY_AXIS_MISSING gap（不造轴值）
  for (const envSensitivityAxis of [undefined, null]) {
    const noP7 = weatherOffsetOf({
      weather: '晴',
      ...(envSensitivityAxis === undefined ? {} : { envSensitivityAxis }),
    });
    assert.equal(noP7.scale, 1);
    assert.equal(noP7.offset, 0.04);
    assert.equal(noP7.envSensitivityAxis, null);
    assert.deepEqual(noP7.gaps.map((gap) => gap.code), [
      AWARENESS_INPUT_GAP.OFFSET_MAPPING_CONSTRUCTED,
      AWARENESS_INPUT_GAP.ENV_SENSITIVITY_AXIS_MISSING,
    ]);
  }

  // 未登记词（含未列入构造表的中文天气名/未知词）⇒ 0 + gap，不静默当 0 覆盖
  for (const weather of ['雾', '风暴', '多云', 'partly-cloudy']) {
    const unmapped = weatherOffsetOf({ weather, envSensitivityAxis: 100 });
    assert.equal(unmapped.base, 0);
    assert.equal(unmapped.offset, 0);
    assert.equal(unmapped.weather, null);
    assert.ok(unmapped.gaps.some((gap) => gap.code === AWARENESS_INPUT_GAP.WEATHER_TOKEN_UNMAPPED));
  }
  // 缺/空/非字符串天气 ⇒ 0 + WEATHER_INPUT_MISSING
  for (const weather of [undefined, null, '', 42]) {
    const missing = weatherOffsetOf({ weather, envSensitivityAxis: 0 });
    assert.equal(missing.offset, 0);
    assert.equal(missing.base, 0);
    assert.ok(missing.gaps.some((gap) => gap.code === AWARENESS_INPUT_GAP.WEATHER_INPUT_MISSING));
  }

  // P7 非法（越界/非数/字符串）⇒ 结构化 INVALID_INPUT；入参非对象同理
  for (const axis of [101, -101, Number.NaN, '50']) {
    assert.throws(
      () => weatherOffsetOf({ weather: '晴', envSensitivityAxis: axis }),
      (error) => error?.code === 'INVALID_INPUT' && error?.stage === 'awareness-inputs',
    );
  }
  assert.throws(() => weatherOffsetOf(null), (error) => error?.code === 'INVALID_INPUT');
});

test('emotionOffsetOf：明示构造正负维映射；缺维不补 0 给 0+gap；纯函数不读盘', () => {
  assert.deepEqual(CONSTRUCTED_OFFSET_MAPPING.emotion.positive, ['emo_joy', 'emo_acceptance']);
  assert.deepEqual(CONSTRUCTED_OFFSET_MAPPING.emotion.negative, ['emo_sadness', 'emo_fear', 'emo_anger']);
  assert.equal(CONSTRUCTED_OFFSET_MAPPING.emotion.divisor, 3);
  assert.equal(CONSTRUCTED_OFFSET_MAPPING.emotion.gain, 0.08);

  // 全正维：((1+1)-(0+0+0))/3*0.08；额外情绪维不参与
  const positive = emotionOffsetOf({
    emotion: {
      emo_joy: 1, emo_acceptance: 1, emo_sadness: 0, emo_fear: 0, emo_anger: 0,
      emo_disgust: 0.9, emo_relief: 0.8,
    },
  });
  assert.equal(positive.signedSum, 2 / 3);
  assert.ok(Math.abs(positive.offset - (2 / 3) * 0.08) < 1e-12);
  assert.ok(positive.offset > 0);
  assert.equal(positive.source, 'CONSTRUCTED_OFFSET_MAPPING');
  assert.equal(positive.constructed, true);
  assert.deepEqual(positive.gaps.map((gap) => gap.code), [AWARENESS_INPUT_GAP.OFFSET_MAPPING_CONSTRUCTED]);

  // 全负维：((0+0)-(1+1+1))/3*0.08 = -1*0.08
  const negative = emotionOffsetOf({
    emotion: { emo_joy: 0, emo_acceptance: 0, emo_sadness: 1, emo_fear: 1, emo_anger: 1 },
  });
  assert.equal(negative.signedSum, -1);
  assert.ok(Math.abs(negative.offset - -0.08) < 1e-12);
  assert.ok(negative.offset < 0);

  // 中性全 0 ⇒ 0；混合按公式
  const neutral = emotionOffsetOf({
    emotion: { emo_joy: 0, emo_acceptance: 0, emo_sadness: 0, emo_fear: 0, emo_anger: 0 },
  });
  assert.equal(neutral.offset, 0);
  const mixed = emotionOffsetOf({
    emotion: { emo_joy: 0.8, emo_acceptance: 0.2, emo_sadness: 0.1, emo_fear: 0.2, emo_anger: 0.1 },
  });
  assert.ok(Math.abs(mixed.offset - (((0.8 + 0.2) - (0.1 + 0.2 + 0.1)) / 3) * 0.08) < 1e-12);

  // 缺维不补 0：只给部分维 ⇒ 0 + gap（不拿 0 顶）
  const missingDims = emotionOffsetOf({
    emotion: { emo_joy: 1, emo_acceptance: 1, emo_sadness: 0 },
  });
  assert.equal(missingDims.offset, 0);
  assert.equal(missingDims.signedSum, null);
  assert.deepEqual(missingDims.gaps.map((gap) => gap.code), [
    AWARENESS_INPUT_GAP.OFFSET_MAPPING_CONSTRUCTED,
    AWARENESS_INPUT_GAP.EMOTION_DIM_MISSING,
  ]);
  assert.match(missingDims.gaps[1].message, /emo_fear/u);
  assert.match(missingDims.gaps[1].message, /emo_anger/u);
  assert.equal(missingDims.dims.emo_joy, 1);
  assert.equal(missingDims.dims.emo_fear, null);

  // 非有限维 ⇒ 0 + invalid gap
  const invalidDims = emotionOffsetOf({
    emotion: { emo_joy: '1', emo_acceptance: 1, emo_sadness: 0, emo_fear: Number.NaN, emo_anger: 0 },
  });
  assert.equal(invalidDims.offset, 0);
  assert.ok(invalidDims.gaps.some((gap) => gap.code === AWARENESS_INPUT_GAP.EMOTION_DIM_INVALID));

  // 缺情绪输入 ⇒ 0 + EMOTION_INPUT_MISSING；显式坏形状 ⇒ INVALID_INPUT
  for (const input of [{}, { emotion: null }]) {
    const missing = emotionOffsetOf(input);
    assert.equal(missing.offset, 0);
    assert.equal(missing.signedSum, null);
    assert.ok(missing.gaps.some((gap) => gap.code === AWARENESS_INPUT_GAP.EMOTION_INPUT_MISSING));
  }
  assert.throws(() => emotionOffsetOf({ emotion: [] }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => emotionOffsetOf({ emotion: 'x' }), (error) => error?.code === 'INVALID_INPUT');
  assert.throws(() => emotionOffsetOf(null), (error) => error?.code === 'INVALID_INPUT');

  // 源码面：纯函数不读盘/不写盘/不读时钟/随机/模型
  const source = readFileSync(new URL('../lib/awareness-inputs.js', import.meta.url), 'utf8');
  for (const forbidden of ['writeFileSync', 'writeJsonAtomic', 'renameSync', 'mkdirSync', 'rmSync', 'Date.now', 'Math.random', 'createDshLlmPort']) {
    assert.equal(source.includes(forbidden), false, `awareness-inputs.js 不应含 ${forbidden}`);
  }
});

test('awarenessOffsetsOfSnapshot：只读快照 world.weather/character.emotion/P7；缺项gap/坏文件fail-visible；不写盘', () => {
  const t = makeTemp();
  try {
    // 完整快照：weather='雨'、P7=50、情绪正负齐全
    writeFileSync(join(t.runtimeDir, 'snapshot.json'), JSON.stringify({
      schema: 'snapshot/1',
      world: { weather: '雨' },
      character: {
        emotion: {
          emo_joy: 0.8, emo_acceptance: 0.2,
          emo_sadness: 0.1, emo_fear: 0.2, emo_anger: 0.1,
        },
      },
      initParams: { version: 'init-params/v1', axisValues: { P6: 10, P7: 50 } },
    }), 'utf8');
    const before = snapshotTree(t.root);
    const ok = awarenessOffsetsOfSnapshot({ runtimeDir: t.runtimeDir });
    assert.equal(ok.status, 'ok');
    assert.equal(ok.exists, true);
    assert.equal(ok.file, 'snapshot.json');
    assert.equal(ok.offsets.creedConflict, 0);
    assert.ok(Math.abs(ok.offsets.weather - (-0.06 * 1.25)) < 1e-12);
    assert.ok(Math.abs(ok.offsets.emotion - (((0.8 + 0.2) - (0.1 + 0.2 + 0.1)) / 3) * 0.08) < 1e-12);
    assert.equal(ok.parts.weather.base, -0.06);
    assert.equal(ok.parts.weather.scale, 1.25);
    assert.equal(ok.parts.weather.envSensitivityAxis, 50);
    assert.equal(ok.parts.emotion.dims.emo_joy, 0.8);
    assert.deepEqual(ok.gaps.map((gap) => gap.code), [
      AWARENESS_INPUT_GAP.OFFSETS_CONSTRUCTED,
      AWARENESS_INPUT_GAP.CREED_OFFSET_NOT_WIRED,
    ]);
    assert.match(ok.gaps[0].message, /不是所有者真值/u);
    assert.match(ok.gaps[1].message, /信条冲突 provider 尚未接入/u);
    assert.deepEqual(snapshotTree(t.root), before, '只读快照偏移不得写盘/改 mtime');

    // 可选 readFile 注入
    const injected = awarenessOffsetsOfSnapshot({
      runtimeDir: t.runtimeDir,
      readFile: () => JSON.stringify({
        world: { weather: '晴' },
        character: { emotion: { emo_joy: 1, emo_acceptance: 0, emo_sadness: 0, emo_fear: 0, emo_anger: 0 } },
        initParams: { axisValues: { P7: 0 } },
      }),
    });
    assert.equal(injected.status, 'ok');
    assert.equal(injected.offsets.weather, 0.04);

    // 缺快照 ⇒ missing + gaps，offsets 全 0，不创建文件
    const missingDir = makeTemp();
    try {
      const missing = awarenessOffsetsOfSnapshot({ runtimeDir: missingDir.runtimeDir });
      assert.equal(missing.status, 'missing');
      assert.equal(missing.exists, false);
      assert.deepEqual(missing.offsets, { weather: 0, emotion: 0, creedConflict: 0 });
      const missingCodes = missing.gaps.map((gap) => gap.code);
      for (const code of [
        AWARENESS_INPUT_GAP.OFFSETS_CONSTRUCTED,
        AWARENESS_INPUT_GAP.CREED_OFFSET_NOT_WIRED,
        AWARENESS_INPUT_GAP.SNAPSHOT_MISSING,
        AWARENESS_INPUT_GAP.WEATHER_INPUT_MISSING,
        AWARENESS_INPUT_GAP.EMOTION_INPUT_MISSING,
        AWARENESS_INPUT_GAP.ENV_SENSITIVITY_AXIS_MISSING,
      ]) {
        assert.ok(missingCodes.includes(code), `missing gaps 应含 ${code}`);
      }
      assert.equal(existsSync(join(missingDir.runtimeDir, 'snapshot.json')), false);
    } finally {
      missingDir.cleanup();
    }

    // 缺 P7 / 缺情绪维 ⇒ 中性/0 + gap（绝不补造）
    writeFileSync(join(t.runtimeDir, 'snapshot.json'), JSON.stringify({
      world: { weather: '晴' },
      character: { emotion: { emo_joy: 1, emo_acceptance: 1 } },
      initParams: { axisValues: { P6: 0 } },
    }), 'utf8');
    const partial = awarenessOffsetsOfSnapshot({ runtimeDir: t.runtimeDir });
    assert.equal(partial.status, 'gap');
    assert.ok(Math.abs(partial.offsets.weather - 0.04) < 1e-12, '缺 P7 中性缩放 1');
    assert.equal(partial.offsets.emotion, 0, '缺情绪维不补 0 顶');
    assert.equal(partial.parts.weather.scale, 1);
    assert.equal(partial.parts.weather.envSensitivityAxis, null);
    const partialCodes = partial.gaps.map((gap) => gap.code);
    assert.ok(partialCodes.includes(AWARENESS_INPUT_GAP.ENV_SENSITIVITY_AXIS_MISSING));
    assert.ok(partialCodes.includes(AWARENESS_INPUT_GAP.EMOTION_DIM_MISSING));
    assert.equal(partialCodes.includes(AWARENESS_INPUT_GAP.WEATHER_INPUT_MISSING), false);

    // P7 非法 ⇒ AXIS_P7_INVALID gap + 中性 1（不补造）
    writeFileSync(join(t.runtimeDir, 'snapshot.json'), JSON.stringify({
      world: { weather: '晴' },
      character: { emotion: { emo_joy: 0, emo_acceptance: 0, emo_sadness: 0, emo_fear: 0, emo_anger: 0 } },
      initParams: { axisValues: { P7: '50' } },
    }), 'utf8');
    const badP7 = awarenessOffsetsOfSnapshot({ runtimeDir: t.runtimeDir });
    assert.equal(badP7.offsets.weather, 0.04);
    assert.equal(badP7.parts.weather.scale, 1);
    assert.ok(badP7.gaps.some((gap) => gap.code === AWARENESS_INPUT_GAP.AXIS_P7_INVALID));

    // 坏 JSON / 坏形状 ⇒ FILE_CORRUPT，不覆盖
    writeFileSync(join(t.runtimeDir, 'snapshot.json'), '{bad', 'utf8');
    assert.throws(() => awarenessOffsetsOfSnapshot({ runtimeDir: t.runtimeDir }), (error) => error?.code === 'FILE_CORRUPT');
    assert.equal(readFileSync(join(t.runtimeDir, 'snapshot.json'), 'utf8'), '{bad');
    const corruptShapes = [
      { world: [] },
      { character: [] },
      { character: { emotion: [] } },
      { initParams: [] },
      { initParams: { axisValues: [] } },
    ];
    for (const shape of corruptShapes) {
      writeFileSync(join(t.runtimeDir, 'snapshot.json'), JSON.stringify(shape), 'utf8');
      assert.throws(
        () => awarenessOffsetsOfSnapshot({ runtimeDir: t.runtimeDir }),
        (error) => error?.code === 'FILE_CORRUPT' && error?.stage === 'awareness-inputs',
      );
    }
  } finally {
    t.cleanup();
  }
});

test('awarenessReading：offsets 走快照明示构造映射 + P7 只缩放天气；gaps 明示构造/缺项；不写盘', () => {
  const t = makeTemp();
  try {
    // 8 条用户样本都落在 UTC 13 槽（仅独立观测）；now=50010 用 localHour 14.5 ⇒ circadian subject 0.56
    const samples = Array.from({ length: 8 }, (_, i) => i + 13 * 3600);
    writeChatLog(t.runtimeDir, samples.map((at) => ({ at, who: 'user', text: '在' })));
    writeFileSync(join(t.runtimeDir, 'snapshot.json'), JSON.stringify({
      schema: 'snapshot/1',
      world: { weather: '晴' },
      character: {
        emotion: { emo_joy: 1, emo_acceptance: 1, emo_sadness: 0, emo_fear: 0, emo_anger: 0 },
      },
      initParams: { version: 'init-params/v1', axisValues: { P6: 0, P7: 100 } },
    }), 'utf8');
    requestSleep({ runtimeDir: t.runtimeDir, at: 50000, now: 50000 });
    const before = snapshotTree(t.root);

    const reading = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000 + 10, localHour: 14.5 });
    assert.equal(reading.status, 'resolved');
    assert.ok(Math.abs(reading.inputs.subject - 0.56) < 1e-12);
    assert.equal(reading.inputs.offsets.weather, 0.06, '晴 0.04 × P7=100 缩放 1.5');
    assert.ok(Math.abs(reading.inputs.offsets.emotion - (2 / 3) * 0.08) < 1e-12);
    assert.equal(reading.inputs.offsets.creedConflict, 0);
    assert.equal(reading.inputs.offsetsParts.weather.base, 0.04);
    assert.equal(reading.inputs.offsetsParts.weather.scale, 1.5);
    assert.equal(reading.inputs.offsetsParts.weather.token, '晴');
    assert.equal(reading.inputs.offsetsParts.weather.envSensitivityAxis, 100);
    assert.equal(reading.inputs.offsetsParts.creedConflict.offset, 0);
    assert.equal(reading.inputs.offsetsParts.creedConflict.wired, false);
    assert.equal(reading.inputs.offsetsParts.emotion.dims.emo_joy, 1);
    const expectedContinuous = 0.56 + 0.06 + (2 / 3) * 0.08;
    assert.ok(Math.abs(reading.reading.value.continuous - expectedContinuous) < 1e-12);
    assert.ok(Math.abs(reading.reading.value.parts.weather - 0.06) < 1e-12);
    assert.ok(Math.abs(reading.reading.value.parts.emotion - (2 / 3) * 0.08) < 1e-12);
    assert.equal(reading.reading.value.parts.creedConflict, 0);
    assert.deepEqual(reading.gaps.map((gap) => gap.code), [
      AWARENESS_READING_GAP.CIRCADIAN_PRIOR_CONSTRUCTED,
      AWARENESS_READING_GAP.OFFSETS_CONSTRUCTED,
      AWARENESS_READING_GAP.CREED_OFFSET_NOT_WIRED,
      AWARENESS_READING_GAP.ENV_SENSITIVITY_SCALED,
      AWARENESS_READING_GAP.WAKE_KIND_MISSING,
      AWARENESS_READING_GAP.WAKE_ENERGY_MISSING,
      AWARENESS_READING_GAP.SLEEP_GUARDS_CONSTRUCTED,
      AWARENESS_READING_GAP.INERTIA_NOT_FROM_MODEL,
    ]);
    assert.deepEqual(snapshotTree(t.root), before, '只读 reading 不得写盘/改 mtime');

    // P7 缺失（旧 13 轴）：天气缩放中性 1 + ENV_SENSITIVITY_AXIS_MISSING；情绪偏移仍生效
    writeFileSync(join(t.runtimeDir, 'snapshot.json'), JSON.stringify({
      world: { weather: '晴' },
      character: {
        emotion: { emo_joy: 1, emo_acceptance: 1, emo_sadness: 0, emo_fear: 0, emo_anger: 0 },
      },
      initParams: { axisValues: { P6: 0 } },
    }), 'utf8');
    const noP7 = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000 + 10, localHour: 14.5 });
    assert.equal(noP7.inputs.offsets.weather, 0.04);
    assert.equal(noP7.inputs.offsetsParts.weather.scale, 1);
    const noP7Codes = noP7.gaps.map((gap) => gap.code);
    assert.ok(noP7Codes.includes(AWARENESS_READING_GAP.ENV_SENSITIVITY_AXIS_MISSING));
    assert.equal(noP7Codes.includes(AWARENESS_READING_GAP.ENV_SENSITIVITY_SCALED), false);
    assert.ok(noP7Codes.includes(AWARENESS_READING_GAP.INERTIA_NOT_FROM_MODEL));

    // 缺情绪维：情绪偏移 0 + EMOTION_INPUT_GAP（不补 0 顶）；天气仍映射
    writeFileSync(join(t.runtimeDir, 'snapshot.json'), JSON.stringify({
      world: { weather: '晴' },
      character: { emotion: { emo_joy: 1 } },
      initParams: { axisValues: { P7: 0 } },
    }), 'utf8');
    const emotionGap = awarenessReadingOfSleepState({ runtimeDir: t.runtimeDir, now: 50000 + 10, localHour: 14.5 });
    assert.equal(emotionGap.inputs.offsets.emotion, 0);
    assert.equal(emotionGap.inputs.offsets.weather, 0.04);
    assert.ok(emotionGap.gaps.some((gap) => gap.code === AWARENESS_READING_GAP.EMOTION_INPUT_GAP));
    assert.ok(emotionGap.gaps.some((gap) => gap.code === AWARENESS_INPUT_GAP.EMOTION_DIM_MISSING));
  } finally {
    t.cleanup();
  }
});
