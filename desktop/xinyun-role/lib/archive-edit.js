/**
 * lib/archive-edit.js —— M3-UI1b：已封存档案的编辑草稿与字段归一化（纯逻辑，不直接写盘）
 *
 * 目标（用户口径）：设置里必须能编辑已封存档案；不追求原版 UI 照搬，逻辑闭环即可；
 * 不新建会话/workspace、不改绑定、不重置历史，不写全局设置。
 *
 * 数据流（复用 InitMachine 的 archive 步骤语义）：
 *  - beginEdit 从盘上封存产物回填 editable = { archive, draft, deadArchive, identity, personaBlocks, world }；
 *  - stepEdit/commitEdit 接受局部 patch（字段归一化/校验），累积在独立 edit-draft；
 *  - commitEdit 重新走 InitMachine._normalizeArchiveInput + compile 语义，生成新的档案产物。
 *
 * 支持编辑的字段（下一轮提示词层读取的档案产物）：
 *  - identity.fields（→ identity.json；提示词稳定身份块）
 *  - personaBlocks.blocks（→ persona-blocks.json；提示词性格与规矩块）
 *  - deadArchive（persona 散文 + fields 六项 → dead-archive.json；提示词性格段与对方档案）
 *  - draft.prose / draft.archive（→ draft.json；提示词当前身份/来历与对方档案）
 *  - archive.blocks（→ archive-draft.json；重新机械校验/编译，写回档案产物）
 *
 * 明确不支持（失败可见，不假装生效）：
 *  - world：snapshot.world 属封存运行数据并原样保留，提示词读 snapshot.world；不改 snapshot 就无法生效。
 *  - profile/axes/classId/preset：封存初始化参数（state-advance 读 snapshot.initParams.personaAxes），不改 snapshot。
 *  - 初始记忆/认知（render/renderConfirm/renderItems）：memory.json/cognition.json 属运行数据必须保留；
 *    现有 renderConfirm 只补缺失条目、不重写已存在条目。
 *  - snapshot / memory / cognition / turns / chat-log / turn-commit / session-binding /
 *    workspaceId / primarySessionId / 状态情绪：一律原样保留，编辑不得触碰。
 */

import { XinyunError } from './errors.js';
import { normalizeDeadArchiveInput, DEAD_ARCHIVE_SCHEMA } from './init-machine.js';
import { hashCanonical } from './archive-store.js';
import { loadSync } from './lazy-load.js';

export const EDIT_DRAFT_SCHEMA = 'xinyun-archive-edit-draft/v1';

export const SUPPORTED_EDIT_FIELDS = Object.freeze([
  'identity.fields',
  'personaBlocks.blocks',
  'deadArchive.persona',
  'deadArchive.fields',
  'draft.prose',
  'draft.archive',
  'archive.blocks',
]);

export const UNSUPPORTED_EDIT_FIELDS = Object.freeze([
  Object.freeze({
    field: 'world',
    reason: 'snapshot.world 属封存运行数据并原样保留（提示词读 snapshot.world）；不改 snapshot 则编辑 world 无法生效',
  }),
  Object.freeze({
    field: 'profile/axes/classId/preset',
    reason: '建档画像/classId/preset 属封存初始化参数（状态推进读 snapshot.initParams），不改写 snapshot 且提示词层不读 profile',
  }),
  Object.freeze({
    field: 'render/renderItems/initialMemory/initialCognition',
    reason: '初始记忆/认知已写入 memory.json/cognition.json（运行数据必须保留）；现有 renderConfirm 只补缺失条目、不重写既有条目',
  }),
  Object.freeze({
    field: 'snapshot/memory/cognition/turns/chat-log/turn-commit/session-binding/workspaceId/primarySessionId',
    reason: '会话、历史、记忆、状态情绪与 1:1 绑定必须完整保留；编辑不新建会话/workspace、不改绑定、不重置历史',
  }),
]);

export const UNSUPPORTED_TOP_LEVEL_KEYS = Object.freeze([
  'world', 'profile', 'axes', 'classId', 'classBits', 'preset', 'render', 'renderItems',
  'initialMemory', 'initialCognition', 'items', 'memory', 'cognition', 'snapshot', 'turns',
  'chatLog', 'turnCommit', 'binding', 'sessionBinding', 'workspaceId', 'primarySessionId',
  'pendingSessionId', 'sessionId', 'session', 'workspace', 'state', 'emotion', 'onboarding',
]);

