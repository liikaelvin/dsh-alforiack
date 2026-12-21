/**
 * lib/init-snapshot.js —— 初始断面补全／旧档案安全回填（薄适配已编译原实现）
 *
 * 复用 app/dist 的原口径：
 *  - `core/init/snapshot-emotion.js:emotionInitOfBits / affectionBaseSeedOf / copyOnce / assertTwoValues`
 *  - `core/init/world-seed.js:resolveWorldSeedFromText`
 *  - `core/init/archive-form.js:toDeadArchive`（死档案六项不变量）
 *  - `core/snapshot.js:inputsOfSnapshot / deriveSnapshotView / slimSnapshotOf / INPUT_STATE_PATHS`
 *  - `core/perception/world-shape.js:shapeOf`、`core/init/preset-gen.js:restingOf／affectionBaseOf`（缺口登记）
 *  - `core/init/init-params.js:readInitParams`（initParams 断面块只读校验；形状同 `init-params/v1`）
 *  - `core/numeric/vad-loads.js:readVadLoads`（显式 dataDir，不靠 cwd）
 *
 * 新档案：confirm 落盘前按 `INPUT_STATE_PATHS` 生成完整断面（at/turn=0、character.archive/emotion/
 * affection/memory.count、world.nature/civ/seed/seedSource、initParams），保留既有 classId/preset/gates/gaps。
 * initParams：axes/axisValues/personaAxes/resting/affectionBase 全部来自 profile.result.axes＋classId 经
 * compiled 原函数（emotionInitOfBits 十维静息＝preset-gen restingOf 九维＋端点表第十维；affectionBaseOf 给值维），
 * 不发明、不补 aff_longing；at＝confirm 时刻，source 如实标；失败 fail-visible 不写半截。
 * 旧档案：仅补缺失/不完整/坏的输入、状态、initParams（initParams 从 init-state.profile.result.axes＋
 * snapshot.classId 推导，已有合法 initParams 保留；即使旧快照已 complete 或已有 initBackfill，只要缺
 * initParams／initParams 不完整或坏且可推导就补/重算），保留 turn/at/archive/world/历史与既有值；写
 * `initBackfill` 元信息并在 gaps 记一条「非原始状态」说明；全部校验通过后原子写，失败不破坏盘上 snapshot。
 * 诊断 `complete` 语义包含 initParams 是否合法完整（缺/不完整/坏 ⇒ complete:false、missing 含 initParams）。
 */
import { ensureCompiledDataPaths, DEFAULT_DATA_DIR } from './compiled-data-paths.js';
import { join } from 'node:path';

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';
import { xinyunPaths, hashCanonical } from './archive-store.js';

export const SNAPSHOT_SCHEMA = 'snapshot/1';
export const BACKFILL_SCHEMA = 'xinyun-snapshot-backfill/v1';
export const MEMORY_LIBRARY_SCHEMA = 'memory-library/v1';
export const INIT_PARAMS_KEY = 'initParams';
export const INIT_PARAMS_VERSION = 'init-params/v1';
export const INIT_PARAMS_AXIS_IDS = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];
export const INIT_PARAMS_PERSONA_IDS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];
/** 旧 13 轴（S1–S8、P1–P5）只作为历史档案形态保留在磁盘上；本插件不再兼容回填或新建。 */
export const INIT_PARAMS_SOURCE_CONFIRM = 'init/confirm: profile.result.axes ＋ classId → compiled preset-gen restingOf／affectionBaseOf（init-snapshot 补全）';
export const INIT_PARAMS_SOURCE_BACKFILL = 'snapshot-backfill: init-state.steps.profile.result.axes ＋ snapshot.classId → compiled preset-gen restingOf／affectionBaseOf（非原始封存参数）';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));
const nowSecondsDefault = () => Math.floor(Date.now() / 1000);

function compiled() {
  ensureCompiledDataPaths();
  return {
    snapshot: loadSync('../../../app/dist/core/snapshot.js'),
    emotion: loadSync('../../../app/dist/core/init/snapshot-emotion.js'),
    worldSeed: loadSync('../../../app/dist/core/init/world-seed.js'),
    worldShape: loadSync('../../../app/dist/core/perception/world-shape.js'),
    vadLoads: loadSync('../../../app/dist/core/numeric/vad-loads.js'),
    presetGen: loadSync('../../../app/dist/core/init/preset-gen.js'),
    initParams: loadSync('../../../app/dist/core/init/init-params.js'),
  };
}

function atPath(raw, path) {
  let node = raw;
  for (const key of path.split('.')) {
    if (!isRecord(node)) return undefined;
    node = node[key];
  }
  return node;
}

function deepMerge(base, patch) {
  const merged = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const old = base[key];
    merged[key] = isRecord(value) && isRecord(old) ? deepMerge(old, value) : value;
  }
  return merged;
}

function finiteNumberMap(value) {
  if (!isRecord(value)) return {};
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (isFiniteNumber(item)) out[key] = item;
  }
  return out;
}

function readMemoryEntries(memoryPath, io = NODE_IO) {
  let raw;
  try {
    raw = readJsonFile(memoryPath, io);
  } catch (error) {
    throw new Error(`[init-snapshot] 记忆库 JSON 损坏（${memoryPath}）：${errorMessage(error)}`);
  }
  if (raw === null) return [];
  if (!isRecord(raw)) throw new Error(`[init-snapshot] 记忆库不是 JSON 对象（${memoryPath}）`);
  if (raw.schema !== MEMORY_LIBRARY_SCHEMA) {
    throw new Error(`[init-snapshot] 记忆库 schema 不支持：${String(raw.schema)}（期望 ${MEMORY_LIBRARY_SCHEMA}，${memoryPath}）`);
  }
  if (!Array.isArray(raw.entries)) throw new Error(`[init-snapshot] 记忆库 entries 必须是数组（${memoryPath}）`);
  return raw.entries;
}

