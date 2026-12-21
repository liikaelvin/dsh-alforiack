/**
 * lib/activity-sensor.js —— **空闲感受器（函数层）**：只读感知环境，不改状态、不写盘
 *
 * 口径（2026-12-19 新目标／所有者）：
 *  - 全插件唯一“在动”的东西将是空闲感受器／脉冲；本件只是它的**纯读函数层**：
 *    显式接收 `runtimeDir`、`dataDir`、`now`（epoch 秒）、`previousSnapshots`；
 *    不读 cwd、不写盘、不建第二状态源、不持任何内存状态；
 *  - 从现有档案文件只读产生“感受／变化”：
 *      初始 15 轴（S1–S8、P1–P7）→ 只做**语义摘要**（给提示词用；不做触发阈值、不判档）；
 *      当前情绪／感情／派生量；最后用户活动；世界时段／睡眠；悬着／未结的期待；
 *      可选能力清单（传入宿主 tools 时自动发现，变化计入 changes）；
 *  - **changes**：只有与上一次指纹相比确有变化才非空；`wake = changes.length > 0`；
 *    首次运行（没有 previousSnapshots）只建立基线，**不把历史全部当新变化**；
 *  - 坏文件 fail-visible：已有文件 JSON 损坏或形状不对 ⇒ 抛 `FILE_CORRUPT`（不吞、不当空）；
 *    缺失文件 ⇒ 在读数里如实标 `missing` 并记 gaps；
 *  - 输出不含内部绝对路径／密钥样式（错误消息也只带文件名，不带绝对路径）。
 *
 * 说明：`previousSnapshots` 可传上一次（或多次）读数／指纹；取最后一项的 `.fingerprint`
 * （或直接就是指纹对象）。本件不持久化它——由调用方负责保存上一次读数/指纹。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { XinyunError } from './errors.js';
import { discoverIdleCapabilities, sanitizeIdleText } from './idle-candidates.js';
import { SLEEP_PHASE, sleepPhaseText, validateSleepWakeState } from './sleep-wake.js';

export const ACTIVITY_SENSOR_SCHEMA = 'xinyun-activity-sensor/v1';
export const SENSOR_AXIS_IDS = Object.freeze(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);

const EMOTION_DIMS = Object.freeze([
  ['emo_joy', '喜悦'], ['emo_sadness', '悲伤'], ['emo_acceptance', '接纳'], ['emo_disgust', '厌恶'],
  ['emo_fear', '恐惧'], ['emo_anger', '愤怒'], ['emo_surprise', '惊讶'], ['emo_relief', '舒缓'],
  ['emo_approach', '亲近'], ['emo_distance', '疏离'],
]);
const AFFECTION_DIMS = Object.freeze([
  ['aff_intimacy', '亲密'], ['aff_trust', '信任'], ['aff_commitment', '承诺'],
  ['aff_longing', '渴望'], ['aff_attach_anx', '依恋焦虑'], ['aff_attach_avo', '依恋回避'],
]);
// aff_longing 没有 main 基座，只由期待窗口驱动；新档尚无期待值是正常状态，不应让整个 idle 材料失败。
const AFFECTION_OPTIONAL_DIMS = Object.freeze(['aff_longing']);
const DERIVED_DIMS = Object.freeze([['valence', '正负'], ['ambivalence', '矛盾'], ['arousal', '激活']]);

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const messageOf = (error) => (error instanceof Error ? error.message : String(error));
const round3 = (value) => Math.round(value * 1000) / 1000;

function fail(code, message, detail) {
  throw new XinyunError(code, `[activity-sensor] ${message}`, {
    stage: 'activity-sensor',
    ...(detail === undefined ? {} : { detail }),
  });
}

function requireText(value, where) {
  if (!isNonEmptyText(value)) fail('INVALID_INPUT', `${where} 必须显式传入（不允许依赖 cwd）`);
  return value.trim();
}

/** 只读文件（缺 ⇒ exists:false；坏 JSON／坏编码读��� ⇒ 抛 FILE_CORRUPT，不吞）。 */
function readJsonStrict(file, label) {
  if (!existsSync(file)) return { exists: false, value: null };
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
  } catch (error) {
    fail('FILE_CORRUPT', `${label} 不是合法 JSON：${messageOf(error)}`);
  }
  return { exists: true, value: raw };
}

