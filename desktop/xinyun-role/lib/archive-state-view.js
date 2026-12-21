/**
 * lib/archive-state-view.js —— 心云状态只读投影（旧软件调试/状态面板人话版）
 *
 * 口径：
 *  - 纯只读组装，不写任何文件、不建第二存储、不改状态机/算法；显式 runtimeDir / dataDir（不依赖 cwd）。
 *  - 唯一源读取：
 *      identity 投影（复用 lib/archive-view.js:buildArchiveView 的取名/称呼/外貌/关系口径：
 *        dead-archive/draft/archive-draft/identity/persona-blocks/cognition/init-state）；
 *      snapshot.json（character.emotion/restingDrift.rest·resting·initParams.resting/affection/derived/expression、
 *        stateAdvance.appraisal/expectation、character.lastTidyAt/lastTidyGap）；
 *      expectations.json（pending 期待摘要，原文截断；open/closed/records 计数）；
 *      topic-store.json（blocks 数）、memory-index.json（entries/chainRefs 数）、beliefs.json（active/total）、
 *      expectation-chains.json（open/closed/abandoned）、state/creed-pending.json（pending/done，复用 readCreedPending）；
 *      diary/<YYYY-MM-DD>.md（复用 compiled diary-read:readDiarySource，只取日期/最近一篇预览/字数）；
 *      .vault/vault-init.log 与 .vault/vault.log（只看是否存在/对账时刻/字节/密文行数；绝不读回或返回
 *        keyHex、seed 原文、密文内容）；
 *      xinyun/scheduler-state.json（lastTimerAt/lastTickAt、outbox pending/done/blocked 计数、脱敏 lastError）；
 *      memory.json（entries 数）；turns/（轮档文件数）。
 *  - 缺文件如实 status:'missing'；坏文件/坏形状 status:'corrupt'/'error' 并带脱敏错误；单块失败不影响其他块。
 *  - 输出不含内部路径、工具名、密钥、内部 id、archiveId/workspaceId/sessionId。
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { readJsonFile, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { xinyunPaths } from './archive-store.js';
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import { vaultDirOf, VAULT_INIT_FILE, vaultStatus } from './diary-vault.js';
import { readSchedulerStateFile } from './background-service.js';
import { buildArchiveView } from './archive-view.js';
import { HUMAN_AXES } from './human-init.js';
import { readCreedPending } from './creed.js';
import { sleepPhaseText, sleepWakePath, validateSleepWakeState } from './sleep-wake.js';

export const ARCHIVE_STATE_VIEW_SCHEMA = 'xinyun-archive-state-view/v1';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const round3 = (value) => Math.round(value * 1000) / 1000;
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');

const EMOTION_LABELS = Object.freeze([
  ['emo_joy', '喜悦'],
  ['emo_sadness', '悲伤'],
  ['emo_acceptance', '接纳'],
  ['emo_disgust', '厌恶'],
  ['emo_fear', '恐惧'],
  ['emo_anger', '愤怒'],
  ['emo_surprise', '惊讶'],
  ['emo_relief', '舒缓'],
  ['emo_approach', '亲近'],
  ['emo_distance', '疏离'],
]);

const RESTING_LABELS = EMOTION_LABELS;

const AFFECTION_LABELS = Object.freeze([
  ['aff_intimacy', '亲密'],
  ['aff_trust', '信任'],
  ['aff_commitment', '承诺'],
  ['aff_longing', '渴望'],
  ['aff_attach_anx', '依恋焦虑'],
  ['aff_attach_avo', '依恋回避'],
]);

const DERIVED_LABELS = Object.freeze([
  ['valence', '正负'],
  ['ambivalence', '矛盾'],
  ['arousal', '激活'],
]);

const APPRAISAL_DELTA_LABELS = Object.freeze([
  ['d_joy', '喜悦推动'],
  ['d_sadness', '悲伤推动'],
  ['d_disgust', '厌恶推动'],
  ['d_fear', '恐惧推动'],
  ['d_anger', '愤怒推动'],
  ['d_relief', '舒缓推动'],
]);

const AFFECTION_LABEL_MAP = Object.fromEntries(AFFECTION_LABELS.values());

function truncateText(value, maxLength) {
  const chars = Array.from(value);
  if (chars.length <= maxLength) return value;
  return `${chars.slice(0, Math.max(0, maxLength - 1)).join('')}…`;
}

function sanitizeText(value, maxLength = 120) {
  if (typeof value !== 'string') return '';
  let text = value;
  // 抹掉 Windows/POSIX 绝对路径与长十六进制串（可能为哈希/密钥），不向界面吐内部形态。
  text = text.replace(/[A-Za-z]:[\\/][^\s'"）)，。；;]*/gu, '（内部路径）');
  text = text.replace(/(^|[\s'"（(：:，,])[\\/][^\s'"）)，。；;]*/gu, '$1（内部路径）');
  text = text.replace(/\b[0-9a-fA-F]{32,}\b/gu, '（已隐去）');
  text = text.replace(/\s+/gu, ' ').trim();
  return truncateText(text, maxLength);
}

function errorOf(code, message) {
  return { code: typeof code === 'string' && code !== '' ? code : 'FILE_CORRUPT', message };
}

function safeReadJson(file, io) {
  try {
    const value = readJsonFile(file, io);
    if (value === null) return { status: 'missing', value: null, error: null };
    return { status: 'ok', value, error: null };
  } catch (error) {
    return {
      status: 'corrupt',
      value: null,
      error: errorOf(typeof error?.code === 'string' ? error.code : 'FILE_CORRUPT', '文件损坏或不是合法 JSON'),
    };
  }
}

function rowsOf(source, labels) {
  const dims = [];
  const missingLabels = [];
  const record = isRecord(source) ? source : null;
  for (const [key, label] of labels) {
    if (record !== null && finite(record[key])) dims.push({ label, value: round3(record[key]) });
    else missingLabels.push(label);
  }
  return { status: record === null || dims.length === 0 ? 'missing' : 'ok', dims, missingLabels };
}

function sanitizeRawError(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') {
    const message = sanitizeText(raw, 160);
    return message === '' ? null : { code: null, message };
  }
  if (isRecord(raw)) {
    const code = typeof raw.code === 'string' && /^[A-Za-z0-9_.-]+$/u.test(raw.code) ? raw.code : null;
    const inline = typeof raw.message === 'string' ? raw.message : (typeof raw.reason === 'string' ? raw.reason : '');
    const message = sanitizeText(inline, 160);
    if (code === null && message === '') return null;
    return { code, message: message || '（无详细消息）' };
  }
  const message = sanitizeText(String(raw), 160);
  return message === '' ? null : { code: null, message };
}

function snapshotBlock(runtimeDir, io) {
  const paths = xinyunPaths(runtimeDir);
  const reading = safeReadJson(paths.snapshotPath, io);
  const emptyEmotion = {
    current: rowsOf(null, EMOTION_LABELS),
    resting: { ...rowsOf(null, RESTING_LABELS), source: 'missing' },
  };
  const base = {
    status: reading.status,
    error: reading.error,
    turn: null,
    at: null,
    atIso: null,
    emotion: emptyEmotion,
    affection: { ...rowsOf(null, AFFECTION_LABELS), status: 'missing' },
    derived: { ...rowsOf(null, DERIVED_LABELS), status: 'missing' },
    expression: { status: 'missing', rows: [] },
    world: { status: 'missing', section: null, weather: null, daypart: null, mode: null, weatherSource: null, sync: null, nature: null, civ: null, reality: null },
    appraisal: { present: false, status: 'missing', applied: false, delta: [], error: null, gapCount: 0 },
    expectation: {
      present: false,
      status: 'missing',
      readings: null,
      longing: null,
      driverRows: [],
      trustDeltaRows: [],
      gapCount: 0,
      errorCount: 0,
    },
  };
  if (reading.status !== 'ok') return base;
  if (!isRecord(reading.value)) {
    return { ...base, status: 'corrupt', error: errorOf('FILE_CORRUPT', '状态快照不是 JSON 对象') };
  }
  const snapshot = reading.value;
  const character = isRecord(snapshot.character) ? snapshot.character : null;
  const stateAdvance = isRecord(snapshot.stateAdvance) ? snapshot.stateAdvance : {};
  const worldRaw = isRecord(snapshot.world) ? snapshot.world : null;
  let reality = null;
  try {
    const wxStore = loadSync('../../../app/dist/adapters/weather-reality-store.js');
    const record = wxStore.readWxRecord(join(runtimeDir, 'cache')).record;
    if (isRecord(record)) {
      const loc = isRecord(record.location) ? record.location : null;
      reality = {
        source: textOf(record.source) || null,
        weather: textOf(record.weather) || null,
        temperatureC: typeof record.temperatureC === 'number' && Number.isFinite(record.temperatureC) ? record.temperatureC : null,
        city: loc && typeof loc.city === 'string' && loc.city.trim() !== '' ? loc.city : null,
        regionName: loc && typeof loc.regionName === 'string' && loc.regionName.trim() !== '' ? loc.regionName : null,
        observedAt: typeof record.observedAt === 'number' && Number.isFinite(record.observedAt) ? record.observedAt : null,
        reason: textOf(record.reason) || null,
      };
    }
  } catch { reality = null; }
  const world = worldRaw === null ? base.world : {
    status: 'ok',
    section: textOf(worldRaw.section) || null,
    weather: textOf(worldRaw.weather) || null,
    daypart: textOf(worldRaw.daypart) || null,
    mode: textOf(worldRaw.mode) || null,
    weatherSource: textOf(worldRaw.weatherSource) || null,
    sync: typeof worldRaw.sync === 'boolean' ? worldRaw.sync : null,
    nature: textOf(worldRaw.nature) || null,
    civ: textOf(worldRaw.civ) || null,
    reality,
  };
  const emotionCurrent = rowsOf(character?.emotion, EMOTION_LABELS);

  let restingSource = null;
  if (isRecord(character?.restingDrift) && isRecord(character.restingDrift.rest)) restingSource = character.restingDrift.rest;
  else if (isRecord(character?.resting)) restingSource = character.resting;
  else if (isRecord(snapshot.initParams) && isRecord(snapshot.initParams.resting)) restingSource = snapshot.initParams.resting;
  else if (isRecord(character?.emotionResting)) restingSource = character.emotionResting;
  const resting = { ...rowsOf(restingSource, RESTING_LABELS), source: restingSource === null ? 'missing' : 'snapshot' };
  if (restingSource === null) {
    resting.status = 'missing';
    resting.missingLabels = RESTING_LABELS.map(([, label]) => label);
  }

  const affection = rowsOf(character?.affection, AFFECTION_LABELS);
  const derived = rowsOf(character?.derived, DERIVED_LABELS);

  const expressionObj = isRecord(character?.expression) ? character.expression : null;
  const expressionRows = [];
  if (expressionObj !== null) {
    for (const [key, label] of [
      ['actionDensity', '动作密度'],
      ['metaphorTemperature', '比喻温度'],
      ['selfDisclosure', '自我暴露'],
      ['initiative', '主动性'],
    ]) {
      if (finite(expressionObj[key])) expressionRows.push({ label, value: round3(expressionObj[key]) });
    }
    if (isRecord(expressionObj.sentenceLength) && finite(expressionObj.sentenceLength.min) && finite(expressionObj.sentenceLength.max)) {
      expressionRows.push({ label: '句长区间', value: `${round3(expressionObj.sentenceLength.min)}–${round3(expressionObj.sentenceLength.max)}` });
    }
    const addressForm = textOf(expressionObj.addressForm);
    if (addressForm !== '') expressionRows.push({ label: '称呼形式', value: truncateText(addressForm, 30) });
  }

  const appraisalRaw = isRecord(stateAdvance.appraisal) ? stateAdvance.appraisal : null;
  const appraisal = appraisalRaw === null
    ? base.appraisal
    : {
      present: true,
      status: typeof appraisalRaw.status === 'string' ? appraisalRaw.status : 'unknown',
      applied: appraisalRaw.applied === true,
      delta: rowsOf(appraisalRaw.delta, APPRAISAL_DELTA_LABELS).dims,
      error: sanitizeRawError(appraisalRaw.error),
      gapCount: Array.isArray(appraisalRaw.gaps) ? appraisalRaw.gaps.length : 0,
    };

  const expectationRaw = isRecord(stateAdvance.expectation) ? stateAdvance.expectation : null;
  let expectation = base.expectation;
  if (expectationRaw !== null) {
    const readingsRaw = isRecord(expectationRaw.readings) ? expectationRaw.readings : {};
    const readingNum = (key) => (finite(readingsRaw[key]) ? readingsRaw[key] : null);
    const longingRaw = isRecord(readingsRaw.longing) ? readingsRaw.longing : (isRecord(expectationRaw.longing) ? expectationRaw.longing : null);
    expectation = {
      present: true,
      status: typeof expectationRaw.status === 'string' ? expectationRaw.status : 'unknown',
      readings: {
        fulfilled: readingNum('fulfilled'),
        missed: readingNum('missed'),
        pending: readingNum('pending'),
        records: readingNum('records'),
        promiseCreated: readingNum('promiseCreated'),
        recordCreated: readingNum('recordCreated'),
      },
      longing: longingRaw === null
        ? null
        : {
          status: typeof longingRaw.status === 'string' ? longingRaw.status : null,
          value: finite(longingRaw.value) ? round3(longingRaw.value) : null,
          phase: typeof longingRaw.phase === 'string' ? longingRaw.phase : null,
        },
      driverRows: rowsOf(expectationRaw.driverValues, AFFECTION_LABELS).dims,
      trustDeltaRows: rowsOf(expectationRaw.trustDelta, AFFECTION_LABELS).dims,
      gapCount: Array.isArray(expectationRaw.gaps) ? expectationRaw.gaps.length : 0,
      errorCount: Array.isArray(expectationRaw.errors) ? expectationRaw.errors.length : 0,
    };
  }

  return {
    status: 'ok',
    error: null,
    turn: Number.isInteger(snapshot.turn) ? snapshot.turn : null,
    at: finite(snapshot.at) ? Math.floor(snapshot.at) : null,
    atIso: finite(snapshot.at) ? new Date(snapshot.at * 1000).toISOString() : null,
    emotion: { current: emotionCurrent, resting },
    affection,
    derived,
    world,
    expression: { status: expressionRows.length === 0 ? 'missing' : 'ok', rows: expressionRows },
    appraisal,
    expectation,
  };
}

function expectationsBlock(runtimeDir, io, nowSeconds) {
  const reading = safeReadJson(join(runtimeDir, 'expectations.json'), io);
  const base = {
    status: reading.status,
    error: reading.error,
    counts: null,
    openCount: null,
    closedCount: null,
    recordsCount: null,
    pending: [],
    pendingTotal: 0,
    pendingTruncated: false,
  };
  if (reading.status !== 'ok') return base;
  const raw = reading.value;
  if (!isRecord(raw) || !Array.isArray(raw.records)) {
    return { ...base, status: 'corrupt', error: errorOf('FILE_CORRUPT', '期待台账形状不对') };
  }
  const records = raw.records.filter(isRecord);
  const counts = { total: records.length, pending: 0, fulfilled: 0, missed: 0 };
  const pendingRecords = [];
  for (const row of records) {
    if (row.state === 'pending') {
      counts.pending += 1;
      pendingRecords.push(row);
    } else if (row.state === 'fulfilled') counts.fulfilled += 1;
    else if (row.state === 'missed') counts.missed += 1;
  }
  const pending = pendingRecords.slice(0, 5).map((row) => {
    const dueAt = finite(row.dueAt) ? Math.floor(row.dueAt) : null;
    return {
      what: truncateText(textOf(row.what), 80),
      kindLabel: row.kind === 'implicit' ? '隐形' : '明示',
      sourceLabel: row.source === '摘要' ? '摘要' : '原话',
      dueAt,
      dueAtIso: dueAt === null ? null : new Date(dueAt * 1000).toISOString(),
      overdue: dueAt !== null && dueAt < nowSeconds,
    };
  });
  return {
    status: 'ok',
    error: null,
    counts,
    openCount: counts.pending,
    closedCount: counts.fulfilled + counts.missed,
    recordsCount: counts.total,
    pending,
    pendingTotal: pendingRecords.length,
    pendingTruncated: pendingRecords.length > pending.length,
  };
}

function diaryBlock(runtimeDir) {
  const dir = xinyunPaths(runtimeDir).diaryDir;
  if (!existsSync(dir)) {
    return { status: 'missing', error: null, totalDates: 0, dates: [], datesTruncated: false, latest: null };
  }
  try {
    const source = loadSync('../../../app/dist/adapters/diary-read.js').readDiarySource(dir);
    const entries = (Array.isArray(source?.entries) ? source.entries : [])
      .filter((entry) => isRecord(entry) && typeof entry.date === 'string' && entry.date !== '')
      .map((entry) => ({ date: entry.date, text: typeof entry.text === 'string' ? entry.text : '' }));
    const datesNewestFirst = entries.map((entry) => entry.date).reverse();
    const dates = datesNewestFirst.slice(0, 60);
    const latestEntry = entries.length === 0 ? null : entries[entries.length - 1];
    const latest = latestEntry === null
      ? null
      : {
        date: latestEntry.date,
        preview: truncateText(latestEntry.text.replace(/\s+/gu, ' ').trim(), 80),
        charCount: Array.from(latestEntry.text).length,
      };
    return {
      status: 'ok',
      error: null,
      totalDates: entries.length,
      dates,
      datesTruncated: datesNewestFirst.length > dates.length,
      latest,
    };
  } catch (error) {
    return {
      status: 'error',
      error: errorOf('DIARY_READ_FAILED', sanitizeText(error instanceof Error ? error.message : String(error), 120) || '读取日记失败'),
      totalDates: null,
      dates: [],
      datesTruncated: false,
      latest: null,
    };
  }
}

function vaultBlock(runtimeDir) {
  let dir;
  try {
    dir = vaultDirOf(runtimeDir);
  } catch (error) {
    return {
      status: 'error',
      error: errorOf('VAULT_PATH_INVALID', '保险库目录参数无效'),
      initialized: false,
      initExists: false,
      reconciledAt: null,
      vaultLog: { exists: false, bytes: 0, lines: 0 },
    };
  }
  const initFile = join(dir, VAULT_INIT_FILE);
  const logFile = join(dir, 'vault.log');
  const initExists = existsSync(initFile);
  let status = initExists ? 'ok' : 'missing';
  let error = null;
  let initialized = false;
  let reconciledAt = null;
  if (initExists) {
    try {
      const reading = vaultStatus(runtimeDir);
      if (reading.ok === true && reading.initialized === true) {
        initialized = true;
        reconciledAt = finite(reading.at) ? Math.floor(reading.at) : null;
      } else {
        status = 'error';
        error = errorOf(typeof reading.code === 'string' ? reading.code : 'VAULT_INIT_CORRUPT', '保险库初始化件损坏或不可读');
      }
    } catch {
      status = 'error';
      error = errorOf('VAULT_INIT_CORRUPT', '保险库初始化件损坏或不可读');
    }
  }
  const logExists = existsSync(logFile);
  let bytes = 0;
  let lines = 0;
  if (logExists) {
    try {
      bytes = statSync(logFile).size;
      const raw = readFileSync(logFile, 'utf8');
      lines = raw.split(/\r?\n/u).filter((line) => line.trim() !== '').length;
    } catch {
      if (status === 'ok') status = 'error';
      if (error === null) error = errorOf('VAULT_LOG_READ_FAILED', '保险库日志不可读');
      bytes = 0;
      lines = 0;
    }
  }
  return {
    status,
    error,
    initialized,
    initExists,
    reconciledAt,
    vaultLog: { exists: logExists, bytes, lines },
  };
}

function backgroundBlock(runtimeDir, io) {
  const base = {
    status: 'missing',
    error: null,
    lastTimerAt: null,
    lastTickAt: null,
    outbox: { pending: null, done: null, blocked: null, total: null },
    lastError: null,
  };
  try {
    const loaded = readSchedulerStateFile(runtimeDir, io, {});
    if (loaded.exists !== true || loaded.state === null) return base;
    const state = loaded.state;
    const outbox = Array.isArray(state.outbox) ? state.outbox : [];
    const counts = { pending: 0, done: 0, blocked: 0, total: outbox.length };
    for (const job of outbox) {
      if (!isRecord(job)) continue;
      if (job.status === 'pending') counts.pending += 1;
      else if (job.status === 'done') counts.done += 1;
      else if (job.status === 'blocked') counts.blocked += 1;
    }
    return {
      status: 'ok',
      error: null,
      lastTimerAt: finite(state.lastTimerAt) ? Math.floor(state.lastTimerAt) : null,
      lastTickAt: finite(state.lastTickAt) ? Math.floor(state.lastTickAt) : null,
      outbox: counts,
      lastError: sanitizeRawError(state.lastError),
    };
  } catch (error) {
    const message = sanitizeText(error instanceof Error ? error.message : String(error), 140);
    return {
      ...base,
      status: 'error',
      error: errorOf(typeof error?.code === 'string' ? error.code : 'SCHEDULER_STATE_CORRUPT', message || '调度状态文件损坏或形状不对'),
    };
  }
}

function sleepBlock(runtimeDir, io) {
  const base = {
    status: 'missing',
    error: null,
    phase: null,
    sleeping: false,
    since: null,
    lastSleepAt: null,
    lastWakeAt: null,
    text: '',
  };
  let file;
  try {
    file = sleepWakePath(runtimeDir);
  } catch {
    return { ...base, status: 'corrupt', error: errorOf('FILE_CORRUPT', '睡眠状态路径无效') };
  }
  const reading = safeReadJson(file, io);
  if (reading.status !== 'ok') return { ...base, status: reading.status, error: reading.error };
  let state;
  try {
    state = validateSleepWakeState(reading.value);
  } catch {
    return { ...base, status: 'corrupt', error: errorOf('FILE_CORRUPT', '睡眠状态文件形状不合法或 phase 无效') };
  }
  return {
    status: 'ok',
    error: null,
    phase: state.phase,
    sleeping: state.sleeping,
    since: state.since,
    lastSleepAt: state.lastSleepAt,
    lastWakeAt: state.lastWakeAt,
    text: `${sleepPhaseText(state.phase)}（${state.phase}）`,
  };
}

function memoryBlock(runtimeDir, io) {
  const reading = safeReadJson(xinyunPaths(runtimeDir).memoryPath, io);
  if (reading.status !== 'ok') return { status: reading.status, error: reading.error, entriesCount: null };
  if (!isRecord(reading.value) || !Array.isArray(reading.value.entries)) {
    return { status: 'corrupt', error: errorOf('FILE_CORRUPT', '记忆库形状不对'), entriesCount: null };
  }
  return { status: 'ok', error: null, entriesCount: reading.value.entries.length };
}

function turnsBlock(runtimeDir) {
  const dir = xinyunPaths(runtimeDir).turnsDir;
  if (!existsSync(dir)) return { status: 'missing', error: null, filesCount: null, turnFiles: null };
  try {
    let filesCount = 0;
    let turnFiles = 0;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !/^\d+\.json$/u.test(entry.name)) continue;
      filesCount += 1;
      if (Number.parseInt(entry.name.slice(0, -5), 10) > 0) turnFiles += 1;
    }
    return { status: 'ok', error: null, filesCount, turnFiles };
  } catch {
    return { status: 'error', error: errorOf('TURNS_READ_FAILED', '轮档目录不可读'), filesCount: null, turnFiles: null };
  }
}