const METADATA_KEYS = new Set(['editId', 'draftRevision', 'baseRevision', 'expectedDraftRevision']);
const EDIT_KEYS = new Set(['identity', 'personaBlocks', 'deadArchive', 'draft', 'archive', 'blocks', 'prose']);

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyText = (value) => typeof value === 'string' && value.trim() !== '';

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function unsupportedError(archiveId, fields, extra = {}) {
  const list = [...new Set(fields)];
  return new XinyunError('EDIT_FIELD_UNSUPPORTED', `档案编辑不支持字段：${list.join('、')}（已保留原运行数据/绑定，未写盘）`, {
    stage: 'archive-admin', archiveId, retryable: false,
    detail: {
      unsupportedFields: list,
      supportedFields: [...SUPPORTED_EDIT_FIELDS],
      ...extra,
    },
    fix: `可编辑字段：${SUPPORTED_EDIT_FIELDS.join('、')}；不支持字段已如实拒绝`,
  });
}

/** 从 archive-draft / draft / dead-archive 等封存产物构造可编辑快照。 */
export function buildEditableSnapshot({ deadArchive, draft, archiveDraft, identity, personaBlocks }) {
  const ad = isRecord(archiveDraft) ? archiveDraft : {};
  const dead = deadArchive ?? (draft && isRecord(draft.deadArchive) ? draft.deadArchive : null);
  const draftFile = isRecord(draft)
    ? structuredClone(draft)
    : (isRecord(ad.draft) ? structuredClone(ad.draft) : null);
  const identityValue = identity ?? ad.identity ?? null;
  const personaValue = personaBlocks ?? ad.personaBlocks ?? null;
  return {
    archive: isRecord(ad.archive) ? structuredClone(ad.archive) : null,
    draft: draftFile,
    deadArchive: dead === null || dead === undefined ? null : structuredClone(dead),
    identity: identityValue === null || identityValue === undefined ? null : structuredClone(identityValue),
    personaBlocks: personaValue === null || personaValue === undefined ? null : structuredClone(personaValue),
    world: ad.world === null || ad.world === undefined ? null : structuredClone(ad.world),
  };
}

function normalizeIdentityValue(raw, archiveId) {
  if (!isRecord(raw) || !isRecord(raw.fields)) {
    throw new XinyunError('ARCHIVE_INVALID', 'identity 需要对象且 fields 是对象', {
      stage: 'archive-admin', archiveId, retryable: false, detail: { field: 'identity' },
    });
  }
  return {
    schema: 'stable-identity/v1',
    source: isNonEmptyText(raw.source) ? raw.source : 'edit/identity',
    fields: structuredClone(raw.fields),
  };
}

function normalizePersonaBlocksValue(raw, archiveId) {
  if (!isRecord(raw) || !isRecord(raw.blocks)) {
    throw new XinyunError('ARCHIVE_INVALID', 'personaBlocks 需要对象且 blocks 是对象', {
      stage: 'archive-admin', archiveId, retryable: false, detail: { field: 'personaBlocks' },
    });
  }
  return { schema: 'persona-blocks/v1', blocks: structuredClone(raw.blocks) };
}

function replaceLineValue(text, key, value) {
  if (typeof text !== 'string') return text;
  const lines = text.split(/\r?\n/u);
  const prefix = `${key}：`;
  let found = false;
  const out = [];
  for (const line of lines) {
    if (line.startsWith(prefix)) {
      found = true;
      if (value !== '') out.push(`${prefix}${value}`);
    } else if (line !== '' || out.length > 0) {
      out.push(line);
    }
  }
  if (!found && value !== '') out.unshift(`${prefix}${value}`);
  return out.join('\n').trim();
}

/** deadArchive 字段变更时同步 archive.blocks 里对应的展示行（避免死档案与档案正文两套真源）。 */
function syncArchiveBlocksMirrors(archive, oldFields, newFields) {
  if (!isRecord(archive) || !isRecord(archive.blocks)) return;
  const blocks = archive.blocks;
  const oldName = typeof oldFields.name === 'string' ? oldFields.name.trim() : '';
  const newName = typeof newFields.name === 'string' ? newFields.name.trim() : '';
  if (oldName !== newName && typeof blocks.identity === 'string') {
    const next = replaceLineValue(blocks.identity, '名字', newName);
    if (next !== '') blocks.identity = next;
  }
  const oldUser = typeof oldFields.user_name === 'string' ? oldFields.user_name.trim() : '';
  const newUser = typeof newFields.user_name === 'string' ? newFields.user_name.trim() : '';
  if (oldUser !== newUser && typeof blocks.user === 'string') {
    const next = replaceLineValue(blocks.user, '名字', newUser);
    if (next === '') delete blocks.user;
    else blocks.user = next;
  }
}