function textOrNull(value) {
  return isNonEmptyText(value) ? sanitizeIdleText(value, 120) : null;
}

/* ────────────────────────── 读取各面（只读） ────────────────────────── */

function readAxisSemantics(dataDir, gaps) {
  const reading = readJsonStrict(join(dataDir, 'preset-axis.json'), 'preset-axis.json');
  const map = new Map();
  if (!reading.exists) {
    gaps.push('preset-axis.json 缺失：15 轴只能给出占位语义');
    return map;
  }
  if (!isRecord(reading.value)) fail('FILE_CORRUPT', 'preset-axis.json 形状不对（顶层不是对象）');
  const axisRows = [
    ...(Array.isArray(reading.value.axes) ? reading.value.axes : []),
    ...(Array.isArray(reading.value.personalityAxes) ? reading.value.personalityAxes : []),
  ];
  for (const row of axisRows) {
    if (!isRecord(row) || typeof row.id !== 'string') continue;
    const question = typeof row.question === 'string' ? sanitizeIdleText(row.question, 100) : '';
    const poles = isRecord(row.poles) ? row.poles : null;
    const left = poles !== null && isRecord(poles.left) ? poles.left : null;
    const right = poles !== null && isRecord(poles.right) ? poles.right : null;
    if (left === null || right === null) continue;
    map.set(row.id, {
      question,
      left: { semantics: typeof left.semantics === 'string' ? sanitizeIdleText(left.semantics, 120) : '', endpoint: left.endpoint === 'max' ? 'max' : 'min' },
      right: { semantics: typeof right.semantics === 'string' ? sanitizeIdleText(right.semantics, 120) : '', endpoint: right.endpoint === 'max' ? 'max' : 'min' },
    });
  }
  return map;
}

function readAxes(snapshot, axisMap, gaps) {
  const initParams = isRecord(snapshot?.initParams) ? snapshot.initParams : null;
  const initialRaw = initParams !== null && isRecord(initParams.axes) ? initParams.axes : null;
  const currentRaw = initParams !== null && isRecord(initParams.axisValues) ? initParams.axisValues : initialRaw;
  if (snapshot !== null && initialRaw === null) gaps.push('snapshot.initParams.axes 缺失：读不到 15 轴初始值');
  if (snapshot !== null && initParams !== null && !isRecord(initParams.axisValues)) {
    gaps.push('snapshot.initParams.axisValues 缺失：当前轴值按初始值读（不另造）');
  }
  const items = [];
  const rawParts = [];
  for (const id of SENSOR_AXIS_IDS) {
    const def = axisMap.get(id) ?? null;
    const initial = initialRaw !== null && isFiniteNumber(initialRaw[id]) ? initialRaw[id] : null;
    const current = currentRaw !== null && isFiniteNumber(currentRaw[id]) ? currentRaw[id] : initial;
    let pole = 'unknown';
    let semantic = '（没读到轴值／语义）';
    if (current !== null && def !== null) {
      if (current === 0) {
        pole = 'center';
        semantic = `${def.left.semantics}／${def.right.semantics}（居中）`;
      } else {
        const maxSidePole = def.left.endpoint === 'min' ? 'right' : 'left';
        const minSidePole = maxSidePole === 'right' ? 'left' : 'right';
        pole = current > 0 ? maxSidePole : minSidePole;
        semantic = def[pole].semantics || '（语义缺失）';
      }
    } else if (current !== null) {
      pole = current === 0 ? 'center' : current > 0 ? 'max' : 'min';
      semantic = `（语义表缺失，倾向 ${pole}）`;
    }
    items.push({
      id,
      question: def?.question ?? '',
      pole,
      semantic,
      shifted: initial !== null && current !== null && current !== initial,
    });
    rawParts.push(`${id}:${pole}:${current === null ? 'null' : String(current)}`);
  }
  const text = items.map((item) => `${item.id}${item.question === '' ? '' : ` ${item.question}`}：${item.semantic}`).join('\n');
  return { status: items.some((item) => item.pole !== 'unknown') ? 'ok' : 'missing', items, text, rawKey: rawParts.join('|') };
}