function sanitizeTextList(value, maxItems = 8, maxLength = 80) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === 'string' && item.trim() !== '')
    .slice(0, maxItems)
    .map((item) => sanitizeText(item, maxLength))
    .filter((item) => item !== '');
}

const EMPTY_IDENTITY_FIELDS = Object.freeze({
  name: Object.freeze({ effective: null, initial: null, changed: false }),
  userName: Object.freeze({ effective: null, initial: null, changed: false }),
  addressTerms: Object.freeze({ callYou: null, youCall: null, self: null }),
  appearance: Object.freeze({ current: null, initial: null, changed: false }),
  relation: Object.freeze({ sheTreatsYouAs: Object.freeze([]), youTreatHerAs: Object.freeze([]) }),
});

/** 角色当前有效身份与称呼：只读复用 archive-view 的查看口径（不复制取名/称呼规则）。 */
function identityBlock(runtimeDir, io) {
  const paths = xinyunPaths(runtimeDir);
  const readings = {
    deadArchive: safeReadJson(paths.deadArchivePath, io),
    draft: safeReadJson(paths.draftPath, io),
    archiveDraft: safeReadJson(paths.archiveDraftPath, io),
    identity: safeReadJson(paths.identityPath, io),
    personaBlocks: safeReadJson(paths.personaBlocksPath, io),
    cognition: safeReadJson(paths.cognitionPath, io),
    initState: safeReadJson(paths.initStatePath, io),
  };
  const empty = { status: 'missing', error: null, ...structuredClone(EMPTY_IDENTITY_FIELDS) };
  const corrupt = Object.values(readings).filter((reading) => reading.status === 'corrupt');
  if (corrupt.length > 0) {
    return { ...empty, status: 'corrupt', error: errorOf('FILE_CORRUPT', '身份/称呼来源文件损坏或形状不对') };
  }
  const present = Object.values(readings).filter((reading) => reading.status === 'ok');
  if (present.length === 0) return empty;
  let view;
  try {
    view = buildArchiveView({
      deadArchive: readings.deadArchive.value,
      draft: readings.draft.value,
      archiveDraft: readings.archiveDraft.value,
      identity: readings.identity.value,
      personaBlocks: readings.personaBlocks.value,
      cognition: readings.cognition.value,
      initState: readings.initState.value,
    });
  } catch {
    return { ...empty, status: 'error', error: errorOf('STATE_BLOCK_FAILED', '身份/称呼读取失败') };
  }
  const basic = isRecord(view.basic) ? view.basic : {};
  const user = isRecord(view.user) ? view.user : {};
  const relation = isRecord(view.relation) ? view.relation : {};
  const terms = Array.isArray(user.addressTerms) ? user.addressTerms : [];
  const nameEffective = textOf(basic.name) || '未命名';
  const nameInitial = textOf(basic.initialName) || '未命名';
  const userNameEffective = textOf(user.name) || '未命名';
  const userNameInitial = textOf(user.initialName) || '未命名';
  const appearanceCurrent = textOf(basic.appearance);
  const appearanceInitial = textOf(basic.initialAppearance);
  return {
    status: 'ok',
    error: null,
    name: {
      effective: sanitizeText(nameEffective, 40),
      initial: sanitizeText(nameInitial, 40),
      changed: nameEffective !== nameInitial,
    },
    userName: {
      effective: sanitizeText(userNameEffective, 40),
      initial: sanitizeText(userNameInitial, 40),
      changed: userNameEffective !== userNameInitial,
    },
    addressTerms: {
      callYou: sanitizeText(textOf(terms[0]), 40) || null,
      youCall: sanitizeText(textOf(terms[1]), 40) || null,
      self: sanitizeText(textOf(terms[2]), 40) || null,
    },
    appearance: {
      current: sanitizeText(appearanceCurrent, 80),
      initial: sanitizeText(appearanceInitial, 80),
      changed: appearanceCurrent !== appearanceInitial,
    },
    relation: {
      sheTreatsYouAs: sanitizeTextList(relation.sheTreatsYouAs),
      youTreatHerAs: sanitizeTextList(relation.youTreatHerAs),
    },
  };
}