function assertDerivable(candidate, dataDir, where) {
  const c = compiled();
  let vadLoads;
  try {
    vadLoads = c.vadLoads.readVadLoads(join(dataDir, 'vad-loads.json'));
  } catch (error) {
    throw new Error(`[init-snapshot] 必需数据件不可用（${where}）：${errorMessage(error)}`);
  }
  let view;
  try {
    view = c.snapshot.deriveSnapshotView(c.snapshot.inputsOfSnapshot(candidate), { vadLoads });
  } catch (error) {
    throw new Error(`[init-snapshot] 派生视图自检不通过（${where}）⇒ 不落盘：${errorMessage(error)}`);
  }
  const empty = [];
  const requireBlock = (name, value) => {
    if (!isRecord(value) || Object.keys(value).length === 0) empty.push(name);
  };
  requireBlock('preset.values', view.preset.values);
  requireBlock('character.emotionResting', view.character.emotionResting);
  requireBlock('character.affectionBase', view.character.affectionBase);
  requireBlock('character.expression', view.character.expression);
  for (const name of ['weather', 'daypart', 'section', 'description']) {
    const value = view.world[name];
    if (typeof value !== 'string' || value.trim() === '') empty.push(`world.${name}`);
  }
  if (!Array.isArray(view.world.weatherWeights) || view.world.weatherWeights.length === 0) empty.push('world.weatherWeights');
  if (empty.length > 0) {
    throw new Error(`[init-snapshot] 派生视图自检不通过（${where}）⇒ 不落盘：派生块为空 ${empty.join('、')}`);
  }
  return view;
}

function resolveSeed({ world, previousSnapshot, entropy }) {
  const c = compiled();
  if (isRecord(previousSnapshot) && isRecord(previousSnapshot.world)) {
    const priorValue = previousSnapshot.world.seed;
    const priorSource = previousSnapshot.world.seedSource;
    if (typeof priorValue === 'string' && priorValue.trim() !== '') {
      const source = c.worldSeed.SEED_SOURCES.includes(priorSource)
        ? priorSource
        : c.worldSeed.resolveWorldSeedFromText(priorValue, entropy).source;
      return { source, value: priorValue, generated: false };
    }
  }
  const seedText = isRecord(world) && typeof world.seed === 'string' ? world.seed : '';
  return c.worldSeed.resolveWorldSeedFromText(seedText, entropy);
}

function validateClassId(raw) {
  const classId = raw.classId;
  if (typeof classId !== 'string' || !/^[LR]+$/u.test(classId)) {
    throw new Error(`[init-snapshot] 断面缺 classId（或非 L／R 极性串）：预设／静息／感情基线／表达都无从现算（不默认某一类），收到 ${String(classId)}`);
  }
  return classId;
}

/** 合法轴集只有 15 轴（S1–S8、P1–P7）：旧 13 轴不再兼容回填；旧文件本身不删除。 */
const AXIS_SET_NEW = Object.freeze({
  kind: 'new15', axisIds: INIT_PARAMS_AXIS_IDS, personaIds: INIT_PARAMS_PERSONA_IDS,
});

function axisSetOf(raw) {
  if (!isRecord(raw)) return null;
  const keys = Object.keys(raw);
  const keySet = new Set(keys);
  return keys.length === AXIS_SET_NEW.axisIds.length && AXIS_SET_NEW.axisIds.every((id) => keySet.has(id))
    ? AXIS_SET_NEW
    : null;
}

function legalAxisSetOf(raw, where) {
  if (!isRecord(raw)) {
    throw new Error(`[init-snapshot] ${where}缺 15 轴（profile.result.axes）：initParams 无从生成（不默认、不拿 0 顶；旧 13 轴不再兼容）`);
  }
  const set = axisSetOf(raw);
  if (set !== null) return set;
  const keys = Object.keys(raw);
  const missing = INIT_PARAMS_AXIS_IDS.filter((id) => !keys.includes(id));
  const extra = keys.filter((id) => !INIT_PARAMS_AXIS_IDS.includes(id));
  throw new Error(`[init-snapshot] ${where}的轴集不合法（须为 15 轴 S1–S8、P1–P7；旧 13 轴不再兼容；不得混合、其余数量不收、不补造）：缺 ${missing.join('、') || '无'}；多 ${extra.join('、') || '无'}；收到 ${keys.join('／')}（${keys.length} 项）`);
}

/** 合法轴集的原样滑条值（−100…+100 的有限数）；缺一／多一／混合／非数即抛，不按 0 顶。 */
function validateProfileAxes(raw, where) {
  const set = legalAxisSetOf(raw, where);
  const axes = {};
  for (const id of set.axisIds) {
    const value = raw[id];
    if (!isFiniteNumber(value) || value < -100 || value > 100) {
      throw new Error(`[init-snapshot] ${where}.axes.${id} 须是 −100…+100 的有限数，收到 ${String(value)}（不猜、不钳、不按 0 顶）`);
    }
    axes[id] = value;
  }
  return axes;
}

