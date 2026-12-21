/**
 * lib/background-service.js —— 后台调度基础层（跨天/离线补跑第一步）
 *
 * 严格复用已编译核心：
 *  - `../../../app/dist/core/scheduler.js:timer`（日历档：日/周/月/生日/年节/欠账；纯函数，不读钟）
 *  - `../../../app/dist/core/scheduler.js:beat`（心跳档：仅在 proactive-config.json 明确 enabled===true
 *    且注入 arousal/rate + 有效 HeartbeatConfig 时调用，否则如实记录未启用/缺输入原因）
 *  - `../../../app/dist/core/cache/atomic.js`（原子写/读）
 *
 * 本轮范围：
 *  - 读取 dataDir 的 refresh-config.json#dayCut 与 calendar-config.json#weekStartDay，缺就报可见错误（不发明默认值）；
 *  - 每档案持久状态 `<runtimeDir>/xinyun/scheduler-state.json`（原子写、坏文件 fail-visible 不静默重置）；
 *  - tick 按 `(lastTimerAt, now]` 调 timer，把 calls 同一次原子提交写入 fired + outbox（同 idempotencyKey 去重）；
 *  - 旧 diary/compress 作业不再排入 outbox；auto-diary 与压缩都不属于当前架构；
 *  - 提供可注入 jobRunner + runPendingJobs()（settle 由 lib/background-jobs.js 执行）；
 *  - 插件 apply 时注册定时器（unref）与异步启动补跑；支持 stop/dispose 清理；进程内 inflight 去重 + 档案锁。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { registerHooks } from 'node:module';

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { xinyunPaths } from './archive-store.js';
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import { readActivitySensor } from './activity-sensor.js';
import { buildIdleCandidates, sanitizeIdleText } from './idle-candidates.js';
import { readBinding } from './session-binding.js';
import { loadUsher, markUsherBaseline, usherGateOf } from './idle-usher.js';

export const SCHEDULER_STATE_SCHEMA = 'xinyun-scheduler-state/v1';
export const SCHEDULER_STATE_FILE = 'scheduler-state.json';
export const IDLE_SENSOR_STATE_SCHEMA = 'xinyun-idle-sensor-state/v1';
export const IDLE_SENSOR_STATE_VERSION = 1;
export const IDLE_SENSOR_STATE_FILE = 'idle-sensor-state.json';
export const IDLE_SENSOR_STATE_RELATIVE = `xinyun/${IDLE_SENSOR_STATE_FILE}`;
export const DEFAULT_BACKGROUND_INTERVAL_MS = 60000;
/** 构造惯性窗口（与 AWARENESS_BASELINE.inertia.horizonSeconds 一致）：过后 waking→awake。 */
export const WAKING_SETTLE_SECONDS = 1800;
export const DEFAULT_MAX_JOB_ATTEMPTS = 3;
export const BACKGROUND_JOB_STATUSES = Object.freeze(['pending', 'running', 'done', 'blocked', 'dead']);

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

let schedulerHooksInstalled = false;
/** 安装一次性 resolve hook：避免 core/refresh.js 的未用 proactive-rate 依赖按 cwd 读数据件。 */
function ensureSchedulerHooks() {
  if (schedulerHooksInstalled) return;
  schedulerHooksInstalled = true;
  if (typeof registerHooks !== 'function') return;
  try {
    registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier === './proactive-rate.js'
          && typeof context?.parentURL === 'string'
          && /\/core\/refresh\.js$/u.test(context.parentURL)) {
          return {
            url: new URL('./scheduler-refresh-stub.js', import.meta.url).href,
            shortCircuit: true,
          };
        }
        return nextResolve(specifier, context);
      },
    });
  } catch {
    // 宿主 Node 不支持 registerHooks 时保持原样：缺该能力会在加载 scheduler 时报错并可见诊断。
  }
}

const schedulerModule = () => {
  ensureSchedulerHooks();
  return loadSync('../../../app/dist/core/scheduler.js');
};
const heartbeatModule = () => loadSync('../../../app/dist/core/heartbeat.js');

function corruptError(message, detail) {
  return new XinyunError('FILE_CORRUPT', message, { stage: 'background', detail });
}

function schemaError(message, detail) {
  return new XinyunError('UNSUPPORTED_SCHEMA_VERSION', message, { stage: 'background', detail });
}

function idleStateError(code, message) {
  return new XinyunError(code, `[background:idle-sensor] ${message}`, { stage: 'background' });
}

/** 空闲感受器运行态空形状（不是记忆/角色真相）。 */
export function emptyIdleSensorState() {
  return {
    schema: IDLE_SENSOR_STATE_SCHEMA,
    version: IDLE_SENSOR_STATE_VERSION,
    lastSampledAt: null,
    lastFingerprint: null,
    lastWakeAt: null,
    lastResult: null,
    nextReason: null,
    lastAction: null,
  };
}

/** 校验空闲感受器运行态；坏形状/未知 schema 抛（不静默重置、不带绝对路径）。 */
export function validateIdleSensorState(raw) {
  const where = IDLE_SENSOR_STATE_RELATIVE;
  if (!isRecord(raw)) throw idleStateError('FILE_CORRUPT', `感受器状态不是 JSON 对象（${where}）`);
  if (raw.schema !== IDLE_SENSOR_STATE_SCHEMA) {
    throw idleStateError('UNSUPPORTED_SCHEMA_VERSION', `不支持的空闲感受器状态 schema：${String(raw.schema)}（期望 ${IDLE_SENSOR_STATE_SCHEMA}，${where}）`);
  }
  if (raw.version !== IDLE_SENSOR_STATE_VERSION) {
    throw idleStateError('UNSUPPORTED_SCHEMA_VERSION', `不支持的空闲感受器状态 version：${String(raw.version)}（期望 ${String(IDLE_SENSOR_STATE_VERSION)}，${where}）`);
  }
  if (!(raw.lastSampledAt === null || isFiniteNumber(raw.lastSampledAt))) {
    throw idleStateError('FILE_CORRUPT', `感受器状态 lastSampledAt 必须是数字或 null（${where}）`);
  }
  if (!(raw.lastFingerprint === null || isRecord(raw.lastFingerprint))) {
    throw idleStateError('FILE_CORRUPT', `感受器状态 lastFingerprint 必须是对象或 null（${where}）`);
  }
  if (!(raw.lastWakeAt === null || isFiniteNumber(raw.lastWakeAt))) {
    throw idleStateError('FILE_CORRUPT', `感受器状态 lastWakeAt 必须是数字或 null（${where}）`);
  }
  if (!(raw.lastResult === null || typeof raw.lastResult === 'string')) {
    throw idleStateError('FILE_CORRUPT', `感受器状态 lastResult 必须是字符串或 null（${where}）`);
  }
  if (!(raw.nextReason === null || typeof raw.nextReason === 'string')) {
    throw idleStateError('FILE_CORRUPT', `感受器状态 nextReason 必须是字符串或 null（${where}）`);
  }
  if (!(raw.lastAction === null || raw.lastAction === undefined || isRecord(raw.lastAction))) {
    throw idleStateError('FILE_CORRUPT', `感受器状态 lastAction 必须是对象或 null（${where}）`);
  }
  return raw;
}

/** 把 onIdleWake 回调的返回值压成可诊断摘要（只读，不写第二存储）。 */
function idleActionSummaryOf(outcome) {
  if (!isRecord(outcome)) return null;
  return {
    ok: outcome.ok === true,
    kind: typeof outcome.kind === 'string' ? sanitizeIdleText(outcome.kind, 40) : null,
    action: typeof outcome.action === 'string' ? sanitizeIdleText(outcome.action, 40) : null,
    tool: typeof outcome.tool === 'string' ? sanitizeIdleText(outcome.tool, 100) : null,
    executed: outcome.executed === true,
    gaps: Array.isArray(outcome.gaps)
      ? outcome.gaps.slice(0, 3).map((gap) => sanitizeIdleText(String(gap), 200))
      : [],
  };
}

/** 只读加载某档案空闲感受器运行态（不写盘；坏文件返回 status:'corrupt'，不覆盖）。 */
export function loadIdleSensorState(runtimeDir, io = NODE_IO) {
  const statePath = xinyunPaths(runtimeDir).idleSensorStatePath;
  let raw;
  try {
    raw = readJsonFile(statePath, io);
  } catch (error) {
    const message = sanitizeIdleText(messageOf(error), 200);
    return {
      status: 'corrupt',
      exists: true,
      state: null,
      error: { code: 'FILE_CORRUPT', message: `idle-sensor-state.json 损坏或不是合法 JSON：${message}` },
    };
  }
  if (raw === null) return { status: 'missing', exists: false, state: null, error: null };
  try {
    const state = validateIdleSensorState(raw);
    return { status: 'ok', exists: true, state, error: null };
  } catch (error) {
    return {
      status: 'corrupt',
      exists: true,
      state: null,
      error: {
        code: typeof error?.code === 'string' ? error.code : 'FILE_CORRUPT',
        message: sanitizeIdleText(messageOf(error), 240),
      },
    };
  }
}

function errorSummary(error) {
  return {
    code: typeof error?.code === 'string' ? error.code : null,
    message: messageOf(error),
    ...(error?.detail === undefined ? {} : { detail: error.detail }),
  };
}

/** 新档案状态（尚未 tick 过）。 */
export function initialState(now = null) {
  return {
    schema: SCHEDULER_STATE_SCHEMA,
    lastTimerAt: null,
    lastBeatAt: null,
    lastTickAt: null,
    heartbeat: null,
    lastHeartbeatStatus: null,
    fired: {},
    outbox: [],
    updatedAt: isFiniteNumber(now) ? now : 0,
    lastError: null,
  };
}