function topicStorePart(runtimeDir, io) {
  const reading = safeReadJson(join(runtimeDir, 'topic-store.json'), io);
  const base = { status: reading.status, error: reading.error, blocksCount: null };
  if (reading.status !== 'ok') return base;
  const raw = reading.value;
  if (!isRecord(raw) || raw.kind !== 'topic-store' || !Array.isArray(raw.blocks) || raw.blocks.some((block) => !isRecord(block))) {
    return { status: 'corrupt', error: errorOf('FILE_CORRUPT', '话题库形状不对'), blocksCount: null };
  }
  return { status: 'ok', error: null, blocksCount: raw.blocks.length };
}

function memoryIndexPart(runtimeDir, io) {
  const reading = safeReadJson(join(runtimeDir, 'memory-index.json'), io);
  const base = { status: reading.status, error: reading.error, entriesCount: null, chainRefsCount: null };
  if (reading.status !== 'ok') return base;
  const raw = reading.value;
  if (!isRecord(raw) || raw.kind !== 'memory-index' || !Array.isArray(raw.entries)
    || raw.entries.some((entry) => !isRecord(entry) || (entry.chainRefs !== undefined && !Array.isArray(entry.chainRefs)))) {
    return { status: 'corrupt', error: errorOf('FILE_CORRUPT', '记忆索引形状不对'), entriesCount: null, chainRefsCount: null };
  }
  const chainRefsCount = raw.entries.reduce((sum, entry) => sum + (Array.isArray(entry.chainRefs) ? entry.chainRefs.length : 0), 0);
  return { status: 'ok', error: null, entriesCount: raw.entries.length, chainRefsCount };
}

