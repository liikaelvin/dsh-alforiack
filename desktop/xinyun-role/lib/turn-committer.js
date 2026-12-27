/**
 * lib/turn-committer.js —— 轮提交器（M2-A 从 first-turn.js 拆出，供直连首轮与 DSH loop 共用）
 *
 * 职责：只负责把「已经产生的 userMessage + speech」按幂等键
 * `${archiveId}:${sessionId}:${messageId}` 原子提交进档案：
 *   prepare 账本 → 轮档 → 聊天记录 → snapshot（唯一提交点）→ manifest → index → committed 账本。
 *
 * 关键不变量（沿用 M1 语义）：
 *  - 提交前校验台词（不合规不写盘、不推进 turn）；
 *  - 同一 messageId 已 committed：内容相同直接回放（duplicate/replayed），内容不同抛 MESSAGE_ID_CONFLICT；
 *  - prepared 账本保存台词文本+txid：崩溃/失败后重跑复用同一份台词（loop 路径的台词由 DSH loop 产出，
 *    本模块从不调用模型），文件按 hash 幂等跳过；
 *  - 兼容性：未传 userSeq/assistantSeq 时不产生额外字段（首轮直连的轮档/receipt 形状保持稳定）。
 */
import { readJsonFile, writeJsonAtomic, NODE_IO } from '../../../app/dist/core/cache/atomic.js';

import { XinyunError } from './errors.js';
import { hashCanonical, xinyunPaths, turnFilePath } from './archive-store.js';
import { loadSync } from './lazy-load.js';
import { cloneExpectationResult } from './expectation.js';
import { runExpectationMirror } from './expectation-mirror.js';

export const TURN_COMMIT_SCHEMA = 'xinyun-turn-commit/v1';
export const TURN_FILE_SCHEMA = 'xinyun-turn/v1';
export const CHAT_LOG_SCHEMA = 'chat-log/v1';
export const CHAT_LOG_MAX_LINES = 500;

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';
const errorMessage = (error) => (error instanceof Error ? error.message : String(error));

/** 进程内评价模型单飞：并发重复提交同一 turn key 只调一次评价模型（持久缓存仍在 prepared 账本）。 */
const APPRAISAL_INFLIGHT = new Map();

function normalizeAppraisalResult(value) {
  if (!isRecord(value)) {
    return {
      delta: null,
      source: 'none',
      error: { code: 'APPRAISAL_FAILED', message: '评价适配器返回非对象' },
      gaps: ['评价六数失败：评价适配器返回非对象 ⇒ 本轮不推动情绪（保留回落结果）'],
    };
  }
  const delta = isRecord(value.delta) ? structuredClone(value.delta) : null;
  const source = isNonEmptyText(value.source) ? value.source.trim() : 'none';
  let error = null;
  if (isRecord(value.error)) {
    error = {};
    if (isNonEmptyText(value.error.code)) error.code = value.error.code.trim();
    if (typeof value.error.message === 'string') error.message = value.error.message;
    if (isNonEmptyText(value.error.name)) error.name = value.error.name.trim();
    if (Object.keys(error).length === 0) error = null;
  }
  const gaps = Array.isArray(value.gaps)
    ? value.gaps.filter((gap) => isNonEmptyText(gap)).map((gap) => gap.trim())
    : [];
  return { delta, source, error, gaps };
}

export function defaultValidateSpeech(raw, ctx) {
  // 当前角色走 DSH agent loop；旧聊天 agent 的“150 字/不许数字/不许括号/不许引号”
  // 是一整组只服务旧说话链路的格式限制，不再是当前提交契约。
  // 这里只保留“有话说”这一条：空串不能提交成一轮。
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new XinyunError('SPEECH_INVALID', '台词为空：本轮没有可提交的她说的话', {
      stage: 'speech', retryable: true, detail: { raw, maxReplyChars: ctx?.maxReplyChars ?? null },
    });
  }
  return raw.trim();
}

