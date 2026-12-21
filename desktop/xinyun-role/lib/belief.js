/**
 * lib/belief.js —— 〔memory-v2 迁移·整理后的信念回合〕薄适配（显式 runtimeDir/dataDir）
 *
 * 复用原软件已编译实现（不复制门/材料/替换算法，不建第二套信念库）：
 *  - `app/dist/adapters/belief-wire.ts`：`runBeliefRound`（R4 代码门 → R5 模型汇总 → 替换留痕落库）
 *    与 `loadBeliefParams`／`readBeliefStore`／`beliefRequestsOf`；
 *  - `app/dist/adapters/memory-index-file.ts`：`readMemoryIndex`（缺文件 ⇒ 空索引；坏文件抛）；
 *  - `app/dist/adapters/topic-store-file.ts`：`readTopicStore`（显式 motifs 桩表，缺文件 ⇒ 空库；坏文件抛）；
 *  - `app/dist/adapters/expectation-chain-wire.ts`：`readExpectationChainStore`（只读；不写链）；
 *  - `app/dist/core/memory/topic-agent.ts`：`parseTidyPegTable`（显式读 `<dataDir>/motifs.json` 取面表）。
 *
 * 落点（全部显式，不依赖 cwd）：
 *  - 信念库 `<runtimeDir>/beliefs.json`；
 *  - 读数 `<runtimeDir>/readings/beliefs.jsonl`；
 *  - 参数件 `<dataDir>/belief-params.json`；桩表 `<dataDir>/motifs.json`；
 *  - 输入：`<runtimeDir>/memory-index.json`、`<runtimeDir>/topic-store.json`、`<runtimeDir>/expectation-chains.json`。
 *
 * 纪律：
 *  - 缺 runtimeDir/dataDir/at 一律抛；不读写 cwd 相对路径；
 *  - 缺信念库/索引/话题库/链文件按原口径空库/空数组；缺/坏参数件、桩表、坏输入/信念库 ⇒ fail-visible gap，
 *    不写假信念、不覆盖旧 beliefs.json；
 *  - 模型口：默认把 `createDshLlmPort(ctx).speech` 适配成 `Llm.complete`；无 ctx 或模型不可用 ⇒ 记 gap、不调用；
 *  - 同档案（按信念库路径）串行；失败不阻断 tidy/提交（调用方只把读数并入 reading.belief/gaps）。
 *  - 不实现 creed induction／选举／成长；不写 expectation-chains.json／memory.json／cognition.json／封存档案。
 */
import './compiled-data-paths.js';

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import { createDshLlmPort, DEFAULT_TIMEOUT_MS } from './dsh-llm-port.js';

export const MEMORY_V2_BELIEF_SCHEMA = 'xinyun-memory-v2-belief/v1';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

const compiled = {
  beliefWire: () => loadSync('../../../app/dist/adapters/belief-wire.js'),
  memoryIndex: () => loadSync('../../../app/dist/adapters/memory-index-file.js'),
  topicStore: () => loadSync('../../../app/dist/adapters/topic-store-file.js'),
  chainWire: () => loadSync('../../../app/dist/adapters/expectation-chain-wire.js'),
  topicAgent: () => loadSync('../../../app/dist/core/memory/topic-agent.js'),
};

function requireText(value, where) {
  if (!isNonEmptyText(value)) {
    throw new XinyunError('INVALID_INPUT', `memory-v2 belief 需要显式 ${where}（不允许依赖 cwd）`, {
      stage: 'belief', retryable: false, detail: { [where]: value },
    });
  }
  return value.trim();
}

/** 显式路径集合（不读 cwd）。 */
export function memoryV2BeliefPaths(runtimeDir, dataDir) {
  const root = requireText(runtimeDir, 'runtimeDir');
  const data = requireText(dataDir, 'dataDir');
  return Object.freeze({
    runtimeDir: root,
    dataDir: data,
    beliefStoreFile: join(root, 'beliefs.json'),
    readingsFile: join(root, 'readings', 'beliefs.jsonl'),
    topicStoreFile: join(root, 'topic-store.json'),
    memoryIndexFile: join(root, 'memory-index.json'),
    expectationChainFile: join(root, 'expectation-chains.json'),
    paramsFile: join(data, 'belief-params.json'),
    motifsFile: join(data, 'motifs.json'),
  });
}

/** 显式读取 `<dataDir>/motifs.json` 并解析桩表（缺/坏 fail-visible，不退回 cwd 默认）。 */
function loadPegTableOf(motifsFile) {
  let rawText;
  try {
    rawText = readFileSync(motifsFile, 'utf8').replace(/^\uFEFF/u, '');
  } catch (error) {
    throw new Error(`读不到桩表 ${motifsFile}：${messageOf(error)}`);
  }
  let raw;
  try {
    raw = JSON.parse(rawText);
  } catch (error) {
    throw new Error(`桩表 ${motifsFile} 不是合法 JSON：${messageOf(error)}`);
  }
  return compiled.topicAgent().parseTidyPegTable(raw, motifsFile);
}

