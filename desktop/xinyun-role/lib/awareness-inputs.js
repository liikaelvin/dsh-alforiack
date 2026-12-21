/**
 * lib/awareness-inputs.js —— 觉醒度输入提供者（P2d）
 *
 * 三段只读输入，全部是明示构造/只读，不冒充所有者真值：
 *  1. `subjectOfUserPresence({samples, now, minSamples?})`：复用 compiled
 *     `core/numeric/presence-distribution.js:presenceDistributionOf` 算日内 24 槽分布，
 *     取当前 UTC 槽的 share；用**明示构造映射** `subject = clamp(0.2 + 0.9*(1 - share/maxShare), 0.2, 1.1)`
 *     （高在场 share ⇒ 低睡意主体；`source:'CONSTRUCTED_MAPPING'`）。`minSamples` 缺省 `8`
 *     （明示构造阈值，可显式传入）；空样本/不足门槛/`maxShare=0` ⇒ `subject:null` + gap，不造值。
 *     纯函数：不读盘、不写盘、不读时钟/随机/模型。
 *  2. `subjectSamplesFromChatLog({runtimeDir, io?, readFile?})`：只读 `<runtimeDir>/chat-log.json`
 *     （`chat-log/v1`），只取 `who==='user'` 且 `at` 有限的时刻；缺文件 ⇒ 空样本 + `CHAT_LOG_MISSING`；
 *     坏文件/坏形状 ⇒ 结构化 `FILE_CORRUPT`（fail-visible，不覆盖）；不写盘。
 *  3. `axisValuesOfSnapshot({runtimeDir, io?, readFile?})`：只读 `<runtimeDir>/snapshot.json`
 *     的 `initParams.axisValues`，返回 `P6`（精力）/`P7`（环境敏感度）；缺快照/缺 initParams/
 *     缺 axisValues/缺轴 ⇒ 对应 null + gap；坏文件/坏形状 ⇒ `FILE_CORRUPT`；不写盘、不补造、
 *     不迁移旧 13 轴（旧档没有 P6/P7 ⇒ 仍是 null + gap）。
 *  4. `weatherOffsetOf({weather, envSensitivityAxis})`：纯函数，按**明示构造映射**
 *     `CONSTRUCTED_OFFSET_MAPPING` 得天气基值（晴/clear +0.04、阴/cloudy -0.02、
 *     雨/雪/rain/snow -0.06；未登记/缺失 token ⇒ 0 + gap），再按 P7 明示构造缩放
 *     `scale = 1 + 0.5*(axis/100)`（缺 P7 ⇒ 中性 1 + gap；电子轴非法 ⇒ INVALID_INPUT）。
 *  5. `emotionOffsetOf({emotion})`：纯函数，按明示构造映射
 *     `((emo_joy+emo_acceptance)-(emo_sadness+emo_fear+emo_anger))/3 * 0.08`；
 *     缺维/非有限 ⇒ 0 + gap（不补 0 顶）；纯函数不读盘。
 *  6. `awarenessOffsetsOfSnapshot({runtimeDir, io?, readFile?})`：只读快照的
 *     `world.weather`、`character.emotion`、`initParams.axisValues.P7`，返回
 *     `{offsets:{weather,emotion,creedConflict:0}, parts, gaps:[OFFSETS_CONSTRUCTED, ...]}`；
 *     缺快照/缺值给 gap，坏文件/坏形状 `FILE_CORRUPT`；绝不补造 P7/emotion 值、不写盘。
 *     注意：映射是**显式可替换的构造映射，不是所有者真值**；信条矛盾仍缺口。
 */
import { join } from 'node:path';