/** 校验状态文件；坏形状/未知 schema 都抛 XinyunError（不静默重置）。 */
export function validateSchedulerState(raw, context = {}) {
  const { archiveId = null, statePath = null } = context;
  const wrap = (error) => {
    error.archiveId = archiveId;
    return error;
  };
  if (!isRecord(raw)) {
    throw wrap(corruptError(`调度状态不是 JSON 对象${statePath === null ? '' : `（${statePath}）`}`, { statePath }));
  }
  if (raw.schema !== SCHEDULER_STATE_SCHEMA) {
    throw wrap(schemaError(`不支持的调度状态 schema：${String(raw.schema)}（期望 ${SCHEDULER_STATE_SCHEMA}）`, {
      statePath, schema: raw.schema ?? null,
    }));
  }
  for (const field of ['lastTimerAt', 'lastTickAt']) {
    if (field === 'lastTickAt' && raw[field] === undefined) continue;
    if (!(raw[field] === null || isFiniteNumber(raw[field]))) {
      throw wrap(corruptError(`调度状态字段 ${field} 必须是数字或 null`, { statePath, field }));
    }
  }
  if (!(raw.lastBeatAt === null || isFiniteNumber(raw.lastBeatAt))) {
    throw wrap(corruptError('调度状态字段 lastBeatAt 必须是数字或 null', { statePath }));
  }
  if (!(raw.heartbeat === null || (isRecord(raw.heartbeat)
    && isFiniteNumber(raw.heartbeat.intervalMs) && raw.heartbeat.intervalMs > 0
    && isFiniteNumber(raw.heartbeat.changedAt)))) {
    throw wrap(corruptError('调度状态字段 heartbeat 必须是 null 或 { intervalMs>0, changedAt }', { statePath }));
  }
  if (raw.lastHeartbeatStatus !== undefined && raw.lastHeartbeatStatus !== null && !isRecord(raw.lastHeartbeatStatus)) {
    throw wrap(corruptError('调度状态字段 lastHeartbeatStatus 必须是对象或 null', { statePath }));
  }
  if (!isRecord(raw.fired)) {
    throw wrap(corruptError('调度状态字段 fired 必须是对象', { statePath }));
  }
  for (const [key, value] of Object.entries(raw.fired)) {
    if (!isFiniteNumber(value)) {
      throw wrap(corruptError(`调度状态 fired[${key}] 必须是数字`, { statePath, key }));
    }
  }
  if (!Array.isArray(raw.outbox)) {
    throw wrap(corruptError('调度状态字段 outbox 必须是数组', { statePath }));
  }
  for (const [index, job] of raw.outbox.entries()) {
    if (!isRecord(job)
      || typeof job.id !== 'string' || job.id === ''
      || typeof job.kind !== 'string' || job.kind === ''
      || typeof job.idempotencyKey !== 'string' || job.idempotencyKey === ''
      || !isFiniteNumber(job.dueAt)
      || typeof job.cause !== 'string' || job.cause === ''
      || !BACKGROUND_JOB_STATUSES.includes(job.status)
      || !Number.isInteger(job.attempts) || job.attempts < 0
      || !isFiniteNumber(job.createdAt) || !isFiniteNumber(job.updatedAt)
      || !(job.lastError === null || job.lastError === undefined || typeof job.lastError === 'string')) {
      throw wrap(corruptError(`调度状态 outbox[${String(index)}] 形状不对`, { statePath, index }));
    }
  }
  if (!isFiniteNumber(raw.updatedAt)) {
    throw wrap(corruptError('调度状态字段 updatedAt 必须是数字', { statePath }));
  }
  if (raw.lastError !== undefined && raw.lastError !== null && !isRecord(raw.lastError) && typeof raw.lastError !== 'string') {
    throw wrap(corruptError('调度状态字段 lastError 必须是对象/字符串或 null', { statePath }));
  }
  return raw;
}

/** 只读读取 dataDir 下的 JSON 数据件（返回 {exists, value, error}，不抛）。 */
function readDataFile(dataDir, name) {
  const file = join(dataDir, name);
  if (!existsSync(file)) return { exists: false, value: null, error: null, file };
  try {
    const text = readFileSync(file, 'utf8').replace(/^\uFEFF/u, '');
    return { exists: true, value: JSON.parse(text), error: null, file };
  } catch (error) {
    return { exists: true, value: null, error: messageOf(error), file };
  }
}

/**
 * 读取并校验后台调度配置；缺字段/坏文件都记入 errors/gaps（不发明默认值）。
 * @param {string} dataDir
 */
export function loadBackgroundConfig(dataDir) {
  const sources = {};
  const errors = [];
  const gaps = [];
  const config = {
    dataDir: typeof dataDir === 'string' ? dataDir : '',
    ok: false,
    cut: null,
    weekStartDay: null,
    calendar: { birthdays: [], festivals: [] },
    debts: [],
    heartbeat: { enabled: false, config: null, reason: '', source: 'missing' },
    sources,
    gaps,
    errors,
  };
  if (typeof dataDir !== 'string' || dataDir.trim() === '') {
    errors.push('缺 dataDir：无法读取 refresh-config.json / calendar-config.json（不发明 dayCut/weekStartDay）');
    config.heartbeat.reason = '缺少 dataDir，无法读取 proactive-config.json';
    gaps.push(config.heartbeat.reason);
    return config;
  }
  const scheduler = schedulerModule();
  const heartbeat = heartbeatModule();

  // 1) dayCut：refresh-config.json#dayCut
  const refreshFile = readDataFile(dataDir, 'refresh-config.json');
  if (!refreshFile.exists) {
    errors.push('缺 refresh-config.json：dayCut(offsetHours/splitHour) 未提供（不发明默认日切）');
    sources.dayCut = 'missing refresh-config.json';
  } else if (refreshFile.error !== null) {
    errors.push(`refresh-config.json 损坏：${refreshFile.error}`);
    sources.dayCut = 'corrupt refresh-config.json';
  } else if (!isRecord(refreshFile.value) || !isRecord(refreshFile.value.dayCut)) {
    errors.push('refresh-config.json 缺 dayCut 对象（不发明默认日切）');
    sources.dayCut = 'refresh-config.json#dayCut missing';
  } else {
    try {
      scheduler.assertDayCut(refreshFile.value.dayCut);
      config.cut = {
        offsetHours: refreshFile.value.dayCut.offsetHours,
        splitHour: refreshFile.value.dayCut.splitHour,
      };
      sources.dayCut = 'refresh-config.json#dayCut';
    } catch (error) {
      errors.push(`refresh-config.json#dayCut 无效：${messageOf(error)}`);
      sources.dayCut = 'refresh-config.json#dayCut invalid';
    }
  }

  // 2) weekStartDay + 可选生日/年节：calendar-config.json
  const calendarFile = readDataFile(dataDir, 'calendar-config.json');
  let calendarRaw = null;
  if (!calendarFile.exists) {
    errors.push('缺 calendar-config.json：weekStartDay 未提供（不发明周起始）');
    sources.weekStartDay = 'missing calendar-config.json';
    sources.birthdays = 'empty (无 calendar-config.json)';
    sources.festivals = 'empty (无 calendar-config.json)';
    gaps.push('calendar.birthdays/festivals：无数据件 ⇒ 空数组（不发明生日/年节）');
  } else if (calendarFile.error !== null) {
    errors.push(`calendar-config.json 损坏：${calendarFile.error}`);
    sources.weekStartDay = 'corrupt calendar-config.json';
    sources.birthdays = 'empty (calendar-config.json 损坏)';
    sources.festivals = 'empty (calendar-config.json 损坏)';
  } else if (!isRecord(calendarFile.value)) {
    errors.push('calendar-config.json 不是 JSON 对象');
    sources.weekStartDay = 'invalid calendar-config.json';
    sources.birthdays = 'empty (calendar-config.json 无效)';
    sources.festivals = 'empty (calendar-config.json 无效)';
  } else {
    calendarRaw = calendarFile.value;
    if (calendarRaw.weekStartDay === undefined) {
      errors.push('calendar-config.json 缺 weekStartDay（0–6，不发明周起始）');
      sources.weekStartDay = 'calendar-config.json#weekStartDay missing';
    } else {
      try {
        scheduler.assertWeekStartDay(calendarRaw.weekStartDay);
        config.weekStartDay = calendarRaw.weekStartDay;
        sources.weekStartDay = 'calendar-config.json#weekStartDay';
      } catch (error) {
        errors.push(`calendar-config.json#weekStartDay 无效：${messageOf(error)}`);
        sources.weekStartDay = 'calendar-config.json#weekStartDay invalid';
      }
    }
    const loadDateList = (kind, separateFile) => {
      const inline = calendarRaw[kind];
      if (Array.isArray(inline)) {
        return { list: inline, source: `calendar-config.json#${kind}` };
      }
      const separate = readDataFile(dataDir, separateFile);
      if (separate.exists) {
        if (separate.error !== null) {
          errors.push(`${separateFile} 损坏：${separate.error}`);
          return { list: [], source: `${separateFile} corrupt` };
        }
        const rawList = Array.isArray(separate.value)
          ? separate.value
          : (isRecord(separate.value) && Array.isArray(separate.value[kind]) ? separate.value[kind] : null);
        if (rawList === null) {
          errors.push(`${separateFile} 形状不对（期望数组或 { ${kind}: [] }）`);
          return { list: [], source: `${separateFile} invalid` };
        }
        return { list: rawList, source: separateFile };
      }
      return {
        list: [],
        source: `empty (calendar-config.json#${kind} 与 ${separateFile} 均不存在)`,
      };
    };
    const birthdays = loadDateList('birthdays', 'calendar-birthdays.json');
    const festivals = loadDateList('festivals', 'calendar-festivals.json');
    config.calendar = { birthdays: birthdays.list, festivals: festivals.list };
    sources.birthdays = birthdays.source;
    sources.festivals = festivals.source;
    if (birthdays.list.length === 0) gaps.push('calendar.birthdays：无数据件条目 ⇒ 空数组（不发明生日）');
    if (festivals.list.length === 0) gaps.push('calendar.festivals：无数据件条目 ⇒ 空数组（不发明年节）');
    try {
      scheduler.assertCalendar(config.calendar);
    } catch (error) {
      errors.push(`calendar birthdays/festivals 无效：${messageOf(error)}`);
    }
  }

  // 3) debts：若 dataDir 有 debts.json 则读；没有则空数组（允许空，不发明欠账）
  const debtsFile = readDataFile(dataDir, 'debts.json');
  if (!debtsFile.exists) {
    config.debts = [];
    sources.debts = 'empty（无 debts.json 数据件，允许空数组）';
  } else if (debtsFile.error !== null) {
    errors.push(`debts.json 损坏：${debtsFile.error}`);
    sources.debts = 'corrupt debts.json';
  } else {
    const rawDebts = Array.isArray(debtsFile.value)
      ? debtsFile.value
      : (isRecord(debtsFile.value) && Array.isArray(debtsFile.value.debts) ? debtsFile.value.debts : null);
    if (rawDebts === null) {
      errors.push('debts.json 形状不对（期望数组或 { debts: [] }）');
      sources.debts = 'invalid debts.json';
    } else {
      const normalized = [];
      for (const [index, debt] of rawDebts.entries()) {
        if (!isRecord(debt) || typeof debt.id !== 'string' || debt.id.trim() === '' || !isFiniteNumber(debt.dueAt)) {
          errors.push(`debts.json[${String(index)}] 必须是 { id: 非空字符串, dueAt: 有限数 }`);
          continue;
        }
        normalized.push({ id: debt.id, dueAt: debt.dueAt });
      }
      config.debts = normalized;
      sources.debts = 'debts.json';
    }
  }

  // 4) heartbeat 配置：proactive-config.json（明确 enabled===true 才启用）
  const proactiveFile = readDataFile(dataDir, 'proactive-config.json');
  if (!proactiveFile.exists) {
    config.heartbeat = {
      enabled: false,
      config: null,
      reason: '心跳未启用：缺 proactive-config.json（不调用 beat）',
      source: 'missing proactive-config.json',
    };
    gaps.push(config.heartbeat.reason);
  } else if (proactiveFile.error !== null) {
    config.heartbeat = {
      enabled: false,
      config: null,
      reason: `心跳未启用：proactive-config.json 损坏（${proactiveFile.error}）`,
      source: 'corrupt proactive-config.json',
    };
    gaps.push(config.heartbeat.reason);
  } else if (!isRecord(proactiveFile.value) || proactiveFile.value.enabled !== true) {
    const enabledValue = isRecord(proactiveFile.value) ? proactiveFile.value.enabled : undefined;
    config.heartbeat = {
      enabled: false,
      config: null,
      reason: `心跳未启用：proactive-config.json.enabled=${JSON.stringify(enabledValue)}（不是 true；不调用 beat）`,
      source: 'proactive-config.json#enabled',
    };
    gaps.push(config.heartbeat.reason);
  } else if (!isRecord(proactiveFile.value.heartbeat)) {
    config.heartbeat = {
      enabled: true,
      config: null,
      reason: '心跳已启用但缺 HeartbeatConfig（proactive-config.json#heartbeat）',
      source: 'proactive-config.json#heartbeat missing',
    };
    gaps.push(config.heartbeat.reason);
  } else {
    try {
      heartbeat.assertHeartbeatConfig(proactiveFile.value.heartbeat);
      config.heartbeat = {
        enabled: true,
        config: proactiveFile.value.heartbeat,
        reason: '心跳已启用（需注入 arousal/rate 才调用 beat）',
        source: 'proactive-config.json#heartbeat',
      };
    } catch (error) {
      config.heartbeat = {
        enabled: true,
        config: null,
        reason: `心跳已启用但 HeartbeatConfig 无效：${messageOf(error)}`,
        source: 'proactive-config.json#heartbeat invalid',
      };
      gaps.push(config.heartbeat.reason);
    }
  }

  config.ok = errors.length === 0 && config.cut !== null && config.weekStartDay !== null;
  return config;
}