/**
 * 把 `createDshLlmPort(ctx).speech` 适配成 belief-wire 期望的 `Llm`（`complete(request): Promise<string>`）。
 * 仅做参数映射（system／messages → stableSystem／userMessage）；不建会话、不写聊天。
 */
export function createBeliefLlmOfPort(port) {
  if (port === null || typeof port !== 'object' || typeof port.speech !== 'function') {
    throw new XinyunError('LLM_UNAVAILABLE', '信念回合模型口不可用：缺少 speech', { stage: 'belief', retryable: false });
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
 * 解析本次回合可用的 Llm：
 *  - 注入 `input.llm`（`{complete(request)}`，测试/自检用）直接复用；
 *  - 否则要求 `input.ctx` 且 `modelAvailable({}) === true`；无 ctx／模型不可用 ⇒ 返回 gap，不调用模型。
 */
export async function resolveBeliefLlmOf(input) {
  if (isRecord(input.llm) && typeof input.llm.complete === 'function') {
    return { llm: input.llm, gap: null };
  }
  const ctx = input.ctx ?? null;
  if (ctx === null || ctx === undefined) {
    return { llm: null, gap: '信念回合未调用模型：无宿主 ctx（模型不可用）' };
  }
  const portOptions = {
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
    return { llm: null, gap: '信念回合未调用模型：宿主模型不可用（ctx/selection 未就绪）' };
  }
  return { llm: createBeliefLlmOfPort(port), gap: null };
}

function makeReading(fields) {
  return Object.freeze({
    schema: MEMORY_V2_BELIEF_SCHEMA,
    ok: fields.ok === true,
    at: fields.at,
    pegs: fields.pegs ?? 0,
    possible: fields.possible ?? Object.freeze([]),
    calls: fields.calls ?? 0,
    created: Object.freeze([...(fields.created ?? [])]),
    replaced: Object.freeze([...(fields.replaced ?? [])]),
    kept: Object.freeze([...(fields.kept ?? [])]),
    errors: Object.freeze([...(fields.errors ?? [])]),
    settleChainIds: Object.freeze([...(fields.settleChainIds ?? [])]),
    gaps: Object.freeze([...(fields.gaps ?? [])]),
    storeFile: fields.storeFile,
    readingsFile: fields.readingsFile,
    promptVersion: fields.promptVersion ?? null,
    ...(fields.written === undefined ? {} : { written: fields.written }),
  });
}

const queues = new Map();

/** 同档案（beliefs.json 路径）串行：后一次等前一次结束（前一次失败不阻断后一次）。 */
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

/**
 * 跑一次信念回合（显式 runtimeDir/dataDir/at）。
 *
 * @param {{runtimeDir:string, dataDir:string, at:number, deadline?:{epochSeconds:number},
 *   ctx?:unknown, llm?:{complete:Function}, llmConfig?:object, signal?:AbortSignal,
 *   topicStoreFile?:string, memoryIndexFile?:string, expectationChainFile?:string,
 *   beliefStoreFile?:string, readingsFile?:string, paramsFile?:string, motifsFile?:string,
 *   log?:(line:string)=>void}} input
 */
export async function runBeliefRound(input = {}) {
  const paths = memoryV2BeliefPaths(input.runtimeDir, input.dataDir);
  const where = Object.freeze({
    at: input.at,
    storeFile: isNonEmptyText(input.beliefStoreFile) ? input.beliefStoreFile.trim() : paths.beliefStoreFile,
    readingsFile: isNonEmptyText(input.readingsFile) ? input.readingsFile.trim() : paths.readingsFile,
    topicStoreFile: isNonEmptyText(input.topicStoreFile) ? input.topicStoreFile.trim() : paths.topicStoreFile,
    memoryIndexFile: isNonEmptyText(input.memoryIndexFile) ? input.memoryIndexFile.trim() : paths.memoryIndexFile,
    expectationChainFile: isNonEmptyText(input.expectationChainFile) ? input.expectationChainFile.trim() : paths.expectationChainFile,
    paramsFile: isNonEmptyText(input.paramsFile) ? input.paramsFile.trim() : paths.paramsFile,
    motifsFile: isNonEmptyText(input.motifsFile) ? input.motifsFile.trim() : paths.motifsFile,
  });
  if (!isFiniteNumber(where.at)) {
    throw new XinyunError('INVALID_INPUT', 'memory-v2 belief 需要显式 at（epoch 秒，有限数）', {
      stage: 'belief', retryable: false, detail: { at: where.at },
    });
  }
  return serialized(where.storeFile, () => runBeliefRoundLocked(input, where));
}

async function runBeliefRoundLocked(input, where) {
  const at = Math.floor(where.at);
  const log = typeof input.log === 'function' ? input.log : () => {};
  const failure = (message, extra = {}) => makeReading({
    ok: false, at,
    errors: [message],
    gaps: [message],
    storeFile: where.storeFile,
    readingsFile: where.readingsFile,
    ...extra,
  });

  const wire = compiled.beliefWire();
  let params;
  let index;
  let blocks;
  let chains;
  let store;
  let table;
  try {
    params = wire.loadBeliefParams(where.paramsFile);
  } catch (error) {
    return failure(`读取信念参数件失败：${messageOf(error)}`);
  }
  try {
    table = loadPegTableOf(where.motifsFile);
  } catch (error) {
    return failure(`读取桩表失败：${messageOf(error)}`);
  }
  try {
    index = compiled.memoryIndex().readMemoryIndex(where.memoryIndexFile).index;
  } catch (error) {
    return failure(`读取记忆索引失败：${messageOf(error)}`);
  }
  try {
    blocks = compiled.topicStore().readTopicStore(where.topicStoreFile, table).store.blocks ?? [];
  } catch (error) {
    return failure(`读取话题库/块链失败：${messageOf(error)}`);
  }
  try {
    chains = compiled.chainWire().readExpectationChainStore(params, where.expectationChainFile).chains ?? [];
  } catch (error) {
    return failure(`读取期待链失败：${messageOf(error)}`);
  }
  try {
    store = wire.readBeliefStore(where.storeFile);
  } catch (error) {
    return failure(`读取信念库失败（旧文件未动）：${messageOf(error)}`);
  }

  // 用原 `beliefRequestsOf` 只读预判有没有过门的桩（不复制门/材料算法）：
  // 无信号 ⇒ 不解析模型口、不调模型；原 `runBeliefRound` 仍照原口径记 calls:0 读数、不写 beliefs.json。
  let requests;
  try {
    requests = wire.beliefRequestsOf({ index, blocks, chains, store, params });
  } catch (error) {
    return failure(`信念门预判失败：${messageOf(error)}`);
  }
  const possibleCount = requests.filter((request) => request.gate.possible === true).length;
  let llm;
  if (possibleCount > 0) {
    const resolved = await resolveBeliefLlmOf(input);
    if (resolved.llm === null) return failure(resolved.gap);
    llm = resolved.llm;
  } else {
    // 无信号时 runBeliefRound 一次都不会调用 llm；给一个拒绝桩保证误调可见。
    llm = Object.freeze({ async complete() { throw new Error('无信号时不应调用模型'); } });
  }

  const deadline = isRecord(input.deadline) && isFiniteNumber(input.deadline.epochSeconds)
    ? input.deadline
    : Object.freeze({ __kind: 'timestamp', epochSeconds: at + Math.ceil(DEFAULT_TIMEOUT_MS / 1000) });
  let round;
  try {
    round = await wire.runBeliefRound({
      llm,
      at,
      deadline,
      index,
      blocks,
      chains,
      params,
      store,
      storeFile: where.storeFile,
      readingsFile: where.readingsFile,
      faceTable: table.faces,
    });
  } catch (error) {
    return failure(`信念回合失败（旧文件未动）：${messageOf(error)}`);
  }
  const errors = round.errors.map((item) => `${item.peg}：${item.error}`);
  const reading = makeReading({
    ok: errors.length === 0,
    at,
    pegs: round.pegs,
    possible: round.possible,
    calls: round.calls,
    created: round.created,
    replaced: round.replaced,
    kept: round.kept,
    errors,
    settleChainIds: round.settleChainIds,
    gaps: errors,
    storeFile: round.storeFile,
    readingsFile: round.readingsFile,
    promptVersion: round.promptVersion,
    written: round.created.length + round.replaced.length + round.kept.length > 0,
  });
  log(`[memory-v2] 信念回合：过门 ${String(round.possible.length)}／桩 ${String(round.pegs)}；`
    + `调用 ${String(round.calls)}；产生 ${String(round.created.length)}／替换 ${String(round.replaced.length)}／保持 ${String(round.kept.length)}；失败 ${String(errors.length)}`);
  return reading;
}

export default {
  MEMORY_V2_BELIEF_SCHEMA,
  memoryV2BeliefPaths,
  createBeliefLlmOfPort,
  resolveBeliefLlmOf,
  runBeliefRound,
};
