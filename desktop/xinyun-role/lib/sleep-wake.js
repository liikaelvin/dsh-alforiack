/**
 * lib/sleep-wake.js —— 世界侧 sleep/wake 事件记账 ＋ 醒来触发记忆库睡眠巩固（只做函数层）
 *
 * 口径（DECISIONS-xinyun #56–#60，memory-v2-structure §十）：
 *  - 世界侧发两条事实事件：`world.sleep` / `world.wake`；记忆侧只接收并记账，不自己判时机；
 *    没有独立「潜意识库」，也不存在「长睡眠」；冬眠是另一件事，本件不碰；
 *  - 落点固定 `<runtimeDir>/xinyun/sleep-wake.json`（显式 runtimeDir；不读 cwd）：
 *      { schema:'xinyun-sleep-wake/v1', version:1,
 *        phase:'awake'|'drowsy'|'asleep'|'waking', sleeping:boolean, since, lastSleepAt,
 *        lastWakeAt, events:[{type:'sleep'|'wake', at, recordedAt}] 最近少量,
 *        // P2g 可选字段（新事件写入；旧状态缺失时不补造/不改写，读取报 gap）
 *        sleepPressure?: 0..1, sleepDebt?: 0..1, pressureAt?: epoch秒,
 *        sleepOnset?: 'natural'|'forced'|'request'|null,
 *        wakeKind?: 'natural'|'woken'|null,
 *        bandBeforeWake?: 1..6|null,
 *        // P3d 可选：当前睡眠档位（asleep 时 4–6；醒来/入睡清为 null，旧缺省不造）
 *        wakeBand?: 1..6|null }
 *    P2g：事件/requestSleep 用 P2f 纯函数（`lib/sleep-pressure.js`，CONSTRUCTED_BASELINE）
 *    推进压力/债并记录来源；同一状态文件、不写真实档案、不新增 timer/第二状态文件；
 *    旧状态缺字段时结果/读数明确 gap，不按 0 或固定 16h/8h 顶。
 *    `phase` 是 v0 再创作第一层的唯一角色睡眠运行态；`sleeping` 仅为兼容字段且只在
 *    `phase==='asleep'` 时为 true；旧文件缺 `phase` 时按 sleeping 兼容推导
 *    （true→asleep，false→awake），坏值/未知 phase/phase 与 sleeping 不一致 fail-visible；
 *    原子写（compiled writeJsonAtomic）；坏文件 fail-visible（抛 FILE_CORRUPT，不覆盖、不重置）；
 *    合法转换：awake→drowsy、awake/drowsy/waking→asleep、asleep→waking、waking→awake；
 *    只在 asleep 时收到 world.wake 才返回 `woke:true`；重复 sleep/wake 幂等且可见；
 *    `requestSleep` 是角色/插件请求入口（非世界事件）：按同一转换表进入 asleep，已 asleep 幂等；
 *    单条事件记 `requestedBy:'character'` 与可选 `reason`，不调 `recordWorldSleep` 防双账；
 *    这不是新记忆／角色真相；不接旧六档觉醒度（另由 lib/awareness.js 纯函数层复用）／旧 activation／长睡眠；
 *  - `applySleepConsolidation` 只读 `<runtimeDir>/memory.json` 现有条目（经 memory-store 读口）：
 *      缺文件 ⇒ missing/gap；条目无有限 `activation` 时，若显式提供有限 `activationDecayExponent`（d）
 *      且 `useEpochSeconds` 有效，则经 `lib/memory-activation.js` 调 compiled `activationAt`
 *      按原公式计算；缺 d／数据坏／结果未定仍 ⇒ `ACTIVATION_MISSING` gap 不写不造；
 *      已有有限 `activation` 的条目原样保留、不重算；计算出的 activation 只用于本次巩固与 outcome，
 *      写回的 `library` 不新增 `activation` 字段（缺该字段的条目保持原形状）；
 *      缺 `isHighIntensity` / `strengthenFactor` / `attenuateFactor` ⇒ `CONSOLIDATION_PARAMS_MISSING`
 *      gap 不写；参数齐全才通过 lazy-load 调 compiled `simulateSleepConsolidation`（不复制算法），
 *      返回 outcome（strengthenedIds/attenuatedIds/untouchedIds/changes/triggerNote）；
 *      提供 `writeMemory(library, outcome)` 且确有变化才调用一次，否则只返回可写结果；
 *      不新增第二记忆库；
 *  - `worldWakeAndConsolidate`：recordWorldWake；只有 `woke === true` 且有激活/参数/写口才执行巩固，
 *      否则返回结构化结果（woke、consolidation status/gaps）；不调模型、不新增定时器。
 *  - P2k：只有自然来源世界事件喂 C 层：`recordWorldSleep` 且 `sleepOnset==='natural'`、或
 *      `recordWorldWake` 且 `wakeKind==='natural'` 时，在写入前用
 *      `updateCircadianState({state: state.circadian, samples:[{at, natural:true}]})` 更新同一状态文件的
 *      可选 `circadian` 字段，与事件同一次原子写（单一 `sleep-wake.json`、不写第二状态文件）；
 *      `requestSleep`/`sleepOnset:'request'`/`forced`/`wakeKind:'woken'` 不新增样本、不动已有 circadian；
 *      坏 circadian 经 `validateSleepWakeState` 或 update 失败均 fail-visible（`FILE_CORRUPT`）不覆盖/不写半状态。
 */
import { join } from 'node:path';

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { readMemoryLibrary } from './memory-store.js';
import { activationOfEntries, MEMORY_ACTIVATION_STATUS } from './memory-activation.js';
import { loadSync } from './lazy-load.js';
import { AWARENESS_BASELINE, AWARENESS_BASELINE_SOURCE, awarenessConfigForEnergy } from './awareness-baseline.js';
import { computeAwarenessReading } from './awareness.js';
import { inertiaResidualOf, SLEEP_INERTIA_SOURCE } from './sleep-inertia.js';
import {
  advanceSleepPressure,
  dynamicSleepGuardsOf,
  sleepDebtAfterSleep,
  sleepDebtAfterWake,
  SLEEP_PRESSURE_GAP,
  SLEEP_PRESSURE_SOURCE,
} from './sleep-pressure.js';
import {
  AWARENESS_INPUT_GAP,
  subjectOfUserPresence,
  subjectSamplesFromChatLog,
  axisValuesOfSnapshot,
  awarenessOffsetsOfSnapshot,
} from './awareness-inputs.js';
import { circadianSleepPropensityOf, updateCircadianState } from './circadian.js';

export const SLEEP_WAKE_SCHEMA = 'xinyun-sleep-wake/v1';
export const SLEEP_WAKE_VERSION = 1;
export const SLEEP_WAKE_FILE = 'sleep-wake.json';
export const SLEEP_WAKE_RELATIVE = `xinyun/${SLEEP_WAKE_FILE}`;
export const SLEEP_WAKE_EVENT_LIMIT = 16;

export const SLEEP_PHASE = Object.freeze({
  AWAKE: 'awake',
  DROWSY: 'drowsy',
  ASLEEP: 'asleep',
  WAKING: 'waking',
});
export const SLEEP_PHASES = Object.freeze(Object.values(SLEEP_PHASE));
export const SLEEP_PHASE_TRANSITIONS = Object.freeze({
  awake: Object.freeze(['drowsy', 'asleep']),
  drowsy: Object.freeze(['asleep']),
  asleep: Object.freeze(['waking']),
  waking: Object.freeze(['awake', 'asleep']),
});
export const SLEEP_PHASE_TEXT = Object.freeze({
  awake: '醒着',
  drowsy: '困了，仍能说话',
  asleep: '睡着',
  waking: '刚醒，带着睡眠惯性',
});

export const SLEEP_CONSOLIDATION_SCHEMA = 'xinyun-sleep-consolidation/v1';
export const WORLD_WAKE_CONSOLIDATE_SCHEMA = 'xinyun-world-wake-consolidate/v1';
export const AWARENESS_READING_SCHEMA = 'xinyun-awareness-reading/v1';

/** P2g 入眠/醒来来源标签（状态文件值；与 P2f 纯常量不同：入眠请求固定记 'request'）。 */
export const SLEEP_ONSET_KINDS = Object.freeze(['natural', 'forced', 'request']);
export const WAKE_KINDS = Object.freeze(['natural', 'woken']);
export const SLEEP_WAKE_GAP = Object.freeze({
  SLEEP_ONSET_MISSING: 'SLEEP_ONSET_MISSING',
  WAKE_KIND_MISSING: 'WAKE_KIND_MISSING',
  SLEEP_PRESSURE_FIELDS_MISSING: 'SLEEP_PRESSURE_FIELDS_MISSING',
  SLEEP_PRESSURE_INITIALIZED: 'SLEEP_PRESSURE_INITIALIZED',
  BAND_BEFORE_WAKE_MISSING: 'BAND_BEFORE_WAKE_MISSING',
  WAKE_ENERGY_MISSING: 'WAKE_ENERGY_MISSING',
  SLEEP_WAKE_NOT_ASLEEP: 'SLEEP_WAKE_NOT_ASLEEP',
  WAKE_BAND_INITIAL_CONSTRUCTED: 'WAKE_BAND_INITIAL_CONSTRUCTED',
});

