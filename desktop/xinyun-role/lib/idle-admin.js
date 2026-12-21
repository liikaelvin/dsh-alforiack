/**
 * lib/idle-admin.js —— 空闲唤醒的只读状态视图 + 用户显式同意/拒绝 + outbox 已读确认（admin 路由消费层）
 *
 * 口径（2026-12-19）：
 *  - GET 只读投影：`outbox`（idle-outbox.json，最多 50 条：kind/messages/tool/at/status/index）、
 *    `consent`（idle-consent.json：pending 请求 tool/requestedAt/requestedBy/reason 与已授权工具
 *    tool/grantedAt/scope/expiresAt）、`idleState`（idle-sensor-state.json 脱敏摘要，如可用）、
 *    `usher`（idle-usher.json 只读运行态摘要：armed/generation/reason/armedAt/disarmedAt/baselinePending/lastTurn，不含 sessionId）；
 *    子源坏文件按块如实标 `corrupt`，互不影响、不覆盖、不抛 500；无数据如实 `missing`/空；
 *  - 操作：
 *      · `applyIdleConsentDecision`：body `{tool, decision:'grant'|'revoke', scope?}`；
 *        **只调用** `grantIdleConsent` / `revokeIdleConsent` 且固定 `grantedBy:'user'`（路由只由用户按钮触发）；
 *        body 若自带 `grantedBy` 且不是 `'user'` ⇒ 拒 `CONSENT_DENIED`（模型不能自授）；
 *      · `applyIdleOutboxAck`：body `{at?, indices?}`；只把对应 pending 条目标记 `read`，
 *        改回同一 `idle-outbox.json`（不改消息内容、不写第二存储、不新建文件）；坏 outbox 不覆盖；
 *  - 信息边界：返回值/错误消息不含绝对路径、archiveId/workspaceId/sessionId、密钥、密文；
 *    不写记忆/档案、不新增定时器、不伪造聊天消息、不自动授权。
 */
import { XinyunError } from './errors.js';
import { isSafeToolName, sanitizeIdleText } from './idle-candidates.js';
import { capabilityOfToolName } from './idle-capabilities.js';
import {
  grantIdleCapability,
  grantIdleConsent,
  loadIdleConsent,
  revokeIdleCapability,
  revokeIdleConsent,
} from './idle-consent.js';
import { loadIdleSensorState } from './background-service.js';
import { ackIdleOutboxEntries, loadIdleOutbox } from './idle-wake-wire.js';
import { loadUsher } from './idle-usher.js';
import { NODE_IO, readJsonFile } from '../../../app/dist/core/cache/atomic.js';
import { sleepPhaseText, sleepWakePath, validateSleepWakeState } from './sleep-wake.js';

export const IDLE_ADMIN_VIEW_SCHEMA = 'xinyun-idle-admin-view/v1';
export const IDLE_ADMIN_OUTBOX_LIMIT = 50;
export const IDLE_GLOBAL_VIEW_SCHEMA = 'xinyun-idle-global-view/v1';
export const IDLE_GLOBAL_LIMIT = 20;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

function invalid(message) {
  return new XinyunError('INVALID_INPUT', `[idle-admin] ${message}`, { stage: 'idle-admin', retryable: false });
}

function errorOf(code, message, maxLength = 200) {
  return {
    code: typeof code === 'string' && code !== '' ? code : 'FILE_CORRUPT',
    message: sanitizeIdleText(message, maxLength) || '文件损坏或形状不合法',
  };
}

