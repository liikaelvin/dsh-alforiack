/**
 * lib/session-binding.js —— 会话 ↔ 档案 严格 1:1 绑定（M2-A）
 *
 * 设计口径：
 *  - 绑定持久化在**档案内** `<workspace>/app/runtime/xinyun/session-binding.json`
 *    （xinyunPaths(runtimeDir).sessionBindingPath），不写全局设置、不写档案目录外任何文件；
 *  - 一个 session 只能绑一个 archive：绑定前扫描其它档案的绑定文件，若该 sessionId 已出现在
 *    另一档案的 activeSessionId / boundSessionIds 中，直接拒绝且**不写任何文件**；
 *  - 一个 archive 同一时刻只能有一个会话：activeSessionId 非空且不是本 sessionId ⇒ 冲突拒绝；
 *    重复同 session（activeSessionId === sessionId）幂等返回，不写盘；
 *  - agent/disposed 释放策略：调用 releaseSession 把 activeSessionId 置空（保留 boundSessionIds 历史），
 *    之后新会话可接管同一档案；旧会话重新出现时若档案空闲可重新激活。崩溃未释放时 active 保持，
 *    新会话会看到冲突（不静默抢绑）。
 */
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { xinyunPaths } from './archive-store.js';

export const SESSION_BINDING_SCHEMA = 'xinyun-session-binding/v1';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

export function bindingPathOf(runtimeDir) {
  return xinyunPaths(runtimeDir).sessionBindingPath;
}

function validateBinding(raw, { archiveId, path }) {
  const fail = (code, message, detail) => {
    throw new XinyunError(code, message, { stage: 'archive', archiveId, detail: detail ?? (path === undefined ? undefined : { path }) });
  };
  if (!isRecord(raw)) fail('FILE_CORRUPT', `session-binding 不是 JSON 对象（${path}）`);
  if (typeof raw.schema !== 'string') fail('FILE_CORRUPT', `session-binding 缺 schema（${path}）`);
  if (raw.schema !== SESSION_BINDING_SCHEMA) {
    fail('UNSUPPORTED_SCHEMA_VERSION', `session-binding schema 不支持：${raw.schema}（期望 ${SESSION_BINDING_SCHEMA}）`, { path, schema: raw.schema });
  }
  if (raw.archiveId !== archiveId) fail('FILE_CORRUPT', `session-binding.archiveId=${String(raw.archiveId)} ≠ 档案 ${archiveId}（${path}）`);
  if (!(raw.activeSessionId === null || isNonEmptyText(raw.activeSessionId))) {
    fail('FILE_CORRUPT', `session-binding.activeSessionId 必须是字符串或 null（${path}）`);
  }
  if (!Array.isArray(raw.boundSessionIds) || raw.boundSessionIds.some((id) => !isNonEmptyText(id))) {
    fail('FILE_CORRUPT', `session-binding.boundSessionIds 必须是非空字符串数组（${path}）`);
  }
  if (new Set(raw.boundSessionIds).size !== raw.boundSessionIds.length) {
    fail('FILE_CORRUPT', `session-binding.boundSessionIds 有重复项（${path}）`);
  }
  if (typeof raw.activeSessionId === 'string' && !raw.boundSessionIds.includes(raw.activeSessionId)) {
    fail('FILE_CORRUPT', `session-binding.activeSessionId 不在 boundSessionIds 内（${path}）`);
  }
  return raw;
}

/** 只读读取某档案的绑定文件；不存在返回 null，损坏/schema 不认识可见抛错。 */
export function readBinding(store, archiveId, io = store?.io ?? NODE_IO) {
  const runtimeDir = store.runtimeDirOf(archiveId);
  const path = bindingPathOf(runtimeDir);
  let raw;
  try {
    raw = readJsonFile(path, io);
  } catch (error) {
    throw new XinyunError('FILE_CORRUPT', `session-binding 损坏（${path}）：${error instanceof Error ? error.message : String(error)}`, {
      stage: 'archive', archiveId, detail: { path }, cause: error,
    });
  }
  if (raw === null) return null;
  return structuredClone(validateBinding(raw, { archiveId, path }));
}

