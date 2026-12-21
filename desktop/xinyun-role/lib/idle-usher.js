/**
 * lib/idle-usher.js —— 回合间隙「替身」生命周期运行态（v1）
 *
 * 只运行态（不是记忆/人格/角色真相，不写 DSH 会话事件，不伪造 user/assistant）：
 * 落点 `<runtimeDir>/xinyun/idle-usher.json`（显式 runtimeDir，不读 cwd，文件内不含路径）。
 *
 * 形状（schema:'xinyun-idle-usher/v1', version:1）：
 *   { schema, version, armed: boolean, generation: int, sessionId: string|null,
 *     armedAt: number|null, disarmedAt: number|null, reason: string|null,
 *     baselinePending: boolean, lastTurn?: int }
 *   baselinePending（旧文件缺省 false）：每次 arm 置 true；下一拍只重建基线不 wake，
 *   由 markUsherBaseline 清除（原子写、generation 不增、不改 armed）。
 *
 * 语义：
 *  - 模型结束一轮（turn/end completed）→ armUsher（armed=true，baselinePending=true）；
 *    初始绑定 arm 同样置 baselinePending=true；
 *  - 用户下一轮开始（pre-step）→ disarmUsher（armed=false）；
 *  - agent 释放/销毁 → disarmUsher；
 *  - generation 每次写入严格单调递增（显式传入也必须 > 既有 generation）；
 *  - writeJsonAtomic 原子写；坏 JSON/坏形状/未知 schema fail-visible（抛 FILE_CORRUPT），不覆盖原文件；
 *  - loadUsher 只读不抛（missing / ok / corrupt）；缺文件按「armed 兼容」放行（usherGateOf）。
 */
import { NODE_IO, readJsonFile, writeJsonAtomic } from '../../../app/dist/core/cache/atomic.js';
import { xinyunPaths } from './archive-store.js';
import { XinyunError } from './errors.js';
import { sanitizeIdleText } from './idle-candidates.js';

export const IDLE_USHER_SCHEMA = 'xinyun-idle-usher/v1';
export const IDLE_USHER_VERSION = 1;
export const IDLE_USHER_FILE = 'idle-usher.json';
export const IDLE_USHER_RELATIVE = `xinyun/${IDLE_USHER_FILE}`;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

function usherError(code, message) {
  return new XinyunError(code, `[idle-usher] ${sanitizeIdleText(message, 240) || message}`, { stage: 'idle-usher' });
}

function requireRuntimeDir(input) {
  const runtimeDir = isRecord(input) && typeof input.runtimeDir === 'string' ? input.runtimeDir : '';
  // xinyunPaths 对空 runtimeDir 抛 ARCHIVE_PATH_INVALID（不依赖 cwd）。
  return xinyunPaths(runtimeDir).idleUsherPath;
}

function requireAt(value, where) {
  if (!isFiniteNumber(value)) {
    throw usherError('INVALID_INPUT', `${where} 需要有限的 epoch 秒时刻（显式 now/at）`);
  }
  return value;
}

function requireSessionId(value, where) {
  if (!isNonEmptyText(value)) {
    throw usherError('INVALID_INPUT', `${where} 需要非空 sessionId`);
  }
  return value.trim();
}

function normalizeReason(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') throw usherError('INVALID_INPUT', 'reason 必须是字符串或 null');
  const clean = sanitizeIdleText(value, 120);
  return clean === '' ? fallback : clean;
}

function normalizeLastTurn(value) {
  if (value === undefined || value === null) return undefined;
  if (!Number.isInteger(value) || value < 0) {
    throw usherError('INVALID_INPUT', 'lastTurn 必须是非负整数或 null');
  }
  return value;
}

/** 空闲替身运行态空形状（不是记忆/角色真相）。 */
export function emptyUsherState() {
  return {
    schema: IDLE_USHER_SCHEMA,
    version: IDLE_USHER_VERSION,
    armed: false,
    generation: 0,
    sessionId: null,
    armedAt: null,
    disarmedAt: null,
    reason: null,
    baselinePending: false,
  };
}