import { readJsonFile, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { loadSync } from './lazy-load.js';
import { XinyunError } from './errors.js';

const PRESENCE_DISTRIBUTION_MODULE = '../../../app/dist/core/numeric/presence-distribution.js';
const SECONDS_PER_DAY = 86_400;
const SECONDS_PER_SLOT = 3_600;

export const CHAT_LOG_FILE = 'chat-log.json';
export const CHAT_LOG_SCHEMA = 'chat-log/v1';
export const SNAPSHOT_FILE = 'snapshot.json';
export const AXIS_P6 = 'P6';
export const AXIS_P7 = 'P7';

/** 构造映射参数（明示 CONSTRUCTED，不是所有者真值）。 */
export const CONSTRUCTED_SUBJECT_MAPPING = Object.freeze({
  source: 'CONSTRUCTED_MAPPING',
  constructed: true,
  notice: 'CONSTRUCTED_MAPPING：明示构造的在场时段分布→觉醒度主体映射（高在场→低睡意），不是所有者真值',
  formula: 'subject = clamp(0.2 + 0.9 * (1 - share / maxShare), 0.2, 1.1)',
  base: 0.2,
  span: 0.9,
  minSubject: 0.2,
  maxSubject: 1.1,
  defaultMinSamples: 8,
});

/** 天气/情绪→觉醒度偏移的明示构造映射（可显式替换；不是所有者真值）。 */
export const CONSTRUCTED_OFFSET_MAPPING = Object.freeze({
  source: 'CONSTRUCTED_OFFSET_MAPPING',
  constructed: true,
  notice: 'CONSTRUCTED_OFFSET_MAPPING：明示构造的天气/情绪→觉醒度偏移映射，不是所有者真值，可显式替换',
  weather: Object.freeze({
    '晴': 0.04, clear: 0.04,
    '阴': -0.02, cloudy: -0.02,
    '雨': -0.06, '雪': -0.06, rain: -0.06, snow: -0.06,
  }),
  weatherUnmappedBase: 0,
  envSensitivityScale: Object.freeze({
    axisMin: -100,
    axisMax: 100,
    gainPerUnit: 0.5,
    neutral: 1,
    formula: 'scale = 1 + 0.5 * (axis / 100)',
    scope: '只缩放天气偏移',
  }),
  emotion: Object.freeze({
    positive: Object.freeze(['emo_joy', 'emo_acceptance']),
    negative: Object.freeze(['emo_sadness', 'emo_fear', 'emo_anger']),
    dims: Object.freeze(['emo_joy', 'emo_acceptance', 'emo_sadness', 'emo_fear', 'emo_anger']),
    divisor: 3,
    gain: 0.08,
    formula: '((emo_joy+emo_acceptance)-(emo_sadness+emo_fear+emo_anger))/3 * 0.08',
  }),
  creedConflict: 0,
});

export const AWARENESS_INPUT_GAP = Object.freeze({
  PRESENCE_SAMPLES_MISSING: 'PRESENCE_SAMPLES_MISSING',
  PRESENCE_SAMPLES_INSUFFICIENT: 'PRESENCE_SAMPLES_INSUFFICIENT',
  PRESENCE_MAX_SHARE_ZERO: 'PRESENCE_MAX_SHARE_ZERO',
  SUBJECT_MAPPING_CONSTRUCTED: 'SUBJECT_MAPPING_CONSTRUCTED',
  CHAT_LOG_MISSING: 'CHAT_LOG_MISSING',
  SNAPSHOT_MISSING: 'SNAPSHOT_MISSING',
  INIT_PARAMS_MISSING: 'INIT_PARAMS_MISSING',
  AXIS_VALUES_MISSING: 'AXIS_VALUES_MISSING',
  AXIS_P6_MISSING: 'AXIS_P6_MISSING',
  AXIS_P7_MISSING: 'AXIS_P7_MISSING',
  AXIS_P6_INVALID: 'AXIS_P6_INVALID',
  AXIS_P7_INVALID: 'AXIS_P7_INVALID',
  OFFSET_MAPPING_CONSTRUCTED: 'OFFSET_MAPPING_CONSTRUCTED',
  OFFSETS_CONSTRUCTED: 'OFFSETS_CONSTRUCTED',
  CREED_OFFSET_NOT_WIRED: 'CREED_OFFSET_NOT_WIRED',
  WEATHER_INPUT_MISSING: 'WEATHER_INPUT_MISSING',
  WEATHER_TOKEN_UNMAPPED: 'WEATHER_TOKEN_UNMAPPED',
  ENV_SENSITIVITY_AXIS_MISSING: 'ENV_SENSITIVITY_AXIS_MISSING',
  EMOTION_INPUT_MISSING: 'EMOTION_INPUT_MISSING',
  EMOTION_DIM_MISSING: 'EMOTION_DIM_MISSING',
  EMOTION_DIM_INVALID: 'EMOTION_DIM_INVALID',
});

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

function fail(code, message, detail) {
  throw new XinyunError(code, `[awareness-inputs] ${message}`, {
    stage: 'awareness-inputs',
    retryable: false,
    ...(detail === undefined ? {} : { detail }),
  });
}

function gapOf(code, message) {
  return { code, message };
}

function requireRuntimeDir(value) {
  if (!isNonEmptyText(value)) {
    fail('INVALID_INPUT', 'runtimeDir 必须显式传入（不允许依赖 cwd）');
  }
  return value.trim();
}

function loadPresenceDistribution() {
  try {
    return loadSync(PRESENCE_DISTRIBUTION_MODULE);
  } catch (error) {
    const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'LOAD_FAILED';
    fail('AWARENESS_COMPILED_MISSING', `缺已编译旧模块（presence-distribution）：${PRESENCE_DISTRIBUTION_MODULE}（${code}）；不复制算式，先构建 app/dist`);
  }
}

function parseJsonOrCorrupt(text, runtimeDir, label) {
  try {
    return JSON.parse(text.replace(/^\uFEFF/u, ''));
  } catch (error) {
    const raw = (error instanceof Error ? error.message : String(error)).replaceAll(runtimeDir, '<runtimeDir>');
    fail('FILE_CORRUPT', `${label} 不是合法 JSON：${raw}`);
  }
}

function readJsonInputFile(file, runtimeDir, label, input) {
  if (input && typeof input.readFile === 'function') {
    let text;
    try {
      text = input.readFile(file);
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).replaceAll(runtimeDir, '<runtimeDir>');
      fail('FILE_CORRUPT', `${label} 读不出来：${message}`);
    }
    if (text === null || text === undefined) return null;
    return parseJsonOrCorrupt(String(text), runtimeDir, label);
  }
  const io = input.io ?? NODE_IO;
  let raw;
  try {
    raw = readJsonFile(file, io);
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).replaceAll(runtimeDir, '<runtimeDir>');
    fail('FILE_CORRUPT', `${label} 不是合法 JSON：${message}`);
  }
  return raw;
}

