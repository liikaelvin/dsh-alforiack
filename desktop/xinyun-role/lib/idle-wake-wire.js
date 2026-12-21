/**
 * lib/idle-wake-wire.js —— 唯一脉冲 onIdleWake 默认接线（调用决策层 + 安全交付）
 *
 * 口径（2026-12-19）：
 *  - `createIdleWakeHandler({ctx, dataDir, llmConfig, deliverMessage, writeDiary, executeTool})`
 *    返回 BackgroundService.onIdleWake 默认回调：把唯一脉冲 payload（archiveId/runtimeDir/now/
 *    sensation/changes/candidates）交给 `lib/idle-wake.js:runIdleWake`，dataDir 用插件 dataDir，
 *    模型走 `runIdleWake` 内部的 `createDshLlmPort(ctx)`；任何错误只回结构化作 gap，**绝不抛出**
 *    打断脉冲/调度。
 *  - 交付（message / ask-consent）：
 *      · DSH 会话没有公开、安全、可重建的「助手消息入库/上屏」API：`sessionController.prompt`
 *        固定写入 `source.kind:'user'` 的用户消息；Agent.followup/steer/inject 同样是用户消息且
 *        会触发/影响模型回合；session 内 `assistant/message` 由 agent-loop 在 turn/step 内独占写入；
 *        回合外 append surface 事件会破坏会话（此前已发生 system/message 损坏）。插件记录
 *        (plugin record) 永不进入模型可见 surface 或对话 UI；action cards 依附回合内工具调用。
 *        因此**绝不**写 DSH 会话；默认 deliverMessage 写 `<runtimeDir>/xinyun/idle-outbox.json`
 *        （schema/version、entries[{kind,messages,tool,at,status:'pending'|'read'}]；原子写；
 *        坏文件 fail-visible 不覆盖；不是第二记忆），并返回 ok:false + gap 说明 UI 未接。
 *      · 注入 deliverMessage 回调可覆盖（测试/后续 UI 消费端接线）。
 *  - 日记：默认 writeDiary 复用既有 `lib/diary-store.js:writeDiaryEntry`（不新建入口），失败转 gap。
 *  - 工具（主路径 nativeToolAuth=true，有活跃 DSH 会话时）：runIdleWake 跳过自建 idle-consent 硬门，
 *    经默认 executeTool 调 `loopBridge.sayIdleTool(archiveId,{tool,args,reason})` 以 Agent.followup 注入
 *    「使用该能力」上下文，由 DSH 自己按原生权限（一次性授权/之后仅提示）处理；不直接 tools.execute；
 *    sayIdleTool 失败只回结构化 gap（绝不回落 ctx.tools.execute）。旧路径（nativeToolAuth=false）：仍走
 *    idle-consent 同意门 + 默认 executeTool 经公开 `ctx.get('tools').execute(...)`（不传 log，仅活跃绑定
 *    agent 作 scope），仅供无 native 覆盖/离线兜底，不与主路径混用。
 *  - 不新增定时器/状态机/第二记忆；不写真实档案/profile；同意请求仍只由既有 idle-consent 落 pending，
 *    本批不实现用户对话批准路由。
 * @param {{ctx?: unknown, dataDir?: string, llmConfig?: object, llm?: object|Function,
 *          signal?: AbortSignal, io?: typeof NODE_IO,
 *          deliverMessage?: Function, writeDiary?: Function, executeTool?: Function,
 *          sayIdle?: Function, sayIdleTool?: Function, loopBridge?: object|Function,
 *          nativeToolAuth?: boolean}} [options]
 */
import { randomUUID } from 'node:crypto';

import { NODE_IO, readJsonFile, writeJsonAtomic } from '../../../app/dist/core/cache/atomic.js';
import { xinyunPaths } from './archive-store.js';
import { writeDiaryEntry } from './diary-store.js';
import { XinyunError } from './errors.js';
import { readService } from './host-service.js';
import { sanitizeIdleText } from './idle-candidates.js';
import { runIdleWake } from './idle-wake.js';
import { readBinding } from './session-binding.js';