function outboxBlock(runtimeDir, io) {
  const base = {
    status: 'missing',
    error: null,
    total: 0,
    pending: 0,
    read: 0,
    limit: IDLE_ADMIN_OUTBOX_LIMIT,
    truncated: false,
    entries: [],
  };
  let loaded;
  try {
    loaded = loadIdleOutbox({ runtimeDir, io });
  } catch (error) {
    return { ...base, status: 'corrupt', error: errorOf('FILE_CORRUPT', `idle-outbox.json 读取失败：${messageOf(error)}`) };
  }
  if (loaded.status === 'missing') return base;
  if (loaded.status !== 'ok' || loaded.state === null) {
    return {
      ...base,
      status: 'corrupt',
      error: errorOf(loaded.error?.code, loaded.error?.message ?? 'idle-outbox.json 损坏或形状不合法'),
    };
  }
  const all = loaded.state.entries;
  const start = Math.max(0, all.length - IDLE_ADMIN_OUTBOX_LIMIT);
  const entries = all.slice(start).map((entry, offset) => ({
    index: start + offset,
    kind: entry.kind,
    messages: entry.messages.map((text) => sanitizeIdleText(text, 400)),
    tool: entry.tool === null ? null : sanitizeIdleText(entry.tool, 100),
    at: entry.at,
    status: entry.status,
  }));
  return {
    status: 'ok',
    error: null,
    total: all.length,
    pending: all.filter((entry) => entry.status === 'pending').length,
    read: all.filter((entry) => entry.status === 'read').length,
    limit: IDLE_ADMIN_OUTBOX_LIMIT,
    truncated: start > 0,
    entries,
  };
}

function consentBlock(runtimeDir, io, nowSeconds) {
  const base = {
    status: 'missing',
    error: null,
    pending: [],
    granted: [],
    pendingCount: 0,
    grantedCount: 0,
  };
  let loaded;
  try {
    loaded = loadIdleConsent({ runtimeDir, io });
  } catch (error) {
    return {
      ...base,
      status: 'corrupt',
      error: errorOf(error?.code, `idle-consent.json 损坏或形状不合法：${messageOf(error)}`, 240),
    };
  }
  if (loaded.status === 'missing') return base;
  if (loaded.status !== 'ok' || !isRecord(loaded.state)) {
    return { ...base, status: 'corrupt', error: errorOf('FILE_CORRUPT', 'idle-consent.json 形状不合法') };
  }
  const state = loaded.state;
  const pending = state.pending.map((row) => {
    const capability = capabilityOfToolName(row.tool);
    return {
      tool: row.tool,
      capabilityId: row.capabilityId ?? capability.capabilityId,
      label: row.label ?? capability.label,
      requestedAt: row.requestedAt,
      requestedBy: 'role',
      reason: sanitizeIdleText(typeof row.reason === 'string' ? row.reason : '', 160),
    };
  });
  const grantedCapabilities = Object.entries(state.capabilities ?? {}).map(([capabilityId, entry]) => ({
    capabilityId,
    label: sanitizeIdleText(typeof entry.label === 'string' ? entry.label : capabilityId, 120),
    grantedAt: entry.grantedAt,
    scope: typeof entry.scope === 'string' ? sanitizeIdleText(entry.scope, 120) : null,
    expiresAt: entry.expiresAt ?? null,
    expired: entry.expiresAt !== undefined && entry.expiresAt !== null && nowSeconds >= entry.expiresAt,
  }));
  const grantedTools = Object.entries(state.tools).map(([tool, entry]) => ({
    tool,
    grantedAt: entry.grantedAt,
    scope: typeof entry.scope === 'string' ? sanitizeIdleText(entry.scope, 120) : null,
    expiresAt: entry.expiresAt ?? null,
    expired: entry.expiresAt !== undefined && entry.expiresAt !== null && nowSeconds >= entry.expiresAt,
  }));
  const granted = [...grantedCapabilities, ...grantedTools];
  return {
    status: 'ok',
    error: null,
    pending,
    granted,
    grantedCapabilities,
    grantedTools,
    pendingCount: pending.length,
    grantedCount: granted.length,
  };
}