export class TurnCommitter {
  /**
   * @param {{
   *   store: import('./archive-store.js').ArchiveStore,
   *   dataDir: string,
   *   io?: typeof NODE_IO,
   *   clock?: () => number,
   *   nowIso?: () => string,
   *   runtimeDirFor?: (archiveId: string) => string,
   *   validateSpeech?: Function,
   *   validateSpeechDeps?: object,
   *   maxReplyChars?: number,
   *   tier?: 'local' | 'cloud',
   *   ownerSessionId?: string,
   *   rollbackStore?: import('./rollback-store.js').RollbackStore,
   * }} options
   */
  constructor(options = {}) {
    if (!options.store || typeof options.store.withArchiveLock !== 'function') {
      throw new XinyunError('INVALID_INPUT', 'TurnCommitter 需要注入带 withArchiveLock 的 ArchiveStore', { stage: 'commit', retryable: false });
    }
    this.store = options.store;
    this.io = options.io ?? options.store.io ?? NODE_IO;
    this.clock = options.clock ?? (() => Math.floor(Date.now() / 1000));
    this.nowIso = options.nowIso ?? (() => new Date().toISOString());
    this.runtimeDirFor = options.runtimeDirFor ?? ((archiveId) => this.store.runtimeDirOf(archiveId));
    const dataDir = typeof options.dataDir === 'string' ? options.dataDir.trim() : '';
    if (dataDir === '') {
      throw new XinyunError('PROMPT_PATH_INVALID', 'dataDir 必须显式注入（不允许依赖 cwd）', { stage: 'commit', retryable: false });
    }
    this.dataDir = dataDir;
    this.validateSpeech = options.validateSpeech ?? defaultValidateSpeech;
    this.validateSpeechDeps = options.validateSpeechDeps ?? {};
    this.maxReplyChars = Number.isFinite(options.maxReplyChars) && options.maxReplyChars > 0 ? options.maxReplyChars : null;
    this.tier = options.tier ?? undefined;
    this.ownerSessionId = options.ownerSessionId ?? 'first-turn';
    this.rollbackStore = options.rollbackStore ?? null;
    // 评价六数（appraisal）端口：由 loop-bridge 注入（一次性 DSH LLM 调用）；未注入时不推动情绪。
    this.appraise = typeof options.appraise === 'function' ? options.appraise : null;
    // 〔memory-v2 迁移基础〕时段收尾整理钩子：提交成功后在后台按原链判定/整理（不阻断提交）。
    // 显式注入函数优先；否则仅在注入了宿主 ctx 时懒创建默认钩子（直接构造 TurnCommitter 的旧测试不变）。
    this.memoryV2Tidy = typeof options.memoryV2Tidy === 'function' ? options.memoryV2Tidy : null;
    this.memoryV2Ctx = options.ctx ?? null;
    this.memoryV2LlmConfig = isRecord(options.memoryV2LlmConfig) ? { ...options.memoryV2LlmConfig } : null;
    this.memoryV2Signal = options.signal instanceof AbortSignal ? options.signal : null;
    this._memoryV2Flights = new Map();
    this._memoryV2Readings = new Map();
    this._experienceReadings = new Map();
  }

  _memoryV2Callback() {
    if (this.memoryV2Tidy !== null) return this.memoryV2Tidy;
    if (this.memoryV2Ctx === null || this.memoryV2Ctx === undefined) return null;
    const mod = loadSync('./memory-v2.js');
    this.memoryV2Tidy = mod.createMemoryV2TidyHook({
      ctx: this.memoryV2Ctx,
      dataDir: this.dataDir,
      ...(this.memoryV2Signal === null ? {} : { signal: this.memoryV2Signal }),
      ...(this.memoryV2LlmConfig === null ? {} : { llmConfig: this.memoryV2LlmConfig }),
    });
    return this.memoryV2Tidy;
  }

  /** 提交成功后的时段收尾整理（异步、按档案串行、不阻断提交；失败只落可见读数，不改提交结果）。 */
  _scheduleMemoryV2Tidy(input) {
    const callback = this._memoryV2Callback();
    if (callback === null) return;
    const archiveId = input.archiveId;
    const previous = this._memoryV2Flights.get(archiveId) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(() => callback(input)).then((reading) => {
      const normalized = reading !== null && typeof reading === 'object'
        ? reading
        : Object.freeze({ schema: 'xinyun-memory-v2-reading/v1', ok: false, called: false, tidied: false, gap: '时段收尾失败：memory-v2 钩子返回空' });
      this._memoryV2Readings.set(archiveId, normalized);
      return normalized;
    }).catch((error) => {
      const failure = Object.freeze({
        schema: 'xinyun-memory-v2-reading/v1',
        ok: false, called: false, tidied: false,
        gap: `时段收尾失败：${error instanceof Error ? error.message : String(error)}`,
        error: error instanceof Error ? error.message : String(error),
      });
      this._memoryV2Readings.set(archiveId, failure);
      return failure;
    });
    this._memoryV2Flights.set(archiveId, next);
    next.then(() => {
      if (this._memoryV2Flights.get(archiveId) === next) this._memoryV2Flights.delete(archiveId);
    });
  }

