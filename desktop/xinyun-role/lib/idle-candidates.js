/**
 * lib/idle-candidates.js —— **空闲候选清单：内建 message/diary ＋ 自动发现已装工具**（纯函数 · 不读盘外溢）
 *
 * 口径（2026-12-19 新目标／所有者）：
 *  - 内建两个行为按原件 `app/src/core/idle/behaviors.ts`：
 *      message：一天可多次（本轮做过不再重复）；
 *      diary：下午或晚上／每天最多一篇（材料是否够由模型判，本件不替它判）；
 *  - **自动发现所有已装工具**（选二）：宿主 tools 的 schema/描述清单由调用方注入
 *    （`{name, description, parameters?}`），本件不读宿主、不读 cwd、不执行任何工具；
 *  - **发现自由、执行有同意**：任何非内建工具（第三方／未知）一律 `needsConsent:true`、
 *    `execution:'consent-required'`；不把宿主全部工具暴露为已授权；授权运行态在
 *    `lib/idle-consent.js`（本件不落盘、不读权限文件）；
 *  - 候选结构稳定、可序列化；描述文字脱敏（内部路径／密钥样式一律抹掉），不含内部路径。
 *
 * 数值纪律：日记三条件的数值由显式传入的 `config` 或 `<dataDir>/self-act-config.json` 给，
 * 本件不补默认值；缺配置／非整数／越界 ⇒ 抛（fail-visible）。
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { XinyunError } from './errors.js';
import { capabilityOfToolName } from './idle-capabilities.js';

export const IDLE_CANDIDATE_SCHEMA = 'xinyun-idle-candidates/v1';
export const IDLE_BEHAVIOR_CONFIG_FILE = 'self-act-config.json';

/** 内建候选（唯一清单；`none` 不是候选）。 */
export const BUILTIN_CANDIDATE_IDS = Object.freeze(['message', 'diary']);
export const DAY_PARTS = Object.freeze(['上午', '下午', '晚上']);

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
const charArray = (text) => [...text];

function fail(code, message, detail) {
  throw new XinyunError(code, `[idle-candidates] ${message}`, {
    stage: 'idle-candidates',
    ...(detail === undefined ? {} : { detail }),
  });
}

/**
 * 候选描述／提示词的统一脱敏（不含内部路径／密钥样式；截断防刷屏）。
 * 规则与 `lib/archive-state-view.js:sanitizeText` 同向：抹绝对路径、长十六进制串、常见密钥赋值。
 */