/* ───────────────────────── 1. 在场时段分布 → 构造主体值（纯函数） ───────────────────────── */

/**
 * 由用户在场样本（epoch 秒）计算觉醒度主体构造值。
 * - `minSamples` 缺省 `CONSTRUCTED_SUBJECT_MAPPING.defaultMinSamples`（8，构造阈值；可显式传入）。
 * - 样本为空/不足门槛/`maxShare=0` ⇒ `{subject:null, share:null, maxShare:null, slot, sampleCount, gaps}`，不造值；
 * - 否则 `subject = clamp(0.2 + 0.9*(1 - share/maxShare), 0.2, 1.1)`，`gaps` 含 `SUBJECT_MAPPING_CONSTRUCTED`（明示构造映射）。
 * - 纯函数：无盘/无时钟/无随机/无模型；非法结构入参抛 `INVALID_INPUT`。
 */
export function subjectOfUserPresence(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'subjectOfUserPresence 需要对象入参 {samples, now, minSamples?}');
  const { samples, now } = input;
  if (!Array.isArray(samples)) {
    fail('INVALID_INPUT', 'samples 必须是 epoch 秒数组（无默认值）');
  }
  if (!isFiniteNumber(now) || now < 0) {
    fail('INVALID_INPUT', `now 必须是 ≥0 的有限 epoch 秒（实得 ${JSON.stringify(now) ?? 'undefined'}）`);
  }
  const minSamples = input.minSamples === undefined || input.minSamples === null
    ? CONSTRUCTED_SUBJECT_MAPPING.defaultMinSamples
    : input.minSamples;
  if (!Number.isInteger(minSamples) || minSamples < 1) {
    fail('INVALID_INPUT', `minSamples 必须是 ≥1 的整数（实得 ${JSON.stringify(minSamples) ?? 'undefined'}）；缺省构造阈值为 8`);
  }
  const slot = Math.floor((now % SECONDS_PER_DAY) / SECONDS_PER_SLOT);
  const sampleCount = samples.length;
  if (sampleCount === 0) {
    return {
      subject: null,
      share: null,
      maxShare: null,
      slot,
      sampleCount,
      gaps: [gapOf(AWARENESS_INPUT_GAP.PRESENCE_SAMPLES_MISSING, '在场时段样本为空 ⇒ 不编分布、不造 subject')],
    };
  }
  if (sampleCount < minSamples) {
    return {
      subject: null,
      share: null,
      maxShare: null,
      slot,
      sampleCount,
      gaps: [gapOf(
        AWARENESS_INPUT_GAP.PRESENCE_SAMPLES_INSUFFICIENT,
        `在场时段样本不足：${String(sampleCount)} < minSamples=${String(minSamples)}（构造阈值，缺依据不造 subject）`,
      )],
    };
  }

  let distribution;
  try {
    distribution = loadPresenceDistribution().presenceDistributionOf({ samples, minSamples });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fail('INVALID_INPUT', `在场时段样本无法分布：${message}`);
  }
  const shares = distribution.shares;
  const maxShare = Math.max(...shares);
  if (!isFiniteNumber(maxShare) || maxShare <= 0) {
    return {
      subject: null,
      share: null,
      maxShare: null,
      slot,
      sampleCount,
      gaps: [gapOf(AWARENESS_INPUT_GAP.PRESENCE_MAX_SHARE_ZERO, '在场时段分布 maxShare 为 0 ⇒ 无法归一，不造 subject')],
    };
  }
  const share = shares[slot];
  const { base, span, minSubject, maxSubject } = CONSTRUCTED_SUBJECT_MAPPING;
  const raw = base + span * (1 - share / maxShare);
  const subject = Math.min(maxSubject, Math.max(minSubject, raw));
  return {
    subject,
    share,
    maxShare,
    slot,
    sampleCount,
    gaps: [gapOf(
      AWARENESS_INPUT_GAP.SUBJECT_MAPPING_CONSTRUCTED,
      `subject=${String(subject)} 由在场时段分布明示构造映射得出（${CONSTRUCTED_SUBJECT_MAPPING.formula}；CONSTRUCTED_MAPPING，不是所有者真值）：share=${String(share)}, maxShare=${String(maxShare)}, slot=${String(slot)}`,
    )],
  };
}

