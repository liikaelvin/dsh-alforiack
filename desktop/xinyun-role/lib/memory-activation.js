/**
 * lib/memory-activation.js —— 记忆激活值按需计算（薄适配，只读纯函数）
 *
 * 口径：
 *  - 激活值公式 `B_i = ln( Σ t_j^(-d) )` 的单一真源是已编译
 *    `app/dist/core/memory/activation.js:activationAt`（本文件不复制公式）；
 *  - 已有有限 `activation` 的条目原样保留，不重算、不覆盖；
 *  - 缺有限 `activation` 且 `useEpochSeconds` 非空且全为有限秒的条目，
 *    显式传入 `activationDecayExponent`（`d`）时按 compiled `activationAt` 计算；
 *  - 缺 `d` / `useEpochSeconds` 空或坏 / compiled 返回 `undetermined` 或抛错
 *    ⇒ 不造数（不顶 0、不发明 d），返回结构化 `{ status:'gap', gaps }`；
 *  - 本模块不读进程 cwd、不读写任何文件、不调模型；`atEpochSeconds` 必须显式传入。
 */
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';

export const MEMORY_ACTIVATION_STATUS = Object.freeze({
  OK: 'ok',
  GAP: 'gap',
});

export const MEMORY_ACTIVATION_GAP = Object.freeze({
  ACTIVATION_DECAY_EXPONENT_MISSING: 'ACTIVATION_DECAY_EXPONENT_MISSING',
  ENTRY_INVALID: 'ENTRY_INVALID',
  USE_EPOCH_SECONDS_MISSING: 'USE_EPOCH_SECONDS_MISSING',
  ACTIVATION_UNDETERMINED: 'ACTIVATION_UNDETERMINED',
  ACTIVATION_COMPUTATION_FAILED: 'ACTIVATION_COMPUTATION_FAILED',
});

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

const compiledActivation = () => loadSync('../../../app/dist/core/memory/activation.js');

function gapOf(code, message) {
  return { code, message };
}

function requireAt(value) {
  if (!isFiniteNumber(value) || value < 0) {
    throw new XinyunError('INVALID_INPUT', `[memory-activation] atEpochSeconds 必须是 ≥0 的有限 epoch 秒（实得 ${JSON.stringify(value) ?? 'undefined'}）`, {
      stage: 'memory-activation', retryable: false,
    });
  }
  return value;
}

function entryLabel(entry, index) {
  const id = isRecord(entry) && typeof entry.id === 'string' && entry.id.trim() !== '' ? entry.id : `entries[${String(index)}]`;
  return id;
}

function validUseHistory(value) {
  return Array.isArray(value) && value.length > 0 && value.every(isFiniteNumber);
}

/**
 * 对条目数组按需计算激活值（纯函数，不改动输入）。
 *
 * @param {{ entries: readonly object[], atEpochSeconds: number, activationDecayExponent?: number }} input
 * @returns {{ status: 'ok', entries: readonly object[], gaps: readonly [] }
 *   | { status: 'gap', gaps: readonly { code: string, message: string }[] }}
 */
export function activationOfEntries(input = {}) {
  if (!isRecord(input)) {
    throw new XinyunError('INVALID_INPUT', '[memory-activation] activationOfEntries 需要对象入参', {
      stage: 'memory-activation', retryable: false,
    });
  }
  if (!Array.isArray(input.entries)) {
    throw new XinyunError('INVALID_INPUT', '[memory-activation] entries 必须是数组', {
      stage: 'memory-activation', retryable: false,
    });
  }
  const atEpochSeconds = requireAt(input.atEpochSeconds);
  const exponent = input.activationDecayExponent;

  const gaps = [];
  const resolved = new Map();
  const candidates = [];

  for (const [index, entry] of input.entries.entries()) {
    if (!isRecord(entry)) {
      gaps.push(gapOf(MEMORY_ACTIVATION_GAP.ENTRY_INVALID, `第 ${String(index)} 条不是对象 ⇒ 不可算`));
      continue;
    }
    if (isFiniteNumber(entry.activation)) {
      resolved.set(index, entry);
      continue;
    }
    if (!validUseHistory(entry.useEpochSeconds)) {
      gaps.push(gapOf(
        MEMORY_ACTIVATION_GAP.USE_EPOCH_SECONDS_MISSING,
        `条目 ${entryLabel(entry, index)} 缺有限 activation，且 useEpochSeconds 为空或不是有限秒数组 ⇒ 不可算（不顶 0）`,
      ));
      continue;
    }
    candidates.push({ index, entry });
  }

  if (candidates.length > 0 && !isFiniteNumber(exponent)) {
    gaps.push(gapOf(
      MEMORY_ACTIVATION_GAP.ACTIVATION_DECAY_EXPONENT_MISSING,
      `条目缺有限 activation（${String(candidates.length)}/${String(input.entries.length)} 条）且未显式传入有限 activationDecayExponent（d）⇒ 不造激活值`,
    ));
  } else if (candidates.length > 0) {
    const { activationAt } = compiledActivation();
    for (const { index, entry } of candidates) {
      let result;
      try {
        result = activationAt(entry, atEpochSeconds, { activationDecayExponent: exponent });
      } catch (error) {
        gaps.push(gapOf(
          MEMORY_ACTIVATION_GAP.ACTIVATION_COMPUTATION_FAILED,
          `条目 ${entryLabel(entry, index)} 按 compiled activationAt 计算失败：${messageOf(error)} ⇒ 不造激活值`,
        ));
        continue;
      }
      if (!isRecord(result) || result.status !== 'resolved') {
        const reason = isRecord(result) && typeof result.reason === 'string' ? result.reason : 'compiled 未给出原因';
        gaps.push(gapOf(
          MEMORY_ACTIVATION_GAP.ACTIVATION_UNDETERMINED,
          `条目 ${entryLabel(entry, index)} 的激活值未定：${reason} ⇒ 不造激活值`,
        ));
        continue;
      }
      if (!isFiniteNumber(result.value)) {
        gaps.push(gapOf(
          MEMORY_ACTIVATION_GAP.ACTIVATION_UNDETERMINED,
          `条目 ${entryLabel(entry, index)} 的激活值不是有限数 ⇒ 不造激活值`,
        ));
        continue;
      }
      resolved.set(index, { ...entry, activation: result.value });
    }
  }

  if (gaps.length > 0) {
    return { status: MEMORY_ACTIVATION_STATUS.GAP, gaps };
  }

  return {
    status: MEMORY_ACTIVATION_STATUS.OK,
    entries: input.entries.map((entry, index) => resolved.get(index) ?? entry),
    gaps: [],
  };
}

export default {
  MEMORY_ACTIVATION_STATUS,
  MEMORY_ACTIVATION_GAP,
  activationOfEntries,
};
