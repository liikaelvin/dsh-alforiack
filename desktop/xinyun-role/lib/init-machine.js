/**
 * lib/init-machine.js —— 六步建档状态机（设计文档 §2.4 / §2.5）
 *
 * 步骤链：profile → render → renderConfirm → archive → compile → confirm
 * 状态文件：<runtimeDir>/xinyun/init-state.json（xinyun-init-state/v1）
 * 渲染草稿：<runtimeDir>/xinyun/render-draft.json（xinyun-init-render/v1）
 * 档案草稿：<runtimeDir>/xinyun/archive-draft.json（xinyun-archive-draft/v1）
 *
 * 关键修复（设计文档 §2.5「现行实现的关键缺口」）：
 *  1. confirm 不再「先封存后失败」：进入 SEALING 事务后先写全部派生件（snapshot / 出生基线），
 *     最后才写 dead-archive.json（封存点），再更新 manifest/manifest.sealed，最后写 SEALED；
 *     任一步失败保持 SEALING，可由 resume()/再次 confirm 续跑，绝不重写已存在的死档案。
 *  2. archive 不再「先写后校验 / 吞写错误」：全部输入（archive blocks / draft / deadArchive /
 *     identity / personaBlocks / world）先全量校验，再按序写入；任何写失败抛 INIT_WRITE_FAILED，
 *     不吞成 stderr。
 *
 * 路径纪律：所有文件路径由显式 runtimeDir 推导（runtimeDir 来自注入的 ArchiveStore.runtimeDirOf
 * 或 InitMachine 构造参数 runtimeDirFor），不依赖 cwd。
 */

import './compiled-data-paths.js';
import { existsSync } from 'node:fs';
import { relative } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

import { writeJsonAtomic, readJsonFile } from '../../../app/dist/core/cache/atomic.js';
import { canonicalize } from '../../../app/dist/core/shared/fingerprint.js';
import { XinyunError } from './errors.js';
import { xinyunPaths, hashCanonical, sha256Hex, validateManifest } from './archive-store.js';
import { loadSync } from './lazy-load.js';

export const INIT_STATE_SCHEMA = 'xinyun-init-state/v1';
export const RENDER_DRAFT_SCHEMA = 'xinyun-init-render/v1';
export const ARCHIVE_DRAFT_SCHEMA = 'xinyun-archive-draft/v1';
export const DEAD_ARCHIVE_SCHEMA = 'dead-archive/v1';
export const SNAPSHOT_SCHEMA = 'snapshot/1';

export const INIT_STEPS = ['profile', 'render', 'renderConfirm', 'archive', 'compile', 'confirm'];

const STEP_ALIASES = {
  profile: 'profile',
  render: 'render',
  renderconfirm: 'renderConfirm',
  'render/confirm': 'renderConfirm',
  'render-confirm': 'renderConfirm',
  archive: 'archive',
  compile: 'compile',
  confirm: 'confirm',
};

const KNOWN_STATES = ['NEW', 'PROFILED', 'RENDERED', 'RENDER_PARTIAL', 'RENDER_CONFIRMED', 'ARCHIVED', 'COMPILED', 'SEALING', 'SEALED', 'NEEDS_REPAIR'];

const STATE_RANK = {
  NEW: 0,
  PROFILED: 1,
  RENDERED: 2,
  RENDER_PARTIAL: 2,
  RENDER_CONFIRMED: 3,
  ARCHIVED: 4,
  COMPILED: 5,
  SEALING: 6,
  SEALED: 7,
  NEEDS_REPAIR: 99,
};

const FROZEN_ERROR_CODES = new Set(['ARCHIVE_SEALED', 'ARCHIVE_SEALED_CONFLICT', 'frozen-cannot-restart', 'ARCHIVE_NEEDS_REPAIR']);

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

export function normalizeStepName(name) {
  if (typeof name !== 'string') return null;
  return STEP_ALIASES[name] ?? STEP_ALIASES[name.toLowerCase()] ?? null;
}

function defaultSteps() {
  return {
    profile: { status: 'pending', inputHash: null, result: null, atEpochSeconds: null },
    render: { status: 'pending', inputHash: null, cacheKey: null, itemsCount: null, atEpochSeconds: null },
    renderConfirm: { status: 'pending', inputHash: null, writtenIds: [], skippedIds: [], failures: [], atEpochSeconds: null },
    archive: { status: 'pending', inputHash: null, archiveHash: null, draftHash: null, atEpochSeconds: null },
    compile: { status: 'pending', archiveHash: null, fingerprint: null, compileHash: null, harnessVersion: null, atEpochSeconds: null },
    confirm: { status: 'pending', txid: null, phase: null, sealHash: null, startedAtEpochSeconds: null, completedAtEpochSeconds: null, deadArchiveWritten: false, files: [], receipt: null },
  };
}

export function newInitState(archiveId, revision = 0) {
  return {
    schema: INIT_STATE_SCHEMA,
    archiveId,
    revision,
    state: 'NEW',
    steps: defaultSteps(),
    lastError: null,
    diagnostics: [],
  };
}

function normalizeInitState(raw, archiveId, path) {
  if (!isRecord(raw)) {
    throw new XinyunError('FILE_CORRUPT', `init-state 不是 JSON 对象（${path}）`, { stage: 'init', archiveId, detail: { path } });
  }
  if (typeof raw.schema !== 'string') {
    throw new XinyunError('FILE_CORRUPT', `init-state 缺 schema（${path}）`, { stage: 'init', archiveId, detail: { path } });
  }
  if (raw.schema !== INIT_STATE_SCHEMA) {
    throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `不支持的 init-state schema：${raw.schema}（期望 ${INIT_STATE_SCHEMA}）`, {
      stage: 'init', archiveId, detail: { path, schema: raw.schema },
    });
  }
  if (raw.archiveId !== archiveId) {
    throw new XinyunError('FILE_CORRUPT', `init-state.archiveId=${String(raw.archiveId)} ≠ ${archiveId}`, {
      stage: 'init', archiveId, detail: { path, expected: archiveId, actual: raw.archiveId },
    });
  }
  if (!Number.isInteger(raw.revision) || raw.revision < 0) {
    throw new XinyunError('FILE_CORRUPT', `init-state.revision 必须是非负整数（${path}）`, { stage: 'init', archiveId, detail: { path } });
  }
  if (typeof raw.state !== 'string' || !KNOWN_STATES.includes(raw.state)) {
    throw new XinyunError('FILE_CORRUPT', `init-state.state 非法：${String(raw.state)}（${path}）`, { stage: 'init', archiveId, detail: { path, state: raw.state } });
  }
  if (!isRecord(raw.steps)) {
    throw new XinyunError('FILE_CORRUPT', `init-state.steps 必须是对象（${path}）`, { stage: 'init', archiveId, detail: { path } });
  }
  const defaults = defaultSteps();
  const steps = {};
  for (const name of INIT_STEPS) {
    const given = raw.steps[name];
    if (given === undefined) {
      steps[name] = defaults[name];
      continue;
    }
    if (!isRecord(given) || typeof given.status !== 'string') {
      throw new XinyunError('FILE_CORRUPT', `init-state.steps.${name} 形状不对（${path}）`, { stage: 'init', archiveId, detail: { path, step: name } });
    }
    steps[name] = { ...defaults[name], ...given };
  }
  return {
    ...raw,
    schema: INIT_STATE_SCHEMA,
    archiveId,
    revision: raw.revision,
    state: raw.state,
    steps,
    lastError: raw.lastError ?? null,
    diagnostics: Array.isArray(raw.diagnostics) ? raw.diagnostics : [],
  };
}

function sha12(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 12);
}

/** 确定性条目 id（与现有 R37 渲染同一口径：memory 用 mem-seed-r37- 前缀，cognition 用 cog-r37-）。 */
export function itemIdOf(kind, about, text) {
  return kind === 'memory'
    ? `mem-seed-r37-${sha12(`memory|${about}|${text}`)}`
    : `cog-r37-${sha12(`cognition|${about}|${text}`)}`;
}

function charCount(text) {
  return Array.from(text).length;
}

function normalizeRenderItems(rawItems, { archiveId, errorCode = 'RENDER_FAILED', retryable = true } = {}) {
  const fail = (message, detail) => {
    throw new XinyunError(errorCode, message, { stage: 'init', archiveId, retryable, detail });
  };
  if (!Array.isArray(rawItems)) fail('render items 必须是数组', { received: typeof rawItems });
  const items = [];
  const seen = new Set();
  rawItems.forEach((raw, index) => {
    if (!isRecord(raw)) fail(`render items[${index}] 不是对象`, { index });
    const kind = raw.kind;
    if (kind !== 'memory' && kind !== 'cognition') fail(`render items[${index}].kind 只能是 memory|cognition`, { index, kind });
    const about = raw.about;
    if (about !== 'self' && about !== 'user' && about !== 'world') fail(`render items[${index}].about 只能是 self|user|world`, { index, about });
    if (typeof raw.text !== 'string' || raw.text.trim() === '') fail(`render items[${index}].text 必须是非空字符串`, { index });
    if (raw.why !== undefined && typeof raw.why !== 'string') fail(`render items[${index}].why 必须是字符串`, { index });
    let text = raw.text.trim();
    let truncated = false;
    if (charCount(text) > 80) {
      text = Array.from(text).slice(0, 80).join('');
      truncated = true;
    }
    const why = typeof raw.why === 'string' ? raw.why : '';
    const explicitId = typeof raw.id === 'string' && raw.id.trim() !== '' ? raw.id.trim() : null;
    const id = explicitId ?? itemIdOf(kind, about, text);
    if (seen.has(id)) fail(`render items 存在重复 id：${id}`, { index, id });
    seen.add(id);
    items.push({ id, kind, text, why, about, ...(truncated || raw.truncated === true ? { truncated: true } : {}) });
  });
  return items;
}

function normalizeIdentity(raw, archiveId) {
  if (!isRecord(raw) || !isRecord(raw.fields)) {
    throw new XinyunError('ARCHIVE_INVALID', 'archive.identity 形状不对：需要对象且 fields 是对象', {
      stage: 'init', archiveId, detail: { field: 'identity' },
    });
  }
  return {
    schema: 'stable-identity/v1',
    source: typeof raw.source === 'string' && raw.source !== '' ? raw.source : 'init/archive blocks.identity',
    fields: structuredClone(raw.fields),
  };
}

function normalizePersonaBlocks(raw, archiveId) {
  if (!isRecord(raw) || !isRecord(raw.blocks)) {
    throw new XinyunError('ARCHIVE_INVALID', 'archive.personaBlocks 形状不对：需要对象且 blocks 是对象', {
      stage: 'init', archiveId, detail: { field: 'personaBlocks' },
    });
  }
  return { schema: 'persona-blocks/v1', blocks: structuredClone(raw.blocks) };
}