/** 觉醒度读数仍然缺的真实输入 Provider（明示 gap，不静默把构造值当真实）。 */
export const AWARENESS_READING_GAP = Object.freeze({
  SUBJECT_MAPPING_CONSTRUCTED: 'SUBJECT_MAPPING_CONSTRUCTED',
  SUBJECT_EXPLICIT_NOT_DISTRIBUTION: 'SUBJECT_EXPLICIT_NOT_DISTRIBUTION',
  OFFSETS_CONSTRUCTED: 'OFFSETS_CONSTRUCTED',
  CREED_OFFSET_NOT_WIRED: 'CREED_OFFSET_NOT_WIRED',
  EMOTION_INPUT_GAP: 'EMOTION_INPUT_GAP',
  ENV_SENSITIVITY_SCALED: 'ENV_SENSITIVITY_SCALED',
  ENV_SENSITIVITY_AXIS_MISSING: 'ENV_SENSITIVITY_AXIS_MISSING',
  INERTIA_NOT_FROM_MODEL: 'INERTIA_NOT_FROM_MODEL',
  INERTIA_CONSTRUCTED: 'INERTIA_CONSTRUCTED',
  BAND_BEFORE_WAKE_MISSING: 'BAND_BEFORE_WAKE_MISSING',
  BAND_BEFORE_WAKE_UNKNOWN: 'BAND_BEFORE_WAKE_UNKNOWN',
  AWAKENED_SECONDS_MISSING: 'AWAKENED_SECONDS_MISSING',
  ENERGY_AXIS_MISSING: 'ENERGY_AXIS_MISSING',
  SLEEP_PRESSURE_MISSING: 'SLEEP_PRESSURE_MISSING',
  SLEEP_DEBT_MISSING: 'SLEEP_DEBT_MISSING',
  PRESSURE_AT_MISSING: 'PRESSURE_AT_MISSING',
  PRESSURE_AT_AFTER_NOW: 'PRESSURE_AT_AFTER_NOW',
  SLEEP_ONSET_MISSING: 'SLEEP_ONSET_MISSING',
  WAKE_KIND_MISSING: 'WAKE_KIND_MISSING',
  WAKE_ENERGY_MISSING: 'WAKE_ENERGY_MISSING',
  SLEEP_GUARDS_CONSTRUCTED: 'SLEEP_GUARDS_CONSTRUCTED',
  CIRCADIAN_PRIOR_CONSTRUCTED: 'CIRCADIAN_PRIOR_CONSTRUCTED',
});

export const SLEEP_CONSOLIDATION_GAP = Object.freeze({
  MEMORY_FILE_MISSING: 'MEMORY_FILE_MISSING',
  ACTIVATION_MISSING: 'ACTIVATION_MISSING',
  CONSOLIDATION_PARAMS_MISSING: 'CONSOLIDATION_PARAMS_MISSING',
  CONSOLIDATION_UNDETERMINED: 'CONSOLIDATION_UNDETERMINED',
  WAKE_NOT_TRIGGERED: 'WAKE_NOT_TRIGGERED',
  WRITE_MEMORY_MISSING: 'WRITE_MEMORY_MISSING',
});

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const messageOf = (error) => (error instanceof Error ? error.message : String(error));

const compiledSleepConsolidation = () => loadSync('../../../app/dist/core/memory/sleep-consolidation.js');

function fail(code, message, detail) {
  throw new XinyunError(code, `[sleep-wake] ${message}`, {
    stage: 'sleep-wake',
    ...(detail === undefined ? {} : { detail }),
  });
}

function corrupt(message) {
  throw new XinyunError('FILE_CORRUPT', `[sleep-wake] 睡眠记账文件损坏（${SLEEP_WAKE_RELATIVE}）：${message}`, {
    stage: 'sleep-wake',
  });
}

function requireRuntimeDir(value) {
  if (!isNonEmptyText(value)) fail('INVALID_INPUT', 'runtimeDir 必须显式传入（不允许依赖 cwd）');
  return value.trim();
}

function requireDataDir(value) {
  if (!isNonEmptyText(value)) fail('INVALID_INPUT', 'dataDir 必须显式传入（不允许依赖 cwd）');
  return value.trim();
}

function requireTime(value, name) {
  if (!isFiniteNumber(value) || value < 0) {
    fail('INVALID_INPUT', `${name} 必须是 ≥0 的有限 epoch 秒（实得 ${JSON.stringify(value) ?? 'undefined'}）`);
  }
  return value;
}

/** 显式路径（不依赖 cwd）。 */
export function sleepWakePath(runtimeDir) {
  return join(requireRuntimeDir(runtimeDir), 'xinyun', SLEEP_WAKE_FILE);
}

/** 合法睡眠相位纯判断（单一转换表；非法值一律 false）。 */
export function isSleepPhase(value) {
  return typeof value === 'string' && SLEEP_PHASES.includes(value);
}

/** 旧文件缺 phase 的兼容推导：sleeping true→asleep，false→awake。 */
export function sleepPhaseOfSleepingFlag(sleeping) {
  return sleeping === true ? SLEEP_PHASE.ASLEEP : SLEEP_PHASE.AWAKE;
}

/** 相位转换是否合法（纯函数，不读文件）。 */
export function canTransitionSleepPhase(from, to) {
  if (!isSleepPhase(from) || !isSleepPhase(to)) return false;
  return SLEEP_PHASE_TRANSITIONS[from].includes(to);
}

/** 相位人话文本（UI/提示词/读数共用，单一来源）。 */
export function sleepPhaseText(phase) {
  return isSleepPhase(phase) ? SLEEP_PHASE_TEXT[phase] : '未知';
}

/** 初始空状态（醒着、未睡；唯一初始形状）。 */
export function emptySleepWakeState() {
  return {
    schema: SLEEP_WAKE_SCHEMA,
    version: SLEEP_WAKE_VERSION,
    phase: SLEEP_PHASE.AWAKE,
    sleeping: false,
    since: null,
    lastSleepAt: null,
    lastWakeAt: null,
    events: [],
  };
}

function nullableTime(value, field) {
  if (value === null) return null;
  if (!isFiniteNumber(value) || value < 0) corrupt(`${field} 必须是 null 或 ≥0 的有限 epoch 秒`);
  return value;
}

/** 校验睡眠记账状态（坏形状/未知 schema/未知版本 ⇒ 抛，不补默认、不静默清空）。 */
export function validateSleepWakeState(raw) {
  if (!isRecord(raw)) corrupt('顶层不是 JSON 对象');
  if (raw.schema !== SLEEP_WAKE_SCHEMA) {
    corrupt(`schema 不符（收到 ${JSON.stringify(raw.schema) ?? 'undefined'}，期望 ${SLEEP_WAKE_SCHEMA}）`);
  }
  if (raw.version !== SLEEP_WAKE_VERSION) {
    corrupt(`version 不符（收到 ${JSON.stringify(raw.version) ?? 'undefined'}，期望 ${String(SLEEP_WAKE_VERSION)}）`);
  }
  if (typeof raw.sleeping !== 'boolean') corrupt('sleeping 必须是布尔值');
  let phase;
  if (raw.phase === undefined) {
    phase = sleepPhaseOfSleepingFlag(raw.sleeping);
  } else if (!isSleepPhase(raw.phase)) {
    corrupt(`phase 必须是 awake/drowsy/asleep/waking 之一（收到 ${JSON.stringify(raw.phase) ?? 'undefined'}）`);
  } else {
    phase = raw.phase;
    if (raw.sleeping !== (phase === SLEEP_PHASE.ASLEEP)) {
      corrupt(`sleeping 必须与 phase 一致（仅 asleep 为 true；收到 phase=${phase}, sleeping=${String(raw.sleeping)}）`);
    }
  }
  const since = nullableTime(raw.since, 'since');
  const lastSleepAt = nullableTime(raw.lastSleepAt, 'lastSleepAt');
  const lastWakeAt = nullableTime(raw.lastWakeAt, 'lastWakeAt');

  // P2g 可选字段：旧状态缺失时不在返回值里补造 key（读取/awareness 明确 gap）；坏值 fail-visible。
  const optionalPressure = {};
  if (raw.sleepPressure !== undefined) {
    if (!isFiniteNumber(raw.sleepPressure) || raw.sleepPressure < 0 || raw.sleepPressure > 1) {
      corrupt('sleepPressure 必须是 0..1 的有限数');
    }
    optionalPressure.sleepPressure = raw.sleepPressure;
  }
  if (raw.sleepDebt !== undefined) {
    if (!isFiniteNumber(raw.sleepDebt) || raw.sleepDebt < 0 || raw.sleepDebt > 1) {
      corrupt('sleepDebt 必须是 0..1 的有限数');
    }
    optionalPressure.sleepDebt = raw.sleepDebt;
  }
  if (raw.pressureAt !== undefined) {
    if (!isFiniteNumber(raw.pressureAt) || raw.pressureAt < 0) {
      corrupt('pressureAt 必须是 ≥0 的有限 epoch 秒');
    }
    optionalPressure.pressureAt = raw.pressureAt;
  }
  if (raw.sleepOnset !== undefined) {
    if (raw.sleepOnset !== null && !SLEEP_ONSET_KINDS.includes(raw.sleepOnset)) {
      corrupt(`sleepOnset 必须是 null 或 ${SLEEP_ONSET_KINDS.join('/')} 之一`);
    }
    optionalPressure.sleepOnset = raw.sleepOnset;
  }
  if (raw.wakeKind !== undefined) {
    if (raw.wakeKind !== null && !WAKE_KINDS.includes(raw.wakeKind)) {
      corrupt(`wakeKind 必须是 null 或 ${WAKE_KINDS.join('/')} 之一`);
    }
    optionalPressure.wakeKind = raw.wakeKind;
  }
  if (raw.bandBeforeWake !== undefined) {
    if (raw.bandBeforeWake !== null
      && (!Number.isInteger(raw.bandBeforeWake) || raw.bandBeforeWake < 1 || raw.bandBeforeWake > 6)) {
      corrupt('bandBeforeWake 必须是 null 或 1..6 的整数');
    }
    optionalPressure.bandBeforeWake = raw.bandBeforeWake;
  }
  // P2i 可选唤醒能量承载（≥0 有限数；旧状态缺 key 不补造，读取/诊断记 gap）。
  if (raw.wakeEnergy !== undefined) {
    if (!isFiniteNumber(raw.wakeEnergy) || raw.wakeEnergy < 0) {
      corrupt('wakeEnergy 必须是 ≥0 的有限数');
    }
    optionalPressure.wakeEnergy = raw.wakeEnergy;
  }
  // P3d 可选当前睡眠档位（1..6 或 null；旧状态缺 key 不补造，坏值 fail-visible）。
  if (raw.wakeBand !== undefined) {
    if (raw.wakeBand !== null
      && (!Number.isInteger(raw.wakeBand) || raw.wakeBand < 1 || raw.wakeBand > 6)) {
      corrupt('wakeBand 必须是 null 或 1..6 的整数');
    }
    optionalPressure.wakeBand = raw.wakeBand;
  }
  // P2j 可选昼夜节律统计状态（旧状态缺 key 不补造；事件暂不写入，读取/awareness 可读；坏值 fail-visible）。
  if (raw.circadian !== undefined) {
    if (raw.circadian !== null) {
      if (!isRecord(raw.circadian)) corrupt('circadian 必须是对象或 null');
      const c = raw.circadian;
      if (c.sleepCenterHour !== undefined
        && (!isFiniteNumber(c.sleepCenterHour) || c.sleepCenterHour < 0 || c.sleepCenterHour > 24)) {
        corrupt('circadian.sleepCenterHour 必须是 0..24 的有限数');
      }
      if (c.strength !== undefined
        && (!isFiniteNumber(c.strength) || c.strength < 0 || c.strength > 1)) {
        corrupt('circadian.strength 必须是 0..1 的有限数');
      }
      if (c.sampleCount !== undefined
        && (!Number.isInteger(c.sampleCount) || c.sampleCount < 0)) {
        corrupt('circadian.sampleCount 必须是 ≥0 的整数');
      }
      for (const key of ['sinSum', 'cosSum']) {
        if (c[key] !== undefined && !isFiniteNumber(c[key])) {
          corrupt(`circadian.${key} 必须是有限数`);
        }
      }
      if (c.circularVariance !== undefined && c.circularVariance !== null
        && (!isFiniteNumber(c.circularVariance) || c.circularVariance < 0 || c.circularVariance > 1)) {
        corrupt('circadian.circularVariance 必须是 null 或 0..1 的有限数');
      }
      if (c.meanResultantLength !== undefined && c.meanResultantLength !== null
        && (!isFiniteNumber(c.meanResultantLength) || c.meanResultantLength < 0 || c.meanResultantLength > 1)) {
        corrupt('circadian.meanResultantLength 必须是 null 或 0..1 的有限数');
      }
      if (c.priorApplied !== undefined && typeof c.priorApplied !== 'boolean') {
        corrupt('circadian.priorApplied 必须是布尔值');
      }
      optionalPressure.circadian = { ...c };
    } else {
      optionalPressure.circadian = null;
    }
  }

  if (!Array.isArray(raw.events)) corrupt('events 必须是数组');
  if (raw.events.length > SLEEP_WAKE_EVENT_LIMIT) {
    corrupt(`events 条数超过上限 ${String(SLEEP_WAKE_EVENT_LIMIT)}`);
  }
  const events = [];
  for (const [index, row] of raw.events.entries()) {
    if (!isRecord(row)) corrupt(`events[${String(index)}] 必须是对象`);
    if (row.type !== 'sleep' && row.type !== 'wake') corrupt(`events[${String(index)}].type 只能是 'sleep' 或 'wake'`);
    if (!isFiniteNumber(row.at) || row.at < 0) corrupt(`events[${String(index)}].at 必须是 ≥0 的有限 epoch 秒`);
    if (!isFiniteNumber(row.recordedAt) || row.recordedAt < 0) {
      corrupt(`events[${String(index)}].recordedAt 必须是 ≥0 的有限 epoch 秒`);
    }
    const event = { type: row.type, at: row.at, recordedAt: row.recordedAt };
    if (row.requestedBy !== undefined) {
      if (row.requestedBy !== 'character') {
        corrupt(`events[${String(index)}].requestedBy 只能是 'character'（收到 ${JSON.stringify(row.requestedBy) ?? 'undefined'}）`);
      }
      event.requestedBy = row.requestedBy;
    }
    if (row.reason !== undefined) {
      if (!isNonEmptyText(row.reason)) corrupt(`events[${String(index)}].reason 必须是非空字符串`);
      event.reason = row.reason;
    }
    events.push(event);
  }
  return {
    schema: SLEEP_WAKE_SCHEMA,
    version: SLEEP_WAKE_VERSION,
    phase,
    sleeping: raw.sleeping,
    since,
    lastSleepAt,
    lastWakeAt,
    ...optionalPressure,
    events,
  };
}

