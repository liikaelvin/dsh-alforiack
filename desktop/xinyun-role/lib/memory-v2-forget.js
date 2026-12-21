/**
 * lib/memory-v2-forget.js —— 〔memory-v2 遗忘投影·提示词涌现读侧〕只读薄适配
 *
 * 复用原软件已编译实现（不复制遗忘阈值/公式/索引入口，不建第二套存储）：
 *  - `app/dist/adapters/forget-wire.js:projectChainForRead`（实际在
 *    `core/memory/forget-projection.ts`；R9/R10/R11/R7 投影，纯函数）；
 *  - `app/dist/adapters/memory-index-file.js:readMemoryIndex`（缺文件⇒空索引；坏文件抛）；
 *  - `app/dist/adapters/expectation-chain-wire.js:readExpectationChainStore`（缺文件⇒空 store；
 *    坏文件抛）＋ `belief-wire.js:loadBeliefParams`（显式 `<dataDir>/belief-params.json`）。
 *
 * 输入全部显式：`runtimeDir` / `dataDir` / `nowSeconds` / `queryText`（不读 cwd、不读系统钟）。
 * 落点（只读）：
 *  - `<runtimeDir>/topic-store.json` 的 `blocks`；
 *  - `<runtimeDir>/memory-index.json`（索引依据：挂桩/标记）；
 *  - `<runtimeDir>/expectation-chains.json`（闭合期待链⇒完整挂桩，R7）；
 *  - 阈值件 `<dataDir>/forget-stages.json` 由 compiled `loadForgetStages()` 原样读取。
 *
 * 纪律：
 *  - **只读**：只 `existsSync`/`readFileSync`，不写任何文件（不写 topic-store/memory-index/
 *    recall-links/再记忆块，不建目录）；投影只产出新对象，不改入参块。
 *  - **缺文件按原口径空/跳过**：缺 topic-store ⇒ 无块可投影（不记 gap）；缺 memory-index ⇒
 *    compiled 空索引；缺 expectation-chains ⇒ 空链（不看内容、不假造遗忘）。
 *  - **坏文件 fail-visible**：坏 JSON/坏形状 ⇒ 记 gap 并跳过本轮投影/涌现（不阻断整轮，
 *    不把坏内容当空掩盖、也不拿未投影原文顶上）。
 *  - 读数不含内部路径/ref id 泄漏到 gap；不编造摘要。
 */
import './compiled-data-paths.js';

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ensureCompiledDataPaths } from './compiled-data-paths.js';
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';

export const MEMORY_V2_FORGET_SCHEMA = 'xinyun-memory-v2-forget/v1';
export const MEMORY_V2_FORGET_TOPIC_STORE_FILE = 'topic-store.json';
export const MEMORY_V2_FORGET_INDEX_FILE = 'memory-index.json';
export const MEMORY_V2_FORGET_CHAIN_FILE = 'expectation-chains.json';

const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

const compiled = {
  forgetWire: () => loadSync('../../../app/dist/adapters/forget-wire.js'),
  memoryIndexFile: () => loadSync('../../../app/dist/adapters/memory-index-file.js'),
  expectationChainWire: () => loadSync('../../../app/dist/adapters/expectation-chain-wire.js'),
  beliefWire: () => loadSync('../../../app/dist/adapters/belief-wire.js'),
};

function requireText(value, where) {
  if (!isNonEmptyText(value)) {
    throw new XinyunError('INVALID_INPUT', `memory-v2 forget 需要显式 ${where}（不允许依赖 cwd）`, {
      stage: 'memory-v2-forget', retryable: false,
    });
  }
  return value.trim();
}

/** 显式路径集合（不读 cwd）。 */
export function memoryV2ForgetPaths(runtimeDir, dataDir) {
  const root = requireText(runtimeDir, 'runtimeDir');
  const data = requireText(dataDir, 'dataDir');
  return Object.freeze({
    runtimeDir: root,
    dataDir: data,
    topicStoreFile: join(root, MEMORY_V2_FORGET_TOPIC_STORE_FILE),
    memoryIndexFile: join(root, MEMORY_V2_FORGET_INDEX_FILE),
    chainFile: join(root, MEMORY_V2_FORGET_CHAIN_FILE),
    paramsFile: join(data, 'belief-params.json'),
  });
}

/**
 * 读 topic-store 的 `blocks`（只读；缺文件 ⇒ `exists:false`；坏 JSON/坏形状 ⇒ error 文本，
 * 不静默当空）。返回的 error 文案不含绝对路径（无路径泄漏）。
 */
function readTopicBlocks(file) {
  if (!existsSync(file)) return { exists: false, blocks: null, error: null };
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
  } catch {
    return { exists: true, blocks: null, error: '话题库不是合法 JSON' };
  }
  if (!isRecord(raw) || !Array.isArray(raw.blocks)) {
    return { exists: true, blocks: null, error: '话题库形状不对（缺 blocks 数组）' };
  }
  return { exists: true, blocks: raw.blocks, error: null };
}

