/**
 * lib/idle-outbox-material.js —— 下一轮普通对话的只读材料：空闲时主动说过的话
 *
 * 口径：
 *  - 只读 `<runtimeDir>/xinyun/idle-outbox.json`（复用 idle-wake-wire.loadIdleOutbox）与既有
 *    `turns/<n>.json` 顶层 `at`（最近一次已提交用户回合时刻）；不写 outbox、不建新文件/新状态。
 *  - 只取 `kind === 'message'` 且 `at` 严格晚于最近回合 at 的条目（晚于最近用户回合 = 空闲期间说的）；
 *    没有任何回合文件/最近回合读不到时采用保守口径：只取 `status === 'pending'` 的 message，
 *    且仍只保留最近 5 条（不重复注入全部历史）。
 *  - 组装只读参考块：每条经 sanitizeIdleText 脱敏并截断到 ≤200 字符，最多 5 条；
 *    明确说明这些是「你已经对他说过的话，不是待办、不是新动作；不要重复宣告，用户可能正在回应」。
 *  - 坏 outbox / 读取异常不抛、不阻断普通回合：返回空 text + 脱敏 gap。
 */
import { join } from 'node:path';

import { NODE_IO, readJsonFile } from '../../../app/dist/core/cache/atomic.js';
import { xinyunPaths } from './archive-store.js';
import { sanitizeIdleText } from './idle-candidates.js';
import { loadSync } from './lazy-load.js';

export const IDLE_OUTBOX_MATERIAL_MAX_MESSAGES = 5;
export const IDLE_OUTBOX_MATERIAL_MAX_CHARS = 200;
export const IDLE_OUTBOX_MATERIAL_HEADER = '【你先前空闲时主动对他说过的话（只读材料）】';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

function sanitizeGap(text, maxLength = 180) {
  return sanitizeIdleText(String(text ?? ''), maxLength) || '文件损坏或形状不合法';
}

/**
 * 读最近一次已提交用户回合（turns/<n>.json，n>=1）的顶层 `at`（epoch 秒）。
 * 只读、不抛；缺 turns/、无回合、最近回合文件损坏或 at 非有限数 → `at: null`（由调用方走保守口径）。
 * @returns {{at: number|null, turn: number|null, reason: string|null}}
 */
export function readLatestTurnAt(input = {}) {
  const runtimeDir = typeof input?.runtimeDir === 'string' ? input.runtimeDir.trim() : '';
  const io = input?.io ?? NODE_IO;
  if (runtimeDir === '') return { at: null, turn: null, reason: 'runtime-dir-missing' };
  const turnsDir = xinyunPaths(runtimeDir).turnsDir;
  let names;
  try {
    if (!io.existsSync(turnsDir)) return { at: null, turn: null, reason: 'turns-missing' };
    names = io.readdirSync(turnsDir)
      .map((entry) => (typeof entry === 'string' ? entry : entry?.name))
      .filter((name) => typeof name === 'string' && /^\d+\.json$/u.test(name))
      .map((name) => ({ name, turn: Number.parseInt(name, 10) }))
      .filter((item) => Number.isInteger(item.turn) && item.turn >= 1)
      .sort((a, b) => b.turn - a.turn);
  } catch {
    return { at: null, turn: null, reason: 'turns-unreadable' };
  }
  if (names.length === 0) return { at: null, turn: null, reason: 'no-turn' };
  const latest = names[0];
  try {
    const raw = readJsonFile(join(turnsDir, latest.name), io);
    if (isRecord(raw) && isFiniteNumber(raw.at)) {
      return { at: raw.at, turn: Number.isInteger(raw.turn) ? raw.turn : latest.turn, reason: null };
    }
  } catch { /* 最近回合读不出来：保守口径，不猜旧的回合时间 */ }
  return { at: null, turn: latest.turn, reason: 'latest-turn-unreadable' };
}

/**
 * 构造「空闲时主动说过的话」只读提示词材料。
 * @param {{runtimeDir: string, io?: typeof NODE_IO}} input
 * @returns {{status:'ok'|'missing'|'corrupt'|'error', text: string, count: number, total: number,
 *            conservative: boolean, lastTurnAt: number|null, gap: string|null}}
 */
export function buildIdleOutboxMaterial(input = {}) {
  const runtimeDir = typeof input?.runtimeDir === 'string' ? input.runtimeDir.trim() : '';
  const io = input?.io ?? NODE_IO;
  const base = {
    status: 'missing',
    text: '',
    count: 0,
    total: 0,
    conservative: false,
    lastTurnAt: null,
    gap: null,
  };
  if (runtimeDir === '') {
    return { ...base, status: 'error', gap: '空闲主动消息 outbox 读取跳过：runtimeDir 未显式提供' };
  }
  let loaded;
  try {
    loaded = loadSync('./idle-wake-wire.js').loadIdleOutbox({ runtimeDir, io });
  } catch (error) {
    return {
      ...base,
      status: 'error',
      gap: `空闲主动消息 outbox 读取失败（本轮不注入）：${sanitizeGap(messageOf(error))}`,
    };
  }
  if (loaded === null || loaded.status === 'missing') return base;
  if (loaded.status !== 'ok' || !isRecord(loaded.state) || !Array.isArray(loaded.state.entries)) {
    return {
      ...base,
      status: 'corrupt',
      gap: `空闲主动消息 outbox 损坏（本轮不注入普通回合）：${sanitizeGap(loaded?.error?.message ?? '文件损坏或形状不合法')}`,
    };
  }

  const turn = readLatestTurnAt({ runtimeDir, io });
  const conservative = turn.at === null;
  const candidates = [];
  for (const entry of loaded.state.entries) {
    if (!isRecord(entry) || entry.kind !== 'message') continue;
    if (!Array.isArray(entry.messages) || !isFiniteNumber(entry.at)) continue;
    if (conservative) {
      // 读不到最近回合时间：保守只取仍未消费的 pending（不把历史全部注入）。
      if (entry.status !== 'pending') continue;
    } else if (!(entry.at > turn.at)) {
      continue; // 早于/等于最近回合的话不再注入
    }
    for (const message of entry.messages) {
      if (typeof message !== 'string') continue;
      const clean = sanitizeIdleText(message, IDLE_OUTBOX_MATERIAL_MAX_CHARS);
      if (clean === '') continue;
      candidates.push({ at: entry.at, order: candidates.length, text: clean });
    }
  }
  if (candidates.length === 0) {
    return { ...base, status: 'ok', conservative, lastTurnAt: turn.at };
  }
  candidates.sort((a, b) => (a.at - b.at) || (a.order - b.order));
  const kept = candidates.slice(-IDLE_OUTBOX_MATERIAL_MAX_MESSAGES);
  const lines = [
    IDLE_OUTBOX_MATERIAL_HEADER,
    '下面这些是你在空闲时主动对他说过的话（只读参考，不是他刚发来的新消息），只是让你知道自己先前说过什么：',
    `- 它们是你已经对他说过的话：不是待办，也不是新动作；不要重复宣告，也不要当成新任务去做——用户可能正在回应它们。`,
    ...kept.map((item) => `- ${item.text}`),
  ];
  return {
    ...base,
    status: 'ok',
    text: lines.join('\n'),
    count: kept.length,
    total: candidates.length,
    conservative,
    lastTurnAt: turn.at,
  };
}

export default { buildIdleOutboxMaterial, readLatestTurnAt };