/**
 * 读睡眠记账状态。
 * - 缺文件 ⇒ `{status:'missing', exists:false, state:空态}`（不是坏文件）；
 * - 坏 JSON／坏形状 ⇒ 抛 `FILE_CORRUPT`（fail-visible，不覆盖、不吞）。
 * 返回值不含绝对路径（只带相对记号 `file:'xinyun/sleep-wake.json'`）。
 */
export function loadSleepWakeState(input = {}) {
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const io = input.io ?? NODE_IO;
  const file = sleepWakePath(runtimeDir);
  if (!io.existsSync(file)) {
    return { status: 'missing', exists: false, file: SLEEP_WAKE_RELATIVE, state: emptySleepWakeState() };
  }
  let raw;
  try {
    raw = readJsonFile(file, io);
  } catch (error) {
    corrupt(`不是合法 JSON：${messageOf(error).replaceAll(runtimeDir, '<runtimeDir>')}`);
  }
  if (raw === null) {
    return { status: 'missing', exists: false, file: SLEEP_WAKE_RELATIVE, state: emptySleepWakeState() };
  }
  return { status: 'ok', exists: true, file: SLEEP_WAKE_RELATIVE, state: validateSleepWakeState(raw) };
}

function writeSleepWakeState(runtimeDir, state, io) {
  const file = sleepWakePath(runtimeDir);
  try {
    writeJsonAtomic(file, state, io);
  } catch (error) {
    throw new XinyunError('ARCHIVE_WRITE_FAILED', `[sleep-wake] 写入 ${SLEEP_WAKE_RELATIVE} 失败`, {
      stage: 'sleep-wake', retryable: true, cause: error,
    });
  }
}

function invalidTransition(from, to, action) {
  throw new XinyunError(
    'SLEEP_TRANSITION_INVALID',
    `[sleep-wake] ${action} 非法睡眠相位转换：${String(from)} → ${String(to)}（合法转换见 sleep-wake.js 状态机）`,
    { stage: 'sleep-wake', detail: { from, to, action } },
  );
}

function mutationContext(input, name) {
  if (!isRecord(input)) fail('INVALID_INPUT', `${name} 需要对象入参`);
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const at = requireTime(input.at, 'at');
  const recordedAt = input.now === undefined || input.now === null ? at : requireTime(input.now, 'now');
  const io = input.io ?? NODE_IO;
  return { runtimeDir, at, recordedAt, io };
}

function hasPressureFields(state) {
  return isFiniteNumber(state.sleepPressure) && isFiniteNumber(state.sleepDebt) && isFiniteNumber(state.pressureAt);
}

/** P3d：只在状态已有 wakeBand key 时清为 null（旧状态缺 key 不补造）。 */
function clearedWakeBand(state) {
  return Object.hasOwn(state, 'wakeBand') ? { wakeBand: null } : {};
}

/** P3e：进入 asleep 时没有有效 wakeBand（缺省/null）⇒ 明示构造初始档位 4（不是旧 awareness 读数）；已有有效值不覆盖。 */
export const INITIAL_CONSTRUCTED_WAKE_BAND = 4;
function wakeBandOnSleepEntry(state, gaps) {
  const existing = state.wakeBand;
  if (Number.isInteger(existing) && existing >= 1 && existing <= 6) {
    return { wakeBand: existing };
  }
  gaps.push(gapOf(
    SLEEP_WAKE_GAP.WAKE_BAND_INITIAL_CONSTRUCTED,
    `进入 asleep 时没有有效 wakeBand ⇒ 明示构造初始 wakeBand=${String(INITIAL_CONSTRUCTED_WAKE_BAND)}（不是旧 awareness 公式读数；可被后续真实 reading/wake 覆盖）`,
  ));
  return { wakeBand: INITIAL_CONSTRUCTED_WAKE_BAND };
}

function sleepOnsetInputOf(input) {
  if (input.sleepOnset === undefined || input.sleepOnset === null) {
    return {
      value: null,
      gaps: [gapOf(
        SLEEP_WAKE_GAP.SLEEP_ONSET_MISSING,
        'recordWorldSleep 未给出 sleepOnset（natural/forced）⇒ 记 null + gap，不猜',
      )],
    };
  }
  if (input.sleepOnset !== 'natural' && input.sleepOnset !== 'forced') {
    fail('INVALID_INPUT', `sleepOnset 只能是 natural/forced 或缺省（实得 ${JSON.stringify(input.sleepOnset) ?? 'undefined'}）`);
  }
  return { value: input.sleepOnset, gaps: [] };
}

function requestSleepOnsetOf(input) {
  if (input.sleepOnset !== undefined && input.sleepOnset !== null && input.sleepOnset !== 'request') {
    fail('INVALID_INPUT', `requestSleep 的 sleepOnset 固定为 request（实得 ${JSON.stringify(input.sleepOnset) ?? 'undefined'}）`);
  }
  return 'request';
}

function wakeKindInputOf(input) {
  if (input.wakeKind === undefined || input.wakeKind === null) {
    return {
      value: null,
      gaps: [gapOf(
        SLEEP_WAKE_GAP.WAKE_KIND_MISSING,
        'recordWorldWake 未给出 wakeKind（natural/woken）⇒ 记 null + gap，不猜',
      )],
    };
  }
  if (input.wakeKind !== 'natural' && input.wakeKind !== 'woken') {
    fail('INVALID_INPUT', `wakeKind 只能是 natural/woken 或缺省（实得 ${JSON.stringify(input.wakeKind) ?? 'undefined'}）`);
  }
  return { value: input.wakeKind, gaps: [] };
}

function bandBeforeWakeInputOf(input) {
  if (input.bandBeforeWake === undefined || input.bandBeforeWake === null) {
    return {
      value: null,
      gaps: [gapOf(
        SLEEP_WAKE_GAP.BAND_BEFORE_WAKE_MISSING,
        'recordWorldWake 未给出 bandBeforeWake（1..6）⇒ 记 null + gap，不猜醒来前档位',
      )],
    };
  }
  const value = input.bandBeforeWake;
  if (!Number.isInteger(value) || value < 1 || value > 6) {
    fail('INVALID_INPUT', `bandBeforeWake 只能是 1..6 的整数或缺省/null（实得 ${JSON.stringify(value) ?? 'undefined'}）`);
  }
  return { value, gaps: [] };
}

/**
 * 入睡转换时的压力/债字段（P2f 纯函数；CONSTRUCTED_BASELINE）：
 * - 新状态：以 P2f 纯函数显式构造初值 0（压力/债），记 pressureAt=at；
 * - 完整旧状态：按真实 elapsed 从前一 pressureAt 推进压力（用转换前相位）；
 * - 旧状态缺字段：不造/不写这些字段 + gap（不按 0 顶）。
 */