function failedReading(gaps, hasTopicStore) {
  return Object.freeze({
    schema: MEMORY_V2_FORGET_SCHEMA,
    ok: false,
    hasTopicStore,
    blocks: Object.freeze([]),
    projection: null,
    kept: 0,
    tokensOnly: 0,
    forgotten: 0,
    forgottenRefs: Object.freeze([]),
    tokensOnlyRefs: Object.freeze([]),
    gaps: Object.freeze([...gaps]),
  });
}

/**
 * **只读遗忘投影**：把 `<runtimeDir>/topic-store.json:blocks` 按 R9–R11／R7 投影成
 * 「此刻还记得的样子」，供提示词涌现读侧匹配。
 *
 * @param {{runtimeDir: string, dataDir: string, nowSeconds: number, queryText: string}} input
 *       全部显式（不读 cwd / 不读系统钟）；`queryText` 须为字符串（可为空，仅校验）。
 * @returns 冻结读数：`blocks` 为投影后的块链（完全遗忘条目已拿掉；只剩词元条目
 *          `text` 为 `tokens.join(' ')`，空文本条目保留原样但不产生文本）；`gaps` 记录坏件。
 */
export function projectMemoryV2ForRead(input = {}) {
  const paths = memoryV2ForgetPaths(input.runtimeDir, input.dataDir);
  if (!isFiniteNumber(input.nowSeconds)) {
    throw new XinyunError('INVALID_INPUT', 'memory-v2 forget 需要显式 nowSeconds（有限数；不隐式读钟）', {
      stage: 'memory-v2-forget', retryable: false,
    });
  }
  if (typeof input.queryText !== 'string') {
    throw new XinyunError('INVALID_INPUT', 'memory-v2 forget 需要显式 queryText（字符串）', {
      stage: 'memory-v2-forget', retryable: false,
    });
  }
  ensureCompiledDataPaths(paths.dataDir);

  const gaps = [];
  const topic = readTopicBlocks(paths.topicStoreFile);
  if (!topic.exists) {
    // 没有 topic-store ⇒ 没有可投影的块（正常“尚无内容”，不是缺口；不触碰索引/链）。
    return Object.freeze({
      schema: MEMORY_V2_FORGET_SCHEMA,
      ok: true,
      hasTopicStore: false,
      blocks: Object.freeze([]),
      projection: null,
      kept: 0,
      tokensOnly: 0,
      forgotten: 0,
      forgottenRefs: Object.freeze([]),
      tokensOnlyRefs: Object.freeze([]),
      gaps: Object.freeze([]),
    });
  }
  if (topic.error !== null) {
    gaps.push(`记忆涌现：${topic.error}（本轮不投影、不涌现）`);
    return failedReading(gaps, true);
  }

  let index;
  try {
    index = compiled.memoryIndexFile().readMemoryIndex(paths.memoryIndexFile).index;
  } catch {
    // 坏索引不静默当空（空索引会被误判成全未挂桩、假造遗忘）；记 gap 并跳过本轮投影。
    gaps.push('记忆涌现：记忆索引读不出（坏 JSON 或形状不对；本轮不投影、不涌现）');
    return failedReading(gaps, true);
  }

  let chains = [];
  if (existsSync(paths.chainFile)) {
    let params;
    try {
      params = compiled.beliefWire().loadBeliefParams(paths.paramsFile);
    } catch {
      gaps.push('记忆涌现：期待链参数件读不出（本轮不投影、不涌现）');
      return failedReading(gaps, true);
    }
    try {
      chains = compiled.expectationChainWire().readExpectationChainStore(params, paths.chainFile).chains;
    } catch {
      gaps.push('记忆涌现：期待链读不出（坏 JSON 或形状不对；本轮不投影、不涌现）');
      return failedReading(gaps, true);
    }
  }

  let projection;
  try {
    projection = compiled.forgetWire().projectChainForRead({
      chain: topic.blocks,
      index,
      chains,
      now: input.nowSeconds,
    });
  } catch {
    gaps.push('记忆涌现：遗忘投影失败（块链条目形状不对或阈值件读不出；本轮不涌现）');
    return failedReading(gaps, true);
  }

  return Object.freeze({
    schema: MEMORY_V2_FORGET_SCHEMA,
    ok: true,
    hasTopicStore: true,
    blocks: projection.chain,
    projection,
    kept: projection.kept,
    tokensOnly: projection.tokensOnly,
    forgotten: projection.forgotten,
    forgottenRefs: projection.forgottenRefs,
    tokensOnlyRefs: projection.tokensOnlyRefs,
    gaps: Object.freeze([...gaps]),
  });
}

export default {
  MEMORY_V2_FORGET_SCHEMA,
  MEMORY_V2_FORGET_TOPIC_STORE_FILE,
  MEMORY_V2_FORGET_INDEX_FILE,
  MEMORY_V2_FORGET_CHAIN_FILE,
  memoryV2ForgetPaths,
  projectMemoryV2ForRead,
};