/**
 * 绑定 session 到 archive（严格 1:1）。
 * @returns {{archiveId: string, sessionId: string, path: string, binding: object,
 *            created: boolean, idempotent: boolean, changed: boolean}}
 */
export function bindSession(input = {}) {
  const { store } = input;
  if (!store || typeof store.runtimeDirOf !== 'function' || typeof store.list !== 'function') {
    throw new XinyunError('INVALID_INPUT', 'bindSession 需要注入 ArchiveStore', { stage: 'archive', retryable: false });
  }
  const archiveId = isNonEmptyText(input.archiveId) ? input.archiveId.trim() : '';
  const sessionId = isNonEmptyText(input.sessionId) ? input.sessionId.trim() : '';
  if (archiveId === '' || sessionId === '') {
    throw new XinyunError('INVALID_INPUT', 'bindSession 需要显式 archiveId / sessionId', { stage: 'archive', retryable: false, detail: { archiveId, sessionId } });
  }
  const io = input.io ?? store.io ?? NODE_IO;
  const now = typeof input.nowIso === 'function' ? input.nowIso() : new Date().toISOString();

  const run = () => {
    // 1) 一个 session 只能绑一个 archive：只读扫描其它档案，冲突时不写任何文件。
    for (const item of store.list()) {
      if (item.id === archiveId) continue;
      const other = readBinding(store, item.id, io);
      if (other === null) continue;
      if (other.activeSessionId === sessionId || other.boundSessionIds.includes(sessionId)) {
        throw new XinyunError('SESSION_BINDING_CONFLICT', `会话 ${sessionId} 已绑定档案 ${item.id}（或曾有绑定），不能再绑定档案 ${archiveId}`, {
          stage: 'archive', archiveId, sessionId,
          detail: { boundArchiveId: item.id, requestedArchiveId: archiveId },
          fix: '一个会话只能绑定一个档案；请为该档案新建会话',
        });
      }
    }

    const runtimeDir = store.runtimeDirOf(archiveId);
    const path = bindingPathOf(runtimeDir);
    const current = readBinding(store, archiveId, io);

    // 2) 同 session 重复绑定：幂等，不写盘。
    if (current !== null && current.activeSessionId === sessionId) {
      return { archiveId, sessionId, path, binding: current, created: false, idempotent: true, changed: false };
    }

    // 3) 一个档案同一时刻只能有一个会话：已活跃但非本会话 ⇒ 冲突，不改任何状态。
    if (current !== null && current.activeSessionId !== null && current.activeSessionId !== sessionId) {
      throw new XinyunError('SESSION_BINDING_CONFLICT', `档案 ${archiveId} 同一时刻已被会话 ${current.activeSessionId} 绑定，拒绝会话 ${sessionId}`, {
        stage: 'archive', archiveId, sessionId,
        detail: { boundSessionId: current.activeSessionId, requestedSessionId: sessionId, archiveId },
        fix: '先结束/释放已绑定该档案的会话',
      });
    }

    // 3b) 最新决策（M3）：一个档案 = 唯一绑定会话，已有绑定后禁止改绑/新建；
    //     即使 activeSessionId 已释放为 null，也只允许原会话恢复，不再允许第二个会话接管。
    if (current !== null && current.boundSessionIds.length > 0 && !current.boundSessionIds.includes(sessionId)) {
      const primary = current.boundSessionIds[0];
      throw new XinyunError('SESSION_BINDING_CONFLICT', `档案 ${archiveId} 已绑定唯一会话 ${primary}；禁止改绑或新建会话 ${sessionId}（没有“重置对话”，想重新开始只能新建档案）`, {
        stage: 'archive', archiveId, sessionId,
        detail: { boundSessionIds: [...current.boundSessionIds], primarySessionId: primary, requestedSessionId: sessionId, archiveId },
        fix: '继续使用原绑定会话；如需重新开始请新建档案',
      });
    }

    const boundSessionIds = current === null ? [] : [...current.boundSessionIds];
    if (!boundSessionIds.includes(sessionId)) boundSessionIds.push(sessionId);
    const next = {
      schema: SESSION_BINDING_SCHEMA,
      archiveId,
      activeSessionId: sessionId,
      boundSessionIds,
      boundAt: now,
      updatedAt: now,
    };
    validateBinding(next, { archiveId, path });
    try {
      writeJsonAtomic(path, next, io);
    } catch (error) {
      throw new XinyunError('ARCHIVE_WRITE_FAILED', `写 session-binding 失败（${path}）：${error instanceof Error ? error.message : String(error)}`, {
        stage: 'archive', archiveId, sessionId, retryable: true, detail: { path }, cause: error,
      });
    }
    return { archiveId, sessionId, path, binding: structuredClone(next), created: current === null, idempotent: false, changed: true };
  };

  if (typeof store.withArchiveLockSync === 'function') {
    return store.withArchiveLockSync(archiveId, { ownerSessionId: input.ownerSessionId ?? `binding:${sessionId}`, leaseSeconds: 10 }, run);
  }
  return run();
}