export const IDLE_OUTBOX_SCHEMA = 'xinyun-idle-outbox/v1';
export const IDLE_OUTBOX_VERSION = 1;
export const IDLE_OUTBOX_FILE = 'idle-outbox.json';
export const IDLE_OUTBOX_RELATIVE = `xinyun/${IDLE_OUTBOX_FILE}`;
export const IDLE_OUTBOX_KINDS = Object.freeze(['message', 'ask-consent', 'notice']);
export const IDLE_OUTBOX_STATUSES = Object.freeze(['pending', 'read']);

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

function sanitizeGapText(text, maxLength = 240) {
  return sanitizeIdleText(String(text ?? ''), maxLength) || '（空 gap）';
}

function gapOutcome(message) {
  return {
    ok: false,
    kind: 'gap',
    action: null,
    reflections: [],
    gaps: [sanitizeGapText(message)],
  };
}

/* ────────────────────────── outbox（仅待消费队列，不是第二记忆） ────────────────────────── */

export function idleOutboxPath(runtimeDir) {
  return xinyunPaths(runtimeDir).idleOutboxPath;
}

export function emptyIdleOutbox() {
  return { schema: IDLE_OUTBOX_SCHEMA, version: IDLE_OUTBOX_VERSION, entries: [] };
}

function validateEntry(raw, where) {
  if (!isRecord(raw)) throw new Error(`${where} 必须是对象`);
  if (!IDLE_OUTBOX_KINDS.includes(raw.kind)) {
    throw new Error(`${where}.kind 不支持：${String(raw.kind)}`);
  }
  if (!Array.isArray(raw.messages) || raw.messages.length === 0
    || raw.messages.some((item) => !isNonEmptyText(item))) {
    throw new Error(`${where}.messages 必须是非空字符串数组`);
  }
  if (!isFiniteNumber(raw.at)) throw new Error(`${where}.at 必须是有限 epoch 秒`);
  if (!IDLE_OUTBOX_STATUSES.includes(raw.status)) {
    throw new Error(`${where}.status 必须是 pending/read（收到 ${String(raw.status)}）`);
  }
  if (!(raw.tool === null || isNonEmptyText(raw.tool))) {
    throw new Error(`${where}.tool 必须是 null 或非空字符串`);
  }
  return {
    kind: raw.kind,
    messages: raw.messages.map((item) => item.trim()),
    tool: raw.tool === null ? null : raw.tool.trim(),
    at: raw.at,
    status: raw.status,
  };
}

/** 校验 outbox 文件形状；未知 schema/version、坏条目一律抛（fail-visible，不静默重置）。 */
export function validateIdleOutbox(raw) {
  if (!isRecord(raw)) throw new Error(`${IDLE_OUTBOX_FILE} 不是 JSON 对象`);
  if (raw.schema !== IDLE_OUTBOX_SCHEMA) {
    throw new Error(`${IDLE_OUTBOX_FILE} schema 不符（收到 ${String(raw.schema)}，期望 ${IDLE_OUTBOX_SCHEMA}）`);
  }
  if (raw.version !== IDLE_OUTBOX_VERSION) {
    throw new Error(`${IDLE_OUTBOX_FILE} version 不符（收到 ${String(raw.version)}，期望 ${String(IDLE_OUTBOX_VERSION)}）`);
  }
  if (!Array.isArray(raw.entries)) throw new Error(`${IDLE_OUTBOX_FILE} entries 必须是数组`);
  const entries = raw.entries.map((entry, index) => validateEntry(entry, `entries[${String(index)}]`));
  return { schema: IDLE_OUTBOX_SCHEMA, version: IDLE_OUTBOX_VERSION, entries };
}

/**
 * 追加一条 outbox 待消费条目（原子写；坏文件 fail-visible 不覆盖）。
 * @param {{runtimeDir: string, kind?: 'message'|'ask-consent'|'notice', messages: readonly string[], tool?: string|null,
 *          at: number, status?: 'pending'|'read', io?: typeof NODE_IO}} input
 */