function syncDraftMirrors(draft, deadArchive) {
  if (!isRecord(draft)) return draft;
  const next = structuredClone(draft);
  if (isRecord(deadArchive) && isRecord(deadArchive.fields)) {
    const fields = deadArchive.fields;
    const mirror = {};
    for (const key of ['name', 'self_claim', 'birthday', 'user_name', 'user_gender', 'user_birth_month']) {
      if (fields[key] !== undefined) mirror[key] = fields[key];
    }
    next.archive = isRecord(next.archive) ? { ...next.archive, ...mirror } : { ...mirror };
    if (next.deadArchive !== undefined) next.deadArchive = structuredClone(deadArchive);
  }
  return next;
}

function extractPatchMetadata(patch) {
  const meta = {};
  const fields = {};
  for (const [key, value] of Object.entries(patch)) {
    if (METADATA_KEYS.has(key)) meta[key] = value;
    else fields[key] = value;
  }
  return { meta, fields };
}

/**
 * 对当前 editable 应用局部 patch（不写盘）。返回新的 editable 与元信息；不合法/不支持抛可见错误。
 * patch 支持：
 *  - identity: { fields?, source? } 或直接字段映射；fields 浅合并
 *  - personaBlocks: { blocks? } 或直接区块映射；blocks 浅合并
 *  - deadArchive: { persona?, fields? } 或直接六项表单（平铺）；fields 浅合并
 *  - draft: { prose?, archive? }（archive 浅合并）
 *  - archive: { blocks? } 或 { ... }（blocks 浅合并；整份通过 validateArchive）
 *  - blocks / prose 顶层便捷别名（分别并入 archive.blocks / draft.prose）
 */