/** 按实际轴集的性格轴位 t=(轴值+100)/200（P1–P5 或 P1–P7；同 adapters/init-profile.ts:personaPositionsOf 口径；允许 0 ⇒ 不剔除 0）。 */
function personaAxesOf(axes) {
  const out = {};
  for (const id of INIT_PARAMS_PERSONA_IDS) {
    if (!Object.prototype.hasOwnProperty.call(axes, id)) continue;
    out[id] = (axes[id] + 100) / 200;
  }
  return out;
}

/**
 * 由 15 轴（S1–S8、P1–P7）＋classId 构造 initParams 块（原 init-params.ts 形状，逐位搬运不发明；旧 13 轴不再兼容）：
 *  - resting：compiled `emotionInitOfBits(bits).base`（十维＝preset-gen restingOf 九维＋端点表第十维 baseFallback），
 *    并逐位核对 restingOf 九维未被改动；
 *  - affectionBase：compiled `preset-gen.affectionBaseOf(bits).base` 的实际产出（当前 5 维；`aff_longing` 无 main 不出值）；
 *  - axisValues：初始化时＝axes 拷贝（原口径）；personaAxes：t=(v+100)/200；at/source 由调用方如实给。
 */
function buildInitParamsBlock({ axes, classId, at, source, where }) {
  const c = compiled();
  const cleanAxes = validateProfileAxes(axes, where);
  if (typeof classId !== 'string' || classId === '') throw new Error(`[init-snapshot] ${where}缺 classId，initParams 无从生成`);
  if (!isFiniteNumber(at) || at <= 0) throw new Error(`[init-snapshot] ${where}initParams.at 须为正有限数，收到 ${String(at)}`);
  const bits = [...classId];
  let emotionInit;
  let restingOfResult;
  let affectionOf;
  try {
    emotionInit = c.emotion.emotionInitOfBits(bits);
    restingOfResult = c.presetGen.restingOf(bits);
    affectionOf = c.presetGen.affectionBaseOf(bits);
  } catch (error) {
    throw new Error(`[init-snapshot] 原函数 emotionInitOfBits／restingOf／affectionBaseOf 失败（classId=${classId}，${where}）：${errorMessage(error)}`);
  }
  const resting = { ...emotionInit.base };
  for (const [id, value] of Object.entries(restingOfResult.resting)) {
    if (!isFiniteNumber(resting[id])) throw new Error(`[init-snapshot] 十维静息缺「${id}」（preset-gen restingOf 产出未进入 emotionInitOfBits，${where}）`);
    if (resting[id] !== value) throw new Error(`[init-snapshot] 十维静息「${id}」=${String(resting[id])} 与 restingOf 产出 ${String(value)} 不一致（${where}）`);
  }
  for (const [id, value] of Object.entries(resting)) {
    if (!isFiniteNumber(value)) throw new Error(`[init-snapshot] 十维静息「${id}」非有限数：${String(value)}（${where}）`);
  }
  const affectionBase = { ...affectionOf.base };
  if (Object.keys(affectionBase).length === 0) throw new Error(`[init-snapshot] affectionBaseOf 无给值维（${where}）`);
  const block = {
    version: INIT_PARAMS_VERSION,
    at,
    classId,
    axes: cleanAxes,
    axisValues: { ...cleanAxes },
    personaAxes: personaAxesOf(cleanAxes),
    resting,
    affectionBase,
    source,
  };
  const verified = c.initParams.readInitParams({ [INIT_PARAMS_KEY]: block });
  if (verified.params === null) {
    throw new Error(`[init-snapshot] initParams 构造后自检读不回（${where}）：${verified.reason ?? '无原因'}`);
  }
  return { block, affectionMissing: affectionOf.missing?.map((item) => item.id) ?? [] };
}

/** 旧档案回填 initParams 的 at：取原确认时刻（init-state confirm completed/started），缺则 profile.at／snapshot.at。 */
function backfillInitParamsAt(raw, initStateRaw) {
  const candidates = [
    atPath(initStateRaw, 'steps.confirm.startedAtEpochSeconds'),
    atPath(initStateRaw, 'steps.confirm.completedAtEpochSeconds'),
    atPath(initStateRaw, 'steps.profile.atEpochSeconds'),
    raw.at,
  ];
  for (const value of candidates) {
    if (isFiniteNumber(value) && value > 0) return value;
  }
  throw new Error('[init-snapshot] 旧档案回填 initParams 找不到有效的 at（init-state confirm/profile 与 snapshot.at 均缺失）');
}

/** 只读校验入口：复用 compiled `core/init/init-params.js:readInitParams`（缺块返回 params:null＋reason；坏块抛）。 */
export function readSnapshotInitParams(snapshot) {
  const c = compiled();
  return c.initParams.readInitParams(isRecord(snapshot) ? snapshot : null);
}

function validateWorld(world) {
  if (!isRecord(world)) throw new Error('[init-snapshot] 缺世界两维（nature／civ）：断面 world 块无从给起（不默认某一自然／人文）');
  const lack = [
    ...(typeof world.nature === 'string' && world.nature.trim() !== '' ? [] : ['world.nature（自然）']),
    ...(typeof world.civ === 'string' && world.civ.trim() !== '' ? [] : ['world.civ（人文）']),
  ];
  if (lack.length > 0) throw new Error(`[init-snapshot] 缺世界两维：${lack.join('、')}（不拿默认形状顶）`);
  const c = compiled();
  const shape = c.worldShape.shapeOf(world.nature, world.civ);
  return { nature: shape.nature, civ: shape.civ, shape };
}