function idleStateBlock(runtimeDir, io) {
  const base = {
    status: 'missing',
    error: null,
    lastSampledAt: null,
    lastWakeAt: null,
    lastResult: null,
    nextReason: null,
    lastAction: null,
  };
  const loaded = loadIdleSensorState(runtimeDir, io);
  if (loaded.status === 'missing') return base;
  if (loaded.status !== 'ok' || !isRecord(loaded.state)) {
    return {
      ...base,
      status: 'corrupt',
      error: errorOf(loaded.error?.code, loaded.error?.message ?? 'idle-sensor-state.json 损坏或形状不合法', 240),
    };
  }
  const state = loaded.state;
  return {
    status: 'ok',
    error: null,
    lastSampledAt: isFiniteNumber(state.lastSampledAt) ? state.lastSampledAt : null,
    lastWakeAt: isFiniteNumber(state.lastWakeAt) ? state.lastWakeAt : null,
    lastResult: typeof state.lastResult === 'string' ? sanitizeIdleText(state.lastResult, 160) : null,
    nextReason: typeof state.nextReason === 'string' ? sanitizeIdleText(state.nextReason, 200) : null,
    lastAction: isRecord(state.lastAction)
      ? {
          ok: state.lastAction.ok === true,
          kind: typeof state.lastAction.kind === 'string' ? sanitizeIdleText(state.lastAction.kind, 40) : null,
          action: typeof state.lastAction.action === 'string' ? sanitizeIdleText(state.lastAction.action, 40) : null,
          tool: typeof state.lastAction.tool === 'string' ? sanitizeIdleText(state.lastAction.tool, 100) : null,
          executed: state.lastAction.executed === true,
          gaps: Array.isArray(state.lastAction.gaps)
            ? state.lastAction.gaps.slice(0, 3).map((gap) => sanitizeIdleText(String(gap), 200))
            : [],
        }
      : null,
  };
}

function usherBlock(runtimeDir, io) {
  const base = {
    status: 'missing',
    error: null,
    armed: null,
    generation: null,
    reason: null,
    armedAt: null,
    disarmedAt: null,
    baselinePending: false,
    lastTurn: null,
  };
  let loaded;
  try {
    loaded = loadUsher({ runtimeDir, io });
  } catch (error) {
    return {
      ...base,
      status: 'corrupt',
      error: errorOf(error?.code, `idle-usher.json 读取失败：${messageOf(error)}`, 240),
    };
  }
  if (loaded.status === 'missing') return base;
  if (loaded.status !== 'ok' || !isRecord(loaded.state)) {
    return {
      ...base,
      status: 'corrupt',
      error: errorOf(loaded.error?.code, loaded.error?.message ?? 'idle-usher.json 损坏或形状不合法', 240),
    };
  }
  const state = loaded.state;
  return {
    status: 'ok',
    error: null,
    armed: state.armed === true,
    generation: Number.isInteger(state.generation) && state.generation >= 0 ? state.generation : null,
    reason: typeof state.reason === 'string' ? sanitizeIdleText(state.reason, 120) : null,
    armedAt: isFiniteNumber(state.armedAt) ? state.armedAt : null,
    disarmedAt: isFiniteNumber(state.disarmedAt) ? state.disarmedAt : null,
    baselinePending: state.baselinePending === true,
    lastTurn: Number.isInteger(state.lastTurn) ? state.lastTurn : null,
  };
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
  } catch (error) {
    return {
      ...base,
      status: 'corrupt',
      error: errorOf('FILE_CORRUPT', sanitizeIdleText(`睡眠状态路径无效：${messageOf(error)}`, 220)),
    };
  }
  let raw;
  try {
    raw = readJsonFile(file, io ?? NODE_IO);
  } catch (error) {
    return {
      ...base,
      status: 'corrupt',
      error: errorOf('FILE_CORRUPT', sanitizeIdleText(`sleep-wake.json 损坏或不是合法 JSON：${messageOf(error)}`, 240)),
    };
  }
  if (raw === null) return base;
  let state;
  try {
    state = validateSleepWakeState(raw);
  } catch (error) {
    return {
      ...base,
      status: 'corrupt',
      error: errorOf('FILE_CORRUPT', sanitizeIdleText(`sleep-wake.json 形状不合法或 phase 无效：${messageOf(error)}`, 240)),
    };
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

/** 只读状态视图（不写盘、不抛坏文件错；各块独立 missing/corrupt）。 */
export function buildIdleAdminStatus(input = {}) {
  const runtimeDir = typeof input.runtimeDir === 'string' ? input.runtimeDir : '';
  const io = input.io ?? undefined;
  const nowSeconds = isFiniteNumber(input.nowSeconds) ? Math.floor(input.nowSeconds) : Math.floor(Date.now() / 1000);
  const base = {
    schema: IDLE_ADMIN_VIEW_SCHEMA,
    readOnly: true,
    checkedAt: nowSeconds,
  };
  let outbox;
  try { outbox = outboxBlock(runtimeDir, io); } catch (error) {
    outbox = {
      status: 'corrupt', error: errorOf('FILE_CORRUPT', `idle-outbox.json 读取失败：${messageOf(error)}`),
      total: 0, pending: 0, read: 0, limit: IDLE_ADMIN_OUTBOX_LIMIT, truncated: false, entries: [],
    };
  }
  let consent;
  try { consent = consentBlock(runtimeDir, io, nowSeconds); } catch (error) {
    consent = {
      status: 'corrupt', error: errorOf('FILE_CORRUPT', `idle-consent.json 读取失败：${messageOf(error)}`),
      pending: [], granted: [], pendingCount: 0, grantedCount: 0,
    };
  }
  let idleState;
  try { idleState = idleStateBlock(runtimeDir, io); } catch (error) {
    idleState = {
      status: 'corrupt', error: errorOf('FILE_CORRUPT', `idle-sensor-state.json 读取失败：${messageOf(error)}`),
      lastSampledAt: null, lastWakeAt: null, lastResult: null, nextReason: null,
    };
  }
  let usher;
  try { usher = usherBlock(runtimeDir, io); } catch (error) {
    usher = {
      status: 'corrupt',
      error: errorOf('FILE_CORRUPT', `idle-usher.json 读取失败：${messageOf(error)}`, 240),
      armed: null, generation: null, reason: null, armedAt: null, disarmedAt: null, baselinePending: false, lastTurn: null,
    };
  }
  let sleep;
  try { sleep = sleepBlock(runtimeDir, io); } catch (error) {
    sleep = {
      status: 'corrupt',
      error: errorOf('FILE_CORRUPT', sanitizeIdleText(`sleep-wake.json 读取失败：${messageOf(error)}`, 240)),
      phase: null, sleeping: false, since: null, lastSleepAt: null, lastWakeAt: null, text: '',
    };
  }
  return { ...base, outbox, consent, idleState, usher, sleep };
}

/** 合法 archiveId（可安全出现在全局视图里作索引，不是路径）。 */
function safeArchiveId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(value) && !value.includes('..') ? value : '';
}