function dimsOf(source, dims, gaps, label, optionalKeys = []) {
  if (!isRecord(source)) {
    gaps.push(`${label} 缺失：读不到这一组读数`);
    return { status: 'missing', values: {}, text: '' };
  }
  const values = {};
  const missing = [];
  const optional = new Set(optionalKeys);
  let requiredCount = 0;
  let requiredMissing = 0;
  for (const [key, name] of dims) {
    if (isFiniteNumber(source[key])) {
      values[key] = round3(source[key]);
      if (!optional.has(key)) requiredCount += 1;
    } else if (optional.has(key)) {
      // 可选驱动维缺值：如实缺席，但不阻断 idle 材料
    } else {
      missing.push(name);
      requiredCount += 1;
      requiredMissing += 1;
    }
  }
  if (missing.length > 0) gaps.push(`${label} 缺维：${missing.join('、')}`);
  const text = dims
    .filter(([key]) => key in values)
    .map(([key, name]) => `${name} ${String(values[key])}`)
    .join('；');
  return {
    status: requiredCount > 0 && requiredMissing === requiredCount ? 'missing' : 'ok',
    values,
    text,
  };
}

function readEmotion(character, snapshot, gaps) {
  const emotion = dimsOf(character?.emotion, EMOTION_DIMS, gaps, 'character.emotion');
  let restingSource = null;
  if (isRecord(character?.restingDrift) && isRecord(character.restingDrift.rest)) restingSource = character.restingDrift.rest;
  else if (isRecord(character?.resting)) restingSource = character.resting;
  else if (isRecord(snapshot?.initParams) && isRecord(snapshot.initParams.resting)) restingSource = snapshot.initParams.resting;
  else if (isRecord(character?.emotionResting)) restingSource = character.emotionResting;
  const resting = restingSource === null ? null : dimsOf(restingSource, EMOTION_DIMS, [], 'character.resting');
  return { status: emotion.status, values: emotion.values, resting: resting === null ? null : resting.values, text: emotion.text, rawKey: JSON.stringify(emotion.values) + '|' + JSON.stringify(resting?.values ?? null) };
}

function readLastActivity(runtimeDir, now, gaps) {
  const turnsDir = join(runtimeDir, 'turns');
  if (!existsSync(turnsDir)) {
    gaps.push('turns/ 缺失：读不到最后用户活动');
    return { status: 'missing', turn: null, at: null, atIso: null, idleSeconds: null, lastUserMessage: '', rawKey: 'none' };
  }
  let names;
  try {
    names = readdirSync(turnsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /^\d{4,}\.json$/u.test(entry.name))
      .map((entry) => entry.name);
  } catch (error) {
    fail('FILE_CORRUPT', `turns/ 目录读取失败：${messageOf(error)}`);
  }
  if (names.length === 0) {
    gaps.push('turns/ 里还没有轮档：读不到最后用户活动');
    return { status: 'missing', turn: null, at: null, atIso: null, idleSeconds: null, lastUserMessage: '', rawKey: 'none' };
  }
  names.sort((a, b) => Number.parseInt(b, 10) - Number.parseInt(a, 10));
  const latestName = names[0];
  const reading = readJsonStrict(join(turnsDir, latestName), `turns/${latestName}`);
  if (!isRecord(reading.value)) fail('FILE_CORRUPT', `turns/${latestName} 不是对象`);
  const turn = reading.value;
  if (!isFiniteNumber(turn.at)) {
    gaps.push(`turns/${latestName} 缺有效 at：读不到最后用户活动时刻`);
  }
  const at = isFiniteNumber(turn.at) ? turn.at : null;
  const turnNo = Number.isInteger(turn.turn) ? turn.turn : Number.parseInt(latestName, 10);
  const idleSeconds = at === null ? null : now - at;
  if (idleSeconds !== null && idleSeconds < 0) gaps.push('now 早于最后用户活动时刻（时钟口径需核对）');
  const user = typeof turn.user === 'string' ? sanitizeIdleText(turn.user, 80) : '';
  return {
    status: at === null ? 'missing' : 'ok',
    turn: turnNo,
    at,
    atIso: at === null ? null : new Date(at * 1000).toISOString(),
    idleSeconds,
    lastUserMessage: user,
    rawKey: at === null ? 'none' : `${String(turnNo)}:${String(at)}`,
  };
}

