/**
 * lib/creed.js —— 〔memory-v2·整理后 creed 信念链接入〕薄适配（显式 runtimeDir/dataDir/at/ctx）
 *
 * 复用原软件已编译实现（不复制征兆/推荐/选举/升核心/成长算法，不建第二套信念库）：
 *  - `app/dist/adapters/ui-api-wired-turn-post.ts`：`readCreedPending(file)`（标记形状校验：缺文件 ⇒ null；
 *    坏 JSON/schema/字段 ⇒ 抛）；
 *  - `app/dist/adapters/creed-induction-wire.ts`：`runCreedInduction`（①征兆→②推荐→③选举→④计票→
 *    ⑤升核心→⑥成长→底色/15 轴重算→topic-store 落库）；
 *  - `app/dist/adapters/creed-induction-wire-types.ts`：`CreedInductionInput` 形状（now/askModel/pushes/
 *    pegIds/storeFile/configFile/omenFile/readingsFile/affectionBase/initAxes/axisValues）；
 *  - `app/dist/core/cache/atomic.ts:writeJsonAtomic`（原子写＋回读校验）；
 *  - `app/dist/core/snapshot.ts:readSnapshotRaw`、`core/init/init-params.ts:readInitParams`、
 *    `core/numeric/base-layer.ts:baseBlocksOf`（登记那一拍把随标记带走的输入快照出来，不重算 s5）。
 *
 * 落点（全部显式，不依赖 cwd）：
 *  - 待处理标记：`<runtimeDir>/state/creed-pending.json`（原 `creed-pending/1` 形状；**只是状态账本，
 *    不是第二真相**：信念本体只在 `<runtimeDir>/topic-store.json` 的 `core`/`creeds` 与成长字段里）；
 *  - 话题库：`<runtimeDir>/topic-store.json`（运行链自己读写的 `core`/`creeds`/成长；`runCreedInduction`
 *    经 `topic-store-file.writeTopicStore` 原子写）；
 *  - 读数：`<runtimeDir>/readings/creed-induction.jsonl`（原链逐步骤追加）；
 *  - 参数件：`<dataDir>/creed.json`、`<dataDir>/omen.json`、`<dataDir>/motifs.json`（提示词经
 *    `compiled-data-paths` 从显式 dataDir 锚定，不读 cwd）。
 *
 * 纪律：
 *  - 缺 runtimeDir/dataDir/at 一律抛；不读写 cwd 相对路径；
 *  - 标记坏形状 fail-visible：登记不覆盖旧标记（抛给调用方记 gap）、后台拍不猜不跑不覆盖；
 *  - 每拍最多跑 1 个 pending 桩；同档案（按标记文件路径）串行、同拍幂等；
 *  - 模型口：`createDshLlmPort(ctx).speech` 一次性调用（每桩 ≤3 次，沿用原成本闸）；无 ctx/模型不可用
 *    不调用、不伪造，按原规则 pending→done 并把 gap 写明（不静默丢、不自动重跑）；
 *  - 成/败都把该桩从 pending 挪进 done（失败原文进 gap；原规则：不自动重跑同一桩）；
 *  - 写回边界：按原成长链，`affectionWrite`/`axesWrite` 分别经原 `writeBaseBack`/`writeAxesBack`
 *    写回 snapshot.initParams.affectionBase / axisValues（唯一写口；15 轴初始值/身份/封存档案不改）；
 *    缺 initParams/写失败不冒写、gap 可见、不阻断 topic-store 落库与 pending→done；封存档案
 *    （identity/dead-archive/persona-blocks/cognition/聊天/轮档）一律不碰；不写 `beliefs.json`
 *    （belief round 的独立落点，不与 creed core/creeds 混成第二真相）。
 */
import './compiled-data-paths.js';

import { join } from 'node:path';

import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import { ensureCompiledDataPaths } from './compiled-data-paths.js';
import { createDshLlmPort, DEFAULT_TIMEOUT_MS } from './dsh-llm-port.js';

export const CREED_ADAPTER_SCHEMA = 'xinyun-creed/v1';
export const CREED_PENDING_SCHEMA = 'creed-pending/1';
export const CREED_PENDING_FILE_NAME = 'creed-pending.json';
/** 一个桩最多几次模型调用（与原 `ui-api-creed-post.ts:CREED_POST_MODEL_CALLS_PER_PEG` 同一成本闸）。 */
export const CREED_POST_MODEL_CALLS_PER_PEG = 3;