function beliefsPart(runtimeDir, io) {
  const reading = safeReadJson(join(runtimeDir, 'beliefs.json'), io);
  const base = { status: reading.status, error: reading.error, activeCount: null, totalCount: null, tensionCount: null };
  if (reading.status !== 'ok') return base;
  const raw = reading.value;
  if (!isRecord(raw) || raw.kind !== 'belief-store' || !Array.isArray(raw.beliefs)
    || raw.beliefs.some((belief) => !isRecord(belief) || !(belief.replacedBy === null || typeof belief.replacedBy === 'string'))) {
    return { status: 'corrupt', error: errorOf('FILE_CORRUPT', '信念库形状不对'), activeCount: null, totalCount: null, tensionCount: null };
  }
  const activeBeliefs = raw.beliefs.filter((belief) => belief.replacedBy === null
    && belief.status !== 'absorbed' && belief.status !== 'superseded');
  const activeIds = new Set(activeBeliefs.map((belief) => belief.id));
  const tensionCount = Array.isArray(raw.tensions)
    ? raw.tensions.filter((tension) => isRecord(tension) && tension.status === 'open'
      && activeIds.has(tension.a) && activeIds.has(tension.b)).length
    : 0;
  return { status: 'ok', error: null, activeCount: activeBeliefs.length, totalCount: raw.beliefs.length, tensionCount };
}