/* ───────────────────────── 2. 读 chat-log 用户样本（只读） ───────────────────────── */

/**
 * 只读 `<runtimeDir>/chat-log.json`，取 `who==='user'` 且 `at` 有限的时刻样本。
 * - 缺文件 ⇒ `{status:'missing', exists:false, file:'chat-log.json', samples:[], sampleCount:0, gaps:[CHAT_LOG_MISSING]}`；
 * - 坏 JSON/坏形状/未知 schema ⇒ 抛结构化 `FILE_CORRUPT`（不覆盖、不清空）；
 * - 不写盘；可选 `io`/`readFile` 注入便于测试。
 */
export function subjectSamplesFromChatLog(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'subjectSamplesFromChatLog 需要对象入参 {runtimeDir, io?, readFile?}');
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const file = join(runtimeDir, CHAT_LOG_FILE);
  const raw = readJsonInputFile(file, runtimeDir, 'chat-log.json', input);
  if (raw === null) {
    return {
      status: 'missing',
      exists: false,
      file: CHAT_LOG_FILE,
      samples: [],
      sampleCount: 0,
      gaps: [gapOf(AWARENESS_INPUT_GAP.CHAT_LOG_MISSING, 'chat-log.json 缺失 ⇒ 无用户在场样本，不造样本')],
    };
  }
  if (!isRecord(raw)) fail('FILE_CORRUPT', 'chat-log.json 顶层不是 JSON 对象');
  if (raw.schema !== CHAT_LOG_SCHEMA) {
    fail('FILE_CORRUPT', `chat-log.json schema 不符（收到 ${JSON.stringify(raw.schema) ?? 'undefined'}，期望 ${CHAT_LOG_SCHEMA}）`);
  }
  if (!Array.isArray(raw.lines)) fail('FILE_CORRUPT', 'chat-log.json 缺 lines 数组');
  const samples = [];
  for (const row of raw.lines) {
    if (!isRecord(row)) continue;
    if (row.who !== 'user') continue;
    if (!isFiniteNumber(row.at)) continue;
    samples.push(row.at);
  }
  return {
    status: 'ok',
    exists: true,
    file: CHAT_LOG_FILE,
    samples,
    sampleCount: samples.length,
    gaps: [],
  };
}

/* ───────────────────────── 3. 读快照 P6/P7 轴值（只读） ───────────────────────── */

/**
 * 只读 `<runtimeDir>/snapshot.json` 的 `initParams.axisValues`，返回 P6（精力）/P7（环境敏感度）。
 * - 缺文件/缺 initParams/缺 axisValues/缺轴 ⇒ 对应 null + gap（不补造、不迁移旧 13 轴）；
 * - 坏 JSON/坏形状（initParams/axisValues 非对象）⇒ 结构化 `FILE_CORRUPT`（fail-visible）；
 * - 旧 13 轴档没有 P6/P7 ⇒ 两轴 null + 缺轴 gap，不写入、不补值；
 * - 不写盘；可选 `io`/`readFile` 注入便于测试。
 */