const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

const compiled = {
  pending: () => loadSync('../../../app/dist/adapters/ui-api-wired-turn-post.js'),
  induction: () => loadSync('../../../app/dist/adapters/creed-induction-wire.js'),
  atomic: () => loadSync('../../../app/dist/core/cache/atomic.js'),
  snapshot: () => loadSync('../../../app/dist/core/snapshot.js'),
  initParams: () => loadSync('../../../app/dist/core/init/init-params.js'),
  baseLayer: () => loadSync('../../../app/dist/core/numeric/base-layer.js'),
  baseWriteback: () => loadSync('../../../app/dist/adapters/base-writeback.js'),
  axisWriteback: () => loadSync('../../../app/dist/adapters/axis-writeback.js'),
};

function requireText(value, where) {
  if (!isNonEmptyText(value)) {
    throw new XinyunError('INVALID_INPUT', `creed 需要显式 ${where}（不允许依赖 cwd）`, {
      stage: 'creed', retryable: false, detail: { [where]: value },
    });
  }
  return value.trim();
}

function requireAt(value) {
  if (!isFiniteNumber(value)) {
    throw new XinyunError('INVALID_INPUT', 'creed 需要显式 at（epoch 秒，有限数）', {
      stage: 'creed', retryable: false, detail: { at: value },
    });
  }
  return value;
}

/** 显式路径集合（不读 cwd）。 */
export function creedPaths(runtimeDir, dataDir) {
  const root = requireText(runtimeDir, 'runtimeDir');
  const data = requireText(dataDir, 'dataDir');
  return Object.freeze({
    runtimeDir: root,
    dataDir: data,
    pendingFile: join(root, 'state', CREED_PENDING_FILE_NAME),
    topicStoreFile: join(root, 'topic-store.json'),
    snapshotPath: join(root, 'snapshot.json'),
    readingsFile: join(root, 'readings', 'creed-induction.jsonl'),
    configFile: join(data, 'creed.json'),
    omenFile: join(data, 'omen.json'),
  });
}

/**
 * 读待处理标记（复用 compiled `readCreedPending(file)`：缺文件 ⇒ null；坏形状 ⇒ 抛）。
 */
export function readCreedPending(input = {}) {
  const paths = creedPaths(input.runtimeDir, input.dataDir);
  return compiled.pending().readCreedPending(paths.pendingFile);
}

/**
 * 登记待处理桩（原 `registerCreedPending` 形状，显式落 `state/creed-pending.json`）：
 *  - 上一拍还没跑的项原样保留；本次登记到的桩覆盖同名旧项（用这一拍最新的
 *    `pushes`/`initParams`/`baseBefore`）；`pegs` 累计去重保序；`done` 原样保留；`gap` 原样保留；
 *  - 本次没动到桩 ⇒ 不写标记；坏标记（`readCreedPending` 抛）⇒ 不覆盖、抛给调用方。
 *
 * @param {{runtimeDir:string, dataDir:string, at:number, pegs:readonly string[],
 *   plan:{budgetSeconds:number, pushes?:object|null, initParams?:object|null, baseBefore?:object|null},
 *   log?:(line:string)=>void}} input  at＝epoch 秒（标记里按原形状落 epoch 毫秒）
 */