export function applyEditPatch(current, rawPatch, archiveId) {
  if (!isRecord(rawPatch)) {
    throw new XinyunError('INVALID_INPUT', '编辑 patch 必须是对象', { stage: 'archive-admin', archiveId, retryable: false });
  }
  const { meta, fields: patch } = extractPatchMetadata(rawPatch);
  if (Object.keys(patch).length === 0) {
    return { editable: structuredClone(current), meta, changed: false, appliedFields: [] };
  }

  const unsupported = [];
  if (patch.world !== undefined) {
    const currentWorld = current.world === null || current.world === undefined ? {} : current.world;
    if (hashCanonical(patch.world) !== hashCanonical(currentWorld)) unsupported.push('world');
  }
  if (patch.profile !== undefined || patch.axes !== undefined) unsupported.push('axes/profile');
  if (patch.renderItems !== undefined || patch.initialMemory !== undefined || patch.initialCognition !== undefined || patch.render !== undefined) {
    unsupported.push('render/initialMemory');
  }
  for (const key of Object.keys(patch)) {
    if (key === 'world' || EDIT_KEYS.has(key)) continue;
    if (UNSUPPORTED_TOP_LEVEL_KEYS.includes(key)) unsupported.push(key);
    else unsupported.push(key);
  }
  if (unsupported.length > 0) throw unsupportedError(archiveId, unsupported, { unsupported: UNSUPPORTED_EDIT_FIELDS });

  const next = structuredClone(current);
  const appliedFields = [];
  let deadChanged = false;

  // ── deadArchive ─────────────────────────────────────────────────────────────
  if (patch.deadArchive !== undefined) {
    if (!isRecord(patch.deadArchive)) {
      throw new XinyunError('INVALID_INPUT', 'deadArchive patch 必须是对象', { stage: 'archive-admin', archiveId, retryable: false });
    }
    const curDead = isRecord(next.deadArchive) ? next.deadArchive : null;
    const curFields = curDead !== null && isRecord(curDead.fields) ? curDead.fields : {};
    const inp = patch.deadArchive;
    let merged;
    if (Object.prototype.hasOwnProperty.call(inp, 'fields') || Object.prototype.hasOwnProperty.call(inp, 'persona') || Object.prototype.hasOwnProperty.call(inp, 'schema')) {
      const fieldsPatch = inp.fields === undefined ? {} : inp.fields;
      if (!isRecord(fieldsPatch)) {
        throw new XinyunError('ARCHIVE_INVALID', 'deadArchive.fields 必须是对象', {
          stage: 'archive-admin', archiveId, retryable: false, detail: { field: 'deadArchive.fields' },
        });
      }
      merged = {
        schema: DEAD_ARCHIVE_SCHEMA,
        persona: inp.persona !== undefined ? inp.persona : (curDead !== null && typeof curDead.persona === 'string' ? curDead.persona : ''),
        fields: { ...curFields, ...fieldsPatch },
      };
      if (merged.persona === '') {
        // 只有 fields 且没有既有 persona：按原六步平铺表单口径生成 persona 文本。
        const flat = merged.fields;
        merged = { schema: DEAD_ARCHIVE_SCHEMA, ...flat, persona: Object.entries(flat).filter(([, v]) => typeof v === 'string' && v.trim() !== '').map(([k, v]) => `${k}：${v}`).join('\n') };
      }
    } else {
      // 平铺 6 项表单：沿用原 normalizeDeadArchiveInput 的表单分支（自动生成 persona）。
      merged = { ...curFields, ...inp };
      if (merged.persona === undefined) delete merged.persona;
    }
    const normalizedDead = normalizeDeadArchiveInput(merged, archiveId);
    next.deadArchive = normalizedDead;
    deadChanged = true;
    appliedFields.push('deadArchive');
    if (isRecord(next.archive) && isRecord(next.archive.blocks)) {
      syncArchiveBlocksMirrors(next.archive, curFields, normalizedDead.fields);
    }
  }

  // ── draft ───────────────────────────────────────────────────────────────────
  if (patch.prose !== undefined) {
    if (typeof patch.prose !== 'string') {
      throw new XinyunError('INVALID_INPUT', 'prose 必须是字符串', { stage: 'archive-admin', archiveId, retryable: false });
    }
    next.draft = isRecord(next.draft) ? { ...next.draft, prose: patch.prose } : { prose: patch.prose };
    appliedFields.push('draft.prose');
  }
  if (patch.draft !== undefined) {
    if (!isRecord(patch.draft)) {
      throw new XinyunError('INVALID_INPUT', 'draft patch 必须是对象', { stage: 'archive-admin', archiveId, retryable: false });
    }
    const draftPatch = patch.draft;
    const badDraftKeys = [];
    for (const [key, value] of Object.entries(draftPatch)) {
      if (key === 'prose') {
        if (typeof value !== 'string') {
          throw new XinyunError('ARCHIVE_INVALID', 'draft.prose 必须是字符串', { stage: 'archive-admin', archiveId, retryable: false });
        }
      } else if (key === 'archive') {
        if (!isRecord(value)) {
          throw new XinyunError('ARCHIVE_INVALID', 'draft.archive 必须是对象', { stage: 'archive-admin', archiveId, retryable: false });
        }
      } else if (key === 'schema') {
        continue;
      } else if (key === 'classId' || key === 'preset') {
        const currentDraft = isRecord(next.draft) ? next.draft : {};
        if (hashCanonical(value) !== hashCanonical(currentDraft[key])) badDraftKeys.push(`draft.${key}`);
      } else if (key === 'deadArchive') {
        if (!isRecord(value)) {
          throw new XinyunError('ARCHIVE_INVALID', 'draft.deadArchive 必须是对象', { stage: 'archive-admin', archiveId, retryable: false });
        }
        // 允许通过 draft.deadArchive 编辑死档案（等价 deadArchive patch）
        const mergedDead = normalizeDeadArchiveInput({ ...(isRecord(next.deadArchive) ? next.deadArchive : {}), ...value }, archiveId);
        next.deadArchive = mergedDead;
        deadChanged = true;
      } else {
        badDraftKeys.push(`draft.${key}`);
      }
    }
    if (badDraftKeys.length > 0) throw unsupportedError(archiveId, badDraftKeys, { unsupported: UNSUPPORTED_EDIT_FIELDS });
    const baseDraft = isRecord(next.draft) ? structuredClone(next.draft) : {};
    if (typeof draftPatch.prose === 'string') baseDraft.prose = draftPatch.prose;
    if (isRecord(draftPatch.archive)) {
      baseDraft.archive = isRecord(baseDraft.archive) ? { ...baseDraft.archive, ...structuredClone(draftPatch.archive) } : structuredClone(draftPatch.archive);
    }
    next.draft = baseDraft;
    appliedFields.push('draft');
  }

  // ── archive.blocks ──────────────────────────────────────────────────────────
  if (patch.blocks !== undefined || patch.archive !== undefined) {
    const incoming = patch.archive !== undefined ? patch.archive : { blocks: patch.blocks };
    if (!isRecord(incoming)) {
      throw new XinyunError('ARCHIVE_INVALID', 'archive patch 必须是对象', { stage: 'archive-admin', archiveId, retryable: false });
    }
    const curArchive = isRecord(next.archive) ? structuredClone(next.archive) : { blocks: {} };
    const curBlocks = isRecord(curArchive.blocks) ? curArchive.blocks : {};
    const incomingBlocks = incoming.blocks !== undefined ? incoming.blocks : {};
    if (!isRecord(incomingBlocks)) {
      throw new XinyunError('ARCHIVE_INVALID', 'archive.blocks 必须是对象', {
        stage: 'archive-admin', archiveId, retryable: false, detail: { field: 'archive.blocks' },
      });
    }
    const mergedArchive = { ...curArchive, ...structuredClone(incoming), blocks: { ...curBlocks, ...structuredClone(incomingBlocks) } };
    const { validateArchive } = loadSync('../../../app/dist/core/compile/chain.js');
    const check = validateArchive(mergedArchive);
    if (check.status !== 'pass') {
      throw new XinyunError('ARCHIVE_INVALID', `档案机械校验未通过：${check.findings.join('；')}`, {
        stage: 'archive-admin', archiveId, retryable: false, detail: { findings: check.findings },
      });
    }
    next.archive = mergedArchive;
    appliedFields.push('archive');
  }

  // deadArchive 修改后同步 draft 镜像（draft.archive 平铺表单 / draft.deadArchive）；
  // 这样提示词读侧（draft.archive → deadArchive.fields 兜底）能一致看到新值。
  if (deadChanged && isRecord(next.draft)) {
    next.draft = syncDraftMirrors(next.draft, next.deadArchive);
    if (!appliedFields.includes('draft')) appliedFields.push('draft.mirror');
  }

  // ── identity ────────────────────────────────────────────────────────────────
  if (patch.identity !== undefined) {
    if (!isRecord(patch.identity)) {
      throw new XinyunError('ARCHIVE_INVALID', 'identity patch 必须是对象', { stage: 'archive-admin', archiveId, retryable: false });
    }
    const curIdentity = isRecord(next.identity) ? next.identity : { schema: 'stable-identity/v1', source: 'edit/identity', fields: {} };
    const inp = patch.identity;
    const hasFields = Object.prototype.hasOwnProperty.call(inp, 'fields');
    let fieldsPatch;
    if (hasFields) {
      if (!isRecord(inp.fields)) {
        throw new XinyunError('ARCHIVE_INVALID', 'identity.fields 必须是对象', { stage: 'archive-admin', archiveId, retryable: false });
      }
      fieldsPatch = inp.fields;
    } else {
      fieldsPatch = { ...inp };
      delete fieldsPatch.schema;
      delete fieldsPatch.source;
    }
    next.identity = normalizeIdentityValue({
      schema: curIdentity.schema,
      source: isNonEmptyText(inp.source) ? inp.source : curIdentity.source,
      fields: { ...(isRecord(curIdentity.fields) ? curIdentity.fields : {}), ...structuredClone(fieldsPatch) },
    }, archiveId);
    appliedFields.push('identity');
  }

  // ── personaBlocks ───────────────────────────────────────────────────────────
  if (patch.personaBlocks !== undefined) {
    if (!isRecord(patch.personaBlocks)) {
      throw new XinyunError('ARCHIVE_INVALID', 'personaBlocks patch 必须是对象', { stage: 'archive-admin', archiveId, retryable: false });
    }
    const curPersona = isRecord(next.personaBlocks) ? next.personaBlocks : { schema: 'persona-blocks/v1', blocks: {} };
    const inp = patch.personaBlocks;
    const hasBlocks = Object.prototype.hasOwnProperty.call(inp, 'blocks');
    let blocksPatch;
    if (hasBlocks) {
      if (!isRecord(inp.blocks)) {
        throw new XinyunError('ARCHIVE_INVALID', 'personaBlocks.blocks 必须是对象', { stage: 'archive-admin', archiveId, retryable: false });
      }
      blocksPatch = inp.blocks;
    } else {
      blocksPatch = { ...inp };
      delete blocksPatch.schema;
    }
    next.personaBlocks = normalizePersonaBlocksValue({
      schema: curPersona.schema,
      blocks: { ...(isRecord(curPersona.blocks) ? curPersona.blocks : {}), ...structuredClone(blocksPatch) },
    }, archiveId);
    appliedFields.push('personaBlocks');
  }

  return {
    editable: next,
    meta,
    changed: appliedFields.length > 0,
    appliedFields: [...new Set(appliedFields)],
  };
}