function readWorld(snapshot, gaps) {
  const worldRaw = isRecord(snapshot?.world) ? snapshot.world : null;
  if (worldRaw === null) {
    gaps.push('snapshot.world 缺失：读不到世界／时段');
    return {
      status: 'missing', section: null, weather: null, daypart: null, mode: null, nature: null, civ: null, sync: null,
      text: '', rawKey: 'none',
    };
  }
  const world = {
    status: 'ok',
    section: textOrNull(worldRaw.section),
    weather: textOrNull(worldRaw.weather),
    daypart: textOrNull(worldRaw.daypart),
    mode: textOrNull(worldRaw.mode),
    nature: textOrNull(worldRaw.nature),
    civ: textOrNull(worldRaw.civ),
    sync: typeof worldRaw.sync === 'boolean' ? worldRaw.sync : null,
  };
  const parts = [];
  if (world.section !== null) parts.push(world.section);
  if (world.weather !== null) parts.push(`天气 ${world.weather}`);
  if (world.daypart !== null) parts.push(`时段 ${world.daypart}`);
  if (world.mode !== null) parts.push(`模式 ${world.mode}`);
  world.text = parts.join('｜');
  world.rawKey = `${world.section}|${world.weather}|${world.daypart}|${world.mode}|${world.nature}|${world.civ}`;
  return world;
}

function readWorldSleepState(runtimeDir) {
  const reading = readJsonStrict(join(runtimeDir, 'xinyun', 'sleep-wake.json'), 'xinyun/sleep-wake.json');
  if (!reading.exists) return null;
  try {
    return validateSleepWakeState(reading.value);
  } catch (error) {
    fail(
      'FILE_CORRUPT',
      `xinyun/sleep-wake.json 形状不对或 phase 无效（期望 xinyun-sleep-wake/v1 · awake|drowsy|asleep|waking）：${messageOf(error)}`,
    );
  }
}

function worldSleepTextOf(phase) {
  if (phase === SLEEP_PHASE.ASLEEP) return '世界侧：她睡着了（asleep · world.sleep）';
  if (phase === SLEEP_PHASE.WAKING) return '世界侧：她刚醒，带着睡眠惯性（waking）';
  if (phase === SLEEP_PHASE.DROWSY) return '世界侧：她困了，仍能说话（drowsy）';
  if (phase === SLEEP_PHASE.AWAKE) return '世界侧：她醒着（awake）';
  return '';
}