export function registerCreedPending(input = {}) {
  const paths = creedPaths(input.runtimeDir, input.dataDir);
  const atSeconds = requireAt(input.at);
  const atMs = Math.floor(atSeconds * 1000);
  const log = typeof input.log === 'function' ? input.log : () => {};
  if (!Array.isArray(input.pegs)) {
    throw new XinyunError('INVALID_INPUT', 'creed 登记需要显式 pegs 数组', { stage: 'creed', retryable: false });
  }
  for (const peg of input.pegs) {
    if (!isNonEmptyText(peg)) {
      throw new XinyunError('INVALID_INPUT', `creed 登记 pegs 只能是非空字符串：${JSON.stringify(peg)}`, { stage: 'creed', retryable: false });
    }
  }
  const fresh = [...new Set(input.pegs.map((peg) => peg.trim()))];
  // 先读旧标记（坏形状在这里抛：不覆盖一份读不动的标记）。
  const previous = compiled.pending().readCreedPending(paths.pendingFile);
  if (fresh.length === 0) {
    log('[creed.post] 本次整理没有动到桩 ⇒ 不置标记（信念链这一轮没有待处理的桩）');
    return Object.freeze({
      pendingFile: paths.pendingFile,
      registered: Object.freeze([]),
      pending: previous === null ? 0 : previous.pending.length,
      chars: 0,
      written: false,
    });
  }
  const plan = input.plan;
  if (!isRecord(plan) || !isFiniteNumber(plan.budgetSeconds) || plan.budgetSeconds <= 0) {
    throw new XinyunError('INVALID_INPUT', 'creed 登记需要 plan.budgetSeconds（正有限数）', {
      stage: 'creed', retryable: false, detail: { budgetSeconds: isRecord(plan) ? plan.budgetSeconds : undefined },
    });
  }
  const normalizeField = (key) => {
    const value = plan[key];
    if (value === null || value === undefined) return null;
    if (!isRecord(value)) {
      throw new XinyunError('INVALID_INPUT', `creed 登记 plan.${key} 须为对象或 null`, { stage: 'creed', retryable: false });
    }
    return value;
  };
  const kept = (previous === null ? [] : previous.pending).filter((item) => !fresh.includes(item.peg));
  const added = fresh.map((peg) => Object.freeze({
    peg,
    at: atMs,
    budgetSeconds: plan.budgetSeconds,
    pushes: normalizeField('pushes'),
    initParams: normalizeField('initParams'),
    baseBefore: normalizeField('baseBefore'),
  }));
  const pending = Object.freeze([...kept, ...added]);
  const record = Object.freeze({
    schema: CREED_PENDING_SCHEMA,
    at: atMs,
    pegs: Object.freeze([...new Set([...(previous === null ? [] : previous.pegs), ...fresh])]),
    done: previous === null ? Object.freeze([]) : previous.done,
    pending,
    gap: previous === null ? null : previous.gap,
  });
  const written = compiled.atomic().writeJsonAtomic(paths.pendingFile, record);
  log(`[creed.post] 已置标记 ${paths.pendingFile}：登记 ${String(fresh.length)} 个桩（${fresh.join('／')}）；`
    + `待处理共 ${String(pending.length)} 个；chars=${String(written.chars)}（每拍最多跑 1 个桩）`);
  return Object.freeze({
    pendingFile: paths.pendingFile,
    registered: Object.freeze([...fresh]),
    pending: pending.length,
    chars: written.chars,
    written: true,
  });
}

/** 预算秒数：显式给优先，否则取模型端口自身超时（`llmConfig.timeoutMs` 或 `DEFAULT_TIMEOUT_MS`）换算，不另造数。 */
export function resolveCreedBudgetSeconds(input = {}) {
  for (const key of ['budgetSeconds', 'creedBudgetSeconds']) {
    if (input[key] !== undefined) {
      if (!isFiniteNumber(input[key]) || input[key] <= 0) {
        throw new XinyunError('INVALID_INPUT', `creed ${key} 须为正有限数`, { stage: 'creed', retryable: false, detail: { [key]: input[key] } });
      }
      return input[key];
    }
  }
  const timeoutMs = isRecord(input.llmConfig) && isFiniteNumber(input.llmConfig.timeoutMs) && input.llmConfig.timeoutMs > 0
    ? input.llmConfig.timeoutMs
    : DEFAULT_TIMEOUT_MS;
  return Math.max(1, Math.ceil(timeoutMs / 1000));
}

/**
 * 从断面构造随标记带走的 plan（原 `TurnPostPlan` 三格口径）：
 *  - `initParams`：断面顶层 `initParams` 的 `affectionBase`/`axes`/（有则）`axisValues`；缺块 ⇒ null；
 *  - `baseBefore`：断面基座块（`baseBlocksOf`；R68 写前对账用）；
 *  - `pushes`：插件无 s5 推动量时按原缺省 `{ self: {} }`（只判表态/对方强情绪）。
 */
