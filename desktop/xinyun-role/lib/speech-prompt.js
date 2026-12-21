/**
 * lib/speech-prompt.js —— 第一轮提示词生成（M0-1 §1.2 / M0-2 §3.1、§4.2③）
 *
 * 复用**已编译核心** `product/app/dist` 的 prompt 层：
 *  - `buildPromptBlocksFromRuntime` 从显式 runtimeDir 镜像档案文件为 PromptBlock（不读 cwd 默认路径）；
 *  - `buildTurnBase` 按稳定度排序/去重并给出 stablePrefix/stableHash。
 *
 * 两条硬规则：
 *  1. `runtimeDir` / `dataDir` 必须**显式注入**，缺省直接抛，绝不退回 cwd 默认 `'app/runtime'`；
 *  2. `logBlock` 是插件自己按生命周期折叠出的历史（当前时段原文、块头、7 天外折叠提示）；
 *     它归入 memory 语义槽位的 log 子块（`memory-log`，layered 路径落在动作记忆层），
 *     不另起与 memory 并列的 `action-log`，也不作为额外 user 消息。缺材料只记 gap，不编造。
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { XinyunError } from './errors.js';

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

// 启动惰性：已编译 prompt 层（layers + speech-prompt-core + 其 tool registry/数据适配）
// 只在首次真正生成提示词时动态加载；import 期不读任何数据件/不触碰磁盘。
let promptDepsPromise = null;
let promptDepsLoaded = null;

async function loadPromptDeps() {
  if (promptDepsPromise === null) {
    promptDepsPromise = Promise.all([
      import('../../../app/dist/core/prompt/layers.js'),
      import('./speech-prompt-core.js'),
      import('./prompt-address-frame.js'),
    ]).then(([layers, core, frame]) => {
      promptDepsLoaded = {
        buildTurnBase: layers.buildTurnBase,
        buildPromptBlocksFromRuntime: core.buildPromptBlocksFromRuntime,
        clearAddressFrameCache: frame.clearAddressFrameCache,
      };
      return promptDepsLoaded;
    }).catch((error) => {
      // 失败不缓存（后续调用可重试），错误原样抛出可见。
      promptDepsPromise = null;
      throw error;
    });
  }
  return promptDepsPromise;
}

/**
 * 生命周期清理：丢弃动态加载缓存引用并清空 address-frame 数据件缓存。
 * 不触发任何新的加载/IO。
 */
export function resetSpeechPromptCache() {
  promptDepsPromise = null;
  const loaded = promptDepsLoaded;
  promptDepsLoaded = null;
  if (loaded !== null && typeof loaded.clearAddressFrameCache === 'function') {
    loaded.clearAddressFrameCache();
  }
}

/**
 * M1-C1：已编译核心的 `address-frame.js` 在导入期按相对 cwd 读数据件；本插件不切进程 cwd，
 * 改走本地纯适配 `speech-prompt-core.js` + `prompt-address-frame.js`，所有数据件都从
 * **显式注入的 dataDir** 取。这里只校验数据件存在，缺件如实抛 PROMPT_CORE_DATA_MISSING。
 */
async function loadBuildBlocks(dataDir, buildBlocks) {
  const marker = join(dataDir, 'address-frame.json');
  if (!existsSync(marker)) {
    throw new XinyunError('PROMPT_CORE_DATA_MISSING', `已编译核心数据件缺失：${marker}（dataDir 必须指向含 address-frame.json 的 app/data）`, {
      stage: 'prompt', retryable: false, detail: { dataDir, marker },
    });
  }
  return buildBlocks;
}

/**
 * @param {{runtimeDir: string, dataDir: string, nowSeconds?: number, queryText?: string,
 *          expressionText?: string, adviceText?: string, firstRound?: boolean}} input
 * @param {{buildBlocks?: Function, buildTurnBase?: Function}} [deps] 可注入以单测，默认走已编译核心
 */
