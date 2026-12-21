/**
 * lib/expectation-chain.js —— 〔memory-v2·R6/R7 期待段点与闭合链结账〕薄适配（显式 runtimeDir/dataDir）
 *
 * 复用原软件已编译实现（不复制段点/闭合/过期算法、不建第二份链库）：
 *  - `app/dist/adapters/expectation-chain-wire.ts`：`readExpectationChainStore`（缺文件⇒空 store；坏文件抛）、
 *    `expireChainsInStore`（R8：open 链 30 天无活动整条废弃）、`judgeExpectationPoints`（R6：整理者判事件段点）、
 *    `chainOfTopicOf`（按主题找链）、`settleClosedChains`（R7：闭合链结账）、`writeExpectationChainStore`（原子写）；
 *  - `app/dist/adapters/belief-wire.ts`：`loadBeliefParams`（显式 `<dataDir>/belief-params.json`，daySeconds/expiryDays 唯一数值源）；
 *  - `app/dist/core/memory/daypart-close-tidy.ts`：`segmentLineFactsOf`（段块条目⇒段点材料行）。
 *
 * 落点（显式，不读 cwd）：
 *  - 期待链：`<runtimeDir>/expectation-chains.json`（原 `expectation-chain-store` 磁盘形状）；
 *  - 参数件：`<dataDir>/belief-params.json`（只读，与信念共用同一份数值源）；
 *  - 与 `<runtimeDir>/expectations.json`（expectation-window 台账）保持独立，互不改写。
 *
 * 纪律：
 *  - 缺 runtimeDir/dataDir 一律抛；不读写 cwd 相对路径；
 *  - 缺链文件按原口径空 store；坏链/缺坏参数件 fail-visible，不覆盖旧文件、不写半截；
 *  - 模型口：`createDshLlmPort(ctx)` 一次性调用；无 ctx／模型不可用记 gap、不伪造段点；
 *  - 失败只进读数 gaps，不抛断 tidy/belief（调用方并入 reading.gaps）。
 */
import './compiled-data-paths.js';

import { join } from 'node:path';

import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import { createDshLlmPort } from './dsh-llm-port.js';

export const MEMORY_V2_EXPECTATION_CHAIN_SCHEMA = 'xinyun-memory-v2-expectation/v1';
export const MEMORY_V2_EXPECTATION_CHAIN_FILE = 'expectation-chains.json';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

const compiled = {
  chainWire: () => loadSync('../../../app/dist/adapters/expectation-chain-wire.js'),
  beliefWire: () => loadSync('../../../app/dist/adapters/belief-wire.js'),
  daypartCloseTidy: () => loadSync('../../../app/dist/core/memory/daypart-close-tidy.js'),
};

function requireText(value, where) {
  if (!isNonEmptyText(value)) {
    throw new XinyunError('INVALID_INPUT', `memory-v2 expectation 需要显式 ${where}（不允许依赖 cwd）`, {
      stage: 'memory-v2-expectation', retryable: false, detail: { [where]: value },
    });
  }
  return value.trim();
}

/** 显式路径集合（不读 cwd）。 */
export function memoryV2ExpectationPaths(runtimeDir, dataDir) {
  const root = requireText(runtimeDir, 'runtimeDir');
  const data = requireText(dataDir, 'dataDir');
  return Object.freeze({
    runtimeDir: root,
    dataDir: data,
    chainFile: join(root, MEMORY_V2_EXPECTATION_CHAIN_FILE),
    paramsFile: join(data, 'belief-params.json'),
  });
}

function chainFileOf(input, paths) {
  return isNonEmptyText(input.chainFile) ? input.chainFile.trim() : paths.chainFile;
}

function paramsFileOf(input, paths) {
  return isNonEmptyText(input.paramsFile) ? input.paramsFile.trim() : paths.paramsFile;
}

