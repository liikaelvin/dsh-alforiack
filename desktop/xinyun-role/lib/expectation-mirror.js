/**
 * lib/expectation-mirror.js —— 从期待链的状态镜像出期待窗口
 *
 * 期待链（expectation-chains.json，memory-v2 R6 整理）是唯一的判断源：
 * 它判断“是不是同一件事的后续”“有没有被满足”“是否过期”。
 * 期待窗口（expectations.json）只是链状态信息的投影，不再做第二轮判断：
 *
 *   chain open       → window pending（悬着）
 *   chain closed     → window fulfilled（达成）
 *   chain abandoned  → window missed（失约）
 *
 * 产出行为不由词表判别，而看窗口内容的变动（前后两次镜像对比）：
 *   pending → fulfilled / missed：沿用原 trustSettlementOf 结算一次（信任位移 + 结账记忆）
 *   整个窗口的记录：沿用原 longingOf 得到 aff_longing 驱动值
 * 结算后把新窗口写回；同一条变动在下次读取时不会再产出。
 * 首次镜像（旧词表窗口没有 mirror 标记）只建立基线，不追溯结算。
 */
import './compiled-data-paths.js';

import { join } from 'node:path';

import { loadSync } from './lazy-load.js';

export const EXPECTATION_TURN_SCHEMA = 'xinyun-expectation-turn/v1';
export const EXPECTATION_MIRROR_SCHEMA = 'xinyun-expectation-window-mirror/v1';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));

const compiled = {
  wire: () => loadSync('../../../app/dist/adapters/expectation-wire.js'),
  chainWire: () => loadSync('../../../app/dist/adapters/expectation-chain-wire.js'),
  core: () => loadSync('../../../app/dist/core/memory/expectation-window.js'),
  beliefWire: () => loadSync('../../../app/dist/adapters/belief-wire.js'),
};

/** 显式路径（不依赖 cwd）；缺参数抛，由调用方转 gap。 */
export function expectationMirrorPathsOf(input = {}) {
  const dataDir = isNonEmptyText(input.dataDir) ? input.dataDir.trim() : '';
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  if (dataDir === '') throw new Error('[expectation-mirror] dataDir 必须显式传入（不允许依赖 cwd）');
  if (runtimeDir === '') throw new Error('[expectation-mirror] runtimeDir 必须显式传入（不允许依赖 cwd）');
  return Object.freeze({
    configFile: join(dataDir, 'expectation.json'),
    paramsFile: join(dataDir, 'belief-params.json'),
    chainFile: join(runtimeDir, 'expectation-chains.json'),
    storeFile: join(runtimeDir, 'expectations.json'),
    memoryFile: join(runtimeDir, 'memory.json'),
    readingsFile: join(runtimeDir, 'readings', 'expectations.jsonl'),
  });
}

function emptyReadings(paths) {
  return {
    file: paths?.readingsFile ?? null,
    fulfilled: null,
    missed: null,
    pending: null,
    longing: null,
    trust: null,
    records: null,
    promiseCreated: null,
    recordCreated: null,
  };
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
    readings: emptyReadings(paths),
    gaps: [],
    errors: [],
  };
}

function statsOf(records) {
  const fulfilled = records.filter((record) => record.state === 'fulfilled').length;
  const missed = records.filter((record) => record.state === 'missed').length;
  const pending = records.filter((record) => record.state === 'pending').length;
  const settled = fulfilled + missed;
  return { fulfilled, missed, settled, pending, fulfilledRatio: settled === 0 ? null : fulfilled / settled };
}

/**
 * 链 → 窗口记录。这是状态翻译，不是重新判兑现。
 * 链没有承诺分量：每条链按该人格的 explicitBase 计一次等权（沿用原 weight 口径）。
 */