function validateArchiveFields(archiveFields) {
  if (!isRecord(archiveFields)) throw new Error('[init-snapshot] 死档案字段必须是对象（character.archive）');
  const required = ['name', 'self_claim', 'birthday'];
  for (const key of required) {
    if (typeof archiveFields[key] !== 'string' || archiveFields[key].trim() === '') {
      throw new Error(`[init-snapshot] 死档案字段缺必填项「${key}」：character.archive 是输入（不默认）`);
    }
  }
  const fields = {};
  for (const [key, value] of Object.entries(archiveFields)) {
    if (typeof value !== 'string') throw new Error(`[init-snapshot] 死档案字段「${key}」必须是字符串`);
    fields[key] = value;
  }
  return { fields, keys: Object.keys(fields).sort() };
}

function assertInputStatePresent(raw, where) {
  const c = compiled();
  const missing = c.snapshot.INPUT_STATE_PATHS.filter((path) => atPath(raw, path) === undefined);
  if (missing.length > 0) {
    throw new Error(`[init-snapshot] ${where}仍缺输入／状态路径：${missing.join('、')}（不静默）`);
  }
}

/**
 * 建档 confirm 的断面补全（不写盘）：返回完整 snapshot 与读数。
 * 调用方（init-machine）在死档案封存前用它构造 snapshot 并原子落盘。
 */
export function completeSnapshotAtConfirm(input = {}) {
  const raw = input.rawSnapshot;
  if (!isRecord(raw)) throw new Error('[init-snapshot] 断面骨架必须是 JSON 对象');
  const atEpochSeconds = input.atEpochSeconds;
  if (!isFiniteNumber(atEpochSeconds) || atEpochSeconds <= 0) {
    throw new Error(`[init-snapshot] 缺 at（epoch 秒，创生时刻）：world.daypart／section 无从现算（不默认时段、不拿 now 顶），收到 ${String(atEpochSeconds)}`);
  }
  const c = compiled();
  const classId = validateClassId(raw);
  const profileAxes = isRecord(input.profileResult) ? input.profileResult.axes : input.axes;
  if (profileAxes === undefined) {
    throw new Error('[init-snapshot] 建档 confirm 缺 15 轴来源（init-state/profile.result.axes）：initParams 无从生成（不默认、不拿 classId 反推）');
  }
  const initParamsBuilt = buildInitParamsBlock({
    axes: profileAxes,
    classId,
    at: atEpochSeconds,
    source: INIT_PARAMS_SOURCE_CONFIRM,
    where: `建档 confirm ${input.snapshotPath ?? ''}`,
  });
  const worldInput = input.world ?? raw.world;
  const { nature, civ, shape } = validateWorld(worldInput);
  const dataDir = typeof input.dataDir === 'string' && input.dataDir.trim() !== '' ? input.dataDir.trim() : DEFAULT_DATA_DIR;
  const resolved = resolveSeed({ world: worldInput, previousSnapshot: input.previousSnapshot, entropy: input.entropy });

  if (!isRecord(input.deadArchiveFields)) {
    throw new Error('[init-snapshot] 建档 confirm 缺死档案字段（deadArchive.fields）：character.archive 是输入');
  }
  const archive = validateArchiveFields(input.deadArchiveFields);

  let memoryCount;
  if (Number.isInteger(input.memoryCount) && input.memoryCount >= 0) {
    memoryCount = input.memoryCount;
  } else {
    if (typeof input.memoryPath !== 'string' || input.memoryPath.trim() === '') {
      throw new Error('[init-snapshot] 建档 confirm 缺 memoryPath：character.memory.count 无从读取');
    }
    memoryCount = readMemoryEntries(input.memoryPath, input.io ?? NODE_IO).length;
  }

  const bits = [...classId];
  let emotionInit;
  let affectionBase;
  try {
    emotionInit = c.emotion.emotionInitOfBits(bits);
    affectionBase = c.emotion.affectionBaseSeedOf(bits);
  } catch (error) {
    throw new Error(`[init-snapshot] 原函数 emotionInitOfBits／affectionBaseSeedOf 失败（classId=${classId}）：${errorMessage(error)}`);
  }
  const emotion = c.emotion.assertTwoValues(
    c.emotion.copyOnce(emotionInit.base, isRecord(atPath(raw, 'character.emotion')) ? atPath(raw, 'character.emotion') : undefined),
    'character.emotion',
  );
  const affection = c.emotion.assertTwoValues(
    c.emotion.copyOnce(affectionBase, isRecord(atPath(raw, 'character.affection')) ? atPath(raw, 'character.affection') : undefined),
    'character.affection',
  );

  const payload = {
    at: atEpochSeconds,
    turn: 0,
    character: {
      archive: { ...archive.fields },
      emotion: emotion.current,
      affection: affection.current,
      memory: { count: memoryCount },
    },
    world: { nature, civ, seed: resolved.value, seedSource: resolved.source },
  };
  const slim = c.snapshot.slimSnapshotOf(payload).slim;
  const candidate = { ...deepMerge(raw, slim), [INIT_PARAMS_KEY]: initParamsBuilt.block };
  const view = assertDerivable(candidate, dataDir, `写入前自检 ${input.snapshotPath ?? 'confirm'}`);
  assertInputStatePresent(candidate, '落盘后断面');
  const readBack = c.initParams.readInitParams(candidate);
  if (readBack.params === null) {
    throw new Error(`[init-snapshot] 断面自检读不回 initParams：${readBack.reason ?? '无原因'}`);
  }
  const missingAffection = initParamsBuilt.affectionMissing;
  return {
    snapshot: candidate,
    view,
    reading: {
      snapshotPath: input.snapshotPath ?? null,
      at: atEpochSeconds,
      turn: 0,
      classId,
      world: { nature, civ, seed: resolved.value, seedSource: resolved.source, seedGenerated: resolved.generated },
      archive: { path: input.archivePath ?? null, fields: archive.keys.length, keys: archive.keys },
      emotionDims: Object.keys(emotion.current).length,
      affectionDims: Object.keys(affection.current).length,
      affectionMissing: missingAffection,
      memoryCount,
      memoryPath: input.memoryPath ?? null,
      initParams: {
        version: initParamsBuilt.block.version,
        at: initParamsBuilt.block.at,
        classId: initParamsBuilt.block.classId,
        axesDims: Object.keys(initParamsBuilt.block.axes).length,
        personaAxesDims: Object.keys(initParamsBuilt.block.personaAxes).length,
        restingDims: Object.keys(initParamsBuilt.block.resting).length,
        affectionBaseDims: Object.keys(initParamsBuilt.block.affectionBase).length,
        affectionMissing: missingAffection,
        source: initParamsBuilt.block.source,
      },
      preWriteSelfCheck: [
        `preset.values ${String(Object.keys(view.preset.values).length)} 值`,
        `character.emotionResting ${String(Object.keys(view.character.emotionResting).length)} 维`,
        `character.affectionBase ${String(Object.keys(view.character.affectionBase).length)} 维`,
        `character.expression ${String(Object.keys(view.character.expression).length)} 项`,
      ],
      shapeId: shape.id,
    },
  };
}