/**
 * 释放绑定（agent/disposed 调用）：仅当 activeSessionId === sessionId 时把 active 置空。
 * 保留 boundSessionIds 历史（保持“一个 session 只绑过一个 archive”的判定）。
 * @returns {{released: boolean, changed: boolean, binding: object|null, path: string|null}}
 */
export function releaseSession(input = {}) {
  const { store } = input;
  if (!store || typeof store.runtimeDirOf !== 'function') {
    throw new XinyunError('INVALID_INPUT', 'releaseSession 需要注入 ArchiveStore', { stage: 'archive', retryable: false });
  }
  const archiveId = isNonEmptyText(input.archiveId) ? input.archiveId.trim() : '';
  const sessionId = isNonEmptyText(input.sessionId) ? input.sessionId.trim() : '';
  if (archiveId === '' || sessionId === '') return { released: false, changed: false, binding: null, path: null };
  const io = input.io ?? store.io ?? NODE_IO;
  const now = typeof input.nowIso === 'function' ? input.nowIso() : new Date().toISOString();

  const run = () => {
    const runtimeDir = store.runtimeDirOf(archiveId);
    const path = bindingPathOf(runtimeDir);
    const current = readBinding(store, archiveId, io);
    if (current === null || current.activeSessionId !== sessionId) {
      return { released: false, changed: false, binding: current, path };
    }
    const next = {
      ...current,
      activeSessionId: null,
      releasedAt: now,
      updatedAt: now,
    };
    validateBinding(next, { archiveId, path });
    try {
      writeJsonAtomic(path, next, io);
    } catch (error) {
      throw new XinyunError('ARCHIVE_WRITE_FAILED', `释放 session-binding 失败（${path}）：${error instanceof Error ? error.message : String(error)}`, {
        stage: 'archive', archiveId, sessionId, retryable: true, detail: { path }, cause: error,
      });
    }
    return { released: true, changed: true, binding: structuredClone(next), path };
  };

  if (typeof store.withArchiveLockSync === 'function') {
    try {
      return store.withArchiveLockSync(archiveId, { ownerSessionId: input.ownerSessionId ?? `release:${sessionId}`, leaseSeconds: 10 }, run);
    } catch (error) {
      if (!(error instanceof XinyunError) || error.code !== 'ARCHIVE_BUSY') throw error;
      // 释放不能被锁占用卡死：绑定文件本身是独立原子写。
      return run();
    }
  }
  return run();
}