/** 读取某档案的持久调度状态（只读；缺失返回 null，坏文件抛）。 */
export function readSchedulerStateFile(runtimeDir, io = NODE_IO, context = {}) {
  const statePath = xinyunPaths(runtimeDir).schedulerStatePath;
  let raw;
  try {
    raw = readJsonFile(statePath, io);
  } catch (error) {
    throw corruptError(`调度状态文件损坏或不是合法 JSON（${statePath}）：${messageOf(error)}`, {
      statePath, archiveId: context.archiveId ?? null,
    });
  }
  if (raw === null) return { exists: false, state: null, statePath };
  const state = validateSchedulerState(raw, {
    statePath,
    archiveId: context.archiveId ?? null,
  });
  return { exists: true, state, statePath };
}

function normalizeNow(value) {
  if (!isFiniteNumber(value)) throw new XinyunError('INVALID_INPUT', '后台 tick 需要有限的 epoch 秒时刻', { stage: 'background' });
  return Math.floor(value);
}

function pendingCountOf(outbox) {
  return outbox.filter((job) => job.status === 'pending').length;
}

function statusCountsOf(outbox) {
  const counts = {};
  for (const job of outbox) counts[job.status] = (counts[job.status] ?? 0) + 1;
  return counts;
}

function jobOfCall(call, now) {
  return {
    id: `job:${call.idempotencyKey}`,
    kind: call.job,
    idempotencyKey: call.idempotencyKey,
    dueAt: call.dueAt,
    cause: call.cause,
    status: 'pending',
    attempts: 0,
    createdAt: now,
    updatedAt: now,
    lastError: null,
    payload: { detail: call.detail },
  };
}

/**
 * 后台调度服务。
 */
export class BackgroundService {
  /**
   * @param {{
   *   store: import('./archive-store.js').ArchiveStore,
   *   dataDir: string,
   *   clock?: () => number,
   *   tickIntervalMs?: number,
   *   jobRunner?: (job: object, context: object) => unknown | Promise<unknown>,
   *   heartbeatInput?: (archiveId: string, context: object) => {arousal: number, rate: number} | null | Promise<{arousal: number, rate: number} | null>,
   *   timers?: {setInterval?: Function, clearInterval?: Function, setImmediate?: Function, clearImmediate?: Function},
   *   idleEnabled?: boolean | (() => boolean),
   *   onIdleWake?: (payload: object) => unknown | Promise<unknown>,
   *   idleTools?: readonly object[] | ((context: object) => readonly object[] | Promise<readonly object[]>),
   *   idleToolsProvider?: (context: object) => readonly object[] | Promise<readonly object[]>,
   * }} options
   */
  constructor(options = {}) {
    if (!options.store || typeof options.store.list !== 'function' || typeof options.store.withArchiveLock !== 'function') {
      throw new TypeError('createBackgroundService 需要 ArchiveStore');
    }
    this.store = options.store;
    this.dataDir = typeof options.dataDir === 'string' ? options.dataDir : '';
    this.repairWorkspaceMembership = typeof options.repairWorkspaceMembership === 'function'
      ? options.repairWorkspaceMembership
      : null;
    this.ensureArchiveRoute = typeof options.ensureArchiveRoute === 'function'
      ? options.ensureArchiveRoute
      : null;
    const storeClock = typeof this.store.clock === 'function' ? () => this.store.clock() : () => Math.floor(Date.now() / 1000);
    this.clock = typeof options.clock === 'function' ? options.clock : storeClock;
    this.intervalMs = isFiniteNumber(options.tickIntervalMs) && options.tickIntervalMs > 0
      ? Math.floor(options.tickIntervalMs)
      : DEFAULT_BACKGROUND_INTERVAL_MS;
    this.jobRunner = typeof options.jobRunner === 'function' ? options.jobRunner : null;
    this.maxJobAttempts = Number.isInteger(options.maxJobAttempts) && options.maxJobAttempts > 0
      ? options.maxJobAttempts
      : DEFAULT_MAX_JOB_ATTEMPTS;
    this.heartbeatInput = typeof options.heartbeatInput === 'function' ? options.heartbeatInput : null;
    // 现实同步注入面（测试传 fake fetchText/timeoutMs/endpoints；生产留空走 compiled 默认）。
    this.weatherSyncOptions = isRecord(options.weatherSync) ? { ...options.weatherSync } : null;
    this.creedTick = typeof options.creedTick === 'function' ? options.creedTick : null;
    const rawIdleTools = options.idleToolsProvider !== undefined ? options.idleToolsProvider : options.idleTools;
    this.idleToolsProvider = typeof rawIdleTools === 'function'
      ? rawIdleTools
      : (Array.isArray(rawIdleTools) ? () => rawIdleTools : null);
    this.idleEnabled = options.idleEnabled;
    this.onIdleWake = typeof options.onIdleWake === 'function' ? options.onIdleWake : null;
    this.ctx = options.ctx ?? null;
    this.llmConfig = isRecord(options.llmConfig) ? { ...options.llmConfig } : {};
    this.timers = isRecord(options.timers) ? options.timers : {};
    this._inflight = new Map();
    this._errors = new Map();
    this._lastTicks = new Map();
    this._heartbeatStatus = new Map();
    this._snapshotErrors = new Map();
    this._idleStatuses = new Map();
    this._started = false;
    this._disposed = false;
    this._intervalHandle = null;
    this._startupHandle = null;
    this._lastAllTickAt = null;
    this._lastTickError = null;
  }

  _nowFrom(value) {
    const raw = isFiniteNumber(value) ? value : this.clock();
    const seconds = isFiniteNumber(raw) ? raw : raw?.epochSeconds;
    return normalizeNow(seconds);
  }

  _safeNow() {
    try { return this._nowFrom(undefined); } catch { return null; }
  }