/** initParams 是否「合法且完整」（复用 compiled readInitParams；按实际轴集校验；坏块不抛，返回原因供触发重算／诊断）。 */
function initParamsIssueOf(raw, c, classId, emotionBase, affectionBase) {
  const block = raw[INIT_PARAMS_KEY];
  if (block === undefined) return 'initParams 缺失';
  let read;
  try {
    read = c.initParams.readInitParams(raw);
  } catch (error) {
    return errorMessage(error);
  }
  if (read.params === null) return read.reason ?? 'initParams 缺失';
  const params = read.params;
  const keySet = (value) => Object.keys(value).sort().join(',');
  const issues = [];
  if (params.version !== INIT_PARAMS_VERSION) issues.push(`version=${String(params.version)}`);
  if (!isFiniteNumber(params.at) || params.at <= 0) issues.push(`at=${String(params.at)}`);
  if (params.classId !== classId) issues.push(`classId=${params.classId}≠snapshot.classId=${classId}`);
  const axisSet = axisSetOf(params.axes);
  if (axisSet === null) {
    issues.push(`axes 非 15 轴全集（${Object.keys(params.axes).length} 项；旧 13 轴不再兼容，不得混合）`);
  } else {
    const personaKeys = [...axisSet.personaIds].sort().join(',');
    if (keySet(params.personaAxes) !== personaKeys) {
      issues.push(`personaAxes 非 15 轴 P1–P7 全集（${Object.keys(params.personaAxes).length}）`);
    }
  }
  if (keySet(params.resting) !== keySet(emotionBase)) issues.push(`resting 维数不符（${Object.keys(params.resting).length}≠${Object.keys(emotionBase).length}）`);
  if (keySet(params.affectionBase) !== keySet(affectionBase)) issues.push(`affectionBase 维数不符（${Object.keys(params.affectionBase).length}≠${Object.keys(affectionBase).length}）`);
  return issues.length === 0 ? null : `initParams 不完整／不一致：${issues.join('；')}`;
}

function missingPartsOf(raw, c) {
  const classId = validateClassId(raw);
  const bits = [...classId];
  let emotionBase;
  let affectionBase;
  let affectionBaseOfBase;
  let affectionMissing;
  try {
    emotionBase = c.emotion.emotionInitOfBits(bits).base;
    affectionBase = c.emotion.affectionBaseSeedOf(bits);
    const affectionOf = c.presetGen.affectionBaseOf(bits);
    affectionBaseOfBase = affectionOf.base;
    affectionMissing = affectionOf.missing?.map((item) => item.id) ?? [];
  } catch (error) {
    throw new Error(`[init-snapshot] 原函数 emotionInitOfBits／affectionBaseSeedOf 失败（classId=${classId}）：${errorMessage(error)}`);
  }
  const character = isRecord(raw.character) ? raw.character : {};
  const world = isRecord(raw.world) ? raw.world : {};
  const emotionCurrent = finiteNumberMap(character.emotion);
  const affectionCurrent = finiteNumberMap(character.affection);
  const missingEmotionDims = Object.keys(emotionBase).filter((dim) => !isFiniteNumber(emotionCurrent[dim]));
  const missingAffectionDims = Object.keys(affectionBase).filter((dim) => !isFiniteNumber(affectionCurrent[dim]));
  const missing = [];
  if (missingEmotionDims.length > 0) missing.push('character.emotion');
  if (missingAffectionDims.length > 0) missing.push('character.affection');
  if (!isRecord(character.memory) || !isFiniteNumber(character.memory.count)) missing.push('character.memory.count');
  if (typeof world.seed !== 'string' || world.seed.trim() === '') missing.push('world.seed');
  if (!c.worldSeed.SEED_SOURCES.includes(world.seedSource)) missing.push('world.seedSource');
  const initParamsIssue = initParamsIssueOf(raw, c, classId, emotionBase, affectionBaseOfBase);
  if (initParamsIssue !== null) missing.push(INIT_PARAMS_KEY);
  return {
    classId, bits, emotionBase, affectionBase, affectionMissing,
    emotionCurrent, affectionCurrent,
    missingEmotionDims, missingAffectionDims, missing, initParamsIssue,
  };
}