export function appendIdleOutboxEntry(input = {}) {
  if (!isRecord(input)) {
    throw new XinyunError('INVALID_INPUT', '[idle-outbox] 入参必须是对象', { stage: 'idle-wake-wire' });
  }
  const runtimeDir = typeof input.runtimeDir === 'string' ? input.runtimeDir : '';
  const file = idleOutboxPath(runtimeDir);
  const io = input.io ?? NODE_IO;
  const entry = validateEntry({
    kind: input.kind ?? 'message',
    messages: input.messages,
    tool: input.tool === undefined ? null : input.tool,
    at: input.at,
    status: input.status ?? 'pending',
  }, 'entry');
  let existing;
  try {
    existing = readJsonFile(file, io);
  } catch (error) {
    throw new XinyunError(
      'FILE_CORRUPT',
      `[idle-outbox] ${IDLE_OUTBOX_FILE} 损坏或不是合法 JSON（不覆盖）：${sanitizeGapText(messageOf(error), 160)}`,
      { stage: 'idle-wake-wire' },
    );
  }
  let state;
  if (existing === null) {
    state = emptyIdleOutbox();
  } else {
    try {
      state = validateIdleOutbox(existing);
    } catch (error) {
      throw new XinyunError(
        'FILE_CORRUPT',
        `[idle-outbox] ${IDLE_OUTBOX_FILE} 形状不合法（不覆盖）：${sanitizeGapText(messageOf(error), 160)}`,
        { stage: 'idle-wake-wire' },
      );
    }
  }
  const next = { schema: IDLE_OUTBOX_SCHEMA, version: IDLE_OUTBOX_VERSION, entries: [...state.entries, entry] };
  try {
    writeJsonAtomic(file, next, io);
  } catch (error) {
    throw new XinyunError(
      'OUTBOX_WRITE_FAILED',
      `[idle-outbox] ${IDLE_OUTBOX_FILE} 原子写失败（原文件保持不变）：${sanitizeGapText(messageOf(error), 160)}`,
      { stage: 'idle-wake-wire' },
    );
  }
  return {
    ok: true,
    file: IDLE_OUTBOX_RELATIVE,
    entry,
    total: next.entries.length,
    pending: next.entries.filter((item) => item.status === 'pending').length,
  };
}

/**
 * 只读加载 outbox：缺文件 → status:'missing'；坏 JSON／坏形状 → status:'corrupt'（不覆盖、不抛）；
 * 成功 → status:'ok' + 校验后的 state。错误消息已脱敏（不含绝对路径／密钥样式）。
 * @param {{runtimeDir: string, io?: typeof NODE_IO}} input
 */
export function loadIdleOutbox(input = {}) {
  const runtimeDir = typeof input?.runtimeDir === 'string' ? input.runtimeDir : '';
  const io = input?.io ?? NODE_IO;
  const file = idleOutboxPath(runtimeDir);
  const corrupt = (message) => ({
    status: 'corrupt',
    exists: true,
    file: IDLE_OUTBOX_RELATIVE,
    state: null,
    error: {
      code: 'FILE_CORRUPT',
      message: sanitizeGapText(`${IDLE_OUTBOX_FILE} 损坏或形状不合法：${message}`, 200),
    },
  });
  let existing;
  try {
    existing = readJsonFile(file, io);
  } catch (error) {
    return corrupt(messageOf(error));
  }
  if (existing === null) {
    return { status: 'missing', exists: false, file: IDLE_OUTBOX_RELATIVE, state: emptyIdleOutbox(), error: null };
  }
  try {
    return { status: 'ok', exists: true, file: IDLE_OUTBOX_RELATIVE, state: validateIdleOutbox(existing), error: null };
  } catch (error) {
    return corrupt(messageOf(error));
  }
}

/**
 * 把指定 pending 条目标记为 read（只改 status，不改消息内容/不写第二存储/不新建文件）。
 * 选择方式（二选一）：
 *  - `indices`: 条目在 entries 数组中的下标（整数数组；必须都在范围内）；
 *  - `at`: 只标记 `at` 相同的 pending 条目（indices 缺省时使用）。
 * 坏 outbox 文件 fail-visible 抛 `FILE_CORRUPT`、不覆盖；缺文件返回 `status:'missing'` 不创建文件。
 * @param {{runtimeDir: string, io?: typeof NODE_IO, at?: number, indices?: number[]}} input
 */