/**
 * 全局只读聚合（DSH 全局浮层消费端）：跨所有档案收集 idle outbox pending（最多 limit 条）与
 * consent pending（最多 limit 条）。每个档案块独立读取，坏块放 corrupt 不影响其他档案；
 * 无待办返回空数组；字段仅 {archiveId, archiveName?, at, kind, messages, tool, index?, reason?}，
 * 不含 runtimeDir/绝对路径/密钥；不写盘、不抛坏文件错。
 */
export function buildIdleGlobalView(input = {}) {
  const archives = Array.isArray(input.archives) ? input.archives : [];
  const failures = Array.isArray(input.failures) ? input.failures : [];
  const io = input.io ?? undefined;
  const nowSeconds = isFiniteNumber(input.nowSeconds) ? Math.floor(input.nowSeconds) : Math.floor(Date.now() / 1000);
  const limit = Number.isInteger(input.limit) && input.limit > 0 ? input.limit : IDLE_GLOBAL_LIMIT;
  const outboxItems = [];
  const consentItems = [];
  const corrupt = [];
  let scanned = 0;
  for (const archive of archives) {
    if (!isRecord(archive)) continue;
    const archiveId = safeArchiveId(archive.archiveId);
    if (archiveId === '') continue;
    const rawName = typeof archive.archiveName === 'string' ? sanitizeIdleText(archive.archiveName, 40) : '';
    const namePart = rawName === '' ? {} : { archiveName: rawName };
    const runtimeDir = typeof archive.runtimeDir === 'string' ? archive.runtimeDir : '';
    scanned += 1;
    let status;
    try {
      status = buildIdleAdminStatus({ runtimeDir, io, nowSeconds });
    } catch (error) {
      corrupt.push({
        archiveId,
        ...namePart,
        block: 'archive',
        error: errorOf('FILE_CORRUPT', `读取失败：${messageOf(error)}`),
      });
      continue;
    }
    const outbox = status.outbox;
    if (outbox.status === 'corrupt') {
      corrupt.push({
        archiveId,
        ...namePart,
        block: 'outbox',
        error: outbox.error ?? errorOf('FILE_CORRUPT', 'idle-outbox.json 损坏或形状不合法'),
      });
    } else if (outbox.status === 'ok') {
      for (const entry of outbox.entries) {
        if (entry.status !== 'pending') continue;
        outboxItems.push({
          archiveId,
          ...namePart,
          at: entry.at,
          kind: entry.kind,
          messages: Array.isArray(entry.messages) ? entry.messages : [],
          tool: entry.tool === null ? null : entry.tool,
          index: entry.index,
        });
      }
    }
    const consent = status.consent;
    if (consent.status === 'corrupt') {
      corrupt.push({
        archiveId,
        ...namePart,
        block: 'consent',
        error: consent.error ?? errorOf('FILE_CORRUPT', 'idle-consent.json 损坏或形状不合法'),
      });
    } else if (consent.status === 'ok') {
      for (const row of consent.pending) {
        consentItems.push({
          archiveId,
          ...namePart,
          at: row.requestedAt,
          kind: 'consent',
          messages: [],
          tool: row.tool,
          capabilityId: row.capabilityId,
          label: row.label,
          reason: row.reason,
        });
      }
    }
  }
  for (const failure of failures) {
    if (!isRecord(failure)) continue;
    const archiveId = safeArchiveId(failure.archiveId);
    if (archiveId === '') continue;
    const rawName = typeof failure.archiveName === 'string' ? sanitizeIdleText(failure.archiveName, 40) : '';
    corrupt.push({
      archiveId,
      ...(rawName === '' ? {} : { archiveName: rawName }),
      block: 'archive',
      error: errorOf(failure.error?.code, failure.error?.message ?? '读取档案失败'),
    });
  }
  const byAtDesc = (a, b) => (b.at - a.at)
    || a.archiveId.localeCompare(b.archiveId)
    || ((a.index ?? 0) - (b.index ?? 0));
  const outboxPending = outboxItems.length;
  const consentPending = consentItems.length;
  outboxItems.sort(byAtDesc);
  consentItems.sort(byAtDesc);
  return {
    schema: IDLE_GLOBAL_VIEW_SCHEMA,
    readOnly: true,
    checkedAt: nowSeconds,
    limit,
    archivesScanned: scanned,
    outbox: outboxItems.slice(0, limit),
    consent: consentItems.slice(0, limit),
    corrupt,
    counts: {
      outboxPending,
      consentPending,
      outboxReturned: Math.min(outboxPending, limit),
      consentReturned: Math.min(consentPending, limit),
    },
    truncated: {
      outbox: outboxPending > limit,
      consent: consentPending > limit,
    },
  };
}