export function buildCreedPendingPlanFromSnapshot(input = {}) {
  if (!isNonEmptyText(input.snapshotPath)) {
    throw new XinyunError('INVALID_INPUT', 'creed plan 需要显式 snapshotPath', { stage: 'creed', retryable: false });
  }
  if (!isFiniteNumber(input.budgetSeconds) || input.budgetSeconds <= 0) {
    throw new XinyunError('INVALID_INPUT', 'creed plan 需要正有限数 budgetSeconds', { stage: 'creed', retryable: false });
  }
  const snapshotPath = input.snapshotPath.trim();
  let raw;
  try {
    raw = compiled.snapshot().readSnapshotRaw(snapshotPath);
  } catch (error) {
    throw new Error(`读取断面失败（${snapshotPath}）：${messageOf(error)}`);
  }
  let initParams = null;
  let baseBefore = null;
  if (isRecord(raw)) {
    const read = compiled.initParams().readInitParams(raw);
    if (read.params !== null) {
      const params = read.params;
      initParams = Object.freeze({
        affectionBase: params.affectionBase,
        axes: params.axes,
        ...(params.axisValues === undefined ? {} : { axisValues: params.axisValues }),
      });
    }
    baseBefore = compiled.baseLayer().baseBlocksOf(raw);
  }
  const pushes = input.pushes === undefined ? Object.freeze({ self: Object.freeze({}) }) : input.pushes;
  return Object.freeze({ budgetSeconds: input.budgetSeconds, pushes, initParams, baseBefore });
}

/**
 * 整理成功后的登记入口（薄编排）：本次整理动到且可归属的桩 = 整理后 `readBack.pegs` 里
 * 本段有 entry 的结点（原 post-turn 口径）；本次没动到桩 ⇒ 不置标记；坏标记/坏断面抛（调用方记 gap，不阻断 tidy）。
 */
export function registerCreedPendingAfterTidy(input = {}) {
  const paths = creedPaths(input.runtimeDir, input.dataDir);
  requireAt(input.at);
  const pegs = Array.isArray(input.pegs) ? input.pegs : [];
  if (pegs.length === 0) {
    return registerCreedPending({
      runtimeDir: paths.runtimeDir, dataDir: paths.dataDir, at: input.at, pegs: [],
      ...(typeof input.log === 'function' ? { log: input.log } : {}),
    });
  }
  const budgetSeconds = resolveCreedBudgetSeconds(input);
  const plan = buildCreedPendingPlanFromSnapshot({
    snapshotPath: isNonEmptyText(input.snapshotPath) ? input.snapshotPath.trim() : paths.snapshotPath,
    budgetSeconds,
    ...(input.pushes === undefined ? {} : { pushes: input.pushes }),
  });
  return registerCreedPending({
    runtimeDir: paths.runtimeDir,
    dataDir: paths.dataDir,
    at: input.at,
    pegs,
    plan,
    ...(typeof input.log === 'function' ? { log: input.log } : {}),
  });
}

/**
 * 把 `createDshLlmPort(ctx).speech` 适配成 `Llm.complete(request)`（与原 `postLlm.complete` 同形：
 * `{system, messages, deadline}` → `stableSystem`/`userMessage`/`deadline`）。只做参数映射，不建会话、不写聊天。
 */
export function createCreedLlmOfPort(port) {
  if (port === null || typeof port !== 'object' || typeof port.speech !== 'function') {
    throw new XinyunError('LLM_UNAVAILABLE', '信念链模型口不可用：缺少 speech', { stage: 'creed', retryable: false });
  }
  return Object.freeze({
    async complete(request) {
      const messages = Array.isArray(request?.messages) ? request.messages : [];
      const userMessage = messages
        .map((message) => (isRecord(message) && typeof message.content === 'string' ? message.content : ''))
        .filter((text) => text.trim() !== '')
        .join('\n\n');
      const reply = await port.speech({
        stableSystem: typeof request?.system === 'string' ? request.system : '',
        userMessage,
        ...(request?.deadline === undefined ? {} : { deadline: request.deadline }),
      });
      return typeof reply === 'string' ? reply : String(reply ?? '');
    },
  });
}