export function axisValuesOfSnapshot(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'axisValuesOfSnapshot 需要对象入参 {runtimeDir, io?, readFile?}');
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const file = join(runtimeDir, SNAPSHOT_FILE);
  const raw = readJsonInputFile(file, runtimeDir, 'snapshot.json', input);
  const gaps = [];
  if (raw === null) {
    gaps.push(gapOf(AWARENESS_INPUT_GAP.SNAPSHOT_MISSING, 'snapshot.json 缺失 ⇒ 无 initParams.axisValues，不造轴值'));
    gaps.push(gapOf(AWARENESS_INPUT_GAP.AXIS_P6_MISSING, 'P6 精力轴缺失 ⇒ null（不补造）'));
    gaps.push(gapOf(AWARENESS_INPUT_GAP.AXIS_P7_MISSING, 'P7 环境敏感度轴缺失 ⇒ null（不补造）'));
    return {
      status: 'missing',
      exists: false,
      file: SNAPSHOT_FILE,
      axisValues: { P6: null, P7: null },
      P6: null,
      P7: null,
      gaps,
    };
  }
  if (!isRecord(raw)) fail('FILE_CORRUPT', 'snapshot.json 顶层不是 JSON 对象');
  const initParams = raw.initParams;
  let axisValuesRaw;
  if (initParams === undefined || initParams === null) {
    gaps.push(gapOf(AWARENESS_INPUT_GAP.INIT_PARAMS_MISSING, 'snapshot 缺 initParams ⇒ 无 axisValues，不补造（不迁移旧 13 轴）'));
  } else if (!isRecord(initParams)) {
    fail('FILE_CORRUPT', 'snapshot.json initParams 不是对象');
  } else if (initParams.axisValues === undefined || initParams.axisValues === null) {
    gaps.push(gapOf(AWARENESS_INPUT_GAP.AXIS_VALUES_MISSING, 'snapshot.initParams 缺 axisValues ⇒ 不补造（不迁移旧 13 轴）'));
  } else if (!isRecord(initParams.axisValues)) {
    fail('FILE_CORRUPT', 'snapshot.json initParams.axisValues 不是对象');
  } else {
    axisValuesRaw = initParams.axisValues;
  }

  const readAxis = (id, missingCode, invalidCode) => {
    if (axisValuesRaw === undefined) {
      gaps.push(gapOf(missingCode, `${id} 轴缺失（无 axisValues）⇒ null（不补造）`));
      return null;
    }
    if (!(id in axisValuesRaw)) {
      gaps.push(gapOf(missingCode, `${id} 轴缺失 ⇒ null（不补造）`));
      return null;
    }
    const value = axisValuesRaw[id];
    if (!isFiniteNumber(value)) {
      gaps.push(gapOf(invalidCode, `${id} 轴值不是有限数（收到 ${JSON.stringify(value) ?? 'undefined'}）⇒ null（不补造）`));
      return null;
    }
    return value;
  };
  const p6 = readAxis(AXIS_P6, AWARENESS_INPUT_GAP.AXIS_P6_MISSING, AWARENESS_INPUT_GAP.AXIS_P6_INVALID);
  const p7 = readAxis(AXIS_P7, AWARENESS_INPUT_GAP.AXIS_P7_MISSING, AWARENESS_INPUT_GAP.AXIS_P7_INVALID);
  return {
    status: gaps.length === 0 ? 'ok' : 'gap',
    exists: true,
    file: SNAPSHOT_FILE,
    axisValues: { P6: p6, P7: p7 },
    P6: p6,
    P7: p7,
    gaps,
  };
}

/* ───────────────────────── 4. 天气/情绪偏移：明示构造映射（纯函数） ───────────────────────── */

function constructedOffsetGap(message) {
  return gapOf(
    AWARENESS_INPUT_GAP.OFFSET_MAPPING_CONSTRUCTED,
    `CONSTRUCTED_OFFSET_MAPPING：${message}（${CONSTRUCTED_OFFSET_MAPPING.notice}；可显式替换）`,
  );
}

/**
 * 天气输入 → 觉醒度天气偏移（纯函数；不读盘/不读时钟/随机/模型）。
 * - 明示构造基值：晴/clear +0.04、阴/cloudy -0.02、雨/雪/rain/snow -0.06；
 *   未登记词 ⇒ 基值 0 + `WEATHER_TOKEN_UNMAPPED` gap；缺/空 weather ⇒ 0 + `WEATHER_INPUT_MISSING`。
 * - P7 环境敏感度只缩放天气偏移：`scale = 1 + 0.5*(axis/100)`；
 *   缺 P7（undefined/null）⇒ 中性 scale=1 + `ENV_SENSITIVITY_AXIS_MISSING`；
 *   给出但非 -100..100 的有限数 ⇒ 抛 `INVALID_INPUT`。
 * - 返回 `{offset, base, scale, weather, envSensitivityAxis, source, constructed, gaps}`；
 *   gaps 始终含 `OFFSET_MAPPING_CONSTRUCTED`（声明是构造映射、不是所有者真值）。
 */