  _recordError(archiveId, phase, error) {
    this._errors.set(archiveId, {
      at: this._safeNow(),
      phase,
      ...errorSummary(error),
    });
  }

  _recordSurfaceError(archiveId, phase, error) {
    const entry = { at: this._safeNow(), phase, ...errorSummary(error) };
    this._errors.set(archiveId, entry);
    return entry;
  }

  /**
   * 注册定时器与启动补跑（不阻塞 apply；失败只记录诊断不崩溃）。
   */
  start(options = {}) {
    if (this._disposed) return { started: false, reason: 'disposed' };
    if (this._started) return { started: false, reason: 'already-started' };
    this._started = true;
    const setIntervalFn = typeof this.timers.setInterval === 'function' ? this.timers.setInterval : setInterval;
    const clearIntervalFn = typeof this.timers.clearInterval === 'function' ? this.timers.clearInterval : clearInterval;
    const setImmediateFn = typeof this.timers.setImmediate === 'function' ? this.timers.setImmediate : setImmediate;
    this._clearIntervalFn = clearIntervalFn;
    this._clearImmediateFn = typeof this.timers.clearImmediate === 'function' ? this.timers.clearImmediate : clearImmediate;
    const wake = () => {
      if (this._disposed) return;
      void this.tickAll().catch((error) => {
        this._lastTickError = { at: this._safeNow(), phase: 'interval', ...errorSummary(error) };
      });
    };
    const intervalHandle = setIntervalFn(wake, this.intervalMs);
    if (intervalHandle !== null && intervalHandle !== undefined && typeof intervalHandle.unref === 'function') {
      intervalHandle.unref();
    }
    this._intervalHandle = intervalHandle;
    if (options.runStartup !== false) {
      const startupHandle = setImmediateFn(() => {
        this._startupHandle = null;
        if (this._disposed) return;
        void this.tickAll().catch((error) => {
          this._lastTickError = { at: this._safeNow(), phase: 'startup', ...errorSummary(error) };
        });
      });
      if (startupHandle !== null && startupHandle !== undefined && typeof startupHandle.unref === 'function') {
        startupHandle.unref();
      }
      this._startupHandle = startupHandle;
    }
    return { started: true, intervalMs: this.intervalMs, startupScheduled: options.runStartup !== false };
  }

  /** 停止定时器并标记已释放（幂等；不等待在飞 tick）。 */
  dispose() {
    const alreadyDisposed = this._disposed;
    this._disposed = true;
    this._started = false;
    if (this._intervalHandle !== null && this._intervalHandle !== undefined) {
      const handle = this._intervalHandle;
      this._intervalHandle = null;
      const clearIntervalFn = typeof this._clearIntervalFn === 'function' ? this._clearIntervalFn : clearInterval;
      try { clearIntervalFn(handle); } catch { /* 清理失败不影响释放 */ }
    }
    if (this._startupHandle !== null && this._startupHandle !== undefined) {
      const handle = this._startupHandle;
      this._startupHandle = null;
      const clearImmediateFn = typeof this._clearImmediateFn === 'function' ? this._clearImmediateFn : clearImmediate;
      try { clearImmediateFn(handle); } catch { /* 清理失败不影响释放 */ }
    }
    return { alreadyDisposed, errors: [] };
  }

  stop() {
    return this.dispose();
  }

  /**
   * tick 全部档案（逐个隔离失败；每个档案内部再走单飞 + 档案锁）。
   */
  async tickAll(options = {}) {
    if (this._disposed) return { ok: false, skipped: 'disposed', results: [] };
    let entries;
    try {
      entries = this.store.list();
    } catch (error) {
      const entry = this._recordSurfaceError('*', 'list-archives', error);
      this._lastTickError = entry;
      return { ok: false, results: [], error: entry };
    }
    let now;
    try {
      now = this._nowFrom(options.now);
    } catch (error) {
      const entry = this._recordSurfaceError('*', 'clock', error);
      this._lastTickError = entry;
      return { ok: false, results: [], error: entry };
    }
    this._lastAllTickAt = now;
    const results = [];
    for (const item of entries) {
      const archiveId = typeof item?.id === 'string' ? item.id : null;
      if (archiveId === null) continue;
      results.push(await this.tickArchive(archiveId, { now }));
    }
    return { ok: results.every((result) => result.ok === true), results };
  }

  /**
   * 单档案 tick：进程内 inflight 去重（同档案并发返回同一 Promise）+ ArchiveStore.withArchiveLock 串行化。
   */
  tickArchive(archiveId, options = {}) {
    if (this._disposed) return Promise.resolve({ ok: false, archiveId, skipped: 'disposed', reason: 'disposed' });
    if (typeof archiveId !== 'string' || archiveId.trim() === '') {
      return Promise.resolve({ ok: false, archiveId: null, error: { code: 'INVALID_INPUT', message: 'tickArchive 需要 archiveId' } });
    }
    const existing = this._inflight.get(archiveId);
    if (existing !== undefined) return existing;
    let promise;
    promise = this._tickArchiveOnce(archiveId, options).finally(() => {
      if (this._inflight.get(archiveId) === promise) this._inflight.delete(archiveId);
    });
    this._inflight.set(archiveId, promise);
    return promise;
  }

  async _tickArchiveOnce(archiveId, options = {}) {
    let now;
    let runtimeDir;
    try {
      now = this._nowFrom(options.now);
      runtimeDir = this.store.runtimeDirOf(archiveId);
    } catch (error) {
      const entry = this._recordSurfaceError(archiveId, 'resolve', error);
      return { ok: false, archiveId, error: entry };
    }
    const config = loadBackgroundConfig(this.dataDir);
    if (!config.ok) {
      const error = new XinyunError(
        'BACKGROUND_CONFIG_INVALID',
        `后台调度配置不完整（不发明 dayCut/weekStartDay）：${config.errors.join('; ')}`,
        { stage: 'background', archiveId, detail: { errors: config.errors } },
      );
      const entry = this._recordSurfaceError(archiveId, 'config', error);
      return { ok: false, archiveId, now, error: entry, configErrors: [...config.errors] };
    }
    let outcome;
    try {
      outcome = await this.store.withArchiveLock(archiveId, { ownerSessionId: 'xinyun-background' }, async () => (
        this._tickLocked(archiveId, runtimeDir, now, config)
      ));
    } catch (error) {
      const entry = this._recordSurfaceError(archiveId, 'lock-or-save', error);
      return { ok: false, archiveId, now, error: entry };
    }
    if (outcome.ok === true) {
      this._lastTicks.set(archiveId, {
        at: now,
        timerReason: outcome.timerReason,
        addedJobs: outcome.addedJobs,
        outboxPending: outcome.outboxPending,
        firedCount: outcome.firedCount,
        heartbeatStatus: outcome.heartbeatStatus,
        clockBackward: outcome.clockBackward === true,
        workspaceMembership: outcome.workspaceMembership ?? null,
        snapshotCompletion: outcome.snapshotCompletion ?? null,
        naturalSleep: outcome.naturalSleep ?? null,
        naturalSleepError: outcome.naturalSleepError ?? null,
        creed: outcome.creed ?? null,
        weatherSync: outcome.weatherSync ?? null,
        weatherSyncError: outcome.weatherSyncError ?? null,
        worldLine: outcome.worldLine ?? null,
        worldLineError: outcome.worldLineError ?? null,
        idle: outcome.idle ?? null,
      });
      this._errors.delete(archiveId);
      if (this.jobRunner !== null) {
        try {
          const drained = await this.runPendingJobs(archiveId, { now });
          outcome.drain = drained;
        } catch (error) {
          outcome.drainError = this._recordSurfaceError(archiveId, 'outbox-drain', error);
        }
      }
    } else if (outcome.error !== undefined) {
      this._errors.set(archiveId, outcome.error);
    }
    return outcome;
  }

  /** 唯一总开关：注入 idleEnabled（boolean/函数）优先；否则读 dataDir/proactive-config.json#enabled（缺/错按 false+gap）。 */
  _resolveIdleGate() {
    const gaps = [];
    if (typeof this.idleEnabled === 'boolean') {
      if (!this.idleEnabled) gaps.push('空闲唤醒未启用：注入 idleEnabled=false ⇒ 不调 onIdleWake');
      return { enabled: this.idleEnabled, reason: this.idleEnabled ? 'idleEnabled=true' : 'idleEnabled=false', gaps };
    }
    if (typeof this.idleEnabled === 'function') {
      let value;
      try {
        value = this.idleEnabled();
      } catch (error) {
        gaps.push(`读取注入 idleEnabled 失败：${sanitizeIdleText(messageOf(error), 160)} ⇒ 按 false（不调 onIdleWake）`);
        return { enabled: false, reason: 'idleEnabled-error', gaps };
      }
      if (typeof value === 'boolean') {
        if (!value) gaps.push('空闲唤醒未启用：注入 idleEnabled()=false ⇒ 不调 onIdleWake');
        return { enabled: value, reason: value ? 'idleEnabled=true' : 'idleEnabled=false', gaps };
      }
      gaps.push('注入 idleEnabled 返回值不是布尔 ⇒ 按 false（不调 onIdleWake）');
      return { enabled: false, reason: 'idleEnabled-invalid', gaps };
    }
    // 仅隔离 lab 用：显式环境开关注入，不改产品 proactive-config.json；生产不设置此变量。
    if (process.env.XINYUN_LAB_IDLE_ENABLED === '1') {
      return { enabled: true, reason: 'lab-only env XINYUN_LAB_IDLE_ENABLED=1', gaps };
    }
    const file = join(this.dataDir, 'proactive-config.json');
    const io = this.store?.io ?? NODE_IO;
    let raw;
    try {
      raw = readJsonFile(file, io);
    } catch (error) {
      gaps.push(`读取 proactive-config.json 失败：${sanitizeIdleText(messageOf(error), 160)} ⇒ 空闲唤醒按关闭（不调 onIdleWake）`);
      return { enabled: false, reason: 'proactive-config-error', gaps };
    }
    if (raw === null) {
      gaps.push('缺 proactive-config.json ⇒ 空闲唤醒按关闭（不调 onIdleWake）');
      return { enabled: false, reason: 'proactive-config-missing', gaps };
    }
    if (!isRecord(raw)) {
      gaps.push('proactive-config.json 不是对象 ⇒ 空闲唤醒按关闭（不调 onIdleWake）');
      return { enabled: false, reason: 'proactive-config-invalid', gaps };
    }
    if (raw.enabled === true) {
      return { enabled: true, reason: 'proactive-config.json#enabled', gaps };
    }
    gaps.push(`空闲唤醒未启用：proactive-config.json.enabled=${JSON.stringify(raw.enabled) ?? 'undefined'}（不是 true）⇒ 不调 onIdleWake`);
    return { enabled: false, reason: 'proactive-config-disabled', gaps };
  }