export function sanitizeIdleText(value, maxLength = 200) {
  if (typeof value !== 'string') return '';
  let text = value.replace(/[\u0000-\u001f\u007f]+/gu, ' ');
  text = text.replace(/[A-Za-z]:[\\/][^\s'"）)，。；;]*/gu, '（内部路径）');
  text = text.replace(/(^|[\s'"（(：:，,])[\\/][^\s'"）)，。；;]*/gu, '$1（内部路径）');
  text = text.replace(/\b[0-9a-fA-F]{32,}\b/gu, '（已隐去）');
  text = text.replace(/\b(?:sk|pk|ghp|xoxb|xoxp)[-_][A-Za-z0-9_-]{8,}\b/gu, '（已隐去）');
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/giu, 'Bearer （已隐去）');
  text = text.replace(/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|secret|password|passwd|token|authorization)\s*[:=]\s*[^\s,;]+/giu, '$1=（已隐去）');
  text = text.replace(/\s+/gu, ' ').trim();
  const chars = charArray(text);
  if (chars.length <= maxLength) return text;
  return `${chars.slice(0, Math.max(0, maxLength - 1)).join('')}…`;
}

/** 工具名合法性（只允许稳定标识符；不合格的工具不进候选，由 gaps 如实点名）。 */
export function isSafeToolName(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,100}$/u.test(value);
}

function requireToolName(value, where) {
  if (typeof value !== 'string') fail('INVALID_INPUT', `${where} 必须是非空字符串`);
  const name = value.trim();
  if (!isSafeToolName(name)) {
    fail('INVALID_INPUT', `${where} 不是合法工具名（只认 [A-Za-z0-9_.:-]，长度 1–100）：${sanitizeIdleText(name, 60) || '（空）'}`);
  }
  return name;
}

/* ────────────────────────── 配置（日记三条件前两条的数值） ────────────────────────── */

function integerOf(value, path, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    fail('INVALID_INPUT', `${path} 必须是 [${String(min)}, ${String(max)}] 内的整数（实得 ${JSON.stringify(value) ?? 'undefined'}；不补默认值）`);
  }
  return value;
}

/** 校验并规范化行为配置（形状与 `core/idle/behaviors.ts:parseSelfActBehaviorConfig` 同口径）。 */
export function validateIdleBehaviorConfig(parsed) {
  if (!isRecord(parsed)) fail('INVALID_INPUT', `${IDLE_BEHAVIOR_CONFIG_FILE} 必须是对象`);
  const diary = parsed.diary;
  if (!isRecord(diary)) fail('INVALID_INPUT', `${IDLE_BEHAVIOR_CONFIG_FILE} 缺 diary 段`);
  const config = {
    diary: {
      afternoonStartHour: integerOf(diary.afternoonStartHour, `${IDLE_BEHAVIOR_CONFIG_FILE} diary.afternoonStartHour`, 0, 24),
      eveningStartHour: integerOf(diary.eveningStartHour, `${IDLE_BEHAVIOR_CONFIG_FILE} diary.eveningStartHour`, 0, 24),
      dayOffsetHours: integerOf(diary.dayOffsetHours, `${IDLE_BEHAVIOR_CONFIG_FILE} diary.dayOffsetHours`, -12, 14),
      maxDiariesPerDay: integerOf(diary.maxDiariesPerDay, `${IDLE_BEHAVIOR_CONFIG_FILE} diary.maxDiariesPerDay`, 1, 10),
    },
  };
  if (!(config.diary.afternoonStartHour < config.diary.eveningStartHour)) {
    fail('INVALID_INPUT', `${IDLE_BEHAVIOR_CONFIG_FILE}：下午起点必须早于晚上起点（实得 ${String(config.diary.afternoonStartHour)}／${String(config.diary.eveningStartHour)}）`);
  }
  return config;
}

/** 解析行为配置：显式 `config` 对象优先；否则从显式 `dataDir/self-act-config.json` 读（坏文件 fail-visible）。 */
function resolveBehaviorConfig(input) {
  if (input.config !== undefined) return validateIdleBehaviorConfig(input.config);
  const dataDir = isNonEmptyText(input.dataDir) ? input.dataDir.trim() : '';
  if (dataDir === '') {
    fail('INVALID_INPUT', '候选判定需要显式 config 或 dataDir（不允许依赖 cwd／不补默认值）');
  }
  const file = join(dataDir, IDLE_BEHAVIOR_CONFIG_FILE);
  if (!existsSync(file)) {
    fail('FILE_MISSING', `行为配置缺失：${IDLE_BEHAVIOR_CONFIG_FILE} 不在显式 dataDir 中`);
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
  } catch (error) {
    fail('FILE_CORRUPT', `行为配置不是合法 JSON（${IDLE_BEHAVIOR_CONFIG_FILE}）：${messageOf(error)}`);
  }
  return validateIdleBehaviorConfig(parsed);
}

/* ────────────────────────── 内建行为（时段／每日上限） ────────────────────────── */

/** 此刻当地小时（0–23；offset 注入，不读系统时区）。 */
export function localHourOf(now, offsetHours) {
  if (!isFiniteNumber(now)) fail('INVALID_INPUT', `now 必须是有限数（实得 ${JSON.stringify(now) ?? 'undefined'}）`);
  if (!isFiniteNumber(offsetHours)) fail('INVALID_INPUT', `offsetHours 必须是有限数（实得 ${JSON.stringify(offsetHours) ?? 'undefined'}）`);
  return (((Math.floor(now / 3600) + offsetHours) % 24) + 24) % 24;
}

/** 此刻属于上午／下午／晚上。 */
export function dayPartOf(now, config) {
  const hour = localHourOf(now, config.diary.dayOffsetHours);
  if (hour < config.diary.afternoonStartHour) return '上午';
  return hour < config.diary.eveningStartHour ? '下午' : '晚上';
}

/** 当地日键 `YYYY-MM-DD`（按注入偏移；与日记文件名口径一致）。 */
export function localDayKeyOf(now, offsetHours) {
  if (!isFiniteNumber(now)) fail('INVALID_INPUT', `now 必须是有限数（实得 ${JSON.stringify(now) ?? 'undefined'}）`);
  return new Date((now + offsetHours * 3600) * 1000).toISOString().slice(0, 10);
}

/** 今天写过几篇（显式 `diariesToday` 优先；否则按显式 runtimeDir 的日记文件是否存在数，不建目录、不写盘）。 */
function diariesTodayOf(input, config) {
  if (input.diariesToday !== undefined) {
    if (!Number.isInteger(input.diariesToday) || input.diariesToday < 0) {
      fail('INVALID_INPUT', `diariesToday 必须是 ≥0 的整数（实得 ${JSON.stringify(input.diariesToday)}）`);
    }
    return input.diariesToday;
  }
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  if (runtimeDir === '') {
    fail('INVALID_INPUT', '候选判定需要显式 diariesToday（或显式 runtimeDir 供只读计数；不按 0 顶）');
  }
  const dayKey = localDayKeyOf(input.now, config.diary.dayOffsetHours);
  const diaryDir = join(runtimeDir, 'diary');
  if (!existsSync(diaryDir)) return 0;
  return existsSync(join(diaryDir, `${dayKey}.md`)) ? 1 : 0;
}

/* ────────────────────────── 自动发现已装工具 ────────────────────────── */

/**
 * 从宿主 tools 清单发现已装能力（纯函数；不执行、不授权）。
 * 接受 `{name, description?, parameters?}` 数组；不合格条目跳过并记 gaps（可见，不静默）。
 * 返回的每一项一律 `needsConsent:true` / `execution:'consent-required'`（发现自由、执行有同意）。
 */
export function discoverIdleCapabilities(tools) {
  if (tools === undefined || tools === null) {
    return { items: [], gaps: ['未传入宿主已装工具清单：本次只列内建候选'] };
  }
  if (!Array.isArray(tools)) {
    fail('INVALID_INPUT', 'tools 必须是数组（{name, description?, parameters?} 清单）');
  }
  const items = [];
  const gaps = [];
  const seen = new Set();
  for (const [index, raw] of tools.entries()) {
    if (!isRecord(raw)) {
      gaps.push(`tools[${String(index)}] 不是对象 ⇒ 跳过`);
      continue;
    }
    const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!isSafeToolName(rawName)) {
      gaps.push(`tools[${String(index)}] 工具名不合法（${sanitizeIdleText(rawName, 40) || '（空）'}）⇒ 跳过`);
      continue;
    }
    if (seen.has(rawName)) {
      gaps.push(`工具 ${rawName} 重复出现 ⇒ 只保留第一项`);
      continue;
    }
    seen.add(rawName);
    const rawDescription = typeof raw.description === 'string' ? raw.description : '';
    items.push({
      name: rawName,
      description: sanitizeIdleText(rawDescription, 200),
      // 同时接受宿主原始 parameters 与 loop-bridge 保存的脱敏 hasParameters 标记。
      hasParameters: raw.parameters !== undefined || raw.hasParameters === true,
      needsConsent: true,
      execution: 'consent-required',
    });
  }
  items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { items, gaps };
}

