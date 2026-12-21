/**
 * lib/expectation.js —— 期待窗口（承诺／兑现／渴望／信任）薄适配
 *
 * 复用 compiled `app/dist/adapters/expectation-wire.js`（唯一读文件/写文件的地方）与
 * `app/dist/core/memory/expectation-window.js`（纯函数）：不复制词表/曲线/两阶段形状/结账算法。
 * 插件只做三件事：
 *  1) 把原软件默认相对路径（`app/data/expectation.json`、`app/runtime/expectations.json`、
 *     `app/runtime/readings/expectations.jsonl`、`app/runtime/memory.json`）替换为显式：
 *     `dataDir/expectation.json` ＋ 档案 `runtimeDir` 下的 expectations.json / readings/expectations.jsonl / memory.json；
 *  2) 按原 `/turn` 次序跑三轮：回合开始 `recordPromises` → `advanceExpectations`，回合结束 `recordExpectations`；
 *  3) 把失败（缺轴/缺参数件/坏台账/写盘失败）转成可见 gap 结果，不抛断前台提交。
 *
 * 八根人格轴严格来自断面（`snapshot.character.affection` 五维 ＋ `snapshot.initParams.personaAxes` P1/P2/P4），
 * 经 compiled `expectationAxesOfSnapshot` 读取；缺任何一根直接失败并点名（不按 0.5 顶、不从池化值猜）。
 */
import './compiled-data-paths.js';

import { join } from 'node:path';

import { loadSync } from './lazy-load.js';

export const EXPECTATION_TURN_SCHEMA = 'xinyun-expectation-turn/v1';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));

function compiledWire() {
  return loadSync('../../../app/dist/adapters/expectation-wire.js');
}

/** 显式路径（不依赖 cwd、不读默认相对路径）；缺参数抛（由调用方转 gap）。 */
export function expectationPathsOf(input = {}) {
  const dataDir = isNonEmptyText(input.dataDir) ? input.dataDir.trim() : '';
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  if (dataDir === '') throw new Error('[expectation] dataDir 必须显式传入（不允许依赖 cwd）');
  if (runtimeDir === '') throw new Error('[expectation] runtimeDir 必须显式传入（不允许依赖 cwd）');
  return Object.freeze({
    configFile: join(dataDir, 'expectation.json'),
    storeFile: join(runtimeDir, 'expectations.json'),
    readingsFile: join(runtimeDir, 'readings', 'expectations.jsonl'),
    memoryFile: join(runtimeDir, 'memory.json'),
  });
}

/**
 * 从断面读八根人格轴（直接调 compiled `expectationAxesOfSnapshot`）。
 * 缺断面/缺 initParams/缺任一 affection 或 personaAxes 轴 ⇒ 抛并点名（fail-visible，不按 0.5 顶）。
 */
export function expectationAxesOfSnapshot(snapshot) {
  const raw = isRecord(snapshot) ? snapshot : null;
  return compiledWire().expectationAxesOfSnapshot(raw);
}

/** 规范化/深拷贝一次期待链结果（账本缓存/回读用；不丢字段）。 */
export function cloneExpectationResult(value) {
  if (!isRecord(value)) return null;
  const copy = structuredClone(value);
  copy.schema = EXPECTATION_TURN_SCHEMA;
  copy.gaps = Array.isArray(copy.gaps) ? copy.gaps.filter((gap) => isNonEmptyText(gap)).map((gap) => gap.trim()) : [];
  copy.errors = Array.isArray(copy.errors) ? copy.errors.filter(isRecord).map((row) => ({ ...row })) : [];
  return copy;
}

function emptyResult(atMs, paths) {
  return {
    schema: EXPECTATION_TURN_SCHEMA,
    at: Number.isFinite(atMs) ? atMs : null,
    status: 'failed',
    axes: null,
    promise: null,
    advance: null,
    record: null,
    driverValues: null,
    trustDelta: null,
    memory: null,
    readings: {
      file: paths?.readingsFile ?? null,
      fulfilled: null,
      missed: null,
      pending: null,
      longing: null,
      trust: null,
      records: null,
      promiseCreated: null,
      recordCreated: null,
    },
    gaps: [],
    errors: [],
  };
}

function materializeReadings(result, paths) {
  const advance = result.advance;
  const promise = result.promise;
  const record = result.record;
  result.readings = {
    file: paths.readingsFile,
    fulfilled: advance?.fulfilled ?? null,
    missed: advance?.missed ?? null,
    pending: advance?.pending ?? null,
    longing: advance?.longing === undefined ? null : structuredClone(advance.longing),
    trust: advance?.trust === undefined ? null : structuredClone(advance.trust),
    records: advance?.records ?? record?.records ?? promise?.records ?? null,
    promiseCreated: Array.isArray(promise?.created) ? promise.created.length : null,
    recordCreated: Array.isArray(record?.created) ? record.created.length : null,
  };
}