  async _readIdleTools(context) {
    if (this.idleToolsProvider === null) return { tools: [], gaps: [] };
    try {
      const tools = await this.idleToolsProvider(context);
      if (!Array.isArray(tools)) {
        return { tools: [], gaps: ['空闲工具清单 provider 返回非数组 ⇒ 按 []（不影响内建候选）'] };
      }
      return { tools, gaps: [] };
    } catch (error) {
      return {
        tools: [],
        gaps: [`空闲工具清单 provider 失败：${sanitizeIdleText(messageOf(error), 160)} ⇒ 按 []`],
      };
    }
  }

  /**
   * 唯一脉冲里的单档案感受器 tick：只读感受 + 按变化过门（master 开关/睡眠/候选/材料），
   * 状态只落 `<runtimeDir>/xinyun/idle-sensor-state.json`（原子写；坏文件不覆盖）。
   */
  async _tickIdleSensor(archiveId, runtimeDir, now) {
    const io = this.store.io ?? NODE_IO;
    let binding;
    try {
      binding = readBinding(this.store, archiveId, io);
    } catch (error) {
      const idle = {
        ok: false,
        archiveId,
        enabled: false,
        lastSampledAt: null,
        lastWakeAt: null,
        lastReason: 'binding-error',
        lastOutcome: 'binding-error',
        sensorStateStatus: 'missing',
        gaps: [`已绑定会话检查失败：${sanitizeIdleText(messageOf(error), 180)}`],
      };
      this._idleStatuses.set(archiveId, idle);
      return idle;
    }
    if (binding === null) {
      const idle = {
        ok: true,
        archiveId,
        enabled: false,
        lastSampledAt: null,
        lastWakeAt: null,
        lastReason: 'unbound',
        lastOutcome: 'unbound',
        sensorStateStatus: 'missing',
        gaps: [],
      };
      this._idleStatuses.set(archiveId, idle);
      return idle;
    }

    const gate = this._resolveIdleGate();
    const gaps = [...gate.gaps];
    let ok = true;

    // 回合间隙替身生命周期 v1：唯一脉冲门控读 per-archive idle-usher.json（显式 runtimeDir）。
    // 缺文件按 armed 兼容放行；armed===false（用户回合已 disarm）不 wake；坏文件 fail-visible 按 false 不 wake、不覆盖。
    const usherGate = (() => {
      try {
        return usherGateOf({ loaded: loadUsher({ runtimeDir, io }) });
      } catch (error) {
        return {
          status: 'corrupt',
          allowed: false,
          armed: false,
          generation: null,
          reason: 'usher-state-corrupt',
          gaps: [`idle-usher.json 读取失败：${sanitizeIdleText(messageOf(error), 200)}`],
        };
      }
    })();
    if (Array.isArray(usherGate.gaps) && usherGate.gaps.length > 0) gaps.push(...usherGate.gaps);

    const loaded = loadIdleSensorState(runtimeDir, io);
    if (loaded.status === 'corrupt') {
      const idle = {
        ok: false,
        archiveId,
        enabled: gate.enabled,
        lastSampledAt: null,
        lastWakeAt: null,
        lastReason: 'sensor-state-corrupt',
        lastOutcome: 'sensor-state-corrupt',
        sensorStateStatus: 'corrupt',
        gaps: [...new Set([...gaps, loaded.error.message])],
        error: loaded.error,
      };
      this._idleStatuses.set(archiveId, idle);
      return idle;
    }
    const state = loaded.state ?? emptyIdleSensorState();
    let lastAction = isRecord(state.lastAction) ? state.lastAction : null;

    const toolsReading = await this._readIdleTools({ archiveId, runtimeDir, now });
    if (toolsReading.gaps.length > 0) gaps.push(...toolsReading.gaps);

    let sensor;
    try {
      sensor = readActivitySensor({
        runtimeDir,
        dataDir: this.dataDir,
        now,
        ...(state.lastFingerprint === null ? {} : { previousSnapshots: [state.lastFingerprint] }),
        tools: toolsReading.tools,
      });
    } catch (error) {
      const message = sanitizeIdleText(messageOf(error), 200);
      const idle = {
        ok: false,
        archiveId,
        enabled: gate.enabled,
        lastSampledAt: now,
        lastWakeAt: state.lastWakeAt,
        lastReason: 'sensor-error',
        lastOutcome: 'sensor-error',
        sensorStateStatus: loaded.status,
        gaps: [...new Set([...gaps, `空闲感受器读取失败：${message}`])],
        error: { code: typeof error?.code === 'string' ? error.code : 'ACTIVITY_SENSOR_FAILED', message },
      };
      this._idleStatuses.set(archiveId, idle);
      return idle;
    }

    if (sensor.ok !== true) {
      ok = false;
      if (Array.isArray(sensor.gaps) && sensor.gaps.length > 0) {
        for (const gap of sensor.gaps) gaps.push(`感受器：${sanitizeIdleText(String(gap), 180)}`);
      }
    }

    const changes = Array.isArray(sensor.changes) ? sensor.changes : [];
    // 安全闸：arm 后第一拍只重建基线（不 wake）。即使 master 关闭也可重建基线（不 wake）；
    // 回合结束自身造成的 turns/情绪/最后活动变化不会在下一拍被当成新的空闲变化。
    const rebuildBaseline = usherGate.armed === true && usherGate.baselinePending === true;
    let outcome;
    let nextReason;
    let wakeAt = state.lastWakeAt;

    if (rebuildBaseline) {
      outcome = 'usher-baseline';
      nextReason = 'usher-baseline';
    } else if (changes.length === 0) {
      outcome = state.lastFingerprint === null || sensor.firstRun === true ? 'baseline' : 'no-change';
      nextReason = 'waiting-for-change';
    } else if (!gate.enabled) {
      outcome = 'gate-disabled';
      nextReason = gate.reason || 'gate-disabled';
    } else if (usherGate.allowed !== true) {
      outcome = usherGate.status === 'corrupt' ? 'usher-state-corrupt' : 'usher-disarmed';
      nextReason = outcome;
    } else if (sensor.ok !== true) {
      outcome = 'no-materials';
      nextReason = 'no-materials';
    } else if (sensor.sleep?.phase === 'asleep') {
      outcome = 'sleeping';
      nextReason = 'sleeping';
    } else if (sensor.sleep?.phase === 'waking') {
      // 刚醒带睡眠惯性：唯一脉冲不主动触发空闲回合（避免刚醒就自言自语）；用户普通回合不经此门控
      outcome = 'waking';
      nextReason = 'waking-settling';
    } else {
      let candidates = null;
      try {
        candidates = buildIdleCandidates({
          now,
          dataDir: this.dataDir,
          runtimeDir,
          tools: toolsReading.tools,
        });
      } catch (error) {
        ok = false;
        gaps.push(`空闲候选不可用：${sanitizeIdleText(messageOf(error), 200)}`);
      }
      if (candidates === null) {
        outcome = 'no-candidates';
        nextReason = 'no-candidates';
      } else {
        if (Array.isArray(candidates.gaps) && candidates.gaps.length > 0) {
          for (const gap of candidates.gaps) gaps.push(`候选：${sanitizeIdleText(String(gap), 180)}`);
        }
        const available = Array.isArray(candidates.available) ? candidates.available : [];
        if (available.length === 0) {
          outcome = 'no-candidates';
          nextReason = 'no-candidates';
        } else if (this.onIdleWake === null) {
          wakeAt = now;
          outcome = 'wake-no-callback';
          nextReason = 'wake-already-triggered';
        } else {
          wakeAt = now;
          try {
            const wakeOutcome = await this.onIdleWake({
              archiveId,
              runtimeDir,
              now,
              changes,
              sensation: sensor,
              candidates,
            });
            const summary = idleActionSummaryOf(wakeOutcome);
            if (summary !== null) lastAction = summary;
            outcome = 'wake-called';
            nextReason = 'wake-already-triggered';
          } catch (error) {
            ok = false;
            outcome = 'wake-callback-failed';
            nextReason = 'callback-failed';
            gaps.push(`onIdleWake 回调失败：${sanitizeIdleText(messageOf(error), 200)}`);
          }
        }
      }
    }

    const nextState = {
      schema: IDLE_SENSOR_STATE_SCHEMA,
      version: IDLE_SENSOR_STATE_VERSION,
      lastSampledAt: now,
      lastFingerprint: isRecord(sensor.fingerprint) ? sensor.fingerprint : null,
      lastWakeAt: wakeAt,
      lastResult: outcome,
      nextReason,
      lastAction,
    };
    let wroteState = true;
    try {
      writeJsonAtomic(xinyunPaths(runtimeDir).idleSensorStatePath, nextState, io);
    } catch (error) {
      ok = false;
      wroteState = false;
      gaps.push(`idle-sensor-state.json 写入失败：${sanitizeIdleText(messageOf(error), 200)}`);
    }
    // 基线写入成功后才清除标记（原子写、generation 不增、不改 armed）；清除失败保留标记下一拍重试，
    // 坏 usher 文件由 markUsherBaseline 抛 FILE_CORRUPT 且不覆盖（fail-visible）。
    if (rebuildBaseline && wroteState) {
      try {
        markUsherBaseline({ runtimeDir, at: now, io });
      } catch (error) {
        ok = false;
        gaps.push(`idle-usher.json 基线标记清除失败：${sanitizeIdleText(messageOf(error), 200)}`);
      }
    }

    const idle = {
      ok,
      archiveId,
      enabled: gate.enabled,
      lastSampledAt: now,
      lastWakeAt: wakeAt,
      lastReason: nextReason,
      lastOutcome: outcome,
      sensorStateStatus: wroteState ? (loaded.status === 'missing' ? 'ok' : loaded.status) : loaded.status,
      gaps: [...new Set(gaps)],
      usher: {
        status: usherGate.status,
        allowed: usherGate.allowed === true,
        armed: usherGate.armed ?? null,
        generation: usherGate.generation ?? null,
        reason: usherGate.reason ?? null,
        baselinePending: usherGate.baselinePending === true,
      },
    };
    this._idleStatuses.set(archiveId, idle);
    return idle;
  }

