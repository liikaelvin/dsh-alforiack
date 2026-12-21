/**
 * lib/idle-consent.js —— **空闲能力同意运行态**（不是第二记忆真相；只是权限运行态）
 *
 * 口径（2026-12-19 新目标／所有者）：
 *  - 发现自由、执行有同意：第三方／未知能力自动进候选，但未授权时**不得执行**，只能由角色
 *    向用户请求同意；用户显式同意后才授予该能力的空闲使用权；
 *  - 授权只能来自用户显式 API（`grantIdleConsent` 要求 `grantedBy:'user'`）；模型不能自授
 *    （传其它来源一律拒；读到的文件里若 `grantedBy` 不是 `'user'` 也算坏文件，拒认不静默接受）；
 *  - 落点固定：`<runtimeDir>/xinyun/idle-consent.json`（显式 runtimeDir；不依赖 cwd）；
 *  - 形状：
 *      { schema:'xinyun-idle-consent/v1', version:1,
 *        tools: { <toolName>: { grantedAt, grantedBy:'user', scope?, expiresAt? } },
 *        pending: [ { tool, requestedAt, requestedBy:'role', reason? } ] }
 *  - 原子写（复用 compiled `writeJsonAtomic`：.tmp → rename → 回读校验）；
 *  - 坏文件 fail-visible：读/校验抛 `FILE_CORRUPT`，**不覆盖**、不静默重置、不把坏文件当空表。
 *
 * 时间单位：`grantedAt` / `expiresAt` / `requestedAt` / `now` 一律 epoch 秒（与插件其余运行态一致）。
 */
import { NODE_IO, readJsonFile, writeJsonAtomic } from '../../../app/dist/core/cache/atomic.js';
import { join } from 'node:path';

import { XinyunError } from './errors.js';
import { capabilityOfToolName } from './idle-capabilities.js';

export const IDLE_CONSENT_SCHEMA = 'xinyun-idle-consent/v2';
export const IDLE_CONSENT_VERSION = 2;
export const IDLE_CONSENT_SCHEMA_V1 = 'xinyun-idle-consent/v1';
export const IDLE_CONSENT_VERSION_V1 = 1;
export const IDLE_CONSENT_FILE = 'idle-consent.json';
export const IDLE_CONSENT_RELATIVE = `xinyun/${IDLE_CONSENT_FILE}`;
export const IDLE_CONSENT_USER = 'user';
export const IDLE_CONSENT_ROLE = 'role';
export const IDLE_CONSENT_PENDING_LIMIT = 64;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

function fail(code, message, detail) {
  throw new XinyunError(code, `[idle-consent] ${message}`, {
    stage: 'idle-consent',
    ...(detail === undefined ? {} : { detail }),
  });
}

function corrupt(message) {
  throw new XinyunError('FILE_CORRUPT', `[idle-consent] 同意记录文件损坏（${IDLE_CONSENT_RELATIVE}）：${message}`, {
    stage: 'idle-consent',
  });
}