/** 校验并归一化 edit-draft 文件形状。 */
export function validateEditDraft(raw, archiveId) {
  if (!isRecord(raw) || raw.schema !== EDIT_DRAFT_SCHEMA) {
    throw new XinyunError('FILE_CORRUPT', `edit-draft 形状不对或 schema 不支持（期望 ${EDIT_DRAFT_SCHEMA}）`, {
      stage: 'archive-admin', archiveId, retryable: false, detail: { schema: isRecord(raw) ? raw.schema ?? null : null },
    });
  }
  if (raw.archiveId !== archiveId) {
    throw new XinyunError('FILE_CORRUPT', `edit-draft.archiveId=${String(raw.archiveId)} ≠ 档案 ${archiveId}`, {
      stage: 'archive-admin', archiveId, retryable: false,
    });
  }
  if (!isNonEmptyText(raw.editId) || !isRecord(raw.editable)) {
    throw new XinyunError('FILE_CORRUPT', 'edit-draft 缺 editId/editable', { stage: 'archive-admin', archiveId, retryable: false });
  }
  if (raw.status !== 'open' && raw.status !== 'committed') {
    throw new XinyunError('FILE_CORRUPT', `edit-draft.status 非法：${String(raw.status)}`, { stage: 'archive-admin', archiveId, retryable: false });
  }
  if (!Number.isInteger(raw.baseRevision) || raw.baseRevision < 0) {
    throw new XinyunError('FILE_CORRUPT', 'edit-draft.baseRevision 必须是非负整数', { stage: 'archive-admin', archiveId, retryable: false });
  }
  return raw;
}