  /** 只读替身门控视图（诊断用；脱敏、不含路径）。 */
  _usherViewFor(runtimeDir) {
    if (runtimeDir === null) {
      return { status: 'missing', allowed: true, armed: null, generation: 0, reason: 'missing-compatible', baselinePending: false, gaps: [] };
    }
    try {
      const gate = usherGateOf({ loaded: loadUsher({ runtimeDir, io: this.store.io ?? NODE_IO }) });
      return {
        status: gate.status,
        allowed: gate.allowed === true,
        armed: gate.armed ?? null,
        generation: gate.generation ?? null,
        reason: gate.reason ?? null,
        baselinePending: gate.baselinePending === true,
        gaps: Array.isArray(gate.gaps) ? gate.gaps : [],
      };
    } catch (error) {
      return {
        status: 'corrupt',
        allowed: false,
        armed: false,
        generation: null,
        reason: 'usher-state-corrupt',
        baselinePending: false,
        gaps: [`idle-usher.json 读取失败：${sanitizeIdleText(messageOf(error), 200)}`],
      };
    }
  }

  _idleDiagnosticFor(archiveId, runtimeDir, gate) {
    const io = this.store.io ?? NODE_IO;
    let loaded;
    if (runtimeDir === null) {
      loaded = { status: 'missing', state: null, error: null };
    } else {
      try {
        loaded = loadIdleSensorState(runtimeDir, io);
      } catch (error) {
        loaded = {
          status: 'corrupt',
          state: null,
          error: { code: 'FILE_CORRUPT', message: sanitizeIdleText(messageOf(error), 200) },
        };
      }
    }
    const mem = this._idleStatuses.get(archiveId) ?? null;
    const state = loaded.state;
    const usherView = this._usherViewFor(runtimeDir);
    const rawGaps = [];
    if (loaded.error?.message) rawGaps.push(loaded.error.message);
    if (usherView.status === 'corrupt') rawGaps.push(...usherView.gaps);
    if (mem !== null && Array.isArray(mem.gaps)) rawGaps.push(...mem.gaps);
    const gaps = [...new Set(rawGaps.map((gap) => sanitizeIdleText(String(gap), 240)))];
    return {
      enabled: gate.enabled,
      lastSampledAt: mem?.lastSampledAt ?? state?.lastSampledAt ?? null,
      lastWakeAt: mem?.lastWakeAt ?? state?.lastWakeAt ?? null,
      lastReason: mem?.lastReason ?? state?.nextReason ?? null,
      lastOutcome: mem?.lastOutcome ?? state?.lastResult ?? null,
      sensorStateStatus: loaded.status,
      gaps,
    };
  }

