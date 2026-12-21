/**
 * lib/archive-admin-http.js —— 档案管理纯函数 handler 层 + /xinyun/admin 路由适配器
 *
 * 纯函数层：ARCHIVE_ADMIN_ROUTES / createArchiveAdminHandlers(admin) / dispatchArchiveAdminRequest(handlers, { method, path, body })。
 * 适配器层：createArchiveAdminRouteHandler(admin, { prefix, maxBodyBytes }) 返回 node:http
 *   (req, res) => Promise<void>，按已核实的 ctx.webServer.register({ kind:'prefix', path, handler })
 *   约定挂载到 /xinyun/admin：从 /xinyun/admin/<rest> 映射到 dispatch 的 /xinyun/<rest>，
 *   解析 JSON body（限制大小）、写 JSON 响应与错误信封。真实页面渲染未在真实 profile 验证。
 *
 * 响应形状：{ status: number, body: unknown }；输入 { method, path, body }。
 */

export const ARCHIVE_ADMIN_ROUTES = Object.freeze([
  Object.freeze({ method: 'GET', path: '/xinyun/archives', name: 'listArchives' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives', name: 'createArchive' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives/human', name: 'createHumanArchive' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives/migration', name: 'createMigrationArchive' }),
  Object.freeze({ method: 'GET', path: '/xinyun/migration-guide', name: 'getMigrationGuide' }),
  Object.freeze({ method: 'GET', path: '/xinyun/archives/:id', name: 'getArchive' }),
  Object.freeze({ method: 'GET', path: '/xinyun/archives/:id/view', name: 'getArchiveView' }),
  Object.freeze({ method: 'GET', path: '/xinyun/archives/:id/state', name: 'getArchiveState' }),
  Object.freeze({ method: 'GET', path: '/xinyun/idle/global', name: 'getIdleGlobal' }),
  Object.freeze({ method: 'GET', path: '/xinyun/archives/:id/idle', name: 'getIdleStatus' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives/:id/idle-consent', name: 'decideIdleConsent' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives/:id/idle-outbox/ack', name: 'ackIdleOutbox' }),
  Object.freeze({ method: 'DELETE', path: '/xinyun/archives/:id', name: 'deleteArchive' }),
  Object.freeze({ method: 'GET', path: '/xinyun/archives/:id/editable', name: 'getEditable' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives/:id/edit', name: 'applyEdit' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives/:id/edit/begin', name: 'beginEdit' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives/:id/edit/step', name: 'stepEdit' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives/:id/edit/commit', name: 'commitEdit' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives/:id/edit/cancel', name: 'cancelEdit' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives/:id/confirm', name: 'confirm' }),
  Object.freeze({ method: 'POST', path: '/xinyun/archives/:id/steps/:step', name: 'step' }),
  Object.freeze({ method: 'GET', path: '/xinyun/workspace', name: 'getWorkspaceSettings' }),
  Object.freeze({ method: 'POST', path: '/xinyun/workspace', name: 'updateWorkspaceSettings' }),
  Object.freeze({ method: 'GET', path: '/xinyun/diagnostics', name: 'diagnostics' }),
  Object.freeze({ method: 'GET', path: '/xinyun/background', name: 'background' }),
  Object.freeze({ method: 'GET', path: '/xinyun/trash', name: 'listTrash' }),
]);

const STATUS_BY_CODE = {
  INVALID_INPUT: 400,
  ARCHIVE_INVALID: 400,
  STEP_OUT_OF_ORDER: 409,
  INIT_STATE_CONFLICT: 409,
  ARCHIVE_SEALED_CONFLICT: 409,
  ARCHIVE_SEALED: 409,
  SESSION_BINDING_CONFLICT: 409,
  ARCHIVE_BUSY: 409,
  ARCHIVE_NOT_FOUND: 404,
  ARCHIVE_PATH_INVALID: 400,
  ARCHIVE_MANIFEST_MISSING: 500,
  FILE_CORRUPT: 500,
  CONSENT_DENIED: 403,
  UNSUPPORTED_SCHEMA_VERSION: 500,
  ARCHIVE_EDIT_UNSUPPORTED: 501,
  ARCHIVE_SEALED_IMMUTABLE: 403,
  EDIT_FIELD_UNSUPPORTED: 400,
  EDIT_REQUIRES_SEALED: 409,
  EDIT_STALE_CONFLICT: 409,
  EDIT_DRAFT_MISSING: 404,
  EDIT_CONFLICT: 409,
  EDIT_ALREADY_COMMITTED: 409,
  EDIT_ID_MISMATCH: 409,
  EDIT_WRITE_FAILED: 503,
  EDIT_ARCHIVE_INCOMPLETE: 409,
  ARCHIVE_NO_RESET: 405,
  ARCHIVE_CURRENT_REMOVED: 410,
  DELETE_CONFIRMATION_REQUIRED: 400,
  DELETE_CONFIRMATION_MISMATCH: 400,
  DELETE_HOST_DEPS_MISSING: 503,
  DELETE_ARCHIVE_DIR_MISSING: 409,
  WORKSPACE_MIGRATION_UNSUPPORTED: 409,
  WORKSPACE_SETTINGS_CORRUPT: 500,
  WORKSPACE_PATH_INVALID: 400,
  WORKSPACE_SAVE_FAILED: 503,
  WORKSPACE_CREATE_FAILED: 503,
  WORKSPACE_REGISTRY_MISSING: 503,
};

function statusForFailure(result) {
  const code = typeof result?.code === 'string' ? result.code : null;
  if (code !== null && STATUS_BY_CODE[code] !== undefined) return STATUS_BY_CODE[code];
  if (result?.frozen === true || result?.status === 'frozen') return 409;
  return result?.retryable === true ? 503 : 400;
}

function errorBody(error, fallbackCode = 'ARCHIVE_ADMIN_FAILED') {
  const code = typeof error?.code === 'string' ? error.code : fallbackCode;
  return {
    ok: false,
    code,
    message: error instanceof Error ? error.message : String(error),
    retryable: error?.retryable === true,
    ...(error?.detail === undefined ? {} : { detail: error.detail }),
    ...(error?.fix === undefined ? {} : { fix: error.fix }),
  };
}

function statusForError(error) {
  const code = typeof error?.code === 'string' ? error.code : null;
  if (code !== null && STATUS_BY_CODE[code] !== undefined) return STATUS_BY_CODE[code];
  return 500;
}

function decodeSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/**
 * 创建纯函数 handler 集合。
 * @param {import('./archive-admin.js').ArchiveAdmin} admin
 * @param {{ diagnostics?: () => unknown }} [options]
 */
export function createArchiveAdminHandlers(admin, options = {}) {
  if (!admin || typeof admin.listArchives !== 'function') {
    throw new TypeError('createArchiveAdminHandlers 需要 ArchiveAdmin 实例');
  }
  const wrap = async (fn) => {
    try {
      return await fn();
    } catch (error) {
      return { status: statusForError(error), body: errorBody(error) };
    }
  };
  const resultResponse = (result, okStatus = 200) => ({
    status: result?.ok === true ? okStatus : statusForFailure(result),
    body: result,
  });
  const sealedImmutable = (id) => ({
    status: 403,
    body: {
      ok: false,
      archiveId: typeof id === 'string' ? id : null,
      code: 'ARCHIVE_SEALED_IMMUTABLE',
      retryable: false,
      error: {
        code: 'ARCHIVE_SEALED_IMMUTABLE',
        message: '档案从建立那一刻起封存，不可再编辑。她依靠状态连续性活着；想改变，请让她在对话里自己接受和成长，或另建一个新档案。',
      },
      message: '档案从建立那一刻起封存，不可再编辑。她依靠状态连续性活着；想改变，请让她在对话里自己接受和成长，或另建一个新档案。',
    },
  });
  return {
    async list() {
      return wrap(async () => ({ status: 200, body: { ok: true, archives: await admin.listArchives() } }));
    },
    async create(body) {
      return wrap(async () => resultResponse(await admin.createArchive(body ?? {}), 201));
    },
    async human(body) {
      return wrap(async () => resultResponse(await admin.createHumanArchive(body ?? {}), 201));
    },
    async migration() {
      return wrap(async () => resultResponse(await admin.createMigrationArchive(), 201));
    },
    async migrationGuide() {
      return wrap(async () => ({ status: 200, body: { ok: true, guide: admin.migrationGuide() } }));
    },
    async get(id) {
      return wrap(async () => ({ status: 200, body: { ok: true, archive: await admin.getArchive(id) } }));
    },
    async view(id) {
      return wrap(async () => ({ status: 200, body: { ok: true, view: await admin.getArchiveView(id) } }));
    },
    async state(id) {
      return wrap(async () => {
        if (typeof admin.getArchiveState !== 'function') {
          return { status: 501, body: { ok: false, code: 'STATE_VIEW_UNSUPPORTED', message: '当前档案管理未提供只读状态投影', retryable: false } };
        }
        return { status: 200, body: { ok: true, stateView: await admin.getArchiveState(id) } };
      });
    },
    async worldSleep(id, body) {
      return wrap(async () => {
        if (typeof admin.recordWorldSleepEvent !== 'function') {
          return { status: 501, body: { ok: false, code: 'WORLD_SLEEP_UNSUPPORTED', message: '当前档案管理未提供世界侧睡眠事件入口', retryable: false } };
        }
        return { status: 200, body: { ok: true, world: await admin.recordWorldSleepEvent(id, body ?? {}) } };
      });
    },
    async worldWake(id, body) {
      return wrap(async () => {
        if (typeof admin.recordWorldWakeEvent !== 'function') {
          return { status: 501, body: { ok: false, code: 'WORLD_WAKE_UNSUPPORTED', message: '当前档案管理未提供世界侧醒来事件入口', retryable: false } };
        }
        return { status: 200, body: { ok: true, world: await admin.recordWorldWakeEvent(id, body ?? {}) } };
      });
    },
    async idleGlobal() {
      return wrap(async () => {
        if (typeof admin.getIdleGlobalStatus !== 'function') {
          return { status: 501, body: { ok: false, code: 'IDLE_GLOBAL_UNSUPPORTED', message: '当前档案管理未提供全局空闲状态只读视图', retryable: false } };
        }
        return { status: 200, body: { ok: true, global: await admin.getIdleGlobalStatus() } };
      });
    },
    async idle(id) {
      return wrap(async () => {
        if (typeof admin.getIdleStatus !== 'function') {
          return { status: 501, body: { ok: false, code: 'IDLE_STATUS_UNSUPPORTED', message: '当前档案管理未提供空闲状态只读视图', retryable: false } };
        }
        return { status: 200, body: { ok: true, idle: await admin.getIdleStatus(id) } };
      });
    },
    async idleConsent(id, body) {
      return wrap(async () => {
        if (typeof admin.decideIdleConsent !== 'function') {
          return { status: 501, body: { ok: false, code: 'IDLE_CONSENT_UNSUPPORTED', message: '当前档案管理未提供用户同意入口', retryable: false } };
        }
        return { status: 200, body: await admin.decideIdleConsent(id, body ?? {}) };
      });
    },
    async idleOutboxAck(id, body) {
      return wrap(async () => {
        if (typeof admin.ackIdleOutbox !== 'function') {
          return { status: 501, body: { ok: false, code: 'IDLE_OUTBOX_ACK_UNSUPPORTED', message: '当前档案管理未提供 outbox 已读入口', retryable: false } };
        }
        return { status: 200, body: await admin.ackIdleOutbox(id, body ?? {}) };
      });
    },
    async editable(id) {
      return wrap(async () => ({ status: 200, body: { ok: true, editable: await admin.getEditable(id) } }));
    },
    // 用户面禁止编辑：这些路由一律以封存不可改拒绝（内部旧草稿事务代码仅留作历史，不再对外暴露）。
    async step(id, stepName, body) {
      return wrap(async () => resultResponse(await admin.step(id, stepName, body ?? {})));
    },
    async confirm(id, body) {
      return wrap(async () => resultResponse(await admin.confirm(id, body ?? {})));
    },
    async applyEdit(id, body) {
      return sealedImmutable(id);
    },
    async beginEdit(id, body) {
      return sealedImmutable(id);
    },
    async stepEdit(id, body) {
      return sealedImmutable(id);
    },
    async commitEdit(id, body) {
      return sealedImmutable(id);
    },
    async cancelEdit(id, body) {
      return wrap(async () => resultResponse(await admin.cancelEdit(id, body ?? {})));
    },
    async delete(id, body) {
      return wrap(async () => resultResponse(await admin.deleteArchive(id, body ?? {})));
    },
    async trash() {
      return wrap(async () => ({ status: 200, body: { ok: true, items: await admin.listTrash() } }));
    },
    async workspace() {
      return wrap(async () => resultResponse(await admin.getWorkspaceSettings()));
    },
    async updateWorkspace(body) {
      return wrap(async () => resultResponse(await admin.updateWorkspaceSettings(body ?? {})));
    },
    async diagnostics() {
      return wrap(async () => {
        const provider = typeof options.diagnostics === 'function' ? options.diagnostics : null;
        if (provider === null) return { status: 200, body: { ok: true, sessions: [] } };
        const value = await provider();
        const sessions = Array.isArray(value)
          ? value
          : (value !== null && typeof value === 'object' && Array.isArray(value.sessions) ? value.sessions : []);
        return { status: 200, body: { ok: true, sessions } };
      });
    },
    async background() {
      return wrap(async () => {
        const provider = typeof options.background === 'function' ? options.background : null;
        if (provider === null) return { status: 200, body: { ok: true, configured: false, archives: [] } };
        const value = await provider();
        if (value === null || typeof value !== 'object') {
          return { status: 200, body: { ok: true, configured: false, archives: [] } };
        }
        return { status: 200, body: { ok: true, ...value } };
      });
    },
  };
}

/**
 * 纯函数请求分发：按 ARCHIVE_ADMIN_ROUTES 路由表匹配并调用 handler。
 * 不读取全局请求对象、不写响应流；由宿主 webServer 适配层（待接线）把结果写回即可。
 * @param {ReturnType<typeof createArchiveAdminHandlers>} handlers
 * @param {{ method?: string, path?: string, body?: unknown }} request
 */
export async function dispatchArchiveAdminRequest(handlers, request = {}) {
  const method = typeof request.method === 'string' ? request.method.toUpperCase() : 'GET';
  const rawPath = typeof request.path === 'string' && request.path.startsWith('/') ? request.path : '/';
  const path = rawPath.split('?')[0];
  const body = request.body === undefined ? null : request.body;

  const table = [
    { method: 'GET', re: /^\/xinyun\/archives\/?$/u, run: () => handlers.list() },
    { method: 'POST', re: /^\/xinyun\/archives\/?$/u, run: () => handlers.create(body) },
    { method: 'POST', re: /^\/xinyun\/archives\/human\/?$/u, run: () => handlers.human(body) },
    { method: 'POST', re: /^\/xinyun\/archives\/migration\/?$/u, run: () => handlers.migration() },
    { method: 'GET', re: /^\/xinyun\/migration-guide\/?$/u, run: () => handlers.migrationGuide() },
    { method: 'GET', re: /^\/xinyun\/archives\/([^/]+)\/?$/u, run: (m) => handlers.get(decodeSegment(m[1])) },
    { method: 'GET', re: /^\/xinyun\/archives\/([^/]+)\/view\/?$/u, run: (m) => handlers.view(decodeSegment(m[1])) },
    { method: 'GET', re: /^\/xinyun\/archives\/([^/]+)\/state\/?$/u, run: (m) => handlers.state(decodeSegment(m[1])) },
    { method: 'GET', re: /^\/xinyun\/idle\/global\/?$/u, run: () => handlers.idleGlobal() },
    { method: 'GET', re: /^\/xinyun\/archives\/([^/]+)\/idle\/?$/u, run: (m) => handlers.idle(decodeSegment(m[1])) },
    { method: 'POST', re: /^\/xinyun\/archives\/([^/]+)\/idle-consent\/?$/u, run: (m) => handlers.idleConsent(decodeSegment(m[1]), body ?? {}) },
    { method: 'POST', re: /^\/xinyun\/archives\/([^/]+)\/idle-outbox\/ack\/?$/u, run: (m) => handlers.idleOutboxAck(decodeSegment(m[1]), body ?? {}) },
    { method: 'POST', re: /^\/xinyun\/archives\/([^/]+)\/world-sleep\/?$/u, run: (m) => handlers.worldSleep(decodeSegment(m[1]), body ?? {}) },
    { method: 'POST', re: /^\/xinyun\/archives\/([^/]+)\/world-wake\/?$/u, run: (m) => handlers.worldWake(decodeSegment(m[1]), body ?? {}) },
    { method: 'DELETE', re: /^\/xinyun\/archives\/([^/]+)\/?$/u, run: (m) => handlers.delete(decodeSegment(m[1]), body ?? {}) },
    { method: 'GET', re: /^\/xinyun\/archives\/([^/]+)\/editable\/?$/u, run: (m) => handlers.editable(decodeSegment(m[1])) },
    { method: 'POST', re: /^\/xinyun\/archives\/([^/]+)\/edit\/begin\/?$/u, run: (m) => handlers.beginEdit(decodeSegment(m[1]), body ?? {}) },
    { method: 'POST', re: /^\/xinyun\/archives\/([^/]+)\/edit\/step\/?$/u, run: (m) => handlers.stepEdit(decodeSegment(m[1]), body ?? {}) },
    { method: 'POST', re: /^\/xinyun\/archives\/([^/]+)\/edit\/commit\/?$/u, run: (m) => handlers.commitEdit(decodeSegment(m[1]), body ?? {}) },
    { method: 'POST', re: /^\/xinyun\/archives\/([^/]+)\/edit\/cancel\/?$/u, run: (m) => handlers.cancelEdit(decodeSegment(m[1]), body ?? {}) },
    { method: 'POST', re: /^\/xinyun\/archives\/([^/]+)\/edit\/?$/u, run: (m) => handlers.applyEdit(decodeSegment(m[1]), body ?? {}) },
    { method: 'POST', re: /^\/xinyun\/archives\/([^/]+)\/confirm\/?$/u, run: (m) => handlers.confirm(decodeSegment(m[1]), body ?? {}) },
    { method: 'POST', re: /^\/xinyun\/archives\/([^/]+)\/steps\/([^/]+)\/?$/u, run: (m) => {
      const id = decodeSegment(m[1]);
      const stepName = decodeSegment(m[2]);
      if (id === null || stepName === null) return Promise.resolve({ status: 400, body: { ok: false, code: 'INVALID_INPUT', message: 'URL 参数解码失败', retryable: false } });
      return handlers.step(id, stepName, body ?? {});
    } },
    { method: 'GET', re: /^\/xinyun\/diagnostics\/?$/u, run: () => handlers.diagnostics() },
    { method: 'GET', re: /^\/xinyun\/background\/?$/u, run: () => handlers.background() },
    { method: 'GET', re: /^\/xinyun\/trash\/?$/u, run: () => handlers.trash() },
    { method: 'GET', re: /^\/xinyun\/workspace\/?$/u, run: () => handlers.workspace() },
    { method: 'POST', re: /^\/xinyun\/workspace\/?$/u, run: () => handlers.updateWorkspace(body ?? {}) },
  ];

  let methodMismatch = false;
  for (const route of table) {
    const match = route.re.exec(path);
    if (match === null) continue;
    if (route.method !== method) {
      methodMismatch = true;
      continue;
    }
    return route.run(match);
  }
  if (methodMismatch) {
    return { status: 405, body: { ok: false, code: 'METHOD_NOT_ALLOWED', message: `${method} ${path} 方法不允许`, retryable: false } };
  }
  return { status: 404, body: { ok: false, code: 'ROUTE_NOT_FOUND', message: `未知路由：${method} ${path}`, retryable: false } };
}

export function createArchiveAdminHttp(admin, options = {}) {
  const handlers = createArchiveAdminHandlers(admin, options);
  return {
    handlers,
    routes: ARCHIVE_ADMIN_ROUTES,
    dispatch: (request) => dispatchArchiveAdminRequest(handlers, request),
  };
}

export const ARCHIVE_ADMIN_ROUTE_PREFIX = '/xinyun/admin';
export const ARCHIVE_ADMIN_MAX_BODY_BYTES = 1024 * 1024;

/**
 * 把 /xinyun/admin/<rest> 映射成纯函数 dispatch 使用的 /xinyun/<rest>；不在前缀下返回 null。
 * @param {string} rawUrl 请求 URL（可带 query）
 * @param {string} [prefix]
 */
export function toArchiveAdminPath(rawUrl, prefix = ARCHIVE_ADMIN_ROUTE_PREFIX) {
  const raw = typeof rawUrl === 'string' && rawUrl !== '' ? rawUrl : '/';
  const pathname = raw.split('?')[0];
  const base = typeof prefix === 'string' && prefix !== '' ? prefix.replace(/\/+$/u, '') : ARCHIVE_ADMIN_ROUTE_PREFIX;
  if (pathname === base || pathname === `${base}/`) return '/xinyun';
  if (!pathname.startsWith(`${base}/`)) return null;
  const rest = pathname.slice(base.length);
  return `/xinyun${rest}`;
}

async function readRequestJson(req, maxBodyBytes) {
  if (req === null || typeof req !== 'object' || req[Symbol.asyncIterator] === undefined) {
    return { ok: true, value: undefined };
  }
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > maxBodyBytes) {
        try { req.resume?.(); } catch { /* 排空失败不影响 413 响应 */ }
        return {
          ok: false,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          message: `请求体超过上限 ${maxBodyBytes} 字节`,
        };
      }
      chunks.push(buf);
    }
  } catch (error) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      message: `读取请求体失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (size === 0) return { ok: true, value: undefined };
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (text === '') return { ok: true, value: undefined };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, code: 'INVALID_INPUT', message: '请求体不是合法 JSON' };
  }
}

function writeJsonResponse(res, status, body) {
  if (res === null || typeof res !== 'object') return;
  if (res.writableEnded === true || res.destroyed === true) return;
  const payload = JSON.stringify(body ?? { ok: false, code: 'ARCHIVE_ADMIN_FAILED', message: '空响应', retryable: false });
  try {
    if (typeof res.writeHead === 'function') {
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': Buffer.byteLength(payload),
        'cache-control': 'no-store',
      });
    } else if (typeof res.setHeader === 'function') {
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.setHeader('cache-control', 'no-store');
      if (typeof res.writeHead === 'function') res.writeHead(status);
    }
    if (typeof res.end === 'function') res.end(payload);
  } catch { /* 响应已关闭等场景不抛出 */ }
}

/**
 * 创建可交给 ctx.webServer.register({ kind:'prefix', path:'/xinyun/admin', handler }) 的 HTTP handler。
 * @param {import('./archive-admin.js').ArchiveAdmin} admin
 * @param {{ prefix?: string, maxBodyBytes?: number }} [options]
 */
export function createArchiveAdminRouteHandler(admin, options = {}) {
  const http = createArchiveAdminHttp(admin, options);
  const prefix = typeof options.prefix === 'string' && options.prefix.trim() !== ''
    ? options.prefix.trim()
    : ARCHIVE_ADMIN_ROUTE_PREFIX;
  const maxBodyBytes = Number.isFinite(options.maxBodyBytes) && options.maxBodyBytes > 0
    ? Math.floor(options.maxBodyBytes)
    : ARCHIVE_ADMIN_MAX_BODY_BYTES;
  const handler = async (req, res) => {
    try {
      const method = typeof req?.method === 'string' ? req.method.toUpperCase() : 'GET';
      const path = toArchiveAdminPath(typeof req?.url === 'string' ? req.url : '/', prefix);
      if (path === null) {
        writeJsonResponse(res, 404, {
          ok: false,
          code: 'ROUTE_NOT_FOUND',
          message: `未知路由：${method} ${typeof req?.url === 'string' ? req.url : '/'}`,
          retryable: false,
        });
        return;
      }
      let body;
      if (method !== 'GET' && method !== 'HEAD') {
        const parsed = await readRequestJson(req, maxBodyBytes);
        if (!parsed.ok) {
          writeJsonResponse(res, parsed.status, {
            ok: false,
            code: parsed.code,
            message: parsed.message,
            retryable: false,
          });
          return;
        }
        body = parsed.value;
      }
      const result = await http.dispatch({ method, path, body });
      writeJsonResponse(res, result.status, result.body);
    } catch (error) {
      writeJsonResponse(res, 500, {
        ok: false,
        code: typeof error?.code === 'string' ? error.code : 'ARCHIVE_ADMIN_HANDLER_FAILED',
        message: error instanceof Error ? error.message : String(error),
        retryable: false,
      });
    }
  };
  return handler;
}