export async function buildSpeechPrompt(input = {}, deps = {}) {
  const runtimeDir = typeof input.runtimeDir === 'string' ? input.runtimeDir.trim() : '';
  const dataDir = typeof input.dataDir === 'string' ? input.dataDir.trim() : '';
  if (runtimeDir === '' || dataDir === '') {
    throw new XinyunError('PROMPT_PATH_INVALID', 'runtimeDir 与 dataDir 必须显式注入（不允许依赖 cwd）', {
      stage: 'prompt', retryable: false, detail: { runtimeDir, dataDir },
    });
  }

  const defaults = deps.buildBlocks === undefined || deps.buildTurnBase === undefined
    ? await loadPromptDeps()
    : null;
  const buildBlocks = deps.buildBlocks ?? await loadBuildBlocks(dataDir, defaults.buildPromptBlocksFromRuntime);
  const buildTurn = deps.buildTurnBase ?? defaults.buildTurnBase;
  // M-5：首轮直连请求不带 tools ⇒ 提示词不得承诺角色工具；显式 toolsEnabled 优先。
  const toolsEnabled = typeof input.toolsEnabled === 'boolean' ? input.toolsEnabled : input.firstRound !== true;

  let produced;
  try {
    produced = await buildBlocks({
      runtimeDir,
      dataDir,
      nowSeconds: input.nowSeconds,
      // 首轮封闭材料：queryText 为空 ⇒ 不触发记忆/信念/期待的「浮现」检索；
      // 不传 logBlock ⇒ 核心层不会产生 memory-log 块（DSH 对话日志已是唯一事实源）。
      queryText: typeof input.queryText === 'string' ? input.queryText : '',
      ...(typeof input.logBlock === 'string' && input.logBlock.trim() !== '' ? { logBlock: input.logBlock } : {}),
      ...(typeof input.expressionText === 'string' ? { expressionText: input.expressionText } : {}),
      ...(typeof input.adviceText === 'string' ? { adviceText: input.adviceText } : {}),
      toolsEnabled,
    });
  } catch (error) {
    throw new XinyunError('PROMPT_RENDER_FAILED', `提示词层渲染失败：${error instanceof Error ? error.message : String(error)}`, {
      stage: 'prompt', retryable: false, detail: { runtimeDir, dataDir }, cause: error,
    });
  }
  if (!isRecord(produced) || !Array.isArray(produced.blocks)) {
    throw new XinyunError('PROMPT_RENDER_FAILED', '提示词层未返回 blocks', { stage: 'prompt', retryable: false });
  }

  const coreGaps = Array.isArray(produced.gaps) ? produced.gaps.filter((gap) => typeof gap === 'string') : [];
  // 折叠历史归入 memory 语义槽位（memory-log），并统一收口：旧 action-log 只是同一槽位的
  // 旧名，若被注入实现带出则改名合并；整份提示词最多保留一个日志块，避免出现两套日志。
  let logKept = false;
  const blocks = produced.blocks
    .filter((block) => isRecord(block))
    .map((block) => (block.id === 'action-log' ? { ...block, id: 'memory-log', title: '记忆记录' } : block))
    .filter((block) => {
      if (block.id !== 'memory-log') return true;
      if (logKept) return false;
      logKept = true;
      return true;
    });

  const stableBlocks = blocks.filter((block) => isRecord(block) && block.layer === 'stable');
  const dynamicBlocks = blocks.filter((block) => isRecord(block) && block.layer !== 'stable');

  const stable = buildTurn(stableBlocks);
  const dynamic = buildTurn(dynamicBlocks);

  const gaps = [
    ...coreGaps,
    ...(input.firstRound === false ? [] : ['首轮封闭材料：按档案策略不注入记忆段（历史折叠块仍由插件日志块提供）']),
  ];

  const stableSystem = typeof stable.system === 'string' ? stable.system : '';
  const dynamicContext = typeof dynamic.system === 'string' ? dynamic.system : '';
  const stableHash = typeof stable.stableHash === 'string' ? stable.stableHash : `sha256:${sha256(stableSystem)}`;

  return Object.freeze({
    stableSystem,
    stablePrefix: typeof stable.stablePrefix === 'string' ? stable.stablePrefix : stableSystem,
    stableHash,
    dynamicContext,
    dynamicHash: `sha256:${sha256(dynamicContext)}`,
    gaps: Object.freeze(gaps),
    blocks: Object.freeze(blocks.map((block) => ({ ...block }))),
  });
}

/** 仅检测是否会产生 memory-log / 对话日志重复（供测试与自检）。 */
export function assertNoChatLogInSystem(prompt, chatLines = []) {
  const text = `${prompt?.stableSystem ?? ''}\n${prompt?.dynamicContext ?? ''}`;
  const hits = chatLines
    .map((line) => (typeof line === 'string' ? line : line?.text))
    .filter((value) => typeof value === 'string' && value.trim() !== '')
    .filter((value) => text.includes(value.trim()));
  if (hits.length > 0) {
    throw new XinyunError('PROMPT_DUPLICATE_LOG', `对话日志被重复塞进提示词（命中 ${hits.length} 条）`, {
      stage: 'prompt', retryable: false, detail: { hits },
    });
  }
  return true;
}