  async _tickLocked(archiveId, runtimeDir, now, config) {
    if (this.ensureArchiveRoute !== null) {
      try { this.ensureArchiveRoute(); } catch { /* 路由兜底失败不阻断后台 */ }
    }
    let workspaceMembership = null;
    if (this.repairWorkspaceMembership !== null) {
      try {
        workspaceMembership = await this.repairWorkspaceMembership(archiveId);
      } catch (error) {
        workspaceMembership = { ok: false, error: errorSummary(error) };
      }
    }
    let snapshotCompletion = null;
    try {
      const initSnapshot = loadSync('./init-snapshot.js');
      snapshotCompletion = initSnapshot.ensureSnapshotCompleteLocked({
        runtimeDir,
        dataDir: this.dataDir,
        nowSeconds: now,
        io: this.store.io ?? NODE_IO,
      });
      this._snapshotErrors.delete(archiveId);
    } catch (error) {
      const entry = { at: now, phase: 'snapshot-backfill', ...errorSummary(error) };
      this._snapshotErrors.set(archiveId, entry);
      snapshotCompletion = { ok: false, changed: false, error: entry };
    }
    // 现实同步刷新（仅 world.sync=true 的档案；复用 compiled TTL，在 world-line 刷新之前）：
    // 由 compiled store 写 <runtimeDir>/cache/wx-reality.json，使紧随其后的世界行读取能出城市/天气；
    // 不新增定时器；网络/配置失败只回结构化 gap 记诊断，不抛断 tick。
    let weatherSync = null;
    let weatherSyncError = null;
    try {
      const weatherSyncMod = loadSync('./weather-sync.js');
      if (weatherSyncMod.readSnapshotWorldSync(runtimeDir) === true) {
        weatherSync = await weatherSyncMod.syncWeatherReality({
          runtimeDir,
          dataDir: this.dataDir,
          nowSeconds: now,
          ...(this.weatherSyncOptions ?? {}),
        });
        if (weatherSync?.ok !== true) {
          weatherSyncError = {
            at: now,
            phase: 'weather-sync',
            code: 'WEATHER_SYNC_UNAVAILABLE',
            message: weatherSync?.gap ?? weatherSync?.reason ?? '现实同步不可用',
          };
        }
      }
    } catch (error) {
      weatherSync = null;
      weatherSyncError = { at: now, phase: 'weather-sync', code: 'WEATHER_SYNC_FAILED', message: messageOf(error) };
    }
    // 世界行刷新（启动/后台 tick 各档案按当前时刻刷新一次 snapshot.world.section 等读数）：
    // 失败只记诊断，不阻断调度与对话提交；同值幂等不写盘。
    let worldLine = null;
    let worldLineError = null;
    try {
      worldLine = loadSync('./world-line.js').refreshWorldLine({
        runtimeDir,
        dataDir: this.dataDir,
        nowSeconds: now,
        io: this.store.io ?? NODE_IO,
      });
      if (worldLine?.ok !== true) {
        worldLineError = {
          at: now,
          phase: 'world-line',
          code: 'WORLD_LINE_UNAVAILABLE',
          message: worldLine?.reason ?? '世界行不可用',
        };
      }
    } catch (error) {
      worldLine = null;
      worldLineError = { at: now, phase: 'world-line', code: 'WORLD_LINE_FAILED', message: messageOf(error) };
    }
    // 自然入睡/自然醒纯决策（P2l）：每拍一次，读同一 sleep-wake.json；失败只记诊断不阻断其它后台。
    let naturalSleep = null;
    let naturalSleepError = null;
    try {
      const io = this.store.io ?? NODE_IO;
      let energyAxis;
      try {
        const axes = loadSync('./awareness-inputs.js').axisValuesOfSnapshot({ runtimeDir, io });
        if (Number.isFinite(axes?.P6)) energyAxis = axes.P6;
      } catch {
        // snapshot 缺失/坏：不补 P6；naturalSleepTick 自己记 ENERGY_AXIS_MISSING gap。
      }
      // 缺睡眠状态的新档案显式初始化；waking 超过惯性窗口后 settle 回 awake。
      // 两者都只写同一 sleep-wake.json，坏文件交给 naturalSleepTick fail-visible。
      try {
        const sleepWake = loadSync('./sleep-wake.js');
        const loadedSleep = sleepWake.loadSleepWakeState({ runtimeDir, io });
        if (loadedSleep.exists !== true) {
          sleepWake.initializeSleepWakeState({ runtimeDir, at: now, recordedAt: now, io });
        } else if (loadedSleep.state?.phase === 'waking') {
          const since = loadedSleep.state.since ?? loadedSleep.state.lastWakeAt;
          if (Number.isFinite(since) && now - since >= WAKING_SETTLE_SECONDS) {
            sleepWake.settleWaking({ runtimeDir, at: now, recordedAt: now, io });
          }
        }
      } catch {
        // 坏状态由 naturalSleepTick 报 state-corrupt；这里不覆盖/不阻断。
      }
      naturalSleep = loadSync('./natural-sleep.js').naturalSleepTick({
        runtimeDir,
        now,
        io,
        ...(energyAxis === undefined ? {} : { energyAxis }),
      });
      if (naturalSleep?.ok !== true) {
        naturalSleepError = {
          at: now,
          phase: 'natural-sleep',
          code: naturalSleep?.error?.code ?? 'NATURAL_SLEEP_UNAVAILABLE',
          message: naturalSleep?.error?.message
            ?? (Array.isArray(naturalSleep?.gaps) ? naturalSleep.gaps.map((gap) => gap?.message ?? String(gap)).join('；') : '自然睡醒决策未执行'),
        };
      }
    } catch (error) {
      naturalSleepError = { at: now, phase: 'natural-sleep', ...errorSummary(error) };
      naturalSleep = {
        schema: 'xinyun-natural-sleep-tick/v1',
        ok: false,
        action: 'stay',
        reason: 'tick-error',
        changed: false,
        written: false,
        gaps: [`自然入睡/醒决策失败：${messageOf(error)} ⇒ 不写半状态、不阻断其它后台`],
      };
    }
    // 〔creed.post〕信念链后台拍（每拍最多 1 个 pending 桩）：整理只置 `<runtimeDir>/state/creed-pending.json`，
    // 本拍读它、按原 `runCreedInduction` 跑 1 个桩并记账；无标记/空标记 ⇒ 空拍（不调模型）；失败只进读数不阻断 tick。
    let creed = null;
    try {
      const runTick = this.creedTick ?? ((args) => loadSync('./creed.js').runCreedTick(args));
      creed = await runTick({
        runtimeDir,
        dataDir: this.dataDir,
        at: now,
        ctx: this.ctx,
        ...(Object.keys(this.llmConfig).length === 0 ? {} : { llmConfig: this.llmConfig }),
      });
    } catch (error) {
      const gap = `信念链后台拍失败：${messageOf(error)}`;
      creed = {
        schema: 'xinyun-creed/v1',
        ok: false,
        at: now,
        ran: false,
        peg: null,
        modelCalls: 0,
        gap,
        gaps: [gap],
      };
    }
    const statePath = xinyunPaths(runtimeDir).schedulerStatePath;
    let raw;
    try {
      raw = this.store._readJson(statePath, { stage: 'background', archiveId });
    } catch (error) {
      const entry = { at: now, phase: 'read-state', ...errorSummary(error) };
      return { ok: false, archiveId, now, error: entry, snapshotCompletion, naturalSleep, naturalSleepError, creed };
    }
    let state;
    try {
      state = raw === null
        ? initialState(now)
        : validateSchedulerState(raw, { statePath, archiveId });
    } catch (error) {
      const entry = { at: now, phase: 'validate-state', ...errorSummary(error) };
      return { ok: false, archiveId, now, error: entry, snapshotCompletion, naturalSleep, naturalSleepError, creed };
    }
    let saving = false;
    try {
      const scheduler = schedulerModule();
      const clockBackward = state.lastTimerAt !== null && now < state.lastTimerAt;
      let timerCalls = [];
      let timerReason;
      let nextFired = { ...state.fired };
      let nextLastTimerAt = state.lastTimerAt;
      if (clockBackward) {
        timerReason = `时钟回拨：now=${String(now)} < lastTimerAt=${String(state.lastTimerAt)} ⇒ 不反向补跑、锚点不回退`;
      } else {
        const result = scheduler.timer({
          now,
          lastTimerAt: state.lastTimerAt,
          cut: config.cut,
          weekStartDay: config.weekStartDay,
          calendar: config.calendar,
          debts: config.debts,
          state: { fired: state.fired },
        });
        timerCalls = result.calls;
        timerReason = result.reason;
        nextFired = result.state.fired;
        nextLastTimerAt = state.lastTimerAt === null ? now : Math.max(state.lastTimerAt, now);
      }

      // 心跳：仅 enabled===true + HeartbeatConfig + arousal/rate 都有才调用；不假造状态
      let heartbeatStatus;
      let beatCalls = [];
      let nextHeartbeat = state.heartbeat;
      let nextLastBeatAt = state.lastBeatAt;
      const hbConfig = config.heartbeat;
      if (!hbConfig.enabled) {
        heartbeatStatus = { called: false, reason: hbConfig.reason || '心跳未启用（不调用 beat）' };
      } else if (hbConfig.config === null) {
        heartbeatStatus = { called: false, reason: hbConfig.reason || '缺 HeartbeatConfig（不调用 beat）' };
      } else if (state.lastBeatAt !== null && now <= state.lastBeatAt) {
        heartbeatStatus = state.lastHeartbeatStatus ?? {
          called: false,
          reason: `now ≤ lastBeatAt（${String(now)} ≤ ${String(state.lastBeatAt)}）⇒ 不调用 beat`,
        };
      } else if (this.heartbeatInput === null) {
        heartbeatStatus = { called: false, reason: '缺 arousal/rate 输入（未注入 heartbeatInput；不调用 beat、不假造 heartbeat 状态）' };
      } else {
        let input = null;
        try {
          input = await this.heartbeatInput(archiveId, { now, state, store: this.store });
        } catch (error) {
          heartbeatStatus = { called: false, reason: `读取 arousal/rate 失败：${messageOf(error)}` };
        }
        if (input === null || input === undefined) {
          if (heartbeatStatus === undefined) {
            heartbeatStatus = { called: false, reason: '缺 arousal/rate 输入（heartbeatInput 返回空；不调用 beat）' };
          }
        } else if (!isRecord(input) || !isFiniteNumber(input.arousal) || !isFiniteNumber(input.rate)) {
          heartbeatStatus = { called: false, reason: 'arousal/rate 输入无效（必须是有限数；不调用 beat）' };
        } else if (heartbeatStatus === undefined) {
          try {
            const beatResult = scheduler.beat({
              now,
              lastBeatAt: state.lastBeatAt,
              arousal: input.arousal,
              rate: input.rate,
              heartbeatConfig: hbConfig.config,
              heartbeatState: state.heartbeat,
            });
            beatCalls = beatResult.calls;
            nextHeartbeat = beatResult.heartbeat.state;
            nextLastBeatAt = state.lastBeatAt === null ? now : Math.max(state.lastBeatAt, now);
            heartbeatStatus = {
              called: true,
              reason: beatResult.reason,
              intervalMs: beatResult.heartbeat.intervalMs,
              calls: beatCalls.length,
            };
          } catch (error) {
            heartbeatStatus = { called: false, reason: `beat 调用失败：${messageOf(error)}` };
          }
        }
      }

      // outbox：同 idempotencyKey 去重；默认只入队 pending（不执行、不标 done）
      const nextOutbox = state.outbox.map((job) => ({ ...job }));
      const seen = new Set(nextOutbox.map((job) => job.idempotencyKey));
      const added = [];
      for (const call of [...timerCalls, ...beatCalls]) {
        // 日记由她自己管理；压缩属于旧架构。两者都不再排进 outbox（fired 仍记录，保持调度幂等）。
        if (typeof call.idempotencyKey === 'string'
          && (call.idempotencyKey.startsWith('diary:') || call.idempotencyKey.startsWith('compress:'))) continue;
        if (seen.has(call.idempotencyKey)) continue;
        seen.add(call.idempotencyKey);
        const job = jobOfCall(call, now);
        nextOutbox.push(job);
        added.push(job);
      }
      const nextState = {
        schema: SCHEDULER_STATE_SCHEMA,
        lastTimerAt: nextLastTimerAt,
        lastBeatAt: nextLastBeatAt,
        lastTickAt: now,
        heartbeat: nextHeartbeat,
        lastHeartbeatStatus: heartbeatStatus,
        fired: nextFired,
        outbox: nextOutbox,
        updatedAt: now,
        lastError: null,
      };
      saving = true;
      this.store._writeJson(statePath, nextState, { stage: 'background', archiveId });
      saving = false;
      this._heartbeatStatus.set(archiveId, heartbeatStatus);
      // 唯一活动源（同一个 tick）：对已绑定档案跑空闲感受器脉冲（不新增定时器；状态只写 idle-sensor-state.json）。
      let idle;
      try {
        idle = await this._tickIdleSensor(archiveId, runtimeDir, now);
      } catch (error) {
        const gap = `空闲感受器脉冲失败：${sanitizeIdleText(messageOf(error), 200)}`;
        idle = {
          ok: false,
          archiveId,
          enabled: false,
          lastSampledAt: null,
          lastWakeAt: null,
          lastReason: 'pulse-error',
          lastOutcome: 'pulse-error',
          sensorStateStatus: 'missing',
          gaps: [gap],
        };
        this._idleStatuses.set(archiveId, idle);
      }
      return {
        ok: true,
        archiveId,
        now,
        timerReason,
        addedJobs: added.length,
        addedKeys: added.map((job) => job.idempotencyKey),
        outboxPending: pendingCountOf(nextOutbox),
        firedCount: Object.keys(nextFired).length,
        heartbeatStatus,
        clockBackward,
        workspaceMembership,
        snapshotCompletion,
        naturalSleep,
        naturalSleepError,
        creed,
        weatherSync,
        weatherSyncError,
        worldLine,
        worldLineError,
        idle,
      };
    } catch (error) {
      const entry = { at: now, phase: saving ? 'save-state' : 'tick', ...errorSummary(error) };
      // 状态本身可读且失败不是保存本身时，把最近错误持久化（不改锚点/fired/outbox；坏文件分支在前面已返回，不走到这里）
      if (!saving) {
        try {
          const failedState = {
            ...state,
            updatedAt: now,
            lastError: entry,
          };
          this.store._writeJson(statePath, failedState, { stage: 'background', archiveId });
        } catch { /* 写错误读数失败不掩盖原始错误 */ }
      }
      return { ok: false, archiveId, now, error: entry, snapshotCompletion, naturalSleep, naturalSleepError, creed };
    }
  }