function pressureOnSleepEntry({ state, isNewState, at, gaps }) {
  if (isNewState) {
    // 明示构造初值：压力中性 0.5、债 0（仍经 P2f 纯函数校验/推进 0 elapsed；不冒充真实测量）。
    const init = advanceSleepPressure({ pressure: 0.5, at, now: at, phase: SLEEP_PHASE.AWAKE });
    gaps.push(gapOf(
      SLEEP_WAKE_GAP.SLEEP_PRESSURE_INITIALIZED,
      `新状态睡眠压力/债以 P2f 纯函数（${SLEEP_PRESSURE_SOURCE}）显式构造初值 pressure=0.5, debt=0（不冒充真实测量）`,
    ));
    for (const gap of init.gaps) gaps.push({ ...gap });
    return { sleepPressure: init.pressure, sleepDebt: 0, pressureAt: at };
  }
  if (!hasPressureFields(state)) {
    gaps.push(gapOf(
      SLEEP_WAKE_GAP.SLEEP_PRESSURE_FIELDS_MISSING,
      '旧状态缺 sleepPressure/sleepDebt/pressureAt ⇒ 不补造、不写入这些字段（读取/awareness 报 gap）',
    ));
    return null;
  }
  const advanced = advanceSleepPressure({
    pressure: state.sleepPressure,
    at: state.pressureAt,
    now: at,
    phase: state.phase,
  });
  for (const gap of advanced.gaps) gaps.push({ ...gap });
  return { sleepPressure: advanced.pressure, sleepDebt: state.sleepDebt, pressureAt: at };
}

/** 醒来转换时的压力/债字段（P2f 纯函数； asleep 推进压力→睡眠中降债→醒来残余压力加债）。 */
function pressureOnWake({ state, isNewState, at, gaps }) {
  if (isNewState) return null;
  if (!hasPressureFields(state)) {
    gaps.push(gapOf(
      SLEEP_WAKE_GAP.SLEEP_PRESSURE_FIELDS_MISSING,
      '旧状态缺 sleepPressure/sleepDebt/pressureAt ⇒ 不补造、不写入这些字段（读取/awareness 报 gap）',
    ));
    return null;
  }
  const advanced = advanceSleepPressure({
    pressure: state.sleepPressure,
    at: state.pressureAt,
    now: at,
    phase: state.phase,
  });
  for (const gap of advanced.gaps) gaps.push({ ...gap });
  const elapsedSeconds = at - state.pressureAt;
  const debtDuringSleep = sleepDebtAfterSleep({
    sleepDebt: state.sleepDebt,
    pressure: advanced.pressure,
    elapsedSeconds,
  });
  const debtAfterWake = sleepDebtAfterWake({
    sleepDebt: debtDuringSleep.sleepDebt,
    pressureAtWake: advanced.pressure,
  });
  return {
    sleepPressure: advanced.pressure,
    sleepDebt: debtAfterWake.sleepDebt,
    pressureAt: at,
  };
}

function phaseResult(fields) {
  const { action, type, at, recordedAt, next, woke, duplicate, changed, written, reason, gaps = [] } = fields;
  return {
    schema: SLEEP_WAKE_SCHEMA,
    version: SLEEP_WAKE_VERSION,
    ok: true,
    action,
    ...(type === undefined ? {} : { type }),
    at,
    recordedAt,
    phase: next.phase,
    sleeping: next.sleeping,
    woke,
    duplicate,
    changed,
    written,
    reason,
    sleepOnset: next.sleepOnset ?? null,
    wakeKind: next.wakeKind ?? null,
    bandBeforeWake: next.bandBeforeWake ?? null,
    gaps: gaps.map((gap) => ({ ...gap })),
    file: SLEEP_WAKE_RELATIVE,
    state: structuredClone(next),
  };
}

/**
 * P2k：自然睡/醒事件把事件 at（epoch 秒）作为自然样本累计进同一状态的 `circadian` 字段（纯计算，
 * 不单独写盘）；仅在写入事件前调用，update 抛错 ⇒ fail-visible 且不写半状态/不覆盖原文件。
 */
function circadianAfterNaturalSample(state, at) {
  try {
    return updateCircadianState({
      state: state.circadian,
      samples: [{ at, natural: true }],
    });
  } catch (error) {
    throw new XinyunError('FILE_CORRUPT', `[sleep-wake] 现有 circadian 状态无法累计自然样本：${messageOf(error)}`, {
      stage: 'sleep-wake',
      cause: error,
    });
  }
}

function recordEvent(input, type) {
  const name = type === 'sleep' ? 'recordWorldSleep' : 'recordWorldWake';
  const { runtimeDir, at, recordedAt, io } = mutationContext(input, name);
  const onsetInput = type === 'sleep' ? sleepOnsetInputOf(input) : null;
  const wakeKindInput = type === 'wake' ? wakeKindInputOf(input) : null;
  const bandBeforeInput = type === 'wake' ? bandBeforeWakeInputOf(input) : null;
  const gaps = [];
  for (const gap of (onsetInput?.gaps ?? [])) gaps.push({ ...gap });
  for (const gap of (wakeKindInput?.gaps ?? [])) gaps.push({ ...gap });
  for (const gap of (bandBeforeInput?.gaps ?? [])) gaps.push({ ...gap });
  const loaded = loadSleepWakeState({ runtimeDir, io });
  const state = loaded.state;
  const append = (event) => [...state.events, event].slice(-SLEEP_WAKE_EVENT_LIMIT);

  let next;
  let duplicate;
  let changed;
  let woke = false;
  let reason = null;

  if (type === 'sleep') {
    if (state.phase === SLEEP_PHASE.ASLEEP) {
      next = state;
      duplicate = true;
      changed = false;
      reason = 'already-sleeping';
    } else {
      // awake/drowsy/waking → asleep 均合法（世界确认入睡；waking 后再入睡也按新一次 world.sleep 记账）
      if (!canTransitionSleepPhase(state.phase, SLEEP_PHASE.ASLEEP)) {
        invalidTransition(state.phase, SLEEP_PHASE.ASLEEP, 'world.sleep');
      }
      const pressureFields = pressureOnSleepEntry({ state, isNewState: !loaded.exists, at, gaps });
      const circadianFields = onsetInput.value === 'natural'
        ? { circadian: circadianAfterNaturalSample(state, at) }
        : {};
      next = {
        ...state,
        phase: SLEEP_PHASE.ASLEEP,
        sleeping: true,
        since: at,
        lastSleepAt: at,
        ...(pressureFields === null ? {} : pressureFields),
        sleepOnset: onsetInput.value,
        ...(!loaded.exists ? { wakeKind: null } : {}),
        ...wakeBandOnSleepEntry(state, gaps),
        ...circadianFields,
        events: append({ type: 'sleep', at, recordedAt }),
      };
      duplicate = false;
      changed = true;
    }
  } else if (state.phase !== SLEEP_PHASE.ASLEEP) {
    next = state;
    duplicate = true;
    changed = false;
    reason = 'already-awake';
  } else {
    if (!canTransitionSleepPhase(state.phase, SLEEP_PHASE.WAKING)) {
      invalidTransition(state.phase, SLEEP_PHASE.WAKING, 'world.wake');
    }
    const pressureFields = pressureOnWake({ state, isNewState: !loaded.exists, at, gaps });
    const circadianFields = wakeKindInput.value === 'natural'
      ? { circadian: circadianAfterNaturalSample(state, at) }
      : {};
    next = {
      ...state,
      phase: SLEEP_PHASE.WAKING,
      sleeping: false,
      since: at,
      lastWakeAt: at,
      ...(pressureFields === null ? {} : pressureFields),
      wakeKind: wakeKindInput.value,
      bandBeforeWake: bandBeforeInput.value,
      ...clearedWakeBand(state),
      ...circadianFields,
      events: append({ type: 'wake', at, recordedAt }),
    };
    duplicate = false;
    changed = true;
    woke = true;
  }

  let written = false;
  if (changed) {
    writeSleepWakeState(runtimeDir, next, io);
    written = true;
  }

  return phaseResult({
    action: type, type, at, recordedAt, next, woke, duplicate, changed, written, reason, gaps,
  });
}

/**
 * 角色/世界侧标记「困了」（awake→drowsy）：只改运行态 phase/since，不是世界 sleep 事件、不追加 events。
 * 已 drowsy 幂等；asleep/waking 时调用非法转换 fail-visible（不写盘、不覆盖）。
 */
export function markDrowsy(input = {}) {
  const { runtimeDir, at, recordedAt, io } = mutationContext(input, 'markDrowsy');
  const loaded = loadSleepWakeState({ runtimeDir, io });
  const state = loaded.state;
  const gaps = [];
  let next;
  let duplicate;
  let changed;
  let reason = null;

  if (state.phase === SLEEP_PHASE.DROWSY) {
    next = state;
    duplicate = true;
    changed = false;
    reason = 'already-drowsy';
  } else {
    if (!canTransitionSleepPhase(state.phase, SLEEP_PHASE.DROWSY)) {
      invalidTransition(state.phase, SLEEP_PHASE.DROWSY, 'markDrowsy');
    }
    const pressureFields = pressureOnSleepEntry({ state, isNewState: !loaded.exists, at, gaps });
    next = {
      ...state,
      phase: SLEEP_PHASE.DROWSY,
      sleeping: false,
      since: at,
      ...(pressureFields === null ? {} : pressureFields),
      ...(!loaded.exists ? { sleepOnset: null, wakeKind: null } : {}),
      ...clearedWakeBand(state),
    };
    duplicate = false;
    changed = true;
  }

  let written = false;
  if (changed) {
    writeSleepWakeState(runtimeDir, next, io);
    written = true;
  }
  return phaseResult({
    action: 'drowsy',
    at,
    recordedAt,
    next,
    woke: false,
    duplicate,
    changed,
    written,
    reason,
    gaps,
  });
}

/**
 * 睡眠惯性消退（waking→awake）：只改运行态 phase/since，不改 lastWakeAt、不追加 events。
 * 已 awake 幂等；drowsy/asleep 时调用非法转换 fail-visible（不写盘、不覆盖）。
 */