export function ackIdleOutboxEntries(input = {}) {
  if (!isRecord(input)) {
    throw new XinyunError('INVALID_INPUT', '[idle-outbox] ack 入参必须是对象', { stage: 'idle-wake-wire' });
  }
  const file = idleOutboxPath(typeof input.runtimeDir === 'string' ? input.runtimeDir : '');
  const io = input.io ?? NODE_IO;
  const hasIndices = input.indices !== undefined;
  const hasAt = input.at !== undefined;
  if (!hasIndices && !hasAt) {
    throw new XinyunError('INVALID_INPUT', '[idle-outbox] ack 需要 at 或 indices', { stage: 'idle-wake-wire' });
  }
  if (hasAt && !isFiniteNumber(input.at)) {
    throw new XinyunError('INVALID_INPUT', '[idle-outbox] ack.at 必须是有限 epoch 秒', { stage: 'idle-wake-wire' });
  }
  let indices = null;
  if (hasIndices) {
    if (!Array.isArray(input.indices) || input.indices.length === 0) {
      throw new XinyunError('INVALID_INPUT', '[idle-outbox] ack.indices 必须是非空整数数组', { stage: 'idle-wake-wire' });
    }
    indices = [];
    for (const item of input.indices) {
      if (!Number.isInteger(item) || item < 0) {
        throw new XinyunError('INVALID_INPUT', '[idle-outbox] ack.indices 每项必须是非负整数', { stage: 'idle-wake-wire' });
      }
      if (!indices.includes(item)) indices.push(item);
    }
  }
  let existing;
  try {
    existing = readJsonFile(file, io);
  } catch (error) {
    throw new XinyunError('FILE_CORRUPT', `[idle-outbox] ${IDLE_OUTBOX_FILE} 损坏或不是合法 JSON（不覆盖）：${sanitizeGapText(messageOf(error), 160)}`, {
      stage: 'idle-wake-wire',
    });
  }
  if (existing === null) {
    return { ok: true, status: 'missing', acked: 0, total: 0, pending: 0 };
  }
  let state;
  try {
    state = validateIdleOutbox(existing);
  } catch (error) {
    throw new XinyunError('FILE_CORRUPT', `[idle-outbox] ${IDLE_OUTBOX_FILE} 形状不合法（不覆盖）：${sanitizeGapText(messageOf(error), 160)}`, {
      stage: 'idle-wake-wire',
    });
  }
  const entriesCount = state.entries.length;
  if (indices !== null) {
    for (const index of indices) {
      if (index >= entriesCount) {
        throw new XinyunError('INVALID_INPUT', `[idle-outbox] ack.indices 越界：下标 ${String(index)}（共 ${String(entriesCount)} 条）`, { stage: 'idle-wake-wire' });
      }
    }
  }
  const selected = new Set();
  for (let index = 0; index < entriesCount; index += 1) {
    const entry = state.entries[index];
    if (entry.status !== 'pending') continue;
    const match = indices !== null ? indices.includes(index) : entry.at === input.at;
    if (match) selected.add(index);
  }
  const pendingCount = (list) => list.filter((item) => item.status === 'pending').length;
  if (selected.size === 0) {
    return {
      ok: true,
      status: 'unchanged',
      acked: 0,
      total: entriesCount,
      pending: pendingCount(state.entries),
    };
  }
  // 只改 status：消息原文/工具/时刻按原文件保留，不重排、不追加、不写第二存储。
  const rawEntries = Array.isArray(existing.entries) ? existing.entries : [];
  const nextEntries = rawEntries.map((rawEntry, index) => ({
    kind: rawEntry.kind,
    messages: [...rawEntry.messages],
    tool: rawEntry.tool,
    at: rawEntry.at,
    status: selected.has(index) ? 'read' : rawEntry.status,
  }));
  const next = { schema: IDLE_OUTBOX_SCHEMA, version: IDLE_OUTBOX_VERSION, entries: nextEntries };
  try {
    validateIdleOutbox(next);
  } catch (error) {
    throw new XinyunError('FILE_CORRUPT', `[idle-outbox] ack 结果形状不合法（不覆盖）：${sanitizeGapText(messageOf(error), 160)}`, {
      stage: 'idle-wake-wire',
    });
  }
  try {
    writeJsonAtomic(file, next, io);
  } catch (error) {
    throw new XinyunError('OUTBOX_WRITE_FAILED', `[idle-outbox] ${IDLE_OUTBOX_FILE} 原子写失败（原文件保持不变）：${sanitizeGapText(messageOf(error), 160)}`, {
      stage: 'idle-wake-wire',
    });
  }
  return {
    ok: true,
    status: 'acknowledged',
    acked: selected.size,
    total: entriesCount,
    pending: pendingCount(nextEntries),
  };
}