/**
 * 解析本拍可用的 Llm：
 *  - 注入 `input.llm`（`{complete(request)}`，测试/自检用）直接复用；
 *  - 否则要求 `input.ctx` 且 `createDshLlmPort(ctx).modelAvailable({}) === true`；
 *    无 ctx / 模型不可用 ⇒ 返回 gap，不调用模型。
 */
async function resolveCreedLlmOf(input, atMs) {
  if (isRecord(input.llm) && typeof input.llm.complete === 'function') {
    return { llm: input.llm, gap: null };
  }
  const ctx = input.ctx ?? null;
  if (ctx === null || ctx === undefined) {
    return { llm: null, gap: '信念链未调用模型：无宿主 ctx（模型不可用）' };
  }
  const portOptions = {
    // 与本次 tick 的 at 对齐：deadline 也是按该 at 计算的；测试可用固定历史时间，
    // 生产 at 即真实墙钟。显式 llmConfig.now 仍可覆盖。
    ...(Number.isFinite(atMs) ? { now: () => atMs } : {}),
    ...(isRecord(input.llmConfig) ? input.llmConfig : {}),
    ...(input.signal instanceof AbortSignal ? { signal: input.signal } : {}),
  };
  const port = createDshLlmPort(ctx, portOptions);
  let available = false;
  try {
    available = await port.modelAvailable({});
  } catch {
    available = false;
  }
  if (available !== true) {
    return { llm: null, gap: '信念链未调用模型：宿主模型不可用（ctx/selection 未就绪）' };
  }
  return { llm: createCreedLlmOfPort(port), gap: null };
}

const queues = new Map();

/** 同档案（按标记文件路径）串行：后一拍等前一拍结束（前一拍失败不阻断后一拍）。 */
async function serialized(key, task) {
  const previous = queues.get(key) ?? Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.then(() => undefined, () => undefined);
  queues.set(key, tail);
  try {
    return await run;
  } finally {
    if (queues.get(key) === tail) queues.delete(key);
  }
}

function updatePendingAfterTick(paths, record, peg, gap, log) {
  const next = Object.freeze({
    schema: CREED_PENDING_SCHEMA,
    at: record.at,
    pegs: record.pegs,
    done: Object.freeze([...record.done, peg]),
    pending: record.pending.slice(1),
    gap,
  });
  const written = compiled.atomic().writeJsonAtomic(paths.pendingFile, next);
  log(`[creed.post] 标记已更新 ${paths.pendingFile}：桩 ${peg} ⇒ done（待处理剩 ${String(next.pending.length)} 个；chars=${String(written.chars)}）`);
  return next;
}

/**
 * 〔creed.post〕**一拍信念链**：读标记 ⇒ 取**最多 1 个桩** ⇒ 跑完整链（原 `runCreedInduction`）⇒ 记账。
 *
 * - 待处理为空/标记件不在 ⇒ 什么都不做（不发模型请求、不写标记）；
 * - 模型不可用（无 ctx/selection）⇒ 不调用模型、不伪造；该桩仍按原规则 pending→done，gap 写明原因；
 * - 成/败都挪进 done（失败原文进 gap）：不自动重跑同一桩；
 * - 同档案串行 + 同拍幂等（后一拍读到 pending 已出队则空拍）；
 * - `affectionWrite`/`axesWrite` 经原写回口落 snapshot.initParams 成长基线；失败/缺输入 gap 可见、不冒写。
 *
 * @param {{runtimeDir:string, dataDir:string, at:number, ctx?:unknown, llm?:{complete:Function},
 *   llmConfig?:object, signal?:AbortSignal, log?:(line:string)=>void}} input
 */
export async function runCreedTick(input = {}) {
  const paths = creedPaths(input.runtimeDir, input.dataDir);
  const atSeconds = requireAt(input.at);
  const atMs = Math.floor(atSeconds * 1000);
  ensureCompiledDataPaths(paths.dataDir);
  return serialized(paths.pendingFile, () => runCreedTickLocked(input, paths, atSeconds, atMs));
}