/**
 * 生成某一刻的空闲候选清单（纯函数 · 不写盘 · 不执行）。
 *
 * @param {object} input
 * @param {number} input.now 此刻（epoch 秒）
 * @param {object} [input.config] 显式行为配置（否则读 `<dataDir>/self-act-config.json`）
 * @param {string} [input.dataDir] 显式数据目录
 * @param {number} [input.diariesToday] 今天已写日记数（缺省由 runtimeDir 只读计数）
 * @param {string} [input.runtimeDir] 显式档案运行目录（只读日记是否存在）
 * @param {readonly string[]} [input.performed] 本轮已经做过的候选 id（问过的不再重复）
 * @param {readonly object[]} [input.tools] 宿主已装工具 schema/描述清单（自动发现）
 */
export function buildIdleCandidates(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'buildIdleCandidates 需要对象入参');
  const now = input.now;
  if (!isFiniteNumber(now)) fail('INVALID_INPUT', `now 必须是有限数（epoch 秒；实得 ${JSON.stringify(now) ?? 'undefined'}）`);
  const config = resolveBehaviorConfig(input);
  const dayPart = dayPartOf(now, config);
  const diariesToday = diariesTodayOf(input, config);
  let performed = [];
  if (input.performed !== undefined) {
    if (!Array.isArray(input.performed) || input.performed.some((id) => typeof id !== 'string')) {
      fail('INVALID_INPUT', 'performed 必须是字符串数组');
    }
    performed = [...input.performed];
  }
  const maxDiaries = config.diary.maxDiariesPerDay;

  const messageAvailable = !performed.includes('message');
  const message = {
    id: 'message',
    name: 'message',
    kind: 'builtin',
    label: '给他发消息',
    description: '一条或几条，像平时说话那样（他不在，但说了他回来会看到）。',
    available: messageAvailable,
    needsConsent: false,
    execution: messageAvailable ? 'direct' : 'unavailable',
    reason: messageAvailable ? '一天可多次（#70②）' : '本轮已经发过消息（问过的不再重复）',
  };

  const diaryDone = performed.includes('diary');
  const diaryTimeOk = dayPart !== '上午';
  const diaryQuotaOk = diariesToday < maxDiaries;
  const diaryAvailable = !diaryDone && diaryTimeOk && diaryQuotaOk;
  const diaryReason = diaryDone
    ? '本轮已经写过日记（问过的不再重复）'
    : dayPart === '上午'
      ? `现在是上午（当地 ${String(localHourOf(now, config.diary.dayOffsetHours))} 时 < ${String(config.diary.afternoonStartHour)} 时）⇒ 日记只在下午或晚上写`
      : diariesToday >= maxDiaries
        ? `今天已经写过 ${String(diariesToday)} 篇（上限 ${String(maxDiaries)} 篇／天）⇒ 不再写`
        : '下午或晚上、今天还没写、材料是否够由模型判';
  const diary = {
    id: 'diary',
    name: 'diary',
    kind: 'builtin',
    label: '写日记',
    description: '一条，只给自己看（不对外展示）。',
    available: diaryAvailable,
    needsConsent: false,
    execution: diaryAvailable ? 'direct' : 'unavailable',
    reason: diaryReason,
  };

  const discovered = discoverIdleCapabilities(input.tools);
  const capabilities = discovered.items.map((item) => {
    const capability = capabilityOfToolName(item.name);
    return {
      id: item.name,
      name: item.name,
      kind: 'capability',
      label: item.name,
      capabilityId: capability.capabilityId,
      capabilityLabel: capability.label,
      capabilityMapped: capability.mapped,
      description: item.description,
      hasParameters: item.hasParameters,
      available: true,
      needsConsent: true,
      execution: 'consent-required',
      reason: '已安装的外部/第三方能力：发现自由，但需先以角色身份征得用户同意，当前不能直接执行',
    };
  });
  const candidates = [message, diary, ...capabilities];
  const available = candidates.filter((candidate) => candidate.available).map((candidate) => candidate.id);
  const gaps = [...discovered.gaps];
  return {
    schema: IDLE_CANDIDATE_SCHEMA,
    now,
    dayPart,
    diariesToday,
    candidates,
    available,
    cap: available.length,
    gaps,
    reason: `时段 ${dayPart}；候选 ${available.length === 0 ? '（无）' : available.join('／')}（内建 2 项＋已装工具 ${String(capabilities.length)} 项；第三方能力需先征得用户同意）`,
  };
}

export default {
  IDLE_CANDIDATE_SCHEMA,
  BUILTIN_CANDIDATE_IDS,
  DAY_PARTS,
  buildIdleCandidates,
  dayPartOf,
  discoverIdleCapabilities,
  isSafeToolName,
  localDayKeyOf,
  localHourOf,
  sanitizeIdleText,
  validateIdleBehaviorConfig,
};