export function settleWaking(input = {}) {
  const { runtimeDir, at, recordedAt, io } = mutationContext(input, 'settleWaking');
  const loaded = loadSleepWakeState({ runtimeDir, io });
  const state = loaded.state;
  let next;
  let duplicate;
  let changed;
  let reason = null;

  if (state.phase === SLEEP_PHASE.AWAKE) {
    next = state;
    duplicate = true;
    changed = false;
    reason = 'already-awake';
  } else {
    if (!canTransitionSleepPhase(state.phase, SLEEP_PHASE.AWAKE)) {
      invalidTransition(state.phase, SLEEP_PHASE.AWAKE, 'settleWaking');
    }
    next = {
      ...state,
      phase: SLEEP_PHASE.AWAKE,
      sleeping: false,
      since: at,
    };
    duplicate = false;
    changed = true;
  }

  let written = false;
  if (changed) {
    writeSleepWakeState(runtimeDir, next, io);
    written = true;
  }
  return phaseResult({
    action: 'settle-waking',
    at,
    recordedAt,
    next,
    woke: false,
    duplicate,
    changed,
    written,
    reason,
  });
}

/**
 * 新档案/缺睡眠文件时的显式初始化：awake + 构造压力中性 0.5 / 债 0。
 * 只写这一份 sleep-wake.json；已有文件（含坏文件）不覆盖，交给 load 的 fail-visible 处理。
 */
export function initializeSleepWakeState(input = {}) {
  const { runtimeDir, at, recordedAt, io } = mutationContext(input, 'initializeSleepWakeState');
  const loaded = loadSleepWakeState({ runtimeDir, io });
  if (loaded.exists) {
    return phaseResult({
      action: 'initialize-sleep-state',
      at, recordedAt, next: loaded.state, woke: false,
      duplicate: true, changed: false, written: false, reason: 'already-exists', gaps: [],
    });
  }
  const init = advanceSleepPressure({ pressure: 0.5, at, now: at, phase: SLEEP_PHASE.AWAKE });
  const next = {
    ...emptySleepWakeState(),
    since: at,
    sleepPressure: init.pressure,
    sleepDebt: 0,
    pressureAt: at,
  };
  writeSleepWakeState(runtimeDir, next, io);
  return phaseResult({
    action: 'initialize-sleep-state',
    at, recordedAt, next, woke: false,
    duplicate: false, changed: true, written: true, reason: 'initialized',
    gaps: [gapOf(
      SLEEP_WAKE_GAP.SLEEP_PRESSURE_INITIALIZED,
      `新睡眠状态以构造初值初始化：pressure=0.5, debt=0（${SLEEP_PRESSURE_SOURCE}，不是真实测量）`,
    ), ...init.gaps.map((gap) => ({ ...gap }))],
  });
}

function optionalRequestReason(value) {
  if (value === undefined || value === null) return null;
  if (!isNonEmptyText(value)) fail('INVALID_INPUT', 'reason 给出时必须是非空字符串');
  return value.trim();
}

/**
 * 角色/插件侧请求入睡（P2a 入口；非世界 `world.sleep` 事件）：
 *  - 显式 `runtimeDir`/`at`（`now` 缺省＝`at`），落同一 `<runtimeDir>/xinyun/sleep-wake.json`；
 *  - 按同一合法转换表校验（awake/drowsy/waking→asleep 合法；非法 ⇒ `SLEEP_TRANSITION_INVALID` 不写盘）；
 *  - 已 asleep 幂等（duplicate:true、不写盘、不追加事件）；
 *  - 进入 asleep 时设置 phase/sleeping/since/lastSleepAt，并**只追加一条** `type:'sleep'` 事件，
 *    带 `requestedBy:'character'` 与可选 `reason`；不走 `recordWorldSleep`，不双记账；
 *  - 坏文件 fail-visible（`FILE_CORRUPT` 不覆盖、不重置）；原子写；不触发睡眠巩固/不调模型。
 */
export function requestSleep(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'requestSleep 需要对象入参');
  const { runtimeDir, at, recordedAt, io } = mutationContext(input, 'requestSleep');
  const requestReason = optionalRequestReason(input.reason);
  const sleepOnset = requestSleepOnsetOf(input);
  const gaps = [];
  const loaded = loadSleepWakeState({ runtimeDir, io });
  const state = loaded.state;
  let next;
  let duplicate;
  let changed;
  let duplicateReason = null;

  if (state.phase === SLEEP_PHASE.ASLEEP) {
    next = state;
    duplicate = true;
    changed = false;
    duplicateReason = 'already-asleep';
  } else {
    if (!canTransitionSleepPhase(state.phase, SLEEP_PHASE.ASLEEP)) {
      invalidTransition(state.phase, SLEEP_PHASE.ASLEEP, 'requestSleep');
    }
    const pressureFields = pressureOnSleepEntry({ state, isNewState: !loaded.exists, at, gaps });
    const event = {
      type: 'sleep',
      at,
      recordedAt,
      requestedBy: 'character',
      ...(requestReason === null ? {} : { reason: requestReason }),
    };
    next = {
      ...state,
      phase: SLEEP_PHASE.ASLEEP,
      sleeping: true,
      since: at,
      lastSleepAt: at,
      ...(pressureFields === null ? {} : pressureFields),
      sleepOnset,
      ...(!loaded.exists ? { wakeKind: null } : {}),
      ...wakeBandOnSleepEntry(state, gaps),
      events: [...state.events, event].slice(-SLEEP_WAKE_EVENT_LIMIT),
    };
    duplicate = false;
    changed = true;
  }

  let written = false;
  if (changed) {
    writeSleepWakeState(runtimeDir, next, io);
    written = true;
  }

  return {
    schema: SLEEP_WAKE_SCHEMA,
    version: SLEEP_WAKE_VERSION,
    ok: true,
    action: 'request-sleep',
    type: 'sleep',
    requestedBy: 'character',
    reason: requestReason,
    at,
    recordedAt,
    phase: next.phase,
    sleeping: next.sleeping,
    woke: false,
    duplicate,
    ...(duplicateReason === null ? {} : { duplicateReason }),
    changed,
    written,
    sleepOnset: next.sleepOnset ?? null,
    wakeKind: next.wakeKind ?? null,
    bandBeforeWake: next.bandBeforeWake ?? null,
    gaps: gaps.map((gap) => ({ ...gap })),
    file: SLEEP_WAKE_RELATIVE,
    state: structuredClone(next),
  };
}

/**
 * P3c/P3d：把真实用户言语计算出的 `wakeEnergy` 与当前睡眠档位 `wakeBand` 写回同一 `sleep-wake.json`。
 * - 仅 asleep 相位写入（非 asleep ⇒ 不写盘、`applied:false` + gap，不改其它相位/字段）；
 * - `wakeEnergy` 必须是 ≥0 有限数；可选 `wakeBand` 给出时必须是 null 或 1..6 整数（缺省 ⇒ 不改已有 wakeBand）；
 *   坏状态/坏值 fail-visible（不覆盖坏文件）；
 * - 两个字段在同一状态对象里一次原子写，只改这两个字段，不改 phase/sleeping/events/压力债等；
 * - 能量与 wakeBand 均无变化且非 `force` ⇒ 幂等不写盘；`force:true` 用于跳档归零时也显式落盘 0；
 * - 不新增文件、不新增 timer、不调模型。
 */
export function writeWakeEnergyOfSleepState(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'writeWakeEnergyOfSleepState 需要对象入参', undefined);
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  if (!isFiniteNumber(input.wakeEnergy) || input.wakeEnergy < 0) {
    fail('INVALID_INPUT', `wakeEnergy 必须是 ≥0 的有限数（实得 ${JSON.stringify(input.wakeEnergy) ?? 'undefined'}）`);
  }
  const wakeEnergy = input.wakeEnergy;
  const hasBand = input.wakeBand !== undefined;
  if (hasBand && input.wakeBand !== null
    && (!Number.isInteger(input.wakeBand) || input.wakeBand < 1 || input.wakeBand > 6)) {
    fail('INVALID_INPUT', `wakeBand 必须是 null 或 1..6 的整数（实得 ${JSON.stringify(input.wakeBand) ?? 'undefined'}）`);
  }
  const io = input.io ?? NODE_IO;
  const loaded = loadSleepWakeState({ runtimeDir, io });
  const state = loaded.state;
  const gaps = [];
  let changed = false;
  let duplicate = false;
  let next = state;

  const sameEnergy = isFiniteNumber(state.wakeEnergy) && state.wakeEnergy === wakeEnergy;
  const sameBand = !hasBand || state.wakeBand === input.wakeBand;
  if (state.phase !== SLEEP_PHASE.ASLEEP) {
    gaps.push(gapOf(
      SLEEP_WAKE_GAP.SLEEP_WAKE_NOT_ASLEEP,
      `当前相位 ${state.phase} 不是 asleep ⇒ 不写 wakeEnergy/wakeBand（不改状态）`,
    ));
  } else if (sameEnergy && sameBand && input.force !== true) {
    duplicate = true;
  } else {
    next = {
      ...state,
      wakeEnergy,
      ...(hasBand ? { wakeBand: input.wakeBand } : {}),
    };
    changed = true;
  }

  let written = false;
  if (changed) {
    writeSleepWakeState(runtimeDir, next, io);
    written = true;
  }
  return {
    schema: SLEEP_WAKE_SCHEMA,
    version: SLEEP_WAKE_VERSION,
    ok: true,
    action: 'wake-energy',
    applied: changed,
    duplicate,
    changed,
    written,
    wakeEnergy,
    wakeBand: Object.hasOwn(next, 'wakeBand') ? next.wakeBand : null,
    phase: next.phase,
    gaps,
    file: SLEEP_WAKE_RELATIVE,
    state: structuredClone(next),
  };
}

/** 世界侧 `world.sleep`：睡着那一刻（phase=asleep）；重复 sleep 幂等（不重写、duplicate:true 可见）。 */
export function recordWorldSleep(input = {}) {
  return recordEvent(input, 'sleep');
}