function expectationChainsPart(runtimeDir, io) {
  const reading = safeReadJson(join(runtimeDir, 'expectation-chains.json'), io);
  const base = {
    status: reading.status,
    error: reading.error,
    openCount: null,
    closedCount: null,
    closedUnsettledCount: null,
    abandonedCount: null,
    totalCount: null,
    pendingNominations: [],
  };
  if (reading.status !== 'ok') return base;
  const raw = reading.value;
  if (!isRecord(raw) || raw.kind !== 'expectation-chain-store' || !Array.isArray(raw.chains)
    || raw.chains.some((chain) => !isRecord(chain) || !['open', 'closed', 'abandoned'].includes(chain.status))) {
    return {
      status: 'corrupt',
      error: errorOf('FILE_CORRUPT', '期待链形状不对'),
      openCount: null,
      closedCount: null,
      closedUnsettledCount: null,
      abandonedCount: null,
      totalCount: null,
      pendingNominations: [],
    };
  }
  let openCount = 0;
  let closedCount = 0;
  let closedUnsettledCount = 0;
  let abandonedCount = 0;
  const pendingNominations = [];
  for (const chain of raw.chains) {
    if (chain.status === 'open') openCount += 1;
    else if (chain.status === 'closed') {
      closedCount += 1;
      if (chain.settledAt === null || chain.settledAt === undefined) {
        closedUnsettledCount += 1;
        const refs = Array.isArray(chain.points)
          ? chain.points.flatMap((point) => (isRecord(point) && Array.isArray(point.entryRefs) ? point.entryRefs : []))
          : [];
        if (pendingNominations.length < 10) {
          pendingNominations.push({
            topic: typeof chain.topic === 'string' ? chain.topic.trim() : '',
            entryRefsCount: refs.length,
            closedAt: finite(chain.closedAt) ? chain.closedAt : null,
          });
        }
      }
    } else abandonedCount += 1;
  }
  return { status: 'ok', error: null, openCount, closedCount, closedUnsettledCount, abandonedCount, totalCount: raw.chains.length, pendingNominations };
}