  /**
   * 可注入 jobRunner 的 outbox 消费者（后续挂 diary/compress/settle handler 的位置）。
   * 默认未注入 jobRunner 时只返回 skipped，不改变任何 pending 任务。
   */
  async runPendingJobs(archiveId, options = {}) {
    if (typeof this.jobRunner !== 'function') {
      return { ok: false, archiveId, skipped: 'no-jobRunner', reason: '未注入 jobRunner：outbox 保持 pending（不假完成）' };
    }
    if (this._disposed) return { ok: false, archiveId, skipped: 'disposed' };
    let now;
    let runtimeDir;
    try {
      now = this._nowFrom(options.now);
      runtimeDir = this.store.runtimeDirOf(archiveId);
    } catch (error) {
      return { ok: false, archiveId, error: this._recordSurfaceError(archiveId, 'drain-resolve', error) };
    }
    try {
      return await this.store.withArchiveLock(archiveId, { ownerSessionId: 'xinyun-background-worker' }, async () => {
        const statePath = xinyunPaths(runtimeDir).schedulerStatePath;
        const raw = this.store._readJson(statePath, { stage: 'background', archiveId });
        if (raw === null) return { ok: true, archiveId, processed: 0, pending: 0 };
        const state = validateSchedulerState(raw, { statePath, archiveId });
        const due = state.outbox
          .filter((job) => job.status === 'pending' && job.dueAt <= now)
          .sort((a, b) => (a.dueAt === b.dueAt
            ? (a.idempotencyKey < b.idempotencyKey ? -1 : a.idempotencyKey > b.idempotencyKey ? 1 : 0)
            : a.dueAt - b.dueAt));
        let succeeded = 0;
        let failed = 0;
        let blocked = 0;
        const results = [];
        for (const job of due) {
          try {
            const result = await this.jobRunner({ ...job }, { archiveId, now, store: this.store });
            if (isRecord(result) && result.blocked === true) {
              const reason = typeof result.reason === 'string' && result.reason.trim() !== ''
                ? result.reason.trim()
                : `后台任务 ${job.kind} 未实现或被阻塞（不假完成）`;
              job.status = 'blocked';
              job.attempts += 1;
              job.updatedAt = now;
              job.lastError = reason;
              job.receipt = { blocked: true, reason };
              blocked += 1;
              results.push({ idempotencyKey: job.idempotencyKey, ok: false, blocked: true, reason });
              continue;
            }
            const receipt = isRecord(result) && result.receipt !== undefined
              ? result.receipt
              : (result === undefined ? null : result);
            job.status = 'done';
            job.attempts += 1;
            job.updatedAt = now;
            job.lastError = null;
            job.receipt = receipt;
            succeeded += 1;
            results.push({ idempotencyKey: job.idempotencyKey, ok: true });
          } catch (error) {
            const isBlockedError = error?.blocked === true
              || error?.code === 'BACKGROUND_JOB_UNSUPPORTED'
              || error?.code === 'BACKGROUND_JOB_BLOCKED';
            job.attempts += 1;
            job.updatedAt = now;
            job.lastError = messageOf(error);
            if (isBlockedError) {
              job.status = 'blocked';
              job.receipt = { blocked: true, reason: job.lastError };
              blocked += 1;
              results.push({ idempotencyKey: job.idempotencyKey, ok: false, blocked: true, reason: job.lastError });
            } else if (job.attempts >= this.maxJobAttempts) {
              job.status = 'blocked';
              job.receipt = { blocked: true, exhausted: true, reason: `重试 ${job.attempts} 次仍失败：${job.lastError}` };
              blocked += 1;
              results.push({ idempotencyKey: job.idempotencyKey, ok: false, blocked: true, attemptsExhausted: true, error: job.lastError });
            } else {
              // 不在此轮标 done，也不 tight-loop 重试；保持 pending 由下一次 tick/唤醒再试
              failed += 1;
              results.push({ idempotencyKey: job.idempotencyKey, ok: false, error: job.lastError });
            }
          }
        }
        if (due.length > 0) {
          state.updatedAt = now;
          this.store._writeJson(statePath, state, { stage: 'background', archiveId });
        }
        return {
          ok: true,
          archiveId,
          processed: due.length,
          succeeded,
          failed,
          blocked,
          pending: pendingCountOf(state.outbox),
          results,
        };
      });
    } catch (error) {
      const entry = this._recordSurfaceError(archiveId, 'drain', error);
      return { ok: false, archiveId, error: entry };
    }
  }

  /** 只读诊断（不写盘、不 tick、不获取档案锁）。 */
  diagnostics() {
    const config = loadBackgroundConfig(this.dataDir);
    const idleGate = this._resolveIdleGate();
    let list = [];
    let listError = null;
    try {
      list = this.store.list();
    } catch (error) {
      listError = errorSummary(error);
    }
    const archives = [];
    for (const item of list) {
      const archiveId = typeof item?.id === 'string' ? item.id : null;
      if (archiveId === null) continue;
      const entry = {
        archiveId,
        stateExists: false,
        stateError: null,
        lastTimerAt: null,
        lastBeatAt: null,
        lastTickAt: null,
        firedCount: 0,
        outboxPending: 0,
        outboxTotal: 0,
        outboxByStatus: {},
        heartbeat: null,
        heartbeatStatus: null,
        lastError: null,
        clockBackward: false,
      };
      let state = null;
      let runtimeDir = null;
      try {
        runtimeDir = this.store.runtimeDirOf(archiveId);
        const loaded = readSchedulerStateFile(runtimeDir, this.store.io, { archiveId });
        entry.stateExists = loaded.exists;
        state = loaded.state;
        if (state !== null) {
          entry.lastTimerAt = state.lastTimerAt;
          entry.lastBeatAt = state.lastBeatAt;
          entry.lastTickAt = state.lastTickAt ?? null;
          entry.firedCount = Object.keys(state.fired).length;
          entry.outboxTotal = state.outbox.length;
          entry.outboxPending = pendingCountOf(state.outbox);
          entry.outboxByStatus = statusCountsOf(state.outbox);
          entry.heartbeat = state.heartbeat;
          entry.lastError = state.lastError ?? null;
        }
      } catch (error) {
        entry.stateError = errorSummary(error);
      }
      const serviceError = this._errors.get(archiveId) ?? null;
      const serviceTick = this._lastTicks.get(archiveId) ?? null;
      entry.lastError = entry.lastError ?? serviceError;
      if (serviceError !== null && entry.lastError === null) entry.lastError = serviceError;
      entry.lastTickResult = serviceTick;
      entry.naturalSleep = serviceTick?.naturalSleep ?? null;
      entry.naturalSleepError = serviceTick?.naturalSleepError ?? null;
      entry.creed = serviceTick?.creed ?? null;
      entry.weatherSync = serviceTick?.weatherSync ?? null;
      entry.weatherSyncError = serviceTick?.weatherSyncError ?? null;
      entry.worldLine = serviceTick?.worldLine ?? null;
      entry.worldLineError = serviceTick?.worldLineError ?? null;
      try {
        if (runtimeDir === null) throw new Error('runtimeDir 不可解析');
        const initSnapshot = loadSync('./init-snapshot.js');
        entry.snapshot = initSnapshot.diagnoseSnapshotCompletion({
          runtimeDir,
          dataDir: this.dataDir,
          io: this.store.io ?? NODE_IO,
        });
      } catch (error) {
        entry.snapshot = { ok: false, exists: false, complete: false, missing: [], error: errorSummary(error) };
      }
      entry.snapshotBackfillError = this._snapshotErrors.get(archiveId) ?? null;
      entry.clockBackward = serviceTick?.clockBackward === true;
      entry.heartbeat = state?.heartbeat ?? null;
      const status = this._heartbeatStatus.get(archiveId)
        ?? state?.lastHeartbeatStatus
        ?? { called: false, reason: config.heartbeat.reason || '尚未 tick' };
      entry.heartbeatStatus = status;
      entry.configSources = config.sources;
      entry.idle = this._idleDiagnosticFor(archiveId, runtimeDir, idleGate);
      entry.usher = this._usherViewFor(runtimeDir);
      archives.push(entry);
    }
    const archiveIdles = archives.map((item) => item.idle);
    const sampledTimes = archiveIdles.map((item) => item.lastSampledAt).filter(isFiniteNumber);
    const wakeTimes = archiveIdles.map((item) => item.lastWakeAt).filter(isFiniteNumber);
    let latestIdle = null;
    for (const item of archiveIdles) {
      if (item.lastSampledAt === null) continue;
      if (latestIdle === null || item.lastSampledAt >= latestIdle.lastSampledAt) latestIdle = item;
    }
    const idleGaps = [...new Set([
      ...idleGate.gaps.map((gap) => sanitizeIdleText(String(gap), 240)),
      ...archiveIdles.flatMap((item) => item.gaps),
    ])];
    const idleStatus = archiveIdles.some((item) => item.sensorStateStatus === 'corrupt')
      ? 'corrupt'
      : (archiveIdles.some((item) => item.sensorStateStatus === 'ok') ? 'ok' : 'missing');
    return {
      configured: true,
      started: this._started,
      disposed: this._disposed,
      intervalMs: this.intervalMs,
      timer: {
        active: this._intervalHandle !== null && this._intervalHandle !== undefined,
        startupPending: this._startupHandle !== null && this._startupHandle !== undefined,
        lastTickAt: this._lastAllTickAt,
        lastError: this._lastTickError,
      },
      jobRunnerConfigured: this.jobRunner !== null,
      jobExecutionGap: this.jobRunner === null
        ? '未注入 jobRunner：outbox 只入队保持 pending（不假完成）'
        : null,
      config: {
        ok: config.ok,
        sources: config.sources,
        gaps: config.gaps,
        errors: config.errors,
        cut: config.cut,
        weekStartDay: config.weekStartDay,
        calendar: {
          birthdays: config.calendar.birthdays.length,
          festivals: config.calendar.festivals.length,
        },
        debts: config.debts.length,
        heartbeat: config.heartbeat,
      },
      archives,
      idle: {
        enabled: idleGate.enabled,
        lastSampledAt: sampledTimes.length > 0 ? Math.max(...sampledTimes) : null,
        lastWakeAt: wakeTimes.length > 0 ? Math.max(...wakeTimes) : null,
        lastReason: latestIdle?.lastReason ?? idleGate.reason ?? null,
        lastOutcome: latestIdle?.lastOutcome ?? null,
        sensorStateStatus: idleStatus,
        gaps: idleGaps,
      },
      lastError: this._lastTickError,
      listError,
    };
  }
}

/** 工厂：与顶层函数式 API 对齐的便捷入口。 */
export function createBackgroundService(options = {}) {
  return new BackgroundService(options);
}