export function weatherOffsetOf(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'weatherOffsetOf 需要对象入参 {weather, envSensitivityAxis?}');
  const { weather, envSensitivityAxis } = input;
  const mapping = CONSTRUCTED_OFFSET_MAPPING;
  const gaps = [];

  let scale = mapping.envSensitivityScale.neutral;
  let p7Gap = false;
  if (envSensitivityAxis === undefined || envSensitivityAxis === null) {
    p7Gap = true;
  } else if (
    !isFiniteNumber(envSensitivityAxis)
    || envSensitivityAxis < mapping.envSensitivityScale.axisMin
    || envSensitivityAxis > mapping.envSensitivityScale.axisMax
  ) {
    fail(
      'INVALID_INPUT',
      `envSensitivityAxis 必须是 -100..100 的有限数或缺省（实得 ${JSON.stringify(envSensitivityAxis) ?? 'undefined'}）`,
    );
  } else {
    scale = 1 + mapping.envSensitivityScale.gainPerUnit * (envSensitivityAxis / 100);
  }

  let base = 0;
  let matched = null;
  let weatherGap = null;
  if (weather === undefined || weather === null || typeof weather !== 'string' || weather.trim() === '') {
    weatherGap = gapOf(AWARENESS_INPUT_GAP.WEATHER_INPUT_MISSING, '天气值缺失/非非空字符串 ⇒ 天气基值不造（0）');
  } else {
    const token = weather.trim();
    if (Object.prototype.hasOwnProperty.call(mapping.weather, token)) {
      base = mapping.weather[token];
      matched = token;
    } else {
      weatherGap = gapOf(
        AWARENESS_INPUT_GAP.WEATHER_TOKEN_UNMAPPED,
        `天气词未在明示构造表登记（收到 ${JSON.stringify(token)}）⇒ 基值 0 + gap，不当所有者真值`,
      );
    }
  }

  gaps.push(constructedOffsetGap(
    `天气偏移 base=${String(base)} × P7缩放=${String(scale)}（${mapping.envSensitivityScale.formula}；只缩放天气）`,
  ));
  if (weatherGap !== null) gaps.push(weatherGap);
  if (p7Gap) {
    gaps.push(gapOf(
      AWARENESS_INPUT_GAP.ENV_SENSITIVITY_AXIS_MISSING,
      'P7 环境敏感度轴缺失 ⇒ 缩放取中性 1（不造轴值）',
    ));
  }

  const offset = base * scale;
  return {
    offset,
    base,
    scale,
    weather: matched,
    envSensitivityAxis: envSensitivityAxis === undefined ? null : envSensitivityAxis,
    source: mapping.source,
    constructed: true,
    gaps,
  };
}

/**
 * 情绪状态 → 觉醒度情绪偏移（纯函数；不读盘/不读时钟/随机/模型）。
 * - 明示构造映射：`((emo_joy+emo_acceptance)-(emo_sadness+emo_fear+emo_anger))/3 * 0.08`。
 * - 五个维都必须为有限数；缺维不补 0：任意维缺失/非有限 ⇒ `offset:0` + gap
 *   （`EMOTION_INPUT_MISSING`/`EMOTION_DIM_MISSING`/`EMOTION_DIM_INVALID`），不拿 0 顶。
 * - 返回 `{offset, signedSum, dims, source, constructed, gaps}`；gaps 始终含 `OFFSET_MAPPING_CONSTRUCTED`。
 * - `emotion` 显式给出但不是对象 ⇒ 抛 `INVALID_INPUT`。
 */
export function emotionOffsetOf(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'emotionOffsetOf 需要对象入参 {emotion}');
  const mapping = CONSTRUCTED_OFFSET_MAPPING;
  const { emotion } = input;
  const gaps = [constructedOffsetGap(
    `情绪偏移按 ${mapping.emotion.formula}（正维 ${mapping.emotion.positive.join('+')}、负维 ${mapping.emotion.negative.join('+')}）`,
  )];

  if (emotion === undefined || emotion === null) {
    gaps.push(gapOf(AWARENESS_INPUT_GAP.EMOTION_INPUT_MISSING, '情绪状态缺失 ⇒ 偏移不造（0）+ gap'));
    return {
      offset: 0,
      signedSum: null,
      dims: null,
      source: mapping.source,
      constructed: true,
      gaps,
    };
  }
  if (!isRecord(emotion)) {
    fail('INVALID_INPUT', 'emotion 给出时必须是对象 {emo_joy, emo_acceptance, emo_sadness, emo_fear, emo_anger}');
  }

  const dims = {};
  const missingDims = [];
  const invalidDims = [];
  for (const dim of mapping.emotion.dims) {
    const value = emotion[dim];
    if (value === undefined || value === null) {
      missingDims.push(dim);
      dims[dim] = null;
    } else if (!isFiniteNumber(value)) {
      invalidDims.push(dim);
      dims[dim] = null;
    } else {
      dims[dim] = value;
    }
  }
  if (missingDims.length > 0) {
    gaps.push(gapOf(
      AWARENESS_INPUT_GAP.EMOTION_DIM_MISSING,
      `情绪维缺失：${missingDims.join('、')} ⇒ 偏移不造（0），不补 0 顶`,
    ));
  }
  if (invalidDims.length > 0) {
    gaps.push(gapOf(
      AWARENESS_INPUT_GAP.EMOTION_DIM_INVALID,
      `情绪维不是有限数：${invalidDims.join('、')} ⇒ 偏移不造（0），不补 0 顶`,
    ));
  }
  if (missingDims.length > 0 || invalidDims.length > 0) {
    return {
      offset: 0,
      signedSum: null,
      dims,
      source: mapping.source,
      constructed: true,
      gaps,
    };
  }

  const positiveSum = mapping.emotion.positive.reduce((sum, dim) => sum + dims[dim], 0);
  const negativeSum = mapping.emotion.negative.reduce((sum, dim) => sum + dims[dim], 0);
  const signedSum = (positiveSum - negativeSum) / mapping.emotion.divisor;
  const offset = signedSum * mapping.emotion.gain;
  return {
    offset,
    signedSum,
    dims,
    source: mapping.source,
    constructed: true,
    gaps,
  };
}