  /** 最近一次某档案 memory-v2 整理读数（只读诊断）。 */
  memoryV2LastOf(archiveId) {
    return this._memoryV2Readings.get(archiveId) ?? null;
  }

  /** 最近一次某档案经历采集读数（只读诊断；日记/动作留痕进 memory.json）。 */
  experienceMemoryLastOf(archiveId) {
    return this._experienceReadings.get(archiveId) ?? null;
  }

  /**
   * 采集既有经历源（日记摘要/动作留痕）进长期记忆库；不阻断提交、不改提交回执。
   * 失败只保留可见读数（experienceMemoryLastOf），由调用方决定是否暴露 gap。
   */
  _collectExperienceMemory(runtimeDir, archiveId) {
    let reading;
    try {
      const mod = loadSync('./memory-store.js');
      reading = mod.collectExperienceMemories({
        runtimeDir,
        archiveId,
        dataDir: this.dataDir,
        store: this.store,
        io: this.io,
        ownerSessionId: `memory:${archiveId}:experience`,
      });
    } catch (error) {
      reading = Object.freeze({
        schema: 'xinyun-experience-memory/v1',
        runtimeDir,
        ok: false,
        changed: false,
        added: 0,
        duplicates: 0,
        addedIds: Object.freeze([]),
        gaps: Object.freeze([`经历记忆采集失败：${error instanceof Error ? error.message : String(error)}`]),
      });
    }
    this._experienceReadings.set(archiveId, reading);
    return reading;
  }

  /** 等待所有在飞 memory-v2 整理结束（测试/诊断用；不改变生产异步语义）。 */
  async drainMemoryV2() {
    while (this._memoryV2Flights.size > 0) await Promise.all([...this._memoryV2Flights.values()]);
  }

  /** 评价六数单飞（按 ledgerPath::key），失败/超时/取消都转成可见结果，不抛断提交。 */
  async _resolveAppraisal({ ledgerPath, key, archiveId, sessionId, messageId, userMessage, signal }) {
    const flightKey = `${ledgerPath}::${key}`;
    const active = APPRAISAL_INFLIGHT.get(flightKey);
    if (active !== undefined) return active;
    const pending = (async () => {
      try {
        return normalizeAppraisalResult(await this.appraise({
          archiveId, sessionId, messageId, userMessage, signal,
        }));
      } catch (error) {
        const aborted = signal instanceof AbortSignal && signal.aborted;
        return normalizeAppraisalResult({
          delta: null,
          source: 'none',
          error: {
            code: aborted ? 'APPRAISAL_ABORTED' : (isNonEmptyText(error?.code) ? error.code : 'APPRAISAL_FAILED'),
            message: errorMessage(error),
            ...(isNonEmptyText(error?.name) ? { name: error.name } : {}),
          },
          gaps: [aborted
            ? `评价六数已中止：${errorMessage(error)} ⇒ 本轮不推动情绪（保留回落结果）`
            : `评价六数失败：${errorMessage(error)} ⇒ 本轮不推动情绪（保留回落结果）`],
        });
      }
    })();
    APPRAISAL_INFLIGHT.set(flightKey, pending);
    try {
      return await pending;
    } finally {
      if (APPRAISAL_INFLIGHT.get(flightKey) === pending) APPRAISAL_INFLIGHT.delete(flightKey);
    }
  }

  _nowSeconds() {
    const value = this.clock();
    const seconds = typeof value === 'number' ? value : value?.epochSeconds;
    if (!Number.isFinite(seconds)) throw new XinyunError('INVALID_INPUT', 'clock 必须返回 epoch 秒', { stage: 'commit' });
    return Math.floor(seconds);
  }

  _replyCap(model) {
    // 不再从旧 model-limits.json 的 local/cloud 档位取 150/400；只有显式 maxReplyChars 才限制长度。
    return this.maxReplyChars;
  }