/**
 * 只读计算当前觉醒度读数（P2d）：读同一 `<runtimeDir>/xinyun/sleep-wake.json`（经 loadSleepWakeState，
 * 不新增状态文件、不写盘、不改 phase/sleeping），由现有 `lastWakeAt`/`lastSleepAt` + `phase` 推出
 * 连续清醒/连续睡眠秒数；再从只读输入得到 subject 与 P6/P7：
 *  - subject（P2j）：由 `lib/circadian.js:circadianSleepPropensityOf({now, state:state.circadian, timezone?, localHour?})`
 *    的昼夜节律睡眠倾向 `propensity` 经 `subject=0.2+0.9*propensity` 得主体值（高睡意→高 subject）；
 *    缺 `state.circadian` ⇒ 用明示构造宽弱先验（不 undetermined，gaps 标 `CIRCADIAN_PRIOR_CONSTRUCTED`）；
 *    新档无 chat-log 也能有 circadian subject；可选显式 `subject` 数值入参（仍标 `SUBJECT_EXPLICIT_NOT_DISTRIBUTION` gap）。
 *  - 用户在场时段分布（chat-log，`subjectOfUserPresence`）**降为独立观测** `inputs.userPresence`，
 *    不再驱动 subject、不因无 chat-log 令读数 undetermined；坏 chat-log 仍 fail-visible `FILE_CORRUPT`。
 *  - P6 精力轴：读 `<runtimeDir>/snapshot.json#initParams.axisValues.P6` 传入
 *    `awarenessConfigForEnergy({energyAxis})` 缩放共享构造基线；缺 P6 ⇒ 中性/不缩放并记
 *    `ENERGY_AXIS_MISSING` gap（不自造轴值）。`config` 显式给出则原样使用（`configSource:'explicit'`）。
 *  - P7 环境敏感度轴：读快照 `P7`，按明示构造缩放 `1 + 0.5*(P7/100)` 只缩放天气偏移
 *    （`ENV_SENSITIVITY_SCALED` gap 标明已接且是构造；缺 P7 ⇒ 中性 1 + `ENV_SENSITIVITY_AXIS_MISSING` gap）。
 *  - offsets：weather/emotion 来自 `awarenessOffsetsOfSnapshot` 的明示构造映射
 *    （`OFFSETS_CONSTRUCTED` gap，不是所有者真值；缺天气/缺 P7/缺情绪维透传 gap；情绪缺输入或维
 *    另标 `EMOTION_INPUT_GAP`）；creedConflict 仍构造 0 未接线（`CREED_OFFSET_NOT_WIRED` gap）；
 *    inertiaResidual（P2h）：已有 `wakeKind`/`lastWakeAt` 且非 asleep 时经 `inertiaResidualOf`
 *    按 wakeKind/bandBeforeWake/sleepDebt/energyAxis/awakenedSeconds 算（CONSTRUCTED_BASELINE，
 *    `INERTIA_CONSTRUCTED` gap）；缺字段/asleep ⇒ 保持构造 0 + `INERTIA_NOT_FROM_MODEL`（不拿 0
 *    冒充已算）；`inputs` 带 `inertia` 详情与 `bandBeforeWake`。
 *  - 四相位仍保留（不宣称投影）；不接 DSH 回复门/睡眠巩固/母题。
 * - 缺睡眠文件/缺锚点 ⇒ `{status:'undetermined', reason, inputs, gaps}`；坏文件/坏形状/读盘失败 ⇒
 *   抛结构化 XinyunError（`FILE_CORRUPT`）；参数非法 ⇒ `INVALID_INPUT`。
 */