async function runCreedTickLocked(input, paths, atSeconds, atMs) {
  const log = typeof input.log === 'function' ? input.log : () => {};
  const base = {
    schema: CREED_ADAPTER_SCHEMA,
    at: atSeconds,
    pendingFile: paths.pendingFile,
    storeFile: paths.topicStoreFile,
    readingsFile: paths.readingsFile,
  };
  let record;
  try {
    record = compiled.pending().readCreedPending(paths.pendingFile);
  } catch (error) {
    const gap = `信念链标记读不动（不猜、不覆盖、不跑）：${messageOf(error)}`;
    log(`[creed.post] ${gap}`);
    return Object.freeze({
      ...base, ok: false, ran: false, peg: null, modelCalls: 0, gap, gaps: Object.freeze([gap]),
      pending: null, done: null, creed: null, affectionWrite: null, axesWrite: null,
      baseWriteback: null, axesWriteback: null,
    });
  }
  if (record === null || record.pending.length === 0) {
    const why = record === null
      ? '标记件不在（一次都没登记过 ⇒ 没有待处理）'
      : '标记里的待处理为空 ⇒ 没有待跑的桩';
    log(`[creed.post] 这一拍：待处理为空 ⇒ 什么都不做（不发模型请求）${record === null ? '；标记件不在' : `；done=${String(record.done.length)}`}`);
    return Object.freeze({
      ...base, ok: true, ran: false, peg: null, modelCalls: 0, gap: null, gaps: Object.freeze([]), why,
      pending: record === null ? 0 : record.pending.length,
      done: record === null ? 0 : record.done.length,
      creed: null, affectionWrite: null, axesWrite: null,
      baseWriteback: null, axesWriteback: null,
    });
  }
  const item = record.pending[0];
  log(`[creed.post] 这一拍：跑桩 ${item.peg}（登记 at=${String(item.at)}ms；待处理 ${String(record.pending.length)} 个；预算 ${String(item.budgetSeconds)}s）`);
  let modelCalls = 0;
  let creedInduction = null;
  let creedGap = null;
  const gaps = [];
  const resolved = await resolveCreedLlmOf(input, atMs);
  if (resolved.llm === null) {
    creedGap = `信念链失败：${resolved.gap}`;
    gaps.push(creedGap);
    log(`[creed.post] ${creedGap}`);
  } else {
    const llm = resolved.llm;
    const deadlineEpochSeconds = Math.floor(atSeconds) + item.budgetSeconds;
    try {
      // 回写基线按拍现读断面：同一份标记可能排了多个桩，前一拍成长回写已更新 initParams.axisValues
      // ／affectionBase；沿用登记时快照会把旧基线当 before ⇒ 按值闸拒绝并丢掉累积成长。
      // 标记里的 initParams／baseBefore 原样留作登记留档。
      const latestPlan = buildCreedPendingPlanFromSnapshot({
        snapshotPath: paths.snapshotPath,
        budgetSeconds: item.budgetSeconds,
        ...(item.pushes === null ? {} : { pushes: item.pushes }),
      });
      const initParams = latestPlan.initParams ?? item.initParams;
      creedInduction = await compiled.induction().runCreedInduction({
        now: atMs,
        askModel: async (request) => {
          modelCalls += 1;
          if (modelCalls > CREED_POST_MODEL_CALLS_PER_PEG) {
            throw new Error(`[creed.post] 本桩模型调用已到上限 ${String(CREED_POST_MODEL_CALLS_PER_PEG)} 次 ⇒ 不再发（成本闸）`);
          }
          return llm.complete({
            system: request.prompt,
            messages: [{ role: 'user', content: request.prompt }],
            deadline: { __kind: 'timestamp', epochSeconds: deadlineEpochSeconds },
          });
        },
        ...(item.pushes === null ? {} : { pushes: item.pushes }),
        pegIds: [item.peg],
        ...(initParams === null ? {} : { affectionBase: initParams.affectionBase }),
        ...(initParams === null ? {} : { initAxes: initParams.axes }),
        ...(initParams === null || initParams.axisValues === undefined ? {} : { axisValues: initParams.axisValues }),
        storeFile: paths.topicStoreFile,
        readingsFile: paths.readingsFile,
        configFile: paths.configFile,
        omenFile: paths.omenFile,
      });
    } catch (error) {
      creedGap = `信念链失败：${messageOf(error)}`;
      gaps.push(creedGap);
      log(`[creed.post] ${creedGap}`);
    }
  }
  if (creedInduction !== null) {
    const stepErrors = (Array.isArray(creedInduction.steps) ? creedInduction.steps : [])
      .filter((step) => isRecord(step) && isRecord(step.numbers) && step.numbers.error === true)
      .map((step) => `${step.step}${step.peg === null || step.peg === undefined ? '' : `（${String(step.peg)}）`}：${String(step.result)}`);
    if (stepErrors.length > 0) {
      const message = `信念链步骤报错：${stepErrors.join('；')}`;
      creedGap = creedGap === null ? message : `${creedGap}；${message}`;
      gaps.push(message);
    }
  }
  // 写回面：按原 creed 成长链，用原 writeBaseBack/writeAxesBack 把升核心/换核产生的成长写回
  // snapshot.initParams.affectionBase / axisValues（唯一写口，保持 axes 初始值/身份/封存档案不变）。
  // 失败/缺 initParams 不冒写，gap 可见；不阻断 topic-store 已落库与 pending→done。
  let baseWriteback = null;
  let axesWriteback = null;
  if (creedInduction !== null && creedInduction.affectionWrite !== null) {
    try {
      baseWriteback = compiled.baseWriteback().writeBaseBack(paths.snapshotPath, creedInduction.affectionWrite);
      if (baseWriteback.written !== true) {
        gaps.push(`成长底色回写未落盘：${baseWriteback.reason ?? '未知原因'}`);
      } else if (baseWriteback.verified !== true) {
        gaps.push('成长底色回写后回读校验未通过（保留原读数，需检查 snapshot.initParams）');
      }
    } catch (error) {
      const message = `成长底色回写失败：${messageOf(error)}`;
      gaps.push(message);
      baseWriteback = Object.freeze({ written: false, source: creedInduction.affectionWrite.source, reason: message });
    }
  }
  if (creedInduction !== null && creedInduction.axesWrite !== null) {
    try {
      axesWriteback = compiled.axisWriteback().writeAxesBack(paths.snapshotPath, creedInduction.axesWrite);
      if (axesWriteback.written !== true) {
        gaps.push(`成长 15 轴回写未落盘：${axesWriteback.reason ?? '未知原因'}`);
      } else if (axesWriteback.verified !== true) {
        gaps.push('成长 15 轴回写后回读校验未通过（保留原读数，需检查 snapshot.initParams）');
      }
    } catch (error) {
      const message = `成长 15 轴回写失败：${messageOf(error)}`;
      gaps.push(message);
      axesWriteback = Object.freeze({ written: false, source: creedInduction.axesWrite.source, reason: message });
    }
  }
  let next;
  try {
    next = updatePendingAfterTick(paths, record, item.peg, creedGap, log);
  } catch (error) {
    const gap = `信念链标记写回失败（该桩仍留在 pending，下一拍可能重跑）：${messageOf(error)}`;
    gaps.push(gap);
    log(`[creed.post] ${gap}`);
    return Object.freeze({
      ...base, ok: false, ran: true, peg: item.peg, modelCalls, gap: creedGap ?? gap,
      gaps: Object.freeze([...gaps]), pending: record.pending.length, done: record.done.length,
      creed: creedInduction, affectionWrite: creedInduction?.affectionWrite ?? null,
      axesWrite: creedInduction?.axesWrite ?? null, baseWriteback, axesWriteback,
    });
  }
  const ok = creedGap === null;
  return Object.freeze({
    ...base,
    ok,
    ran: true,
    peg: item.peg,
    modelCalls,
    gap: creedGap,
    gaps: Object.freeze([...gaps]),
    pending: next.pending.length,
    done: next.done.length,
    creed: creedInduction,
    affectionWrite: creedInduction?.affectionWrite ?? null,
    axesWrite: creedInduction?.axesWrite ?? null,
    baseWriteback,
    axesWriteback,
  });
}

export default {
  CREED_ADAPTER_SCHEMA,
  CREED_PENDING_SCHEMA,
  CREED_PENDING_FILE_NAME,
  CREED_POST_MODEL_CALLS_PER_PEG,
  creedPaths,
  readCreedPending,
  registerCreedPending,
  registerCreedPendingAfterTidy,
  resolveCreedBudgetSeconds,
  buildCreedPendingPlanFromSnapshot,
  createCreedLlmOfPort,
  runCreedTick,
};