/** 校验 idle-usher.json 形状；坏形状/未知 schema/version 一律抛 XinyunError（不静默重置）。 */
export function validateUsherState(raw) {
  const where = IDLE_USHER_RELATIVE;
  if (!isRecord(raw)) throw usherError('FILE_CORRUPT', `替身运行态不是 JSON 对象（${where}）`);
  if (raw.schema !== IDLE_USHER_SCHEMA) {
    throw usherError('UNSUPPORTED_SCHEMA_VERSION', `不支持的替身运行态 schema：${String(raw.schema)}（期望 ${IDLE_USHER_SCHEMA}，${where}）`);
  }
  if (raw.version !== IDLE_USHER_VERSION) {
    throw usherError('UNSUPPORTED_SCHEMA_VERSION', `不支持的替身运行态 version：${String(raw.version)}（期望 ${String(IDLE_USHER_VERSION)}，${where}）`);
  }
  if (typeof raw.armed !== 'boolean') {
    throw usherError('FILE_CORRUPT', `替身运行态 armed 必须是布尔（${where}）`);
  }
  if (!Number.isInteger(raw.generation) || raw.generation < 0) {
    throw usherError('FILE_CORRUPT', `替身运行态 generation 必须是非负整数（${where}）`);
  }
  if (!(raw.sessionId === null || isNonEmptyText(raw.sessionId))) {
    throw usherError('FILE_CORRUPT', `替身运行态 sessionId 必须是非空字符串或 null（${where}）`);
  }
  if (!(raw.armedAt === null || isFiniteNumber(raw.armedAt))) {
    throw usherError('FILE_CORRUPT', `替身运行态 armedAt 必须是有限数或 null（${where}）`);
  }
  if (!(raw.disarmedAt === null || isFiniteNumber(raw.disarmedAt))) {
    throw usherError('FILE_CORRUPT', `替身运行态 disarmedAt 必须是有限数或 null（${where}）`);
  }
  if (!(raw.reason === null || typeof raw.reason === 'string')) {
    throw usherError('FILE_CORRUPT', `替身运行态 reason 必须是字符串或 null（${where}）`);
  }
  if (raw.lastTurn !== undefined && raw.lastTurn !== null && (!Number.isInteger(raw.lastTurn) || raw.lastTurn < 0)) {
    throw usherError('FILE_CORRUPT', `替身运行态 lastTurn 必须是非负整数或 null（${where}）`);
  }
  const state = {
    schema: IDLE_USHER_SCHEMA,
    version: IDLE_USHER_VERSION,
    armed: raw.armed,
    generation: raw.generation,
    sessionId: raw.sessionId === null ? null : raw.sessionId.trim(),
    armedAt: raw.armedAt,
    disarmedAt: raw.disarmedAt,
    reason: raw.reason,
    baselinePending: raw.baselinePending === true,
  };
  if (Number.isInteger(raw.lastTurn)) state.lastTurn = raw.lastTurn;
  return state;
}

/**
 * 只读加载某档案的替身运行态（不写盘、不抛）。
 * 缺文件 → status:'missing' + 空态；坏 JSON/坏形状 → status:'corrupt'（不覆盖）；成功 → status:'ok'。
 * 入参显式 `{runtimeDir, io?}`；错误消息脱敏、不含绝对路径。
 */
export function loadUsher(input = {}) {
  const file = requireRuntimeDir(input);
  const io = isRecord(input) && input.io !== undefined ? input.io : NODE_IO;
  const corrupt = (message) => ({
    status: 'corrupt',
    exists: true,
    file: IDLE_USHER_RELATIVE,
    state: null,
    error: {
      code: 'FILE_CORRUPT',
      message: sanitizeIdleText(`${IDLE_USHER_FILE} 损坏或形状不合法：${message}`, 220),
    },
  });
  let raw;
  try {
    raw = readJsonFile(file, io);
  } catch (error) {
    return corrupt(messageOf(error));
  }
  if (raw === null) {
    return { status: 'missing', exists: false, file: IDLE_USHER_RELATIVE, state: emptyUsherState(), error: null };
  }
  try {
    return { status: 'ok', exists: true, file: IDLE_USHER_RELATIVE, state: validateUsherState(raw), error: null };
  } catch (error) {
    return corrupt(messageOf(error));
  }
}