/** 构造写入 edit-draft.json 的新草稿对象。 */
export function makeEditDraft({ archiveId, editId, baseRevision, baseSealHash, editable, nowSeconds, nowIso }) {
  return {
    schema: EDIT_DRAFT_SCHEMA,
    archiveId,
    editId,
    status: 'open',
    baseRevision,
    baseSealHash: baseSealHash ?? null,
    draftRevision: 1,
    createdAtEpochSeconds: nowSeconds,
    updatedAt: nowIso,
    editable: structuredClone(editable),
    receipt: null,
  };
}

/** 构造 commit 回执（写入 committed draft 的 receipt，供幂等重放）。 */
export function makeEditReceipt(fields) {
  return {
    editId: fields.editId,
    baseRevision: fields.baseRevision,
    revision: fields.revision,
    archiveHash: fields.archiveHash,
    draftHash: fields.draftHash,
    inputHash: fields.inputHash,
    sealHash: fields.sealHash,
    fingerprint: fields.fingerprint,
    patchHash: fields.patchHash ?? null,
    committedAtEpochSeconds: fields.committedAtEpochSeconds,
    committedAt: fields.committedAt,
    changedFiles: [...fields.changedFiles],
  };
}

export function editDraftSummary(draft) {
  if (draft === null || draft === undefined) return null;
  return {
    editId: draft.editId,
    status: draft.status,
    baseRevision: draft.baseRevision,
    baseSealHash: draft.baseSealHash ?? null,
    draftRevision: draft.draftRevision,
    createdAtEpochSeconds: draft.createdAtEpochSeconds ?? null,
    updatedAt: draft.updatedAt ?? null,
    receipt: draft.receipt ? structuredClone(draft.receipt) : null,
  };
}

export { errorMessage };