/* ───────────────────────── 5. 读快照聚合 weather/emotion offsets（只读） ───────────────────────── */

/**
 * 只读 `<runtimeDir>/snapshot.json` 的 `world.weather`、`character.emotion`、
 * `initParams.axisValues.P7`，聚合为明示构造 offsets：
 * - 返回 `{status, exists, file, offsets:{weather,emotion,creedConflict:0}, parts, gaps}`；
 *   `gaps` 恒含 `OFFSETS_CONSTRUCTED` 与 `CREED_OFFSET_NOT_WIRED`（信条矛盾仍构造 0、未接线），
 *   并透出缺快照/缺天气/未登记天气/缺 P7/缺情绪维等 gap；
 * - 缺文件 ⇒ `status:'missing'` + `SNAPSHOT_MISSING` 等 gap，offsets 全 0；不造值；
 * - 坏 JSON/坏形状（顶层/world/character/emotion/initParams/axisValues 非对象）⇒ `FILE_CORRUPT`；
 * - P7 非有限或越界 ⇒ `AXIS_P7_INVALID` gap + 中性缩放 1（不补造）；旧 13 轴无 P7 同缺轴处理；
 * - 绝不补造 P7/emotion 值，不写盘；可选 `io`/`readFile` 注入便于测试。
 */