function loadChainParamsOf(input, paths) {
  const paramsFile = paramsFileOf(input, paths);
  try {
    return compiled.beliefWire().loadBeliefParams(paramsFile);
  } catch (error) {
    throw new Error(`读取期待链参数件失败（${paramsFile}）：${messageOf(error)}`);
  }
}

/** 读链文件（缺文件⇒原口径空 store；坏文件/坏参数件⇒抛，不静默清空）。 */
export function readMemoryV2ExpectationChains(input = {}) {
  const paths = memoryV2ExpectationPaths(input.runtimeDir, input.dataDir);
  const chainFile = chainFileOf(input, paths);
  const params = loadChainParamsOf(input, paths);
  const store = compiled.chainWire().readExpectationChainStore(params, chainFile);
  return Object.freeze({ schema: MEMORY_V2_EXPECTATION_CHAIN_SCHEMA, chainFile, params, store });
}

/**
 * 把 `createDshLlmPort(ctx).speech` 适配成 expectation-chain-wire 期望的 `Llm`
 * （`complete({system,messages,deadline})` → `stableSystem`/`userMessage`/`deadline`）。
 * 只做参数映射；不建会话、不写聊天记录。
 */
export function createExpectationChainLlmOfPort(port) {
  if (port === null || typeof port !== 'object' || typeof port.speech !== 'function') {
    throw new XinyunError('LLM_UNAVAILABLE', '期待段点模型口不可用：缺少 speech', {
      stage: 'memory-v2-expectation', retryable: false,
    });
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
 * 解析本次期待段点可用的 Llm：
 *  - 注入 `input.expectationLlm`／`input.llm`（`{complete(request)}`，测试/自检用）直接复用；
 *  - 否则要求 `input.ctx` 且 `modelAvailable({}) === true`；无 ctx／模型不可用 ⇒ 返回 gap，不调用模型。
 */
async function resolveExpectationLlmOf(input) {
  if (isRecord(input.expectationLlm) && typeof input.expectationLlm.complete === 'function') {
    return { llm: input.expectationLlm, gap: null };
  }
  if (isRecord(input.llm) && typeof input.llm.complete === 'function') {
    return { llm: input.llm, gap: null };
  }
  const ctx = input.ctx ?? null;
  if (ctx === null || ctx === undefined) {
    return { llm: null, gap: 'R6 期待段点未调用模型：无宿主 ctx（模型不可用）' };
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
    return { llm: null, gap: 'R6 期待段点未调用模型：宿主模型不可用（ctx/selection 未就绪）' };
  }
  return { llm: createExpectationChainLlmOfPort(port), gap: null };
}

/**
 * **R6 期待段点**（原 `ui-api-memory-v2-tidy.ts:tidyExpectationStage` 的薄编排）：
 *  ① 读链文件（坏链抛⇒gap 不覆盖）；② 先按 R8 过期整链；③ 对本次桩主题逐主题判段点
 *  （同一主题串同一条链；`closes:true` 闭合）；④ 有段点/闭合/过期才原子写回。
 * 任何失败只进读数 `gaps`，不抛断调用方。
 */
export async function runMemoryV2ExpectationStage(input = {}) {
  const paths = memoryV2ExpectationPaths(input.runtimeDir, input.dataDir);
  const chainFile = chainFileOf(input, paths);
  const seg = isNonEmptyText(input.seg) ? input.seg.trim() : '';
  const at = input.at;
  const gaps = [];
  const reading = (fields = {}) => {
    const ok = fields.ok === undefined ? gaps.length === 0 : fields.ok === true;
    return Object.freeze({
      schema: MEMORY_V2_EXPECTATION_CHAIN_SCHEMA,
      stage: 'R6',
      ok,
      at: isFiniteNumber(at) ? at : null,
      seg: seg === '' ? null : seg,
      chainFile,
      topics: Object.freeze([]),
      points: 0,
      closed: Object.freeze([]),
      expired: Object.freeze([]),
      expiredWritten: false,
      written: false,
      calls: 0,
      ...fields,
      gaps: Object.freeze([...gaps]),
    });
  };
  if (!isFiniteNumber(at)) {
    gaps.push('R6 期待段点需要显式 at（epoch 秒，有限数）');
    return reading();
  }
  if (seg === '') {
    gaps.push('R6 期待段点需要显式 seg（本次整理时段键）');
    return reading();
  }
  if (!Array.isArray(input.pegs)) {
    gaps.push('R6 期待段点需要显式桩结点数组 pegs（不猜）');
    return reading();
  }
  const block = input.block ?? null;
  if (block !== null && (!isRecord(block) || !Array.isArray(block.entries))) {
    gaps.push('R6 期待段点 block 形状不合法（须为含 entries 数组的块或 null）');
    return reading();
  }
  // 本次桩主题：与「整理后 readBack.pegs 里有条目落在本段」的结点一致（原 ui-api-post-turn-memory 口径）。
  const tidyNodes = input.pegs.filter((node) => isRecord(node) && Array.isArray(node.entries)
    && node.entries.some((entry) => isRecord(entry) && entry.segmentId === seg));
  const topics = [];
  for (const node of tidyNodes) {
    const topic = typeof node.topic === 'string' ? node.topic : '';
    if (topics.includes(topic)) continue;
    topics.push(topic);
  }
  const topicsFrozen = Object.freeze(topics);

  let params;
  let chainStore;
  let facts;
  let expired;
  try {
    params = loadChainParamsOf(input, paths);
  } catch (error) {
    gaps.push(`R6 读取期待链参数失败：${messageOf(error)}`);
    return reading({ topics: topicsFrozen });
  }
  try {
    chainStore = compiled.chainWire().readExpectationChainStore(params, chainFile);
    facts = block === null
      ? Object.freeze([])
      : compiled.daypartCloseTidy().segmentLineFactsOf(block.entries);
    expired = compiled.chainWire().expireChainsInStore({ now: at, params, file: chainFile, at });
  } catch (error) {
    gaps.push(`R6 读取/过期期待链失败（坏链原样保留、不覆盖）：${messageOf(error)}`);
    return reading({ topics: topicsFrozen });
  }
  const expiredIds = Array.isArray(expired.expired) ? Object.freeze([...expired.expired]) : Object.freeze([]);
  const expiredWritten = expired.written === true;

  let llm = null;
  if (topics.length > 0) {
    const resolved = await resolveExpectationLlmOf(input);
    if (resolved.llm === null) {
      gaps.push(resolved.gap);
      return reading({
        topics: topicsFrozen,
        expired: expiredIds,
        expiredWritten,
      });
    }
    llm = resolved.llm;
  }

  let calls = 0;
  const trackedLlm = Object.freeze({
    async complete(request) {
      calls += 1;
      return llm.complete(request);
    },
  });
  // 超时由 dsh-llm-port 按调用时墙钟取默认值（与 tidy 自身一次性调用同口径）；仅显式传入 deadline 才透传。
  const deadline = isRecord(input.deadline) && isFiniteNumber(input.deadline.epochSeconds)
    ? input.deadline
    : undefined;

  let chains = expired.chains;
  const closed = [];
  let points = 0;
  for (const topic of topics) {
    try {
      const judged = await compiled.chainWire().judgeExpectationPoints({
        llm: trackedLlm,
        ...(deadline === undefined ? {} : { deadline }),
        topic,
        chain: compiled.chainWire().chainOfTopicOf(chains, topic),
        lines: facts,
        at,
        params,
      });
      if (judged.chain === null) continue;
      const chain = judged.chain;
      chains = Object.freeze([...chains.filter((seen) => seen.id !== chain.id), chain]);
      points += judged.points.length;
      if (judged.closed) closed.push(chain.id);
    } catch (error) {
      gaps.push(`R6 期待段点（${topic}）没判成：${messageOf(error)}`);
    }
  }
  let written = false;
  if (points > 0 || closed.length > 0 || expiredWritten) {
    try {
      compiled.chainWire().writeExpectationChainStore(chainFile, Object.freeze({
        kind: chainStore.kind,
        version: chainStore.version,
        chains,
      }), at, params);
      written = true;
    } catch (error) {
      gaps.push(`R6 写期待链失败（旧链保留、不覆盖）：${messageOf(error)}`);
    }
  }
  return reading({
    topics: topicsFrozen,
    points,
    closed: Object.freeze(closed),
    expired: expiredIds,
    expiredWritten,
    written,
    calls,
  });
}

/**
 * **R7 闭合链结账**（原 `tidyBeliefStage` 的 `settleClosedChains`＋写回）：
 *  - 只结 `settleChainIds` 里 `closed && settledAt === null` 的链；
 *  - 有结账才写回链文件（原子写）；失败/坏链/坏参数只记 gap，不覆盖旧链、不抛断。
 */
export function runMemoryV2ExpectationSettleStage(input = {}) {
  const paths = memoryV2ExpectationPaths(input.runtimeDir, input.dataDir);
  const chainFile = chainFileOf(input, paths);
  const at = input.at;
  const chainIds = Array.isArray(input.chainIds) ? Object.freeze([...input.chainIds]) : null;
  const gaps = [];
  const reading = (fields = {}) => {
    const ok = fields.ok === undefined ? gaps.length === 0 : fields.ok === true;
    return Object.freeze({
      schema: MEMORY_V2_EXPECTATION_CHAIN_SCHEMA,
      stage: 'R7',
      ok,
      at: isFiniteNumber(at) ? at : null,
      chainFile,
      chainIds: chainIds === null ? Object.freeze([]) : chainIds,
      settled: Object.freeze([]),
      skipped: Object.freeze([]),
      written: false,
      ...fields,
      gaps: Object.freeze([...gaps]),
    });
  };
  if (!isFiniteNumber(at)) {
    gaps.push('R7 闭合链结账需要显式 at（epoch 秒，有限数）');
    return reading();
  }
  if (chainIds === null) {
    gaps.push('R7 闭合链结账需要显式 chainIds 数组（不猜）');
    return reading();
  }
  if (chainIds.length === 0) {
    return reading({ ok: true, chainIds });
  }
  let params;
  try {
    params = loadChainParamsOf(input, paths);
  } catch (error) {
    gaps.push(`R7 读取期待链参数失败：${messageOf(error)}`);
    return reading();
  }
  try {
    const chainStore = compiled.chainWire().readExpectationChainStore(params, chainFile);
    const settleReading = compiled.chainWire().settleClosedChains({
      chainIds,
      chains: chainStore.chains,
      at,
      params,
    });
    if (settleReading.settled.length === 0) {
      return reading({
        ok: true,
        skipped: Object.freeze([...settleReading.skipped]),
        written: false,
      });
    }
    try {
      compiled.chainWire().writeExpectationChainStore(chainFile, Object.freeze({
        kind: chainStore.kind,
        version: chainStore.version,
        chains: settleReading.chains,
      }), at, params);
    } catch (error) {
      gaps.push(`R7 写期待链失败（旧链保留、不覆盖）：${messageOf(error)}`);
      return reading();
    }
    return reading({
      ok: true,
      settled: Object.freeze([...settleReading.settled]),
      skipped: Object.freeze([...settleReading.skipped]),
      written: true,
    });
  } catch (error) {
    gaps.push(`R7 读取/结账期待链失败（坏链原样保留、不覆盖）：${messageOf(error)}`);
    return reading();
  }
}

export default {
  MEMORY_V2_EXPECTATION_CHAIN_SCHEMA,
  MEMORY_V2_EXPECTATION_CHAIN_FILE,
  memoryV2ExpectationPaths,
  readMemoryV2ExpectationChains,
  createExpectationChainLlmOfPort,
  runMemoryV2ExpectationStage,
  runMemoryV2ExpectationSettleStage,
};