  _readJson(file, stage = 'commit') {
    try {
      return readJsonFile(file, this.io);
    } catch (error) {
      throw new XinyunError('FILE_CORRUPT', `文件损坏或不是合法 JSON：${file}（${error instanceof Error ? error.message : String(error)}）`, {
        stage, retryable: false, detail: { path: file }, cause: error,
      });
    }
  }

  _writeJson(file, value, stage = 'commit') {
    try {
      return writeJsonAtomic(file, value, this.io);
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('TURN_COMMIT_FAILED', `原子写失败：${file}（${error instanceof Error ? error.message : String(error)}）`, {
        stage, retryable: true, detail: { path: file }, cause: error,
      });
    }
  }

  _ledgerOf(archiveId) {
    const runtimeDir = this.runtimeDirFor(archiveId);
    return { runtimeDir, paths: xinyunPaths(runtimeDir), ledgerPath: xinyunPaths(runtimeDir).turnCommitPath };
  }

  _readLedger(ledgerPath) {
    const raw = this._readJson(ledgerPath, 'commit');
    if (raw === null) return { schema: TURN_COMMIT_SCHEMA, revision: 0, entries: {}, last: null };
    if (!isRecord(raw) || !isRecord(raw.entries)) {
      throw new XinyunError('FILE_CORRUPT', `提交账本形状不对（${ledgerPath}）`, { stage: 'commit', retryable: false, detail: { path: ledgerPath } });
    }
    return raw;
  }

  /** 只读查看某档案的提交账本（恢复/诊断用；不改盘）。 */
  inspectCommit(archiveId) {
    const { ledgerPath } = this._ledgerOf(archiveId);
    const ledger = this._readLedger(ledgerPath);
    const entries = Object.values(ledger.entries ?? {}).map((entry) => ({ ...entry }));
    return {
      archiveId,
      ledgerPath,
      committed: entries.filter((entry) => entry.phase === 'committed'),
      prepared: entries.filter((entry) => entry.phase === 'prepared'),
    };
  }