/**
 * 按 session.cwd 在 archivesRoot 下查找对应档案（不猜 cwd、不读进程 cwd）。
 * @returns {{archiveId: string, workspacePath: string}|null}
 */
export function findArchiveByCwd(store, cwd, options = {}) {
  if (!store || typeof store.list !== 'function' || typeof store.workspacePathOf !== 'function') {
    throw new XinyunError('INVALID_INPUT', 'findArchiveByCwd 需要注入 ArchiveStore', { stage: 'archive', retryable: false });
  }
  if (!isNonEmptyText(cwd)) return null;
  const realpath = typeof options.realpath === 'function' ? options.realpath : (p) => realpathSync(p);
  const normalize = (value) => {
    const resolved = resolve(value);
    let real = resolved;
    try { real = realpath(resolved); } catch { real = resolved; }
    return process.platform === 'win32' ? real.toLowerCase() : real;
  };
  const target = normalize(cwd.trim());
  const matches = [];
  for (const item of store.list()) {
    const workspacePath = typeof item.path === 'string' && item.path !== ''
      ? item.path
      : store.workspacePathOf(item.id);
    if (normalize(workspacePath) === target) matches.push({ archiveId: item.id, workspacePath: store.workspacePathOf(item.id) });
  }
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    throw new XinyunError('ARCHIVE_CWD_AMBIGUOUS', `会话 cwd 同时匹配多个档案：${matches.map((item) => item.archiveId).join(', ')}`, {
      stage: 'archive', detail: { cwd, matches },
    });
  }
  return matches[0];
}

/**
 * 按 sessionId 反查档案（RULECHANGE-2026-12-17：会话匹配主键）。
 *
 * 共享 workspace 后所有会话 cwd 相同，cwd 不再是区分档案的依据；
 * 唯一可靠映射是各档案内的 session-binding.json。此函数遍历档案只读绑定文件，
 * 找 activeSessionId / boundSessionIds 含该 sessionId 的档案。
 *
 * - 恰好一个档案绑定 ⇒ 返回 {archiveId, workspacePath, binding}；
 * - 零个 ⇒ null（调用方按 preset/cwd 兜底处理）；
 * - 多个 ⇒ 抛 SESSION_BINDING_AMBIGUOUS（同一会话绑了多个档案是数据损坏，fail-closed，不猜）。
 * 绑定文件损坏的档案：默认跳过并记入 skipped，不因一个坏档案挡住其余查找。
 *
 * @returns {{archiveId: string, workspacePath: string, binding: object}|null}
 */
export function findArchiveBySessionId(store, sessionId, options = {}) {
  if (!store || typeof store.list !== 'function' || typeof store.workspacePathOf !== 'function') {
    throw new XinyunError('INVALID_INPUT', 'findArchiveBySessionId 需要注入 ArchiveStore', { stage: 'archive', retryable: false });
  }
  if (!isNonEmptyText(sessionId)) return null;
  const io = options.io ?? store.io ?? NODE_IO;
  const matches = [];
  const skipped = [];
  for (const item of store.list()) {
    let binding;
    try {
      binding = readBinding(store, item.id, io);
    } catch (error) {
      skipped.push({ archiveId: item.id, code: error?.code ?? 'READ_FAILED' });
      continue;
    }
    if (binding === null) continue;
    const bound = binding.activeSessionId === sessionId || binding.boundSessionIds.includes(sessionId);
    if (bound) matches.push({ archiveId: item.id, workspacePath: store.workspacePathOf(item.id), binding });
  }
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    throw new XinyunError('SESSION_BINDING_AMBIGUOUS', `会话 ${sessionId} 同时绑定多个档案：${matches.map((m) => m.archiveId).join(', ')}`, {
      stage: 'archive', sessionId,
      detail: { sessionId, matches: matches.map((m) => m.archiveId), skipped },
    });
  }
  const result = { ...matches[0] };
  if (skipped.length > 0) result.skippedBindings = skipped;
  return result;
}