/**
 * 唯一脉冲门控读数（显式 runtimeDir / 可传已加载 loaded）。
 *  - 缺文件 ⇒ allowed:true（armed 兼容/初始化，不阻塞既有脉冲）；
 *  - armed===true ⇒ allowed:true；
 *  - armed===false ⇒ allowed:false（用户回合已 disarm，即使 sensor 变化也不 wake）；
 *  - 坏文件 ⇒ allowed:false（fail-visible，gaps 带脱敏原因，不 wake）。
 */
export function usherGateOf(input = {}) {
  const loaded = isRecord(input) && isRecord(input.loaded)
    ? input.loaded
    : loadUsher(input);
  if (loaded.status === 'missing') {
    return {
      status: 'missing',
      allowed: true,
      compatible: true,
      armed: null,
      generation: 0,
      sessionId: null,
      reason: 'missing-compatible',
      stateReason: null,
      baselinePending: false,
      gaps: [],
    };
  }
  if (loaded.status === 'ok') {
    const state = loaded.state;
    return {
      status: 'ok',
      allowed: state.armed === true,
      compatible: false,
      armed: state.armed === true,
      generation: state.generation,
      sessionId: state.sessionId,
      reason: state.armed === true ? 'armed' : 'disarmed',
      stateReason: state.reason,
      baselinePending: state.baselinePending === true,
      gaps: [],
    };
  }
  const message = sanitizeIdleText(loaded.error?.message ?? `${IDLE_USHER_FILE} 损坏`, 220);
  return {
    status: 'corrupt',
    allowed: false,
    compatible: false,
    armed: false,
    generation: null,
    sessionId: null,
    reason: 'usher-state-corrupt',
    stateReason: null,
    baselinePending: false,
    gaps: [message],
  };
}

function readExistingForWrite(file, io) {
  let raw;
  try {
    raw = readJsonFile(file, io);
  } catch (error) {
    throw usherError('FILE_CORRUPT', `${IDLE_USHER_FILE} 损坏或不是合法 JSON（不覆盖）：${messageOf(error)}`);
  }
  if (raw === null) return emptyUsherState();
  try {
    return validateUsherState(raw);
  } catch (error) {
    throw usherError('FILE_CORRUPT', `${IDLE_USHER_FILE} 形状不合法（不覆盖）：${messageOf(error)}`);
  }
}

function nextGeneration(existing, provided) {
  const base = existing.generation;
  if (provided === undefined || provided === null) return base + 1;
  if (!Number.isInteger(provided) || provided <= base) {
    throw usherError('INVALID_INPUT', `generation 必须单调递增（既有 ${String(base)}，收到 ${String(provided)}）`);
  }
  return provided;
}

function writeState(file, io, next) {
  // 写前自校验，避免写坏形状。
  validateUsherState(next);
  try {
    writeJsonAtomic(file, next, io);
  } catch (error) {
    throw usherError('USHER_WRITE_FAILED', `${IDLE_USHER_FILE} 原子写失败（原文件保持不变）：${messageOf(error)}`);
  }
  return next;
}

/**
 * 武装替身（模型结束一轮 / 初始绑定且非忙碌回合）。
 * @param {{runtimeDir: string, at: number, sessionId: string, generation?: number, reason?: string,
 *          lastTurn?: number|null, io?: typeof NODE_IO}} input
 */
export function armUsher(input = {}) {
  if (!isRecord(input)) throw usherError('INVALID_INPUT', 'armUsher 入参必须是对象');
  const file = requireRuntimeDir(input);
  const io = input.io !== undefined ? input.io : NODE_IO;
  const at = requireAt(input.at, 'armUsher.at');
  const sessionId = requireSessionId(input.sessionId, 'armUsher.sessionId');
  const reason = normalizeReason(input.reason, 'armed');
  const lastTurn = normalizeLastTurn(input.lastTurn);
  const existing = readExistingForWrite(file, io);
  const generation = nextGeneration(existing, input.generation);
  const next = {
    schema: IDLE_USHER_SCHEMA,
    version: IDLE_USHER_VERSION,
    armed: true,
    generation,
    sessionId,
    armedAt: at,
    disarmedAt: existing.disarmedAt,
    reason,
    baselinePending: true,
  };
  const resolvedLastTurn = lastTurn === undefined ? existing.lastTurn : lastTurn;
  if (resolvedLastTurn !== undefined) next.lastTurn = resolvedLastTurn;
  const state = writeState(file, io, next);
  return { ok: true, file: IDLE_USHER_RELATIVE, state, generation };
}