/** 只读完整性读数（不写盘）。 */
export function snapshotCompletionOf(snapshot) {
  if (!isRecord(snapshot)) return { complete: false, missing: ['snapshot'], error: null };
  const c = compiled();
  try {
    if (typeof snapshot.schema === 'string' && snapshot.schema !== SNAPSHOT_SCHEMA) {
      return { complete: false, missing: [], error: `schema 不支持：${snapshot.schema}（期望 ${SNAPSHOT_SCHEMA}）` };
    }
    const parts = missingPartsOf(snapshot, c);
    const character = isRecord(snapshot.character) ? snapshot.character : {};
    const world = isRecord(snapshot.world) ? snapshot.world : {};
    return {
      complete: parts.missing.length === 0,
      missing: parts.missing,
      initParamsIssue: parts.initParamsIssue,
      classId: parts.classId,
      emotionDims: Object.keys(parts.emotionBase).filter((dim) => isFiniteNumber(parts.emotionCurrent[dim])).length,
      affectionDims: Object.keys(parts.affectionBase).filter((dim) => isFiniteNumber(parts.affectionCurrent[dim])).length,
      affectionMissing: parts.affectionMissing,
      memoryCount: isRecord(character.memory) && isFiniteNumber(character.memory.count) ? character.memory.count : null,
      seed: typeof world.seed === 'string' ? world.seed : null,
      seedSource: typeof world.seedSource === 'string' ? world.seedSource : null,
      initParams: isRecord(snapshot[INIT_PARAMS_KEY])
        ? {
          version: typeof snapshot[INIT_PARAMS_KEY].version === 'string' ? snapshot[INIT_PARAMS_KEY].version : null,
          classId: typeof snapshot[INIT_PARAMS_KEY].classId === 'string' ? snapshot[INIT_PARAMS_KEY].classId : null,
          axesDims: isRecord(snapshot[INIT_PARAMS_KEY].axes) ? Object.keys(snapshot[INIT_PARAMS_KEY].axes).length : 0,
          personaAxesDims: isRecord(snapshot[INIT_PARAMS_KEY].personaAxes) ? Object.keys(snapshot[INIT_PARAMS_KEY].personaAxes).length : 0,
          restingDims: isRecord(snapshot[INIT_PARAMS_KEY].resting) ? Object.keys(snapshot[INIT_PARAMS_KEY].resting).length : 0,
          affectionBaseDims: isRecord(snapshot[INIT_PARAMS_KEY].affectionBase) ? Object.keys(snapshot[INIT_PARAMS_KEY].affectionBase).length : 0,
          source: typeof snapshot[INIT_PARAMS_KEY].source === 'string' ? snapshot[INIT_PARAMS_KEY].source : null,
        }
        : null,
      backfill: isRecord(snapshot.initBackfill) ? structuredClone(snapshot.initBackfill) : null,
      error: null,
    };
  } catch (error) {
    return { complete: false, missing: [], error: errorMessage(error) };
  }
}

function backfillGapText(filled, missingEmotionDims, missingAffectionDims, affectionMissing, initParamsAxesDims) {
  const labels = [];
  if (filled.includes('character.emotion')) {
    labels.push(`character.emotion（${String(missingEmotionDims.length)} 维基线：${missingEmotionDims.join('、') || '全量'}）`);
  }
  if (filled.includes('character.affection')) {
    labels.push(`character.affection（${missingAffectionDims.length} 维基线：${missingAffectionDims.join('、') || '全量'}）`);
  }
  if (filled.includes('character.memory.count')) labels.push('character.memory.count（当前 memory.json entries 数）');
  if (filled.includes('world.seed')) labels.push('world.seed（resolveWorldSeedFromText，空则随机并记录）');
  if (filled.includes('world.seedSource')) labels.push('world.seedSource（resolveWorldSeedFromText 判定）');
  if (filled.includes(INIT_PARAMS_KEY)) {
    const axisLabel = `${String(initParamsAxesDims ?? INIT_PARAMS_AXIS_IDS.length)} 轴`;
    labels.push(`initParams（init-state.profile.result.axes ${axisLabel}＋snapshot.classId → compiled restingOf／affectionBaseOf；personaAxes t=(轴值+100)/200；axisValues=axes 拷贝；非原始封存参数）`);
  }
  const note = affectionMissing.length > 0
    ? `；原 affectionBaseOf 无 main 的维（${affectionMissing.join('、')}）不给值、不按 0 顶`
    : '';
  return `断面回填（非原始状态）：旧档案断面缺 ${labels.join('、')}；按原口径补为基线${note}；turn/at/archive/world/历史与既有值原样保留`;
}

/** 旧档案保险库补初始化（快照已有 world.seed 时；失败只作为读数返回，不破坏 snapshot 回填）。 */
function ensureVaultForSnapshot(runtimeDir, snapshotPath, nowSeconds, io) {
  try {
    const vault = loadSync('./diary-vault.js');
    return { ok: true, ...vault.ensureVaultFromSnapshot({ runtimeDir, snapshotPath, nowSeconds, io }) };
  } catch (error) {
    return {
      ok: false,
      error: { code: error?.code ?? 'VAULT_INIT_FAILED', message: errorMessage(error) },
    };
  }
}

/**
 * 旧档案安全回填（调用方必须已持有档案锁）。幂等：完整则零写入。
 * 任一步失败（classId/世界/data/原函数/派生自检）直接抛出，盘上 snapshot 不变。
 */