  /**
   * 提交一轮（M2-A loop committer 主入口；首轮直连也复用）。
   * 幂等键 = `${archiveId}:${sessionId}:${messageId}`（账本 key）。
   * @param {{archiveId: string, sessionId: string, messageId: string, userMessage: string,
   *          speech: string, stableHash?: string|null, gaps?: string[], model?: string|null,
   *          maxReplyChars?: number, reusedSpeech?: boolean, userSeq?: number,
   *          assistantSeq?: number, assistantMessageId?: string, signal?: AbortSignal}} input
   */
  async commitTurn(input = {}) {
    const signal = input.signal instanceof AbortSignal ? input.signal : null;
    const assertNotAborted = (archiveId, sessionId) => {
      if (signal !== null && signal.aborted) {
        throw new XinyunError('COMMIT_ABORTED', '提交已取消（插件/会话已释放）', {
          stage: 'commit', retryable: false, archiveId, sessionId,
        });
      }
    };
    const archiveId = isNonEmptyText(input.archiveId) ? input.archiveId.trim() : '';
    const sessionId = isNonEmptyText(input.sessionId) ? input.sessionId.trim() : '';
    const messageId = isNonEmptyText(input.messageId) ? input.messageId.trim() : '';
    if (archiveId === '' || sessionId === '' || messageId === '') {
      throw new XinyunError('INVALID_INPUT', '提交需要显式 archiveId / sessionId / messageId', {
        stage: 'commit', retryable: false, detail: { archiveId, sessionId, messageId },
      });
    }
    assertNotAborted(archiveId, sessionId);
    if (typeof input.userMessage !== 'string' || input.userMessage.trim() === '') {
      throw new XinyunError('INVALID_INPUT', '用户消息不能为空（入口应拦截空串）', { stage: 'commit', retryable: false });
    }
    if (typeof input.speech !== 'string' || input.speech.trim() === '') {
      throw new XinyunError('SPEECH_INVALID', 'speech 文本不能为空', { stage: 'speech', retryable: false });
    }
    const userMessage = input.userMessage.trim();
    const textHash = hashCanonical({ userMessage });
    const key = `${archiveId}:${sessionId}:${messageId}`;
    const { runtimeDir, ledgerPath } = this._ledgerOf(archiveId);

    // ① claim：已 committed 直接回放（绝不重复写盘）；内容不同可见冲突。
    const before = this._readLedger(ledgerPath);
    const claimed = isRecord(before.entries?.[key]) ? before.entries[key] : null;
    if (claimed?.phase === 'committed') {
      if (claimed.textHash !== textHash) {
        throw new XinyunError('MESSAGE_ID_CONFLICT', `messageId=${messageId} 已提交但内容不同`, {
          stage: 'commit', retryable: false, archiveId, sessionId, detail: { messageId, expected: claimed.textHash, actual: textHash },
        });
      }
      // 已提交重放：顺手幂等补齐经历记忆（首次提交后若中断未采集，可自愈；无新经历不写盘）。
      this._collectExperienceMemory(runtimeDir, archiveId);
      return { ...structuredClone(claimed.receipt ?? {}), duplicate: true, replayed: true };
    }
    if (claimed?.phase === 'prepared' && claimed.textHash !== textHash) {
      throw new XinyunError('MESSAGE_ID_CONFLICT', `messageId=${messageId} 处于未完成提交但内容不同`, {
        stage: 'commit', retryable: false, archiveId, sessionId, detail: { messageId, expected: claimed.textHash, actual: textHash },
      });
    }

    // ② 提交前校验台词（不合规不写盘、不推进 turn）。
    const validated = this.validateSpeech(input.speech, {
      maxReplyChars: Number.isFinite(input.maxReplyChars) ? input.maxReplyChars : this._replyCap(input.model),
      ...this.validateSpeechDeps,
    });
    const speechText = typeof validated === 'string' ? validated : input.speech.trim();
    if (claimed?.phase === 'prepared' && typeof claimed.speech === 'string' && claimed.speech !== '' && claimed.speech !== speechText) {
      throw new XinyunError('MESSAGE_ID_CONFLICT', `messageId=${messageId} 处于未完成提交但台词不同`, {
        stage: 'commit', retryable: false, archiveId, sessionId,
        detail: { messageId, expectedSpeechHash: claimed.speechHash ?? null, actualSpeechHash: hashCanonical({ speech: speechText }) },
      });
    }

    const gaps = Array.isArray(input.gaps) ? [...input.gaps] : [];
    // 评价六数（appraisal）：已 committed 直接回放（前面已返回）；prepared 已缓存则复用，
    // 否则在提交前做一次一次性模型调用（不阻断提交：失败作为可见结果随账本缓存）。
    let appraisal = null;
    if (isRecord(input.appraisal)) appraisal = normalizeAppraisalResult(input.appraisal);
    else if (isRecord(claimed?.appraisal)) appraisal = normalizeAppraisalResult(claimed.appraisal);
    else if (this.appraise !== null) {
      assertNotAborted(archiveId, sessionId);
      appraisal = await this._resolveAppraisal({
        ledgerPath, key, archiveId, sessionId, messageId, userMessage, signal,
      });
    }
    assertNotAborted(archiveId, sessionId);
    const receipt = await this.store.withArchiveLock(archiveId, { ownerSessionId: this.ownerSessionId }, () => {
      assertNotAborted(archiveId, sessionId);
      return this._commitLocked({
        archiveId, sessionId, messageId, key, textHash, userMessage,
        speech: speechText, stableHash: input.stableHash ?? null, gaps, appraisal,
        runtimeDir, ledgerPath, txid: claimed?.txid ?? null, reusedSpeech: input.reusedSpeech === true,
        userSeq: Number.isInteger(input.userSeq) ? input.userSeq : null,
        assistantSeq: Number.isInteger(input.assistantSeq) ? input.assistantSeq : null,
        assistantMessageId: isNonEmptyText(input.assistantMessageId) ? input.assistantMessageId.trim() : null,
      });
    });
    if (receipt?.duplicate !== true) {
      // 实验室专用时钟偏移：仅影响 tidy 判定用的 nowSeconds（生产未设该环境变量时为零；
      // 不改变回合档/会话/真实时间）。用于在 E 盘隔离环境里安全验证跨时段，不碰真实档案。
      const rawNow = Number.isFinite(receipt?.at) ? receipt.at : this._nowSeconds();
      const labOffset = Number(process.env.XINYUN_LAB_TIDY_NOW_OFFSET_SECONDS);
      const safeOffset = Number.isFinite(labOffset) ? Math.trunc(labOffset) : 0;
      this._scheduleMemoryV2Tidy({
        archiveId,
        runtimeDir,
        nowSeconds: rawNow + safeOffset,
        receipt,
        ...(Array.isArray(input.mirrorRows) ? { mirrorRows: input.mirrorRows } : {}),
      });
    }
    // 真实动作结果/日记摘要进长期记忆（幂等；失败只入读数，不阻断提交/不影响回执）。
    this._collectExperienceMemory(runtimeDir, archiveId);
    return receipt;
  }