/**
 * 跑完一轮期待链（原 `/turn` 次序）：
 *   ⓪ recordPromises({sentence:userMessage, at})   —— 他说的话带承诺性措辞 ⇒ 记明示期待
 *   ① advanceExpectations({sentence:userMessage, at, axes, memoryFile}) —— 判兑现/失约 ⇒ 结账信任 ⇒ 算渴望
 *   ② recordExpectations({texts:[{text:speech, source:'原话'}], at, axes}) —— 她这一轮的话识别成期待
 * 次序不可反：渴望是这一轮开始（上一轮为止的期待窗口）的读数；她本轮新说的期待下一轮才可能被兑现。
 *
 * 任何阶段失败只转成可见 gap/error，不抛；返回结果可直接进 `snapshot.stateAdvance.expectation` 与账本缓存。
 *
 * @param {{snapshot: object, userMessage: string, speech: string, atMs: number, dataDir: string, runtimeDir: string}} input
 */
export function runExpectationTurn(input = {}) {
  const atMs = Number.isFinite(input.atMs) ? Math.floor(input.atMs) : NaN;
  let paths;
  try {
    paths = expectationPathsOf(input);
  } catch (error) {
    const result = emptyResult(atMs, null);
    const message = errorMessage(error);
    result.gaps.push(`期待链路径无效：${message}`);
    result.errors.push({ stage: 'paths', message });
    return cloneExpectationResult(result);
  }

  const result = emptyResult(atMs, paths);
  if (!Number.isFinite(atMs) || atMs <= 0) {
    const message = `期待链需要合法时刻 atMs（epoch 毫秒）：收到 ${JSON.stringify(input.atMs)}`;
    result.gaps.push(`期待链失败：${message}`);
    result.errors.push({ stage: 'at', message });
    return cloneExpectationResult(result);
  }

  let adapter;
  try {
    adapter = compiledWire();
  } catch (error) {
    const message = errorMessage(error);
    result.gaps.push(`期待链（装载已编译适配器）失败：${message}`);
    result.errors.push({ stage: 'load', message });
    materializeReadings(result, paths);
    return cloneExpectationResult(result);
  }
  const userMessage = typeof input.userMessage === 'string' ? input.userMessage.trim() : '';
  const speech = typeof input.speech === 'string' ? input.speech : '';

  // 人格轴：缺任何一根 ⇒ 原函数抛并点名；本适配转成可见 gap（不按 0.5 顶）。
  let axes = null;
  let axesError = null;
  try {
    axes = expectationAxesOfSnapshot(input.snapshot);
    result.axes = { ...axes };
  } catch (error) {
    axesError = errorMessage(error);
  }
  if (axes === null) {
    result.gaps.push(`期待链（回合开始）失败：${axesError}`);
    result.gaps.push(`期待链（回合结束）失败：${axesError}`);
    result.errors.push({ stage: 'axes', message: axesError });
    materializeReadings(result, paths);
    return cloneExpectationResult(result);
  }

  const common = { axes, configFile: paths.configFile, storeFile: paths.storeFile, readingsFile: paths.readingsFile };
  try {
    // ⓪ 先记明示承诺，再判兑现（新承诺当轮不判；旧期待按他这一句结账）。
    result.promise = structuredClone(adapter.recordPromises({ sentence: userMessage, at: atMs, ...common }));
    // 结账记忆的落点显式点明（原软件只在调用方点明 memoryFile 时才写；产品路径点的是档案 memory.json）。
    result.advance = structuredClone(adapter.advanceExpectations({
      sentence: userMessage, at: atMs, ...common, memoryFile: paths.memoryFile,
    }));
  } catch (error) {
    const message = errorMessage(error);
    result.gaps.push(`期待链（回合开始）失败：${message}`);
    result.errors.push({ stage: 'start', message });
  }
  try {
    // 回合结束：她那句话（原文）；摘要腿属整理/tidy 子系统，未迁时不假装有摘要。
    const texts = speech.trim() === '' ? [] : [{ text: speech, source: '原话' }];
    result.record = structuredClone(adapter.recordExpectations({ texts, at: atMs, ...common }));
  } catch (error) {
    const message = errorMessage(error);
    result.gaps.push(`期待链（回合结束）失败：${message}`);
    result.errors.push({ stage: 'record', message });
  }

  const startOk = !result.errors.some((row) => row.stage === 'start' || row.stage === 'axes');
  const recordOk = !result.errors.some((row) => row.stage === 'record' || row.stage === 'axes');
  const anyProduced = result.promise !== null || result.advance !== null || result.record !== null;
  result.status = startOk && recordOk ? 'ok' : (anyProduced ? 'partial' : 'failed');
  result.driverValues = result.advance?.driverValues === undefined || result.advance?.driverValues === null
    ? null
    : structuredClone(result.advance.driverValues);
  result.trustDelta = result.advance?.trustDelta === undefined || result.advance?.trustDelta === null
    ? null
    : structuredClone(result.advance.trustDelta);
  result.memory = result.advance?.memory === undefined || result.advance?.memory === null
    ? null
    : structuredClone(result.advance.memory);
  materializeReadings(result, paths);
  return cloneExpectationResult(result);
}

/** 只读：按台账算一次渴望（显式 axes/store/config 路径；缺轴/坏台账抛）。 */
export function longingOfStore(input = {}) {
  const paths = expectationPathsOf({
    dataDir: isNonEmptyText(input.dataDir) ? input.dataDir.trim() : '',
    runtimeDir: isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '',
  });
  return compiledWire().longingOfStore({
    axes: input.axes,
    configFile: paths.configFile,
    storeFile: paths.storeFile,
  });
}

export default { EXPECTATION_TURN_SCHEMA, expectationPathsOf, expectationAxesOfSnapshot, runExpectationTurn, cloneExpectationResult, longingOfStore };