function creedPendingPart(runtimeDir, dataDir) {
  let record;
  try {
    record = readCreedPending({ runtimeDir, dataDir });
  } catch {
    return { status: 'corrupt', error: errorOf('FILE_CORRUPT', '信念链待处理标记损坏或形状不对'), pendingCount: null, doneCount: null };
  }
  if (record === null) return { status: 'missing', error: null, pendingCount: null, doneCount: null };
  return { status: 'ok', error: null, pendingCount: record.pending.length, doneCount: record.done.length };
}

function tidyMarkerPart(runtimeDir, io) {
  const reading = safeReadJson(xinyunPaths(runtimeDir).snapshotPath, io);
  const base = {
    status: reading.status,
    error: reading.error,
    lastTidyAt: null,
    lastTidyAtIso: null,
    lastTidyGap: null,
    lastTidyGapAt: null,
  };
  if (reading.status !== 'ok') return base;
  if (!isRecord(reading.value)) {
    return {
      ...base,
      status: 'corrupt',
      error: errorOf('FILE_CORRUPT', '状态快照不是 JSON 对象'),
    };
  }
  const character = isRecord(reading.value.character) ? reading.value.character : null;
  if (character === null) return { ...base, status: 'ok' };
  let lastTidyAt = null;
  if (isRecord(character.lastTidyAt)) {
    const marker = character.lastTidyAt;
    if (finite(marker.atEpochSeconds)) lastTidyAt = Math.floor(marker.atEpochSeconds);
    else if (finite(marker.at)) lastTidyAt = Math.floor(marker.at / 1000);
  }
  let lastTidyGap = null;
  let lastTidyGapAt = null;
  if (isRecord(character.lastTidyGap)) {
    const gapRaw = character.lastTidyGap;
    if (typeof gapRaw.gap === 'string' && gapRaw.gap.trim() !== '') lastTidyGap = sanitizeText(gapRaw.gap, 160) || null;
    if (finite(gapRaw.at)) lastTidyGapAt = gapRaw.at > 1e11 ? Math.floor(gapRaw.at / 1000) : Math.floor(gapRaw.at);
  }
  return {
    status: 'ok',
    error: null,
    lastTidyAt,
    lastTidyAtIso: lastTidyAt === null ? null : new Date(lastTidyAt * 1000).toISOString(),
    lastTidyGap,
    lastTidyGapAt,
  };
}