/** 与候选层同口径的文本脱敏（不含内部路径／密钥样式）。 */
function sanitizeText(value, maxLength = 160) {
  if (typeof value !== 'string') return '';
  let text = value.replace(/[\u0000-\u001f\u007f]+/gu, ' ');
  text = text.replace(/[A-Za-z]:[\\/][^\s'"）)，。；;]*/gu, '（内部路径）');
  text = text.replace(/(^|[\s'"（(：:，,])[\\/][^\s'"）)，。；;]*/gu, '$1（内部路径）');
  text = text.replace(/\b[0-9a-fA-F]{32,}\b/gu, '（已隐去）');
  text = text.replace(/\b(?:sk|pk|ghp|xoxb|xoxp)[-_][A-Za-z0-9_-]{8,}\b/gu, '（已隐去）');
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/giu, 'Bearer （已隐去）');
  text = text.replace(/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|secret|password|passwd|token|authorization)\s*[:=]\s*[^\s,;]+/giu, '$1=（已隐去）');
  text = text.replace(/\s+/gu, ' ').trim();
  const chars = [...text];
  return chars.length <= maxLength ? text : `${chars.slice(0, Math.max(0, maxLength - 1)).join('')}…`;
}

function requireRuntimeDir(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    fail('INVALID_INPUT', 'runtimeDir 必须显式传入（不允许依赖 cwd）');
  }
  return value.trim();
}

function requireTool(value, where = 'tool') {
  if (typeof value !== 'string') fail('INVALID_INPUT', `${where} 必须是非空字符串`);
  const name = value.trim();
  if (!/^[A-Za-z0-9_.:-]{1,100}$/u.test(name)) {
    fail('INVALID_INPUT', `${where} 不是合法工具名（只认 [A-Za-z0-9_.:-]，长度 1–100）`);
  }
  return name;
}

function requireCapabilityId(value, where = 'capabilityId') {
  if (typeof value !== 'string') fail('INVALID_INPUT', `${where} 必须是非空字符串`);
  const id = value.trim();
  if (!/^[A-Za-z0-9_.:/-]{1,160}$/u.test(id)) {
    fail('INVALID_INPUT', `${where} 不是合法能力 id（只认 [A-Za-z0-9_.:/-]，长度 1–160）`);
  }
  return id;
}

function requireNow(value) {
  if (!isFiniteNumber(value)) fail('INVALID_INPUT', `now 必须是有限 epoch 秒（实得 ${JSON.stringify(value) ?? 'undefined'}）`);
  return value;
}

/** 同意文件路径（显式 runtimeDir；不依赖 cwd）。 */
export function idleConsentPath(runtimeDir) {
  return join(requireRuntimeDir(runtimeDir), 'xinyun', IDLE_CONSENT_FILE);
}

/** 空同意运行态（唯一初始形状）。 */
export function emptyIdleConsentState() {
  return {
    schema: IDLE_CONSENT_SCHEMA,
    version: IDLE_CONSENT_VERSION,
    capabilities: {},
    tools: {},
    pending: [],
  };
}

/** 校验同意运行态（坏形状/未知 schema/非用户来源 ⇒ 抛，不补默认、不静默清空）。 */
export function validateIdleConsentState(raw) {
  if (!isRecord(raw)) corrupt('顶层不是 JSON 对象');
  const legacy = raw.schema === IDLE_CONSENT_SCHEMA_V1;
  if (legacy) {
    if (raw.version !== IDLE_CONSENT_VERSION_V1) {
      corrupt(`v1 version 不符（收到 ${JSON.stringify(raw.version) ?? 'undefined'}，期望 ${String(IDLE_CONSENT_VERSION_V1)}）`);
    }
  } else {
    if (raw.schema !== IDLE_CONSENT_SCHEMA) {
      corrupt(`schema 不符（收到 ${JSON.stringify(raw.schema) ?? 'undefined'}，期望 ${IDLE_CONSENT_SCHEMA}）`);
    }
    if (raw.version !== IDLE_CONSENT_VERSION) {
      corrupt(`version 不符（收到 ${JSON.stringify(raw.version) ?? 'undefined'}，期望 ${String(IDLE_CONSENT_VERSION)}）`);
    }
  }
  if (!isRecord(raw.tools)) corrupt('tools 必须是对象');
  const tools = {};
  for (const [rawName, entry] of Object.entries(raw.tools)) {
    if (!/^[A-Za-z0-9_.:-]{1,100}$/u.test(rawName)) corrupt(`tools 里有不合法工具名：${sanitizeText(rawName, 60)}`);
    if (!isRecord(entry)) corrupt(`tools.${rawName} 必须是对象`);
    if (!isFiniteNumber(entry.grantedAt) || entry.grantedAt < 0) corrupt(`tools.${rawName}.grantedAt 必须是 ≥0 的有限数`);
    if (entry.grantedBy !== IDLE_CONSENT_USER) {
      corrupt(`tools.${rawName}.grantedBy 必须是 '${IDLE_CONSENT_USER}'（模型不能自授）`);
    }
    if (entry.scope !== undefined && (typeof entry.scope !== 'string' || entry.scope.trim() === '')) {
      corrupt(`tools.${rawName}.scope 必须是非空字符串（给了的话）`);
    }
    if (entry.expiresAt !== undefined && entry.expiresAt !== null && (!isFiniteNumber(entry.expiresAt) || entry.expiresAt < 0)) {
      corrupt(`tools.${rawName}.expiresAt 必须是 ≥0 的有限数（给了的话）`);
    }
    const normalized = {
      grantedAt: entry.grantedAt,
      grantedBy: IDLE_CONSENT_USER,
      ...(entry.scope === undefined ? {} : { scope: sanitizeText(entry.scope, 120) }),
      ...(entry.expiresAt === undefined || entry.expiresAt === null ? {} : { expiresAt: entry.expiresAt }),
    };
    tools[rawName] = normalized;
  }

  const capabilities = {};
  if (!legacy) {
    if (!isRecord(raw.capabilities)) corrupt('capabilities 必须是对象');
    for (const [rawId, entry] of Object.entries(raw.capabilities)) {
      const id = requireCapabilityId(rawId, 'capabilities 的能力 id');
      if (!isRecord(entry)) corrupt(`capabilities.${id} 必须是对象`);
      if (!isFiniteNumber(entry.grantedAt) || entry.grantedAt < 0) corrupt(`capabilities.${id}.grantedAt 必须是 ≥0 的有限数`);
      if (entry.grantedBy !== IDLE_CONSENT_USER) {
        corrupt(`capabilities.${id}.grantedBy 必须是 '${IDLE_CONSENT_USER}'（模型不能自授）`);
      }
      if (typeof entry.label !== 'string' || entry.label.trim() === '') corrupt(`capabilities.${id}.label 必须是非空字符串`);
      if (entry.scope !== undefined && (typeof entry.scope !== 'string' || entry.scope.trim() === '')) {
        corrupt(`capabilities.${id}.scope 必须是非空字符串（给了的话）`);
      }
      if (entry.expiresAt !== undefined && entry.expiresAt !== null && (!isFiniteNumber(entry.expiresAt) || entry.expiresAt < 0)) {
        corrupt(`capabilities.${id}.expiresAt 必须是 ≥0 的有限数（给了的话）`);
      }
      if (entry.toolsetFingerprint !== undefined && typeof entry.toolsetFingerprint !== 'string') {
        corrupt(`capabilities.${id}.toolsetFingerprint 必须是字符串（给了的话）`);
      }
      capabilities[id] = {
        label: sanitizeText(entry.label, 120),
        grantedAt: entry.grantedAt,
        grantedBy: IDLE_CONSENT_USER,
        ...(entry.scope === undefined ? {} : { scope: sanitizeText(entry.scope, 120) }),
        ...(entry.expiresAt === undefined || entry.expiresAt === null ? {} : { expiresAt: entry.expiresAt }),
        ...(entry.toolsetFingerprint === undefined ? {} : { toolsetFingerprint: sanitizeText(entry.toolsetFingerprint, 200) }),
      };
    }
  }

  if (!Array.isArray(raw.pending)) corrupt('pending 必须是数组');
  if (raw.pending.length > IDLE_CONSENT_PENDING_LIMIT) corrupt(`pending 条数超过上限 ${String(IDLE_CONSENT_PENDING_LIMIT)}`);
  const pending = [];
  for (const [index, row] of raw.pending.entries()) {
    if (!isRecord(row)) corrupt(`pending[${String(index)}] 必须是对象`);
    if (typeof row.tool !== 'string' || !/^[A-Za-z0-9_.:-]{1,100}$/u.test(row.tool)) {
      corrupt(`pending[${String(index)}].tool 不是合法工具名`);
    }
    if (!isFiniteNumber(row.requestedAt) || row.requestedAt < 0) corrupt(`pending[${String(index)}].requestedAt 必须是 ≥0 的有限数`);
    if (row.requestedBy !== undefined && row.requestedBy !== IDLE_CONSENT_ROLE) {
      corrupt(`pending[${String(index)}].requestedBy 只能是 '${IDLE_CONSENT_ROLE}'`);
    }
    if (row.reason !== undefined && typeof row.reason !== 'string') corrupt(`pending[${String(index)}].reason 必须是字符串（给了的话）`);
    if (row.capabilityId !== undefined) requireCapabilityId(row.capabilityId, `pending[${String(index)}].capabilityId`);
    if (row.label !== undefined && (typeof row.label !== 'string' || row.label.trim() === '')) {
      corrupt(`pending[${String(index)}].label 必须是非空字符串（给了的话）`);
    }
    pending.push({
      tool: row.tool,
      requestedAt: row.requestedAt,
      requestedBy: IDLE_CONSENT_ROLE,
      ...(row.capabilityId === undefined ? {} : { capabilityId: row.capabilityId }),
      ...(row.label === undefined ? {} : { label: sanitizeText(row.label, 120) }),
      ...(row.reason === undefined ? {} : { reason: sanitizeText(row.reason, 160) }),
    });
  }
  return { schema: IDLE_CONSENT_SCHEMA, version: IDLE_CONSENT_VERSION, capabilities, tools, pending };
}

/**
 * 读同意运行态。
 * - 缺文件 ⇒ `{status:'missing', exists:false, state:空态}`（不是坏文件）；
 * - 坏 JSON／坏形状 ⇒ 抛 `FILE_CORRUPT`（fail-visible，不覆盖、不吞）。
 * 返回值不含绝对路径（只带相对记号 `file:'xinyun/idle-consent.json'`）。
 */
export function loadIdleConsent(input = {}) {
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const io = input.io ?? NODE_IO;
  const file = idleConsentPath(runtimeDir);
  if (!io.existsSync(file)) {
    return { status: 'missing', exists: false, file: IDLE_CONSENT_RELATIVE, state: emptyIdleConsentState() };
  }
  let raw;
  try {
    raw = readJsonFile(file, io);
  } catch (error) {
    corrupt(`不是合法 JSON：${sanitizeText(messageOf(error), 200)}`);
  }
  if (raw === null) {
    return { status: 'missing', exists: false, file: IDLE_CONSENT_RELATIVE, state: emptyIdleConsentState() };
  }
  return { status: 'ok', exists: true, file: IDLE_CONSENT_RELATIVE, state: validateIdleConsentState(raw) };
}

function writeConsentState(runtimeDir, state, io) {
  const file = idleConsentPath(runtimeDir);
  writeJsonAtomic(file, state, io);
}

function pendingCapabilityIdOf(row) {
  if (typeof row?.capabilityId === 'string' && row.capabilityId !== '') return row.capabilityId;
  if (typeof row?.tool === 'string' && row.tool !== '') return capabilityOfToolName(row.tool).capabilityId;
  return null;
}

function capabilityEntryProblem(entry, now, capabilityId) {
  if (!isRecord(entry) || entry.grantedBy !== IDLE_CONSENT_USER || !isFiniteNumber(entry.grantedAt)) {
    return {
      allowed: false, code: 'CONSENT_INVALID', needsConsent: true, canRequestConsent: true,
      capabilityId, reason: '同意记录来源不是用户或形状不完整：不认，需重新征得用户同意',
    };
  }
  if (entry.expiresAt !== undefined && entry.expiresAt !== null) {
    if (!isFiniteNumber(entry.expiresAt)) {
      return {
        allowed: false, code: 'CONSENT_INVALID', needsConsent: true, canRequestConsent: true, capabilityId,
        reason: '同意记录的到期时刻不合法：不认，需重新征得用户同意',
      };
    }
    if (now >= entry.expiresAt) {
      return {
        allowed: false, code: 'CONSENT_EXPIRED', needsConsent: true, canRequestConsent: true,
        expired: true, capabilityId, expiresAt: entry.expiresAt,
        reason: '用户同意已过期：不能执行，需重新征得同意',
      };
    }
  }
  return null;
}

/**
 * 用户显式同意授予某能力（**唯一授权入口**；模型不能自授）。
 * - `grantedBy` 必须严格等于 `'user'`；其它（如 `'model'`／缺失）⇒ 抛 `CONSENT_DENIED`；
 * - 读取旧态（坏文件抛、不覆盖）→ 合并 → 原子写 → 回读校验（writeJsonAtomic 内）；
 * - 授权同时从 pending 里移除同名请求。
 */
export function grantIdleConsent(input = {}) {
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const io = input.io ?? NODE_IO;
  const now = requireNow(input.now);
  const tool = requireTool(input.tool);
  if (input.grantedBy !== IDLE_CONSENT_USER) {
    fail('CONSENT_DENIED', `授权只能来自用户显式同意（需要 grantedBy:'${IDLE_CONSENT_USER}'；实得 ${JSON.stringify(input.grantedBy) ?? 'undefined'}）⇒ 模型不能自授`);
  }
  let scope;
  if (input.scope !== undefined) {
    if (typeof input.scope !== 'string' || input.scope.trim() === '') fail('INVALID_INPUT', 'scope 必须是非空字符串（给了的话）');
    scope = sanitizeText(input.scope, 120);
  }
  let expiresAt;
  if (input.expiresAt !== undefined && input.expiresAt !== null) {
    if (!isFiniteNumber(input.expiresAt)) fail('INVALID_INPUT', 'expiresAt 必须是有限 epoch 秒');
    if (input.expiresAt <= now) fail('INVALID_INPUT', `expiresAt 必须晚于 now（expiresAt=${String(input.expiresAt)}，now=${String(now)}）`);
    expiresAt = input.expiresAt;
  }
  const loaded = loadIdleConsent({ runtimeDir, io });
  const next = structuredClone(loaded.state);
  next.tools[tool] = {
    grantedAt: now,
    grantedBy: IDLE_CONSENT_USER,
    ...(scope === undefined ? {} : { scope }),
    ...(expiresAt === undefined ? {} : { expiresAt }),
  };
  next.pending = next.pending.filter((row) => row.tool !== tool);
  writeConsentState(runtimeDir, next, io);
  return {
    ok: true,
    status: 'granted',
    tool,
    grantedAt: now,
    grantedBy: IDLE_CONSENT_USER,
    file: IDLE_CONSENT_RELATIVE,
    state: next,
  };
}

/**
 * 用户显式授予一个能力（不是单个工具）。模型不能自授。
 * 旧 tool 级授权仍保留在 tools 中；新授权只写 capabilities。
 */
export function grantIdleCapability(input = {}) {
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const io = input.io ?? NODE_IO;
  const now = requireNow(input.now);
  const capabilityId = requireCapabilityId(input.capabilityId);
  const label = typeof input.label === 'string' && input.label.trim() !== ''
    ? sanitizeText(input.label, 120)
    : capabilityOfToolName(input.tool ?? capabilityId).label;
  if (input.grantedBy !== IDLE_CONSENT_USER) {
    fail('CONSENT_DENIED', `能力授权只能来自用户显式同意（需要 grantedBy:'${IDLE_CONSENT_USER}'；实得 ${JSON.stringify(input.grantedBy) ?? 'undefined'}）⇒ 模型不能自授`);
  }
  let scope;
  if (input.scope !== undefined) {
    if (typeof input.scope !== 'string' || input.scope.trim() === '') fail('INVALID_INPUT', 'scope 必须是非空字符串（给了的话）');
    scope = sanitizeText(input.scope, 120);
  }
  let expiresAt;
  if (input.expiresAt !== undefined && input.expiresAt !== null) {
    if (!isFiniteNumber(input.expiresAt)) fail('INVALID_INPUT', 'expiresAt 必须是有限 epoch 秒');
    if (input.expiresAt <= now) fail('INVALID_INPUT', `expiresAt 必须晚于 now（expiresAt=${String(input.expiresAt)}，now=${String(now)}）`);
    expiresAt = input.expiresAt;
  }
  let toolsetFingerprint;
  if (input.toolsetFingerprint !== undefined) {
    if (typeof input.toolsetFingerprint !== 'string') fail('INVALID_INPUT', 'toolsetFingerprint 必须是字符串（给了的话）');
    toolsetFingerprint = sanitizeText(input.toolsetFingerprint, 200);
  }
  const loaded = loadIdleConsent({ runtimeDir, io });
  const next = structuredClone(loaded.state);
  next.capabilities[capabilityId] = {
    label,
    grantedAt: now,
    grantedBy: IDLE_CONSENT_USER,
    ...(scope === undefined ? {} : { scope }),
    ...(expiresAt === undefined ? {} : { expiresAt }),
    ...(toolsetFingerprint === undefined ? {} : { toolsetFingerprint }),
  };
  next.pending = next.pending.filter((row) => pendingCapabilityIdOf(row) !== capabilityId);
  writeConsentState(runtimeDir, next, io);
  return {
    ok: true,
    status: 'granted',
    capabilityId,
    label,
    grantedAt: now,
    grantedBy: IDLE_CONSENT_USER,
    file: IDLE_CONSENT_RELATIVE,
    state: next,
  };
}

/**
 * 撤销某个能力的空闲使用权（幂等；坏文件抛、不覆盖）。
 * 只撤销能力级授权；旧的 tool 级兼容授权不自动扩大或迁移。
 */
export function revokeIdleCapability(input = {}) {
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const io = input.io ?? NODE_IO;
  const capabilityId = requireCapabilityId(input.capabilityId);
  if (input.now !== undefined) requireNow(input.now);
  const loaded = loadIdleConsent({ runtimeDir, io });
  const hasGrant = Object.prototype.hasOwnProperty.call(loaded.state.capabilities, capabilityId);
  const pendingRows = loaded.state.pending.filter((row) => pendingCapabilityIdOf(row) === capabilityId);
  if (!hasGrant && pendingRows.length === 0) {
    return {
      ok: true, status: 'not-granted', removed: false, pendingRemoved: 0,
      capabilityId, file: IDLE_CONSENT_RELATIVE, state: loaded.state,
    };
  }
  const next = structuredClone(loaded.state);
  if (hasGrant) delete next.capabilities[capabilityId];
  next.pending = next.pending.filter((row) => pendingCapabilityIdOf(row) !== capabilityId);
  writeConsentState(runtimeDir, next, io);
  return {
    ok: true,
    status: hasGrant ? 'revoked' : 'not-granted',
    removed: hasGrant,
    pendingRemoved: pendingRows.length,
    capabilityId,
    file: IDLE_CONSENT_RELATIVE,
    state: next,
  };
}

/**
 * 撤销某能力的空闲使用权（幂等；坏文件抛、不覆盖）。
 * 同时清除该工具尚未处理的 pending 请求（用户拒绝/撤销后请求不应继续挂着）；只改同意运行态。
 */
export function revokeIdleConsent(input = {}) {
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const io = input.io ?? NODE_IO;
  const tool = requireTool(input.tool);
  if (input.now !== undefined) requireNow(input.now);
  const loaded = loadIdleConsent({ runtimeDir, io });
  const hasGrant = Object.prototype.hasOwnProperty.call(loaded.state.tools, tool);
  const hasPending = loaded.state.pending.some((row) => row.tool === tool);
  if (!hasGrant && !hasPending) {
    return {
      ok: true, status: 'not-granted', removed: false, pendingRemoved: 0, tool, file: IDLE_CONSENT_RELATIVE, state: loaded.state,
    };
  }
  const next = structuredClone(loaded.state);
  if (hasGrant) delete next.tools[tool];
  const beforePending = next.pending.length;
  next.pending = next.pending.filter((row) => row.tool !== tool);
  const pendingRemoved = beforePending - next.pending.length;
  writeConsentState(runtimeDir, next, io);
  return {
    ok: true,
    status: hasGrant ? 'revoked' : 'not-granted',
    removed: hasGrant,
    pendingRemoved,
    tool,
    file: IDLE_CONSENT_RELATIVE,
    state: next,
  };
}

/**
 * 纯检查：此刻该能力是否已获用户同意、可执行（不读盘）。
 * `state` 可以是完整状态或 `loadIdleConsent` 的返回值（带 `.state`）。
 */
export function checkIdleConsent(input = {}) {
  const tool = requireTool(input.tool);
  const now = requireNow(input.now);
  let state = input.state;
  if (isRecord(state) && isRecord(state.state) && state.schema === undefined) state = state.state;
  if (state === undefined || state === null) state = emptyIdleConsentState();
  if (!isRecord(state)) fail('INVALID_INPUT', 'state 必须是同意运行态对象或 null');
  const capability = capabilityOfToolName(tool);
  const capabilities = isRecord(state.capabilities) ? state.capabilities : {};
  const capEntry = Object.prototype.hasOwnProperty.call(capabilities, capability.capabilityId)
    ? capabilities[capability.capabilityId]
    : null;
  if (capEntry !== null && capEntry !== undefined) {
    const problem = capabilityEntryProblem(capEntry, now, capability.capabilityId);
    if (problem !== null) {
      return {
        ...problem,
        tool,
        capabilityId: capability.capabilityId,
        capabilityLabel: capability.label,
      };
    }
    return {
      allowed: true,
      code: 'GRANTED',
      needsConsent: false,
      tool,
      capabilityId: capability.capabilityId,
      capabilityLabel: capability.label,
      grantedAt: capEntry.grantedAt,
      grantedBy: IDLE_CONSENT_USER,
      expiresAt: capEntry.expiresAt ?? null,
      scope: capEntry.scope ?? null,
      reason: '用户已同意在空闲时使用该能力',
    };
  }

  // 兼容 v1 / 旧 tool 级授权：只对原工具生效，不自动扩大成能力授权。
  const tools = isRecord(state.tools) ? state.tools : {};
  const entry = Object.prototype.hasOwnProperty.call(tools, tool) ? tools[tool] : null;
  if (entry === null || entry === undefined) {
    return {
      allowed: false,
      code: 'CONSENT_REQUIRED',
      needsConsent: true,
      canRequestConsent: true,
      tool,
      capabilityId: capability.capabilityId,
      capabilityLabel: capability.label,
      reason: '未获得用户同意：只能先请求同意，不能执行',
    };
  }
  if (!isRecord(entry) || entry.grantedBy !== IDLE_CONSENT_USER || !isFiniteNumber(entry.grantedAt)) {
    return {
      allowed: false,
      code: 'CONSENT_INVALID',
      needsConsent: true,
      canRequestConsent: true,
      tool,
      capabilityId: capability.capabilityId,
      capabilityLabel: capability.label,
      reason: '同意记录来源不是用户或形状不完整：不认，需重新征得用户同意',
    };
  }
  if (entry.expiresAt !== undefined && entry.expiresAt !== null) {
    if (!isFiniteNumber(entry.expiresAt)) {
      return {
        allowed: false, code: 'CONSENT_INVALID', needsConsent: true, canRequestConsent: true, tool,
        capabilityId: capability.capabilityId, capabilityLabel: capability.label,
        reason: '同意记录的到期时刻不合法：不认，需重新征得用户同意',
      };
    }
    if (now >= entry.expiresAt) {
      return {
        allowed: false,
        code: 'CONSENT_EXPIRED',
        needsConsent: true,
        canRequestConsent: true,
        expired: true,
        tool,
        capabilityId: capability.capabilityId,
        capabilityLabel: capability.label,
        expiresAt: entry.expiresAt,
        reason: '用户同意已过期：不能执行，需重新征得同意',
      };
    }
  }
  return {
    allowed: true,
    code: 'GRANTED',
    needsConsent: false,
    tool,
    capabilityId: capability.capabilityId,
    capabilityLabel: capability.label,
    legacyToolGrant: true,
    grantedAt: entry.grantedAt,
    grantedBy: IDLE_CONSENT_USER,
    expiresAt: entry.expiresAt ?? null,
    scope: entry.scope ?? null,
    reason: '用户已同意在空闲时使用该能力',
  };
}

/** 执行 gate：读同意运行态后检查（坏文件抛；未授权只返回可请求，永远不会 allowed）。 */
export function idleConsentGate(input = {}) {
  const loaded = loadIdleConsent({ runtimeDir: input.runtimeDir, io: input.io });
  const checked = checkIdleConsent({ state: loaded.state, tool: input.tool, now: input.now });
  return { ...checked, loadStatus: loaded.status, canExecute: checked.allowed === true };
}

/**
 * 角色请求用户同意（模型侧唯一能做的是**生成请求同意状态**，不是授权）：
 * - 未授权 ⇒ 记入 pending 并原子写，返回 `status:'consent-required'`、`executable:false`；
 * - 已授权且未过期 ⇒ 不写 pending，返回 `status:'already-granted'`、`executable:true`；
 * - 坏文件抛、不覆盖。
 */
export function requestIdleConsent(input = {}) {
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const io = input.io ?? NODE_IO;
  const now = requireNow(input.now);
  const tool = requireTool(input.tool);
  const reason = input.reason === undefined ? '' : sanitizeText(input.reason, 160);
  const loaded = loadIdleConsent({ runtimeDir, io });
  const capability = capabilityOfToolName(tool);
  const current = checkIdleConsent({ state: loaded.state, tool, now });
  if (current.allowed === true) {
    return {
      ok: true,
      status: 'already-granted',
      executable: true,
      needsConsent: false,
      tool,
      capabilityId: capability.capabilityId,
      capabilityLabel: capability.label,
      request: null,
      file: IDLE_CONSENT_RELATIVE,
      state: loaded.state,
    };
  }
  const next = structuredClone(loaded.state);
  const row = {
    tool,
    capabilityId: capability.capabilityId,
    label: capability.label,
    requestedAt: now,
    requestedBy: IDLE_CONSENT_ROLE,
    ...(reason === '' ? {} : { reason }),
  };
  const existing = next.pending.findIndex((item) => pendingCapabilityIdOf(item) === capability.capabilityId);
  if (existing >= 0) next.pending[existing] = row;
  else {
    if (next.pending.length >= IDLE_CONSENT_PENDING_LIMIT) {
      fail('INVALID_INPUT', `pending 已达上限 ${String(IDLE_CONSENT_PENDING_LIMIT)} 条：请先处理旧请求`);
    }
    next.pending.push(row);
  }
  writeConsentState(runtimeDir, next, io);
  return {
    ok: true,
    status: 'consent-required',
    executable: false,
    needsConsent: true,
    tool,
    capabilityId: capability.capabilityId,
    capabilityLabel: capability.label,
    request: row,
    file: IDLE_CONSENT_RELATIVE,
    state: next,
  };
}

/** 纯读：列出当前 pending 请求（脱敏，不含路径）。 */
export function pendingConsentRequestsOf(state) {
  const source = isRecord(state) && isRecord(state.state) && state.schema === undefined ? state.state : state;
  if (!isRecord(source) || !Array.isArray(source.pending)) return [];
  return source.pending
    .filter((row) => isRecord(row) && typeof row.tool === 'string')
    .map((row) => ({
      tool: row.tool,
      capabilityId: pendingCapabilityIdOf(row),
      ...(typeof row.label === 'string' ? { label: row.label } : {}),
      requestedAt: isFiniteNumber(row.requestedAt) ? row.requestedAt : null,
      requestedBy: IDLE_CONSENT_ROLE,
      reason: sanitizeText(typeof row.reason === 'string' ? row.reason : '', 160),
    }));
}

export default {
  IDLE_CONSENT_SCHEMA,
  IDLE_CONSENT_VERSION,
  IDLE_CONSENT_FILE,
  IDLE_CONSENT_RELATIVE,
  IDLE_CONSENT_USER,
  IDLE_CONSENT_ROLE,
  idleConsentPath,
  emptyIdleConsentState,
  validateIdleConsentState,
  loadIdleConsent,
  grantIdleConsent,
  grantIdleCapability,
  revokeIdleConsent,
  revokeIdleCapability,
  checkIdleConsent,
  idleConsentGate,
  requestIdleConsent,
  pendingConsentRequestsOf,
};