function normalizeDeadArchiveInput(raw, archiveId) {
  const fail = (message, detail) => {
    throw new XinyunError('ARCHIVE_INVALID', message, { stage: 'init', archiveId, detail });
  };
  if (!isRecord(raw)) fail('deadArchive 必须是对象', { field: 'deadArchive' });
  if (raw.persona !== undefined || raw.fields !== undefined) {
    if (typeof raw.persona !== 'string') fail('deadArchive.persona 必须是字符串', { field: 'deadArchive.persona' });
    if (!isRecord(raw.fields)) fail('deadArchive.fields 必须是对象', { field: 'deadArchive.fields' });
    if (raw.schema !== undefined && raw.schema !== DEAD_ARCHIVE_SCHEMA) {
      throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `deadArchive.schema=${String(raw.schema)} ≠ ${DEAD_ARCHIVE_SCHEMA}`, {
        stage: 'init', archiveId, detail: { schema: raw.schema },
      });
    }
    return { schema: DEAD_ARCHIVE_SCHEMA, persona: raw.persona, fields: structuredClone(raw.fields) };
  }
  const form = isRecord(raw.form) ? raw.form : raw;
  const required = ['name', 'self_claim', 'birthday'];
  for (const key of required) {
    if (typeof form[key] !== 'string' || form[key].trim() === '') {
      fail(`死档案表单缺必填字段「${key}」（不补默认值）`, { field: `deadArchive.${key}` });
    }
  }
  const keys = ['name', 'self_claim', 'birthday', 'user_name', 'user_gender', 'user_birth_month'];
  const fields = {};
  for (const key of keys) {
    if (form[key] === undefined) continue;
    if (typeof form[key] !== 'string') fail(`死档案表单字段「${key}」必须是字符串`, { field: `deadArchive.${key}` });
    fields[key] = form[key].trim();
  }
  const persona = Object.entries(fields).filter(([, value]) => value !== '').map(([key, value]) => `${key}：${value}`).join('\n');
  return { schema: DEAD_ARCHIVE_SCHEMA, persona, fields };
}

function buildSnapshot(archiveDraft, confirmAt) {
  const draft = archiveDraft.draft;
  const character = isRecord(draft.character) ? structuredClone(draft.character) : { archive: structuredClone(archiveDraft.deadArchive.fields) };
  return {
    schema: SNAPSHOT_SCHEMA,
    at: confirmAt,
    turn: 0,
    classId: draft.classId,
    preset: { version: draft.preset.version, pending: structuredClone(draft.preset.pending) },
    character,
    world: archiveDraft.world === null || archiveDraft.world === undefined ? {} : structuredClone(archiveDraft.world),
    gates: isRecord(draft.gates) ? structuredClone(draft.gates) : {},
    gaps: Array.isArray(draft.gaps) ? structuredClone(draft.gaps) : [],
  };
}

function buildBirthBaseline(archiveDraft, confirmAt, snapshot, view) {
  const draft = archiveDraft.draft;
  const worldStatic = isRecord(snapshot) && isRecord(snapshot.world)
    ? structuredClone(snapshot.world)
    : (archiveDraft.world === null || archiveDraft.world === undefined ? {} : structuredClone(archiveDraft.world));
  if (isRecord(view?.world)) {
    if (typeof view.world.description === 'string') worldStatic.description = view.world.description;
    if (Array.isArray(view.world.weatherWeights)) worldStatic.weatherWeights = structuredClone(view.world.weatherWeights);
  }
  return {
    turn: 0,
    at: confirmAt,
    classId: draft.classId,
    preset: {
      version: draft.preset.version,
      pending: structuredClone(draft.preset.pending),
      ...(isRecord(view?.preset) ? { classId: draft.classId, values: structuredClone(view.preset.values) } : {}),
    },
    ...(isRecord(view?.character) ? {
      emotionResting: structuredClone(view.character.emotionResting),
      affectionBase: structuredClone(view.character.affectionBase),
    } : {}),
    archive: structuredClone(archiveDraft.deadArchive.fields),
    worldStatic,
    atoms: [],
    pushes: null,
    headrooms: null,
    g: null,
    deltas: null,
  };
}

export class InitMachine {
  /**
   * @param {{
   *   store: import('./archive-store.js').ArchiveStore,
   *   io?: typeof import('../../../app/dist/core/cache/atomic.js').NODE_IO,
   *   clock?: () => number,
   *   engineVersion?: string,
   *   renderPort?: (input: object, ctx: object) => Promise<unknown> | unknown,
   *   compilePort?: (input: object, ctx: object) => Promise<unknown> | unknown,
   *   ownerSessionId?: string,
   *   runtimeDirFor?: (archiveId: string) => string,
   * }} options
   */
  constructor(options = {}) {
    if (!options.store) {
      throw new XinyunError('INVALID_INPUT', 'InitMachine 需要注入 ArchiveStore', { stage: 'init' });
    }
    this.store = options.store;
    this.io = options.io ?? options.store.io;
    this.clock = options.clock ?? (() => Math.floor(Date.now() / 1000));
    this.engineVersion = options.engineVersion ?? options.store.engineVersion ?? 'xinyun-plugin/0.1.0';
    this.renderPort = options.renderPort ?? options.render ?? null;
    this.compilePort = options.compilePort ?? options.compile ?? null;
    this.ownerSessionId = options.ownerSessionId ?? 'init-machine';
    this.runtimeDirFor = options.runtimeDirFor ?? ((archiveId) => this.store.runtimeDirOf(archiveId));
    this.dataDir = typeof options.dataDir === 'string' && options.dataDir.trim() !== '' ? options.dataDir.trim() : null;
  }

  _nowSeconds() {
    const value = this.clock();
    const seconds = typeof value === 'number' ? value : value?.epochSeconds;
    if (!Number.isFinite(seconds)) throw new XinyunError('INVALID_INPUT', 'clock 必须返回 epoch 秒', { stage: 'init' });
    return Math.floor(seconds);
  }

  _runtimeDir(archiveId) {
    const runtimeDir = this.runtimeDirFor(archiveId);
    if (typeof runtimeDir !== 'string' || runtimeDir.trim() === '') {
      throw new XinyunError('ARCHIVE_PATH_INVALID', 'runtimeDir 必须显式注入（不允许依赖 cwd）', { stage: 'init', archiveId });
    }
    return runtimeDir;
  }