/** memory-v2 只读读数：话题库块数、索引链引用、整理边界/缺口、信念、期待链、信念链待处理（与期待台账分开）。 */
function memoryV2Block(runtimeDir, dataDir, io) {
  const topicStore = topicStorePart(runtimeDir, io);
  const memoryIndex = memoryIndexPart(runtimeDir, io);
  const beliefs = beliefsPart(runtimeDir, io);
  const expectationChains = expectationChainsPart(runtimeDir, io);
  const creed = creedPendingPart(runtimeDir, dataDir);
  const tidy = tidyMarkerPart(runtimeDir, io);
  const parts = [topicStore, memoryIndex, beliefs, expectationChains, creed, tidy];
  const anyCorrupt = parts.some((part) => part.status === 'corrupt' || part.status === 'error');
  const anyOk = parts.some((part) => part.status === 'ok');
  const status = anyCorrupt ? 'corrupt' : (anyOk ? 'ok' : 'missing');
  return {
    status,
    error: anyCorrupt ? errorOf('FILE_CORRUPT', '记忆-v2 部分文件损坏或形状不对') : null,
    topicStore,
    memoryIndex,
    beliefs,
    expectationChains,
    creed,
    lastTidyAt: tidy.lastTidyAt,
    lastTidyAtIso: tidy.lastTidyAtIso,
    lastTidyGap: tidy.lastTidyGap,
    lastTidyGapAt: tidy.lastTidyGapAt,
    tidyStatus: tidy.status,
  };
}

/** 成长读数：当前 15 轴（axisValues）相对初始轴（axes）的变化 + 当前感情底色基座；只读、不写。 */
function growthBlock(runtimeDir, io) {
  const reading = safeReadJson(xinyunPaths(runtimeDir).snapshotPath, io);
  const empty = {
    status: 'missing', error: null, axes: [], changedAxes: [],
    affectionBase: { status: 'missing', dims: [], missingLabels: [] },
    coreCreedCount: null, coreCreedTexts: [], note: null,
  };
  if (reading.status === 'missing') return empty;
  if (reading.status !== 'ok' || !isRecord(reading.value)) {
    return { ...empty, status: 'corrupt', error: errorOf('FILE_CORRUPT', '状态快照不是合法 JSON 对象') };
  }
  const snapshot = reading.value;
  const initParams = isRecord(snapshot.initParams) ? snapshot.initParams : null;
  if (initParams === null || !isRecord(initParams.axes)) {
    return { ...empty, note: '断面缺 initParams.axes（尚未完成初始化回填）' };
  }
  const initialAxes = initParams.axes;
  const currentAxes = isRecord(initParams.axisValues) ? initParams.axisValues : initialAxes;
  const axisLabels = new Map(HUMAN_AXES.map((axis) => [axis.id, axis.q]));
  const axes = Object.keys(initialAxes).map((id) => {
    const initial = finite(initialAxes[id]) ? round3(initialAxes[id]) : null;
    const current = finite(currentAxes[id]) ? round3(currentAxes[id]) : null;
    const changed = initial !== null && current !== null && Math.abs(current - initial) > 1e-9;
    return { axis: id, label: axisLabels.get(id) ?? id, initial, current, changed };
  });
  let coreCreedCount = null;
  let coreCreedTexts = [];
  const topicReading = safeReadJson(join(runtimeDir, 'topic-store.json'), io);
  if (topicReading.status === 'ok' && isRecord(topicReading.value) && isRecord(topicReading.value.core)
    && Array.isArray(topicReading.value.core.creedIds)) {
    coreCreedCount = topicReading.value.core.creedIds.length;
    const creedItems = isRecord(topicReading.value.creeds) && Array.isArray(topicReading.value.creeds.items)
      ? topicReading.value.creeds.items.filter(isRecord)
      : [];
    const byId = new Map();
    for (const item of creedItems) {
      const id = textOf(item.id) || textOf(item.creedId);
      if (id !== '') byId.set(id, textOf(item.claim) || textOf(item.text));
    }
    coreCreedTexts = topicReading.value.core.creedIds
      .map((id) => byId.get(textOf(id)) ?? '')
      .filter((text) => text !== '')
      .slice(0, 10);
  }
  // 感情底色的初始值取自第 0 轮留档（turns/0000.json 的 affectionBase）；缺则只显示当前值、不伪造初始值。
  const turnZero = safeReadJson(join(runtimeDir, 'turns', '0000.json'), io);
  const initialBase = turnZero.status === 'ok' && isRecord(turnZero.value) && isRecord(turnZero.value.affectionBase)
    ? turnZero.value.affectionBase
    : null;
  const baseCurrent = isRecord(initParams.affectionBase) ? initParams.affectionBase : null;
  const affectionDims = baseCurrent === null
    ? []
    : AFFECTION_LABELS
      .filter(([key]) => finite(baseCurrent[key]))
      .map(([key, label]) => {
        const current = round3(baseCurrent[key]);
        const initial = initialBase !== null && finite(initialBase[key]) ? round3(initialBase[key]) : null;
        return { key, label, initial, current, changed: initial !== null && Math.abs(current - initial) > 1e-9 };
      });
  return {
    status: 'ok',
    error: null,
    axes,
    changedAxes: axes.filter((row) => row.changed === true),
    affectionBase: {
      status: baseCurrent === null ? 'missing' : 'ok',
      dims: affectionDims,
      missingLabels: baseCurrent === null ? AFFECTION_LABELS.map(([, label]) => label) : [],
      changedCount: affectionDims.filter((row) => row.changed === true).length,
    },
    coreCreedCount,
    coreCreedTexts,
    note: null,
  };
}