function readExpectations(runtimeDir, now, gaps) {
  const reading = readJsonStrict(join(runtimeDir, 'expectations.json'), 'expectations.json');
  const base = {
    status: 'missing', total: 0, pending: 0, fulfilled: 0, missed: 0, overdueCount: 0, rows: [], text: '', rawKey: 'none',
  };
  if (!reading.exists) {
    gaps.push('expectations.json 缺失：读不到悬着的期待');
    return base;
  }
  const raw = reading.value;
  if (!isRecord(raw) || !Array.isArray(raw.records)) {
    fail('FILE_CORRUPT', 'expectations.json 形状不对（缺 records 数组）');
  }
  const nowMs = now * 1000;
  const counts = { total: raw.records.length, pending: 0, fulfilled: 0, missed: 0 };
  const pending = [];
  for (const [index, row] of raw.records.entries()) {
    if (!isRecord(row)) fail('FILE_CORRUPT', `expectations.json records[${String(index)}] 不是对象`);
    if (row.state === 'pending') counts.pending += 1;
    else if (row.state === 'fulfilled') counts.fulfilled += 1;
    else if (row.state === 'missed') counts.missed += 1;
    if (row.state !== 'pending') continue;
    if (!isFiniteNumber(row.dueAt)) fail('FILE_CORRUPT', `expectations.json records[${String(index)}].dueAt 必须是有限毫秒数`);
    const what = typeof row.what === 'string' ? sanitizeIdleText(row.what, 80) : '';
    pending.push({
      what: what === '' ? '（未写内容）' : what,
      dueAt: row.dueAt,
      dueAtIso: new Date(row.dueAt).toISOString(),
      overdue: row.dueAt < nowMs,
      kindLabel: row.kind === 'implicit' ? '隐形' : '明示',
    });
  }
  pending.sort((a, b) => (a.dueAt - b.dueAt) || (a.what < b.what ? -1 : a.what > b.what ? 1 : 0));
  const overdueCount = pending.filter((row) => row.overdue).length;
  const text = pending.length === 0
    ? '没有悬着的期待'
    : `悬着 ${String(pending.length)} 条（其中已过期 ${String(overdueCount)} 条）：`
      + pending.slice(0, 8).map((row) => `${row.what}（到期 ${row.dueAtIso.slice(0, 16).replace('T', ' ')}UTC${row.overdue ? '，已过期' : ''}，${row.kindLabel}）`).join('；');
  return {
    ...counts,
    status: 'ok',
    overdueCount,
    rows: pending,
    text,
    rawKey: `${String(counts.pending)}:${String(overdueCount)}:${pending.map((row) => `${row.what}@${String(row.dueAt)}`).join(';')}`,
  };
}

function readChains(runtimeDir, now, gaps) {
  const reading = readJsonStrict(join(runtimeDir, 'expectation-chains.json'), 'expectation-chains.json');
  const base = { status: 'missing', openCount: 0, topics: [], text: '', rawKey: 'none' };
  if (!reading.exists) {
    // 新档案没有链文件等于“没有未结期待链”，不是材料失败；坏文件仍然 fail-visible。
    return base;
  }
  const raw = reading.value;
  if (!isRecord(raw) || !Array.isArray(raw.chains)) {
    fail('FILE_CORRUPT', 'expectation-chains.json 形状不对（缺 chains 数组）');
  }
  const open = [];
  for (const [index, chain] of raw.chains.entries()) {
    if (!isRecord(chain)) fail('FILE_CORRUPT', `expectation-chains.json chains[${String(index)}] 不是对象`);
    if (chain.status !== 'open') continue;
    const topic = typeof chain.topic === 'string' ? sanitizeIdleText(chain.topic, 80) : '';
    const lastAt = isFiniteNumber(chain.lastAt) ? chain.lastAt : null;
    const expiresAt = isFiniteNumber(chain.expiresAt) ? chain.expiresAt : null;
    open.push({
      topic: topic === '' ? '（未写主题）' : topic,
      pointsCount: Array.isArray(chain.points) ? chain.points.length : 0,
      lastAt,
      expiresAt,
      expired: expiresAt !== null && expiresAt < now,
    });
  }
  const topics = open.map((row) => row.topic);
  const text = open.length === 0
    ? '没有未结的期待链'
    : `未结 ${String(open.length)} 条：` + open.slice(0, 8).map((row) => `${row.topic}（${String(row.pointsCount)} 个段点${row.expired ? '，已过期' : ''}）`).join('；');
  return {
    status: 'ok',
    openCount: open.length,
    topics,
    text,
    rawKey: open.map((row) => `${row.topic}@${String(row.lastAt)}`).join(';'),
  };
}