/**
 * 默认 deliverMessage：写 outbox（pending）并显式返回未交付 gap（UI 未接）。
 * 返回 `{ok:false, gap, queued}` 让 runIdleWake 以 gap 记可见诊断，而不是假装已送达。
 */
export function queueIdleOutboxDelivery(input = {}) {
  const messages = Array.isArray(input.messages) ? input.messages : [];
  const tool = isRecord(input) && isNonEmptyText(input.tool) ? input.tool.trim() : null;
  const kind = input.kind === 'ask-consent' ? 'ask-consent' : 'message';
  try {
    const appended = appendIdleOutboxEntry({
      runtimeDir: input.runtimeDir,
      kind,
      messages,
      tool,
      at: input.at,
      status: 'pending',
      ...(isRecord(input) && input.io !== undefined ? { io: input.io } : {}),
    });
    return {
      ok: false,
      queued: true,
      via: 'outbox',
      file: appended.file,
      status: 'pending',
      gap: `UI 未接：DSH 会话无安全助手消息写入 API，消息已写入 ${IDLE_OUTBOX_RELATIVE}（pending，待后续 UI 消费）`,
    };
  } catch (error) {
    return {
      ok: false,
      queued: false,
      gap: `UI 未接且写入 ${IDLE_OUTBOX_RELATIVE} 失败：${sanitizeGapText(messageOf(error), 180)}`,
    };
  }
}

/* ────────────────────────── 默认回调：日记 / 工具 ────────────────────────── */

function defaultWriteDiary(payload) {
  return ({ diary }) => {
    if (!isRecord(payload)) return { ok: false, gap: '空闲唤醒 payload 无效：日记不写' };
    try {
      const written = writeDiaryEntry({
        runtimeDir: payload.runtimeDir,
        text: diary,
        at: payload.now,
      });
      if (written.ok !== true) {
        return { ok: false, gap: written.reason ?? '写日记失败' };
      }
      return {
        ok: true,
        ...(written.date === undefined ? {} : { date: written.date }),
        ...(written.relFile === undefined ? {} : { relFile: written.relFile }),
      };
    } catch (error) {
      return { ok: false, gap: `写日记异常：${sanitizeGapText(messageOf(error), 180)}` };
    }
  };
}

function contentTextOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => {
      if (typeof block === 'string') return block;
      if (isRecord(block) && block.type === 'text' && typeof block.text === 'string') return block.text;
      return '';
    })
    .join('');
}

function resolveBoundAgent(ctx, runtimeDir, archiveId) {
  let binding;
  try {
    binding = readBinding({ runtimeDirOf: () => runtimeDir }, archiveId);
  } catch (error) {
    return { ok: false, gap: `读取会话绑定失败：${sanitizeGapText(messageOf(error), 160)}` };
  }
  const sessionId = isRecord(binding) && isNonEmptyText(binding.activeSessionId)
    ? binding.activeSessionId.trim()
    : '';
  if (sessionId === '') {
    return { ok: false, gap: '档案当前没有活跃绑定会话：已授权工具不执行' };
  }
  const agents = readService(ctx, 'agents');
  if (agents === null || agents === undefined || typeof agents.get !== 'function') {
    return { ok: false, gap: '宿主 agents.get 不可用：已授权工具不执行' };
  }
  let agent;
  try {
    agent = agents.get(sessionId);
  } catch (error) {
    return { ok: false, gap: `读取活跃 agent 失败：${sanitizeGapText(messageOf(error), 160)}` };
  }
  if (!isRecord(agent) && (typeof agent !== 'object' || agent === null)) {
    return { ok: false, gap: '绑定会话当前无活跃 agent：已授权工具不执行' };
  }
  if (!isRecord(agent.session) || agent.session.id !== sessionId) {
    return { ok: false, gap: '绑定会话当前无匹配的活跃 agent：已授权工具不执行' };
  }
  return { ok: true, agent, sessionId };
}