/**
 * 构建只读心云状态投影（显式 runtimeDir/dataDir；缺/坏文件不崩溃，单块诚实标注）。
 * @param {{ runtimeDir: string, dataDir: string, nowSeconds?: number, io?: typeof NODE_IO }} input
 */
export function buildArchiveStateView(input = {}) {
  const runtimeDir = typeof input.runtimeDir === 'string' ? input.runtimeDir.trim() : '';
  const dataDir = typeof input.dataDir === 'string' ? input.dataDir.trim() : '';
  if (runtimeDir === '' || dataDir === '') {
    throw new XinyunError('ARCHIVE_PATH_INVALID', '状态投影需要显式 runtimeDir 与 dataDir（不允许依赖 cwd）', {
      stage: 'archive-state-view', retryable: false,
    });
  }
  const io = input.io ?? NODE_IO;
  const nowSeconds = finite(input.nowSeconds) ? Math.floor(input.nowSeconds) : Math.floor(Date.now() / 1000);
  const emptyIdentity = {
    status: 'error', error: errorOf('STATE_BLOCK_FAILED', '身份/称呼读取失败'),
    ...structuredClone(EMPTY_IDENTITY_FIELDS),
  };
  const emptyMemoryV2 = {
    status: 'error', error: errorOf('STATE_BLOCK_FAILED', '记忆-v2 读取失败'),
    topicStore: { status: 'error', error: null, blocksCount: null },
    memoryIndex: { status: 'error', error: null, entriesCount: null, chainRefsCount: null },
    beliefs: { status: 'error', error: null, activeCount: null, totalCount: null },
    expectationChains: { status: 'error', error: null, openCount: null, closedCount: null, closedUnsettledCount: null, abandonedCount: null, totalCount: null, pendingNominations: [] },
    creed: { status: 'error', error: null, pendingCount: null, doneCount: null },
    lastTidyAt: null,
    lastTidyAtIso: null,
    lastTidyGap: null,
    lastTidyGapAt: null,
    tidyStatus: 'error',
  };
  let identity;
  try { identity = identityBlock(runtimeDir, io); } catch { identity = emptyIdentity; }
  let memoryV2;
  try { memoryV2 = memoryV2Block(runtimeDir, dataDir, io); } catch { memoryV2 = emptyMemoryV2; }
  const emptyGrowth = {
    status: 'error', error: errorOf('STATE_BLOCK_FAILED', '成长读数读取失败'),
    axes: [], changedAxes: [],
    affectionBase: { status: 'missing', dims: [], missingLabels: [] },
    coreCreedCount: null, coreCreedTexts: [], note: null,
  };
  let growth;
  try { growth = growthBlock(runtimeDir, io); } catch { growth = emptyGrowth; }
  return {
    schema: ARCHIVE_STATE_VIEW_SCHEMA,
    readOnly: true,
    checkedAt: nowSeconds,
    checkedAtIso: new Date(nowSeconds * 1000).toISOString(),
    identity,
    snapshot: snapshotBlock(runtimeDir, io),
    expectations: expectationsBlock(runtimeDir, io, nowSeconds),
    memoryV2,
    growth,
    diary: diaryBlock(runtimeDir),
    vault: vaultBlock(runtimeDir),
    background: backgroundBlock(runtimeDir, io),
    sleep: sleepBlock(runtimeDir, io),
    memory: memoryBlock(runtimeDir, io),
    turns: turnsBlock(runtimeDir),
  };
}

export default {
  ARCHIVE_STATE_VIEW_SCHEMA,
  buildArchiveStateView,
};
