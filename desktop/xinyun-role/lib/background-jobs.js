/**
 * lib/background-jobs.js —— 后台 outbox 作业 handler
 *
 * 现在只做 settle：按真实 Δt 推进情绪/派生/表达并更新 snapshot.at；
 * 不写 turn/聊天/记忆，不假装跑完原软件全部 refresh 事件。
 *
 * diary/compress 已不再排入 outbox（见 background-service），即使历史状态里残留也不再执行；
 * 其它未知 kind 同样 blocked，不标 done。
 */

import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';
import { xinyunPaths } from './archive-store.js';
import { XinyunError } from './errors.js';
import { loadSync } from './lazy-load.js';

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

export const SETTLE_JOB_KIND = 'settle';

/**
 * `settle` 作业：按真实 Δt 推进情绪/派生/表达；同一时刻重复调用幂等（snapshot.at >= now 直接 no-op）。
 */
async function runSettleJob(job, context, deps) {
  const archiveId = isNonEmptyText(context?.archiveId) ? context.archiveId : '';
  const store = isRecord(context?.store) && typeof context.store.runtimeDirOf === 'function' ? context.store : null;
  if (archiveId === '' || store === null) {
    throw new XinyunError('INVALID_INPUT', 'settle 作业缺少 context.archiveId/store', { stage: 'background', retryable: false });
  }
  const runtimeDir = store.runtimeDirOf(archiveId);
  const paths = xinyunPaths(runtimeDir);
  const at = Number.isFinite(context.now) ? Math.floor(context.now) : (Number.isFinite(job?.dueAt) ? Math.floor(job.dueAt) : NaN);
  if (!Number.isFinite(at) || at <= 0) {
    throw new XinyunError('INVALID_INPUT', 'settle 作业缺合法时刻（context.now/job.dueAt）', { stage: 'background', retryable: false });
  }
  const io = store.io ?? NODE_IO;
  const snapshot = readJsonFile(paths.snapshotPath, io);
  if (!isRecord(snapshot)) {
    throw new XinyunError('SNAPSHOT_MISSING', `settle 作业缺档案断面（${paths.snapshotPath}）`, { stage: 'background', retryable: true });
  }
  const previousAt = Number.isFinite(snapshot.at) ? snapshot.at : null;
  if (previousAt !== null && at <= previousAt) {
    return {
      receipt: {
        kind: SETTLE_JOB_KIND,
        settled: false,
        at,
        previousAt,
        reason: 'now ≤ snapshot.at（无经过时间；幂等 no-op）',
      },
    };
  }
  const { advanceSnapshotState } = loadSync('./state-advance.js');
  const priorState = isRecord(snapshot.stateAdvance) ? snapshot.stateAdvance : null;
  const advanced = advanceSnapshotState({
    snapshot,
    atEpochSeconds: at,
    dataDir: deps.dataDir,
    io,
  });
  const reading = { ...advanced.reading };
  // 保留最近一轮的 appraisal / expectation 读数（结算不产生新评价/期待，不能把上一轮读数抹掉）。
  if (priorState !== null && isRecord(priorState.appraisal) && !isRecord(reading.appraisal)) reading.appraisal = structuredClone(priorState.appraisal);
  if (priorState !== null && isRecord(priorState.expectation) && !isRecord(reading.expectation)) reading.expectation = structuredClone(priorState.expectation);
  const next = {
    ...advanced.snapshot,
    at,
    stateAdvance: reading,
  };
  writeJsonAtomic(paths.snapshotPath, next, io);
  return {
    receipt: {
      kind: SETTLE_JOB_KIND,
      settled: true,
      at,
      previousAt,
      deltaSeconds: Number.isFinite(reading.deltaSeconds) ? reading.deltaSeconds : null,
      status: reading.status ?? null,
      reason: reading.reason ?? null,
      gaps: Array.isArray(reading.gaps) ? [...reading.gaps] : [],
      emotionApplied: reading.emotion?.applied === true,
      turn: Number.isFinite(next.turn) ? next.turn : null,
    },
  };
}

/**
 * 构造可注入 BackgroundService 的 jobRunner。
 * @param {{ dataDir?: string }} deps
 */
export function createBackgroundJobRunner(deps = {}) {
  const normalized = isRecord(deps) ? deps : {};
  return async function runBackgroundJob(job, context = {}) {
    if (!isRecord(job) || typeof job.kind !== 'string' || job.kind === '') {
      return { blocked: true, reason: '后台作业缺有效 kind' };
    }
    if (job.kind === 'diary') {
      return {
        blocked: true,
        reason: '日记由她自己管理：不执行自动日切日记（只保留她在对话/空闲时主动写）',
      };
    }
    if (job.kind === SETTLE_JOB_KIND) {
      return runSettleJob(job, context, normalized);
    }
    return {
      blocked: true,
      reason: `后台任务 kind=${job.kind} 的 handler 未接入（不假完成）`,
    };
  };
}

export default createBackgroundJobRunner;