function defaultExecuteTool(ctx, payload, options) {
  return async ({ tool, args }) => {
    if (!isRecord(payload)) return { ok: false, gap: '空闲唤醒 payload 无效：已授权工具不执行' };
    const tools = readService(ctx, 'tools');
    if (tools === null || tools === undefined
      || (typeof tools !== 'object' && typeof tools !== 'function')
      || typeof tools.execute !== 'function') {
      return { ok: false, gap: '宿主 tools.execute 不可用：已授权工具不执行' };
    }
    const resolved = resolveBoundAgent(ctx, payload.runtimeDir, payload.archiveId);
    if (resolved.ok !== true) return { ok: false, gap: resolved.gap };
    let rawArgs;
    try {
      rawArgs = JSON.stringify(args ?? {});
    } catch (error) {
      return { ok: false, gap: `工具参数无法序列化：${sanitizeGapText(messageOf(error), 140)}` };
    }
    const stamp = isFiniteNumber(payload.now) ? Math.floor(payload.now) : 0;
    const callId = `idle-wake:${String(stamp)}:${randomUUID()}`;
    const signal = options.signal instanceof AbortSignal ? options.signal : new AbortController().signal;
    let outcome;
    try {
      // 不传 log：程序化调用不向 Session append tool/call 或 tool/result，不污染会话历史。
      outcome = await tools.execute({
        calls: [{ id: callId, name: tool, arguments: rawArgs }],
        signal,
        agent: resolved.agent,
      });
    } catch (error) {
      return { ok: false, gap: `tools.execute 调用失败：${sanitizeGapText(messageOf(error), 180)}` };
    }
    const results = isRecord(outcome) && Array.isArray(outcome.results) ? outcome.results : null;
    if (results === null || results.length === 0) {
      return { ok: false, gap: `tools.execute 未返回工具 ${tool} 的执行结果` };
    }
    const matched = results.find((item) => isRecord(item) && item.callId === callId) ?? results[0];
    const result = isRecord(matched) && isRecord(matched.result) ? matched.result : null;
    if (result === null) {
      return { ok: false, gap: `tools.execute 返回形状不完整：工具 ${tool} 未确认执行` };
    }
    if (result.isError === true) {
      const detail = contentTextOf(result.content)
        || (isRecord(result.error) && isNonEmptyText(result.error.message) ? result.error.message : '')
        || '工具返回错误';
      return { ok: false, gap: `工具 ${tool} 执行失败：${sanitizeGapText(detail, 180)}` };
    }
    return { ok: true, tool, callId };
  };
}

/* ────────────────────────── 默认 onIdleWake 处理器 ────────────────────────── */

/**
 * 构造 BackgroundService.onIdleWake 默认回调。
 * 默认 deliverMessage 优先经 `loopBridge.sayIdle(archiveId, messages)` 走 DSH 对话交付
 * （成功记录 via:'dsi-session'、不写 outbox）；无活跃会话/agent 正忙/失败 gap 时回落既有
 * outbox（不丢失、不阻断）。显式 `deliverMessage` 仍可覆盖；`loopBridge` 可为对象或取值函数
 * （index.js 在桥创建前装配 handler，故传 `() => loopBridge`）。
 * @param {{ctx?: unknown, dataDir?: string, llmConfig?: object, llm?: object|Function,
 *          signal?: AbortSignal, io?: typeof NODE_IO,
 *          deliverMessage?: Function, writeDiary?: Function, executeTool?: Function,
 *          sayIdle?: Function, loopBridge?: object|Function}} [options]
 * @returns {(payload: object) => Promise<object>} 永不抛出；异常一律转为结构化作 gap 结果。
 */