export function windowRecordOf(chain, config, axes) {
  if (!isRecord(chain) || !Array.isArray(chain.points) || chain.points.length === 0) return null;
  const core = compiled.core();
  const points = chain.points;
  const first = points[0];
  const last = points[points.length - 1];
  const topic = typeof chain.topic === 'string' ? chain.topic : '';
  const state = chain.status === 'closed' ? 'fulfilled' : chain.status === 'abandoned' ? 'missed' : 'pending';
  const seconds = (value) => (Number.isFinite(value) ? Math.floor(value * 1000) : null);
  const at = seconds(first.at);
  const dueAt = seconds(chain.expiresAt);
  return {
    id: chain.id,
    what: topic,
    at: at === null ? 0 : at,
    dueAt: dueAt === null ? (at === null ? 0 : at) : dueAt,
    state,
    fulfilledAt: state === 'fulfilled' ? seconds(chain.closedAt) : null,
    matchedBy: state === 'fulfilled' ? last.event : null,
    source: '原话',
    kind: 'explicit',
    weight: core.explicitWeightOf(1, 1, config, axes),
    family: core.familyOf(topic),
    hits: 1,
    // 状态快照用的原链信息（只读；不参与旧窗口公式）。
    chainStatus: chain.status,
    latestEvent: last.event,
    lastAt: seconds(chain.lastAt),
    closedAt: seconds(chain.closedAt),
    abandonedAt: seconds(chain.abandonedAt),
    expiresAt: seconds(chain.expiresAt),
  };
}

/** 读取上一条镜像窗口；没有 mirror 标记（旧词表台账）视为没有基线。 */
function readMirrorWindow(paths, readJsonFile) {
  const raw = readJsonFile(paths.storeFile);
  if (!isRecord(raw)) return null;
  if (!isRecord(raw.mirror) || raw.mirror.schema !== EXPECTATION_MIRROR_SCHEMA) return null;
  if (!Array.isArray(raw.records)) return null;
  return raw;
}

function readChains(paths, runtimeDir, dataDir) {
  const params = compiled.beliefWire().loadBeliefParams(paths.paramsFile);
  const store = compiled.chainWire().readExpectationChainStore(params, paths.chainFile);
  return Array.isArray(store?.chains) ? store.chains : [];
}

/**
 * 一轮的期待窗口镜像与产出。签名沿用旧的 runExpectationTurn；不再看 userMessage/speech。
 * 失败（缺参数件、坏链、缺轴、写盘失败）只进 gaps/errors，不抛断提交。
 */