export function ensureSnapshotCompleteLocked(input = {}) {
  const runtimeDir = input.runtimeDir;
  if (typeof runtimeDir !== 'string' || runtimeDir.trim() === '') {
    throw new XinyunError('ARCHIVE_PATH_INVALID', 'ensureSnapshotCompleteLocked 需要显式 runtimeDir', { stage: 'snapshot-backfill' });
  }
  const paths = xinyunPaths(runtimeDir);
  const io = input.io ?? NODE_IO;
  const raw = readJsonFile(paths.snapshotPath, io);
  if (raw === null) {
    return { ok: true, exists: false, changed: false, complete: false, missing: ['snapshot'], filled: [], snapshotPath: paths.snapshotPath };
  }
  if (!isRecord(raw)) throw new Error(`[snapshot-backfill] 断面不是 JSON 对象（${paths.snapshotPath}）`);
  if (typeof raw.schema === 'string' && raw.schema !== SNAPSHOT_SCHEMA) {
    throw new Error(`[snapshot-backfill] 断面 schema 不支持：${raw.schema}（期望 ${SNAPSHOT_SCHEMA}，${paths.snapshotPath}）`);
  }
  const c = compiled();
  const before = missingPartsOf(raw, c);
  const nowSeconds = Number.isFinite(input.nowSeconds) ? Math.floor(input.nowSeconds) : nowSecondsDefault();
  if (before.missing.length === 0) {
    return {
      ok: true, exists: true, changed: false, complete: true, missing: [], filled: [],
      snapshotPath: paths.snapshotPath, reading: snapshotCompletionOf(raw),
      vault: ensureVaultForSnapshot(runtimeDir, paths.snapshotPath, nowSeconds, io),
    };
  }
  const dataDir = typeof input.dataDir === 'string' && input.dataDir.trim() !== '' ? input.dataDir.trim() : DEFAULT_DATA_DIR;
  const world = isRecord(raw.world) ? raw.world : {};
  const { nature, civ } = validateWorld(world);
  const resolved = resolveSeed({ world, previousSnapshot: null, entropy: input.entropy });
  const filled = [];

  const emotionCurrent = { ...before.emotionCurrent };
  if (before.missingEmotionDims.length > 0) {
    for (const dim of before.missingEmotionDims) emotionCurrent[dim] = before.emotionBase[dim];
    filled.push('character.emotion');
  }
  const affectionCurrent = { ...before.affectionCurrent };
  if (before.missingAffectionDims.length > 0) {
    for (const dim of before.missingAffectionDims) affectionCurrent[dim] = before.affectionBase[dim];
    filled.push('character.affection');
  }

  const character = isRecord(raw.character) ? raw.character : {};
  const memory = isRecord(character.memory) ? character.memory : {};
  let memoryCount = isFiniteNumber(memory.count) ? memory.count : null;
  if (!isFiniteNumber(memoryCount)) {
    memoryCount = readMemoryEntries(paths.memoryPath, io).length;
    filled.push('character.memory.count');
  }

  const nextWorld = { ...world, nature, civ };
  if (typeof world.seed !== 'string' || world.seed.trim() === '') {
    nextWorld.seed = resolved.value;
    filled.push('world.seed');
  }
  if (!c.worldSeed.SEED_SOURCES.includes(world.seedSource)) {
    nextWorld.seedSource = resolved.source;
    filled.push('world.seedSource');
  }

  let nextInitParams;
  if (before.missing.includes(INIT_PARAMS_KEY)) {
    let initStateRaw;
    try {
      initStateRaw = readJsonFile(paths.initStatePath, io);
    } catch (error) {
      throw new Error(`[snapshot-backfill] 读取 init-state.json 失败（${paths.initStatePath}）：${errorMessage(error)}`);
    }
    if (!isRecord(initStateRaw)) {
      throw new Error(`[snapshot-backfill] 旧档案回填 initParams 缺 init-state.json（${paths.initStatePath}）：无从取 profile.result.axes（不拿 classId 反推轴值）`);
    }
    const profileResult = atPath(initStateRaw, 'steps.profile.result');
    if (!isRecord(profileResult) || profileResult.axes === undefined) {
      throw new Error(`[snapshot-backfill] 旧档案回填 initParams 缺 init-state.steps.profile.result.axes（${paths.initStatePath}）：不拿 classId 反推轴值`);
    }
    const at = backfillInitParamsAt(raw, initStateRaw);
    const built = buildInitParamsBlock({
      axes: profileResult.axes,
      classId: before.classId,
      at,
      source: INIT_PARAMS_SOURCE_BACKFILL,
      where: `旧档案回填 ${paths.snapshotPath}`,
    });
    nextInitParams = built.block;
    filled.push(INIT_PARAMS_KEY);
  }

  const candidate = {
    ...raw,
    ...(nextInitParams === undefined ? {} : { [INIT_PARAMS_KEY]: nextInitParams }),
    character: {
      ...character,
      emotion: emotionCurrent,
      affection: affectionCurrent,
      memory: { ...memory, count: memoryCount },
    },
    world: nextWorld,
  };
  const view = assertDerivable(candidate, dataDir, `回填前自检 ${paths.snapshotPath}`);
  assertInputStatePresent(candidate, '回填后断面');
  const candidateInit = c.initParams.readInitParams(candidate);
  if (candidateInit.params === null) {
    throw new Error(`[snapshot-backfill] 回填后缺 initParams（${paths.snapshotPath}）：${candidateInit.reason ?? '无原因'}`);
  }
  if (!Number.isInteger(candidate.turn) || candidate.turn < 0 || !isFiniteNumber(candidate.at)) {
    throw new Error(`[snapshot-backfill] 断面 turn/at 非法（turn=${String(candidate.turn)}，at=${String(candidate.at)}，${paths.snapshotPath}）`);
  }

  const previousMeta = isRecord(raw.initBackfill) ? raw.initBackfill : {};
  const previousFields = Array.isArray(previousMeta.fields) ? previousMeta.fields.filter((item) => typeof item === 'string') : [];
  const fields = [...new Set([...previousFields, ...filled])];
  const gap = backfillGapText(
    filled, before.missingEmotionDims, before.missingAffectionDims, before.affectionMissing,
    nextInitParams === undefined ? null : Object.keys(nextInitParams.axes).length,
  );
  const previousGaps = Array.isArray(raw.gaps) ? raw.gaps.filter((item) => typeof item === 'string') : [];
  const gaps = [...new Set([...previousGaps, gap])];
  const previousMetaGaps = Array.isArray(previousMeta.gaps) ? previousMeta.gaps.filter((item) => typeof item === 'string') : [];
  const initBackfill = {
    schema: BACKFILL_SCHEMA,
    atEpochSeconds: nowSeconds,
    firstAtEpochSeconds: isFiniteNumber(previousMeta.firstAtEpochSeconds) ? previousMeta.firstAtEpochSeconds : nowSeconds,
    runs: Number.isInteger(previousMeta.runs) && previousMeta.runs > 0 ? previousMeta.runs + 1 : 1,
    synthetic: true,
    source: 'compiled-baseline（emotionInitOfBits／affectionBaseSeedOf／resolveWorldSeedFromText／当前 memory.json entries 数／init-state profile.result.axes→initParams）',
    note: '旧档案缺失项按原口径补成基线；不是当时真实状态；turn/at/archive/world/历史与既有值未改；initParams 为按原轴值＋classId 推导的非原始封存参数',
    fields,
    filledNow: [...filled],
    gaps: [...new Set([...previousMetaGaps, gap])],
  };
  const next = { ...candidate, gaps, initBackfill };
  const diskView = assertDerivable(next, dataDir, `回填后回读前自检 ${paths.snapshotPath}`);
  writeJsonAtomic(paths.snapshotPath, next, io);
  const onDisk = readJsonFile(paths.snapshotPath, io);
  if (!isRecord(onDisk)) throw new Error(`[snapshot-backfill] 回填后读不回断面（${paths.snapshotPath}）`);
  assertDerivable(onDisk, dataDir, `回填后回读 ${paths.snapshotPath}`);
  const onDiskInit = c.initParams.readInitParams(onDisk);
  if (onDiskInit.params === null) {
    throw new Error(`[snapshot-backfill] 回填后回读 initParams 失败（${paths.snapshotPath}）：${onDiskInit.reason ?? '无原因'}`);
  }
  const vault = ensureVaultForSnapshot(runtimeDir, paths.snapshotPath, nowSeconds, io);
  return {
    ok: true,
    exists: true,
    changed: true,
    complete: true,
    missing: [],
    filled,
    snapshotPath: paths.snapshotPath,
    initBackfill,
    vault,
    reading: {
      ...snapshotCompletionOf(onDisk),
      derivedLeaves: c.snapshot.derivedLeafPaths(diskView).length,
      snapshotSha256Before: hashCanonical(raw),
      snapshotSha256After: hashCanonical(onDisk),
    },
  };
}