export function createIdleWakeHandler(options = {}) {
  const config = isRecord(options) ? options : {};
  const ctx = config.ctx ?? null;
  const dataDir = typeof config.dataDir === 'string' ? config.dataDir : '';
  const llmConfig = isRecord(config.llmConfig) ? { ...config.llmConfig } : {};
  const io = config.io ?? NODE_IO;
  const injectedDeliver = typeof config.deliverMessage === 'function' ? config.deliverMessage : null;
  const injectedDiary = typeof config.writeDiary === 'function' ? config.writeDiary : null;
  const injectedTool = typeof config.executeTool === 'function' ? config.executeTool : null;
  const injectedNotice = typeof config.deliverNotice === 'function' ? config.deliverNotice : null;
  const injectedSayIdle = typeof config.sayIdle === 'function' ? config.sayIdle : null;
  const injectedSayIdleTool = typeof config.sayIdleTool === 'function' ? config.sayIdleTool : null;
  const loopBridgeOption = config.loopBridge;
  const nativeToolAuth = config.nativeToolAuth === true;

  const resolveBridge = () => {
    try {
      return typeof loopBridgeOption === 'function' ? loopBridgeOption() : loopBridgeOption;
    } catch {
      return null;
    }
  };

  const resolveSayIdle = () => {
    if (injectedSayIdle !== null) return injectedSayIdle;
    const source = resolveBridge();
    if (source !== null && source !== undefined && typeof source.sayIdle === 'function') {
      return (archiveId, messages, sayOptions) => source.sayIdle(archiveId, messages, sayOptions);
    }
    return null;
  };

  const resolveSayIdleTool = () => {
    if (injectedSayIdleTool !== null) return injectedSayIdleTool;
    const source = resolveBridge();
    if (source !== null && source !== undefined && typeof source.sayIdleTool === 'function') {
      return (archiveId, input) => source.sayIdleTool(archiveId, input);
    }
    return null;
  };

  /**
   * 默认 native executeTool：只经 loopBridge.sayIdleTool 注入「使用该能力」上下文，由 DSH 原生权限管线处理；
   * sayIdleTool 失败/缺失时返回结构化 gap，绝不回落 ctx.tools.execute（不绕过 DSH 权限）。
   */
  const makeNativeExecuteTool = (archiveId) => async ({ tool, args, reason }) => {
    const sayIdleTool = resolveSayIdleTool();
    if (sayIdleTool === null) {
      return { ok: false, gap: 'LoopBridge 未启用或未提供 sayIdleTool：不直接调用 tools.execute（不绕过 DSH 权限）' };
    }
    let outcome;
    try {
      outcome = await sayIdleTool(archiveId, { tool, args, reason });
    } catch (error) {
      return { ok: false, gap: `sayIdleTool 异常：${sanitizeGapText(messageOf(error), 160)}` };
    }
    if (isRecord(outcome) && outcome.ok === true) {
      return {
        ok: true,
        tool,
        ...(isNonEmptyText(outcome.sessionId) ? { sessionId: outcome.sessionId.trim() } : {}),
        ...(outcome.queued === true ? { queued: true } : {}),
      };
    }
    const detail = isRecord(outcome) && isNonEmptyText(outcome.gap)
      ? sanitizeGapText(outcome.gap, 180)
      : '未返回 ok';
    return { ok: false, gap: `sayIdleTool 交付失败：${detail}（不直接调用 tools.execute，不绕过 DSH 权限）` };
  };

  return async function onIdleWake(payload) {
    try {
      if (!isRecord(payload)) return gapOutcome('空闲唤醒 payload 不是对象');
      const runtimeDir = typeof payload.runtimeDir === 'string' ? payload.runtimeDir : '';
      const archiveId = typeof payload.archiveId === 'string' ? payload.archiveId : '';
      const sayIdle = injectedDeliver === null ? resolveSayIdle() : null;
      const deliverMessage = injectedDeliver ?? (async (args) => {
        let dialogue = null;
        // ask-consent 不得走 DSH 对话注入：那会让普通 Agent 回合先于用户同意去调用工具，
        // 绕过能力授权门（真实 lab 已观察到 ask-consent 文本触发 taskboard_list）。
        // 同意请求只进 outbox（用户可见）与能力 pending；message 仍可走真实对话。
        if (sayIdle !== null && archiveId.trim() !== '' && args.kind !== 'ask-consent') {
          try {
            dialogue = await sayIdle(
              archiveId.trim(),
              args.messages,
              args.kind === 'ask-consent'
                ? { kind: 'ask-consent', ...(isNonEmptyText(args.tool) ? { tool: args.tool } : {}) }
                : {},
            );
          } catch (error) {
            dialogue = { ok: false, gap: `sayIdle 异常：${sanitizeGapText(messageOf(error), 160)}` };
          }
        }
        if (isRecord(dialogue) && dialogue.ok === true) {
          return {
            ok: true,
            via: 'dsi-session',
            ...(isNonEmptyText(dialogue.sessionId) ? { sessionId: dialogue.sessionId.trim() } : {}),
            ...(dialogue.queued === true ? { queued: true } : {}),
          };
        }
        const queued = queueIdleOutboxDelivery({
          runtimeDir,
          messages: args.messages,
          tool: args.tool,
          kind: args.kind,
          at: payload.now,
          io,
        });
        if (sayIdle !== null && queued.ok === false && isNonEmptyText(queued.gap)) {
          const detail = isRecord(dialogue) && isNonEmptyText(dialogue.gap)
            ? sanitizeGapText(dialogue.gap, 160)
            : '对话状态未知';
          return { ...queued, gap: `${queued.gap}（对话未交付：${detail}）` };
        }
        return queued;
      });
      const writeDiary = injectedDiary ?? defaultWriteDiary(payload);
      // 能力授权后的自主使用：只发一条非阻塞系统提示（写既有 outbox，不写会话、不伪造消息）。
      const deliverNotice = injectedNotice ?? (async (notice) => {
        const label = isNonEmptyText(notice?.label) ? sanitizeIdleText(notice.label, 120) : '能力';
        const tool = isNonEmptyText(notice?.tool) ? sanitizeIdleText(notice.tool, 100) : '（工具）';
        const message = `她已经自主使用能力「${label}」——${tool}`;
        try {
          const appended = appendIdleOutboxEntry({
            runtimeDir,
            kind: 'notice',
            messages: [message],
            tool,
            at: payload.now,
            status: 'pending',
            io,
          });
          return { ok: true, queued: true, via: 'outbox', file: appended.file };
        } catch (error) {
          return { ok: false, gap: `系统提示写入 outbox 失败：${sanitizeGapText(messageOf(error), 180)}` };
        }
      });
      // 有活跃 loopBridge/sayIdleTool 时优先把能力使用交回真实 DSH Agent；
      // 是否先获得能力授权由 runIdleWake 的能力同意门负责，nativeToolAuth 不再绕过它。
      const sayIdleToolAvailable = resolveSayIdleTool() !== null;
      const executeTool = injectedTool ?? ((nativeToolAuth || sayIdleToolAvailable)
        ? makeNativeExecuteTool(archiveId)
        : defaultExecuteTool(ctx, payload, config));
      return await runIdleWake({
        archiveId: payload.archiveId,
        runtimeDir,
        dataDir,
        now: payload.now,
        sensation: payload.sensation,
        changes: payload.changes,
        candidates: payload.candidates,
        ctx,
        llmConfig,
        ...(config.llm === undefined ? {} : { llm: config.llm }),
        ...(config.signal instanceof AbortSignal ? { signal: config.signal } : {}),
        deliverMessage,
        writeDiary,
        executeTool,
        deliverNotice,
        nativeToolAuth,
      });
    } catch (error) {
      return gapOutcome(`空闲唤醒处理器失败：${messageOf(error)}`);
    }
  };
}

export default { createIdleWakeHandler };