export function awarenessReadingOfSleepState(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'awarenessReadingOfSleepState 需要对象入参');
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const now = requireTime(input.now, 'now');
  const io = input.io ?? NODE_IO;
  const readFile = typeof input.readFile === 'function' ? input.readFile : undefined;

  const hasExplicitConfig = input.config !== undefined && input.config !== null;

  if (input.energyAxis !== undefined && input.energyAxis !== null
    && (!isFiniteNumber(input.energyAxis) || input.energyAxis < -100 || input.energyAxis > 100)) {
    fail('INVALID_INPUT', `energyAxis 必须是 -100..100 的有限数或缺省（实得 ${JSON.stringify(input.energyAxis) ?? 'undefined'}）`);
  }

  const loaded = loadSleepWakeState({ runtimeDir, io });
  const state = loaded.state;
  const phase = state.phase;
  let awakeStreakSeconds;
  let sleepStreakSeconds;
  if (phase === SLEEP_PHASE.ASLEEP) {
    awakeStreakSeconds = 0;
    sleepStreakSeconds = state.lastSleepAt === null ? undefined : Math.max(0, now - state.lastSleepAt);
  } else {
    sleepStreakSeconds = 0;
    awakeStreakSeconds = state.lastWakeAt === null ? undefined : Math.max(0, now - state.lastWakeAt);
  }

  const gaps = [];

  // 用户在场时段分布：独立观测（不驱动 subject；缺 chat-log 也不令读数 undetermined）
  const samplesDoc = subjectSamplesFromChatLog({ runtimeDir, io, ...(readFile ? { readFile } : {}) });
  const presence = subjectOfUserPresence({ samples: samplesDoc.samples, now, minSamples: input.minSamples });
  const userPresence = {
    status: presence.subject === null ? (samplesDoc.status === 'missing' ? 'missing' : 'insufficient') : 'ok',
    exists: samplesDoc.exists,
    file: samplesDoc.file,
    sampleCount: presence.sampleCount,
    share: presence.share,
    maxShare: presence.maxShare,
    slot: presence.slot,
    constructedSubject: presence.subject,
    gaps: [...samplesDoc.gaps.map((gap) => ({ ...gap })), ...presence.gaps.map((gap) => ({ ...gap }))],
    notice: '用户在场时段分布只作独立观测（CONSTRUCTED_MAPPING），不驱动 subject；subject 由昼夜节律 C 层给出',
  };

  // subject（P2j）：昼夜节律睡眠倾向（缺 state.circadian ⇒ 宽弱先验，不 undetermined）或显式入参
  let subject = null;
  let subjectSource = 'none';
  let subjectPriorApplied = null;
  let circadianDetails = null;
  let subjectReason = null;

  if (input.subject === null) {
    subjectReason = 'subject 显式为 null ⇒ 不造主体值';
  } else if (input.subject !== undefined) {
    if (!isFiniteNumber(input.subject)) {
      fail('INVALID_INPUT', `subject 给出时必须是有限数（实得 ${JSON.stringify(input.subject) ?? 'undefined'}）`);
    }
    subject = input.subject;
    subjectSource = 'explicit';
    gaps.push(gapOf(
      AWARENESS_READING_GAP.SUBJECT_EXPLICIT_NOT_DISTRIBUTION,
      'subject 来自显式入参，未由昼夜节律（circadian）睡眠倾向映射（不冒充节律结果）',
    ));
  } else {
    const circadian = circadianSleepPropensityOf({
      now,
      ...(state.circadian === undefined || state.circadian === null ? {} : { state: state.circadian }),
      ...(input.timezone === undefined ? {} : { timezone: input.timezone }),
      ...(input.localHour === undefined ? {} : { localHour: input.localHour }),
    });
    circadianDetails = circadian;
    subject = circadian.subject;
    subjectSource = 'circadian';
    subjectPriorApplied = circadian.priorApplied;
    for (const gap of circadian.gaps) gaps.push({ ...gap });
    if (subject === null) {
      subjectReason = circadian.gaps.map((gap) => gap.message).join('；') || 'subject 未由昼夜节律倾向得出';
    }
  }

  // P6/P7：只读快照 initParams.axisValues（缺轴 gap，不补造、不迁移旧 13 轴）
  const axisDoc = axisValuesOfSnapshot({ runtimeDir, io, ...(readFile ? { readFile } : {}) });
  for (const gap of axisDoc.gaps) gaps.push({ ...gap });

  let energyAxis = null;
  let axisSource = 'missing';
  if (input.energyAxis !== undefined && input.energyAxis !== null) {
    if (!isFiniteNumber(input.energyAxis)) {
      fail('INVALID_INPUT', `energyAxis 给出时必须是有限数（实得 ${JSON.stringify(input.energyAxis) ?? 'undefined'}）`);
    }
    energyAxis = input.energyAxis;
    axisSource = 'explicit';
  } else if (isFiniteNumber(axisDoc.P6)) {
    energyAxis = axisDoc.P6;
    axisSource = 'snapshot.initParams.axisValues.P6';
  }
  if (!hasExplicitConfig && energyAxis === null) {
    gaps.push(gapOf(
      AWARENESS_READING_GAP.ENERGY_AXIS_MISSING,
      'P6 精力轴缺失（或未提供）⇒ 使用中性共享基线与不缩放（不自造精力轴值）',
    ));
  }

  // weather/emotion offsets：只读快照明示构造映射（P7 只缩放天气）；信条仍缺口
  const offsetsDoc = awarenessOffsetsOfSnapshot({ runtimeDir, io, ...(readFile ? { readFile } : {}) });
  const seenGapCodes = new Set(gaps.map((gap) => gap.code));
  const pushGap = (gap) => {
    if (seenGapCodes.has(gap.code)) return;
    seenGapCodes.add(gap.code);
    gaps.push(gap);
  };
  for (const gap of offsetsDoc.gaps) pushGap({ ...gap });

  const p7Used = offsetsDoc.parts.weather.envSensitivityAxis;
  if (p7Used === null) {
    pushGap(gapOf(
      AWARENESS_READING_GAP.ENV_SENSITIVITY_AXIS_MISSING,
      'P7 环境敏感度轴缺失 ⇒ 天气偏移按中性缩放 1（不造轴值，不补造）',
    ));
  } else {
    pushGap(gapOf(
      AWARENESS_READING_GAP.ENV_SENSITIVITY_SCALED,
      `P7=${String(p7Used)} 已按明示构造缩放 1 + 0.5*(P7/100) 只缩放天气偏移（不是所有者真值）`,
    ));
  }
  const emotionIssueCodes = offsetsDoc.gaps
    .map((gap) => gap.code)
    .filter((code) => code === AWARENESS_INPUT_GAP.EMOTION_INPUT_MISSING
      || code === AWARENESS_INPUT_GAP.EMOTION_DIM_MISSING
      || code === AWARENESS_INPUT_GAP.EMOTION_DIM_INVALID);
  if (emotionIssueCodes.length > 0) {
    pushGap(gapOf(
      AWARENESS_READING_GAP.EMOTION_INPUT_GAP,
      `情绪偏移未由完整情绪输入映射（${[...new Set(emotionIssueCodes)].join('、')}）⇒ 情绪偏移构造 0，不补 0 顶`,
    ));
  }

  const config = hasExplicitConfig
    ? input.config
    : awarenessConfigForEnergy(energyAxis === null ? {} : { energyAxis });

  // P2g：压力/债/动态 guard（P2f CONSTRUCTED_BASELINE；缺字段不按 0 或固定 16h/8h 顶）
  const missingStateFields = [];
  if (!isFiniteNumber(state.sleepPressure)) {
    missingStateFields.push('sleepPressure');
    pushGap(gapOf(
      AWARENESS_READING_GAP.SLEEP_PRESSURE_MISSING,
      '状态缺 sleepPressure（0..1）⇒ 压力/动态 guard 未定（不按 0 顶）',
    ));
  }
  if (!isFiniteNumber(state.sleepDebt)) {
    missingStateFields.push('sleepDebt');
    pushGap(gapOf(
      AWARENESS_READING_GAP.SLEEP_DEBT_MISSING,
      '状态缺 sleepDebt（0..1）⇒ 睡眠债/动态 guard 未定（不按 0 顶）',
    ));
  }
  if (!isFiniteNumber(state.pressureAt)) {
    missingStateFields.push('pressureAt');
    pushGap(gapOf(
      AWARENESS_READING_GAP.PRESSURE_AT_MISSING,
      '状态缺 pressureAt（epoch 秒）⇒ 无法按真实 elapsed 推进压力（不猜时间）',
    ));
  }
  if (state.sleepOnset === undefined || state.sleepOnset === null) {
    pushGap(gapOf(
      AWARENESS_READING_GAP.SLEEP_ONSET_MISSING,
      '状态缺 sleepOnset（natural/forced/request）或为 null ⇒ 入眠来源未记录',
    ));
  }
  if (state.wakeKind === undefined || state.wakeKind === null) {
    pushGap(gapOf(
      AWARENESS_READING_GAP.WAKE_KIND_MISSING,
      '状态缺 wakeKind（natural/woken）或为 null ⇒ 醒来来源未记录',
    ));
  }
  if (!isFiniteNumber(state.wakeEnergy)) {
    pushGap(gapOf(
      AWARENESS_READING_GAP.WAKE_ENERGY_MISSING,
      '状态缺 wakeEnergy（≥0）⇒ 唤醒能量未承载（不按 0 顶；本层不接事件写入，仅校验/诊断可读）',
    ));
  }

  let currentPressure = null;
  let currentDebt = null;
  let dynamicGuards = null;
  let dynamicStateProblem = null;

  if (missingStateFields.length > 0) {
    dynamicStateProblem = `睡眠压力/睡眠债状态字段缺失：${missingStateFields.join('、')}（不按 0/固定值顶，读数 undetermined）`;
  } else if (now < state.pressureAt) {
    pushGap(gapOf(
      AWARENESS_READING_GAP.PRESSURE_AT_AFTER_NOW,
      `now=${String(now)} 早于 pressureAt=${String(state.pressureAt)} ⇒ 不能用负 elapsed 推进压力（不猜）`,
    ));
    dynamicStateProblem = `pressureAt=${String(state.pressureAt)} 晚于 now=${String(now)}（不按负 elapsed 推进压力）`;
  } else {
    const advanced = advanceSleepPressure({
      pressure: state.sleepPressure,
      at: state.pressureAt,
      now,
      phase,
      ...(energyAxis === null ? {} : { energyAxis }),
    });
    for (const gap of advanced.gaps) pushGap({ ...gap });
    currentPressure = advanced.pressure;
    if (phase === SLEEP_PHASE.ASLEEP) {
      const debtAdvanced = sleepDebtAfterSleep({
        sleepDebt: state.sleepDebt,
        pressure: currentPressure,
        elapsedSeconds: now - state.pressureAt,
      });
      for (const gap of debtAdvanced.gaps) pushGap({ ...gap });
      currentDebt = debtAdvanced.sleepDebt;
    } else {
      currentDebt = state.sleepDebt;
    }
    dynamicGuards = dynamicSleepGuardsOf({
      pressure: currentPressure,
      sleepDebt: currentDebt,
      ...(energyAxis === null ? {} : { energyAxis }),
    });
    for (const gap of dynamicGuards.gaps) pushGap({ ...gap });
    pushGap(gapOf(
      AWARENESS_READING_GAP.SLEEP_GUARDS_CONSTRUCTED,
      `动态 guard 来自 P2f ${SLEEP_PRESSURE_SOURCE}（构造率/阈值/缩放，source=${dynamicGuards.source}）；不返回固定 16h/8h 时长`,
    ));
  }

  const hasWakeInertiaAnchor = (state.wakeKind === 'natural' || state.wakeKind === 'woken')
    && isFiniteNumber(state.lastWakeAt)
    && phase !== SLEEP_PHASE.ASLEEP;
  let inertiaDetails = null;
  let inertiaResidualValue = AWARENESS_BASELINE.data.inertiaResidual;

  if (hasWakeInertiaAnchor) {
    const inertiaAttempt = inertiaResidualOf({
      wakeKind: state.wakeKind,
      bandBeforeWake: state.bandBeforeWake ?? null,
      sleepDebt: currentDebt,
      ...(energyAxis === null ? {} : { energyAxis }),
      awakenedSeconds: Math.max(0, now - state.lastWakeAt),
    });
    inertiaDetails = inertiaAttempt;
    for (const gap of inertiaAttempt.gaps) pushGap({ ...gap });
    if (isFiniteNumber(inertiaAttempt.value)) {
      inertiaResidualValue = inertiaAttempt.value;
      pushGap(gapOf(
        AWARENESS_READING_GAP.INERTIA_CONSTRUCTED,
        `inertiaResidual 由 P2h inertiaResidualOf（${SLEEP_INERTIA_SOURCE}）按 wakeKind/bandBeforeWake/sleepDebt/energyAxis/awakenedSeconds 经旧 awareness inertiaResidual 衰减式算出；构造基线/因子非所有者真值`,
      ));
    } else {
      pushGap(gapOf(
        AWARENESS_READING_GAP.INERTIA_NOT_FROM_MODEL,
        '惯性未由模型算出（缺 sleepDebt/wakeKind/awakenedSeconds 等）⇒ 保持构造 0，不冒充已算',
      ));
    }
  } else {
    pushGap(gapOf(
      AWARENESS_READING_GAP.INERTIA_NOT_FROM_MODEL,
      phase === SLEEP_PHASE.ASLEEP
        ? '当前 asleep（无醒来后惯性锚点）⇒ 保持构造 0，不冒充已算'
        : '状态缺 wakeKind 或 lastWakeAt ⇒ 惯性未由模型计算，保持构造 0（不猜）',
    ));
  }

  const offsets = { ...offsetsDoc.offsets };

  const inputs = {
    stateStatus: loaded.status,
    phase,
    sleeping: state.sleeping,
    now,
    awakeStreakSeconds: awakeStreakSeconds ?? null,
    sleepStreakSeconds: sleepStreakSeconds ?? null,
    subject,
    subjectSource,
    subjectPriorApplied,
    circadian: circadianDetails,
    userPresence,
    offsets,
    offsetsParts: offsetsDoc.parts,
    inertiaResidual: inertiaResidualValue,
    inertia: inertiaDetails,
    bandBeforeWake: state.bandBeforeWake ?? null,
    configSource: hasExplicitConfig ? 'explicit' : AWARENESS_BASELINE_SOURCE,
    energyAxis,
    axisSource,
    axisValues: { P6: axisDoc.P6, P7: axisDoc.P7 },
    sleepOnset: state.sleepOnset ?? null,
    wakeKind: state.wakeKind ?? null,
    wakeEnergy: isFiniteNumber(state.wakeEnergy) ? state.wakeEnergy : null,
    wakeBand: state.wakeBand ?? null,
    effectiveBand: phase === SLEEP_PHASE.ASLEEP
      && Number.isInteger(state.wakeBand) && state.wakeBand >= 4 && state.wakeBand <= 6
      ? state.wakeBand
      : null,
    sleepPressure: currentPressure,
    sleepDebt: currentDebt,
    pressureAt: isFiniteNumber(state.pressureAt) ? state.pressureAt : null,
    dynamicGuards,
  };

  if (subject === null) {
    return {
      schema: AWARENESS_READING_SCHEMA,
      status: 'undetermined',
      reason: `subject 未定：${subjectReason ?? '无昼夜节律倾向依据'}`,
      inputs,
      gaps,
    };
  }
  if (dynamicStateProblem !== null) {
    return {
      schema: AWARENESS_READING_SCHEMA,
      status: 'undetermined',
      reason: dynamicStateProblem,
      inputs,
      gaps,
    };
  }

  const data = {
    subject,
    offsets: { ...offsets },
    inertiaResidual: inertiaResidualValue,
    awakeStreakSeconds,
    sleepStreakSeconds,
  };

  // 旧 computeAwareness 的固定 guards（16h/8h 等）不再当真实 guard：传入极大 guards 令旧固定 forced=null，
  // 再由 P2f 动态 guard 结果决定强制入睡/清醒；强制分支仍交旧 computeAwareness 原算式产生（不复制/伪造算式）。
  const TRIGGER = Number.MAX_SAFE_INTEGER;
  const baseConfig = {
    ...config,
    guards: { awakeLimitSeconds: TRIGGER, sleepEnoughSeconds: TRIGGER },
  };
  const result = computeAwarenessReading(baseConfig, data);

  if (result.status !== 'resolved') {
    return {
      schema: AWARENESS_READING_SCHEMA,
      status: 'undetermined',
      reason: result.reason,
      inputs,
      gaps,
    };
  }

  let reading = result;
  if (dynamicGuards.forcedSleep || dynamicGuards.forcedAwake) {
    const triggeredData = dynamicGuards.forcedSleep
      ? { ...data, awakeStreakSeconds: TRIGGER }
      : { ...data, sleepStreakSeconds: TRIGGER };
    const triggered = computeAwarenessReading(baseConfig, triggeredData);
    if (triggered.status !== 'resolved') {
      return {
        schema: AWARENESS_READING_SCHEMA,
        status: 'undetermined',
        reason: triggered.reason,
        inputs,
        gaps,
      };
    }
    reading = triggered;
  }

  // P3d：旧公式照常算出 reading（inputs.computedBand 保留），但 asleep 且状态已有有效 wakeBand(4–6) 时
  // 当前有效档位以 wakeBand 为准（不覆盖/不重写旧算式；醒来立即不再 asleep）。
  inputs.computedBand = isRecord(reading.value) && Number.isFinite(reading.value.band) ? reading.value.band : null;
  inputs.effectiveBand = inputs.computedBand;
  if (phase === SLEEP_PHASE.ASLEEP
    && Number.isInteger(state.wakeBand) && state.wakeBand >= 4 && state.wakeBand <= 6
    && isRecord(reading.value) && reading.value.forced !== 'awake') {
    if (reading.value.band !== state.wakeBand) {
      reading = {
        ...reading,
        value: { ...reading.value, band: state.wakeBand },
      };
    }
    inputs.effectiveBand = state.wakeBand;
  }

  return {
    schema: AWARENESS_READING_SCHEMA,
    status: 'resolved',
    reading,
    inputs,
    gaps,
  };
}