function readCapabilities(tools) {
  if (tools === undefined) {
    return { status: 'not-provided', items: [], gaps: [], text: '', rawKey: 'not-provided' };
  }
  const discovered = discoverIdleCapabilities(tools);
  const items = discovered.items.map((item) => ({
    name: item.name,
    description: item.description,
    needsConsent: item.needsConsent,
  }));
  const text = items.length === 0
    ? '（没有发现已装工具）'
    : `已装工具 ${String(items.length)} 个（都需要先征得用户同意才能用）：` + items.map((item) => item.name).join('、');
  return {
    status: 'ok',
    items,
    gaps: discovered.gaps,
    text,
    rawKey: items.map((item) => `${item.name}:${String(item.needsConsent)}`).join(';'),
  };
}

/* ────────────────────────── 变化比较 ────────────────────────── */

const CHANGE_LABELS = Object.freeze({
  axes: '15 轴语义倾向',
  emotion: '当前情绪',
  resting: '情绪静息基线',
  affection: '当前感情',
  derived: '情绪派生量',
  activity: '他最近的活动',
  world: '世界／时段',
  sleep: '睡眠状态',
  expectations: '悬着的期待',
  chains: '未结的期待链',
  capabilities: '可用能力清单',
});

function previousFingerprintOf(previousSnapshots) {
  if (previousSnapshots === undefined || previousSnapshots === null) return null;
  const list = Array.isArray(previousSnapshots) ? previousSnapshots : [previousSnapshots];
  if (list.length === 0) return null;
  const last = list[list.length - 1];
  if (!isRecord(last)) {
    fail('INVALID_INPUT', 'previousSnapshots 的最后一项必须是读数对象或指纹对象');
  }
  const fp = isRecord(last.fingerprint) ? last.fingerprint : last;
  if (!isRecord(fp)) fail('INVALID_INPUT', 'previousSnapshots 里的指纹必须是对象');
  return fp;
}

function diffFingerprints(prev, current) {
  if (prev === null) return [];
  const changes = [];
  for (const [key, label] of Object.entries(CHANGE_LABELS)) {
    if (!(key in prev)) continue;
    if (prev[key] !== current[key]) {
      changes.push({ kind: key, text: `【变化】${label}有变化` });
    }
  }
  return changes;
}

/**
 * 读一次环境（纯读、不写盘）。
 *
 * @param {object} input
 * @param {string} input.runtimeDir 显式档案运行目录（<workspace>/app/runtime）
 * @param {string} input.dataDir 显式数据目录（app/data）
 * @param {number} input.now 此刻（epoch 秒）
 * @param {object|readonly object[]|null} [input.previousSnapshots] 上一次读数／指纹（首次运行不传或空数组）
 * @param {readonly object[]} [input.tools] 可选：宿主已装工具清单（自动发现能力及其变化）
 */