export function runExpectationMirror(input = {}) {
  const atMs = Number.isFinite(input.atMs) ? Math.floor(input.atMs) : NaN;
  const runtimeDir = isNonEmptyText(input.runtimeDir) ? input.runtimeDir.trim() : '';
  const dataDir = isNonEmptyText(input.dataDir) ? input.dataDir.trim() : '';
  let paths;
  try { paths = expectationMirrorPathsOf({ dataDir, runtimeDir }); }
  catch (error) {
    const result = emptyResult(atMs, null);
    result.gaps.push(`期待窗口镜像路径无效：${errorMessage(error)}`);
    result.errors.push({ stage: 'paths', message: errorMessage(error) });
    return result;
  }
  const result = emptyResult(atMs, paths);
  if (!Number.isFinite(atMs) || atMs <= 0) {
    const message = `期待窗口镜像需要合法时刻 atMs（epoch 毫秒）：收到 ${JSON.stringify(input.atMs)}`;
    result.gaps.push(message);
    result.errors.push({ stage: 'at', message });
    return result;
  }
  let adapter;
  let core;
  try {
    adapter = compiled.wire();
    core = compiled.core();
  } catch (error) {
    const message = errorMessage(error);
    result.gaps.push(`期待窗口镜像装载失败：${message}`);
    result.errors.push({ stage: 'load', message });
    return result;
  }
  let axes = null;
  try {
    axes = adapter.expectationAxesOfSnapshot(isRecord(input.snapshot) ? input.snapshot : null);
    result.axes = { ...axes };
  } catch (error) {
    const message = errorMessage(error);
    result.gaps.push(`期待窗口镜像失败（人格轴不可用）：${message}`);
    result.errors.push({ stage: 'axes', message });
    return result;
  }
  let config = null;
  let chains = null;
  try {
    config = adapter.loadExpectationConfig(paths.configFile);
    chains = readChains(paths, runtimeDir, dataDir);
  } catch (error) {
    const message = errorMessage(error);
    result.gaps.push(`期待窗口镜像失败（期待链/参数不可用）：${message}`);
    result.errors.push({ stage: 'chain', message });
    return result;
  }
  let nextRecords;
  try {
    nextRecords = chains.map((chain) => windowRecordOf(chain, config, axes)).filter(Boolean);
  } catch (error) {
    const message = errorMessage(error);
    result.gaps.push(`期待窗口镜像失败（状态投影不合法）：${message}`);
    result.errors.push({ stage: 'project', message });
    return result;
  }

  const { readJsonFile, writeJsonAtomic } = loadSync('../../../app/dist/core/cache/atomic.js');
  const previous = readMirrorWindow(paths, readJsonFile);
  const baseline = previous === null;
  let trust;
  if (baseline) {
    trust = Object.freeze({
      applied: false, delta: 0, items: Object.freeze([]), stats: statsOf(nextRecords),
      why: '首次镜像基线：只记录链状态，不追溯结算旧的期待窗口',
    });
  } else {
    try {
      trust = core.trustSettlementOf(previous.records, nextRecords, config, axes);
    } catch (error) {
      const message = errorMessage(error);
      result.gaps.push(`期待窗口镜像失败（信任结算不合法）：${message}`);
      result.errors.push({ stage: 'settle', message });
      return result;
    }
  }
  let longing;
  try {
    longing = core.longingOf(nextRecords, config, axes);
  } catch (error) {
    const message = errorMessage(error);
    result.gaps.push(`期待窗口镜像失败（渴望计算不合法）：${message}`);
    result.errors.push({ stage: 'longing', message });
    return result;
  }
  const driverValues = longing.status === 'resolved' && longing.value !== null
    ? Object.freeze({ aff_longing: longing.value }) : null;
  const trustDelta = trust.applied && Number.isFinite(trust.delta) && Math.abs(trust.delta) > 0
    ? Object.freeze({ aff_trust: trust.delta }) : null;
  let memory = null;
  if (trust.items.length > 0) {
    try {
      memory = adapter.writeSettlementMemories({ items: trust.items, at: atMs, memoryFile: paths.memoryFile });
    } catch (error) {
      const message = errorMessage(error);
      result.gaps.push(`期待窗口镜像失败（结账记忆写盘失败）：${message}`);
      result.errors.push({ stage: 'memory', message });
      return result;
    }
  }
  const nextWindow = {
    kind: 'expectation-window',
    version: 'expectation-window/v1',
    updatedAt: atMs,
    records: nextRecords,
    stats: { ...trust.stats },
    mirror: { schema: EXPECTATION_MIRROR_SCHEMA, at: atMs, source: 'expectation-chains.json' },
  };
  try {
    writeJsonAtomic(paths.storeFile, nextWindow, input.io);
  } catch (error) {
    const message = errorMessage(error);
    result.gaps.push(`期待窗口镜像失败（窗口写盘失败，状态保留）：${message}`);
    result.errors.push({ stage: 'write', message });
    return result;
  }
  const pending = nextRecords.filter((record) => record.state === 'pending').length;
  const fulfilledThisTurn = trust.items.filter((item) => item.state === 'fulfilled').length;
  const missedThisTurn = trust.items.filter((item) => item.state === 'missed').length;
  const advance = {
    fulfilled: fulfilledThisTurn,
    missed: missedThisTurn,
    pending,
    longing,
    trust,
    trustDelta,
    driverValues,
    records: nextRecords.length,
    memory,
    readingsFile: paths.readingsFile,
    baseline,
  };
  result.status = 'ok';
  result.advance = structuredClone(advance);
  result.driverValues = driverValues === null ? null : structuredClone(driverValues);
  result.trustDelta = trustDelta === null ? null : structuredClone(trustDelta);
  result.memory = memory === null ? null : structuredClone(memory);
  result.readings = {
    ...emptyReadings(paths),
    fulfilled: fulfilledThisTurn,
    missed: missedThisTurn,
    pending,
    longing: structuredClone(longing),
    trust: structuredClone(trust),
    records: nextRecords.length,
    promiseCreated: null,
    recordCreated: null,
  };
  result.mirror = { schema: EXPECTATION_MIRROR_SCHEMA, source: 'expectation-chains.json', baseline };
  return result;
}

export default { runExpectationMirror, expectationMirrorPathsOf, windowRecordOf, EXPECTATION_MIRROR_SCHEMA };