/** 世界侧 `world.wake`：醒来那一刻（phase=waking, sleeping=false）；只在 asleep 时返回 woke:true；重复 wake 幂等可见。 */
export function recordWorldWake(input = {}) {
  return recordEvent(input, 'wake');
}

function gapOf(code, message) {
  return { code, message };
}

function consolidationFailure(status, gaps, extra = {}) {
  return {
    schema: SLEEP_CONSOLIDATION_SCHEMA,
    ok: false,
    status,
    gaps,
    library: null,
    outcome: null,
    changed: false,
    writable: false,
    written: false,
    ...extra,
  };
}

/**
 * 醒来触发睡眠巩固：只读 `<runtimeDir>/memory.json` 现有条目，不造数、不新增第二记忆库。
 * 参数齐全才调用 compiled `simulateSleepConsolidation`；提供 `writeMemory(library, outcome)`
 * 且确有变化时调用一次。
 */
export function applySleepConsolidation(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'applySleepConsolidation 需要对象入参');
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  requireDataDir(input.dataDir);
  requireTime(input.now, 'now');
  const io = input.io ?? NODE_IO;

  let libraryDoc;
  try {
    libraryDoc = readMemoryLibrary(runtimeDir, {
      io,
      stage: 'sleep-wake',
      archiveId: isNonEmptyText(input.archiveId) ? input.archiveId.trim() : null,
    });
  } catch (error) {
    const code = error instanceof XinyunError ? error.code : 'FILE_CORRUPT';
    const raw = messageOf(error).replaceAll(runtimeDir, '<runtimeDir>');
    throw new XinyunError(code, `[sleep-wake] 记忆库读取失败（memory.json）：${raw}`, {
      stage: 'sleep-wake',
      retryable: false,
    });
  }

  if (libraryDoc === null) {
    return consolidationFailure('missing', [
      gapOf(SLEEP_CONSOLIDATION_GAP.MEMORY_FILE_MISSING, '记忆库 memory.json 缺失 ⇒ 不造记忆、不写'),
    ]);
  }

  const entries = libraryDoc.entries;
  const gaps = [];

  const missingParams = [];
  if (typeof input.isHighIntensity !== 'function') missingParams.push('isHighIntensity');
  if (!isFiniteNumber(input.strengthenFactor)) missingParams.push('strengthenFactor');
  if (!isFiniteNumber(input.attenuateFactor)) missingParams.push('attenuateFactor');
  if (missingParams.length > 0) {
    gaps.push(gapOf(
      SLEEP_CONSOLIDATION_GAP.CONSOLIDATION_PARAMS_MISSING,
      `缺睡眠巩固参数：${missingParams.join('、')}（compiled 口径：由调用方显式给，缺 ⇒ undetermined）⇒ 不写`,
    ));
  }

  const originalHasFiniteActivation = entries.map((entry) => isRecord(entry) && isFiniteNumber(entry.activation));
  const missingActivation = originalHasFiniteActivation.filter((has) => !has).length;
  let consolidationEntries = entries;

  if (missingActivation > 0) {
    const activation = activationOfEntries({
      entries,
      atEpochSeconds: input.now,
      activationDecayExponent: input.activationDecayExponent,
    });
    if (activation.status !== MEMORY_ACTIVATION_STATUS.OK) {
      const reasons = activation.gaps.map((gap) => gap.code).join('、');
      gaps.push(gapOf(
        SLEEP_CONSOLIDATION_GAP.ACTIVATION_MISSING,
        `记忆条目缺有限 activation（${String(missingActivation)}/${String(entries.length)} 条），且无法按 activationAt 计算（${reasons}）⇒ 不造 activation、不写`,
      ));
    } else {
      consolidationEntries = activation.entries;
    }
  }

  if (gaps.length > 0) return consolidationFailure('gap', gaps);

  let compiled;
  try {
    compiled = compiledSleepConsolidation().simulateSleepConsolidation({
      library: consolidationEntries,
      isHighIntensity: input.isHighIntensity,
      strengthenFactor: input.strengthenFactor,
      attenuateFactor: input.attenuateFactor,
    });
  } catch (error) {
    throw new XinyunError('CONSOLIDATION_FAILED', `[sleep-wake] 睡眠巩固失败：${messageOf(error)}`, {
      stage: 'sleep-wake',
      retryable: false,
    });
  }

  const resolved = compiled?.outcome;
  if (!resolved || resolved.status !== 'resolved') {
    return consolidationFailure('gap', [
      gapOf(
        SLEEP_CONSOLIDATION_GAP.CONSOLIDATION_UNDETERMINED,
        `睡眠巩固结果未定：${resolved?.reason ?? 'compiled 未给出原因'}`,
      ),
    ]);
  }

  const value = resolved.value;
  const outcome = {
    strengthenedIds: [...value.strengthenedIds],
    attenuatedIds: [...value.attenuatedIds],
    untouchedIds: [...value.untouchedIds],
    changes: value.changes.map((change) => ({ ...change })),
    triggerNote: value.triggerNote,
  };
  // 计算出的 activation 只用于本次巩固与 outcome；写回的 library 保持原条目形状
  // （原本没有 activation 字段的条目不新增该字段；原有 activation 的条目沿用旧路径）。
  const library = compiled.library.map((entry, index) => (
    originalHasFiniteActivation[index] ? entry : entries[index]
  ));
  const changed = outcome.changes.some((change) => change.activationAfter !== change.activationBefore);

  let written = false;
  if (changed && typeof input.writeMemory === 'function') {
    input.writeMemory(library, outcome);
    written = true;
  }

  return {
    schema: SLEEP_CONSOLIDATION_SCHEMA,
    ok: true,
    status: 'ok',
    gaps: [],
    library,
    outcome,
    changed,
    writable: changed,
    written,
  };
}

function skippedConsolidation(code, message) {
  return {
    schema: SLEEP_CONSOLIDATION_SCHEMA,
    ok: false,
    status: 'skipped',
    executed: false,
    gaps: [gapOf(code, message)],
    library: null,
    outcome: null,
    changed: false,
    writable: false,
    written: false,
  };
}

/**
 * `world.wake` 事件入口（函数层）：recordWorldWake；只有 woke === true 且有激活/参数/写口才执行巩固；
 * 否则返回结构化结果（woke、consolidation status/gaps）。不调模型、不新增定时器。
 */
export function worldWakeAndConsolidate(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'worldWakeAndConsolidate 需要对象入参');
  const runtimeDir = requireRuntimeDir(input.runtimeDir);
  const dataDir = requireDataDir(input.dataDir);
  const now = requireTime(input.now, 'now');
  const at = input.at === undefined || input.at === null ? now : requireTime(input.at, 'at');
  const io = input.io ?? NODE_IO;

  const wake = recordWorldWake({
    runtimeDir,
    at,
    now,
    io,
    ...(input.wakeKind === undefined ? {} : { wakeKind: input.wakeKind }),
    ...(input.bandBeforeWake === undefined ? {} : { bandBeforeWake: input.bandBeforeWake }),
  });
  if (wake.woke !== true) {
    const consolidation = skippedConsolidation(
      SLEEP_CONSOLIDATION_GAP.WAKE_NOT_TRIGGERED,
      'wake 到达时并非 sleeping 状态 ⇒ 不触发睡眠巩固',
    );
    return {
      schema: WORLD_WAKE_CONSOLIDATE_SCHEMA,
      ok: true,
      woke: false,
      wake,
      consolidation,
    };
  }

  if (typeof input.writeMemory !== 'function') {
    const consolidation = skippedConsolidation(
      SLEEP_CONSOLIDATION_GAP.WRITE_MEMORY_MISSING,
      '未提供 writeMemory 写口 ⇒ 不执行睡眠巩固写入（不造数）',
    );
    return {
      schema: WORLD_WAKE_CONSOLIDATE_SCHEMA,
      ok: false,
      woke: true,
      wake,
      consolidation,
    };
  }

  const applied = applySleepConsolidation({
    runtimeDir,
    dataDir,
    now,
    isHighIntensity: input.isHighIntensity,
    strengthenFactor: input.strengthenFactor,
    attenuateFactor: input.attenuateFactor,
    activationDecayExponent: input.activationDecayExponent,
    writeMemory: input.writeMemory,
    io,
    archiveId: input.archiveId,
  });
  const consolidation = { ...applied, executed: applied.status === 'ok' };
  return {
    schema: WORLD_WAKE_CONSOLIDATE_SCHEMA,
    ok: wake.ok === true && consolidation.ok === true,
    woke: true,
    wake,
    consolidation,
  };
}

export default {
  SLEEP_WAKE_SCHEMA,
  SLEEP_WAKE_VERSION,
  SLEEP_WAKE_FILE,
  SLEEP_WAKE_RELATIVE,
  SLEEP_WAKE_EVENT_LIMIT,
  SLEEP_PHASE,
  SLEEP_PHASES,
  SLEEP_PHASE_TRANSITIONS,
  SLEEP_PHASE_TEXT,
  SLEEP_ONSET_KINDS,
  WAKE_KINDS,
  SLEEP_WAKE_GAP,
  INITIAL_CONSTRUCTED_WAKE_BAND,
  isSleepPhase,
  sleepPhaseOfSleepingFlag,
  canTransitionSleepPhase,
  sleepPhaseText,
  SLEEP_CONSOLIDATION_SCHEMA,
  WORLD_WAKE_CONSOLIDATE_SCHEMA,
  AWARENESS_READING_SCHEMA,
  AWARENESS_READING_GAP,
  SLEEP_CONSOLIDATION_GAP,
  sleepWakePath,
  emptySleepWakeState,
  validateSleepWakeState,
  loadSleepWakeState,
  recordWorldSleep,
  recordWorldWake,
  writeWakeEnergyOfSleepState,
  awarenessReadingOfSleepState,
  requestSleep,
  markDrowsy,
  settleWaking,
  initializeSleepWakeState,
  applySleepConsolidation,
  worldWakeAndConsolidate,
};