/**
 * 解除替身武装（用户下一轮开始 / agent 释放或销毁）。
 * @param {{runtimeDir: string, at: number, sessionId?: string|null, generation?: number, reason?: string,
 *          lastTurn?: number|null, io?: typeof NODE_IO}} input
 */
export function disarmUsher(input = {}) {
  if (!isRecord(input)) throw usherError('INVALID_INPUT', 'disarmUsher 入参必须是对象');
  const file = requireRuntimeDir(input);
  const io = input.io !== undefined ? input.io : NODE_IO;
  const at = requireAt(input.at, 'disarmUsher.at');
  const reason = normalizeReason(input.reason, 'disarmed');
  const lastTurn = normalizeLastTurn(input.lastTurn);
  const existing = readExistingForWrite(file, io);
  let sessionId = existing.sessionId;
  if (input.sessionId !== undefined && input.sessionId !== null) {
    sessionId = requireSessionId(input.sessionId, 'disarmUsher.sessionId');
  }
  const generation = nextGeneration(existing, input.generation);
  const next = {
    schema: IDLE_USHER_SCHEMA,
    version: IDLE_USHER_VERSION,
    armed: false,
    generation,
    sessionId,
    armedAt: existing.armedAt,
    disarmedAt: at,
    reason,
    baselinePending: existing.baselinePending === true,
  };
  const resolvedLastTurn = lastTurn === undefined ? existing.lastTurn : lastTurn;
  if (resolvedLastTurn !== undefined) next.lastTurn = resolvedLastTurn;
  const state = writeState(file, io, next);
  return { ok: true, file: IDLE_USHER_RELATIVE, state, generation };
}

/**
 * 清除 baselinePending（下一拍脉冲已重建基线后调用）：原子写、generation 不增、不改 armed。
 * 缺文件 no-op（不新建）；坏文件 fail-visible 抛 FILE_CORRUPT 且不覆盖；写失败原文件不变。
 * @param {{runtimeDir: string, at?: number, io?: typeof NODE_IO}} input
 */
export function markUsherBaseline(input = {}) {
  if (!isRecord(input)) throw usherError('INVALID_INPUT', 'markUsherBaseline 入参必须是对象');
  const file = requireRuntimeDir(input);
  const io = input.io !== undefined ? input.io : NODE_IO;
  if (input.at !== undefined) requireAt(input.at, 'markUsherBaseline.at');
  let raw;
  try {
    raw = readJsonFile(file, io);
  } catch (error) {
    throw usherError('FILE_CORRUPT', `${IDLE_USHER_FILE} 损坏或不是合法 JSON（不覆盖）：${messageOf(error)}`);
  }
  if (raw === null) {
    return { ok: true, file: IDLE_USHER_RELATIVE, state: null, generation: null, skipped: 'missing' };
  }
  let existing;
  try {
    existing = validateUsherState(raw);
  } catch (error) {
    throw usherError('FILE_CORRUPT', `${IDLE_USHER_FILE} 形状不合法（不覆盖）：${messageOf(error)}`);
  }
  if (existing.baselinePending !== true) {
    return { ok: true, file: IDLE_USHER_RELATIVE, state: existing, generation: existing.generation, unchanged: true };
  }
  const next = {
    schema: IDLE_USHER_SCHEMA,
    version: IDLE_USHER_VERSION,
    armed: existing.armed,
    generation: existing.generation,
    sessionId: existing.sessionId,
    armedAt: existing.armedAt,
    disarmedAt: existing.disarmedAt,
    reason: existing.reason,
    baselinePending: false,
  };
  if (existing.lastTurn !== undefined) next.lastTurn = existing.lastTurn;
  const state = writeState(file, io, next);
  return { ok: true, file: IDLE_USHER_RELATIVE, state, generation: existing.generation };
}

export default { armUsher, disarmUsher, markUsherBaseline, loadUsher, usherGateOf };