  _commitLocked(ctx) {
    const { archiveId, sessionId, messageId, key, textHash, userMessage, speech, stableHash, gaps, runtimeDir, ledgerPath } = ctx;
    const paths = xinyunPaths(runtimeDir);

    // 锁内重读账本（防并发竞态）。
    const ledger = this._readLedger(ledgerPath);
    const existing = isRecord(ledger.entries?.[key]) ? ledger.entries[key] : null;
    if (existing?.phase === 'committed') {
      if (existing.textHash !== textHash) {
        throw new XinyunError('MESSAGE_ID_CONFLICT', `messageId=${messageId} 已提交但内容不同`, {
          stage: 'commit', retryable: false, archiveId, sessionId, detail: { messageId },
        });
      }
      return { ...structuredClone(existing.receipt ?? {}), duplicate: true, replayed: true };
    }

    const rawBase = this._readJson(paths.snapshotPath, 'commit');
    if (rawBase === null) {
      throw new XinyunError('SNAPSHOT_INCOMPLETE', '提交前 snapshot 不存在（预检应已拦截）', { stage: 'commit', retryable: false, detail: { path: paths.snapshotPath } });
    }
    if (!isRecord(rawBase)) {
      throw new XinyunError('SNAPSHOT_BROKEN', 'snapshot 不是 JSON 对象', { stage: 'commit', retryable: false, detail: { path: paths.snapshotPath } });
    }
    // 回合提交前按本回合提交时刻刷新世界行（写进唯一源 snapshot.world.section 等，随本次原子写落盘）；
    // 失败只记诊断、不阻断提交、不发明天气。
    let base = rawBase;
    try {
      const applied = loadSync('./world-line.js').applyWorldLineToSnapshotAt({
        snapshot: rawBase, runtimeDir, dataDir: this.dataDir, nowSeconds: this._nowSeconds(), io: this.io,
      });
      if (isRecord(applied?.snapshot)) base = applied.snapshot;
    } catch { /* 世界行刷新失败不阻断提交 */ }
    const baseTurn = Number.isInteger(base.turn) ? base.turn : 0;
    const turn = Number.isInteger(existing?.turn) ? existing.turn : baseTurn + 1;
    const at = Number.isInteger(existing?.at) ? existing.at : this._nowSeconds();
    const txid = typeof existing?.txid === 'string' && existing.txid !== '' ? existing.txid : `tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    // 可选来源 seq 元数据（loop 路径携带；直连路径不产生额外字段）。
    const sourceMeta = {};
    if (Number.isInteger(ctx.userSeq)) sourceMeta.userSeq = ctx.userSeq;
    if (Number.isInteger(ctx.assistantSeq)) sourceMeta.assistantSeq = ctx.assistantSeq;
    if (isNonEmptyText(ctx.assistantMessageId)) sourceMeta.assistantMessageId = ctx.assistantMessageId;

    // 评价六数缓存：锁内重读账本已有 prepared.appraisal 优先（并发/崩溃重放同一份读数）。
    const effectiveAppraisal = isRecord(existing?.appraisal)
      ? normalizeAppraisalResult(existing.appraisal)
      : (ctx.appraisal === null || ctx.appraisal === undefined ? null : normalizeAppraisalResult(ctx.appraisal));

    // M2-B2：按 snapshot.at → 本轮 at 的真实 Δt 推进角色状态（恰好一次；崩溃重试若快照已是本轮则不再推进）。
    const alreadyAdvanced = base.turn === turn && base.at === at && isRecord(base.stateAdvance);
    // 期待窗口 = 期待链状态的镜像：链在整理时判断（段点/闭合/过期），窗口把状态翻译成
    // pending / fulfilled / missed，并以窗口内容的前后变动驱动信任、结账记忆与渴望。
    // prepared 账本已缓存则复用（崩溃重试不重复记录/结账）；已推进的断面已带读数也直接复用。
    // 失败已转成可见 gap，不阻断提交；不调模型。
    let effectiveExpectation = null;
    if (isRecord(existing?.expectation)) effectiveExpectation = cloneExpectationResult(existing.expectation);
    else if (alreadyAdvanced && isRecord(base.stateAdvance?.expectation)) effectiveExpectation = cloneExpectationResult(base.stateAdvance.expectation);
    else {
      effectiveExpectation = cloneExpectationResult(runExpectationMirror({
        snapshot: base,
        atMs: at * 1000,
        dataDir: this.dataDir,
        runtimeDir,
      }));
    }
    let workingBase = base;
    let advanceReading;
    if (alreadyAdvanced) {
      advanceReading = structuredClone(base.stateAdvance);
      if (effectiveExpectation !== null && !isRecord(advanceReading.expectation)) {
        advanceReading.expectation = structuredClone(effectiveExpectation);
        const expGaps = Array.isArray(effectiveExpectation.gaps) ? effectiveExpectation.gaps : [];
        advanceReading.gaps = [...new Set([...(Array.isArray(advanceReading.gaps) ? advanceReading.gaps : []), ...expGaps])];
      }
    } else {
      const { advanceSnapshotState } = loadSync('./state-advance.js');
      const advanced = advanceSnapshotState({
        snapshot: base, atEpochSeconds: at, dataDir: this.dataDir, io: this.io,
        ...(effectiveAppraisal === null ? {} : { appraisal: effectiveAppraisal }),
        ...(effectiveExpectation === null ? {} : { expectation: effectiveExpectation }),
      });
      workingBase = advanced.snapshot;
      advanceReading = advanced.reading;
    }
    const advanceGaps = Array.isArray(advanceReading?.gaps) ? advanceReading.gaps : [];
    const allGaps = [...new Set([...gaps, ...advanceGaps])];
    const nextSnapshot = { ...workingBase, at, turn, stateAdvance: structuredClone(advanceReading) };
    if (Array.isArray(nextSnapshot.gaps) && advanceGaps.length > 0) {
      nextSnapshot.gaps = [...new Set([...nextSnapshot.gaps, ...advanceGaps])];
    }
    const speechHash = hashCanonical({ speech });
    const turnFile = {
      schema: TURN_FILE_SCHEMA, archiveId, sessionId, messageId, txid, turn, at,
      user: userMessage, her: [speech], stableHash, gaps: [...allGaps],
      ...sourceMeta,
    };
    const turnPath = turnFilePath(runtimeDir, turn);
    const files = [
      { name: 'turn', path: turnPath, sha256: hashCanonical(turnFile) },
      { name: 'snapshot', path: paths.snapshotPath, sha256: hashCanonical(nextSnapshot) },
    ];

    // 1) 先写 prepared 账本（含台词文本+txid+appraisal/expectation 读数）——崩溃恢复据此复用台词/评价读数/期待读数，不重复结算。
    const prepared = {
      ...(existing ?? {}),
      phase: 'prepared', archiveId, sessionId, messageId, key, textHash, txid, turn, at, baseTurn,
      speech, speechHash, stableHash, files,
      ...(effectiveAppraisal === null ? {} : { appraisal: structuredClone(effectiveAppraisal) }),
      ...(effectiveExpectation === null ? {} : { expectation: structuredClone(effectiveExpectation) }),
      ...sourceMeta,
      updatedAt: at,
    };
    const nextLedger = { ...ledger, schema: TURN_COMMIT_SCHEMA, revision: (ledger.revision ?? 0) + 1, entries: { ...ledger.entries, [key]: prepared }, last: { key, phase: 'prepared', turn, messageId } };
    this._writeJson(ledgerPath, nextLedger, 'commit');

    // 2) 轮档（hash 相同 ⇒ 崩溃续跑跳过，不重复写）。
    this._writeIfChanged(turnPath, turnFile);

    // 3) 聊天记录：追加 user + her；按 messageId/txid 去重（M-2：不误删同秒合法重复消息）。
    this._appendChatLog(paths.chatLogPath, { at, userMessage, speech, messageId, txid, turn });

    // 4) snapshot 最后原子写（唯一提交点）。
    this._writeIfChanged(paths.snapshotPath, nextSnapshot);

    // 5) manifest 推进 revision/snapshotTurn（锁内、无二次取锁）。
    // H-2：若崩溃发生在「manifest 已写、committed 未写」窗口，重跑时 snapshotTurn 已是 turn ⇒ 幂等跳过，revision 只 +1。
    let manifestRevision;
    let indexWarning = null;
    try {
      const manifest = this.store.readManifest(archiveId, runtimeDir);
      if (manifest.state.snapshotTurn === turn) {
        manifestRevision = manifest.state.revision ?? 0;
      } else {
        const nextManifest = structuredClone(manifest);
        nextManifest.state = {
          ...nextManifest.state,
          revision: (nextManifest.state.revision ?? 0) + 1,
          snapshotTurn: turn,
        };
        this.store.writeManifest(archiveId, nextManifest, { lock: false, runtimeDir });
        manifestRevision = nextManifest.state.revision;
      }
    } catch (error) {
      throw new XinyunError('TURN_COMMIT_FAILED', `提交后更新 manifest 失败：${error instanceof Error ? error.message : String(error)}`, {
        stage: 'commit', retryable: true, archiveId, sessionId, cause: error, detail: { path: paths.manifestPath },
      });
    }

    // 5b) M-4：同步 archives/index.json 条目的 revision（失败降级为 warning，与 init confirm 同口径）。
    try {
      if (typeof this.store.updateIndexEntryRevision === 'function') {
        this.store.updateIndexEntryRevision(archiveId, manifestRevision);
      }
    } catch (error) {
      indexWarning = error instanceof Error ? error.message : String(error);
    }

    // 5c) 回滚点：在标记 committed 之前写，保证快照失败时整轮仍是 prepared，
    //     重入会重新走到这里补写（fail-visible，不静默吞）。失败原样抛。
    if (this.rollbackStore !== null) {
      this.rollbackStore.save({ archiveId, runtimeDir, turn });
    }

    // 5d) 〔memory-v2〕知识事实只来自 DSH session 镜像；不再写 records 第二份。

    // 6) 标记 committed + 回执。
    const receipt = {
      archiveId, sessionId, messageId, txid, turn, snapshotTurn: turn, at,
      speech, stableHash, gaps: [...allGaps], files: files.map((file) => ({ ...file })),
      stateAdvance: structuredClone(advanceReading),
      ...(effectiveAppraisal === null ? {} : { appraisal: structuredClone(effectiveAppraisal) }),
      ...(effectiveExpectation === null ? {} : { expectation: structuredClone(effectiveExpectation) }),
      ...sourceMeta,
      ...(indexWarning === null ? {} : { indexWarning }),
    };
    const committed = { ...prepared, phase: 'committed', receipt, committedAt: this._nowSeconds() };
    const finalLedger = { ...nextLedger, revision: nextLedger.revision + 1, entries: { ...nextLedger.entries, [key]: committed }, last: { key, phase: 'committed', turn, messageId } };
    this._writeJson(ledgerPath, finalLedger, 'commit');

    return { ...structuredClone(receipt), duplicate: false, reusedSpeech: ctx.reusedSpeech === true };
  }

  _writeIfChanged(file, value) {
    const current = this._readJson(file, 'commit');
    if (current !== null && hashCanonical(current) === hashCanonical(value)) return false;
    this._writeJson(file, value, 'commit');
    return true;
  }

  _appendChatLog(file, { at, userMessage, speech, messageId, txid, turn }) {
    const base = this._readJson(file, 'commit');
    const current = base === null
      ? { schema: CHAT_LOG_SCHEMA, lines: [] }
      : { ...base, lines: Array.isArray(base.lines) ? [...base.lines] : [] };
    if (current.schema !== CHAT_LOG_SCHEMA) {
      throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `聊天记录 schema 不支持：${String(current.schema)}（期望 ${CHAT_LOG_SCHEMA}）`, {
        stage: 'commit', retryable: false, detail: { path: file, schema: current.schema },
      });
    }
    const incoming = [
      { at, who: 'user', text: userMessage, messageId, txid, turn },
      { at, who: 'her', text: speech, messageId, txid, turn },
    ];
    for (const line of incoming) {
      // M-2：去重键带 messageId/txid，崩溃重放按同一提交键识别；同秒不同 messageId 的合法重复行保留。
      const dup = current.lines.some((existing) => existing
        && existing.at === line.at
        && existing.who === line.who
        && existing.text === line.text
        && existing.messageId === line.messageId
        && existing.txid === line.txid);
      if (!dup) current.lines.push(line);
    }
    if (current.lines.length > CHAT_LOG_MAX_LINES) {
      current.lines = current.lines.slice(current.lines.length - CHAT_LOG_MAX_LINES);
    }
    this._writeJson(file, current, 'commit');
    return current.lines.length;
  }
}