export function readActivitySensor(input = {}) {
  if (!isRecord(input)) fail('INVALID_INPUT', 'readActivitySensor 需要对象入参');
  const runtimeDir = requireText(input.runtimeDir, 'runtimeDir');
  const dataDir = requireText(input.dataDir, 'dataDir');
  const now = input.now;
  if (!isFiniteNumber(now)) fail('INVALID_INPUT', `now 必须是有限 epoch 秒（实得 ${JSON.stringify(now) ?? 'undefined'}）`);
  const gaps = [];

  const prevFingerprint = previousFingerprintOf(input.previousSnapshots);

  const snapshotReading = readJsonStrict(join(runtimeDir, 'snapshot.json'), 'snapshot.json');
  let snapshot = null;
  if (!snapshotReading.exists) {
    gaps.push('snapshot.json 缺失：状态快照读不到');
  } else if (!isRecord(snapshotReading.value)) {
    fail('FILE_CORRUPT', 'snapshot.json 顶层不是对象');
  } else {
    snapshot = snapshotReading.value;
  }

  const axisMap = readAxisSemantics(dataDir, gaps);
  const axes = readAxes(snapshot, axisMap, gaps);
  const character = snapshot !== null && isRecord(snapshot.character) ? snapshot.character : null;
  const emotion = readEmotion(character, snapshot, gaps);
  const affection = dimsOf(character?.affection, AFFECTION_DIMS, gaps, 'character.affection', AFFECTION_OPTIONAL_DIMS);
  const derived = dimsOf(character?.derived, DERIVED_DIMS, gaps, 'character.derived');
  const lastActivity = readLastActivity(runtimeDir, now, gaps);
  const world = readWorld(snapshot, gaps);
  const worldSleepState = readWorldSleepState(runtimeDir);
  const worldPhase = worldSleepState === null ? null : worldSleepState.phase;
  const sleep = {
    status: worldSleepState === null ? 'missing' : 'ok',
    phase: worldPhase,
    phaseText: worldPhase === null ? null : sleepPhaseText(worldPhase),
    worldSleeping: worldPhase === null ? null : worldPhase === SLEEP_PHASE.ASLEEP,
    sleeping: worldPhase === SLEEP_PHASE.ASLEEP,
    text: worldSleepTextOf(worldPhase),
    rawKey: `world-sleep:${String(worldPhase)}`,
  };
  const expectations = readExpectations(runtimeDir, now, gaps);
  const chains = readChains(runtimeDir, now, gaps);
  const capabilities = readCapabilities(input.tools);
  if (capabilities.gaps.length > 0) gaps.push(...capabilities.gaps.map((gap) => `能力发现：${gap}`));

  const fingerprint = {
    axes: axes.rawKey,
    emotion: emotion.rawKey,
    resting: JSON.stringify(emotion.resting),
    affection: JSON.stringify(affection.values),
    derived: JSON.stringify(derived.values),
    activity: lastActivity.rawKey,
    world: world.rawKey,
    sleep: sleep.rawKey,
    expectations: expectations.rawKey,
    chains: chains.rawKey,
    capabilities: capabilities.rawKey,
  };
  const changes = diffFingerprints(prevFingerprint, fingerprint);
  const firstRun = prevFingerprint === null;

  return {
    schema: ACTIVITY_SENSOR_SCHEMA,
    ok: gaps.length === 0,
    now,
    nowMs: now * 1000,
    firstRun,
    wake: changes.length > 0,
    changes,
    axes: { status: axes.status, items: axes.items, text: axes.text },
    emotion: { status: emotion.status, values: emotion.values, resting: emotion.resting, text: emotion.text },
    affection: { status: affection.status, values: affection.values, text: affection.text },
    derived: { status: derived.status, values: derived.values, text: derived.text },
    lastUserActivity: {
      status: lastActivity.status,
      turn: lastActivity.turn,
      at: lastActivity.at,
      atIso: lastActivity.atIso,
      idleSeconds: lastActivity.idleSeconds,
      lastUserMessage: lastActivity.lastUserMessage,
    },
    world: { ...world },
    sleep: { ...sleep },
    expectations: {
      status: expectations.status,
      total: expectations.total,
      pending: expectations.pending,
      fulfilled: expectations.fulfilled,
      missed: expectations.missed,
      overdueCount: expectations.overdueCount,
      rows: expectations.rows,
      text: expectations.text,
    },
    chains: {
      status: chains.status,
      openCount: chains.openCount,
      topics: chains.topics,
      text: chains.text,
    },
    capabilities: {
      status: capabilities.status,
      items: capabilities.items,
      text: capabilities.text,
    },
    fingerprint,
    gaps,
  };
}

export default {
  ACTIVITY_SENSOR_SCHEMA,
  SENSOR_AXIS_IDS,
  readActivitySensor,
};