export function awarenessOffsetsOfSnapshot(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'awarenessOffsetsOfSnapshot 需要对象入参 {runtimeDir, io?, readFile?}');
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const file = join(runtimeDir, SNAPSHOT_FILE);
  const raw = readJsonInputFile(file, runtimeDir, 'snapshot.json', input);

  const buildResult = (status, fields) => ({
    status,
    exists: fields.exists,
    file: SNAPSHOT_FILE,
    offsets: { weather: fields.weatherOffset, emotion: fields.emotionOffset, creedConflict: 0 },
    parts: {
      mapping: CONSTRUCTED_OFFSET_MAPPING,
      weather: {
        base: fields.weatherBase,
        scale: fields.weatherScale,
        token: fields.weatherToken,
        envSensitivityAxis: fields.p7,
        offset: fields.weatherOffset,
      },
      emotion: {
        offset: fields.emotionOffset,
        signedSum: fields.emotionSignedSum,
        dims: fields.emotionDims,
      },
      creedConflict: { offset: 0, wired: false, source: 'NOT_WIRED' },
    },
    gaps: fields.gaps,
  });

  if (raw === null) {
    const gaps = [
      gapOf(AWARENESS_INPUT_GAP.OFFSETS_CONSTRUCTED, 'weather/emotion 偏移为明示构造映射（非所有者真值）；creedConflict 构造 0'),
      gapOf(AWARENESS_INPUT_GAP.CREED_OFFSET_NOT_WIRED, 'creedConflict 偏移构造 0；信条冲突 provider 尚未接入'),
      gapOf(AWARENESS_INPUT_GAP.SNAPSHOT_MISSING, 'snapshot.json 缺失 ⇒ 无 weather/emotion/P7，不造偏移值'),
      gapOf(AWARENESS_INPUT_GAP.WEATHER_INPUT_MISSING, '无快照 ⇒ 天气输入缺失，天气偏移 0 + gap'),
      gapOf(AWARENESS_INPUT_GAP.EMOTION_INPUT_MISSING, '无快照 ⇒ 情绪输入缺失，情绪偏移 0 + gap'),
      gapOf(AWARENESS_INPUT_GAP.ENV_SENSITIVITY_AXIS_MISSING, '无快照 ⇒ P7 缺失，天气缩放取中性 1（不造轴值）'),
    ];
    return buildResult('missing', {
      exists: false,
      weatherOffset: 0,
      weatherBase: 0,
      weatherScale: 1,
      weatherToken: null,
      p7: null,
      emotionOffset: 0,
      emotionSignedSum: null,
      emotionDims: null,
      gaps,
    });
  }
  if (!isRecord(raw)) fail('FILE_CORRUPT', 'snapshot.json 顶层不是 JSON 对象');

  let weatherInput;
  if (raw.world !== undefined && raw.world !== null) {
    if (!isRecord(raw.world)) fail('FILE_CORRUPT', 'snapshot.json world 不是对象');
    if (raw.world.weather !== undefined) weatherInput = raw.world.weather;
  }

  let emotionInput;
  if (raw.character !== undefined && raw.character !== null) {
    if (!isRecord(raw.character)) fail('FILE_CORRUPT', 'snapshot.json character 不是对象');
    if (raw.character.emotion !== undefined && raw.character.emotion !== null) {
      if (!isRecord(raw.character.emotion)) fail('FILE_CORRUPT', 'snapshot.json character.emotion 不是对象');
      emotionInput = raw.character.emotion;
    }
  }

  let p7 = null;
  let p7Invalid = null;
  if (raw.initParams !== undefined && raw.initParams !== null) {
    if (!isRecord(raw.initParams)) fail('FILE_CORRUPT', 'snapshot.json initParams 不是对象');
    const axisValues = raw.initParams.axisValues;
    if (axisValues !== undefined && axisValues !== null) {
      if (!isRecord(axisValues)) fail('FILE_CORRUPT', 'snapshot.json initParams.axisValues 不是对象');
      if (axisValues.P7 !== undefined && axisValues.P7 !== null) {
        if (
          !isFiniteNumber(axisValues.P7)
          || axisValues.P7 < CONSTRUCTED_OFFSET_MAPPING.envSensitivityScale.axisMin
          || axisValues.P7 > CONSTRUCTED_OFFSET_MAPPING.envSensitivityScale.axisMax
        ) {
          p7Invalid = `P7 轴值非法（收到 ${JSON.stringify(axisValues.P7) ?? 'undefined'}）⇒ 中性缩放 1，不补造`;
        } else {
          p7 = axisValues.P7;
        }
      }
    }
  }

  const weatherResult = weatherOffsetOf({
    weather: weatherInput,
    ...(p7 === null ? {} : { envSensitivityAxis: p7 }),
  });
  const emotionResult = emotionOffsetOf({ emotion: emotionInput });

  const gaps = [
    gapOf(
      AWARENESS_INPUT_GAP.OFFSETS_CONSTRUCTED,
      'weather/emotion 偏移来自明示构造映射 CONSTRUCTED_OFFSET_MAPPING（可显式替换，不是所有者真值）；P7 只缩放天气偏移',
    ),
    gapOf(AWARENESS_INPUT_GAP.CREED_OFFSET_NOT_WIRED, 'creedConflict 偏移构造 0；信条冲突 provider 尚未接入'),
  ];
  const issueCodes = [];
  const pushChildGaps = (childGaps) => {
    for (const gap of childGaps) {
      if (gap.code === AWARENESS_INPUT_GAP.OFFSET_MAPPING_CONSTRUCTED) continue;
      if (!gaps.some((existing) => existing.code === gap.code && existing.message === gap.message)) {
        gaps.push({ ...gap });
      }
      issueCodes.push(gap.code);
    }
  };
  pushChildGaps(weatherResult.gaps);
  pushChildGaps(emotionResult.gaps);
  if (p7Invalid !== null) {
    gaps.push(gapOf(AWARENESS_INPUT_GAP.AXIS_P7_INVALID, p7Invalid));
    issueCodes.push(AWARENESS_INPUT_GAP.AXIS_P7_INVALID);
  }

  return buildResult(issueCodes.length === 0 ? 'ok' : 'gap', {
    exists: true,
    weatherOffset: weatherResult.offset,
    weatherBase: weatherResult.base,
    weatherScale: weatherResult.scale,
    weatherToken: weatherResult.weather,
    p7: p7Invalid === null ? p7 : null,
    emotionOffset: emotionResult.offset,
    emotionSignedSum: emotionResult.signedSum,
    emotionDims: emotionResult.dims,
    gaps,
  });
}

export default {
  CHAT_LOG_FILE,
  CHAT_LOG_SCHEMA,
  SNAPSHOT_FILE,
  AXIS_P6,
  AXIS_P7,
  CONSTRUCTED_SUBJECT_MAPPING,
  CONSTRUCTED_OFFSET_MAPPING,
  AWARENESS_INPUT_GAP,
  subjectOfUserPresence,
  subjectSamplesFromChatLog,
  axisValuesOfSnapshot,
  weatherOffsetOf,
  emotionOffsetOf,
  awarenessOffsetsOfSnapshot,
};