/**
 * 用户显式同意/拒绝（只调 grantIdleConsent/revokeIdleConsent；固定 grantedBy:'user'）。
 * 模型自授（body.grantedBy 非 'user'）直接拒 `CONSENT_DENIED`。
 */
export function applyIdleConsentDecision(input = {}) {
  const runtimeDir = typeof input.runtimeDir === 'string' ? input.runtimeDir : '';
  const io = input.io ?? undefined;
  const now = input.now;
  if (!isFiniteNumber(now)) throw invalid('now 必须是有限 epoch 秒');
  const body = input.body;
  if (!isRecord(body)) throw invalid('请求体必须是对象');
  if (Object.prototype.hasOwnProperty.call(body, 'grantedBy') && body.grantedBy !== 'user') {
    throw new XinyunError('CONSENT_DENIED', '[idle-admin] 授权只能来自用户显式同意（模型不能自授）', {
      stage: 'idle-admin', retryable: false,
    });
  }
  if (body.decision !== 'grant' && body.decision !== 'revoke') {
    throw invalid("decision 只能是 'grant' 或 'revoke'");
  }
  let scope;
  if (body.scope !== undefined) {
    if (typeof body.scope !== 'string' || body.scope.trim() === '') {
      throw invalid('scope 必须是非空字符串（给了的话）');
    }
    scope = body.scope.trim();
  }
  const capabilityId = typeof body.capabilityId === 'string' ? body.capabilityId.trim() : '';
  if (capabilityId !== '') {
    if (body.decision === 'grant') {
      const granted = grantIdleCapability({
        runtimeDir,
        io,
        now,
        capabilityId,
        ...(typeof body.label === 'string' && body.label.trim() !== '' ? { label: body.label.trim() } : {}),
        ...(typeof body.tool === 'string' && body.tool.trim() !== '' ? { tool: body.tool.trim() } : {}),
        grantedBy: 'user',
        ...(scope === undefined ? {} : { scope }),
      });
      const entry = granted.state.capabilities[capabilityId] ?? {};
      return {
        ok: true,
        decision: 'grant',
        status: 'granted',
        capabilityId,
        label: entry.label ?? granted.label,
        tool: typeof body.tool === 'string' ? body.tool.trim() : null,
        grantedAt: granted.grantedAt,
        grantedBy: 'user',
        scope: typeof entry.scope === 'string' ? entry.scope : null,
        expiresAt: entry.expiresAt ?? null,
      };
    }
    const revoked = revokeIdleCapability({ runtimeDir, io, now, capabilityId });
    return {
      ok: true,
      decision: 'revoke',
      status: revoked.status === 'revoked' ? 'revoked' : 'not-granted',
      capabilityId,
      removed: revoked.removed === true,
      pendingRemoved: revoked.pendingRemoved ?? 0,
    };
  }

  if (typeof body.tool !== 'string' || body.tool.trim() === '') {
    throw invalid('tool 或 capabilityId 必须提供一个非空字符串');
  }
  const tool = body.tool.trim();
  if (!isSafeToolName(tool)) {
    throw invalid('tool 不是合法工具名（只认 [A-Za-z0-9_.:-]，长度 1–100）');
  }
  if (body.decision === 'grant') {
    const granted = grantIdleConsent({
      runtimeDir,
      io,
      now,
      tool,
      grantedBy: 'user',
      ...(scope === undefined ? {} : { scope }),
    });
    const entry = granted.state.tools[tool] ?? {};
    const capability = capabilityOfToolName(tool);
    return {
      ok: true,
      decision: 'grant',
      status: 'granted',
      tool,
      capabilityId: capability.capabilityId,
      label: capability.label,
      grantedAt: granted.grantedAt,
      grantedBy: 'user',
      scope: typeof entry.scope === 'string' ? entry.scope : null,
      expiresAt: entry.expiresAt ?? null,
    };
  }
  const revoked = revokeIdleConsent({ runtimeDir, io, now, tool });
  const capability = capabilityOfToolName(tool);
  return {
    ok: true,
    decision: 'revoke',
    status: revoked.status === 'revoked' ? 'revoked' : 'not-granted',
    tool,
    capabilityId: capability.capabilityId,
    removed: revoked.removed === true,
    pendingRemoved: revoked.pendingRemoved ?? 0,
  };
}

/** 用户显式把 outbox pending 条目标为 read（只改指定条目 status；坏文件不覆盖不新建）。 */
export function applyIdleOutboxAck(input = {}) {
  const runtimeDir = typeof input.runtimeDir === 'string' ? input.runtimeDir : '';
  const io = input.io ?? undefined;
  const body = input.body;
  if (!isRecord(body)) throw invalid('请求体必须是对象');
  const result = ackIdleOutboxEntries({
    runtimeDir,
    io,
    ...(body.at === undefined ? {} : { at: body.at }),
    ...(body.indices === undefined ? {} : { indices: body.indices }),
  });
  return {
    ok: true,
    status: result.status,
    acked: result.acked,
    total: result.total,
    pending: result.pending,
  };
}

export default {
  IDLE_ADMIN_VIEW_SCHEMA,
  IDLE_ADMIN_OUTBOX_LIMIT,
  IDLE_GLOBAL_VIEW_SCHEMA,
  IDLE_GLOBAL_LIMIT,
  buildIdleAdminStatus,
  buildIdleGlobalView,
  applyIdleConsentDecision,
  applyIdleOutboxAck,
};