  _newTxid() {
    return `tx-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
  }

  _readJson(file, archiveId) {
    try {
      return readJsonFile(file, this.io);
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('FILE_CORRUPT', `文件损坏或不是合法 JSON：${file}（${error instanceof Error ? error.message : String(error)}）`, {
        stage: 'init', archiveId, detail: { path: file }, cause: error,
      });
    }
  }

  _writeJson(file, value, archiveId) {
    try {
      return writeJsonAtomic(file, value, this.io);
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('INIT_WRITE_FAILED', `写入失败：${file}（${error instanceof Error ? error.message : String(error)}）`, {
        stage: 'init', archiveId, retryable: true, detail: { path: file }, cause: error,
      });
    }
  }

  _prepare(archiveId) {
    const runtimeDir = this._runtimeDir(archiveId);
    const paths = xinyunPaths(runtimeDir);
    const manifest = this.store.readManifest(archiveId, runtimeDir);
    return { runtimeDir, paths, manifest };
  }

  _readStateRaw(paths, archiveId) {
    const raw = this._readJson(paths.initStatePath, archiveId);
    if (raw === null) return null;
    return normalizeInitState(raw, archiveId, paths.initStatePath);
  }

  _persistState(paths, state, archiveId) {
    state.revision = (Number.isInteger(state.revision) ? state.revision : 0) + 1;
    return this._writeJson(paths.initStatePath, state, archiveId);
  }

  _readRenderDraft(paths, archiveId) {
    const raw = this._readJson(paths.renderDraftPath, archiveId);
    if (raw === null) return null;
    if (!isRecord(raw)) throw new XinyunError('FILE_CORRUPT', `render-draft 不是对象（${paths.renderDraftPath}）`, { stage: 'init', archiveId, detail: { path: paths.renderDraftPath } });
    if (raw.schema !== RENDER_DRAFT_SCHEMA) {
      throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `不支持的 render-draft schema：${String(raw.schema)}`, {
        stage: 'init', archiveId, detail: { path: paths.renderDraftPath, schema: raw.schema },
      });
    }
    if (raw.archiveId !== archiveId || typeof raw.cacheKey !== 'string' || !Array.isArray(raw.items)) {
      throw new XinyunError('FILE_CORRUPT', `render-draft 形状不对（${paths.renderDraftPath}）`, { stage: 'init', archiveId, detail: { path: paths.renderDraftPath } });
    }
    return raw;
  }

  _readArchiveDraft(paths, archiveId) {
    const raw = this._readJson(paths.archiveDraftPath, archiveId);
    if (raw === null) return null;
    if (!isRecord(raw)) throw new XinyunError('FILE_CORRUPT', `archive-draft 不是对象（${paths.archiveDraftPath}）`, { stage: 'init', archiveId, detail: { path: paths.archiveDraftPath } });
    if (raw.schema !== ARCHIVE_DRAFT_SCHEMA) {
      throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `不支持的 archive-draft schema：${String(raw.schema)}`, {
        stage: 'init', archiveId, detail: { path: paths.archiveDraftPath, schema: raw.schema },
      });
    }
    if (raw.archiveId !== archiveId || !isRecord(raw.archive) || !isRecord(raw.draft) || !isRecord(raw.deadArchive)
      || typeof raw.archiveHash !== 'string' || typeof raw.draftHash !== 'string') {
      throw new XinyunError('FILE_CORRUPT', `archive-draft 形状不对（${paths.archiveDraftPath}）`, { stage: 'init', archiveId, detail: { path: paths.archiveDraftPath } });
    }
    return raw;
  }

  _readMemoryRaw(paths, archiveId) {
    const raw = this._readJson(paths.memoryPath, archiveId);
    if (raw === null) return { data: null, ids: new Set() };
    if (!isRecord(raw)) throw new XinyunError('FILE_CORRUPT', `memory.json 不是对象（${paths.memoryPath}）`, { stage: 'init', archiveId, detail: { path: paths.memoryPath } });
    if (typeof raw.schema !== 'string') throw new XinyunError('FILE_CORRUPT', `memory.json 缺 schema（${paths.memoryPath}）`, { stage: 'init', archiveId, detail: { path: paths.memoryPath } });
    if (raw.schema !== 'memory-library/v1') {
      throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `不支持的 memory schema：${raw.schema}`, {
        stage: 'init', archiveId, detail: { path: paths.memoryPath, schema: raw.schema },
      });
    }
    if (raw.entries !== undefined && !Array.isArray(raw.entries)) {
      throw new XinyunError('FILE_CORRUPT', `memory.json entries 必须是数组（${paths.memoryPath}）`, { stage: 'init', archiveId, detail: { path: paths.memoryPath } });
    }
    const entries = Array.isArray(raw.entries) ? raw.entries : [];
    const ids = new Set(entries.map((entry) => entry?.id).filter((id) => typeof id === 'string' && id !== ''));
    return { data: raw, ids };
  }

  _readCognitionRaw(paths, archiveId) {
    const raw = this._readJson(paths.cognitionPath, archiveId);
    if (raw === null) return { data: null, ids: new Set(), slots: {} };
    if (!isRecord(raw)) throw new XinyunError('FILE_CORRUPT', `cognition.json 不是对象（${paths.cognitionPath}）`, { stage: 'init', archiveId, detail: { path: paths.cognitionPath } });
    if (raw.schema !== 'cognition-store/v1') {
      if (typeof raw.schema === 'string') {
        throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `不支持的 cognition schema：${raw.schema}`, {
          stage: 'init', archiveId, detail: { path: paths.cognitionPath, schema: raw.schema },
        });
      }
      throw new XinyunError('FILE_CORRUPT', `cognition.json 缺 schema（${paths.cognitionPath}）`, { stage: 'init', archiveId, detail: { path: paths.cognitionPath } });
    }
    if (!isRecord(raw.slots)) throw new XinyunError('FILE_CORRUPT', `cognition.json slots 必须是对象（${paths.cognitionPath}）`, { stage: 'init', archiveId, detail: { path: paths.cognitionPath } });
    const ids = new Set();
    for (const list of Object.values(raw.slots)) {
      if (!Array.isArray(list)) continue;
      for (const row of list) if (typeof row?.id === 'string' && row.id !== '') ids.add(row.id);
    }
    return { data: raw, ids, slots: raw.slots };
  }

  _readDeadArchive(paths, archiveId) {
    const raw = this._readJson(paths.deadArchivePath, archiveId);
    if (raw === null) return null;
    if (!isRecord(raw)) {
      throw new XinyunError('FILE_CORRUPT', `dead-archive.json 不是对象（${paths.deadArchivePath}）`, { stage: 'init', archiveId, detail: { path: paths.deadArchivePath } });
    }
    if (typeof raw.schema !== 'string') {
      throw new XinyunError('FILE_CORRUPT', `dead-archive.json 缺 schema（${paths.deadArchivePath}）`, { stage: 'init', archiveId, detail: { path: paths.deadArchivePath } });
    }
    if (raw.schema !== DEAD_ARCHIVE_SCHEMA) {
      throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `不支持的 dead-archive schema：${raw.schema}`, {
        stage: 'init', archiveId, detail: { path: paths.deadArchivePath, schema: raw.schema },
      });
    }
    if (typeof raw.persona !== 'string' || !isRecord(raw.fields)) {
      throw new XinyunError('FILE_CORRUPT', `dead-archive.json 形状不对（${paths.deadArchivePath}）`, { stage: 'init', archiveId, detail: { path: paths.deadArchivePath } });
    }
    return { raw, hash: hashCanonical(raw) };
  }

  async _computeCompile(archiveDraft, archiveId) {
    const baseOutput = {
      archiveHash: archiveDraft.archiveHash,
      classId: archiveDraft.draft.classId,
      blockKeys: Object.keys(archiveDraft.archive?.blocks ?? {}).sort(),
    };
    let output = baseOutput;
    if (typeof this.compilePort === 'function') {
      try {
        const produced = await this.compilePort({
          archive: archiveDraft.archive,
          draft: archiveDraft.draft,
          deadArchive: archiveDraft.deadArchive,
          world: archiveDraft.world,
          archiveHash: archiveDraft.archiveHash,
        }, { archiveId, runtimeDir: archiveDraft.runtimeDir });
        if (produced === undefined || produced === null) {
          throw new Error('compilePort 返回空值');
        }
        output = produced;
      } catch (error) {
        if (error instanceof XinyunError) throw error;
        throw new XinyunError('COMPILE_FAILED', `compile 失败：${error instanceof Error ? error.message : String(error)}`, {
          stage: 'init', archiveId, retryable: true, cause: error,
        });
      }
    }
    const canonicalOutput = canonicalize(output);
    const fingerprint = `sha256:${sha256Hex(canonicalOutput)}`;
    return {
      fingerprint,
      compileHash: fingerprint,
      archiveHash: archiveDraft.archiveHash,
      harnessVersion: this.engineVersion,
      outputKeys: isRecord(output) ? Object.keys(output).sort() : [],
      outputBytes: canonicalOutput.length,
      output,
    };
  }

  _recordedFilesOk(files, paths) {
    if (!Array.isArray(files)) return false;
    for (const entry of files) {
      if (!isRecord(entry) || typeof entry.name !== 'string' || typeof entry.sha256 !== 'string') return false;
      const file = entry.name === 'snapshot'
        ? paths.snapshotPath
        : entry.name === 'birthBaseline'
          ? paths.birthTurnPath
          : entry.name === 'deadArchive'
            ? paths.deadArchivePath
            : null;
      if (file === null || !existsSync(file)) return false;
      try {
        const raw = this._readJson(file, null);
        if (hashCanonical(raw) !== entry.sha256) return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  _normalizeArchiveInput(input, archiveId) {
    const fail = (message, detail) => {
      throw new XinyunError('ARCHIVE_INVALID', message, { stage: 'init', archiveId, detail });
    };
    if (!isRecord(input)) fail('archive 步骤需要输入对象', { field: 'input' });
    if (!isRecord(input.archive) || !isRecord(input.archive.blocks)) {
      fail('archive.blocks 必填且必须是对象', { field: 'archive.blocks' });
    }
    const archive = structuredClone(input.archive);
    const { validateArchive } = loadSync('../../../app/dist/core/compile/chain.js');
    const check = validateArchive(archive);
    if (check.status !== 'pass') {
      fail(`档案机械校验未通过：${check.findings.join('；')}`, { findings: check.findings });
    }
    if (!isRecord(input.draft)) fail('archive.draft 必填且必须是对象', { field: 'draft' });
    const draft = structuredClone(input.draft);
    if (typeof draft.classId !== 'string' || draft.classId.trim() === '') fail('draft.classId 必须是非空字符串', { field: 'draft.classId' });
    if (!isRecord(draft.preset)) fail('draft.preset 必填且必须是对象', { field: 'draft.preset' });
    if (typeof draft.preset.version !== 'string' || draft.preset.version.trim() === '') fail('draft.preset.version 必须是非空字符串', { field: 'draft.preset.version' });
    if (!isRecord(draft.preset.values)) fail('draft.preset.values 必须是对象', { field: 'draft.preset.values' });
    if (!Array.isArray(draft.preset.pending) || draft.preset.pending.some((item) => typeof item !== 'string')) {
      fail('draft.preset.pending 必须是字符串数组', { field: 'draft.preset.pending' });
    }
    if (draft.prose !== undefined && typeof draft.prose !== 'string') fail('draft.prose 必须是字符串', { field: 'draft.prose' });

    const deadArchiveSource = input.deadArchive ?? draft.deadArchive ?? draft.archive;
    if (deadArchiveSource === undefined || deadArchiveSource === null) {
      fail('archive 需要 deadArchive（deadArchive / draft.deadArchive / draft.archive 至少一处）', { field: 'deadArchive' });
    }
    const deadArchive = normalizeDeadArchiveInput(deadArchiveSource, archiveId);

    let identity = null;
    if (input.identity !== undefined && input.identity !== null) identity = normalizeIdentity(input.identity, archiveId);
    let personaBlocks = null;
    if (input.personaBlocks !== undefined && input.personaBlocks !== null) personaBlocks = normalizePersonaBlocks(input.personaBlocks, archiveId);
    let world = null;
    if (input.world !== undefined && input.world !== null) {
      if (!isRecord(input.world)) fail('world 必须是对象', { field: 'world' });
      world = structuredClone(input.world);
    }
    const draftForFile = { ...draft, schema: typeof draft.schema === 'string' && draft.schema !== '' ? draft.schema : 'draft/1' };
    const archiveHash = hashCanonical({ archive, world });
    const draftHash = hashCanonical({ draft: draftForFile, deadArchive });
    const inputHash = hashCanonical({ archive, draft: draftForFile, deadArchive, identity, personaBlocks, world });
    return { archive, draft: draftForFile, deadArchive, identity, personaBlocks, world, archiveHash, draftHash, inputHash };
  }

  _stepReceipt(stepName, step) {
    return structuredClone(step);
  }

  _isFrozen(manifest, state, rec) {
    return manifest.state.sealed === true
      || state.state === 'SEALED'
      || state.state === 'SEALING'
      || rec.dead !== null;
  }

  _recordLastError(paths, state, archiveId, error) {
    if (error instanceof XinyunError && FROZEN_ERROR_CODES.has(error.code)) return;
    const code = error instanceof XinyunError ? error.code : 'INIT_FAILED';
    const message = error instanceof Error ? error.message : String(error);
    if (state.lastError?.code === code && state.lastError?.message === message && state.lastError?.phase !== undefined) return;
    state.lastError = {
      code,
      message,
      atEpochSeconds: this._nowSeconds(),
    };
    try { this._persistState(paths, state, archiveId); } catch { /* 不掩盖原始错误 */ }
  }

  async _reconcile(archiveId, paths, manifest, options = {}) {
    const recomputeCompile = options.recomputeCompile !== false;
    const stateRaw = this._readStateRaw(paths, archiveId);
    const renderDraft = this._readRenderDraft(paths, archiveId);
    const archiveDraft = this._readArchiveDraft(paths, archiveId);
    const dead = this._readDeadArchive(paths, archiveId);
    const memoryInfo = this._readMemoryRaw(paths, archiveId);
    const cognitionInfo = this._readCognitionRaw(paths, archiveId);

    const state = stateRaw ?? newInitState(archiveId);
    let changed = stateRaw === null;
    const diagnostics = [];
    const markChanged = () => { changed = true; };
    const setStep = (name, patch) => {
      state.steps[name] = { ...state.steps[name], ...patch };
      markChanged();
    };
    const advanceState = (next) => {
      if (state.state !== next) {
        state.state = next;
        markChanged();
      }
    };
    const frozenState = state.state === 'SEALED' || state.state === 'SEALING' || dead !== null;

    // 1) render 从 render-draft 重建
    if (renderDraft !== null && !frozenState) {
      if (state.steps.render.status !== 'done' || state.steps.render.cacheKey !== renderDraft.cacheKey) {
        setStep('render', {
          status: 'done',
          inputHash: renderDraft.cacheKey,
          cacheKey: renderDraft.cacheKey,
          itemsCount: renderDraft.items.length,
          atEpochSeconds: renderDraft.atEpochSeconds ?? null,
        });
      }
      if (STATE_RANK[state.state] < STATE_RANK.RENDERED) advanceState('RENDERED');
    } else if (state.steps.render.status === 'done' && renderDraft === null && !frozenState) {
      setStep('render', { status: 'pending', inputHash: null, cacheKey: null, itemsCount: null, atEpochSeconds: null });
      setStep('renderConfirm', { status: 'pending', inputHash: null, writtenIds: [], skippedIds: [], failures: [], atEpochSeconds: null });
      if (STATE_RANK[state.state] > STATE_RANK.PROFILED) advanceState('PROFILED');
      diagnostics.push({ code: 'RENDER_DRAFT_MISSING', message: 'state 记 render 已完成但 render-draft 缺失，回退到 PROFILED' });
    }

    // 2) renderConfirm 从 memory/cognition 盘上条目重建
    if (renderDraft !== null && !frozenState) {
      const presentIds = renderDraft.items.filter((item) => (item.kind === 'memory' ? memoryInfo.ids.has(item.id) : cognitionInfo.ids.has(item.id))).map((item) => item.id);
      const allPresent = presentIds.length === renderDraft.items.length;
      const rcHash = hashCanonical(renderDraft.items.map(({ id, kind, about, text, why, truncated }) => ({ id, kind, about, text, why, ...(truncated ? { truncated } : {}) })));
      if (allPresent) {
        if (state.steps.renderConfirm.status !== 'done') {
          setStep('renderConfirm', {
            status: 'done',
            inputHash: state.steps.renderConfirm.inputHash ?? rcHash,
            writtenIds: presentIds,
            skippedIds: [],
            failures: [],
            atEpochSeconds: state.steps.renderConfirm.atEpochSeconds ?? this._nowSeconds(),
          });
        }
        if (STATE_RANK[state.state] < STATE_RANK.RENDER_CONFIRMED) advanceState('RENDER_CONFIRMED');
      } else {
        const newStatus = presentIds.length > 0 ? 'partial' : 'pending';
        if (state.steps.renderConfirm.status !== newStatus) {
          setStep('renderConfirm', {
            status: newStatus,
            writtenIds: presentIds,
            skippedIds: [],
            failures: Array.isArray(state.steps.renderConfirm.failures) ? state.steps.renderConfirm.failures : [],
          });
        }
        if (state.steps.renderConfirm.status === 'done' || STATE_RANK[state.state] > STATE_RANK.RENDERED) {
          advanceState('RENDERED');
          if (state.steps.renderConfirm.status === 'done') {
            setStep('renderConfirm', { status: newStatus });
            diagnostics.push({ code: 'RENDER_CONFIRM_ENTRIES_MISSING', message: 'state 记 renderConfirm 已完成但盘上条目不全，回退' });
          }
        }
      }
    }

    // 3) archive 从 archive-draft 重建
    if (archiveDraft !== null && !frozenState) {
      if (state.steps.archive.status !== 'done' || state.steps.archive.archiveHash !== archiveDraft.archiveHash) {
        setStep('archive', {
          status: 'done',
          inputHash: archiveDraft.inputHash ?? hashCanonical({ archiveHash: archiveDraft.archiveHash, draftHash: archiveDraft.draftHash }),
          archiveHash: archiveDraft.archiveHash,
          draftHash: archiveDraft.draftHash,
          atEpochSeconds: archiveDraft.atEpochSeconds ?? null,
        });
      }
      if (STATE_RANK[state.state] < STATE_RANK.ARCHIVED) advanceState('ARCHIVED');
    } else if (state.steps.archive.status === 'done' && archiveDraft === null && !frozenState) {
      setStep('archive', { status: 'pending', inputHash: null, archiveHash: null, draftHash: null, atEpochSeconds: null });
      setStep('compile', { status: 'pending', archiveHash: null, fingerprint: null, compileHash: null, harnessVersion: null, atEpochSeconds: null });
      if (STATE_RANK[state.state] > STATE_RANK.RENDER_CONFIRMED) advanceState('RENDER_CONFIRMED');
      diagnostics.push({ code: 'ARCHIVE_DRAFT_MISSING', message: 'state 记 archive 已完成但 archive-draft 缺失，回退到 RENDER_CONFIRMED' });
    }

    // 4) compile 纯函数可重算
    if (recomputeCompile && archiveDraft !== null && dead === null && state.state !== 'SEALING' && state.state !== 'NEEDS_REPAIR' && STATE_RANK[state.state] >= STATE_RANK.ARCHIVED) {
      const compileStep = state.steps.compile;
      const needsCompile = compileStep.status !== 'done' || compileStep.archiveHash !== archiveDraft.archiveHash;
      if (needsCompile) {
        const compiled = await this._computeCompile(archiveDraft, archiveId);
        setStep('compile', {
          status: 'done',
          archiveHash: compiled.archiveHash,
          fingerprint: compiled.fingerprint,
          compileHash: compiled.compileHash,
          harnessVersion: compiled.harnessVersion,
          atEpochSeconds: compileStep.atEpochSeconds ?? this._nowSeconds(),
        });
        if (STATE_RANK[state.state] < STATE_RANK.COMPILED) advanceState('COMPILED');
        diagnostics.push({ code: 'COMPILE_RECOMPUTED', message: 'compile 为纯函数，resume/续跑已重算回执' });
      }
    }

    // 5) 死档案（封存点）与 SEALING/SEALED 判定
    if (dead !== null) {
      const sealHash = dead.hash;
      const expected = state.steps.confirm.sealHash
        ?? (archiveDraft?.deadArchive ? hashCanonical(archiveDraft.deadArchive) : null)
        ?? manifest.state.sealHash;
      if (expected !== null && expected !== sealHash) {
        state.state = 'NEEDS_REPAIR';
        state.lastError = { code: 'ARCHIVE_SEALED_CONFLICT', message: `死档案封存哈希不一致：盘上 ${sealHash} ≠ 期望 ${expected}`, atEpochSeconds: this._nowSeconds() };
        state.diagnostics = [...(state.diagnostics ?? []), { code: 'SEAL_HASH_MISMATCH', sealHash, expected }];
        markChanged();
        diagnostics.push({ code: 'SEAL_HASH_MISMATCH', sealHash, expected });
        return { state, changed, renderDraft, archiveDraft, dead, diagnostics, manifest };
      }
      if (manifest.state.sealed) {
        if (manifest.state.sealHash !== null && manifest.state.sealHash !== sealHash) {
          state.state = 'NEEDS_REPAIR';
          state.lastError = { code: 'ARCHIVE_SEALED_CONFLICT', message: `manifest.sealHash=${manifest.state.sealHash} 与死档案 ${sealHash} 不一致`, atEpochSeconds: this._nowSeconds() };
          markChanged();
          diagnostics.push({ code: 'MANIFEST_SEAL_HASH_MISMATCH' });
          return { state, changed, renderDraft, archiveDraft, dead, diagnostics, manifest };
        }
        const recordedFiles = Array.isArray(state.steps.confirm.files) ? state.steps.confirm.files : [];
        const filesOk = this._recordedFilesOk(recordedFiles, paths);
        if (state.state === 'SEALED' && filesOk) {
          // already consistent
        } else if (filesOk && (recordedFiles.length > 0 || existsSync(paths.snapshotPath))) {
          if (state.state !== 'SEALED') {
            const at = manifest.state.sealedAtEpochSeconds ?? this._nowSeconds();
            setStep('confirm', {
              status: 'done',
              phase: 'sealed',
              sealHash,
              txid: state.steps.confirm.txid ?? null,
              startedAtEpochSeconds: state.steps.confirm.startedAtEpochSeconds ?? at,
              completedAtEpochSeconds: state.steps.confirm.completedAtEpochSeconds ?? at,
              deadArchiveWritten: true,
              files: recordedFiles,
              receipt: state.steps.confirm.receipt ?? {
                txid: state.steps.confirm.txid ?? null,
                sealHash,
                confirmedAtEpochSeconds: at,
                snapshotTurn: manifest.state.snapshotTurn ?? 0,
                files: recordedFiles,
              },
            });
            state.state = 'SEALED';
            markChanged();
          }
        } else if (archiveDraft !== null) {
          if (state.state !== 'SEALING') {
            const at = state.steps.confirm.startedAtEpochSeconds ?? manifest.state.sealedAtEpochSeconds ?? this._nowSeconds();
            setStep('confirm', {
              status: 'sealing',
              phase: 'sealed',
              sealHash,
              txid: state.steps.confirm.txid ?? this._newTxid(),
              startedAtEpochSeconds: at,
              deadArchiveWritten: true,
              files: recordedFiles,
            });
            state.state = 'SEALING';
            markChanged();
          }
          diagnostics.push({ code: 'SEALED_FILES_INCOMPLETE', message: 'manifest 已封存但派生件不完整，进入 SEALING 续跑（不重写死档案）' });
        } else {
          state.state = 'NEEDS_REPAIR';
          state.lastError = { code: 'SEALED_FILES_INCOMPLETE', message: 'manifest 已封存但派生件缺失且无 archive-draft 可续跑', atEpochSeconds: this._nowSeconds() };
          markChanged();
          diagnostics.push({ code: 'SEALED_FILES_INCOMPLETE' });
          return { state, changed, renderDraft, archiveDraft, dead, diagnostics, manifest };
        }
      } else if (archiveDraft !== null) {
        const expectedSeal = state.steps.confirm.sealHash ?? hashCanonical(archiveDraft.deadArchive);
        if (expectedSeal !== sealHash) {
          state.state = 'NEEDS_REPAIR';
          state.lastError = { code: 'ARCHIVE_SEALED_CONFLICT', message: `死档案哈希 ${sealHash} 与 archive-draft 期望 ${expectedSeal} 不一致`, atEpochSeconds: this._nowSeconds() };
          markChanged();
          diagnostics.push({ code: 'SEAL_HASH_MISMATCH' });
          return { state, changed, renderDraft, archiveDraft, dead, diagnostics, manifest };
        }
        const confirmStep = state.steps.confirm;
        const at = confirmStep.startedAtEpochSeconds ?? manifest.state.sealedAtEpochSeconds ?? this._nowSeconds();
        setStep('confirm', {
          status: 'sealing',
          txid: confirmStep.txid ?? this._newTxid(),
          phase: 'deadArchive',
          sealHash,
          startedAtEpochSeconds: at,
          deadArchiveWritten: true,
        });
        state.state = 'SEALING';
        markChanged();
        diagnostics.push({ code: 'DEAD_ARCHIVE_UNSEALED_MANIFEST', message: '死档案存在但 manifest 未标封存，进入 SEALING 续跑' });
      } else {
        state.state = 'NEEDS_REPAIR';
        state.lastError = { code: 'DEAD_ARCHIVE_WITHOUT_ARCHIVE_DRAFT', message: '死档案存在但缺少 archive-draft，无法续跑确认', atEpochSeconds: this._nowSeconds() };
        markChanged();
        diagnostics.push({ code: 'DEAD_ARCHIVE_WITHOUT_ARCHIVE_DRAFT' });
        return { state, changed, renderDraft, archiveDraft, dead, diagnostics, manifest };
      }
    } else {
      if (manifest.state.sealed || state.state === 'SEALED' || state.steps.confirm.status === 'done') {
        state.state = 'NEEDS_REPAIR';
        state.lastError = { code: 'DEAD_ARCHIVE_MISSING', message: '状态/manifest 声称已封存，但 dead-archive.json 不存在', atEpochSeconds: this._nowSeconds() };
        markChanged();
        diagnostics.push({ code: 'DEAD_ARCHIVE_MISSING' });
        return { state, changed, renderDraft, archiveDraft, dead, diagnostics, manifest };
      }
      if (state.state === 'SEALING' && state.steps.confirm.deadArchiveWritten === true) {
        state.state = 'NEEDS_REPAIR';
        state.lastError = { code: 'DEAD_ARCHIVE_MISSING', message: 'SEALING 记录 deadArchiveWritten=true 但死档案缺失', atEpochSeconds: this._nowSeconds() };
        markChanged();
        diagnostics.push({ code: 'DEAD_ARCHIVE_MISSING' });
        return { state, changed, renderDraft, archiveDraft, dead, diagnostics, manifest };
      }
      if (existsSync(paths.snapshotPath) && state.state !== 'SEALING' && state.state !== 'COMPILED' && state.state !== 'NEEDS_REPAIR') {
        if (archiveDraft !== null) {
          state.state = 'COMPILED';
          markChanged();
          diagnostics.push({ code: 'CONFIRM_INTERRUPTED', message: 'snapshot 存在但无死档案，按未确认处理（COMPILED）' });
        }
      }
    }

    return { state, changed, renderDraft, archiveDraft, dead, diagnostics, manifest };
  }

  _view(archiveId, state, manifest, rec, extras = {}) {
    const NEXT = {
      NEW: 'profile',
      PROFILED: 'render',
      RENDERED: 'renderConfirm',
      RENDER_PARTIAL: 'renderConfirm',
      RENDER_CONFIRMED: 'archive',
      ARCHIVED: 'compile',
      COMPILED: 'confirm',
      SEALING: 'confirm',
      SEALED: null,
      NEEDS_REPAIR: null,
    };
    return {
      archiveId,
      state: state.state,
      revision: state.revision,
      steps: structuredClone(state.steps),
      lastError: state.lastError ?? null,
      manifestSealed: manifest?.state?.sealed === true,
      ready: state.state === 'SEALED',
      nextStep: NEXT[state.state] ?? null,
      diagnostics: rec?.diagnostics ?? state.diagnostics ?? [],
      ...extras,
    };
  }

  async step(archiveId, stepName, input = {}, ctx = {}) {
    const canonical = normalizeStepName(stepName);
    if (canonical === null) {
      throw new XinyunError('INVALID_INPUT', `未知初始化步骤：${String(stepName)}`, { stage: 'init', archiveId });
    }
    const owner = { ownerSessionId: ctx.ownerSessionId ?? this.ownerSessionId, txid: ctx.txid ?? this._newTxid() };
    return this.store.withArchiveLock(archiveId, owner, async () => {
      const { runtimeDir, paths, manifest } = this._prepare(archiveId);
      const rec = await this._reconcile(archiveId, paths, manifest, { recomputeCompile: canonical === 'confirm' });
      if (rec.changed) this._persistState(paths, rec.state, archiveId);
      const state = rec.state;
      if (state.state === 'NEEDS_REPAIR') {
        throw new XinyunError('ARCHIVE_NEEDS_REPAIR', state.lastError?.message ?? '档案盘上事实不自洽，需要修复', {
          stage: 'init', archiveId, retryable: false, detail: { lastError: state.lastError, diagnostics: rec.diagnostics },
        });
      }
      const context = { archiveId, runtimeDir, paths, manifest, state, input, ctx, rec };
      try {
        switch (canonical) {
          case 'profile': return this._stepProfile(context);
          case 'render': return await this._stepRender(context);
          case 'renderConfirm': return this._stepRenderConfirm(context);
          case 'archive': return this._stepArchive(context);
          case 'compile': return await this._stepCompile(context);
          case 'confirm': return await this._stepConfirm(context);
          default: throw new XinyunError('INVALID_INPUT', `未知初始化步骤：${String(stepName)}`, { stage: 'init', archiveId });
        }
      } catch (error) {
        this._recordLastError(paths, state, archiveId, error);
        throw error;
      }
    });
  }

  _stepProfile({ archiveId, paths, manifest, state, input, rec }) {
    if (!isRecord(input)) {
      throw new XinyunError('INVALID_INPUT', 'profile 输入必须是对象', { stage: 'init', archiveId });
    }
    const inputHash = hashCanonical(input);
    const existing = state.steps.profile;
    const frozen = this._isFrozen(manifest, state, rec);
    if (frozen) {
      if (existing.status === 'done' && existing.inputHash === inputHash) {
        return { archiveId, step: 'profile', state: state.state, idempotent: true, receipt: this._stepReceipt('profile', existing), result: structuredClone(existing.result) };
      }
      throw new XinyunError('ARCHIVE_SEALED_CONFLICT', '档案已封存/封存中，profile 输入与已确认内容不一致', {
        stage: 'init', archiveId, detail: { expected: existing.inputHash, actual: inputHash },
      });
    }
    if (existing.status === 'done' && existing.inputHash === inputHash) {
      return { archiveId, step: 'profile', state: state.state, idempotent: true, receipt: this._stepReceipt('profile', existing), result: structuredClone(existing.result) };
    }
    if (existing.status === 'done' && existing.inputHash !== inputHash && STATE_RANK[state.state] > STATE_RANK.PROFILED) {
      throw new XinyunError('INIT_STATE_CONFLICT', `profile 输入已变化，但后续步骤已完成（state=${state.state}）；请先 restart`, {
        stage: 'init', archiveId, retryable: false, detail: { expected: existing.inputHash, actual: inputHash, state: state.state },
      });
    }
    const result = input.result !== undefined
      ? structuredClone(input.result)
      : { classId: typeof input.classId === 'string' ? input.classId : null, inputHash };
    const at = this._nowSeconds();
    state.steps.profile = { status: 'done', inputHash, result, atEpochSeconds: at };
    state.state = 'PROFILED';
    state.lastError = null;
    this._persistState(paths, state, archiveId);
    return {
      archiveId, step: 'profile', state: state.state, idempotent: false,
      receipt: { inputHash, result: structuredClone(result), atEpochSeconds: at },
      result: structuredClone(result),
    };
  }

  async _stepRender({ archiveId, runtimeDir, paths, manifest, state, input, rec }) {
    if (!isRecord(input)) throw new XinyunError('INVALID_INPUT', 'render 输入必须是对象', { stage: 'init', archiveId });
    const frozen = this._isFrozen(manifest, state, rec);
    const freeText = typeof input.freeText === 'string' ? input.freeText.trim() : '';
    if (freeText === '') throw new XinyunError('INVALID_INPUT', 'render 需要非空 freeText', { stage: 'init', archiveId });
    const promptVersion = typeof input.promptVersion === 'string' && input.promptVersion !== '' ? input.promptVersion : 'r37-render/v4';
    const model = input.model ?? null;
    const profileHash = state.steps.profile.inputHash
      ?? rec.renderDraft?.profileHash
      ?? rec.archiveDraft?.inputHash
      ?? null;
    const cacheKey = hashCanonical({ freeText, profileHash, promptVersion, model });
    const existingDraft = rec.renderDraft;
    const existing = state.steps.render;

    if (frozen) {
      if (existingDraft !== null && existingDraft.cacheKey === cacheKey) {
        return {
          archiveId, step: 'render', state: state.state, idempotent: true, cached: true,
          items: structuredClone(existingDraft.items), cacheKey,
          receipt: this._stepReceipt('render', existing),
        };
      }
      throw new XinyunError('ARCHIVE_SEALED_CONFLICT', '档案已封存/封存中，render 输入与已确认内容不一致', {
        stage: 'init', archiveId, detail: { expected: existingDraft?.cacheKey ?? existing.cacheKey, actual: cacheKey },
      });
    }

    if (STATE_RANK[state.state] < STATE_RANK.PROFILED) {
      throw new XinyunError('STEP_OUT_OF_ORDER', `render 需要先完成 profile（当前 state=${state.state}）`, { stage: 'init', archiveId });
    }

    if (existingDraft !== null && existingDraft.cacheKey === cacheKey) {
      if (existing.status !== 'done' || existing.cacheKey !== cacheKey) {
        state.steps.render = {
          status: 'done', inputHash: cacheKey, cacheKey,
          itemsCount: existingDraft.items.length,
          atEpochSeconds: existing.atEpochSeconds ?? existingDraft.atEpochSeconds ?? this._nowSeconds(),
        };
        if (STATE_RANK[state.state] < STATE_RANK.RENDERED) state.state = 'RENDERED';
        this._persistState(paths, state, archiveId);
      }
      return {
        archiveId, step: 'render', state: state.state, idempotent: true, cached: true,
        items: structuredClone(existingDraft.items), cacheKey,
        receipt: this._stepReceipt('render', state.steps.render),
      };
    }

    if (existing.status === 'done' && !['PROFILED', 'RENDERED'].includes(state.state)) {
      throw new XinyunError('INIT_STATE_CONFLICT', `render 输入已变化，但后续步骤已完成/进行中（state=${state.state}）；请先 restart`, {
        stage: 'init', archiveId, retryable: false, detail: { expected: existing.cacheKey, actual: cacheKey, state: state.state },
      });
    }
    if (!['PROFILED', 'RENDERED'].includes(state.state)) {
      throw new XinyunError('INIT_STATE_CONFLICT', `当前状态 ${state.state} 不允许重新 render；请先 restart`, {
        stage: 'init', archiveId, retryable: false, detail: { state: state.state },
      });
    }

    let rawItems;
    if (Array.isArray(input.items)) {
      rawItems = structuredClone(input.items);
    } else if (typeof this.renderPort === 'function') {
      try {
        const produced = await this.renderPort(
          { freeText, profile: state.steps.profile.result ?? null, profileHash, promptVersion, model },
          { archiveId, runtimeDir },
        );
        rawItems = Array.isArray(produced) ? produced : produced?.items;
      } catch (error) {
        if (error instanceof XinyunError) throw error;
        throw new XinyunError('RENDER_FAILED', `render 模型调用失败：${error instanceof Error ? error.message : String(error)}`, {
          stage: 'init', archiveId, retryable: true, cause: error,
        });
      }
    } else {
      throw new XinyunError('RENDER_FAILED', 'render 端口未配置（注入 renderPort 或传入 items）', {
        stage: 'init', archiveId, retryable: true,
      });
    }
    const items = normalizeRenderItems(rawItems, { archiveId, errorCode: 'RENDER_FAILED', retryable: true });
    const at = this._nowSeconds();
    const draftObj = {
      schema: RENDER_DRAFT_SCHEMA,
      archiveId,
      cacheKey,
      inputHash: cacheKey,
      profileHash,
      freeText,
      promptVersion,
      model,
      items,
      atEpochSeconds: at,
    };
    this._writeJson(paths.renderDraftPath, draftObj, archiveId);
    state.steps.render = { status: 'done', inputHash: cacheKey, cacheKey, itemsCount: items.length, atEpochSeconds: at };
    state.steps.renderConfirm = defaultSteps().renderConfirm;
    state.state = 'RENDERED';
    state.lastError = null;
    this._persistState(paths, state, archiveId);
    return {
      archiveId, step: 'render', state: state.state, idempotent: false, cached: false,
      items, cacheKey,
      receipt: { cacheKey, inputHash: cacheKey, itemsCount: items.length, atEpochSeconds: at },
    };
  }

  _writeMemoryItem(paths, archiveId, memoryInfo, item) {
    const base = memoryInfo.data === null
      ? { schema: 'memory-library/v1', entries: [], atoms: [] }
      : structuredClone(memoryInfo.data);
    const entries = Array.isArray(base.entries) ? base.entries : [];
    if (entries.some((entry) => entry?.id === item.id)) return { skipped: true, data: memoryInfo.data };
    if (!Array.isArray(base.atoms)) base.atoms = [];
    const entry = {
      id: item.id,
      text: item.text,
      memoryType: '情景',
      quote: item.text,
      ...(item.why !== '' ? { why: item.why } : {}),
      about: item.about,
      useCount: 0,
      useEpochSeconds: [],
      ...(item.truncated ? { truncated: true } : {}),
    };
    base.entries = [...entries, entry];
    this._writeJson(paths.memoryPath, base, archiveId);
    return { skipped: false, data: base };
  }

  _writeCognitionItem(paths, archiveId, cognitionInfo, item) {
    const base = cognitionInfo.data === null
      ? { schema: 'cognition-store/v1', slots: {} }
      : structuredClone(cognitionInfo.data);
    if (!isRecord(base.slots)) base.slots = {};
    const list = Array.isArray(base.slots[item.about]) ? base.slots[item.about] : [];
    if (list.some((row) => row?.id === item.id)) return { skipped: true, data: cognitionInfo.data };
    base.slots[item.about] = [...list, { id: item.id, text: item.text, mutability: 'stance', basis: [] }];
    this._writeJson(paths.cognitionPath, base, archiveId);
    return { skipped: false, data: base };
  }

  _stepRenderConfirm({ archiveId, paths, manifest, state, input, rec }) {
    const inputObj = isRecord(input) ? input : {};
    const frozen = this._isFrozen(manifest, state, rec);
    const existing = state.steps.renderConfirm;
    if (frozen) {
      if (existing.status === 'done') {
        return {
          archiveId, step: 'renderConfirm', state: state.state, idempotent: true,
          written: [], skipped: [], writtenIds: [], skippedIds: structuredClone(existing.skippedIds ?? []), failures: [],
          receipt: this._stepReceipt('renderConfirm', existing),
        };
      }
      throw new XinyunError('ARCHIVE_SEALED_CONFLICT', '档案已封存/封存中，renderConfirm 不再接受写入', { stage: 'init', archiveId });
    }
    if (STATE_RANK[state.state] < STATE_RANK.RENDERED) {
      throw new XinyunError('STEP_OUT_OF_ORDER', `renderConfirm 需要先完成 render（当前 state=${state.state}）`, { stage: 'init', archiveId });
    }
    const sourceItems = Array.isArray(inputObj.items) ? inputObj.items : rec.renderDraft?.items;
    if (!Array.isArray(sourceItems)) {
      throw new XinyunError('STEP_OUT_OF_ORDER', 'renderConfirm 缺少条目（先 render 或显式传 items）', { stage: 'init', archiveId });
    }
    const items = normalizeRenderItems(sourceItems, { archiveId, errorCode: 'INVALID_INPUT', retryable: false });
    const inputHash = hashCanonical(items.map(({ id, kind, about, text, why, truncated }) => ({ id, kind, about, text, why, ...(truncated ? { truncated } : {}) })));

    if (STATE_RANK[state.state] > STATE_RANK.RENDER_CONFIRMED) {
      if (existing.status === 'done' && existing.inputHash === inputHash) {
        return {
          archiveId, step: 'renderConfirm', state: state.state, idempotent: true,
          written: [], skipped: items.map((item) => ({ itemId: item.id, id: item.id, kind: item.kind, reason: 'already-present' })), failures: [],
          writtenIds: [], skippedIds: structuredClone(existing.skippedIds ?? []),
          receipt: this._stepReceipt('renderConfirm', existing),
        };
      }
      throw new XinyunError('INIT_STATE_CONFLICT', `renderConfirm 输入与已完成步骤不一致（state=${state.state}）`, {
        stage: 'init', archiveId, retryable: false, detail: { expected: existing.inputHash, actual: inputHash },
      });
    }
    if (existing.status === 'done' && existing.inputHash !== inputHash) {
      throw new XinyunError('INIT_STATE_CONFLICT', 'renderConfirm 输入与已完成步骤不一致', {
        stage: 'init', archiveId, retryable: false, detail: { expected: existing.inputHash, actual: inputHash },
      });
    }

    let memoryInfo = this._readMemoryRaw(paths, archiveId);
    let cognitionInfo = this._readCognitionRaw(paths, archiveId);
    const writtenIds = [];
    const skippedIds = [];
    const failures = [];

    for (const item of items) {
      try {
        if (item.kind === 'memory') {
          const result = this._writeMemoryItem(paths, archiveId, memoryInfo, item);
          if (result.skipped) skippedIds.push(item.id);
          else {
            memoryInfo = { data: result.data, ids: new Set([...memoryInfo.ids, item.id]) };
            writtenIds.push(item.id);
          }
        } else {
          const result = this._writeCognitionItem(paths, archiveId, cognitionInfo, item);
          if (result.skipped) skippedIds.push(item.id);
          else {
            cognitionInfo = { data: result.data, ids: new Set([...cognitionInfo.ids, item.id]), slots: result.data.slots };
            writtenIds.push(item.id);
          }
        }
      } catch (error) {
        failures.push({
          itemId: item.id,
          id: item.id,
          kind: item.kind,
          code: error instanceof XinyunError ? error.code : 'write-failed',
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    const at = this._nowSeconds();
    const partial = failures.length > 0;
    state.steps.renderConfirm = {
      status: partial ? 'partial' : 'done',
      inputHash,
      writtenIds,
      skippedIds,
      failures,
      atEpochSeconds: at,
    };
    state.state = partial ? 'RENDER_PARTIAL' : 'RENDER_CONFIRMED';
    state.lastError = partial ? { code: 'RENDER_PARTIAL', message: `${failures.length} 条写入失败`, atEpochSeconds: at } : null;
    this._persistState(paths, state, archiveId);
    const byId = new Map(items.map((item) => [item.id, item]));
    return {
      archiveId, step: 'renderConfirm', state: state.state, idempotent: !partial && writtenIds.length === 0, ok: !partial,
      written: writtenIds.map((id) => ({ itemId: id, id, kind: byId.get(id)?.kind })),
      skipped: skippedIds.map((id) => ({ itemId: id, id, kind: byId.get(id)?.kind, reason: 'already-present' })),
      failures,
      writtenIds: [...writtenIds],
      skippedIds: [...skippedIds],
      receipt: { inputHash, writtenIds: [...writtenIds], skippedIds: [...skippedIds], failures: structuredClone(failures), atEpochSeconds: at },
    };
  }

  _stepArchive({ archiveId, paths, manifest, state, input, rec }) {
    const frozen = this._isFrozen(manifest, state, rec);
    let normalized;
    try {
      normalized = this._normalizeArchiveInput(input, archiveId);
    } catch (error) {
      if (frozen) {
        throw new XinyunError('ARCHIVE_SEALED', '档案已封存/封存中，archive 写入被拒', {
          stage: 'init', archiveId, retryable: false, detail: { path: paths.deadArchivePath, state: state.state },
        });
      }
      throw error;
    }
    const existing = state.steps.archive;
    if (frozen) {
      if (existing.status === 'done' && existing.inputHash === normalized.inputHash) {
        return { archiveId, step: 'archive', state: state.state, idempotent: true, receipt: this._stepReceipt('archive', existing) };
      }
      throw new XinyunError('ARCHIVE_SEALED', '档案已封存/封存中，archive 不允许修改', {
        stage: 'init', archiveId, retryable: false, detail: { path: paths.deadArchivePath, state: state.state },
      });
    }
    if (STATE_RANK[state.state] < STATE_RANK.RENDER_CONFIRMED) {
      throw new XinyunError('STEP_OUT_OF_ORDER', `archive 需要先完成 renderConfirm（当前 state=${state.state}）`, { stage: 'init', archiveId });
    }
    if (existing.status === 'done' && existing.inputHash === normalized.inputHash) {
      return { archiveId, step: 'archive', state: state.state, idempotent: true, receipt: this._stepReceipt('archive', existing) };
    }
    if (!['RENDER_CONFIRMED', 'ARCHIVED', 'COMPILED'].includes(state.state)) {
      throw new XinyunError('INIT_STATE_CONFLICT', `当前状态 ${state.state} 不允许写 archive`, {
        stage: 'init', archiveId, retryable: false, detail: { state: state.state },
      });
    }

    // 全部校验已经完成（normalized），此后才开始任何写；写失败一律抛出、不吞。
    const at = this._nowSeconds();
    const archiveDraftObj = {
      schema: ARCHIVE_DRAFT_SCHEMA,
      archiveId,
      archive: normalized.archive,
      draft: normalized.draft,
      deadArchive: normalized.deadArchive,
      identity: normalized.identity,
      personaBlocks: normalized.personaBlocks,
      world: normalized.world,
      archiveHash: normalized.archiveHash,
      draftHash: normalized.draftHash,
      inputHash: normalized.inputHash,
      atEpochSeconds: at,
    };
    if (normalized.identity !== null) this._writeJson(paths.identityPath, normalized.identity, archiveId);
    if (normalized.personaBlocks !== null) this._writeJson(paths.personaBlocksPath, normalized.personaBlocks, archiveId);
    this._writeJson(paths.draftPath, normalized.draft, archiveId);
    this._writeJson(paths.archiveDraftPath, archiveDraftObj, archiveId);

    state.steps.archive = {
      status: 'done',
      inputHash: normalized.inputHash,
      archiveHash: normalized.archiveHash,
      draftHash: normalized.draftHash,
      atEpochSeconds: at,
    };
    state.steps.compile = defaultSteps().compile;
    state.state = 'ARCHIVED';
    state.lastError = null;
    this._persistState(paths, state, archiveId);
    return {
      archiveId, step: 'archive', state: state.state, idempotent: false,
      receipt: { inputHash: normalized.inputHash, archiveHash: normalized.archiveHash, draftHash: normalized.draftHash, atEpochSeconds: at },
    };
  }

  async _stepCompile({ archiveId, paths, manifest, state, input, rec }) {
    void input;
    const existing = state.steps.compile;
    const frozen = this._isFrozen(manifest, state, rec);
    if (frozen) {
      if (existing.status === 'done') {
        return { archiveId, step: 'compile', state: state.state, idempotent: true, fingerprint: existing.fingerprint, receipt: structuredClone(existing) };
      }
      throw new XinyunError('ARCHIVE_SEALED_CONFLICT', '档案已封存/封存中，compile 无可返回回执', { stage: 'init', archiveId });
    }
    if (STATE_RANK[state.state] < STATE_RANK.ARCHIVED) {
      throw new XinyunError('STEP_OUT_OF_ORDER', `compile 需要先完成 archive（当前 state=${state.state}）`, { stage: 'init', archiveId });
    }
    if (state.state === 'SEALING') {
      if (existing.status === 'done') return { archiveId, step: 'compile', state: state.state, idempotent: true, receipt: structuredClone(existing) };
      throw new XinyunError('INIT_STATE_CONFLICT', '封存进行中不允许 compile', { stage: 'init', archiveId });
    }
    const archiveDraft = rec.archiveDraft;
    if (archiveDraft === null) {
      throw new XinyunError('INIT_STATE_CONFLICT', '缺少 archive-draft，无法 compile', { stage: 'init', archiveId });
    }
    if (state.steps.archive.archiveHash !== archiveDraft.archiveHash) {
      throw new XinyunError('INIT_STATE_CONFLICT', 'archive 回执 hash 与 archive-draft 不一致', {
        stage: 'init', archiveId, retryable: false,
        detail: { stateArchiveHash: state.steps.archive.archiveHash, draftArchiveHash: archiveDraft.archiveHash },
      });
    }
    const compiled = await this._computeCompile(archiveDraft, archiveId);
    if (existing.status === 'done'
      && existing.archiveHash === compiled.archiveHash
      && existing.fingerprint === compiled.fingerprint
      && state.state === 'COMPILED') {
      return { archiveId, step: 'compile', state: state.state, idempotent: true, fingerprint: existing.fingerprint, receipt: structuredClone(existing) };
    }
    const at = existing.atEpochSeconds ?? this._nowSeconds();
    state.steps.compile = {
      status: 'done',
      archiveHash: compiled.archiveHash,
      fingerprint: compiled.fingerprint,
      compileHash: compiled.compileHash,
      harnessVersion: compiled.harnessVersion,
      atEpochSeconds: at,
      outputKeys: compiled.outputKeys,
      outputBytes: compiled.outputBytes,
    };
    state.state = 'COMPILED';
    state.lastError = null;
    this._persistState(paths, state, archiveId);
    return {
      archiveId, step: 'compile', state: state.state, idempotent: false,
      fingerprint: compiled.fingerprint,
      receipt: {
        archiveHash: compiled.archiveHash,
        fingerprint: compiled.fingerprint,
        compileHash: compiled.compileHash,
        harnessVersion: compiled.harnessVersion,
        atEpochSeconds: at,
        outputKeys: compiled.outputKeys,
        outputBytes: compiled.outputBytes,
      },
    };
  }

  _transactionFail(paths, state, archiveId, error, phase) {
    const wrapped = error instanceof XinyunError
      ? error
      : new XinyunError('INIT_WRITE_FAILED', `封存事务失败（${phase}）：${error instanceof Error ? error.message : String(error)}`, {
        stage: 'init', archiveId, retryable: true, cause: error,
      });
    state.lastError = {
      code: wrapped.code,
      message: wrapped.message,
      phase,
      atEpochSeconds: this._nowSeconds(),
    };
    try { this._persistState(paths, state, archiveId); } catch { /* 不掩盖原始错误 */ }
    return wrapped;
  }

  async _runConfirm(archiveId, paths, state, archiveDraft, deadObj, manifest, sealHash, options = {}) {
    const confirmStep = state.steps.confirm;
    const confirmAt = Number.isInteger(confirmStep.startedAtEpochSeconds) && confirmStep.startedAtEpochSeconds > 0
      ? confirmStep.startedAtEpochSeconds
      : this._nowSeconds();
    const txid = typeof confirmStep.txid === 'string' && confirmStep.txid !== '' ? confirmStep.txid : this._newTxid();
    state.state = 'SEALING';
    state.steps.confirm = {
      ...confirmStep,
      status: 'sealing',
      txid,
      sealHash,
      startedAtEpochSeconds: confirmAt,
      files: Array.isArray(confirmStep.files) ? confirmStep.files : [],
      deadArchiveWritten: confirmStep.deadArchiveWritten === true,
      phase: confirmStep.phase ?? 'prepared',
    };
    state.lastError = null;
    try {
      this._persistState(paths, state, archiveId);
    } catch (error) {
      throw this._transactionFail(paths, state, archiveId, error, 'state');
    }

    let snapshot;
    let completionView;
    try {
      const initSnapshot = loadSync('./init-snapshot.js');
      const existingSnapshot = existsSync(paths.snapshotPath) ? this._readJson(paths.snapshotPath, archiveId) : null;
      const completed = initSnapshot.completeSnapshotAtConfirm({
        snapshotPath: paths.snapshotPath,
        rawSnapshot: buildSnapshot(archiveDraft, confirmAt),
        atEpochSeconds: confirmAt,
        world: archiveDraft.world,
        deadArchiveFields: archiveDraft.deadArchive.fields,
        memoryPath: paths.memoryPath,
        profileResult: isRecord(state.steps.profile?.result) ? state.steps.profile.result : null,
        previousSnapshot: existingSnapshot,
        ...(typeof this.dataDir === 'string' ? { dataDir: this.dataDir } : {}),
      });
      snapshot = completed.snapshot;
      completionView = completed.view;
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('INIT_SNAPSHOT_FAILED', `断面初始化补全失败：${error instanceof Error ? error.message : String(error)}`, {
        stage: 'init', archiveId, retryable: true, detail: { path: paths.snapshotPath }, cause: error,
      });
    }
    // 〔H37〕日记保险库：建档确认时由世界种子初始化（vault-init.log）；先于封存出生基线，失败不落半件。
    try {
      const vault = await import('./diary-vault.js');
      vault.ensureVaultInitialized({
        runtimeDir: paths.runtimeDir,
        seed: isRecord(snapshot?.world) ? snapshot.world.seed : '',
        statePath: paths.snapshotPath,
        at: confirmAt,
      });
    } catch (error) {
      if (error instanceof XinyunError) throw error;
      throw new XinyunError('INIT_VAULT_FAILED', `日记保险库初始化失败：${error instanceof Error ? error.message : String(error)}`, {
        stage: 'init', archiveId, retryable: true, detail: { vaultDir: `${paths.runtimeDir}/.vault` }, cause: error,
      });
    }
    const birth = buildBirthBaseline(archiveDraft, confirmAt, snapshot, completionView);
    const derived = [
      { name: 'snapshot', file: paths.snapshotPath, value: snapshot, sha256: hashCanonical(snapshot) },
      { name: 'birthBaseline', file: paths.birthTurnPath, value: birth, sha256: hashCanonical(birth) },
    ];
    const completed = Array.isArray(state.steps.confirm.files) ? [...state.steps.confirm.files] : [];
    const upsertFile = (name, sha256) => {
      const rel = name === 'snapshot' ? 'snapshot.json' : name === 'birthBaseline' ? 'turns/0000.json' : name === 'deadArchive' ? 'dead-archive.json' : null;
      const index = completed.findIndex((entry) => entry?.name === name);
      const record = { name, path: rel, sha256 };
      if (index >= 0) completed[index] = record;
      else completed.push(record);
      state.steps.confirm.files = completed;
    };

    for (const item of derived) {
      const recorded = completed.find((entry) => entry?.name === item.name);
      if (recorded !== undefined && recorded.sha256 === item.sha256 && existsSync(item.file)) {
        try {
          const existingRaw = this._readJson(item.file, archiveId);
          if (hashCanonical(existingRaw) === item.sha256) continue;
        } catch { /* 损坏的派生件下面按已存在处理/覆盖（出生基线不允许覆盖） */ }
      }
      if (existsSync(item.file)) {
        let existingHash = null;
        let readable = false;
        try {
          existingHash = hashCanonical(this._readJson(item.file, archiveId));
          readable = true;
        } catch { readable = false; }
        if (readable && existingHash === item.sha256) {
          upsertFile(item.name, item.sha256);
          state.steps.confirm.phase = item.name;
          try { this._persistState(paths, state, archiveId); } catch (error) { throw this._transactionFail(paths, state, archiveId, error, 'state'); }
          continue;
        }
        if (item.name === 'birthBaseline') {
          const error = new XinyunError('INIT_STATE_CONFLICT', `出生基线已存在且内容不同，拒绝覆盖（${item.file}）`, {
            stage: 'init', archiveId, retryable: false, detail: { path: item.file, expected: item.sha256, actual: existingHash },
          });
          throw this._transactionFail(paths, state, archiveId, error, item.name);
        }
      }
      try {
        this._writeJson(item.file, item.value, archiveId);
      } catch (error) {
        throw this._transactionFail(paths, state, archiveId, error, item.name);
      }
      upsertFile(item.name, item.sha256);
      state.steps.confirm.phase = item.name;
      state.lastError = null;
      try {
        this._persistState(paths, state, archiveId);
      } catch (error) {
        throw this._transactionFail(paths, state, archiveId, error, 'state');
      }
    }

    // 封存点：dead-archive.json 必须最后写；已存在则只校验哈希，绝不重写。
    state.steps.confirm.phase = 'deadArchive';
    if (existsSync(paths.deadArchivePath)) {
      let existingHash;
      try {
        existingHash = hashCanonical(this._readJson(paths.deadArchivePath, archiveId));
      } catch (error) {
        throw this._transactionFail(paths, state, archiveId, error, 'deadArchive');
      }
      if (existingHash !== sealHash) {
        const error = new XinyunError('ARCHIVE_SEALED_CONFLICT', `死档案已存在但封存哈希不一致（${paths.deadArchivePath}）`, {
          stage: 'init', archiveId, retryable: false, detail: { expected: sealHash, actual: existingHash },
        });
        throw this._transactionFail(paths, state, archiveId, error, 'deadArchive');
      }
    } else {
      try {
        this._writeJson(paths.deadArchivePath, deadObj, archiveId);
      } catch (error) {
        throw this._transactionFail(paths, state, archiveId, error, 'deadArchive');
      }
    }
    upsertFile('deadArchive', sealHash);
    state.steps.confirm.deadArchiveWritten = true;
    state.steps.confirm.phase = 'deadArchive';
    state.lastError = null;
    try {
      this._persistState(paths, state, archiveId);
    } catch (error) {
      throw this._transactionFail(paths, state, archiveId, error, 'state');
    }

    // manifest 封存标记（manifest.sealed 是盘上封存事实；最后写，失败时死档案保留、可续跑）
    let sealedManifest;
    try {
      const freshManifest = this.store.readManifest(archiveId, paths.runtimeDir);
      sealedManifest = structuredClone(freshManifest);
      const nextRevision = freshManifest.state.sealed ? freshManifest.state.revision : freshManifest.state.revision + 1;
      sealedManifest.state = {
        ...sealedManifest.state,
        sealed: true,
        sealedAtEpochSeconds: freshManifest.state.sealedAtEpochSeconds ?? confirmAt,
        sealHash: freshManifest.state.sealHash ?? sealHash,
        snapshotTurn: 0,
        revision: nextRevision,
      };
      validateManifest(sealedManifest, {
        archiveId,
        path: paths.manifestPath,
        workspacePath: this.store.workspacePathOf(archiveId),
      });
      this.store.writeManifest(archiveId, sealedManifest, { lock: false, runtimeDir: paths.runtimeDir });
    } catch (error) {
      const wrapped = error instanceof XinyunError && error.code === 'INIT_WRITE_FAILED'
        ? error
        : new XinyunError('INIT_WRITE_FAILED', `封存事务失败（manifest）：${error instanceof Error ? error.message : String(error)}`, {
          stage: 'init', archiveId, retryable: true, detail: { path: paths.manifestPath }, cause: error,
        });
      throw this._transactionFail(paths, state, archiveId, wrapped, 'manifest');
    }

    let indexWarning = null;
    try {
      this.store.updateIndexEntryRevision(archiveId, sealedManifest.state.revision);
    } catch (error) {
      indexWarning = error instanceof Error ? error.message : String(error);
    }

    const receipt = {
      txid,
      sealHash,
      confirmedAtEpochSeconds: confirmAt,
      snapshotTurn: 0,
      files: structuredClone(completed),
      ...(indexWarning === null ? {} : { indexWarning }),
    };
    const previous = state.steps.confirm;
    state.steps.confirm = {
      ...previous,
      status: 'done',
      txid,
      phase: 'sealed',
      sealHash,
      startedAtEpochSeconds: confirmAt,
      completedAtEpochSeconds: this._nowSeconds(),
      deadArchiveWritten: true,
      files: completed,
      receipt,
    };
    state.state = 'SEALED';
    state.lastError = null;
    try {
      this._persistState(paths, state, archiveId);
    } catch (error) {
      throw this._transactionFail(paths, state, archiveId, error, 'state');
    }
    return {
      archiveId,
      step: 'confirm',
      state: 'SEALED',
      alreadyConfirmed: false,
      resumed: options.resumed === true,
      sealHash,
      txid,
      receipt: structuredClone(receipt),
    };
  }

  async _stepConfirm({ archiveId, runtimeDir, paths, manifest, state, input, rec }) {
    const inputObj = isRecord(input) ? input : {};
    const frozen = this._isFrozen(manifest, state, rec);

    if (frozen) {
      if (state.state === 'NEEDS_REPAIR') {
        throw new XinyunError('ARCHIVE_NEEDS_REPAIR', state.lastError?.message ?? '档案需要修复', {
          stage: 'init', archiveId, retryable: false, detail: { lastError: state.lastError },
        });
      }
      const archiveDraft = rec.archiveDraft;
      const deadObjForExpected = archiveDraft === null
        ? null
        : normalizeDeadArchiveInputForRead(archiveDraft.deadArchive, archiveId);
      const expected = state.steps.confirm.sealHash
        ?? (deadObjForExpected === null ? null : hashCanonical(deadObjForExpected))
        ?? manifest.state.sealHash
        ?? rec.dead?.hash
        ?? null;
      let incoming = expected;
      if (inputObj.deadArchive !== undefined && inputObj.deadArchive !== null) {
        incoming = hashCanonical(normalizeDeadArchiveInput(inputObj.deadArchive, archiveId));
      } else if (typeof inputObj.sealHash === 'string' && inputObj.sealHash !== '') {
        incoming = inputObj.sealHash;
      }
      if (expected === null) {
        throw new XinyunError('ARCHIVE_NEEDS_REPAIR', '封存档案缺少 sealHash，无法判定幂等', { stage: 'init', archiveId, retryable: false });
      }
      if (incoming !== expected) {
        throw new XinyunError('ARCHIVE_SEALED_CONFLICT', `已封存档案收到不同封存内容（期望 ${expected}，实际 ${incoming}）`, {
          stage: 'init', archiveId, retryable: false, detail: { expected, actual: incoming },
        });
      }
      if (manifest.state.sealed && state.state === 'SEALED') {
        const storedReceipt = state.steps.confirm.receipt;
        return {
          archiveId, step: 'confirm', state: 'SEALED', alreadyConfirmed: true, resumed: false,
          sealHash: expected,
          receipt: storedReceipt ? structuredClone(storedReceipt) : {
            txid: state.steps.confirm.txid ?? null,
            sealHash: expected,
            confirmedAtEpochSeconds: state.steps.confirm.startedAtEpochSeconds ?? manifest.state.sealedAtEpochSeconds ?? null,
            snapshotTurn: manifest.state.snapshotTurn ?? 0,
            files: structuredClone(state.steps.confirm.files ?? []),
          },
        };
      }
      if (archiveDraft === null) {
        throw new XinyunError('ARCHIVE_NEEDS_REPAIR', '封存进行中但缺少 archive-draft，无法续跑', { stage: 'init', archiveId, retryable: false });
      }
      const deadObj = normalizeDeadArchiveInputForRead(archiveDraft.deadArchive, archiveId);
      const computedSeal = hashCanonical(deadObj);
      if (computedSeal !== expected) {
        throw new XinyunError('ARCHIVE_SEALED_CONFLICT', '封存进行中但 archive-draft 与已记录封存哈希不一致', {
          stage: 'init', archiveId, retryable: false, detail: { expected, actual: computedSeal },
        });
      }
      if (!['SEALING', 'SEALED'].includes(state.state)) {
        state.state = 'SEALING';
      }
      state.steps.confirm = {
        ...state.steps.confirm,
        status: 'sealing',
        sealHash: expected,
        txid: state.steps.confirm.txid ?? this._newTxid(),
        startedAtEpochSeconds: state.steps.confirm.startedAtEpochSeconds
          ?? (Number.isInteger(inputObj.atEpochSeconds) && inputObj.atEpochSeconds > 0 ? inputObj.atEpochSeconds : this._nowSeconds()),
        deadArchiveWritten: rec.dead !== null,
      };
      return await this._runConfirm(archiveId, paths, state, archiveDraft, deadObj, manifest, expected, { resumed: true });
    }

    if (state.state !== 'COMPILED') {
      throw new XinyunError('STEP_OUT_OF_ORDER', `confirm 需要先完成 compile（当前 state=${state.state}）`, { stage: 'init', archiveId });
    }
    const archiveDraft = rec.archiveDraft;
    if (archiveDraft === null) {
      throw new XinyunError('STEP_OUT_OF_ORDER', 'confirm 缺少 archive-draft，请先完成 archive/compile', { stage: 'init', archiveId });
    }
    const compileStep = state.steps.compile;
    if (compileStep.status !== 'done'
      || compileStep.archiveHash !== archiveDraft.archiveHash
      || state.steps.archive.archiveHash !== archiveDraft.archiveHash) {
      throw new XinyunError('INIT_STATE_CONFLICT', 'compile 回执与当前档案不一致（archive 已变化，需重新 compile）', {
        stage: 'init', archiveId, retryable: false,
        detail: {
          compileArchiveHash: compileStep.archiveHash,
          stateArchiveHash: state.steps.archive.archiveHash,
          draftArchiveHash: archiveDraft.archiveHash,
        },
      });
    }
    const deadObj = normalizeDeadArchiveInputForRead(archiveDraft.deadArchive, archiveId);
    const sealHash = hashCanonical(deadObj);
    if (inputObj.deadArchive !== undefined && inputObj.deadArchive !== null) {
      const actual = hashCanonical(normalizeDeadArchiveInput(inputObj.deadArchive, archiveId));
      if (actual !== sealHash) {
        throw new XinyunError('INIT_STATE_CONFLICT', 'confirm 传入的 deadArchive 与已归档草稿不一致；请先重走 archive/compile', {
          stage: 'init', archiveId, retryable: false, detail: { expected: sealHash, actual },
        });
      }
    }
    if (typeof inputObj.sealHash === 'string' && inputObj.sealHash !== '' && inputObj.sealHash !== sealHash) {
      throw new XinyunError('INIT_STATE_CONFLICT', 'confirm 传入的 sealHash 与当前封存内容不一致', {
        stage: 'init', archiveId, retryable: false, detail: { expected: sealHash, actual: inputObj.sealHash },
      });
    }
    const confirmAt = Number.isInteger(inputObj.atEpochSeconds) && inputObj.atEpochSeconds > 0 ? inputObj.atEpochSeconds : this._nowSeconds();
    const txid = typeof inputObj.txid === 'string' && inputObj.txid !== '' ? inputObj.txid : this._newTxid();
    state.state = 'SEALING';
    state.steps.confirm = {
      status: 'sealing',
      txid,
      phase: 'prepared',
      sealHash,
      startedAtEpochSeconds: confirmAt,
      completedAtEpochSeconds: null,
      deadArchiveWritten: false,
      files: [],
      receipt: null,
    };
    state.lastError = null;
    void runtimeDir;
    return await this._runConfirm(archiveId, paths, state, archiveDraft, deadObj, manifest, sealHash, { resumed: false });
  }

  async resume(archiveId, ctx = {}) {
    const owner = { ownerSessionId: ctx.ownerSessionId ?? this.ownerSessionId, txid: ctx.txid ?? this._newTxid() };
    return this.store.withArchiveLock(archiveId, owner, async () => {
      const { runtimeDir, paths, manifest } = this._prepare(archiveId);
      const rec = await this._reconcile(archiveId, paths, manifest, { recomputeCompile: true });
      const state = rec.state;
      if (rec.changed) this._persistState(paths, state, archiveId);
      if (state.state === 'NEEDS_REPAIR') {
        return this._view(archiveId, state, manifest, rec, { ready: false });
      }
      if (state.state === 'SEALING') {
        if (rec.archiveDraft === null) {
          state.state = 'NEEDS_REPAIR';
          state.lastError = { code: 'ARCHIVE_NEEDS_REPAIR', message: 'SEALING 但缺少 archive-draft，无法续跑', atEpochSeconds: this._nowSeconds() };
          this._persistState(paths, state, archiveId);
          return this._view(archiveId, state, manifest, rec, { ready: false });
        }
        const deadObj = normalizeDeadArchiveInputForRead(rec.archiveDraft.deadArchive, archiveId);
        const sealHash = state.steps.confirm.sealHash ?? hashCanonical(deadObj);
        if (sealHash !== hashCanonical(deadObj)) {
          state.state = 'NEEDS_REPAIR';
          state.lastError = { code: 'ARCHIVE_SEALED_CONFLICT', message: 'SEALING 记录的封存哈希与 archive-draft 不一致', atEpochSeconds: this._nowSeconds() };
          this._persistState(paths, state, archiveId);
          return this._view(archiveId, state, manifest, rec, { ready: false });
        }
        if (rec.dead !== null && rec.dead.hash !== sealHash) {
          state.state = 'NEEDS_REPAIR';
          state.lastError = { code: 'ARCHIVE_SEALED_CONFLICT', message: 'SEALING 续跑发现死档案哈希不一致', atEpochSeconds: this._nowSeconds() };
          this._persistState(paths, state, archiveId);
          return this._view(archiveId, state, manifest, rec, { ready: false });
        }
        const result = await this._runConfirm(archiveId, paths, state, rec.archiveDraft, deadObj, manifest, sealHash, { resumed: true });
        void runtimeDir;
        const freshManifest = this.store.readManifest(archiveId, paths.runtimeDir);
        return this._view(archiveId, state, freshManifest, rec, { ready: true, resumed: true, receipt: result.receipt });
      }
      return this._view(archiveId, state, manifest, rec);
    });
  }

  async inspect(archiveId) {
    const runtimeDir = this._runtimeDir(archiveId);
    const paths = xinyunPaths(runtimeDir);
    const manifest = this.store.readManifest(archiveId, runtimeDir);
    const stateRaw = this._readStateRaw(paths, archiveId);
    const state = stateRaw ?? newInitState(archiveId);
    const deadArchiveExists = existsSync(paths.deadArchivePath);
    return this._view(archiveId, state, manifest, null, {
      deadArchiveExists,
      ready: state.state === 'SEALED' && manifest.state.sealed === true && deadArchiveExists,
    });
  }

  async restart(archiveId, ctx = {}) {
    const owner = { ownerSessionId: ctx.ownerSessionId ?? this.ownerSessionId, txid: ctx.txid ?? this._newTxid() };
    return this.store.withArchiveLock(archiveId, owner, async () => {
      const { paths, manifest } = this._prepare(archiveId);
      const stateRaw = this._readStateRaw(paths, archiveId);
      const deadExists = existsSync(paths.deadArchivePath);
      const frozen = manifest.state.sealed === true
        || deadExists
        || stateRaw?.state === 'SEALED'
        || stateRaw?.state === 'SEALING';
      if (frozen) {
        throw new XinyunError('frozen-cannot-restart', `已确认或正在封存（archiveId=${archiveId}）⇒ 重来被拒：档案与状态一字未动`, {
          stage: 'init', archiveId, retryable: false,
          detail: { state: stateRaw?.state ?? null, sealed: manifest.state.sealed, deadArchiveExists: deadExists },
        });
      }
      const discarded = [];
      for (const file of [paths.draftPath, paths.renderDraftPath, paths.archiveDraftPath]) {
        if (!existsSync(file)) continue;
        try {
          this.io.rmSync(file, { force: true });
          discarded.push(relative(paths.runtimeDir, file));
        } catch (error) {
          throw new XinyunError('INIT_WRITE_FAILED', `restart 删除草稿失败（${file}）：${error instanceof Error ? error.message : String(error)}`, {
            stage: 'init', archiveId, retryable: true, detail: { path: file }, cause: error,
          });
        }
      }
      const fresh = newInitState(archiveId, stateRaw?.revision ?? 0);
      this._persistState(paths, fresh, archiveId);
      return { archiveId, restarted: true, state: 'NEW', code: 'restarted', discarded };
    });
  }
}

function normalizeDeadArchiveInputForRead(raw, archiveId) {
  if (!isRecord(raw) || typeof raw.persona !== 'string' || !isRecord(raw.fields)) {
    throw new XinyunError('FILE_CORRUPT', 'archive-draft.deadArchive 形状不对', {
      stage: 'init', archiveId, detail: { field: 'archive-draft.deadArchive' },
    });
  }
  if (raw.schema !== undefined && raw.schema !== DEAD_ARCHIVE_SCHEMA) {
    throw new XinyunError('UNSUPPORTED_SCHEMA_VERSION', `archive-draft.deadArchive.schema=${String(raw.schema)} ≠ ${DEAD_ARCHIVE_SCHEMA}`, {
      stage: 'init', archiveId, detail: { schema: raw.schema },
    });
  }
  return { schema: DEAD_ARCHIVE_SCHEMA, persona: raw.persona, fields: structuredClone(raw.fields) };
}

export { normalizeDeadArchiveInput };