/** 便捷入口：锁内回填（不依赖调用方已持锁）。 */
export async function ensureArchiveSnapshotComplete({ store, archiveId, dataDir, nowSeconds, io, entropy } = {}) {
  if (!store || typeof store.withArchiveLock !== 'function' || typeof store.runtimeDirOf !== 'function') {
    throw new XinyunError('INVALID_INPUT', 'ensureArchiveSnapshotComplete 需要 ArchiveStore', { stage: 'snapshot-backfill' });
  }
  return store.withArchiveLock(archiveId, { ownerSessionId: 'snapshot-backfill' }, () => ensureSnapshotCompleteLocked({
    runtimeDir: store.runtimeDirOf(archiveId),
    dataDir,
    nowSeconds,
    io: io ?? store.io ?? NODE_IO,
    entropy,
  }));
}

/** 只读诊断入口（不写盘、不取锁）。 */
export function diagnoseSnapshotCompletion({ runtimeDir, dataDir, io = NODE_IO } = {}) {
  if (typeof runtimeDir !== 'string' || runtimeDir.trim() === '') {
    return { ok: false, exists: false, complete: false, missing: ['runtimeDir'], error: { code: 'INVALID_INPUT', message: '缺 runtimeDir' } };
  }
  const snapshotPath = xinyunPaths(runtimeDir).snapshotPath;
  try {
    const raw = readJsonFile(snapshotPath, io);
    if (raw === null) return { ok: true, exists: false, complete: false, missing: ['snapshot'], snapshotPath, error: null };
    const reading = snapshotCompletionOf(raw);
    return {
      ok: reading.error === null, exists: true, snapshotPath, ...reading,
      error: reading.error === null ? null : { code: 'SNAPSHOT_COMPLETION_DIAG', message: reading.error },
    };
  } catch (error) {
    return {
      ok: false, exists: false, complete: false, snapshotPath, missing: [],
      error: { code: error?.code ?? 'FILE_CORRUPT', message: errorMessage(error) },
    };
  }
}

export default { completeSnapshotAtConfirm, ensureSnapshotCompleteLocked, ensureArchiveSnapshotComplete, diagnoseSnapshotCompletion, snapshotCompletionOf, readSnapshotInitParams };
