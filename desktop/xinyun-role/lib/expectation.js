/**
 * lib/expectation.js —— 期待窗口的路径与只读工具
 *
 * 期待窗口（expectations.json）现在是期待链（expectation-chains.json）的状态镜像，
 * 写入与结算在 lib/expectation-mirror.js：链判断、窗口翻译状态、窗口变动产出。
 * 这里保留路径、人格轴、结果拷贝与只读渴望工具；不再有词表式的
 * recordPromises／recordExpectations／advanceExpectations 每轮写入入口。
 */
import './compiled-data-paths.js';

import { join } from 'node:path';

import { loadSync } from './lazy-load.js';

export const EXPECTATION_TURN_SCHEMA = 'xinyun-expectation-turn/v1';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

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

/** 规范化/深拷贝一次期待结果（账本缓存/回读用；不丢字段）。 */
export function cloneExpectationResult(value) {
  if (!isRecord(value)) return null;
  const copy = structuredClone(value);
  copy.schema = EXPECTATION_TURN_SCHEMA;
  copy.gaps = Array.isArray(copy.gaps) ? copy.gaps.filter((gap) => isNonEmptyText(gap)).map((gap) => gap.trim()) : [];
  copy.errors = Array.isArray(copy.errors) ? copy.errors.filter(isRecord).map((row) => ({ ...row })) : [];
  return copy;
}

/** 只读：按当前（镜像）窗口算一次渴望（显式 axes/store/config 路径；缺轴/坏台账抛）。 */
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

export default { EXPECTATION_TURN_SCHEMA, expectationPathsOf, expectationAxesOfSnapshot, cloneExpectationResult, longingOfStore };
